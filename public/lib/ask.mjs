// 白話解釋: the proxy's /law-ask (Orbit-Core) reads the articles itself
// from this site and answers only from them, every point citing an article
// it was given. Asked only on a tap; the same question on the same law
// version is answered from its cache, free. Behind the Pass: each call
// carries this app's session (passFetch), counted per Pass a day.
//   mode 'bill': what a bill's 對照表 changes; mode 'diff': what the latest
//   amendment changed (data/diff/<p>.json); mode 'ruling': one ruling, from
//   its own paragraphs; mode 'town': one member's 總質詢 at a 代表會, from
//   this site's reading of the transcript (data/council/town/).

import * as kit from '#kit/orbit.mjs';

// (api.<domain> on the family's own domain: the kit's API, kit/domain.mjs.)
export const ASK_URL = `${kit.API}/law-ask`;
export const MAX_Q = 300;

// A Worker call signed with the Orbit Law session (qt), sent as text/plain
// (no preflight); a 401 is asked once more with a new token. `s`: orbitSession.
export function passFetch(s, fetcher = globalThis.fetch) {
  const token = renew => (s?.ensureToken ? s.ensureToken({ renew }).catch(() => s.token || '') : Promise.resolve(''));
  return async (url, init = {}) => {
    const send = t => fetcher(`${url}${url.includes('?') ? '&' : '?'}v=1${t ? `&qt=${encodeURIComponent(t)}` : ''}`, { ...init, headers: { 'Content-Type': 'text/plain' } });
    const r = await send(await token(false));
    return r.status === 401 && s ? send(await token(true)) : r;
  };
}

async function post(body, fetcher) {
  // (測試工具 aiFail: the route's error, nothing sent; testing.mjs.)
  const fail = globalThis.ORBIT_TEST?.flags?.aiFail;
  if (fail) return { error: fail };
  let r;
  try {
    r = await fetcher(ASK_URL, { method: 'POST', body: JSON.stringify(body) });
  } catch {
    // (No connection only when the phone says so: a slow or failed answer from the server isn't the person's internet.)
    return { error: globalThis.navigator?.onLine === false ? 'offline' : 'failed' };
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { error: typeof j.error === 'string' ? j.error : `http${r.status}` };
  if (typeof j.covered !== 'boolean') return { error: 'bad' };
  return j;
}
const cited = (pts, ok) => (Array.isArray(pts) ? pts : []).map(pt => ({ text: String(pt?.text || ''), cites: (pt?.cites || []).map(String).filter(ok) })).filter(pt => pt.text && pt.cites.length);

export async function askLaw({ p, arts, q = '', lang = 'zh' }, fetcher = globalThis.fetch) {
  const j = await post({ p, arts: arts.slice(0, 8), q: String(q).trim().slice(0, MAX_Q), lang }, fetcher);
  if (j.error) return j;
  // Only points citing an article that was asked about (the proxy checks too).
  const asked = new Set(arts);
  const points = cited(j.points, c => asked.has(c));
  const str = v => (typeof v === 'string' ? v.trim() : '');
  const list = (v, n) => (Array.isArray(v) ? v : []).slice(0, n);
  // (No question: the whole explanation, its parts each optional.)
  const more = q
    ? {}
    : {
        gist: str(j.gist),
        why: str(j.why),
        now: str(j.now),
        examples: list(j.examples, 3).map(x => ({ title: str(x?.title), text: str(x?.text) })).filter(x => x.text),
        terms: list(j.terms, 3).map(x => ({ term: str(x?.term), means: str(x?.means) })).filter(x => x.term && x.means),
        related: list(j.related, 4).filter(r => /^[A-Z]\d{7}$/.test(r?.p) && /^\d{1,4}(-\d{1,3})?$/.test(r?.k)).map(r => ({ p: r.p, n: str(r.n), k: r.k, why: str(r.why) }))
      };
  return { answer: String(j.answer || ''), points, covered: Boolean(j.covered) && points.length > 0, cached: Boolean(j.cached), ...more };
}

// A bill's 對照表 in plain words: what it changes (a line for what works
// together, with every article it rests on) and who it affects.
export async function askBill({ bill, lang = 'zh' }, fetcher = globalThis.fetch) {
  const j = await post({ mode: 'bill', bill: String(bill), lang }, fetcher);
  if (j.error) return j;
  const changes = (Array.isArray(j.changes) ? j.changes : []).slice(0, 8).map(c => ({ text: String(c?.text || ''), articles: (Array.isArray(c?.articles) ? c.articles : []).slice(0, 6).map(String).filter(Boolean) })).filter(c => c.text);
  return { answer: String(j.answer || ''), changes, who: (Array.isArray(j.who) ? j.who : []).slice(0, 4).map(String).filter(Boolean), covered: Boolean(j.covered) && (changes.length > 0 || Boolean(j.answer)) };
}

// The latest amendment of these articles, old text to new, in plain words.
export async function askDiff({ p, arts, lang = 'zh' }, fetcher = globalThis.fetch) {
  const j = await post({ mode: 'diff', p, arts: arts.slice(0, 8), lang }, fetcher);
  if (j.error) return j;
  const asked = new Set(arts);
  const points = cited(j.points, c => asked.has(c));
  return { answer: String(j.answer || ''), points, covered: Boolean(j.covered) && (points.length > 0 || Boolean(j.answer)) };
}

// A ruling in plain words (no question: what it decided, why, who it
// affects), or a question about it. Every point cites the ruling's own
// paragraphs, which come back as quotes: { key: [part, text] }.
export async function askRuling({ id, q = '', lang = 'zh' }, fetcher = globalThis.fetch) {
  const j = await post({ mode: 'ruling', id: String(id), q: String(q).trim().slice(0, MAX_Q), lang }, fetcher);
  if (j.error) return j;
  const quotes = j.quotes && typeof j.quotes === 'object' ? j.quotes : {};
  const points = cited(j.points, c => Array.isArray(quotes[c]));
  const str = x => (typeof x === 'string' ? x.trim() : '');
  return { answer: str(j.answer), held: str(j.held), points, who: (Array.isArray(j.who) ? j.who : []).map(str).filter(Boolean).slice(0, 4), quotes, covered: Boolean(j.covered) && points.length > 0 };
}

// One member's questions at a 代表會's 總質詢 (the n-th of the day's asks in
// council/town/<tc>/<file>.json) in a few lines; every point cites the
// transcript's turns, numbered from 1 within that member's questions, which
// come back as quotes: { key: [who, role, text] }.
export async function askTown({ tc, file, url, n, lang = 'zh' }, fetcher = globalThis.fetch) {
  const j = await post({ mode: 'town', tc: String(tc), file: String(file), url: String(url), n: Number(n), lang }, fetcher);
  if (j.error) return j;
  const quotes = j.quotes && typeof j.quotes === 'object' ? j.quotes : {};
  const points = cited(j.points, c => Array.isArray(quotes[c]));
  const str = x => (typeof x === 'string' ? x.trim() : '');
  return { answer: str(j.answer), points, promised: str(j.promised), quotes, covered: Boolean(j.covered) && points.length > 0 };
}

// One part of a 代表會's paper summed up (施政報告, an office's 工作報告): /law-ask mode 'paper', its range of the text.
export async function askPaper({ tc, file, url, from, to, lang = 'zh' }, fetcher = globalThis.fetch) {
  const j = await post({ mode: 'paper', tc: String(tc), file: String(file), url: String(url), from: Number(from), to: Number(to), lang }, fetcher);
  if (j.error) return j;
  const str = x => (typeof x === 'string' ? x.trim() : '');
  const points = (Array.isArray(j.points) ? j.points : []).map(str).filter(Boolean);
  return { answer: str(j.answer), points, covered: Boolean(j.covered) && (points.length > 0 || !!str(j.answer)) };
}

// Each failure in plain words.
export function askError(code, en = false) {
  const t = {
    cap: ['今天大家的 Orbit AI 用完了，明天再來', 'Orbit AI is used up for everyone today; try tomorrow'],
    site: ['今天大家的 Orbit AI 用完了，明天再來', 'Orbit AI is used up for everyone today; try tomorrow'],
    off: ['這個 AI 功能暫停中', 'This AI feature is paused'],
    busy: ['問得太快了，稍等一下再試', 'Too many at once; try again in a moment'],
    paused: ['AI 暫停中，晚點再試', 'AI is paused for now; try again later'],
    offline: ['沒有網路連線', 'No connection'],
    pass: ['請先登入 Orbit Pass', 'Sign in to Orbit Pass first'],
    level: ['這組 Orbit Pass 沒有 Orbit AI', 'This Orbit Pass doesn’t include Orbit AI'],
    used: ['你的 Orbit AI 點數不夠了，明天再來', 'Not enough Orbit AI points left; try tomorrow'],
    bill: ['這個版本沒有對照表可以解釋', 'This version has no table to explain'],
    diff: ['這次修法的舊條文讀不到', 'The old text isn’t available'],
    ruling: ['這個裁判的全文現在讀不到', 'This ruling’s text isn’t available right now'],
    town: ['這段質詢現在讀不到', 'These questions aren’t available right now'],
    origin: ['這個網址不能使用解釋', 'Not available here']
  }[code] || ['解釋暫時無法使用，請稍後再試', 'Explanations aren’t available right now'];
  return en ? t[1] : t[0];
}

