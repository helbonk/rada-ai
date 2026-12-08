// Cập nhật data.json không dùng AI: sao GitHub, phiên bản, repo mới, Stars/Lists của bạn, tin HN và Reddit.
// Chạy: GITHUB_TOKEN=... node scripts/update.mjs   (self-check: node scripts/update.mjs --test)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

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
  const fresh = it.created ? daysAgo(it.created) <= 30 : it.found && daysAgo(it.found) <= 14; // repo cũ tìm được nhờ quét quá khứ không tính là mới
  if (it.source !== 'config' && fresh) return 'moi';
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

// Quốc gia: đoán từ ô "Location" trong hồ sơ GitHub của chủ repo, không có thì đoán theo chữ viết trong mô tả.
const COUNTRY = {
  VN: ['vietnam', 'viet nam', 'việt nam', 'hanoi', 'ha noi', 'hà nội', 'ho chi minh', 'hồ chí minh', 'hcmc', 'saigon', 'sài gòn', 'da nang', 'đà nẵng'],
  CN: ['china', 'prc', '中国', '中國', 'beijing', '北京', 'shanghai', '上海', 'shenzhen', '深圳', 'hangzhou', '杭州', 'guangzhou', '广州', 'chengdu', '成都', 'wuhan', 'nanjing', 'hong kong', '香港'],
  TW: ['taiwan', '台湾', '臺灣', '台灣', 'taipei', '台北'],
  JP: ['japan', '日本', 'tokyo', '東京', 'osaka', '大阪', 'kyoto'],
  KR: ['korea', '한국', '대한민국', 'seoul', '서울', 'busan'],
  IN: ['india', 'bangalore', 'bengaluru', 'mumbai', 'delhi', 'hyderabad', 'pune', 'chennai', 'kolkata', 'noida', 'gurgaon', 'gurugram'],
  US: ['usa', 'united states', 'u.s.a', 'america', 'san francisco', 'sf', 'bay area', 'silicon valley', 'new york', 'nyc', 'brooklyn', 'seattle', 'california', 'texas', 'austin', 'boston', 'los angeles', 'chicago', 'denver', 'miami', 'atlanta', 'portland', 'washington', 'palo alto', 'mountain view', 'san jose', 'oakland', 'berkeley', 'san diego'],
  CA: ['canada', 'toronto', 'vancouver', 'montreal', 'montréal', 'ottawa', 'calgary', 'waterloo'],
  GB: ['united kingdom', 'uk', 'england', 'london', 'scotland', 'edinburgh', 'manchester', 'cambridge, uk', 'oxford', 'bristol', 'wales'],
  DE: ['germany', 'deutschland', 'berlin', 'munich', 'münchen', 'hamburg', 'frankfurt', 'cologne', 'köln', 'stuttgart'],
  FR: ['france', 'paris', 'lyon', 'toulouse'],
  NL: ['netherlands', 'nederland', 'amsterdam', 'rotterdam', 'utrecht'],
  ES: ['spain', 'españa', 'madrid', 'barcelona', 'valencia'],
  IT: ['italy', 'italia', 'milan', 'milano', 'rome', 'roma', 'turin'],
  SE: ['sweden', 'sverige', 'stockholm'], CH: ['switzerland', 'schweiz', 'suisse', 'zurich', 'zürich', 'geneva', 'genève'],
  PL: ['poland', 'polska', 'warsaw', 'kraków', 'krakow'], UA: ['ukraine', 'україна', 'kyiv', 'kiev', 'lviv'],
  RU: ['russia', 'россия', 'moscow', 'москва', 'saint petersburg'], TR: ['turkey', 'türkiye', 'istanbul', 'ankara'],
  IL: ['israel', 'tel aviv', 'jerusalem'], SG: ['singapore'], ID: ['indonesia', 'jakarta', 'bandung', 'bali'],
  TH: ['thailand', 'bangkok'], PH: ['philippines', 'manila'], MY: ['malaysia', 'kuala lumpur'],
  AU: ['australia', 'sydney', 'melbourne', 'brisbane', 'perth'], NZ: ['new zealand', 'auckland'],
  BR: ['brazil', 'brasil', 'são paulo', 'sao paulo', 'rio de janeiro'], AR: ['argentina', 'buenos aires'], MX: ['mexico', 'méxico', 'cdmx'],
  NG: ['nigeria', 'lagos'], AE: ['uae', 'dubai', 'abu dhabi'], PK: ['pakistan', 'lahore', 'karachi'], BD: ['bangladesh', 'dhaka'], EG: ['egypt', 'cairo'],
};
export function countryOf(location, text) {
  const t = ' ' + String(location || '').toLowerCase() + ' ';
  for (const [c, kws] of Object.entries(COUNTRY))
    if (kws.some((k) => (/^[\x00-\x7f]+$/.test(k) ? new RegExp('(^|[^\\p{L}])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}])', 'u').test(t) : t.includes(k)))) return c;
  const d = String(text || '');
  if (/[\u3040-\u30ff]/.test(d)) return 'JP';
  if (/[\uac00-\ud7af]/.test(d)) return 'KR';
  if (/[\u4e00-\u9fff]/.test(d)) return 'CN';
  if (/[ăơưđạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(d)) return 'VN';
  if (/[\u0400-\u04ff]/.test(d)) return 'RU';
  return '';
}

export const prevMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
export const monthRange = (ym) => { const [y, m] = ym.split('-').map(Number); return [`${ym}-01`, `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`]; };
export const slugOf = (id) => String(id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export function parseFront(md) {
  const m = /^---\s*\r?\n([\s\S]*?)\r?\n---/.exec(String(md || ''));
  const o = {};
  for (const line of m ? m[1].split(/\r?\n/) : []) {
    const k = /^(name|description):\s*(.*)$/.exec(line);
    if (k) o[k[1]] = k[2].replace(/^["'>|]\s*|["']$/g, '').trim();
  }
  return o;
}

// Liệt kê skill (SKILL.md) và plugin (marketplace.json) bên trong một repo, ghi ra contents/<slug>.json.
let rawBudget = 600; // shortcut: tối đa 600 file SKILL.md đọc mô tả mỗi lần chạy, phần còn lại đọc ở tuần sau
async function scanContents(it) {
  const raw = async (p) => { const r = await fetch(`https://raw.githubusercontent.com/${it.repo}/HEAD/${p.split('/').map(encodeURIComponent).join('/')}`); return r.ok ? r.text() : ''; };
  const tree = await gh(`/repos/${it.repo}/git/trees/HEAD?recursive=1`);
  const paths = tree.tree.filter((t) => t.type === 'blob').map((t) => t.path);
  const skillPaths = paths.filter((p) => /(^|\/)SKILL\.md$/i.test(p));
  const old = existsSync(`contents/${slugOf(it.id)}.json`) ? JSON.parse(readFileSync(`contents/${slugOf(it.id)}.json`, 'utf8')) : { skills: [] };
  const oldDesc = new Map(old.skills.map((s) => [s.path, s.desc]));
  const skills = [];
  for (const p of skillPaths.slice(0, 400)) {
    let fm = {};
    if (!oldDesc.get(p) && rawBudget > 0) { rawBudget--; try { fm = parseFront(await raw(p)); } catch {} }
    skills.push({ name: fm.name || p.split('/').slice(-2, -1)[0] || it.name, desc: (fm.description || oldDesc.get(p) || '').slice(0, 300), path: p });
  }
  let plugins = [], mpName = '';
  const mp = paths.find((p) => /(^|\/)\.claude-plugin\/marketplace\.json$/.test(p));
  if (mp) {
    try {
      const j = JSON.parse(await raw(mp));
      mpName = String(j.name || '');
      plugins = (j.plugins || []).slice(0, 500).map((x) => ({ name: String(x.name || ''), desc: String(x.description || '').slice(0, 300), cat: String(x.category || '') }));
    } catch {}
  }
  mkdirSync('contents', { recursive: true });
  writeFileSync(`contents/${slugOf(it.id)}.json`, JSON.stringify({ repo: it.repo, at: TODAY, mpName, skillTotal: skillPaths.length, gemini: paths.includes('gemini-extension.json'), skills, plugins }));
  it.counts = { skills: skillPaths.length, plugins: plugins.length };
  it.contentsAt = TODAY;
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

async function ownerCountry(data, repo, text) {
  const login = repo.split('/')[0].toLowerCase(), owners = (data.meta.owners ||= {});
  if (!(login in owners) && (data.meta._ownerBudget = (data.meta._ownerBudget ?? 150) - 1) >= 0) {
    try { owners[login] = String((await gh('/users/' + login)).location || '').slice(0, 80); } catch { owners[login] = ''; }
  }
  return { location: owners[login] || '', country: countryOf(owners[login], text) };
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
    const daily = !old || r.eco || mine.stars.has(id) || ['hot', 'moi'].includes(old.status);
    if (!daily && old.checked && daysAgo(old.checked) < 7) continue; // mục thường: 7 ngày cập nhật sao một lần để không vượt giới hạn API khi danh sách lớn
    try {
      const g = await gh('/repos/' + r.repo);
      let rel = null;
      try { rel = (await gh(`/repos/${r.repo}/releases/latest`)).published_at; } catch {}
      const it = old || { id, found: TODAY, source: 'config' };
      Object.assign(it, {
        repo: g.full_name, name: g.full_name.split('/')[1] === 'skills' ? g.full_name : g.name, url: g.html_url,
        stars: g.stargazers_count, pushed: g.pushed_at, created: g.created_at, lastRelease: rel || it.lastRelease || null,
        eco: r.eco || ecoFor(g.full_name + ' ' + g.description + ' ' + (g.topics || []).join(' '), it.eco),
        type: r.type || it.type || 'Skill', checked: TODAY,
        starred: mine.stars.has(id), lists: mine.lists[id] || [],
      });
      const auto = tagsFor([g.full_name, g.description, ...(g.topics || [])].join(' '), cfg.tagRules);
      it.tags = [...new Set([...(it.tagsAI || []), ...auto])].slice(0, 6);
      await bilingual(it, g.description);
      Object.assign(it, await ownerCountry(data, g.full_name, g.description));
      it.hist = [...(it.hist || []).filter(([d]) => d < TODAY), [TODAY, g.stargazers_count]].slice(-60);
      it.starsPrev = (it.hist.find(([d]) => daysAgo(d) >= 6.5) || it.hist[0])[1];
      it.status = statusFor(it);
      if (!it.contentsAt || daysAgo(it.contentsAt) >= 7) { try { await scanContents(it); } catch (e) { log.push(`Nội dung ${r.repo}: ${e.message}`); } }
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
  const addCands = async (cands, max, source) => {
    let n = 0;
    for (const { g, eco } of cands.sort((a, b) => b.g.stargazers_count - a.g.stargazers_count)) {
      const id = g.full_name.toLowerCase();
      if (n >= max || byId.has(id) || g.fork || ignored(g.full_name + ' ' + g.description, cfg.ignore)) continue;
      const text = [g.full_name, g.description, ...(g.topics || [])].join(' ');
      const it = {
        id, repo: g.full_name, name: g.name, url: g.html_url, stars: g.stargazers_count, pushed: g.pushed_at, created: g.created_at,
        eco: ecoFor(text, eco), type: /plugin/i.test(text) ? 'Plugin' : /extension/i.test(text) ? 'Extension' : 'Skill',
        found: TODAY, checked: TODAY, source, tags: tagsFor(text, cfg.tagRules), hist: [[TODAY, g.stargazers_count]], starsPrev: g.stargazers_count,
      };
      it.status = statusFor(it);
      Object.assign(it, await ownerCountry(data, g.full_name, g.description));
      byId.set(id, it);
      await bilingual(it, g.description);
      n++;
    }
    return n;
  };
  added += await addCands(cands, limit, 'tự tìm');

  // 3b. Quét quá khứ: mỗi lần chạy xem lại 1 tháng cũ (lùi dần), lấy repo đã có từ 100 sao trở lên
  let month = data.meta.backfill || prevMonth(TODAY.slice(0, 7));
  if (month < (cfg.backfillFrom || '2025-01')) month = prevMonth(TODAY.slice(0, 7)); // quét hết thì quay lại từ tháng gần nhất
  const [from, to] = monthRange(month);
  const pastCands = [];
  for (const d of cfg.discover) {
    try {
      const res = await gh(`/search/repositories?q=${encodeURIComponent(`${d.q} created:${from}..${to} stars:>${cfg.backfillMinStars || 100}`)}&sort=stars&order=desc&per_page=20`);
      for (const g of res.items) pastCands.push({ g, eco: d.eco });
    } catch (e) { log.push(`Quét ${month}: ${e.message}`); }
  }
  const backAdded = await addCands(pastCands, cfg.maxBackfill || 15, 'quét quá khứ');
  added += backAdded;
  data.meta.backfill = prevMonth(month);
  data.meta.backfillLast = { month, added: backAdded };

  // 4. Tin: Hacker News (Algolia) và Reddit (RSS JSON), chỉ lấy tiêu đề
  const news = new Map((data.news || []).map((n) => [n.id, n]));
  const weekAgo = Math.floor((Date.now() - 7 * DAY) / 1000);
  for (const s of cfg.sources.filter((s) => s.on !== false && !s.ai)) { // nguồn ai: true (Reddit chặn GitHub) để Claude đọc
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
  delete data.meta._ownerBudget;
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
  assert.equal(slugOf('Obra/Super.Powers'), 'obra-super-powers');
  assert.deepEqual(parseFront('---\nname: pdf\ndescription: "Read and fill PDFs"\n---\nbody'), { name: 'pdf', description: 'Read and fill PDFs' });
  assert.deepEqual(parseFront('no front matter'), {});
  const d = (n) => iso(Date.now() - n * DAY);
  assert.equal(statusFor({ stars: 1100, hist: [[d(7), 1000]], found: d(60), pushed: d(1) }), 'hot');
  assert.equal(statusFor({ stars: 990, hist: [[d(7), 1000]], found: d(60), pushed: d(1) }), 'giam');
  assert.equal(statusFor({ stars: 10, hist: [[d(0), 10]], found: d(2), pushed: d(1) }), 'moi');
  assert.equal(statusFor({ stars: 10, hist: [[d(0), 10]], found: d(90), pushed: d(400) }), 'bo');
  assert.equal(statusFor({ stars: 10, hist: [[d(0), 10]], found: d(0), pushed: d(1), source: 'config' }), 'on');
  assert.equal(statusFor({ stars: 10, hist: [[d(0), 10]], found: d(0), created: d(200), pushed: d(1) }), 'on');
  assert.deepEqual(monthRange('2025-02'), ['2025-02-01', '2025-02-28']);
  assert.equal(prevMonth('2025-01'), '2024-12');
  assert.equal(countryOf('Hà Nội, Việt Nam'), 'VN');
  assert.equal(countryOf('San Francisco, CA'), 'US');
  assert.equal(countryOf('London, UK'), 'GB');
  assert.equal(countryOf('Ukraine'), 'UA', '"uk" không được khớp giữa chữ Ukraine');
  assert.equal(countryOf('', '一个视频技能'), 'CN');
  assert.equal(countryOf('', 'ツール'), 'JP');
  assert.equal(countryOf('Earth', 'plain english'), '');
  console.log('self-check OK');
} else {
  await main();
}
