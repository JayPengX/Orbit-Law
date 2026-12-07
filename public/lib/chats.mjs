// 問法律's saved chats, kept on the phone (localStorage): a list newest
// first, each { id, t: title, u: last used (ms), turns, pin }. A turn is
// { role: 'user', text } or { role: 'model', r } (the answer as chat.mjs
// gives it); waits and errors are never kept.
const KEY = 'law.chats';
export const MAX_CHATS = 60;
const MAX_BYTES = 1_500_000;

export function loadChats(store = globalThis.localStorage) {
  try {
    const v = JSON.parse(store?.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter(c => c && c.id && Array.isArray(c.turns)) : [];
  } catch {
    return [];
  }
}

// Written newest first; the oldest dropped past MAX_CHATS or the size cap.
export function saveChats(list, store = globalThis.localStorage) {
  let keep = [...list].sort((a, b) => b.u - a.u).slice(0, MAX_CHATS);
  let s = JSON.stringify(keep);
  while (s.length > MAX_BYTES && keep.length > 1) s = JSON.stringify((keep = keep.slice(0, -1)));
  try {
    store?.setItem(KEY, s);
  } catch {}
  return keep;
}

// The first question, cut to a title.
export const titleOf = turns => {
  const q = String(turns.find(t => t.role === 'user')?.text || '').replace(/\s+/g, ' ').trim();
  return q.length > 40 ? `${q.slice(0, 39)}…` : q;
};

// This chat in the list (added, or put back with its new turns); a chat with
// no answered turn isn't kept. A renamed title stays.
export function putChat(list, { id, turns, pin, t }, now = Date.now()) {
  const kept = turns.filter(x => (x.role === 'user' && x.text) || (x.role === 'model' && x.r));
  // A question left without its answer (it failed) is dropped with it.
  while (kept.length && kept[kept.length - 1].role === 'user') kept.pop();
  const rest = list.filter(c => c.id !== id);
  if (!kept.length) return rest;
  const old = list.find(c => c.id === id);
  return [{ id, t: old?.named ? old.t : t || titleOf(kept), named: old?.named || undefined, u: now, turns: kept, pin: pin || null }, ...rest];
}
export const renameChat = (list, id, t) => list.map(c => (c.id === id && t.trim() ? { ...c, t: t.trim().slice(0, 60), named: true } : c));
export const dropChat = (list, id) => list.filter(c => c.id !== id);
export const newChatId = (now = Date.now()) => `c${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// 對話紀錄's groups, newest first: 'today', 'yesterday', 'week' (the 7 days
// before), then one per month as 'YYYY-MM' (on this phone's clock).
export function chatGroups(list, now = Date.now()) {
  const day = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const today = day(now);
  const keyOf = u => {
    const back = Math.round((today - day(u)) / 864e5);
    if (back <= 0) return 'today';
    if (back === 1) return 'yesterday';
    if (back < 7) return 'week';
    const d = new Date(u);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const out = [];
  for (const c of [...list].sort((a, b) => b.u - a.u)) {
    const k = keyOf(c.u);
    if (out.at(-1)?.key !== k) out.push({ key: k, chats: [] });
    out.at(-1).chats.push(c);
  }
  return out;
}

// What a chat came to: its last answer's verdict (else the answer's first
// sentence), one short line under its title.
export function chatGist(c) {
  const r = [...(c?.turns || [])].reverse().find(t => t.role === 'model' && t.r)?.r;
  const s = String(r?.verdict || String(r?.answer || '').split(/(?<=[。！？.!?])\s*/)[0] || '').replace(/\s+/g, ' ').trim();
  return s.length > 60 ? `${s.slice(0, 59)}…` : s;
}

export const questionsIn = c => (c?.turns || []).filter(t => t.role === 'user').length;

// Does the search match this chat: its title, any question, or any verdict.
export function chatMatches(c, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [c.t, ...(c.turns || []).map(t => (t.role === 'user' ? t.text : `${t.r?.verdict || ''} ${t.r?.answer || ''}`))].join(' ').toLowerCase();
  return words.every(w => text.includes(w));
}

// A chat as plain text, to share it from this phone (Jay 12-07: "get my chat
// record out"; it never leaves the phone otherwise): each question, then its
// answer's verdict, answer, points and consequences with the articles and
// cases they cite, its next steps. Waits and errors were never kept.
export function chatText(c, en = false) {
  const lines = [String(c?.t || ''), ''];
  for (const turn of c?.turns || []) {
    if (turn.role === 'user') {
      const files = (turn.files || []).filter(Boolean);
      lines.push(`${en ? 'Q' : '問'}：${String(turn.text || '').trim()}${files.length ? `（${en ? 'with ' : '附上：'}${files.join('、')}）` : ''}`);
      continue;
    }
    const r = turn.r || {};
    const law = new Map((r.sources || []).map(s => [`${s.p}:${s.key}`, `${s.n} ${en ? `art. ${s.key}` : `第 ${s.key} 條`}`]));
    const cases = new Map((r.cases || []).map(x => [x.jid, x.no || x.jid]));
    const rules = new Map((r.rules || []).map(x => [x.id, x.n]));
    const cites = list => [...new Set((list || []).map(k => law.get(k) || cases.get(k) || rules.get(k)).filter(Boolean))];
    const pt = p => {
      const by = cites(p.cites);
      return `・${p.text}${by.length ? `（${by.join('、')}）` : ''}`;
    };
    lines.push(`${en ? 'A' : '答'}：${[r.verdict, r.answer].filter(Boolean).join('\n')}`);
    for (const f of r.facts || []) lines.push(`${f.k}：${f.v}`);
    lines.push(...(r.points || []).map(pt));
    if (r.consequences?.length) lines.push(en ? 'Consequences:' : '後果：', ...r.consequences.map(pt));
    if (r.next?.length) lines.push(en ? 'Next:' : '下一步：', ...r.next.map((x, i) => `${i + 1}. ${x}`));
    if (r.cases?.length) lines.push(`${en ? 'Similar cases' : '類似判決'}：${r.cases.map(x => `${x.no || x.jid}${x.t ? ` ${x.t}` : ''}`).join('；')}`);
    lines.push('');
  }
  return lines.join('\n').trim();
}
