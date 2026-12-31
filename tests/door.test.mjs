// What an AI app is told (../ask.mjs), over a small made-up library: the app's own search, readers and lists in words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex } from '../public/lib/fulltext.mjs';

const NOW = Date.parse('2026-12-20T04:00:00Z');
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a) { a.length ? super(...a) : super(NOW); }
  static now() { return NOW; }
};
const A = (k, t) => ['A', k, t];
const LAWS = {
  Z0000001: { p: 'Z0000001', n: '示範租賃法', l: '法律', c: '行政＞示範部', m: '20261201', eff: '', ab: '', h: '1.中華民國一百年一月三日總統華總一義字第 1 號令制定公布全文 4 條\n2.中華民國一百十五年十二月一日總統華總一義字第 2 號令修正公布第 2 條條文', a: [['C', '', '第 一 章 總則'], A('1', '為保障租賃，制定本法。'), A('2', '押金不得逾二個月之租金總額。'), A('2-1', '押金應於租賃契約消滅時返還。'), ['C', '', '第 二 章 罰則'], A('3', '違反第二條者，處罰鍰。')] },
  Z0000002: { p: 'Z0000002', n: '示範交通法', l: '法律', c: '行政＞示範部', m: '20200101', eff: '', ab: '', h: '', a: Array.from({ length: 60 }, (_, i) => A(String(i + 1), `第${i + 1}種情形，${'汽車應依規定行駛並注意安全。'.repeat(10)}`)) },
  Z0000003: { p: 'Z0000003', n: '示範租賃法施行細則', l: '命令', c: '行政＞示範部', m: '20210101', eff: '', ab: '', h: '', a: [A('1', '本細則依示範租賃法第二條訂定之。')] }
};
const row = l => [l.p, l.n, l.l, l.c, l.m, 0, l.p === 'Z0000001' ? 'Demo Lease Act' : 0, l.a.filter(a => a[0] === 'A').length];
const J = 'TPSV,115,台上,12,20261201,1';
const files = {
  'index.json': { built: 'x', laws: [row(LAWS.Z0000001), row(LAWS.Z0000002)] },
  'orders.json': { laws: [row(LAWS.Z0000003)] },
  ...Object.fromEntries(Object.values(LAWS).map(l => [`law/${l.p}.json`, l])),
  'en/Z0000001.json': { n: 'Demo Lease Act', a: [A('2', 'A deposit shall not exceed two months of rent.')] },
  'diff/Z0000001.json': { m: '20261201', was: '20110103', arts: { 2: ['押金不得逾三個月。', '押金不得逾二個月之租金總額。'] } },
  'deleg/Z0000001.json': { to: { 2: [['Z0000003', '示範租賃法施行細則']] }, rest: [], from: [] },
  'ai/phrases.json': [{ p: 'Z0000001', say: ['押金不退'], arts: ['2-1'] }],
  'agency/names.json': [],
  'local/names.json': [['TXG:GL1', '臺中市示範停車自治條例', '臺中市', 'https://example.com', 1], ['TPE:GL2', '臺北市示範停車自治條例', '臺北市', 'https://example.com', 1]],
  'local/text/TXG_GL1.json': { n: '臺中市示範停車自治條例', a: '臺中市', d: '2025-01-01', url: 'https://example.com', t: '第 1 條本自治條例管理停車。\n第 2 條停車費由示範局定之。', k: '自治條例' },
  'bills/items.json': { items: [{ k: '11:00001', law: '00001', n: '示範租賃法', p: 'Z0000001', term: 11, stage: 4, open: 2, arts: { 2: 2 }, u: '2026-12-10', by: [['國民黨', 2]], about: '為了降低押金', top: 'b2', ids: ['b1', 'b2'], count: 2, passed: '' }, { k: '11:00002', law: '00002', n: '示範交通法', p: 'Z0000002', stage: 7, open: 0, arts: {}, u: '2026-12-18', passed: '2026-12-16', pub: '20261218', by: [], ids: ['c1'], count: 1, pr: { top: 'c1', about: '為了安全' } }] },
  'rulings/find.json': [[J, '請求返還押金']],
  'rulings/Z0000001.json': { 2: [[J, '2026-12-01', '請求返還押金']] },
  'rulings/low/index.json': { courts: [['SCD', '新竹地院', 10, 'district']], titles: [['返還押金', 9, 'x1']], latest: [] },
  'rulings/low/t/x1.json': [['SCDM,114,訴,1,20260930,1', '2026-09-30', []]],
  'cons/laws.json': { Z0000001: { 2: ['s1'], '#': ['s1'] } },
  'cons/index.json': { items: [['s1', '2000-01-01', '示範解釋案', '押金之限制是否違憲？', [], [], []]] },
  'cons/s1.json': { id: 's1', label: '釋字第1號', n: '示範解釋案', d: '2000-01-01', issue: '押金之限制是否違憲？', main: ['不違憲。'], reason: ['理由一'], cites: ['Z0000001:2'], refs: [], url: 'https://example.com' },
  'ly/people.json': { people: [{ id: 1, n: '甲委員', party: '示範黨', area: '新竹縣第1選舉區', from: '2024-02-01', to: '', counts: { bills: 3, cosign: 1, votes: 2, clips: 1 } }, { id: 2, n: '乙委員', party: '', area: '新竹市選舉區', from: '2024-02-01', to: '', counts: {} }] },
  'ly/person/1.json': { n: '甲委員', id: 1, bills: [['b2', '2026-12-01', '示範租賃法第二條條文修正草案', '交付審查']], clips: [['2026-12-02', '內政委員會', 9, '09:00:00', 600]], attend: { plenary: [9, 10] } },
  'ly/votes.json': { names: ['甲委員', '乙委員'], agendas: { a1: '示範交通法─完成三讀─' }, votes: [['v2', '2026-12-16', '全案付表決', 'a1', [0], [1], [], ['Z0000002']]] },
  'changes.json': { items: [{ p: 'Z0000001', n: '示範租賃法', m: '20261201', was: '20110103', added: [], amended: ['2'], removed: [] }] },
  'bills/notices.json': { notices: [{ id: 'n1', t: '預告修正「示範租賃法」', gov: '示範部', from: '2026-12-10', to: '2027-01-10', laws: ['Z0000001'] }, { id: 'n2', t: '預告修正「示範交通法」', gov: '示範部', from: '2026-01-10', to: '2026-02-10', laws: [] }] },
  'ly/agenda.json': { meets: [{ id: 'm1', kind: '委員會', title: '示範委員會', room: '內政委員會', days: [{ d: '2026-12-22', from: '09:00', to: '17:30', place: '紅樓' }], why: '審查示範租賃法', bills: [{ id: 'b2', t: '示範租賃法修正草案' }], videos: [], speakers: {} }] },
  'council/index.json': { councils: [{ c: 'tao', n: '桃園市議會', city: '桃園市', term: 4, seats: 2, on: null, next: null, last: null }] },
  'council/tao.json': { c: 'tao', n: '桃園市議會', city: '桃園市', term: 4, bills: [], sittings: [], sessions: [], gap: ['還沒公開', 'Not yet'], people: [{ n: '丙議員', party: '示範黨', area: '第1選舉區' }] },
  'council/reps.json': { places: [{ city: '新竹縣', towns: [{ town: '示範鄉', tc: '1', reps: [['丁代表', '無黨籍', '第01選舉區']] }] }] }
};
for (const [n, b] of buildIndex([LAWS.Z0000001, LAWS.Z0000002, LAWS.Z0000003])) files[`text/${n}.json`] = b;
const asked = [];
let down = '';
globalThis.fetch = async (u, o) => {
  const url = String(u?.url || u);
  asked.push(url);
  const m = url.match(/^\.\/data\/(.+)$/);
  if (m) return down && m[1].startsWith(down) ? new Response('', { status: 502 }) : files[m[1]] ? new Response(JSON.stringify(files[m[1]])) : new Response('', { status: 404 });
  if (url.includes('/bill/b2')) return new Response(JSON.stringify({ data: { 案由: '案由：為降低押金，特擬具修正草案。', '提案單位/提案委員': '本院委員甲委員等3人', 提案日期: '2026-12-01', 對照表: [{ rows: [{ 修正: '第二條 押金不得逾一個月。', 現行: '第二條 押金不得逾二個月。', 說明: '降低負擔' }] }] } }));
  if (url.includes('/law-page')) return new Response(JSON.stringify({ type: 'html', html: `<div class="htmlcontent"><div>最高法院民事判決</div><div>115年度台上字第12號</div><div>上訴人　甲</div><div>主　　文</div><div>上訴駁回。</div><div>理　　由</div><div>一、押金應返還。</div><div>中　華　民　國　115　年　12　月　1　日</div><div>審判長法官　丁</div></div>` }));
  return new Response('{}', { status: 502 });
};
const { default: ask } = await import('../ask.mjs');

test('one search: an article by number, everyday words, a city’s rule, bills, rulings and legislators', async () => {
  const j = await ask.search({ q: '示範租賃法2之1' });
  assert.equal(j.article.article, '第 2 條之 1');
  assert.deepEqual(Object.keys(j), ['article']);
  const s = await ask.search({ q: '押金不退' });
  assert.equal(s.articles[0].article, '2-1');
  const p = await ask.search({ q: '押金' });
  assert.ok(p.articles.some(a => a.article === '2'));
  assert.ok(p.bills[0].for.includes('押金'));
  assert.equal(p.rulings.topCourts[0].no, '115年度台上字第12號');
  assert.equal(p.rulings.constitutionalCourt[0].id, 's1');
  assert.deepEqual((await ask.search({ q: '臺中市 停車', kind: 'local' })).localRules.map(r => r.law), ['local:TXG:GL1']);
  assert.equal((await ask.search({ q: '新竹', kind: 'legislator' })).legislators.length, 2);
  assert.match((await ask.search({ q: '毫無結果的字' })).note, /Nothing found/);
});

test('a law: a short one whole, a long one’s contents, its articles, runs of them, and a subject in it', async () => {
  const all = await ask.law({ law: '示範租賃法' });
  assert.equal(all.articles, 4);
  assert.equal(all.text.length, 4);
  const long = await ask.law({ law: 'Z0000002' });
  assert.equal(long.text, undefined);
  assert.match(long.next, /long law/);
  const some = await ask.law({ law: 'Z0000001', articles: ['第二條', '2-1', '2~3', '99'] });
  assert.deepEqual(some.text.map(a => a.article), ['第 2 條', '第 2 條之 1', '第 3 條']);
  assert.deepEqual(some.notInThisLaw, ['99']);
  assert.equal(some.text[0].topCourtRulings, 1);
  assert.equal(some.text[0].regulations[0].law, 'Z0000003');
  assert.equal(some.text[2].chapter, '第 二 章 罰則');
  assert.deepEqual((await ask.law({ law: 'Z0000002', articles: '10-12' })).text.map(a => a.article), ['第 10 條', '第 11 條', '第 12 條'], 'no 第10條之12: a run');
  assert.deepEqual((await ask.law({ law: '示範租賃法', find: '罰鍰' })).text.map(a => a.article), ['第 3 條']);
  assert.equal((await ask.law({ law: 'local:TXG:GL1' })).text.length, 2);
  await assert.rejects(ask.law({ law: '沒有這部' }), e => e.say && /No law by that name/.test(e.message));
});

test('a law’s history, last change, regulations, rulings, bills and English', async () => {
  const p = part => ask.law({ law: 'Z0000001', part });
  assert.equal((await p('history')).history[0].date, '2026-12-01');
  assert.deepEqual((await p('changes')).changed[0], { article: '第 2 條', what: '修正', was: '押金不得逾三個月。', now: '押金不得逾二個月之租金總額。' });
  assert.equal((await p('regulations')).madeUnderIt[0].made[0].name, '示範租賃法施行細則');
  assert.equal((await p('rulings')).topCourts[0].id, J);
  assert.equal((await p('bills')).bills[0].stage, '黨團協商');
  assert.match((await p('english')).text[0].text, /two months/);
});

test('rulings read in full, by number, court and matter', async () => {
  assert.deepEqual((await ask.ruling({ id: '釋字第1號' })).cites, ['示範租賃法 第 2 條']);
  const r = await ask.ruling({ id: '115台上12' });
  assert.equal(r.outcome, '駁回');
  assert.deepEqual(r.reasons, ['一、押金應返還。']);
  assert.equal((await ask.rulings({ q: '返還押金' })).highAndDistrict[0].matter, '返還押金');
  await assert.rejects(ask.rulings({ court: '火星法院' }), e => e.say && /新竹地院/.test(e.message));
  await assert.rejects(ask.ruling({ id: '999台上9' }), e => e.say);
});

test('a bill: where it stands, why, what it changes and how it was voted', async () => {
  const b = await ask.bill({ id: '示範租賃' });
  assert.equal(b.id, '11:00001');
  assert.match(b.why[0].why, /降低押金/);
  assert.match((await ask.bill({ id: '11-00001', part: 'changes' })).changes[0].now, /一個月/);
  assert.deepEqual((await ask.bill({ id: '示範交通法', part: 'votes' })).votes.map(v => [v.result, v.yes, v.no]), [['未通過', 1, 1]]);
  await assert.rejects(ask.bill({ id: '沒有這個' }), e => e.say);
});

test('a legislator, a councillor, a council and a township', async () => {
  const p = await ask.person({ name: '甲委員' });
  assert.equal(p.attended, '9 of 10 floor meetings');
  assert.equal(p.wholeBillVotes[0].voted, '贊成');
  assert.equal((await ask.person({ name: '新竹' })).found, 2);
  assert.equal(await ask.person({ name: '沒有人' }), null);
  const c = await ask.council({ name: '丙議員' });
  assert.equal(c.id, 'tao:丙議員');
  assert.equal(c.note, '還沒公開');
  assert.equal((await ask.council({ name: '桃園' })).council, '桃園市議會');
  assert.equal((await ask.council({ name: '示範鄉' })).members[0].name, '丁代表');
});

test('what’s happening: this week, the agenda, votes by party, comment periods', async () => {
  const w = await ask.now({});
  assert.deepEqual(w.passedThisWeek.map(b => [b.name, b.stage]), [['示範交通法', '總統公布']]);
  assert.deepEqual(w.openForComment.map(n => n.commentBy), ['2027-01-10']);
  assert.equal(w.nextSittings[0].state, '排定');
  assert.deepEqual((await ask.now({ what: 'vote', q: 'v2' })).byParty, { 示範黨: { 贊成: 1 }, 無黨籍: { 反對: 1 } });
  assert.equal((await ask.now({ what: 'agenda', q: '租賃' })).sittings.length, 1);
});

test('a source down is said, and nothing about who asks is ever sent', async () => {
  down = 'ly/people';
  // (The reader keeps what it has read; a list not read yet says so.)
  const e = await ask.person({ name: '甲委員' }).catch(x => x);
  assert.ok(e.id === '1' || e.say);
  assert.ok(asked.every(u => !/qt=|token|pass/i.test(u)));
});
