// What an AI app can ask of Orbit Law (Orbit-Core's connector, mcp/law.js), answered by the app's own
// code and the data its screens are drawn from. Deployed with the site as a private Worker (Orbit-Core
// deploy/ask-worker.mjs); nothing here knows who asks or keeps what was asked. Orbit's own AI (問法律)
// is not offered: the AI that asks gets the articles, rulings and bills themselves.
//   search {q, kind, limit}           everything at once, as the app's one search
//   law {law, articles, find, part}   a law, 命令, 行政規則 or 地方法規: its text, 沿革, 修正, 子法, rulings, bills
//   ruling {id}, rulings {q, court}   a judgment or 憲法法庭 ruling; courts, matters and case numbers
//   bill {id, part}                   where it stands, why, what it changes
//   person {name}, council {name…}    a 立委; a county council, a councillor, a 代表會
//   now {what, q, date}               議程, 三讀, 表決, 修法, 預告, 預算
import { say, tidy } from '#kit/ask.mjs';
import { siteReader } from '#kit/data-pack.mjs';
import { rankLaws, parseJump, likelyLaw } from './public/lib/search.mjs';
import { expand, concepts, lawGroups, orderLaws, phraseHits, rankArticles, QUICK_EN } from './public/lib/find.mjs';
import { searchText } from './public/lib/fulltext.mjs';
import { COMMON } from './public/lib/foryou.mjs';
import { ruleParts, ruleFile, isRule, localKindOf, partLabel } from './public/lib/kinds.mjs';
import { ruleDoc } from './public/lib/rule-doc.mjs';
import { parseHistory } from './public/lib/history.mjs';
import { STAGES, PASSED, PROMULGATED, whyOf, articlesOfTitle } from './public/lib/bills.mjs';
import { whereNow, stageShort } from './public/lib/cards.mjs';
import { courtOf, caseNo, caseQuery, caseMatch, rulingUrl, lowCode, lowCourtName, COURTS } from './public/lib/rulings.mjs';
import { isCons, consLabel, consOfJid } from './public/lib/cons.mjs';
import { readJudgment, outcome, partiesLine } from './public/lib/judgment.mjs';
import { readPage, pageUrl } from './public/lib/reader.mjs';
import { personVotes, alignment, pctText, voteWhat, gazetteUrl, ivodUrl, nameKey } from './public/lib/ly.mjs';
import { money, budgetSteps, roadSteps, change } from './public/lib/budget.mjs';
import { noticeUrl, isOpen } from './public/lib/notices.mjs';
import { compactMeet, meetsUrl, withCopy, sittings, meetState, liveOf, twNow, meetLead } from './public/lib/agenda.mjs';
import { ccSearch, ccSpeech, ccBill, theirBills, speechesOf, compactCouncilBill, newestBills, councilState, isLocalCouncil, OUTCOME, zhName } from './public/lib/council.mjs';
import { dayOffOn, loadDayOff } from '#kit/dayoff.mjs';
import * as kit from '#kit/orbit.mjs';

const APP = 'https://orbit.jaypengx.com/law/';
const data = siteReader('./data/');
const soft = p => data(p).catch(() => null);
const need = async (p, what) => (await soft(p)) || Promise.reject(say(`${what} can’t be read just now. Try again in a minute.`));
const wait = ms => AbortSignal.timeout(ms);
const json = (url, ms = 9000) => fetch(url, { signal: wait(ms) }).then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
const day = s => String(s || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
const line = (s, n = 200) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const half = s => String(s ?? '').replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).trim();
const clampN = (n, lo, hi, d) => Math.min(hi, Math.max(lo, Math.round(Number(n)) || d));
const party = p => p || '無黨籍';

// The index's rows, by name and code (read again with the data: siteReader keeps it fresh).
let idx = null;
async function rowsOf() {
  // (命令 have an index of their own, after the laws': the full-text ids count places in the two together.)
  const [j, o] = await Promise.all([need('index.json', 'The laws'), need('orders.json', 'The laws')]);
  if (idx?.of !== j || idx.and !== o) {
    const rows = [...j.laws, ...o.laws];
    idx = { of: j, and: o, rows, by: new Map(rows.map(r => [r[0], r])) };
  }
  return idx;
}
const nameAt = p => idx?.by.get(p)?.[1] || p;
const artUrl = (p, k) => `${APP}#law=${encodeURIComponent(p)}${k ? `&a=${encodeURIComponent(k)}` : ''}`;
const billUrl = k => `${APP}#item=${String(k).replace(':', '-')}`;
const rulingLink = id => `${APP}#r=${encodeURIComponent(id)}`;
// '10-1' is 第10條之1; '10–20', '10~20', '10 to 20' is a run of them.
const cnArt = s => articlesOfTitle(/條/.test(s) ? s : `第${s}條`)[0];
const artSaid = k => partLabel(k).replace(/^第 (\d+)-(\d+) 條$/, '第 $1 條之 $2');

// ---- a law ---------------------------------------------------------------------------------

async function docOf(p) {
  if (!isRule(p)) return soft(`law/${p}.json`);
  const { dir, id } = ruleParts(p);
  const f = await soft(`${dir}/text/${ruleFile(id)}.json`);
  return f ? { ...ruleDoc(f, p, { sub: f.k || (dir === 'local' ? localKindOf(f.n) : '行政規則') }), src: f.url, x: f.x, basis: f.B, sum: f.s } : null;
}
const ruleNames = async dir => (await soft(`${dir}/names.json`)) || [];
const ruleRow = (dir, r) => ({ law: `${dir}:${r[0]}`, name: r[1], by: r[2] });
// The law a person means: a code, a rule's id, or a name (民法, 勞基法, Civil Code), perhaps with its article (民法184).
async function lawNamed(q) {
  const { rows, by } = await rowsOf();
  const s = half(q);
  const code = s.toUpperCase();
  if (by.has(code)) return { p: code };
  if (isRule(s)) return { p: s };
  if (!s) throw say('Give a law: its name (民法, 勞基法, Civil Code) or its 全國法規資料庫 code.');
  const jump = parseJump(rows, s);
  if (jump) return { p: jump.row[0], key: jump.key };
  const one = likelyLaw(rows, s);
  if (one) return { p: one[0] };
  const near = rankLaws(rows, s, 6);
  if (near[0] && near[0][0] <= 2) return { p: near[0][1][0], also: near.slice(1).map(x => x[1][1]) };
  // (A city's or a ministry's rule, by its whole name or the only one that holds it.)
  for (const dir of ['local', 'agency']) {
    const hit = (await ruleNames(dir)).filter(r => r[1].includes(s));
    const it = hit.find(r => r[1] === s) || (hit.length === 1 && hit[0]);
    if (it) return { p: `${dir}:${it[0]}` };
  }
  throw say(`No law by that name.${near.length ? ` Did you mean ${near.map(x => x[1][1]).slice(0, 4).join('、')}?` : ' Search for it by its subject instead.'}`);
}
const CITE = 60;
const rowRuling = ([id, d, t]) => tidy({ id, court: courtName(id), no: consOfJid(id) ? undefined : caseNo(id), date: d, matter: t });
const courtName = id => (isCons(id) ? '憲法法庭' : COURTS[courtOf(id)]?.[0] || lowCourtName(lowCode(id)) || undefined);
const jidDay = id => (/,(\d{8}),/.exec(id)?.[1] || '').replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');

async function law({ law: q, articles, find, part = 'text', limit }) {
  const got = await lawNamed(q);
  const p = got.p;
  const doc = await docOf(p);
  if (!doc) throw say('That law can’t be read just now, or it is no longer kept. Search for it by name.');
  const unit = doc.unit || '條';
  const arts = doc.a.filter(a => a[0] === 'A');
  const by = new Map(arts.map(a => [a[1], a]));
  const said = k => (unit === '點' ? partLabel(k, '點') : artSaid(k));
  const head = tidy({ law: p, name: doc.n, level: doc.l, category: part === 'text' ? line(doc.c, 60) : undefined, amended: day(doc.m), inForce: doc.ab ? '已廢止' : undefined, effective: part === 'text' ? line(doc.eff, 160) : undefined, articles: arts.length, about: line(doc.sum, 160), otherNames: got.also, url: isRule(p) ? doc.src || APP : artUrl(p) });
  // Which articles were asked for.
  const want = [];
  const miss = [];
  for (const raw of [...(Array.isArray(articles) ? articles : articles ? String(articles).split(/[,，、;；]/) : []), ...(got.key && !articles?.length ? [got.key] : [])]) {
    const s = half(raw).replace(/\s*(?:to|至|到)\s*/i, '~').replace(/[–—～]/g, '~');
    const run = s.match(/^第?(\d+(?:-\d+)?)條?~第?(\d+(?:-\d+)?)條?$/) || (!by.has(s) && s.match(/^(\d+)-(\d+)$/) && Number(s.split('-')[1]) > Number(s.split('-')[0]) ? [s, ...s.split('-')] : null);
    if (run) {
      const from = arts.findIndex(a => a[1] === run[1]);
      const to = arts.findLastIndex(a => a[1] === run[2] || a[1].startsWith(`${run[2]}-`));
      if (from >= 0 && to >= from) want.push(...arts.slice(from, to + 1).map(a => a[1]));
      else miss.push(raw);
      continue;
    }
    const k = by.has(s) ? s : cnArt(s) || s;
    by.has(k) ? want.push(k) : miss.push(raw);
  }
  const keys = [...new Set(want)];
  const missing = miss.length ? { notInThisLaw: miss.map(String) } : {};
  if (part === 'history') return { ...head, history: parseHistory(doc.h).reverse().slice(0, clampN(limit, 1, 60, 20)).map(e => tidy({ date: e.date, what: e.acts.map(a => [a.act, a.whole ? `全文 ${a.whole} 條` : '', a.arts.length ? `第 ${a.arts.slice(0, 40).join('、')} 條${a.arts.length > 40 ? `等 ${a.arts.length} 條` : ''}` : ''].filter(Boolean).join(' ')), notes: e.notes.map(n => line(n, 160)) })), ...(isRule(p) ? { note: 'A local or ministry rule’s own history isn’t kept; changes has its last amendment.' } : {}) };
  if (part === 'changes') {
    const d = isRule(p) ? doc.x : await soft(`diff/${p}.json`);
    if (!d) return { ...head, note: 'No amendment seen in the last 120 days. part "history" has every earlier one.' };
    const list = Object.entries(d.arts || {}).filter(([k]) => !keys.length || keys.includes(k));
    return { ...head, amended: day(d.m), before: day(d.was), changed: list.slice(0, clampN(limit, 1, 40, 12)).map(([k, [was, now]]) => tidy({ article: said(k), what: !was ? '增訂' : !now ? '刪除' : '修正', was, now })), more: Math.max(0, list.length - clampN(limit, 1, 40, 12)) || undefined };
  }
  if (part === 'regulations') {
    const [d, local] = await Promise.all([isRule(p) ? null : soft(`deleg/${p}.json`), isRule(p) ? null : soft(`local/law/${p}.json`)]);
    const under = Object.entries(d?.to || {}).filter(([k]) => !keys.length || keys.includes(k)).map(([k, l]) => ({ article: said(k), made: l.map(([c, n]) => ({ law: c, name: n })) }));
    return tidy({ ...head, madeUnderIt: under, alsoUnderIt: keys.length ? [] : (d?.rest || []).map(([c, n]) => ({ law: c, name: n })), madeUnder: [...(d?.from || []), ...(doc.basis || []).map(b => b.split(':'))].map(x => tidy({ law: x[0], name: nameAt(x[0]), article: x[1] && /^\d/.test(x[1]) ? artSaid(x[1]) : undefined })), local: Array.isArray(local) ? local.slice(0, 12).map(r => ({ law: `local:${r[0]}`, name: r[1], by: r[2] })) : [], note: under.length || d?.from?.length || doc.basis?.length ? undefined : 'No regulation is known to be made under it.' });
  }
  if (part === 'rulings') {
    if (isRule(p)) return { ...head, note: 'Rulings are kept for laws, not for local or ministry rules.' };
    const [top, low, consBy, consAll] = await Promise.all([soft(`rulings/${p}.json`), soft(`rulings/low/law/${p}.json`), soft('cons/laws.json'), soft('cons/index.json')]);
    const consId = new Map((consAll?.items || []).map(r => [r[0], r]));
    const n = clampN(limit, 1, 30, 8);
    const pick = o => [...new Map((keys.length ? keys : Object.keys(o || {})).flatMap(k => (o?.[k] || []).map(r => [r[0], [...r.slice(0, 3)]]))).values()].sort((a, b) => (a[1] < b[1] ? 1 : -1));
    const cons = [...new Set(keys.length ? keys.flatMap(k => consBy?.[p]?.[k] || []) : consBy?.[p]?.['#'] || [])].map(id => consId.get(id)).filter(Boolean);
    const [t, l] = [pick(top), pick(low)];
    return tidy({ ...head, onArticles: keys.map(said), constitutionalCourt: cons.slice(0, n).map(consShort), topCourts: t.slice(0, n).map(rowRuling), topCourtsFound: t.length, highAndDistrict: l.slice(0, n).map(rowRuling), next: 'law_read with a ruling’s id reads it.', note: cons.length + t.length + l.length ? 'Top courts since 2023, the newest per article; lower courts’ newest per article.' : 'No ruling kept cites this.' });
  }
  if (part === 'bills') {
    const items = ((await soft('bills/items.json'))?.items || []).filter(it => (it.p && it.p === p) || it.n === doc.n);
    return { ...head, bills: items.map(billShort), ...(items.length ? {} : { note: 'No bill on it this term.' }) };
  }
  if (part === 'english') {
    const e = isRule(p) ? null : await soft(`en/${p}.json`);
    if (!e) return { ...head, note: 'No official English translation is kept for this one.' };
    const list = e.a.filter(a => a[0] === 'A');
    const show = keys.length ? list.filter(a => keys.includes(a[1])) : list;
    return { ...head, english: e.n, ...cut(show, a => ({ article: `Article ${a[1]}`, text: a[2] })), ...missing };
  }
  // Its text: the articles asked for, the ones a subject is in, all of a short law, or a long one's contents.
  if (keys.length) {
    const cited = await related(p, keys);
    return { ...head, ...cut(keys.map(k => by.get(k)), a => tidy({ article: said(a[1]), chapter: chapterOf(doc, a[1]), text: a[2], ...cited(a[1]), url: isRule(p) ? undefined : artUrl(p, a[1]) })), ...missing };
  }
  if (find) {
    const ideas = concepts(find);
    const hit = rankArticles(doc, arts.map((_, i) => i), ideas.length ? ideas : [expand(find)]).filter(a => a.has > 0);
    return { ...head, find, found: hit.length, ...cut(hit.slice(0, clampN(limit, 1, 20, 6)), a => ({ article: said(a.key), chapter: chapterOf(doc, a.key), text: a.text, ...(isRule(p) ? {} : { url: artUrl(p, a.key) }) })), ...(hit.length ? {} : { note: 'No article says this in those words; try the law’s own word, or search all laws.' }) };
  }
  if (arts.reduce((n, a) => n + a[2].length, 0) <= 6000) return { ...head, ...cut(arts, a => ({ article: said(a[1]), text: a[2] })), ...missing };
  const chapters = [];
  for (const a of doc.a) {
    if (a[0] === 'C') chapters.push({ title: line(a[2], 60), from: '', to: '' });
    else if (chapters.length) {
      const c = chapters.at(-1);
      c.from ||= a[1];
      c.to = a[1];
    }
  }
  return { ...head, contents: chapters.slice(0, 120).map(c => `${c.title}${c.from ? `（${c.from}${c.to !== c.from ? `–${c.to}` : ''}）` : ''}`), first: arts.slice(0, 3).map(a => ({ article: said(a[1]), text: a[2] })), ...missing, next: 'A long law: ask for articles ("184", "10-1" for 第10條之1, "20~30") or give `find`, a subject in it.' };
}
// Articles until the answer is long enough; how many were left.
function cut(list, make, max = 14_000) {
  const out = [];
  let n = 0;
  for (const a of list) {
    const x = make(a);
    n += String(x.text || '').length + 60;
    if (n > max && out.length) return { text: out, more: `${list.length - out.length} more articles; ask for them by number.` };
    out.push(x);
  }
  return { text: out };
}
function chapterOf(doc, key) {
  const at = doc.a.findIndex(a => a[0] === 'A' && a[1] === key);
  for (let i = at; i >= 0; i--) if (doc.a[i][0] === 'C') return line(doc.a[i][2], 60);
  return undefined;
}
// What hangs on an article: its 子法, 憲法法庭 rulings, how many top-court ones (told only when there are some).
async function related(p, keys) {
  if (isRule(p) || keys.length > 12) return () => ({});
  const [deleg, consBy, top] = await Promise.all([soft(`deleg/${p}.json`), soft('cons/laws.json'), keys.length <= 3 ? soft(`rulings/${p}.json`) : null]);
  return k => ({ regulations: (deleg?.to?.[k] || []).map(([c, n]) => ({ law: c, name: n })), constitutionalCourt: (consBy?.[p]?.[k] || []).slice(0, 6).map(id => ({ id, name: consLabel(id) })), topCourtRulings: top?.[k]?.length });
}

// ---- rulings -------------------------------------------------------------------------------

const consShort = r => tidy({ id: r[0], no: consLabel(r[0]), name: r[2], date: r[1], issue: line(r[3], 120) });
// 釋字 748, 111憲判8, a bare 748 (as the app's 裁判 search reads it).
function consJump(q) {
  const t = half(q).replace(/\s+/g, '');
  if (isCons(t)) return t;
  let m = /^(?:司法院)?(?:大法官)?釋字?第?(\d{1,3})號?(?:解釋)?$/.exec(t);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 813) return `s${Number(m[1])}`;
  m = /^(\d{3})年?憲判字?第?(\d{1,2})號?$/.exec(t);
  return m ? `j${Number(m[1])}-${Number(m[2])}` : '';
}
async function ruling({ id: q, limit }) {
  await rowsOf().catch(() => null);
  let id = consJump(q) || consOfJid(String(q).trim()) || String(q).trim();
  if (!isCons(id) && !/^[A-Z]{3,5},/.test(id)) {
    const c = caseQuery(half(q));
    const hit = c && ((await soft('rulings/find.json')) || []).find(([j]) => caseMatch(j, c));
    if (!hit) throw say('No ruling by that number is kept. Top courts’ go by number (115台上4682), 憲法法庭’s as 釋字748 or 111憲判8; lower courts’ by the id a search gives.');
    id = hit[0];
  }
  const n = clampN(limit, 1, 60, 12);
  if (isCons(id)) {
    const r = await soft(`cons/${id}.json`);
    if (!r) throw say(`${consLabel(id)} isn’t kept, or can’t be read just now.`);
    const name = c => { const [p, k] = c.split(':'); return `${nameAt(p)}${k ? ` ${artSaid(k)}` : ''}`; };
    return tidy({ id, no: r.label || consLabel(id), name: r.n, court: '憲法法庭', date: r.d, askedBy: r.by, issue: r.issue, held: r.main, reasons: (r.reason || []).slice(0, n).map(x => line(x, 700)), reasonsMore: Math.max(0, (r.reason || []).length - n) || undefined, cites: (r.cites || []).map(name), buildsOn: (r.refs || []).slice(0, 20).map(x => consLabel(x)), answeredByBills: r.bills, url: rulingLink(id), official: r.url });
  }
  const src = rulingUrl(id);
  const j = await json(pageUrl(src), 20_000).catch(() => null);
  if (!j?.html) throw say('The judgment can’t be read from 司法院 just now. Try again in a minute.');
  const r = readJudgment(j.html);
  const head = { id, court: courtName(id), no: r.no || caseNo(id), date: r.date || jidDay(id), url: rulingLink(id), official: src };
  if (!r.main.length) return tidy({ ...head, text: readPage(j.html, src).blocks.map(b => b.t || '').filter(Boolean).join('\n').slice(0, 9000) });
  return tidy({ ...head, title: r.title, outcome: outcome(r.main.join('')).label, parties: partiesLine(r.parties, 4), held: r.main.join('\n').slice(0, 3000), reasons: r.reasons.slice(0, n).map(x => line(x.text, 900)), reasonsMore: Math.max(0, r.reasons.length - n) || undefined, judges: r.judges });
}
async function rulingsFound(q, n) {
  const words = q.split(/\s+/).filter(Boolean);
  const hit = t => words.every(w => t.includes(w));
  const c = caseQuery(half(q));
  const [cons, top, low] = await Promise.all([soft('cons/index.json'), soft('rulings/find.json'), c ? null : soft('rulings/low/index.json')]);
  const jump = consJump(q);
  const consHit = (cons?.items || []).filter(r => r[0] === jump || (!c && [...q].length >= 2 && hit(`${consLabel(r[0])}${r[2]}${r[3]}`)));
  const court = (top || []).filter(([id, t]) => (c ? caseMatch(id, c) : !jump && [...q].length >= 2 && hit(t)));
  const matters = c || jump ? [] : (low?.titles || []).filter(([t]) => hit(t));
  return { cons: consHit.slice(0, n).map(consShort), top: court.slice(0, n).map(([id, t]) => rowRuling([id, jidDay(id), t])), topAll: court.length, matters: matters.slice(0, n) };
}
// Judgments by court or matter (案由), or the newest.
async function rulings({ q = '', court = '', limit }) {
  await rowsOf().catch(() => null);
  const n = clampN(limit, 1, 40, 12);
  const s = half(q);
  const where = half(court);
  const ix = await soft('rulings/low/index.json');
  if (where && !/^最高|憲法|^司法院/.test(where)) {
    const c = (ix?.courts || []).find(x => x[0] === where.toUpperCase() || x[1] === where) || (ix?.courts || []).find(x => x[1].replace(/臺灣|地方法院|地院/g, '').startsWith(where.replace(/台/g, '臺').replace(/地方法院|地院|法院/g, '')));
    if (!c) throw say(`No court by that name. The courts: ${(ix?.courts || []).map(x => x[1]).slice(0, 40).join('、')}.`);
    const rows = ((await soft(`rulings/low/c/${c[0]}.json`)) || []).filter(r => !s || r[2].includes(s));
    return { court: c[1], judgmentsKept: c[2], newest: rows.slice(0, n).map(rowRuling), ...(rows.length ? {} : { note: 'None of its newest judgments is on that matter.' }) };
  }
  if (!s) {
    const [top, cons] = await Promise.all([soft('rulings/latest.json'), soft('cons/index.json')]);
    return { constitutionalCourt: (cons?.items || []).slice(0, 5).map(consShort), topCourts: (top?.rulings || []).slice(0, n).map(rowRuling), highAndDistrict: (ix?.latest || []).slice(0, n).map(rowRuling), commonMatters: (ix?.titles || []).slice(0, 20).map(([t, k]) => `${t}（${k}）`), courts: (ix?.courts || []).map(c => c[1]) };
  }
  const f = await rulingsFound(s, n);
  const t = f.matters[0];
  const rows = t && !/最高|憲法/.test(where) ? await soft(`rulings/low/t/${t[2]}.json`) : null;
  return tidy({ q: s, constitutionalCourt: f.cons, topCourts: f.top, topCourtsFound: f.topAll, highAndDistrict: (rows || []).slice(0, n).map(([id, d]) => rowRuling([id, d, t[0]])), matters: f.matters.map(([m, k]) => `${m}（${k} 則）`), note: f.cons.length + f.top.length + f.matters.length ? undefined : 'Nothing found. Try a case number (115台上4682), 釋字748, or a word of the matter (詐欺, 離婚).' });
}

// ---- bills, votes, legislators ---------------------------------------------------------------

const stageOfIt = it => (it.dropped ? '已撤回或屆期不續審' : it.held ? `${STAGES[it.stage] || ''}（保留或協商中）` : STAGES[it.stage] || undefined);
const billShort = it => tidy({ id: it.k, name: it.n, stage: stageOfIt(it), passed: it.passed, promulgated: day(it.pub), openVersions: it.open || undefined, articles: Object.keys(it.arts || {}).slice(0, 20).map(k => k), moved: it.u, for: line(it.about, 110), by: (it.by || []).map(([w, c]) => `${w}${c > 1 ? ` ${c}` : ''}`), url: billUrl(it.k) });
async function billItems() {
  return (await need('bills/items.json', 'The bills')).items || [];
}
async function bill({ id: q, part = 'summary', limit }) {
  await rowsOf().catch(() => null);
  const items = await billItems();
  const s = half(q).replace(/^(\d+)-/, '$1:').replace(/(?:部分條文)?(?:修正)?(?:草案)$/, '');
  let it = items.find(x => x.k === s || x.ids?.includes(s));
  if (!it) {
    const words = expand(s);
    const hit = items.filter(x => words.some(w => x.n?.includes(w)) || (x.p && x.p === s));
    const by = hit.length ? hit : items.filter(x => words.some(w => x.about?.includes(w)));
    // (The one that is moving, not one withdrawn; the shorter name is the nearer.)
    by.sort((a, b) => (a.dropped ? 1 : 0) - (b.dropped ? 1 : 0) || (a.n === s ? -1 : b.n === s ? 1 : 0) || a.n.length - b.n.length || (a.u < b.u ? 1 : -1));
    const p = by.length ? null : await lawNamed(s).catch(() => null);
    it = by[0] || (p && items.find(x => x.p === p.p));
    if (!it) throw say('No bill on that this term (the 11th). Try the law’s name, or a word of what it changes.');
    if (by.length > 1 && by[0].n !== s) it = { ...it, others: by.slice(1, 6) };
  }
  const file = await soft(`bills/item/${it.k.replace(':', '-')}.json`);
  const versions = file?.bills || file?.versions || (Array.isArray(file) ? file : []);
  const w = whereNow(it, versions);
  const out = tidy({ ...billShort(it), step: stageShort(it), last: w.last, next: w.next, refused: it.ns ? `行政院不副署（${it.ns.d}）` : undefined, versionsFiled: it.count, law: it.p ? { law: it.p, name: nameAt(it.p) } : undefined, otherMatches: (it.others || []).map(x => ({ id: x.k, name: x.n })) });
  const n = clampN(limit, 1, 40, part === 'changes' ? 10 : 8);
  if (part === 'votes') return { ...out, votes: await votesOf({ p: it.p, name: it.n }, n) };
  const ids = versions.length ? versions : (it.ids || []).map(id => ({ id }));
  const newest = [...ids].sort((a, b) => ((a.d || '') < (b.d || '') ? 1 : -1));
  if (part === 'changes') {
    const v = newest.find(x => x.id === (it.open ? it.top : it.pr?.top || it.top)) || newest[0];
    const rec = v && (await json(`https://v2.ly.govapi.tw/bill/${encodeURIComponent(v.id)}`, 12_000).catch(() => null))?.data;
    const rows = (rec?.['對照表'] || []).flatMap(t => t.rows || []);
    return tidy({ ...out, version: tidy({ id: v?.id, by: line(rec?.['提案單位/提案委員'] || v?.by, 80), filed: rec?.['提案日期'] || v?.d }), changes: rows.slice(0, n).map(r => tidy({ was: r['現行'], now: r['修正'] || r['增訂'], why: line(r['說明'], 400) })), more: Math.max(0, rows.length - n) || undefined, note: rows.length ? undefined : rec ? 'This version has no comparison table.' : 'The bill’s table can’t be read from 立法院 just now.' });
  }
  const recs = await Promise.all(newest.slice(0, 3).map(v => json(`https://v2.ly.govapi.tw/bill/${encodeURIComponent(v.id)}`, 9000).then(r => [v, r?.data], () => [v, null])));
  return tidy({ ...out, why: recs.filter(([, d]) => d && whyOf(d['案由'])).map(([v, d]) => ({ by: line(d['提案單位/提案委員'] || v.by, 60), why: line(whyOf(d['案由']), 400) })), versions: newest.slice(0, n).map(v => tidy({ id: v.id, title: line(v.t, 80), by: line(v.by, 60), filed: v.d, status: v.st })), steps: (newest[0]?.flow || []).map(f => `${f[0]} ${f[2] || ''}`.trim()).slice(-10) });
}
const voteShort = (d, i, side) => {
  const v = d.votes[i];
  const w = voteWhat(v[2]);
  return tidy({ id: v[0], date: v[1], on: w.short?.zh || line(v[2], 120), item: line(String(d.agendas?.[v[3]] || '').replace(/─[^─]*─/g, ''), 100) || (v[7] || []).map(nameAt).join('、'), means: w.zh && w.kind === 'whole' ? w.zh : undefined, movedBy: w.who?.zh, result: v[4].length > v[5].length ? '通過' : '未通過', yes: v[4].length, no: v[5].length, abstain: v[6].length || undefined, voted: side });
};
async function votesOf({ p, name, q }, n) {
  const d = await soft('ly/votes.json');
  if (!d) return [];
  const words = q ? expand(q) : [];
  const on = d.votes.map((v, i) => [v, i]).filter(([v]) => (q ? words.some(w => v[2].includes(w) || (v[7] || []).some(c => nameAt(c).includes(w)) || String(d.agendas?.[v[3]] || '').includes(w)) : (p && (v[7] || []).includes(p)) || (!p && name && v[2].includes(name))));
  // (On one bill: the whole bill's vote first, then the newest.)
  if (!q) on.sort((a, b) => (/全案/.test(b[0][2]) ? 1 : 0) - (/全案/.test(a[0][2]) ? 1 : 0));
  return on.slice(0, n).map(([, i]) => voteShort(d, i));
}
const SIDE = { y: '贊成', n: '反對', a: '棄權', '-': '未投' };
async function person({ name: q, limit, about = '' }) {
  await rowsOf().catch(() => null);
  const ppl = (await need('ly/people.json', 'The legislators')).people || [];
  const s = half(q).replace(/(立法?委員?|立委)$/, '').replace(/台/g, '臺').trim();
  const hits = ppl.filter(x => String(x.id) === s || nameKey(x.n) === nameKey(s) || (s.length >= 2 && (nameKey(x.n).includes(nameKey(s)) || x.area.includes(s) || party(x.party).includes(s))));
  const exact = hits.find(x => String(x.id) === s || nameKey(x.n) === nameKey(s));
  const row = exact || (hits.length === 1 && hits[0]);
  if (!row) {
    if (!hits.length) return null;
    return { found: hits.length, legislators: hits.slice(0, clampN(limit, 1, 60, 40)).map(personShort) };
  }
  const n = clampN(limit, 1, 40, 8);
  const [x, votes] = await Promise.all([soft(`ly/person/${row.id}.json`), soft('ly/votes.json')]);
  const mine = votes ? personVotes(votes, row.n, { from: row.from, to: row.to }) : [];
  const cast = mine.filter(([, m]) => m !== '-');
  const al = votes && cast.length ? alignment(votes, { ...x, ...row }, cast, new Map(ppl.map(p => [p.n, p.caucus || p.party]))) : null;
  const words = about ? expand(about) : [];
  const onIt = t => !words.length || words.some(w => String(t).includes(w));
  const att = x?.attend?.plenary;
  return tidy({
    ...personShort(row),
    attended: att ? `${att[0]} of ${att[1]} floor meetings` : undefined,
    votesWithBloc: al && al.cast >= 10 ? `${pctText(al)}% with ${al.bloc}` : undefined,
    bills: (x?.bills || []).filter(b => onIt(b[2])).slice(0, n).map(b => ({ id: b[0], filed: b[1], title: line(b[2], 100), status: b[3] })),
    wholeBillVotes: cast.filter(([j]) => /全案/.test(votes.votes[j][2]) || (words.length && onIt(`${votes.votes[j][2]}${votes.agendas?.[votes.votes[j][3]] || ''}`))).slice(0, n).map(([j, m]) => voteShort(votes, j, SIDE[m])),
    speeches: about ? [] : (x?.clips || []).slice(0, n).map(c => ({ date: c[0], where: c[1], minutes: Math.round((c[4] || 0) / 60), video: ivodUrl(c[2]) })),
    url: `${APP}#who=${row.id}`
  });
}
const personShort = x => tidy({ id: String(x.id), name: x.n, party: party(x.party), district: x.area, left: x.to, bills: x.counts?.bills, cosigned: x.counts?.cosign, speeches: x.counts?.clips, votes: x.counts?.votes });

// ---- councils --------------------------------------------------------------------------------

async function council({ name = '', about = '', limit }) {
  const idxOf = await need('council/index.json', 'The councils');
  const list = (idxOf.councils || []).filter(isLocalCouncil);
  const today = twNow().day;
  const n = clampN(limit, 1, 40, 12);
  const s = half(name).replace(/台/g, '臺');
  const place = s.replace(/(市民代表會|鄉民代表會|鎮民代表會|區民代表會|代表會|議會|議員|代表)/g, '');
  const stateOf = c => { const st = councilState(c, today); return st.s ? `${st.live ? '開會中' : st.s.from > today ? '下次' : '上次'} ${st.s.n}（${st.s.from}${st.s.to ? `–${st.s.to}` : ''}）` : undefined; };
  if (!s) return { councils: list.map(c => tidy({ name: c.n, term: `第${c.term}屆`, seats: c.seats, now: stateOf(c) })), next: 'Give a council, a councillor, or a township (代表會).' };
  const c = list.find(x => x.c === s || x.n === s || x.city === place || x.city.slice(0, 2) === place || s.startsWith(x.city));
  const rest = c && place.length > c.city.length ? place.slice(c.city.length) : '';
  // A township's 代表會.
  const reps = await soft('council/reps.json');
  const towns = (reps?.places || []).flatMap(p => p.towns.map(t => ({ ...t, city: p.city })));
  const town = (!c || rest) && towns.find(t => t.town === (rest || place) || `${t.city}${t.town}` === place || (place.length >= 2 && t.town.replace(/[鄉鎮市區]$/, '') === (rest || place)));
  if (town) {
    const own = await soft(`council/town/${town.tc}.json`);
    return tidy({ town: `${town.city}${town.town}`, council: own?.n || `${town.town}代表會`, members: town.reps.map(([who, p, area]) => ({ name: who, party: party(p), area })), sessions: (own?.sessions || []).slice(0, 6).map(x => tidy({ name: x.n, from: x.from, to: x.to, items: (x.items || []).slice(0, 8).map(i => line(typeof i === 'string' ? i : i.t || i.n, 100)), agenda: x.agenda?.[0]?.url })), site: own?.site, note: own ? undefined : 'Its own site isn’t read; its members are 中選會’s.' });
  }
  if (c && !rest) {
    const f = await need(`council/${c.c}.json`, 'That council');
    const words = about ? expand(about) : [];
    let bills = f.bills || [];
    if (about) bills = await json(ccSearch(c.c, c.term, about, 40)).then(r => newestBills((r.bills || []).map(compactCouncilBill), f.sessions, 40), () => bills.filter(b => words.some(w => b.t.includes(w))));
    const days = (f.sittings || []).filter(x => x.d >= today).sort((a, b) => (a.d < b.d ? -1 : 1));
    return tidy({ council: c.n, term: `第${c.term}屆`, seats: c.seats, speaker: c.head, deputy: c.deputy, now: stateOf(f), sittings: (days.length ? days : (f.sittings || []).slice(0, 5)).slice(0, n).map(x => tidy({ date: x.d, time: [x.t, x.from].filter(Boolean).join(' '), kind: x.kind, what: line(x.what, 160) })), parties: Object.fromEntries([...(f.people || []).reduce((m, p) => m.set(party(p.party), (m.get(party(p.party)) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1])), councillors: about ? [] : (f.people || []).map(p => `${p.n}（${party(p.party)}，${p.area}）${p.title || ''}`), bills: bills.slice(0, n).map(cbill), site: f.video?.site, note: gapSaid(f) || (about && !bills.length ? 'No bill of this term says that.' : undefined) });
  }
  // A councillor, by name (every council's file is read once; the city narrows it).
  const files = await Promise.all((c ? [c] : list).map(x => soft(`council/${x.c}.json`)));
  const who = rest || s;
  const hit = files.filter(Boolean).flatMap(f => (f.people || []).filter(p => p.n === who || zhName(p.n) === who || (who.length >= 2 && p.n.includes(who))).map(p => [f, p]));
  if (!hit.length) return null;
  if (hit.length > 1) return { found: hit.length, councillors: hit.slice(0, 20).map(([f, p]) => ({ name: p.n, council: f.n, party: party(p.party), area: p.area })) };
  const [f, p] = hit[0];
  const zh = zhName(p.n) || p.n;
  const own = f.own && !f.own.add ? soft(f.own.file).then(r => ({ bills: (r?.rows || []).filter(b => String(b['提案人']).split('、').includes(zh)) })) : json(ccSearch(f.c, f.term, zh, 60));
  const [talk, bills] = await Promise.all([json(ccSpeech(f.c, zh)).catch(() => null), own.catch(() => null)]);
  return tidy({ id: `${f.c}:${p.n}`, name: p.n, council: f.n, party: party(p.party), area: p.area, title: p.title, bills: newestBills(theirBills(bills?.bills || [], zh).map(compactCouncilBill), f.sessions, n).map(cbill), speeches: speechesOf(talk?.meet_transcripts || [], 5).map(m => tidy({ date: m.d, said: m.t, url: m.url })), note: gapSaid(f) || (bills ? undefined : 'Their bills can’t be read just now.') });
}
const gapSaid = f => (Array.isArray(f.gap) ? f.gap[0] : f.gap);
const cbill = b => tidy({ id: b.id, about: b.t, by: b.by, kind: b.cat, result: OUTCOME[b.out]?.[0], date: b.d });
async function councilBill({ id }) {
  const b = (await json(ccBill(id)).catch(() => null))?.data;
  if (!b) throw say('That council bill can’t be read just now.');
  return tidy({ id, about: b['案由'], why: line(b['說明'], 2000), asks: line(b['辦法'], 1000), by: b['提案人'] || b['提案單位'], cosigned: line(b['連署人'], 200), review: line(b['審查意見'], 400), decided: line(b['議決'], 400), date: b['議決日期'], session: b['會期名稱'], source: b['來源網址'] });
}

// ---- what's happening ------------------------------------------------------------------------

async function now({ what = 'week', q = '', date = '', limit }) {
  await rowsOf().catch(() => null);
  const today = twNow().day;
  const n = clampN(limit, 1, 40, 12);
  const words = q ? expand(q) : [];
  const on = t => !words.length || words.some(w => String(t || '').includes(w));
  const since = new Date(Date.parse(today) - 7 * 864e5).toISOString().slice(0, 10);
  const passed = async (from, k) => (await billItems()).filter(it => !it.dropped && it.passed >= from && on(`${it.n}${it.about}`)).sort((a, b) => (a.passed < b.passed ? 1 : -1)).slice(0, k).map(it => billShort({ ...it, stage: it.pub ? PROMULGATED : PASSED, held: false, about: it.pr?.about || it.about }));
  const changes = async k => ((await soft('changes.json'))?.items || []).filter(c => on(c.n)).slice(0, k).map(c => tidy({ law: c.p, name: c.n, amended: day(c.m), added: c.added, changed: c.amended, removed: c.removed }));
  const notices = async (k, all) => ((await soft('bills/notices.json'))?.notices || []).filter(x => (all || isOpen(x, today)) && on(`${x.t}${x.gov}${x.s || ''}`)).slice(0, k).map(x => tidy({ title: x.t, by: x.gov, commentBy: x.to, from: x.from, why: line(x.s, 200), laws: (x.laws || []).map(p => ({ law: p, name: nameAt(p) })), url: noticeUrl(x.id) }));
  if (what === 'agenda') {
    const d = date || today;
    const [copy, live, back] = await Promise.all([need('ly/agenda.json', 'The agenda'), json(`${kit.API}/law-live`, 6000).catch(() => null), d < today ? soft('ly/agenda-past.json') : null]);
    let meets = [...copy.meets, ...(back?.meets || [])];
    // (Read again from 立法院, as the app does: a meeting added or moved since the night.)
    try {
      const read = full => json(meetsUrl(today, { full }), 8000).then(r => (r.meets || []).map(compactMeet));
      const fresh = withCopy(await read(false), copy.meets) || (await read(true));
      const ids = new Set(fresh.map(m => m.id));
      meets = [...meets.filter(m => !ids.has(m.id)), ...fresh];
    } catch {}
    const rooms = live?.rooms || [];
    const freshLive = Boolean(live?.at) && Date.now() - Date.parse(live.at) < 30 * 60e3;
    const off = await loadDayOff({ county: '臺北市' }).then(() => dayOffOn(today, { county: '臺北市' }, 'work'), () => null);
    const all = sittings(meets).filter(x => (date ? x.d === d : x.d >= d) && on(`${x.m.title}${x.m.why}${(x.m.bills || []).map(b => b.t).join('')}`));
    const STATE = { live: '進行中', break: '休息中', sched: '排定時間內', later: '今天稍後', done: '已散會', off: '取消或停會', past: '已開過', ahead: '排定' };
    return { from: d, sittings: all.slice(0, n).map(x => { const room = liveOf(rooms, x.m, x); return tidy({ date: x.d, time: [x.from, x.to].filter(Boolean).join('–'), kind: x.m.kind, unit: x.m.room, place: x.place, state: STATE[meetState(x, room, new Date(), freshLive, x.d === today ? off : null)], about: line(meetLead(x.m.why) || x.m.why || x.m.title, 260), bills: (x.m.bills || []).slice(0, 8).map(b => line(b.t, 70)), billsInAll: x.m.bills?.length > 8 ? x.m.bills.length : undefined, video: x.m.videos?.[0], agenda: x.ppg }); }), ...(all.length ? {} : { note: q ? 'No sitting listed on that.' : '立法院 has no sitting listed for then.' }) };
  }
  if (what === 'passed') return { passed: await passed(date || (q ? '2024-02-01' : new Date(Date.parse(today) - 45 * 864e5).toISOString().slice(0, 10)), n), since: date || undefined };
  if (what === 'bills') return { bills: (await billItems()).filter(it => !it.dropped && on(`${it.n}${it.about}`) && (!date || it.u >= date)).sort((a, b) => (a.u < b.u ? 1 : -1)).slice(0, n).map(billShort) };
  if (what === 'votes') {
    const d = await need('ly/votes.json', 'The votes');
    const list = q ? await votesOf({ q }, n) : d.votes.map((v, i) => [v, i]).filter(([v]) => !date || v[1] === date).slice(0, n).map(([, i]) => voteShort(d, i));
    return { votes: list, newest: d.votes[0]?.[1], note: list.length ? 'Roll-call votes run about a week behind.' : 'No roll-call vote found on that.' };
  }
  if (what === 'vote') return vote(q);
  if (what === 'amended') return { amended: await changes(n), note: 'Laws and regulations changed in the last 120 days, newest first.' };
  if (what === 'notices') return { openForComment: await notices(n), ...(q ? { closed: (await notices(n, true)).filter(x => x.commentBy < today) } : {}) };
  if (what === 'budget') return budget(q, n);
  if (what === 'councils') {
    const a = await soft('council/agenda.json');
    const names = new Map(((await soft('council/index.json'))?.councils || []).map(c => [c.c, c.n]));
    return { sittings: (a?.rows || []).filter(r => r.d >= (date || today) && on(`${names.get(r.c)}${r.what}`)).slice(0, n).map(r => tidy({ council: names.get(r.c), date: r.d, time: [r.t, r.from].filter(Boolean).join(' '), kind: r.kind, what: line(r.what, 160) })) };
  }
  const [p, c, no, ag] = await Promise.all([passed(since, 8), changes(8), notices(5), now({ what: 'agenda', limit: 5 }).catch(() => null)]);
  return { passedThisWeek: p, amended: c, openForComment: no, nextSittings: ag?.sittings, note: 'More of each: what = passed, amended, notices, agenda, votes, budget, councils.' };
}
// One vote: every name on each side, and how each party went.
async function vote(id) {
  const [d, ppl] = await Promise.all([need('ly/votes.json', 'The votes'), soft('ly/people.json')]);
  const i = d.votes.findIndex(v => v[0] === id);
  if (i < 0) throw say('No vote with that id; what "votes" lists them.');
  const v = d.votes[i];
  const of = new Map((ppl?.people || []).map(x => [x.n, party(x.party)]));
  const by = {};
  [[4, '贊成'], [5, '反對'], [6, '棄權']].forEach(([k, side]) => v[k].forEach(j => { const p = of.get(d.names[j]) || '其他'; (by[p] ||= {})[side] = (by[p][side] || 0) + 1; }));
  return tidy({ ...voteShort(d, i), asked: v[2], byParty: by, yesNames: v[4].map(j => d.names[j]), noNames: v[5].map(j => d.names[j]), abstainNames: v[6].map(j => d.names[j]), source: gazetteUrl(v[0]) });
}
async function budget(q, n) {
  const all = (await need('ly/budget.json', 'The budgets')).budgets || [];
  const y = /(\d{3})/.exec(half(q))?.[1] || (/20\d\d/.test(q) ? String(Number(q.match(/20\d\d/)[0]) - 1911) : '');
  const list = all.filter(b => !q || (y && b.k.startsWith(y)) || b.title.includes(half(q)));
  const one = list.length && (q || !list[0]) ? list : all.slice(0, 1);
  const say2 = b => {
    const m = b.money;
    return tidy({ title: b.title, stage: b.stage, done: b.done, first: b.first, last: b.last, step: roadSteps(b.k)[budgetSteps(b.flow, b.first).now]?.[0], total: m && money(m.total), asked: m && money(m.asked), cut: m && money(m.cut), against: m?.prev ? `去年 ${money(m.prev)}（${change(m.total, m.prev)}）` : undefined, revenue: m && money(m.rev), byPurpose: (m?.fn || []).map(([k, v]) => `${k} ${money(v)}`), byMinistry: (m?.top || []).slice(0, n).map(([k, v, was]) => `${k} ${money(v)}${was ? `（${change(v, was)}）` : ''}`), biggestCuts: (m?.cuts || []).slice(0, 8).map(([k, v]) => `${k} ${money(v)}`), url: `${APP}#budget=${encodeURIComponent(b.k)}` });
  };
  return { budgets: one.slice(0, 4).map(say2), ...(q ? {} : { others: all.slice(1).map(b => `${b.title}（${b.stage}）`).slice(0, 12) }) };
}

// ---- one search ------------------------------------------------------------------------------

async function search({ q, kind = '', limit }) {
  // (An everyday question in English, "drunk driving": its Chinese word, the laws are in Chinese.)
  const en = half(q).toLowerCase();
  const s = Object.keys(QUICK_EN).find(k => QUICK_EN[k].toLowerCase() === en) || half(q);
  if (!s) throw say('Give words to search for.');
  const n = clampN(limit, 1, 20, kind ? 12 : 5);
  const { rows, by } = await rowsOf();
  const terms = expand(s);
  const jump = consJump(s) ? null : parseJump(rows, s);
  // (An article named outright, 民法184, is the answer.)
  const want = k => (kind ? kind === k : !jump);
  const ideas0 = { ideas: concepts(s) };
  const byName = (list, k) => {
    const hit = [];
    for (const t of terms) for (const [score, r] of rankLaws(list, t, k, ideas0)) if (score < 4 && !hit.includes(r)) hit.push(r);
    return hit;
  };
  const exact = jump ? jump.row : likelyLaw(rows, s);
  const named = byName(rows, 30).filter(r => r !== exact);
  if (exact && !terms.some(t => exact[1].includes(t))) terms.push(exact[1]);
  const lawRow = r => tidy({ law: r[0], name: r[1], level: r[2], amended: day(r[4]), inForce: r[5] ? '已廢止' : undefined, articles: r[7] });
  const answer = async () => {
    // The articles that answer the words people use (made ahead), then what the articles themselves say, best first.
    if (!(want('article') || !kind) || [...s].length < 2 || jump) return [];
    const [phrases, whole] = await Promise.all([soft('ai/phrases.json'), hitsOf(terms)]);
    const ideas = concepts(s, whole.length);
    const hits = ideas.length === 1 && ideas[0].join() === terms.join() ? [whole] : await Promise.all(ideas.map(hitsOf));
    const groups = lawGroups(hits, rows, { common: COMMON }).filter(g => g.row !== exact).slice(0, 6);
    const files = await Promise.all(groups.map(g => soft(`law/${g.row[0]}.json`)));
    const top = orderLaws(groups.map((g, i) => ({ ...g, file: files[i] })), ideas, { df: hits.map(h => h.length), N: rows.reduce((k, r) => k + (Number(r[7]) || 0), 0), common: COMMON });
    const out = [];
    for (const { p, k } of phraseHits(phrases || [], s).filter(x => by.has(x.p))) {
      const f = await soft(`law/${p}.json`);
      const a = f?.a.find(x => x[0] === 'A' && x[1] === k);
      if (a) out.push({ law: p, name: f.n, article: k, text: line(a[2], 400), url: artUrl(p, k) });
    }
    top.slice(0, 4).forEach((g, i) => g.arts.slice(0, i ? 2 : 4).forEach(a => out.some(o => o.law === g.row[0] && o.article === a.key) || out.push({ law: g.row[0], name: g.row[1], article: a.key, text: line(a.text, 300), url: artUrl(g.row[0], a.key) })));
    return out.slice(0, kind ? n : 8);
  };
  const rules = async (dir, k) => {
    if (!want(k) || [...s].length < 2) return [];
    const list = await ruleNames(dir);
    const hit = byName(list, 30);
    for (const r of list) if (hit.length < n && !hit.includes(r) && (r[5]?.some?.(w => terms.some(t => t.length >= 2 && w.includes(t))) || (dir === 'local' && s.length > 2 && `${r[2]}${r[1]}`.includes(s.replace(/\s+/g, ''))))) hit.push(r);
    // (臺中市 租金: the city narrows, the rest is the subject.)
    const city = dir === 'local' && s.replace(/台/g, '臺').match(/^(..[市縣])\s*(.{2,})$/);
    const own = city ? list.filter(r => r[2] === city[1] && expand(city[2]).some(t => r[1].includes(t))) : [];
    return [...new Set([...own, ...hit])].slice(0, n).map(r => ruleRow(dir, r));
  };
  const bills = async () => {
    if (!want('bill')) return [];
    const items = await billItems().catch(() => []);
    const a = items.filter(it => terms.some(t => it.n?.includes(t)));
    return [...a, ...items.filter(it => !a.includes(it) && terms.some(t => it.about?.includes(t)))].filter(it => !it.dropped).slice(0, n).map(it => { const { by: _by, articles: _a, ...b } = billShort(it); return b; });
  };
  const people = async () => {
    if (!want('legislator') || [...s].length < 2) return [];
    return ((await soft('ly/people.json'))?.people || []).filter(x => !x.to && (x.n.includes(s) || x.area.includes(s.replace(/台/g, '臺')))).slice(0, n).map(personShort);
  };
  const [articles, agency, local, billHits, ppl, r] = await Promise.all([answer(), rules('agency', 'agency'), rules('local', 'local'), bills(), people(), want('ruling') ? rulingsFound(s, kind ? n : 3) : null]);
  const goTo = jump && (await docOf(jump.row[0]))?.a.find(a => a[0] === 'A' && a[1] === jump.key);
  const out = tidy({
    article: goTo ? { law: jump.row[0], name: jump.row[1], article: artSaid(jump.key), text: goTo[2], url: artUrl(jump.row[0], jump.key) } : undefined,
    law: want('law') && exact && !goTo ? lawRow(exact) : undefined,
    articles,
    laws: want('law') ? named.filter(x => x[2] !== '命令').slice(0, n).map(lawRow) : [],
    regulations: want('law') ? named.filter(x => x[2] === '命令').slice(0, n).map(lawRow) : [],
    ministryRules: agency,
    localRules: local,
    bills: billHits,
    rulings: r ? tidy({ constitutionalCourt: r.cons, topCourts: r.top, lowerCourtMatters: r.matters.map(([m, k]) => `${m}（${k} 則）`) }) : undefined,
    legislators: ppl
  });
  return Object.keys(out).length ? out : { note: 'Nothing found. Try the law’s own words in Chinese, or a shorter one (押金, 加班費, 個資).' };
}
const hitsOf = async ws => [...new Set((await Promise.all(ws.map(w => searchText(w, k => data(`text/${k}.json`)).catch(() => [])))).flat())];

export default { search, law, ruling, rulings, bill, person, council, councilBill, now };
