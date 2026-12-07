// 立法院's agenda (議事日程): its meetings from the g0v 立法院 API (/meets),
// kept small, in Taiwan time; which IVOD channel streams each one now; and
// which meeting a bill is next on. One place for the build and the app.

// A meeting's room: 立法院會議 for the floor,
// 黨團協商 for caucus talks, else the convening committee.
export function roomOf(m) {
  const kind = m['會議種類'] || '';
  const unit = String((m['會議資料'] || [])[0]?.['會議單位'] || '');
  if (kind === '院會' || unit === '全院委員會') return '立法院會議';
  if (kind === '黨團協商') return '黨團協商';
  if (/委員會$/.test(unit)) return unit;
  return [].concat(m['委員會代號:str'] || [])[0] || '';
}

const clean = s => String(s || '').replace(/\r/g, '').trim();
// 「一、本院委員…擬具「甲法…草案」，請審議案。」 → 甲法…草案
const billTitle = t => clean(t).replace(/^[一二三四五六七八九十百]+、/, '').replace(/^.*?擬具「(.+?)」.*$/, '$1');

// A meeting, kept small: { id, kind, title, room, days: [{ d, from, to, place, ppg }],
// why: 事由, bills: [{ id, t, laws, cat }], speakers: { day: [names] }, videos: [IVOD url] }.
export function compactMeet(m) {
  const days = [];
  for (const d of m['會議資料'] || []) {
    if (!d['日期'] || days.some(x => x.d === d['日期'])) continue;
    days.push({ d: d['日期'], from: String(d['開始時間'] || '').slice(11, 16), to: String(d['結束時間'] || '').slice(11, 16), place: clean(d['會議地點']), ppg: d.ppg_url || '' });
  }
  if (!days.length) for (const d of [].concat(m['日期'] || [])) days.push({ d, from: '', to: '', place: '', ppg: '' });
  days.sort((a, b) => (a.d + a.from < b.d + b.from ? -1 : 1));
  const web = m['議事網資料'] || [];
  const bills = [];
  for (const w of web)
    for (const b of w['關係文書']?.['議案'] || []) {
      const laws = [].concat(b['法律編號'] || []);
      if (!b['議案編號'] && !laws.length) continue;
      if (bills.some(x => x.id && x.id === b['議案編號'])) continue;
      bills.push({ id: b['議案編號'] || '', t: billTitle(b['標題']), laws, cat: b['類別'] || '' });
    }
  const speakers = {};
  for (const s of m['發言紀錄'] || []) {
    const d = s.smeetingDate || '';
    for (const n of s.legislatorNameList || []) if (n && !(speakers[d] ||= []).includes(n)) speakers[d].push(n);
  }
  const why = clean((m['會議資料'] || [])[0]?.['會議事由'] || web[0]?.['內容'] || '');
  return {
    id: m['會議代碼'],
    kind: m['會議種類'] || '',
    title: clean(m['會議標題'] || m.name),
    room: roomOf(m),
    days,
    why: why.length > 900 ? `${why.slice(0, 900)}…` : why,
    bills,
    speakers,
    videos: web.flatMap(w => (w['連結'] || []).filter(l => l['類型'] === 'video').map(l => l['連結']))
  };
}

// The day's meetings as the phone reads them again (the deploy's copy, built
// four times a day, already has their bills): only the fields compactMeet
// takes, without the bills' 議事網資料.關係文書 (the API sends it uncompressed:
// 193 → 27 KB a read, 11-18); `full` asks every field, for a meeting the copy
// hasn't got yet.
export const LIVE_FIELDS = ['會議代碼', '會議種類', '會議標題', 'name', '日期', '委員會代號:str', '會議資料.日期', '會議資料.開始時間', '會議資料.結束時間', '會議資料.會議地點', '會議資料.ppg_url', '會議資料.會議編號', '會議資料.會議事由', '會議資料.會議單位', '議事網資料.連結', '發言紀錄.smeetingDate', '發言紀錄.legislatorNameList'];
export function meetsUrl(day, { full = false } = {}) {
  const q = new URLSearchParams({ 日期: day, limit: '50' });
  if (!full) for (const f of LIVE_FIELDS) q.append('output_fields', f);
  return `https://v2.ly.govapi.tw/meets?${q}`;
}
// Today's lean reads (compacted) over the copy's: each takes its bills (and its
// 事由, when the lean read has none) from the copy; null when one isn't in the
// copy, so the whole read is asked for.
export function withCopy(lean, copy) {
  const known = new Map(copy.map(m => [m.id, m]));
  const out = [];
  for (const m of lean) {
    const o = known.get(m.id);
    if (!o) return null;
    out.push({ ...m, bills: o.bills, why: m.why || o.why });
  }
  return out;
}

// Now in Taiwan: { day: 'YYYY-MM-DD', time: 'HH:MM' }.
export function twNow(now = new Date()) {
  const s = new Date(now.getTime() + 8 * 3600e3).toISOString();
  return { day: s.slice(0, 10), time: s.slice(11, 16) };
}

// Every meeting day on its own, in order: [{ m, d, from, to, place, ppg }].
// A meeting's business, its first line that says something (Jay 12-03: 現在開會中 read 「上午9:00」):
// past a time (上午9:00, 上午9時至10時) and a bare heading (一、繼續審查, 討論提綱) to what they head,
// the heading's 審查 kept in front of it.
const TIME_LINE = /^(上午|下午|中午|晚上)?\s*\d{1,2}\s*([:：]\s*\d\d|時(\d\d分)?)(\s*(至|到|-|－|~|～)\s*(上午|下午|中午)?\s*\d{1,2}\s*([:：]\s*\d\d|時(\d\d分)?))?\s*(起|開始)?\s*$/;
const HEAD_LINE = /^([一二三四五六七八九十]+、)?\s*((繼續)?審查(審議)?|討論提綱|議程|事由)\s*[：:]?\s*$/;
export function meetLead(text) {
  const lines = String(text || '').split('\n').map(x => x.trim()).filter(Boolean);
  while (lines.length > 1 && TIME_LINE.test(lines[0])) lines.shift();
  const head = lines.length > 1 && lines[0].match(HEAD_LINE);
  if (!head) return lines[0] || '';
  const next = lines[1].replace(/^[（(][一二三四五六七八九十]+[）)]\s*/, '').replace(/^[一二三四五六七八九十]+、\s*/, '');
  return /審查/.test(head[2]) && !/^(繼續)?審查/.test(next) ? `審查${next}` : next;
}

export const sittings = meets => meets.flatMap(m => m.days.map(x => ({ ...x, m }))).sort((a, b) => (a.d + a.from < b.d + b.from ? -1 : a.d + a.from > b.d + b.from ? 1 : 0));

// A sitting's state at `now`: 'live' (inside its scheduled hours), 'later'
// (today, not begun), 'done' (today, over), 'past' or 'ahead'.
export function sittingState(s, now = new Date()) {
  const { day, time } = twNow(now);
  if (s.d < day) return 'past';
  if (s.d > day) return 'ahead';
  if (s.from && time < s.from) return 'later';
  if (s.to && time > s.to) return 'done';
  return 'live';
}

const pad = n => String(n).padStart(2, '0');
// A sitting's state with IVOD's word on it (`room`, from its live list;
// `fresh` when that list was read in the last half hour). Live only while
// IVOD says it streams right now (a channel, or 進行中; an overrun past its
// hours too), never just because the clock is inside its scheduled hours:
// committees often rise early, and their channel then shows colour bars.
// In its hours without fresh word that it streams: 'sched' (on the
// schedule, IVOD not showing it). 休息 only inside its hours; 散會, a break
// that 繼續開會 another day, or anything past its hours, is over for the day.
// 'off': called off for the day, by IVOD's word (取消, 停會, 延期) or by a
// day off where 立法院 sits (`off`, kit dayOffOn for 臺北市 work: {from}, a
// stop from an hour drops the sittings starting at or after it). Only IVOD
// saying it is 進行中 overrides a day off (立法院 can sit anyway); a
// channel alone never does, since IVOD lists a channel before a sitting starts.
export function meetState(s, room = null, now = new Date(), fresh = true, off = null) {
  const st = sittingState(s, now);
  if (st === 'past') return st;
  const t = String(st === 'ahead' ? '' : room?.status || '');
  if (/取消|停會|延期|改期|停開/.test(t)) return 'off';
  if (off && (!off.from || !s.from || s.from >= off.from) && !(fresh && /進行中/.test(t))) return 'off';
  if (st === 'ahead') return st;
  if (room && fresh && /尚未開始/.test(t)) return st === 'live' ? 'sched' : st;
  const later = t.match(/(\d+)月(\d+)日繼續/);
  if (room && (/結束|散會/.test(t) || (later && `${pad(later[1])}-${pad(later[2])}` !== s.d.slice(5)))) return 'done';
  if (!room || !fresh) return st === 'live' ? 'sched' : st;
  if (/休息/.test(t)) return st === 'live' ? 'break' : st;
  if (room.ch || /進行中/.test(t)) return 'live';
  return st === 'live' ? 'sched' : st;
}

// The next sitting (today or later) whose agenda carries one of `ids` (議案編號),
// `law` (立法院 law id) or names `name` in its 事由 (「name…草案」).
export function nextSitting(meets, { ids = [], law = '', name = '' } = {}, now = new Date()) {
  const { day } = twNow(now);
  const want = new Set(ids.map(String));
  const on = m => m.bills.some(b => (b.id && want.has(String(b.id))) || (law && b.laws.includes(law))) || (name && m.why.includes(`「${name}`));
  return sittings(meets.filter(on)).find(s => s.d >= day && sittingState(s, now) !== 'done') || null;
}

// A live HLS stream of 立法院's own (IVOD's channels on HiNet; open to any page).
export const liveHls = ch => `https://lylive-ott2b2.cdn.hinet.net/live/pool/ly-live${ch}/live-hls-cl-tv/index.m3u8`;

// Today's meeting in IVOD's live list: same unit (院會 for the floor) and start time.
export function liveOf(rooms, m, s) {
  const unit = m.room === '立法院會議' ? '院會' : m.room;
  const at = `${s.d} ${s.from}`;
  return (rooms || []).find(r => r.time === at && (r.unit === unit || r.unit.includes(unit) || unit.includes(r.unit) || r.title.startsWith(m.title))) || null;
}
