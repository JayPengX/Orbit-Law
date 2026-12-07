// Builds public/data/ from 全國法規資料庫's bulk files (law.moj.gov.tw, free,
// refreshed by the ministry every day): one small index of every law, one
// file per law (zh, and en where the ministry has an English text), and the
// running list of what changed (修法追蹤). Run by the deploy workflow (on
// every push and once a day), never committed: git keeps code, Pages keeps
// the data.
// Bills (立法院審議中) come from the g0v 立法院 API (v2.ly.govapi.tw, which
// mirrors 立法院's 議事 data daily): only the bills that moved since the
// last build, merged into the last deploy's copy.
//   node scripts/build-data.mjs [--zh ChLaw.zip] [--en EnLaw.zip] [--prev https://orbit.jaypengx.com/law/data/] [--bills off]
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile, rm, copyFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { compactLaw, compactEn, indexRow, diffLaws, diffTexts, historyChange, mergeChanges, CHANGES_DAYS } from '../public/lib/data.mjs';
import { compactBill, strayAbouts, foldBills, mergeBills, billCounts, stageOf, unsignedIn, unsignedMap, gazetteIn, heardPassed, withHeard, onFloor, sentIn, sentNews } from '../public/lib/bills.mjs';
import { buildIndex } from '../public/lib/fulltext.mjs';
import { nameMap } from '../public/lib/refs.mjs';
import { delegations, regCount, formerNames } from '../public/lib/deleg.mjs';
import { noticesUrl, compactNotice, mergeNotices, twDay } from '../public/lib/notices.mjs';
import { args, prevJson } from './lib.mjs';

const SRC = { zh: 'https://law.moj.gov.tw/api/Ch/Law/JSON', en: 'https://law.moj.gov.tw/api/En/Law/JSON', order: 'https://law.moj.gov.tw/api/Ch/Order/JSON', enOrder: 'https://law.moj.gov.tw/api/En/Order/JSON' };
const out = new URL('../public/data/', import.meta.url).pathname;

// The last good copy of each file (.moj-cache/, kept between runs by the
// workflow's cache) stands in when the ministry fails today, so one bad
// morning never drops 7,000 regulations from the site.
const CACHE = new URL('../.moj-cache/', import.meta.url).pathname;
async function zipJson(kind) {
  let file = args[kind];
  if (!file) {
    file = `/tmp/orbit-law-${kind}.zip`;
    const kept = `${CACHE}${kind}.zip`;
    try {
      // The ministry's server is slow (a minute for 6 MB some days) and, asked
      // for one file right after another, sometimes answers with a page, not
      // the zip: patient, checked, and tried again after a pause.
      for (let tries = 1; ; tries++) {
        execFileSync('curl', ['-sSfL', '--retry', '3', '--retry-all-errors', '-m', '600', '-o', file, SRC[kind]], { stdio: 'inherit' });
        const head = readFileSync(file).subarray(0, 120);
        if (head[0] === 0x50 && head[1] === 0x4b) break;
        if (tries >= 4) throw new Error(`${kind}: not a zip (${head.toString('utf8').replace(/\s+/g, ' ').slice(0, 100)})`);
        console.warn(`${kind}: not a zip yet, try ${tries}: ${head.toString('utf8').replace(/\s+/g, ' ').slice(0, 80)}`);
        await new Promise(r => setTimeout(r, 30_000 * tries));
      }
      await mkdir(CACHE, { recursive: true });
      await copyFile(file, kept);
    } catch (e) {
      if (!existsSync(kept)) throw e;
      console.warn(`${kind}: ${e.message}; the last good copy instead`);
      file = kept;
    }
  }
  const text = execFileSync('unzip', ['-p', file, '*.json'], { maxBuffer: 1 << 30 }).toString('utf8');
  return JSON.parse(text.replace(/^\uFEFF/, ''));
}


const zh = await zipJson('zh');
const en = await zipJson('en');
if (!(zh.Laws?.length > 1000)) throw new Error(`ChLaw: only ${zh.Laws?.length} laws`);
// 命令 (regulations: 施行細則, 辦法, 規則…), in force only: their own index,
// which the app loads after the laws'. A failed download leaves them out today.
let order = null;
const enOrders = new Map();
if (args.orders !== 'off')
  try {
    order = await zipJson('order');
    if (!(order.Laws?.length > 5000)) throw new Error(`ChOrder: only ${order.Laws?.length}`);
    // Their English (MOJ's translations of about 2,000): nice to have, never fatal.
    try {
      for (const l of (await zipJson('enOrder')).Laws || []) {
        const c = compactEn(l);
        if (c) enOrders.set(c.p, c);
      }
    } catch (e) {
      console.warn(`regulations in English skipped: ${e.message}`);
    }
  } catch (e) {
    console.warn(`regulations skipped: ${e.message}`);
    order = null;
  }

await rm(out, { recursive: true, force: true });
await mkdir(out + 'law', { recursive: true });
await mkdir(out + 'en', { recursive: true });
await mkdir(out + 'bills/item', { recursive: true });
await mkdir(out + 'text', { recursive: true });

const enByCode = new Map();
for (const l of en.Laws || []) {
  const c = compactEn(l);
  if (c) enByCode.set(c.p, c);
}

const laws = zh.Laws.map(compactLaw).filter(Boolean);
for (const law of laws) {
  await writeFile(`${out}law/${law.p}.json`, JSON.stringify(law));
  const e = enByCode.get(law.p);
  if (e) await writeFile(`${out}en/${law.p}.json`, JSON.stringify(e));
}
const index = { d: zh.UpdateDate || '', built: new Date().toISOString(), laws: laws.map(l => indexRow(l, enByCode.get(l.p)?.n)) };
await writeFile(out + 'index.json', JSON.stringify(index));
const orders = (order?.Laws || []).map(compactLaw).filter(l => l && !l.ab);
// 全文檢索: the bigram buckets over the laws then the regulations, the order the
// app lists them in (index.json, then orders.json), so a regulation's words are found too.
for (const [b, pairs] of buildIndex([...laws, ...orders])) await writeFile(`${out}text/${b}.json`, JSON.stringify(pairs));
for (const o of orders) {
  await writeFile(`${out}law/${o.p}.json`, JSON.stringify(o));
  const e = enOrders.get(o.p);
  if (e) await writeFile(`${out}en/${o.p}.json`, JSON.stringify(e));
}
if (orders.length) await writeFile(out + 'orders.json', JSON.stringify({ d: order.UpdateDate || '', built: index.built, laws: orders.map(o => indexRow(o, enOrders.get(o.p)?.n)) }));
// 授權: each law's articles → the regulations made under them, and each
// regulation → its basis (data/deleg/<p>.json), with a count per law for its rows.
if (orders.length) {
  const names = nameMap(index.laws);
  const deleg = delegations(orders, names, index.laws, formerNames(laws, names));
  await mkdir(out + 'deleg', { recursive: true });
  for (const [p, d] of Object.entries(deleg)) await writeFile(`${out}deleg/${p}.json`, JSON.stringify(d));
  await writeFile(out + 'deleg.json', JSON.stringify(Object.fromEntries(Object.entries(deleg).map(([p, d]) => [p, regCount(d)]).filter(([, n]) => n))));
}

// 修法追蹤: the laws whose 異動日期 moved since the last deploy, article by
// article (the old copy read back from the live site, only for those laws).
const prevIndex = await prevJson('index.json');
const prevChanges = (await prevJson('changes.json')) || { items: [] };
const prevOrders = orders.length ? await prevJson('orders.json') : null;
let found = [];
// data/diff/<p>.json: the latest amendment's old and new texts, per law in 修法追蹤.
const diffs = new Map();
if (prevIndex?.laws) {
  const before = new Map(prevIndex.laws.map(r => [r[0], r]));
  // Regulations count once a previous copy of theirs is out there (not on their first day).
  if (prevOrders?.laws) for (const r of prevOrders.laws) before.set(r[0], r);
  for (const law of prevOrders?.laws ? [...laws, ...orders] : laws) {
    const old = before.get(law.p);
    if (old && old[4] === law.m) continue;
    const oldLaw = old ? await prevJson(`law/${law.p}.json`) : null;
    const d = diffLaws(oldLaw, law);
    found.push(d);
    if (oldLaw) diffs.set(law.p, diffTexts(oldLaw, law, d));
  }
}
// The versions MOJ published before any deploy of ours saw them, from their 沿革.
const since = new Date(Date.now() - CHANGES_DAYS * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
const told = [...laws, ...orders].filter(l => l.m >= since).map(historyChange).filter(Boolean);
const changes = mergeChanges(prevChanges, found, new Date(), CHANGES_DAYS, told);
await writeFile(out + 'changes.json', JSON.stringify(changes));
await mkdir(out + 'diff', { recursive: true });
for (const it of changes.items) {
  if (!diffs.has(it.p) && it.was) {
    // Found on an earlier day: last deploy's copy, if it is this version's.
    const d = await prevJson(`diff/${it.p}.json`);
    if (d?.m === it.m) diffs.set(it.p, d);
  }
}
for (const [p, d] of diffs) await writeFile(`${out}diff/${p}.json`, JSON.stringify(d));

// ---- Bills ----
const LY = 'https://v2.ly.govapi.tw/bills';
const FIELDS = ['議案編號', '議案名稱', '提案單位/提案委員', '提案來源', '屆', '提案日期', '最新進度日期', '議案狀態', '法律編號', '議案流程', '關連議案', '案由'];
async function lyPage(query, page) {
  const q = new URLSearchParams({ 議案類別: '法律案', limit: '500', page: String(page), ...query });
  for (const f of FIELDS) q.append('output_fields', f);
  for (let tries = 0; ; tries++) {
    try {
      const r = await fetch(`${LY}?${q}`, { signal: AbortSignal.timeout(90_000) });
      if (!r.ok) throw new Error(`立法院 API ${r.status}`);
      return await r.json();
    } catch (e) {
      if (tries >= 2) throw e;
      await new Promise(r => setTimeout(r, 5000 * (tries + 1)));
    }
  }
}
let billNote = 'bills off';
if (args.bills !== 'off') {
  const prevAll = await prevJson('bills/all.json');
  // The current term: the newest bill's.
  const term = String((await lyPage({}, 1)).bills?.[0]?.['屆'] || '');
  if (!term) throw new Error('立法院 API: no term');
  const fresh = [];
  // Sorted by 最新進度日期, newest first: stop a week before the last build.
  // (A copy from before bills kept their purpose line, `a`, is fetched again in full.)
  const since = prevAll?.term === term && prevAll.built && 'a' in (prevAll.bills?.[0] || {}) ? new Date(new Date(prevAll.built).getTime() - 7 * 864e5).toISOString().slice(0, 10) : '';
  // The API pages only its first 10,000 (page × limit): past that a query
  // is cut by 會期, one session at a time (each well under it).
  const MAX_PAGE = 10000 / 500;
  const fetchAll = async query => {
    for (let page = 1; page <= MAX_PAGE; page++) {
      const r = await lyPage(query, page);
      const bills = (r.bills || []).map(compactBill);
      fresh.push(...bills);
      if (!bills.length || page >= (r.total_page || 0) || (since && bills[bills.length - 1].u < since)) return r.total || 0;
    }
    return Infinity;
  };
  const total = await fetchAll({ 屆: term });
  if (!since && total > 10000)
    for (let session = 1, empty = 0; empty < 2 && session <= 12; session++) empty = (await fetchAll({ 屆: term, 會期: String(session) })) ? 0 : empty + 1;
  const unique = [...new Map(fresh.map(b => [b.id, b])).values()];
  fresh.length = 0;
  fresh.push(...unique);
  const all = strayAbouts(since ? mergeBills(prevAll.bills, fresh) : fresh);
  await writeFile(out + 'bills/all.json', JSON.stringify({ term, built: new Date().toISOString(), bills: all }));
  const pcodes = new Map(laws.map(l => [l.n, l.p]));
  const modified = new Map(laws.map(l => [l.p, l.m]));
  // Legislators' parties (for the sponsor chips): one page of the term's.
  const parties = new Map();
  try {
    const r = await fetch(`https://v2.ly.govapi.tw/legislators?${new URLSearchParams({ 屆: term, limit: '300' })}`, { signal: AbortSignal.timeout(60_000) });
    for (const l of (await r.json()).legislators || []) parties.set(String(l['委員姓名']).trim(), l['黨籍'] || '');
  } catch (e) {
    console.warn(`legislators: ${e.message}`);
  }
  // 三讀 heard in the news before 立法院's record has it (bills.mjs heardPassed): the
  // laws on the floor that moved in the last 45 days, each asked of Google News by its
  // whole name, a report in the last 30 days counting; the last build's kept till
  // 立法院's own record says passed (withHeard then leaves it).
  const day = n => new Date(Date.now() + 8 * 3600e3 - n * 864e5).toISOString().slice(0, 10);
  const asks = [...onFloor(all, day(45))].map(([n, from]) => [n, [from, day(30)].sort().pop()]);
  const heardList = [...((await prevJson('bills/heard.json'))?.laws || [])];
  let heardNew = 0;
  for (let i = 0; i < asks.length; i += 4)
    await Promise.all(asks.slice(i, i + 4).map(async ([n, from]) => {
      try {
        const q = encodeURIComponent(`"${n}" 三讀`);
        const r = await fetch(`https://news.google.com/rss/search?q=${q}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`, { signal: AbortSignal.timeout(20_000), headers: { 'User-Agent': 'Mozilla/5.0 (Orbit-Law nightly)' } });
        const h = r.ok ? heardPassed(await r.text(), from, n) : null;
        if (h && !heardList.some(x => x.n === n && x.d === h.d)) heardList.push({ n, ...h }), heardNew++;
      } catch (e) {
        console.warn(`news 三讀 ${n}: ${e.message}`);
      }
    }));
  const heard = new Map(heardList.filter(x => x.d >= day(120)).map(x => [x.n.replace(/台/g, '臺'), { d: x.d, src: x.src }]));
  // 立法院's own list of the laws it sent the president (咨請公布, bills.mjs sentIn): a law there
  // passed, whatever its bills' record says yet. The news's day stays where it has one.
  try {
    const r = await fetch('https://ppg.ly.gov.tw/ppg/api/v1/latest-pass-third-reading?size=-1&page=1&sortCode=1&order=1', { signal: AbortSignal.timeout(60_000), headers: { 'User-Agent': 'Mozilla/5.0 (Orbit-Law nightly)' } });
    const sent = sentNews(sentIn((await r.json()).items).filter(x => x.sent >= day(60)), all);
    for (const [n, x] of sent) if (!heard.has(n)) heard.set(n, x);
    console.log(`咨請公布: ${sent.size} not yet in the bills' record`);
  } catch (e) {
    console.warn(`咨請公布 list: ${e.message}`);
  }
  await writeFile(out + 'bills/heard.json', JSON.stringify({ built: new Date().toISOString(), laws: [...heard].filter(([, x]) => x.d).map(([n, x]) => ({ n, ...x })) }));
  console.log(`三讀 in the news: ${asks.length} laws asked, ${heardNew} new, ${heard.size} kept`);
  const allNow = withHeard(all, heard);
  // 不副署: the refusals we know (data-src), the last deploy's, and any 行政院's
  // own news names today (its 本院新聞 and 院會決議 feeds, about a month of each).
  const seed = JSON.parse(readFileSync(new URL('../data-src/unsigned.json', import.meta.url), 'utf8')).laws;
  const found = [];
  for (const type of [3, 6]) {
    try {
      const r = await fetch(`https://www.ey.gov.tw/RSS_Content.aspx?ModuleType=${type}`, { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'Mozilla/5.0 (Orbit-Law nightly)' } });
      for (const item of (await r.text()).split('<item>').slice(1)) {
        const day = new Date((item.match(/<pubDate>([^<]+)/) || [])[1] || '');
        const link = ((item.match(/<link>(?:<!\[CDATA\[)?([^<\]]+)/) || [])[1] || '').trim();
        if (!isNaN(day)) for (const n of unsignedIn(item)) found.push({ n, d: new Date(day.getTime() + 8 * 3600e3).toISOString().slice(0, 10), src: link });
      }
    } catch (e) {
      console.warn(`行政院 news ${type}: ${e.message}`);
    }
  }
  // A name read in the news counts only once it is a law this term passed and MOJ hasn't promulgated since.
  const passedNames = new Set(foldBills(allNow, { pcodes, modified, published: (await prevJson('bills/published.json'))?.laws || [] }).filter(it => it.passed && !it.pub).map(it => it.n.replace(/台/g, '臺')));
  const unsignedList = [...seed, ...((await prevJson('bills/unsigned.json'))?.laws || []), ...found.filter(x => passedNames.has(x.n))];
  const unsigned = unsignedMap(unsignedList);
  await writeFile(out + 'bills/unsigned.json', JSON.stringify({ built: new Date().toISOString(), laws: [...unsigned].map(([n, x]) => ({ n, ...x })) }));
  // 總統府公報's list of what the President promulgated (bills.mjs gazetteIn), ahead of MOJ's copy:
  // its first page each build, the last builds' kept 120 days.
  const gazetteNow = [];
  try {
    const r = await fetch('https://www.president.gov.tw/Page/129', { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'Mozilla/5.0 (Orbit-Law nightly)' } });
    gazetteNow.push(...gazetteIn(await r.text()));
  } catch (e) {
    console.warn(`總統府公報: ${e.message}`);
  }
  const published = [...new Map([...((await prevJson('bills/published.json'))?.laws || []), ...gazetteNow].filter(x => x.d >= day(120)).map(x => [`${x.n}|${x.d}`, x])).values()];
  await writeFile(out + 'bills/published.json', JSON.stringify({ built: new Date().toISOString(), laws: published }));
  console.log(`總統府公報: ${gazetteNow.length} read, ${published.length} kept`);
  const items = foldBills(allNow, { pcodes, modified, parties, unsigned, published }).sort((a, b) => (a.u < b.u ? 1 : a.u > b.u ? -1 : 0));
  const byId = new Map(allNow.map(b => [b.id, b]));
  // w: how many of an item's versions are filed but not yet read (提案 in the funnel).
  for (const it of items) it.w = it.ids.filter(id => byId.get(id) && stageOf(byId.get(id).st).stage === 0).length || undefined;
  for (const it of items) await writeFile(`${out}bills/item/${encodeURIComponent(it.k.replace(':', '-'))}.json`, JSON.stringify(it.ids.map(id => byId.get(id))));
  await writeFile(out + 'bills/items.json', JSON.stringify({ term, built: new Date().toISOString(), bills: billCounts(allNow), items: items.map(({ ids, ...it }) => it) }));
  billNote = `${all.length} bills in term ${term} (${fresh.length} fetched${since ? ` since ${since}` : ', full'}), ${items.length} tracked items`;
}
console.log(billNote);

// ---- 預告: ministries' draft amendments open for comment (join.gov.tw) ----
let noticeNote = 'notices off';
if (args.notices !== 'off') {
  const prevN = await prevJson('bills/notices.json');
  let fresh = [];
  // Whether the closed ones back to the term's start are all in (once done, daily runs read only the newest).
  let history = Boolean(prevN?.history);
  const join = async (type, page) => {
    const r = await fetch(noticesUrl(type, page), { headers: { 'User-Agent': 'Mozilla/5.0 (Orbit Law; +https://orbit.jaypengx.com/law/)' }, signal: AbortSignal.timeout(90_000) });
    if (!r.ok) throw new Error(`join.gov.tw ${r.status}`);
    return r.json();
  };
  try {
    const names = nameMap(index.laws);
    const keep = list => list.map(x => compactNotice(x, names)).filter(Boolean);
    fresh = keep((await join('nonfinish', 1)).result || []);
    // Closed ones, newest first, back to a week before the last build (the
    // first time: back to the start of the current 立法院 term, 2024-02).
    const since = history && prevN.built ? twDay(new Date(prevN.built).getTime() - 7 * 864e5) : '2024-02-01';
    let pages = 0;
    for (let page = 1; page <= 20; page++, pages++) {
      const list = (await join('history', page)).result || [];
      fresh.push(...keep(list));
      if (list.length < 200 || twDay(list[list.length - 1].publishDate) < since) {
        history = true;
        break;
      }
    }
    noticeNote = `${fresh.length} 預告 naming a law (open, and closed since ${since}: ${pages + 1} pages)`;
  } catch (e) {
    // join.gov.tw down: last build's list stays.
    noticeNote = `join.gov.tw failed (${e.message}): carried over`;
  }
  const notices = mergeNotices(prevN?.notices, fresh);
  await mkdir(out + 'bills', { recursive: true });
  await writeFile(out + 'bills/notices.json', JSON.stringify({ built: new Date().toISOString(), history, notices }));
  noticeNote += `; ${notices.length} kept`;
}
console.log(noticeNote);
console.log(`${laws.length} laws (${enByCode.size} in English), ${orders.length} regulations, ${found.length} changed since the last build, ${changes.items.length} in 修法追蹤`);
