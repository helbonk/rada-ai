// Cập nhật data.json không dùng AI: sao GitHub, phiên bản, repo mới, Stars/Lists của bạn, tin HN và Reddit.
// Chạy: GITHUB_TOKEN=... node scripts/update.mjs   (self-check: node scripts/update.mjs --test)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const TODAY = new Date().toISOString().slice(0, 10);
const DAY = 864e5;
const daysAgo = (d) => (Date.now() - new Date(d).getTime()) / DAY;
const iso = (t) => new Date(t).toISOString().slice(0, 10);

export function tagsFor(text, rules) {
  const t = ' ' + String(text || '').toLowerCase() + ' ';
  return Object.entries(rules)
    .filter(([, kws]) => kws.some((k) => new RegExp('(^|[^\\p{L}\\p{N}])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u').test(t)))
    .map(([tag]) => tag)
    .slice(0, 6);
}

export function statusFor(it) {
  if (it.pushed && daysAgo(it.pushed) > 180) return 'bo';
  const h = it.hist || [];
  const base = h.find(([d]) => daysAgo(d) >= 6.5) || h[0];
  const g = base && it.stars != null ? it.stars - base[1] : 0;
  if (base && g < 0) return 'giam';
  if (base && daysAgo(base[0]) >= 3 && (g >= 1000 || (base[1] > 0 && g / base[1] >= 0.03))) return 'hot';
  if (it.source !== 'config' && it.found && daysAgo(it.found) <= 14) return 'moi'; // repo có sẵn trong config không tính là mới
  return 'on';
}

export function ecoFor(text, fallback) {
  const t = String(text || '').toLowerCase();
  const hit = [[/antigravity/, 'Antigravity'], [/gemini/, 'Gemini'], [/\bcodex\b|chatgpt|openai/, 'GPT'], [/claude/, 'Claude']].filter(([re]) => re.test(t)).map(([, e]) => e);
  if (hit.length > 1) return 'Chung'; // dùng được cho nhiều hệ AI
  return hit[0] || fallback || 'Chung';
}

// Dịch máy miễn phí (không phải AI tạo sinh, không cần khoá). Lỗi thì trả về null, trang hiện bản tiếng Anh.
export const parseGtx = (j) => (Array.isArray(j?.[0]) ? j[0].map((x) => x?.[0] || '').join('').trim() : '') || null;
let translated = 0;
async function toVi(text) {
  if (!text || translated >= 60) return null; // shortcut: tối đa 60 câu mỗi lần chạy, phần còn lại dịch ở lần sau
  try {
    const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=vi&dt=t&q=' + encodeURIComponent(text.slice(0, 500)));
    if (!r.ok) return null;
    translated++;
    await new Promise((ok) => setTimeout(ok, 250));
    return parseGtx(await r.json());
  } catch { return null; }
}
// Giữ bản tiếng Việt đã có nếu mô tả gốc không đổi; mô tả mới hoặc vừa đổi thì dịch lại.
async function bilingual(it, en) {
  it.descEn = en || '';
  if (en && (!it.descVi || (it.descSrc && it.descSrc !== en))) it.descVi = (await toVi(en)) || it.descVi || '';
  it.descSrc = en || '';
  it.desc = it.descVi || it.descEn;
}

const ignored = (text, words) => words.some((w) => String(text || '').toLowerCase().includes(w.toLowerCase()));

async function gh(path, opt = {}) {
  const r = await fetch('https://api.github.com' + path, {
    ...opt,
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'rada-ai', ...(process.env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {}), ...(opt.headers || {}) },
  });
  if (!r.ok) throw new Error(`${path} → ${r.status}`);
  return r.json();
}
async function getJSON(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'rada-ai/1.0 (github.com/helbonk/rada-ai)' } });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.json();
}

async function myStarsAndLists(user) {
  const stars = new Set();
  for (let p = 1; p <= 10; p++) {
    const page = await gh(`/users/${user}/starred?per_page=100&page=${p}`);
    page.forEach((r) => stars.add(r.full_name.toLowerCase()));
    if (page.length < 100) break;
  }
  const lists = {}; // repo -> [list names]
  try {
    // shortcut: Lists chỉ có qua GraphQL và còn preview; lỗi thì bỏ qua, trang vẫn có thư mục riêng.
    const q = `query($u:String!){user(login:$u){lists(first:50){nodes{name items(first:100){nodes{... on Repository{nameWithOwner}}}}}}}`;
    const d = await gh('/graphql', { method: 'POST', body: JSON.stringify({ query: q, variables: { u: user } }) });
    for (const l of d.data?.user?.lists?.nodes || [])
      for (const it of l.items?.nodes || []) if (it?.nameWithOwner) (lists[it.nameWithOwner.toLowerCase()] ||= []).push(l.name);
  } catch (e) { console.log('Lists:', e.message); }
  return { stars, lists };
}

async function main() {
  const cfg = JSON.parse(readFileSync('config.json', 'utf8'));
  const data = existsSync('data.json') ? JSON.parse(readFileSync('data.json', 'utf8')) : { items: [], ai: [], news: [], meta: {} };
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const log = [];

  // 1. Danh sách cần theo dõi = config + repo bạn đã star (nếu khớp chủ đề skill/plugin)
  let mine = { stars: new Set(), lists: {} };
  try { mine = await myStarsAndLists(cfg.githubUser); } catch (e) { log.push('Không đọc được Stars: ' + e.message); }
  const want = new Map(cfg.repos.map((r) => [r.repo.toLowerCase(), r]));
  for (const id of mine.stars) if (!want.has(id) && byId.has(id)) want.set(id, { repo: id });
  for (const id of byId.keys()) if (!want.has(id) && byId.get(id).repo) want.set(id, { repo: byId.get(id).repo });

  // 2. Cập nhật sao, phiên bản
  for (const [id, r] of want) {
    const old = byId.get(id);
    if (old && old.status === 'bo' && old.checked && daysAgo(old.checked) < 30) continue; // bỏ rơi: 30 ngày kiểm tra một lần
    try {
      const g = await gh('/repos/' + r.repo);
      let rel = null;
      try { rel = (await gh(`/repos/${r.repo}/releases/latest`)).published_at; } catch {}
      const it = old || { id, found: TODAY, source: 'config' };
      Object.assign(it, {
        repo: g.full_name, name: g.full_name.split('/')[1] === 'skills' ? g.full_name : g.name, url: g.html_url,
        stars: g.stargazers_count, pushed: g.pushed_at, lastRelease: rel || it.lastRelease || null,
        eco: r.eco || ecoFor(g.full_name + ' ' + g.description + ' ' + (g.topics || []).join(' '), it.eco),
        type: r.type || it.type || 'Skill', checked: TODAY,
        starred: mine.stars.has(id), lists: mine.lists[id] || [],
      });
      const auto = tagsFor([g.full_name, g.description, ...(g.topics || [])].join(' '), cfg.tagRules);
      it.tags = [...new Set([...(it.tagsAI || []), ...auto])].slice(0, 6);
      await bilingual(it, g.description);
      it.hist = [...(it.hist || []).filter(([d]) => d < TODAY), [TODAY, g.stargazers_count]].slice(-60);
      it.starsPrev = (it.hist.find(([d]) => daysAgo(d) >= 6.5) || it.hist[0])[1];
      it.status = statusFor(it);
      byId.set(id, it);
    } catch (e) { log.push(`${r.repo}: ${e.message}`); }
  }

  // 3. Tìm repo mới (không AI): GitHub search, ưu tiên repo mới tạo có nhiều sao
  const big = !data.meta.lastBig || daysAgo(data.meta.lastBig) >= cfg.bigEveryDays;
  const limit = data.items.length === 0 ? cfg.maxNewBig : big ? cfg.maxNewBig : cfg.maxNew;
  const since = iso(Date.now() - (big ? 60 : 21) * DAY);
  const cands = [];
  for (const d of cfg.discover) {
    try {
      const res = await gh(`/search/repositories?q=${encodeURIComponent(d.q + ' created:>' + since + ' stars:>30')}&sort=stars&order=desc&per_page=15`);
      for (const g of res.items) cands.push({ g, eco: d.eco });
    } catch (e) { log.push('Tìm kiếm: ' + e.message); }
  }
  let added = 0;
  for (const { g, eco } of cands.sort((a, b) => b.g.stargazers_count - a.g.stargazers_count)) {
    const id = g.full_name.toLowerCase();
    if (added >= limit || byId.has(id) || ignored(g.full_name + ' ' + g.description, cfg.ignore)) continue;
    const text = [g.full_name, g.description, ...(g.topics || [])].join(' ');
    byId.set(id, {
      id, repo: g.full_name, name: g.name, url: g.html_url, stars: g.stargazers_count, pushed: g.pushed_at,
      eco: ecoFor(text, eco), type: /plugin/i.test(text) ? 'Plugin' : /extension/i.test(text) ? 'Extension' : 'Skill',
      found: TODAY, checked: TODAY, source: 'tự tìm', tags: tagsFor(text, cfg.tagRules), hist: [[TODAY, g.stargazers_count]], starsPrev: g.stargazers_count, status: 'moi',
    });
    await bilingual(byId.get(id), g.description);
    added++;
  }

  // 4. Tin: Hacker News (Algolia) và Reddit (RSS JSON), chỉ lấy tiêu đề
  const news = new Map((data.news || []).map((n) => [n.id, n]));
  const weekAgo = Math.floor((Date.now() - 7 * DAY) / 1000);
  for (const s of cfg.sources.filter((s) => s.on !== false)) {
    try {
      if (s.q) {
        const r = await getJSON(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(s.q)}&tags=story&numericFilters=created_at_i>${weekAgo},points>40&hitsPerPage=5`);
        for (const h of r.hits) news.set('hn-' + h.objectID, { id: 'hn-' + h.objectID, date: iso(h.created_at), title: h.title, titleVi: news.get('hn-' + h.objectID)?.titleVi || (await toVi(h.title)) || '', summary: `${h.points} điểm, ${h.num_comments} bình luận trên Hacker News`, source: 'Hacker News', url: h.url?.startsWith('https://') ? h.url : `https://news.ycombinator.com/item?id=${h.objectID}`, heat: h.points > 300 ? 3 : h.points > 120 ? 2 : 1 });
      } else if (s.sub) {
        const r = await getJSON(`https://www.reddit.com/r/${s.sub}/top.json?t=week&limit=5`);
        for (const c of r.data.children.map((x) => x.data).filter((p) => !p.stickied && !p.over_18))
          news.set('rd-' + c.id, { id: 'rd-' + c.id, date: iso(c.created_utc * 1000), title: c.title, summary: `${c.score} upvote, ${c.num_comments} bình luận`, source: 'Reddit r/' + s.sub, url: 'https://www.reddit.com' + c.permalink, heat: c.score > 2000 ? 3 : c.score > 500 ? 2 : 1 });
      }
    } catch (e) { log.push(`${s.name}: ${e.message}`); }
  }
  data.news = [...news.values()]
    .filter((n) => !ignored(n.title, cfg.ignore) && daysAgo(n.date) <= 30)
    .map((n) => ({ ...n, tags: n.tags?.length ? n.tags : tagsFor(n.title, cfg.tagRules) }))
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 80);

  data.items = [...byId.values()];
  data.meta = { ...data.meta, lastRun: TODAY, nextRun: iso(Date.now() + DAY), added, sources: cfg.sources, ignore: cfg.ignore, log: log.slice(0, 30), ...(big ? { lastBig: TODAY } : {}) };
  writeFileSync('data.json', JSON.stringify(data, null, 1));
  console.log(`Xong: ${data.items.length} mục, thêm ${added}, ${data.news.length} tin, ${log.length} lỗi nhỏ`);
  log.forEach((l) => console.log(' -', l));
}

if (process.argv.includes('--test')) {
  const assert = (await import('node:assert')).strict;
  const rules = JSON.parse(readFileSync('config.json', 'utf8')).tagRules;
  assert.deepEqual(tagsFor('Generate images with Nano Banana', rules).includes('ảnh'), true);
  assert.equal(tagsFor('build tools', rules).includes('thiết kế UI'), false, '"ui" không được khớp giữa chữ "build"');
  assert.equal(ecoFor('gemini-cli extension'), 'Gemini');
  assert.equal(ecoFor('codex plugin for chatgpt'), 'GPT');
  assert.equal(ecoFor('random repo', 'Claude'), 'Claude');
  assert.equal(ecoFor('works with Claude Code and Codex'), 'Chung');
  assert.equal(parseGtx([[['Xin chào ', 'Hello '], ['thế giới', 'world']]]), 'Xin chào thế giới');
  assert.equal(parseGtx(null), null);
  const d = (n) => iso(Date.now() - n * DAY);
  assert.equal(statusFor({ stars: 1100, hist: [[d(7), 1000]], found: d(60), pushed: d(1) }), 'hot');
  assert.equal(statusFor({ stars: 990, hist: [[d(7), 1000]], found: d(60), pushed: d(1) }), 'giam');
  assert.equal(statusFor({ stars: 10, hist: [[d(0), 10]], found: d(2), pushed: d(1) }), 'moi');
  assert.equal(statusFor({ stars: 10, hist: [[d(0), 10]], found: d(90), pushed: d(400) }), 'bo');
  assert.equal(statusFor({ stars: 10, hist: [[d(0), 10]], found: d(0), pushed: d(1), source: 'config' }), 'on');
  console.log('self-check OK');
} else {
  await main();
}
