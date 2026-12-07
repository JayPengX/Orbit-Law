// The logic, without a browser: law records, links, bills and their stages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { artKey, pcodeOf, compactLaw, diffLaws, historyChange, mergeChanges, indexRow } from '../public/lib/data.mjs';
import { cnNumber, linkText, paragraphs, nameMap } from '../public/lib/refs.mjs';
import { stageOf, compactBill, billStage, foldBills, lawOfTitle, mergeBills, articlesOfTitle, PASSED, PROMULGATED } from '../public/lib/bills.mjs';
import { timeline, articleHtml, articlesBetween, contents, freshMarks, lawHtml } from '../public/lib/view.mjs';
import { searchLaws, parseJump, headingDepth, exactLaw } from '../public/lib/search.mjs';
import { loadMine, toggleFollow, lawsChanged, toggleMark, isMarked, addRecent } from '../public/lib/store.mjs';

const law = (p, n, arts, m = '20260101') => ({ p, n, m, a: arts.map(([k, t]) => ['A', k, t]) });

test('Chinese numerals and article keys', () => {
  assert.equal(cnNumber('一百八十四'), 184);
  assert.equal(cnNumber('十一'), 11);
  assert.equal(cnNumber('十'), 10);
  assert.equal(cnNumber('一千零五'), 1005);
  assert.equal(cnNumber('二百三十一'), 231);
  assert.equal(cnNumber('12'), 12);
  assert.ok(Number.isNaN(cnNumber('abc')));
  assert.equal(artKey('第 231-1 條'), '231-1');
  assert.equal(artKey('Article 7'), '7');
  assert.equal(pcodeOf('https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=b0000001'), 'B0000001');
});

test('a MOJ record is made small: headings, keys, clean lines', () => {
  const l = compactLaw({ LawURL: 'x?pcode=C0000001', LawName: '中華民國刑法 ', LawLevel: '法律', LawModifiedDate: '20250101', LawArticles: [{ ArticleType: 'C', ArticleNo: '', ArticleContent: '   第 一 章 法例' }, { ArticleType: 'A', ArticleNo: '第 2 條', ArticleContent: '一。  \r\n二。\r\n' }] });
  assert.equal(l.n, '中華民國刑法');
  assert.deepEqual(l.a, [['C', '', '第 一 章 法例'], ['A', '2', '一。\n二。']]);
  assert.deepEqual(indexRow(l, 'Criminal Code'), ['C0000001', '中華民國刑法', '法律', '', '20250101', 0, 'Criminal Code', 1]);
  assert.equal(compactLaw({ LawName: 'x' }), null, 'no pcode, no law');
});

const names = nameMap([['B0000001', '民法', '法律', '', '', 0, 1, 1], ['C0000001', '中華民國刑法', '法律', '', '', 0, 1, 1], ['X1', '舊法', '法律', '', '', 1, 0, 1]]);

test('links: named laws carry through the sentence, 本法 comes back, unknown laws link nothing', () => {
  const s = linkText('依民法第一百八十四條、第一百八十五條及刑法第十條之一規定；第二條至第五條準用之。', { names });
  const refs = s.filter(x => typeof x === 'object');
  assert.deepEqual(refs.map(r => [r.t, r.law, r.from, r.to]), [
    ['民法第一百八十四條', 'B0000001', '184', '184'],
    ['第一百八十五條', 'B0000001', '185', '185'],
    ['刑法第十條之一', 'C0000001', '10-1', '10-1'],
    ['第二條至第五條', '', '2', '5']
  ]);
  assert.equal(s.map(x => (typeof x === 'string' ? x : x.t)).join(''), '依民法第一百八十四條、第一百八十五條及刑法第十條之一規定；第二條至第五條準用之。', 'nothing lost');
  const unknown = linkText('依某某組織條例第七條及第八條規定。依本法第三條。', { names }).filter(x => typeof x === 'object');
  assert.deepEqual(unknown.map(r => [r.t, r.law, r.from]), [['本法第三條', '', '3']]);
  assert.deepEqual(linkText('第七條第二項', { names })[0], { t: '第七條第二項', law: '', from: '7', to: '7', para: 2 });
});

test('links: 前條, 前N條, 前項 and 第N項 inside the law', () => {
  const keys = ['1', '2', '2-1', '3'];
  const r = linkText('前條及前三條、前項、第一項', { keys, at: '3', para: 2 }).filter(x => typeof x === 'object');
  assert.deepEqual(r.map(x => [x.t, x.from, x.to, x.para]), [['前條', '2-1', '2-1', 0], ['前三條', '1', '2-1', 0], ['前項', '', '', 1], ['第一項', '', '', 1]]);
  assert.equal(linkText('前條', { keys, at: '1' }).length, 1, 'the first article has no 前條');
  assert.equal(linkText('前項', { para: 1 })[0], '前項', 'the first 項 has no 前項');
  assert.equal(names.get('刑法'), 'C0000001', 'short names');
});

test('paragraphs: 款 and 目 stay inside their 項', () => {
  assert.deepEqual(paragraphs('甲如下：\n一、乙。\n二、丙。\n（一）丁。\n前項之規定。'), [['甲如下：', '一、乙。', '二、丙。', '（一）丁。'], ['前項之規定。']]);
  assert.deepEqual(paragraphs('甲：\n十六、乙。\n      丙。\n丁。'), [['甲：', '十六、乙。', '      丙。'], ['丁。']]);
});

test('修法追蹤: what an amendment changed, kept for a while, one entry per version', () => {
  const d = diffLaws(law('B1', '甲法', [['1', 'a'], ['2', 'b']], '20250101'), law('B1', '甲法', [['1', 'a'], ['2', 'B'], ['3', 'c']], '20260101'));
  assert.deepEqual([d.added, d.amended, d.removed, d.was], [['3'], ['2'], [], '20250101']);
  assert.deepEqual(diffLaws(null, law('B2', '新法', [['1', 'a']])).added, [], 'a new law lists nothing as added');
  const now = new Date('2026-10-18T00:00:00Z');
  const prev = { items: [{ p: 'B1', m: '20260101', seen: '2026-10-01' }, { p: 'OLD', m: '1', seen: '2026-01-01' }] };
  const merged = mergeChanges(prev, [{ ...d }], now, 120);
  assert.deepEqual(merged.items.map(i => [i.p, i.seen]), [['B1', '2026-10-18']], 'the same version once, the old one dropped');
});

test('修法追蹤 from 沿革: the last entry’s articles, ranges over the law, new laws by count', () => {
  const arts = ['1', '2', '19-1', '20', '20-1', '21', '22', '6-1'].map(k => ['A', k, 'x']);
  const h = '1.中華民國九十年一月一日總統令制定公布全文 30 條\n7.中華民國一百十五年九月二十三日總統華總一經字第 11500093321  號\n  令修正公布第 2、19-1～21 條條文；增訂第\n  6-1 條條文；並刪除第 18 條條文；依第 22 條規定：自公布日施行';
  const c = historyChange({ p: 'J1', n: '甲法', m: '20260923', h, a: arts });
  assert.deepEqual([c.amended, c.added, c.removed, c.seen], [['2', '19-1', '20', '20-1', '21'], ['6-1'], ['18'], '2026-09-23']);
  assert.deepEqual(['new', 24], ((x) => [x.whole, x.count])(historyChange({ p: 'J2', n: '乙', m: '20260911', h: '1.中華民國一百十五年九月十一日總統華總一經字第 1 號令\n  制定公布全文 24 條；依第 24 條規定：自公布後施行', a: [] })));
  assert.equal(historyChange({ p: 'J3', n: '丙', m: '20260101', h: '2.中華民國一百十五年一月一日總統令修正公布名稱', a: [] }), null, 'no articles named, nothing to show');
  const now = new Date('2026-10-18T00:00:00Z');
  const merged = mergeChanges({ items: [] }, [{ p: 'J1', m: '20260923', added: ['6-1'], amended: [], removed: [] }], now, 120, [c, { ...c, p: 'J4', m: '20260930' }]);
  assert.deepEqual(merged.items.map(i => [i.p, i.seen]), [['J4', '2026-09-23'], ['J1', '2026-10-18']], 'a real diff wins over 沿革; newest amendment first');
});

test('bill sheet: where it stands, what it waits for, which articles', async () => {
  const { whereNow, articleChips } = await import('../public/lib/cards.mjs');
  const now = new Date('2026-10-19T06:00:00Z');
  const bills = [
    { id: 'a', u: '2026-10-20', flow: [['2026-10-02', 0, '排入院會'], ['2026-10-02', 4, '逕付二讀(交付協商)'], ['2026-10-20', 4, '排入院會 (討論事項)']] },
    { id: 'b', u: '2025-07-11', flow: [['2025-07-11', 6, '三讀']] }
  ];
  const w = whereNow({ stage: 4, passed: '2025-07-11' }, bills, false, now);
  assert.deepEqual(w, { last: '10/20 排入院會(討論事項)', next: '院會二讀、三讀表決', open: 1, before: '2025/07/11' });
  assert.equal(whereNow({ stage: 6 }, [], false, now).next, '總統公布（收到後 10 天內）');
  assert.equal(whereNow({ stage: 2, held: true }, [], false, now).next, '', 'held: no next step');
  const chips = articleChips({ p: 'D1', arts: { 21: 5, '16-1': 1, 2: 1, 16: 2 } });
  assert.deepEqual([...chips.matchAll(/第 ([\d-]+) 條/g)].map(m => m[1]), ['2', '16', '16-1', '21'], 'in the law’s order');
  assert.match(chips, /第 21 條<b>5<\/b>/);
});

test('stages: raw 立法院 statuses fold into one scale', () => {
  assert.deepEqual(stageOf('排入院會 (交司法及法制委員會)'), { stage: 1, committee: '司法及法制委員會' });
  assert.equal(stageOf('交付審查').stage, 1);
  assert.equal(stageOf('委員會審查').stage, 2);
  assert.equal(stageOf('委員會發文').stage, 2);
  assert.equal(stageOf('審查完畢').stage, 3);
  assert.equal(stageOf('逕付二讀').stage, 3);
  assert.equal(stageOf('逕付二讀(交付協商)').stage, 4);
  assert.equal(stageOf('黨團協商').stage, 4);
  assert.equal(stageOf('二讀').stage, 5);
  assert.equal(stageOf('審查完畢(三讀)').stage, PASSED);
  assert.equal(stageOf('三讀').stage, PASSED);
  assert.ok(stageOf('退回程序委員會').held);
  assert.ok(stageOf('同意撤回').dropped);
  assert.ok(stageOf('不予審議').dropped);
});

const raw = (id, over = {}) => ({ 議案編號: id, 議案名稱: '「甲法第二條條文修正草案」，請審議案。', 提案單位: '', 提案來源: '委員提案', 屆: 11, 提案日期: '2026-01-01', 最新進度日期: '2026-02-01', 議案狀態: '交付審查', 法律編號: ['001'], '法律編號:str': ['甲法'], 議案流程: [{ 狀態: '排入院會 (交內政委員會)', 日期: ['2026-01-02'] }], 關連議案: [], ...over });

test('bills: every version on one law in a term is one item; 三讀 then the MOJ copy makes it 總統公布', () => {
  const a = compactBill(raw('1'));
  assert.equal(a.t, '甲法第二條條文修正草案');
  assert.deepEqual(a.flow, [['2026-01-02', 1, '排入院會 (交內政委員會)']]);
  const b = compactBill(raw('2', { 提案來源: '政府提案', 議案狀態: '三讀', 議案流程: [{ 狀態: '三讀', 日期: ['2026-03-01'] }] }));
  const c = compactBill(raw('3', { 議案狀態: '同意撤回' }));
  const d = compactBill(raw('4', { 法律編號: [], '法律編號:str': [], 議案名稱: '「甲法部分條文修正草案」，請審議案。' }));
  assert.equal(billStage(c).dropped, true);
  const [item, ...rest] = foldBills([a, b, c, d], { pcodes: new Map([['甲法', 'P1']]) });
  assert.equal(rest.length, 0, 'the title names the same law');
  const [newLaw] = foldBills([compactBill(raw('9', { 法律編號: [], '法律編號:str': [], 議案名稱: '「某某新設很長名稱的條例草案」，請審議案。' }))]);
  assert.match(newLaw.k, /^11:n[0-9a-f]{8}$/, 'a new law gets a short id');
  assert.equal(newLaw.n, '某某新設很長名稱的條例');
  assert.deepEqual([item.n, item.p, item.stage, item.passed, item.open, item.count, item.gov], ['甲法', 'P1', PASSED, '2026-03-01', 0, 4, true]);
  const [pub] = foldBills([a, b], { pcodes: new Map([['甲法', 'P1']]), modified: new Map([['P1', '20260320']]) });
  assert.deepEqual([pub.stage, pub.pub], [PROMULGATED, '20260320']);
  const [old] = foldBills([a, b], { pcodes: new Map([['甲法', 'P1']]), modified: new Map([['P1', '20250101']]) });
  assert.equal(old.stage, PASSED, 'an MOJ copy older than the vote is not the new law');
  assert.equal(foldBills([c])[0].dropped, true);
  // After the 三讀, a new version moving again is this term's open round.
  const e = compactBill(raw('5', { 最新進度日期: '2026-05-01', 議案流程: [{ 狀態: '黨團協商', 日期: ['2026-04-01'] }] }));
  const [again] = foldBills([a, b, e], { pcodes: new Map([['甲法', 'P1']]), modified: new Map([['P1', '20260320']]) });
  assert.deepEqual([again.stage, again.open, again.pub], [4, 1, '20260320'], 'a quiet version from before the vote is not open');
});

// Jay 2026-11-09: bills passed months ago still read 已通過, and 報告 rows showed as bills.
test('bills: 行政院不副署 holds a passed law unpromulgated; a committee report on a budget or a rule is no bill', async () => {
  const { isLawBill, unsignedIn, unsignedMap } = await import('../public/lib/bills.mjs');
  const { stageShort, toneOf, whereNow } = await import('../public/lib/cards.mjs');
  const passed = compactBill(raw('2', { 議案狀態: '三讀', 議案流程: [{ 狀態: '三讀', 日期: ['2026-07-31'] }], 法律編號: ['02406'], '法律編號:str': ['廣播電視法'] }));
  const unsigned = unsignedMap([{ n: '廣播電視法', d: '2026-08-24', src: 'https://example.org/x' }]);
  const [held] = foldBills([passed], { pcodes: new Map([['廣播電視法', 'P1']]), modified: new Map([['P1', '20180613']]), unsigned });
  assert.deepEqual([held.stage, held.ns?.d], [PASSED, '2026-08-24']);
  assert.equal(stageShort(held), '行政院不副署');
  assert.equal(toneOf(held), 'held');
  assert.equal(whereNow(held, []).next, '', 'nothing to wait for: it won’t be promulgated');
  const [law] = foldBills([passed], { pcodes: new Map([['廣播電視法', 'P1']]), modified: new Map([['P1', '20260901']]), unsigned });
  assert.equal(law.ns, undefined, 'promulgated after all: no 不副署');
  const [touched] = foldBills([passed], { pcodes: new Map([['廣播電視法', 'P1']]), modified: new Map([['P1', '20260805']]), unsigned });
  assert.deepEqual([touched.stage, touched.pub, touched.ns?.d], [PASSED, '', '2026-08-24'], 'the MOJ record touched before the refusal is no promulgation');
  const [early] = foldBills([passed], { unsigned: unsignedMap([{ n: '廣播電視法', d: '2026-01-01' }]) });
  assert.equal(early.ns, undefined, 'a refusal from before this 三讀 is an earlier one');
  assert.deepEqual(unsignedIn('行政院今天宣布不副署《老人福利法》第22條修正案。卓揆與副署長視察《某某法》。不予副署「台灣兒少成長及未來帳戶條例」；另將推動「財政收支劃分法」'), ['老人福利法', '臺灣兒少成長及未來帳戶條例']);
  const report = t => compactBill(raw('7', { 法律編號: [], '法律編號:str': [], 議案名稱: t }));
  assert.equal(isLawBill(report('報告審查客家委員會函送財團法人客家公共傳播基金會115年度預算書案。')), false);
  assert.equal(isLawBill(report('報告審查國家通訊傳播委員會函為修正「電信管理業務規費收費標準第十四條條文」案。')), false);
  const civil = report('報告併案審查委員吳宗憲等18人分別擬具「民法部分條文修正草案」案。');
  assert.equal(isLawBill(civil), true);
  assert.equal(lawOfTitle(civil.t, new Map([['民法', 'B0000001']])), '民法', 'a report folds into the law it reviews');
  assert.equal(foldBills([report('報告審查司法院函送財團法人法律扶助基金會114年度預算書案。')]).length, 0);
});

test('bills: titles name their law; merge keeps the newest', () => {
  assert.equal(lawOfTitle('民法部分條文修正草案', new Map([['民法', 'B']])), '民法');
  assert.equal(lawOfTitle('「行政法人法第二條條文修正草案」'), '行政法人法');
  assert.equal(lawOfTitle('寵物食品安全管理法草案'), '寵物食品安全管理法');
  assert.deepEqual(mergeBills([{ id: '1', u: 'a' }, { id: '2', u: 'a' }], [{ id: '1', u: 'b' }]).map(b => b.u), ['b', 'a']);
});

test('search: names, short names, characters in order, jumps to an article', () => {
  const rows = [['B1', '民法', '法律', '', '', 0], ['B2', '民事訴訟法', '法律', '', '', 0], ['B3', '個人資料保護法', '法律', '', '', 0], ['C1', '中華民國刑法', '法律', '', '', 0], ['X', '民事舊法', '法律', '', '', 1]];
  assert.equal(searchLaws(rows, '民法')[0][1], '民法');
  assert.equal(searchLaws(rows, '民訴')[0][1], '民事訴訟法');
  assert.equal(searchLaws(rows, '個資')[0][1], '個人資料保護法');
  assert.equal(searchLaws(rows, '刑法')[0][1], '中華民國刑法');
  assert.equal(searchLaws(rows, '民事').pop()[1], '民事舊法', 'repealed laws last');
  assert.deepEqual([parseJump(rows, '民法184').row[0], parseJump(rows, '民法184').key], ['B1', '184']);
  assert.equal(parseJump(rows, '刑法第十條之一').key, '10-1');
  assert.equal(parseJump(rows, '民訴 24-1').key, '24-1');
  assert.equal(parseJump(rows, '民法'), null);
  // (11-17) A name with a number in it is the law, not an article of another.
  const named = [...rows, ['D1', '九二一震災重建暫行條例', '法律', '', '', 0], ['D2', '中華民國九十六年罪犯減刑條例', '法律', '', '', 0], ['D3', '耕地三七五減租條例', '法律', '', '', 0]];
  assert.equal(parseJump(named, '九二一'), null);
  assert.equal(parseJump(named, '三七五'), null);
  assert.equal(parseJump(named, '一一九'), null);
  assert.equal(parseJump(named, '民法184').key, '184');
  assert.equal(parseJump(named, '民法１８４').key, '184');
  assert.equal(parseJump(named, '民訴２４－１').key, '24-1');
  assert.equal(exactLaw(rows, '民法')[0], 'B1', 'a law named outright');
  assert.equal(exactLaw(rows, ' 刑法 ')[0], 'C1', 'a short name');
  assert.equal(exactLaw(rows, '民事'), null, 'part of a name is not the law');
  assert.equal(exactLaw(rows, '民事舊法'), null, 'not a repealed one');
  assert.equal(headingDepth('第 一 編 總則'), 0);
  assert.equal(headingDepth('   第 三 節 意思表示'), 2);
});

test('view: article links carry their target; ranges; contents; the open round timeline', () => {
  const l = { p: 'B1', a: [['C', '', '第 一 章 法例'], ['A', '1', '甲。'], ['A', '2', '依第一條及民法第三條規定。\n前項情形。'], ['A', '3', '丙。']] };
  const html = articleHtml(l.a[2], { names: new Map([['民法', 'B1']]), keys: ['1', '2', '3'], p: 'B1' });
  assert.match(html, /data-law="B1" data-from="1"/);
  assert.match(html, /class="lw-ref para"[^>]*data-para="1"/);
  assert.deepEqual(articlesBetween(l, '1', '3').map(a => a[1]), ['1', '2', '3']);
  assert.deepEqual(articlesBetween(l, '9'), []);
  assert.deepEqual(contents(l), [{ id: 'h-0', title: '第 一 章 法例', depth: 1, first: '1' }]);
  assert.doesNotMatch(articleHtml(['A', '1', '<b>'], {}), /<b>/, 'text is escaped');
  const a = compactBill(raw('1'));
  const t = timeline({ stage: 1, pub: '' }, [a]);
  assert.deepEqual(t.slice(0, 3).map(s => [s.name, s.date, s.done]), [['提案', '2026-01-01', true], ['一讀', '2026-01-02', true], ['委員會審查', '', false]]);
});

test('store: follow, bookmarks, recent; followed laws amended since last look', () => {
  const mem = new Map();
  const store = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const mine = loadMine(store);
  assert.equal(toggleFollow(mine, 'laws', 'B1', new Date('2026-10-01T00:00:00Z')), true);
  assert.deepEqual(lawsChanged(mine, { items: [{ p: 'B1', seen: '2026-10-05' }, { p: 'B2', seen: '2026-10-05' }, { p: 'B1', seen: '2026-09-01' }] }).length, 1);
  assert.equal(toggleMark(mine, 'B1', '184'), true);
  assert.equal(isMarked(mine, 'B1', '184'), true);
  addRecent(mine, 'B2');
  addRecent(mine, 'B1');
  addRecent(mine, 'B2');
  assert.deepEqual(mine.recent, ['B2', 'B1']);
  assert.deepEqual(loadMine({ getItem: () => '{bad' }).marks, [], 'a broken copy reads empty');
});

test('修法追蹤 marks: the latest amendment of the law on screen only', () => {
  const law = { p: 'B1', m: '20260817', a: [['A', '1', 'a'], ['A', '2', 'b']] };
  const changes = { items: [{ p: 'B1', m: '20260817', added: ['2'], amended: ['1'], removed: [] }, { p: 'B1', m: '20250101', added: [], amended: ['2'], removed: [] }] };
  assert.deepEqual(freshMarks(changes, law), { 1: '修正 2026/08/17', 2: '新增 2026/08/17' });
  assert.deepEqual(freshMarks(changes, { ...law, m: '20270101' }), {});
  assert.match(lawHtml(law, { fresh: freshMarks(changes, law) }), /lw-fresh">修正 2026\/08\/17/);
  assert.match(lawHtml(law, { pending: { 2: '3 個修正提案' }, pendingItem: '11-001' }), /id="a-2".*lw-pending" data-item="11-001">3 個修正提案/);
});

import { askLaw, askError } from '../public/lib/ask.mjs';
test('白話解釋: only points citing the articles asked about; failures in plain words', async () => {
  let sent;
  const ok = async (url, init) => ((sent = JSON.parse(init.body)), { ok: true, json: async () => ({ answer: '甲', points: [{ text: 'a', cites: ['184'] }, { text: 'b', cites: ['999'] }], covered: true, cached: false, left: 19 }) });
  const r = await askLaw({ p: 'B0000001', arts: ['184'], q: '  x  ' }, ok);
  assert.deepEqual(sent, { p: 'B0000001', arts: ['184'], q: 'x', lang: 'zh' });
  assert.deepEqual(r.points, [{ text: 'a', cites: ['184'] }]);
  assert.equal(r.covered, true);
  const none = await askLaw({ p: 'B', arts: ['1'] }, async () => ({ ok: true, json: async () => ({ answer: '', points: [{ text: 'x', cites: ['2'] }], covered: true }) }));
  assert.equal(none.covered, false, 'nothing cited right is not covered');
  assert.deepEqual(await askLaw({ p: 'B', arts: ['1'] }, async () => ({ ok: false, status: 429, json: async () => ({ error: 'cap', left: 0 }) })), { error: 'cap', left: 0 });
  assert.equal((await askLaw({ p: 'B', arts: ['1'] }, async () => { throw new Error(); })).error, 'failed', 'a failed answer is not the connection');
  assert.equal((await askLaw({ p: 'B', arts: ['1'] }, async () => ({ ok: true, json: async () => ({}) }))).error, 'bad', 'an empty answer is a failure, not 沒有規定');
  assert.match(askError('cap'), /明天/);
  assert.match(askError('weird', true), /right now/);
});

test('bills: the articles a title names, counted over the open round', () => {
  assert.deepEqual(articlesOfTitle('老人福利法第二條、第九條及第二十二條條文修正草案'), ['2', '9', '22']);
  assert.deepEqual(articlesOfTitle('老人福利法增訂第二十五條之一條文草案'), ['25-1']);
  assert.deepEqual(articlesOfTitle('民法部分條文修正草案'), []);
  // (A 對照表's own heading: 第十條之一, 第一千零三十條, 第 10 條; English shows Article 10-1 from it.)
  assert.deepEqual(['第十條之一', '第一千零三十條', '第 10 條'].map(t => articlesOfTitle(t)[0]), ['10-1', '1030', '10']);
  const a = compactBill(raw('1', { 議案名稱: '「甲法第二條條文修正草案」，請審議案。' }));
  const b = compactBill(raw('2', { 議案名稱: '「甲法第二條及第三條條文修正草案」，請審議案。' }));
  assert.deepEqual(foldBills([a, b])[0].arts, { 2: 2, 3: 1 });
});

import { bigrams, bucketOf, buildIndex, searchText, PER_LAW } from '../public/lib/fulltext.mjs';
test('全文檢索: bigram buckets find articles holding every pair of the words', async () => {
  assert.deepEqual([...bigrams('損害，賠償')], ['損害', '賠償']);
  const laws = [{ a: [['C', '', '章'], ['A', '1', '負損害賠償責任'], ['A', '2', '損害']] }, { a: [['A', '1', '賠償損害之方法']] }];
  const idx = buildIndex(laws);
  const bucket = async n => idx.get(n);
  assert.deepEqual(await searchText('損害賠償', bucket), [0], 'only the article with all three pairs');
  assert.deepEqual(await searchText('損害', bucket), [0, 1, PER_LAW]);
  assert.deepEqual(await searchText('！', bucket), []);
  assert.ok(bucketOf('損害') >= 0 && bucketOf('損害') < 2048);
});

import { courtOf, citesOf, compactRuling, mergeRulings, byLaw, inWindow } from '../public/lib/rulings.mjs';
test('rulings: top courts only, the articles cited by law name, newest kept per article', () => {
  assert.equal(courtOf('TPSV,112,台上,1234,20240101,1'), 'TPS');
  assert.equal(courtOf('JCCC,113,憲判,8,20240920,1'), 'JCC');
  assert.equal(courtOf('TPDV,112,訴,1,20240101,1'), '', 'a district court is not kept');
  const names = new Map([['民法', 'B1'], ['刑法', 'C1']]);
  assert.deepEqual(citesOf('依民法第１８４條第1項前段、第185條及第7條規定。另刑法第10條。', names).sort(), ['B1:184', 'B1:185', 'B1:7', 'C1:10'], 'a list after a law name is that law');
  const r = compactRuling({ JID: 'TPSV,1', JDATE: '20240102', JTITLE: '損害賠償', JFULL: '民法第184條' }, names);
  assert.deepEqual(r, ['TPSV,1', '2024-01-02', '損害賠償', ['B1:184']]);
  assert.deepEqual(compactRuling({ JID: 'TPSV,2', JDATE: '20240102', JFULLX: { JFULLCONTENT: '刑法第10條' } }, names)[3], ['C1:10']);
  const now = new Date('2026-10-18T00:00:00Z');
  const merged = mergeRulings([['A', '2026-01-01', '', ['B1:1']], ['OLD', '2020-01-01', '', ['B1:1']]], [['B', '2026-10-01', '', ['B1:1']], ['A', '2026-01-01', 'dup', []]], now);
  assert.deepEqual(merged.map(x => x[0]), ['B', 'A'], 'newest first, once each, the old one dropped');
  assert.deepEqual(byLaw(merged, 1), { B1: { 1: [['B', '2026-10-01', '']] } }, 'capped per article');
  assert.equal(inWindow(new Date('2026-10-18T19:30:00Z')), true, '03:30 Taiwan');
  assert.equal(inWindow(new Date('2026-10-18T04:00:00Z')), false, '12:00 Taiwan');
});

import { consLinks } from '../public/lib/cons.mjs';
import { relatedLaws } from '../public/lib/search.mjs';
import { newCount, newsKeys, billMoved } from '../public/lib/store.mjs';
test('cross-links: 大法官解釋 and 憲判 to 裁判, a law with its 施行法, the 追蹤 badge count', () => {
  const s = consLinks('依司法院釋字第七四八號解釋之意旨，及大法官釋字第 499  號。');
  assert.equal(s[1].t, '司法院釋字第七四八號解釋');
  assert.equal(s[1].id, 's748');
  assert.equal(s[3].id, 's499');
  assert.equal(s.filter(x => typeof x === 'string').join(''), '依之意旨，及。');
  assert.deepEqual(consLinks('第十條'), ['第十條']);
  assert.equal(consLinks('憲法法庭１１１年憲判字第８號判決')[0].id, 'j111-8');
  const rows = [['B1', '民法'], ['B2', '民法總則施行法'], ['B3', '民法親屬編施行法'], ['B4', '民事訴訟法'], ['B5', '民法舊施行法', 0, 0, 0, 1]];
  assert.deepEqual(relatedLaws(rows, rows[0]).map(r => r[0]), ['B2', 'B3']);
  assert.deepEqual(relatedLaws(rows, rows[2]).map(r => r[0]), ['B1', 'B2']);
  const mine = { laws: { B1: '2026-10-01' }, items: { 'x:1': '2026-10-01', 'x:2': '2026-10-10' } };
  const items = [{ k: 'x:1', u: '2026-10-05' }, { k: 'x:2', u: '2026-10-05' }, { k: 'x:3', u: '2026-10-09' }];
  const now = new Date('2026-10-20T04:00:00Z');
  const keys = newsKeys(mine, items, { items: [{ p: 'B1', seen: '2026-10-02' }, { p: 'B9', seen: '2026-10-02' }] }, {}, now);
  assert.deepEqual(keys, ['l:B1:2026-10-02', 'b:x:1:2026-10-05']);
  assert.equal(newCount(keys), 2);
  // Opening 我的 tells them: the count is what came after.
  assert.equal(newCount(keys, keys), 0);
  assert.equal(newCount([...keys, 'b:x:2:2026-10-19'], keys), 1);
  // A step set for a day still to come is no move yet (it counted every day, opened or not).
  assert.equal(billMoved({ k: 'x:1', u: '2026-11-10' }, '2026-10-01', now), false);
  assert.equal(billMoved({ k: 'x:1', u: '2026-11-10' }, '2026-10-01', new Date('2026-11-10T01:00:00Z')), true);
  // A legislator with news is one, however many votes and speeches.
  assert.deepEqual(newsKeys({ laws: {}, items: {}, people: { 7: '2026-10-01' } }, [], {}, { 7: '2026-10-15', 8: '2026-10-15' }, now), ['p:7:2026-10-15']);
});

test('English: index rows carry MOJ’s English name; search finds it by words', () => {
  const law = { p: 'B1', n: '民法', l: '法律', c: '法務部', m: '20260817', a: [['A', '1', 'x']] };
  assert.equal(indexRow(law, 'Civil Code')[6], 'Civil Code');
  assert.equal(indexRow(law)[6], 0);
  const rows = [['B1', '民法', 0, 0, 0, 0, 'Civil Code'], ['B2', '民事訴訟法', 0, 0, 0, 0, 'Code of Civil Procedure'], ['C1', '勞動基準法', 0, 0, 0, 0, 0]];
  assert.deepEqual(searchLaws(rows, 'civil').map(r => r[0]), ['B1', 'B2']);
  assert.deepEqual(searchLaws(rows, 'Civil Code').map(r => r[0]), ['B1']);
  assert.deepEqual(searchLaws(rows, 'ci'), []);
});

import { compactNotice, mergeNotices, lawsOfNotice, twDay, isOpen } from '../public/lib/notices.mjs';
test('預告: drafts naming one of our laws, agency from the title, kept for a term', () => {
  const names = new Map([['產業創新條例', 'J1'], ['民法', 'B1']]);
  const law = { policyUid: 'u1', policyTitle: '經濟部公告：預告修正「產業創新條例」第四十三條。', pubGovName: null, publishDate: 1789442998000, offlineDate: 1794671999000 };
  const n = compactNotice(law, names);
  assert.deepEqual(n, { id: 'u1', t: '預告修正「產業創新條例」第四十三條。', gov: '經濟部', from: '2026-09-15', to: '2026-11-14', laws: ['J1'], kind: 'amend' });
  assert.equal(compactNotice({ policyUid: 'u2', policyTitle: '教育部公告：預告「教保服務人員條例施行細則」部分條文修正草案' }, names), null);
  assert.equal(compactNotice({ policyUid: 'u3', policyTitle: '法務部公告：預告廢止「民法」' }, names).kind, 'repeal');
  assert.deepEqual(lawsOfNotice('「民法」及「民法」', names), ['B1']);
  assert.equal(twDay(Date.UTC(2026, 9, 18, 17)), '2026-10-19');
  const old = { ...n, id: 'u0', from: '2022-01-01', to: '2022-02-01' };
  assert.deepEqual(mergeNotices([old, n], [{ ...n, t: 'new' }], new Date('2026-10-18')).map(x => x.t), ['new']);
  assert.ok(isOpen(n, '2026-11-14') && !isOpen(n, '2026-11-15'));
});

import { linkTrail } from '../public/lib/stack.mjs';
test('peek trail: a replaced sheet closing late keeps the trail; back walks it; the last close ends it', () => {
  const t = linkTrail();
  const a = {}, b = {}, c = {};
  assert.equal(t.show(a, ['B1', '14']), null);
  assert.equal(t.show(b, ['B1', '15-1']), a);
  t.closed(a); // the first sheet's close event, after the second opened
  assert.equal(t.show(c, ['B1', '14']), b);
  t.closed(b);
  assert.equal(t.length, 3);
  assert.deepEqual(t.back(), ['B1', '15-1']);
  const b2 = {};
  t.show(b2, ['B1', '15-1'], { back: true });
  t.closed(c);
  assert.deepEqual(t.back(), ['B1', '14']);
  const a2 = {};
  t.show(a2, ['B1', '14'], { back: true });
  assert.equal(t.back(), null);
  t.closed(b2); // not on screen: ignored
  assert.equal(t.length, 1);
  t.closed(a2);
  assert.equal(t.length, 0);
});

import { noticeBefore } from '../public/lib/notices.mjs';
test('預告 on the timeline: the latest draft before the round, within two years', () => {
  const ns = [{ id: 'a', from: '2025-01-10', t: 'x', gov: '經濟部' }, { id: 'b', from: '2025-06-01', t: 'y', gov: '經濟部' }, { id: 'c', from: '2026-01-01', t: 'z', gov: '經濟部' }];
  assert.equal(noticeBefore(ns, '2025-09-01').id, 'b');
  assert.equal(noticeBefore(ns, '2024-12-01'), null);
  assert.equal(noticeBefore(ns, '2028-01-02'), null);
  assert.equal(noticeBefore(ns, ''), null);
  const it = { stage: 1, open: true };
  const bills = [{ d: '2025-09-01', flow: [['2025-09-05', 1, '一讀']] }];
  const steps = timeline(it, bills, false, ns);
  assert.deepEqual([steps[0].name, steps[0].date, steps[0].stage, steps[1].name], ['預告', '2025-06-01', -1, '提案']);
  assert.equal(timeline(it, bills, false, []).length, 8);
});

test('命令: a regulation comes after a law of the same match, and joins its law’s family', () => {
  const rows = [['C1', '勞動基準法施行細則', '命令', '', '', 0, 0], ['B1', '勞動基準法', '法律', '', '', 0, 0]];
  assert.deepEqual(searchLaws(rows, '勞動基準').map(r => r[0]), ['B1', 'C1']);
  assert.deepEqual(relatedLaws(rows, rows[1]).map(r => r[0]), ['C1']);
  assert.deepEqual(relatedLaws(rows, rows[0]).map(r => r[0]), ['B1']);
});

import { parentLaw } from '../public/lib/refs.mjs';
test('links in a regulation: 本法 is its law, 本細則 is itself', () => {
  const rows = [['N1', '勞動基準法', '法律'], ['N2', '勞動基準法施行細則', '命令'], ['N3', '勞動', '法律', '', '', 1]];
  assert.equal(parentLaw(rows, '勞動基準法施行細則'), 'N1');
  assert.equal(parentLaw(rows, '道路交通安全規則'), '');
  const names = nameMap(rows);
  const s = linkText('依本法第七十條規定，本細則第二條及第三條。', { names, self: 'N1' }).filter(x => typeof x === 'object');
  assert.deepEqual(s.map(x => [x.law, x.from]), [['N1', '70'], ['', '2'], ['', '3']]);
  assert.deepEqual(linkText('本法第七十條', { names }).filter(x => typeof x === 'object').map(x => x.law), ['']);
});

import { diffTexts } from '../public/lib/data.mjs';
test('修正 texts: old and new per changed article', () => {
  const a = { p: 'B1', m: '1', a: [['A', '1', 'old one'], ['A', '2', 'same'], ['A', '3', 'gone']] };
  const b = { p: 'B1', m: '2', a: [['A', '1', 'new one'], ['A', '2', 'same'], ['A', '4', 'added']] };
  assert.deepEqual(diffTexts(a, b), { p: 'B1', m: '2', was: '1', arts: { 4: [null, 'added'], 1: ['old one', 'new one'], 3: ['gone', null] } });
});

import { sponsorOf, billCounts } from '../public/lib/bills.mjs';
test('bill counts: how far each version got, and who still waits', () => {
  const v = (id, st, flow, u = '2026-05-01', laws = ['L']) => ({ id, st, u, laws, flow });
  const c = billCounts([
    v(1, '排入院會', []),
    v(2, '交付審查', [['2026-03-01', 1, '交付審查']]),
    v(3, '審查完畢', [['2026-03-01', 1, ''], ['2026-04-01', 3, '審查完畢']], '2026-04-01'),
    v(4, '三讀', [['2026-03-01', 1, ''], ['2026-04-01', 3, ''], ['2026-04-10', 6, '三讀']], '2026-04-10'),
    v(5, '審查完畢', [['2026-06-01', 3, '審查完畢']], '2026-06-01'),
    v(6, '撤案', [['2026-03-01', 1, '']])
  ]);
  // 3 went into 4's 三讀; 5 moved after it and still waits for the floor.
  assert.deepEqual(c.reached, [6, 5, 3, 1]);
  assert.deepEqual(c.waiting, [1, 1, 1]);
  assert.equal(c.dropped, 1);
});
test('sponsors: 行政院, a caucus, a legislator by party', () => {
  const parties = new Map([['李坤城', '民主進步黨']]);
  assert.equal(sponsorOf('行政院', parties), '行政院');
  assert.equal(sponsorOf('本院台灣民眾黨黨團', parties), '台灣民眾黨');
  assert.equal(sponsorOf('本院委員李坤城等21人', parties), '民主進步黨');
  assert.equal(sponsorOf('本院委員王某等3人', parties), '');
});

import { stepOf, stageShort, progress, partyChips, billCard, funnel, billFunnel, diffWords, diffBlocks, shortDay as cardDay } from '../public/lib/cards.mjs';
import { topicOf } from '../public/lib/topics.mjs';
test('cards: six steps, short stages, party chips, a bill card, the funnel', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(stepOf), [0, 1, 2, 3, 3, 3, 4, 5]);
  assert.equal(stageShort({ stage: 4 }), '政黨協商中');
  assert.equal(stageShort({ stage: 1 }), '等委員會審');
  assert.equal(stageShort({ stage: 6 }, true), 'Passed');
  assert.equal(stageShort({ stage: 2, held: true }), '暫停審查');
  assert.match(progress({ stage: 4 }), /lw-prog moving/);
  assert.equal((progress({ stage: 4 }).match(/class="on/g) || []).length, 4);
  assert.match(progress({ stage: 4 }, false, { counts: [3, 11, 0, 61, 0, 0] }), /lw-prog-counts"><span><b>3<\/b><small>版本<\/small><\/span><span><b>11<\/b><small>版本<\/small><\/span><span><\/span><span><b>61<\/b>/);
  assert.match(partyChips([['民主進步黨', 3], ['行政院', 1]]), /民進黨<b>3<\/b>.*行政院<\/span>/);
  const card = billCard({ k: '11:01126', n: '老人福利法', stage: 4, u: '2026-10-20', count: 59, arts: { 2: 1, 8: 1 }, by: [['中國國民黨', 20]] }, { topic: 'welfare', now: new Date('2026-10-18') });
  assert.match(card, /href="#item=11-01126"/);
  assert.match(card, /10\/20/);
  assert.match(card, /<span class="lw-party"[^>]*>國民黨<\/span><\/span><small class="lw-bill-meta">59 版本<\/small>/);
  const wide = billCard({ k: '11:01126', n: '老人福利法', stage: 4, u: '2026-10-20', count: 59, arts: { 2: 1, 8: 1 }, by: [['中國國民黨', 20], ['民主進步黨', 3]] }, { topic: 'welfare', wide: true });
  assert.match(wide, /國民黨<\/span><span class="lw-party more">\+1<\/span><\/span><small class="lw-bill-meta">59 版本・改 2 條<\/small>/);
  assert.match(funnel([{ stage: 4, open: 1 }, { stage: 6, open: 0 }, { stage: 1, open: 1, dropped: true }]), /data-step="3"><b>1<\/b>.*data-step="4"><b>1<\/b>/s);
  const f = billFunnel({ total: 10, reached: [10, 9, 4, 2], waiting: [1, 5, 1] }, false, 1);
  assert.match(f, /這屆 10 件法案走到哪/);
  assert.match(f, /<b>9<\/b><i style="--h:90%"><\/i><span>一讀<\/span><small>等審查<br>5<\/small>/);
  assert.match(f, /<span>三讀<\/span><small>1 部法<\/small>/);
  assert.equal(cardDay('20250801', new Date('2026-01-01')), '2025/08/01');
  assert.equal(topicOf('老人福利法'), 'welfare');
});
test('before/after: the changed characters marked, long sameness shortened', () => {
  const d = diffWords('雇主應給付工資二萬元。', '雇主應給付工資三萬元。');
  assert.deepEqual(d, [{ t: '雇主應給付工資', op: '=' }, { t: '二', op: '-' }, { t: '三', op: '+' }, { t: '萬元。', op: '=' }]);
  assert.equal(diffWords('', '新增條文').map(x => x.op).join(), '+');
  const html = diffBlocks('甲'.repeat(200) + '乙', '甲'.repeat(200) + '丙', { keep: 10 });
  assert.match(html, /…<\/span>甲{10}<del>乙<\/del><ins>丙<\/ins>/);
  // As the article reads: 第X條 dropped, 款 and 目 hung, every 款 number kept
  // though its line didn't change.
  const was = '第十條之一　有下列情形之一者：\n\n一、未成年或逾七十歲。\n\n二、' + '乙'.repeat(150) + '\n\n三、受監護宣告。\n（一）丙';
  const lines = diffBlocks(was, was.replace('或逾七十歲', '').replace('丙', '丁')).match(/<p class="lw-dl[^"]*">.*?<\/p>/g);
  assert.deepEqual(lines.map(l => l.match(/class="([^"]*)"/)[1]), ['lw-dl', 'lw-dl k', 'lw-dl k', 'lw-dl k', 'lw-dl m']);
  assert.match(lines[1], /一、未成年<del>或逾七十歲<\/del>。/);
  assert.match(lines[2], /^<p class="lw-dl k">二、乙+<span class="lw-gap">/);
  assert.equal(diffBlocks(null, '新條文\n一、甲'), '<p class="lw-dl"><ins>新條文</ins></p><p class="lw-dl k"><ins>一、甲</ins></p>');
});

import { cleanChat, historyOf, chatLaw, mineOf, answerText, answerCites } from '../public/lib/chat.mjs';
test('問法律: only cites among its sources; soon when the route isn’t there', async () => {
  const c = cleanChat({ covered: true, answer: ' a ', sources: [{ p: 'B0000001', n: '民法', key: '421' }, { p: 'bad', key: '1' }], points: [{ text: 'x', cites: ['B0000001:421', 'B0000001:999'] }, { text: 'y', cites: ['C0000001:1'] }], consequences: [{ text: 'fine', cites: [] }], next: ['存證信函', 3], followups: ['f'] });
  assert.deepEqual(c.points, [{ text: 'x', cites: ['B0000001:421'] }]);
  assert.equal(c.covered, true);
  assert.equal(c.answer, 'a');
  assert.deepEqual(c.consequences, []);
  assert.deepEqual(c.next, ['存證信函']);
  assert.equal(c.sources.length, 1);
  assert.equal(cleanChat({ covered: true, points: [] }).covered, false);
  assert.equal(historyOf(Array.from({ length: 20 }, (_, i) => ({ role: 'user', text: String(i) }))).length, 16);
  const r = await chatLaw({ q: 'x' }, { fetcher: async () => ({ ok: false, status: 404, json: async () => ({}) }) });
  assert.equal(r.error, 'soon');
});

test('問法律: judgments and rules cite like articles, only those the answer carries; follows sent as the proxy reads them', () => {
  const jid = 'TPSV,114,台上,2031,20260514,1';
  const c = cleanChat({ covered: true, answer: 'a', sources: [], cases: [{ jid, d: '2026-05-14', t: '請求返還押金', no: '最高法院民事 114年度台上字第2031號' }, { jid: '<x>' }], rules: [{ id: '教育部:FL001', n: '注意事項', url: 'javascript:1', text: true }], people: [{ id: '1261', n: '吳春城' }, { id: 'x', n: 'y' }], votes: [{ id: 'v1', t: '表決' }], meets: [{ id: 'm1', t: '會議', d: '2026-10-22' }], points: [{ text: 'x', cites: [jid, 'TPSV,1,台上,1,20200101,1'] }, { text: 'y', cites: ['教育部:FL001'] }] });
  assert.deepEqual(c.points.map(p => p.cites), [[jid], ['教育部:FL001']]);
  assert.deepEqual([c.cases.length, c.rules[0].url, c.rules[0].text, c.people.length, c.votes.length, c.meets.length], [1, '', true, 1, 1, 1]);
  assert.deepEqual(cleanChat({ covered: true, answer: 'a', votes: [{ id: 'v1', t: '表決' }], points: [] }).covered, true);
  assert.deepEqual(historyOf([{ role: 'model', text: 'a', cites: ['B0000001:1', jid] }])[0].cites, ['B0000001:1']);
  assert.deepEqual(mineOf({ laws: { B0000001: 'd' }, items: { '11:01126': 'd' }, people: { 1261: 'd' }, marks: [{ p: 'B0000001', k: '184' }, { p: 'x', k: 'y' }] }), { laws: ['B0000001'], items: ['11:01126'], people: ['1261'], marks: ['B0000001:184'] });
});

import { encodeMine, decodeMine, mergeMine } from '../public/lib/store.mjs';
test('mine on the Pass: round trip, newer copy decides, later seen days kept', () => {
  const a = { laws: { A: '2026-10-01', B: '2026-10-02' }, items: { '11:1': '2026-10-01' }, marks: [{ p: 'A', k: '1' }], recent: ['A', 'B'], t: 100, seenChanges: '' };
  const back = decodeMine(encodeMine(a));
  assert.deepEqual(back.laws, a.laws);
  assert.equal(decodeMine('nope'), null);
  assert.equal(decodeMine('{"v":2}'), null);
  // Theirs newer: B unfollowed there stays unfollowed; A's later day kept from ours.
  const theirs = { laws: { A: '2026-09-01', C: '2026-10-05' }, items: {}, marks: [], recent: ['C'], t: 200 };
  const m = mergeMine({ ...a, laws: { ...a.laws, A: '2026-10-09' } }, theirs);
  assert.deepEqual(m.laws, { A: '2026-10-09', C: '2026-10-05' });
  assert.deepEqual(m.items, {});
  assert.deepEqual(m.recent, ['C', 'A', 'B']);
  assert.equal(m.t, 200);
  // Ours newer: ours decides.
  assert.deepEqual(mergeMine(a, { ...theirs, t: 50 }).laws, a.laws);
  // Councillors followed travel and merge as the rest; an older copy without them reads as none.
  assert.deepEqual(decodeMine(encodeMine({ ...a, cc: { 'tpe:王小明': '2026-11-10' } })).cc, { 'tpe:王小明': '2026-11-10' });
  assert.deepEqual(decodeMine(encodeMine(a)).cc, {});
  assert.deepEqual(mergeMine({ ...a, cc: { 'kee:A': '2026-11-01' } }, { ...theirs, cc: { 'kee:A': '2026-11-09', 'hsq:B': '2026-11-02' } }).cc, { 'kee:A': '2026-11-09', 'hsq:B': '2026-11-02' });
});

test('問法律: the proxy 404 before the route ships reads as soon', async () => {
  const r = await chatLaw({ q: 'x' }, { fetcher: async () => ({ ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND' } }) }) });
  assert.equal(r.error, 'soon');
  const c = await chatLaw({ q: 'x' }, { fetcher: async () => ({ ok: false, status: 429, json: async () => ({ error: 'cap', left: 0 }) }) });
  assert.equal(c.error, 'cap');
});

import { passFetch, askBill, askDiff, askRuling, askTown } from '../public/lib/ask.mjs';
test('AI calls carry the Law Pass session, a 401 asked once more with a new token', async () => {
  const urls = [];
  let n = 0;
  const s = { ensureToken: async ({ renew }) => (renew ? 'new' : 'old') };
  const f = passFetch(s, async (url, init) => (urls.push([url, init.headers['Content-Type']]), { status: n++ ? 200 : 401 }));
  const r = await f('https://w/law-chat', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200);
  assert.deepEqual(urls, [['https://w/law-chat?v=1&qt=old', 'text/plain'], ['https://w/law-chat?v=1&qt=new', 'text/plain']]);
});
test('bill and diff explanations: shapes kept, cites only among the asked', async () => {
  const b = await askBill({ bill: '20' }, async () => ({ ok: true, json: async () => ({ answer: 'a', changes: [{ text: 'x', articles: ['5', '6'] }, { text: '' }], who: ['勞工'], covered: true }) }));
  assert.deepEqual(b.changes, [{ text: 'x', articles: ['5', '6'] }]);
  assert.deepEqual(b.who, ['勞工']);
  const d = await askDiff({ p: 'B', arts: ['1'] }, async () => ({ ok: true, json: async () => ({ answer: 'a', points: [{ text: 'y', cites: ['1', '9'] }], covered: true }) }));
  assert.deepEqual(d.points, [{ text: 'y', cites: ['1'] }]);
  const e = await askBill({ bill: '20' }, async () => ({ ok: false, status: 404, json: async () => ({ error: 'bill' }) }));
  assert.equal(e.error, 'bill');
});
test('a ruling explained: the body sent, a point kept only with a paragraph that came back quoted', async () => {
  let sent;
  const r = await askRuling({ id: 'j115-7', q: ' 誰 ' }, async (u, init) => ((sent = JSON.parse(init.body)), { ok: true, json: async () => ({ answer: 'a', held: 'h', points: [{ text: 'x', cites: ['4', '9'] }, { text: 'y', cites: ['8'] }], who: ['業者', ''], quotes: { 4: ['理由', '段落【2】'] }, covered: true, left: 3 }) }));
  assert.deepEqual(sent, { mode: 'ruling', id: 'j115-7', q: '誰', lang: 'zh' });
  assert.deepEqual(r.points, [{ text: 'x', cites: ['4'] }]);
  assert.deepEqual([r.held, r.who, r.covered, r.left], ['h', ['業者'], true, 3]);
  assert.equal((await askRuling({ id: 's1' }, async () => ({ ok: false, status: 404, json: async () => ({ error: 'ruling' }) }))).error, 'ruling');
  assert.match(askError('ruling'), /裁判/);
});
test('a member\'s 總質詢 summed up: the body sent, a point kept only with a turn that came back quoted', async () => {
  let sent;
  const r = await askTown({ tc: 10004010, file: 't10-8r', url: 'https://www.zhubei.gov.tw/a.pdf', n: '3' }, async (u, init) => ((sent = JSON.parse(init.body)), { ok: true, json: async () => ({ answer: ' a ', points: [{ text: 'x', cites: ['2', '7'] }, { text: 'y', cites: ['5'] }], promised: '會後研議', quotes: { 2: ['林市長', '市長', '會研議'] }, covered: true, left: 9 }) }));
  assert.deepEqual(sent, { mode: 'town', tc: '10004010', file: 't10-8r', url: 'https://www.zhubei.gov.tw/a.pdf', n: 3, lang: 'zh' });
  assert.deepEqual(r.points, [{ text: 'x', cites: ['2'] }]);
  assert.deepEqual([r.answer, r.promised, r.covered, r.left], ['a', '會後研議', true, 9]);
  assert.equal((await askTown({ tc: '1', file: 'f', url: 'u', n: 0 }, async () => ({ ok: false, status: 404, json: async () => ({ error: 'town' }) }))).error, 'town');
  assert.match(askError('town'), /質詢/);
});

import { lawCounts, latestRulings } from '../public/lib/rulings.mjs';
test('rulings: a count per law (each judgment once), the newest few for home', () => {
  const r = [['TPSV,1', '2026-10-01', 'a', ['B0000001:1', 'B0000001:2', 'C0010001:5']], ['TPSM,2', '2026-09-01', 'b', ['C0010001:7']]];
  assert.deepEqual(lawCounts(r), { B0000001: 1, C0010001: 2 });
  assert.deepEqual(latestRulings(r, 1), [['TPSV,1', '2026-10-01', 'a', ['B0000001:1', 'B0000001:2', 'C0010001:5']]]);
});

test('rulings: monthly archives, newest first, only months still to read', async () => {
  const { archiveMonths, pendingMonths } = await import('../public/lib/rulings.mjs');
  const list = archiveMonths([
    { title: 'Delete-Infor裁判書', filesets: [{ fileSetId: 70692, resourceFormat: 'CSV' }] },
    { title: '202605裁判書--(20260916Update)', filesets: [{ fileSetId: 70689, resourceFormat: 'RAR' }] },
    { title: '202607裁判書--(20260916Update)', filesets: [{ fileSetId: 70691, resourceFormat: 'RAR' }] },
    { title: '202001裁判書', filesets: [{ fileSetId: 1, resourceFormat: 'RAR' }] }
  ]);
  assert.deepEqual(list.map(m => m.month), ['202607', '202605', '202001']);
  assert.deepEqual(pendingMonths(list, ['202607'], new Date('2026-10-18')).map(m => m.id), [70689]);
});

test('授權: a regulation rests on the articles its enabling sentence names, and laws list them back', async () => {
  const { basisOf, delegations, regCount } = await import('../public/lib/deleg.mjs');
  const names = new Map([['監獄行刑法', 'I0040001'], ['民法', 'B0000001'], ['勞動基準法', 'N0030001']]);
  assert.deepEqual(basisOf('本細則依監獄行刑法（以下簡稱本法）第一百五十五條規定訂定之。\n家屬：指依民法第一千一百二十二條規定之人。', names), ['I0040001:155']);
  assert.deepEqual(basisOf('本辦法依勞動基準法第四十五條第四項及第四十九條之一規定訂定之。', names), ['N0030001:45', 'N0030001:49-1']);
  const rows = [['N0030001', '勞動基準法', '法律'], ['I0040001', '監獄行刑法', '法律']];
  const d = delegations([
    { p: 'N0030003', n: '勞工請假規則', a: [['A', '1', '本規則依勞動基準法第四十三條規定訂定之。']] },
    { p: 'N0030002', n: '勞動基準法施行細則', a: [['A', '1', '本細則所稱…']] }
  ], names, rows);
  assert.deepEqual(d.N0030001.to['43'], [['N0030003', '勞工請假規則']]);
  assert.deepEqual(d.N0030001.rest, [['N0030002', '勞動基準法施行細則']]);
  assert.deepEqual(d.N0030003.from, [['N0030001', '43']]);
  assert.equal(regCount(d.N0030001), 2);
});

test('saved chats: kept newest first, failed questions dropped, renames stay, capped', async () => {
  const { putChat, renameChat, dropChat, saveChats, loadChats, titleOf, MAX_CHATS } = await import('../public/lib/chats.mjs');
  const mem = { v: {}, getItem(k) { return this.v[k] ?? null; }, setItem(k, x) { this.v[k] = x; } };
  const r = { answer: 'a', points: [] };
  let list = putChat([], { id: 'c1', turns: [{ role: 'user', text: '房東不還押金怎麼辦？' }, { role: 'model', r }, { role: 'user', text: 'x' }, { role: 'model', error: 'cap' }] }, 1);
  assert.equal(list[0].turns.length, 2);
  assert.equal(list[0].t, '房東不還押金怎麼辦？');
  assert.deepEqual(putChat([], { id: 'c2', turns: [{ role: 'user', text: 'q' }, { role: 'model', wait: true }] }), []);
  list = renameChat(list, 'c1', '押金');
  list = putChat(list, { id: 'c1', turns: [...list[0].turns, { role: 'user', text: 'q2' }, { role: 'model', r }] }, 2);
  assert.equal(list[0].t, '押金');
  list = putChat(list, { id: 'c3', turns: [{ role: 'user', text: 'b' }, { role: 'model', r }] }, 3);
  assert.deepEqual(list.map(c => c.id), ['c3', 'c1']);
  assert.deepEqual(dropChat(list, 'c3').map(c => c.id), ['c1']);
  saveChats(list, mem);
  assert.deepEqual(loadChats(mem).map(c => c.id), ['c3', 'c1']);
  const many = Array.from({ length: MAX_CHATS + 5 }, (_, i) => ({ id: `x${i}`, t: 't', u: i, turns: [] }));
  assert.equal(saveChats(many, mem).length, MAX_CHATS);
  assert.equal(titleOf([{ role: 'user', text: 'a'.repeat(50) }]).length, 40);
});

test('政府公告: feeds parsed and merged', async () => {
  const { parseFeed, mergeNews } = await import('../public/lib/news.mjs');
  const xml = `<rss><channel><title>公布欄</title><item><title><![CDATA[最低工資連11漲!每月30,900元]]></title><link>
    https://www.mol.gov.tw/a/1/
  </link><description><![CDATA[<p>自116年1月1日起，每小時205元。</p>]]></description><pubDate>Wed, 30 Sep 2026 02:00:00 GMT</pubDate></item><item><title>金管會每日新聞（115年10月16日）</title><link>https://x/2</link></item></channel></rss>`;
  const items = parseFeed(xml, '勞動部');
  assert.deepEqual(items, [['2026-09-30', '勞動部', '最低工資連11漲!每月30,900元', 'https://www.mol.gov.tw/a/1/', '自116年1月1日起，每小時205元。']]);
  const kept = mergeNews([['2020-01-01', 'x', 'old', 'u0', ''], ['2026-01-01', 'x', '健保費率調整', 'u1', '']], items, new Date('2026-10-18'));
  assert.deepEqual(kept.map(r => r[3]), ['https://www.mol.gov.tw/a/1/', 'u1']);
});

test('chat: notices and bills the answer drew on are kept only in a safe shape', async () => {
  const { cleanChat } = await import('../public/lib/chat.mjs');
  const r = cleanChat({ covered: true, answer: 'a', points: [], sources: [], notices: [{ t: '最低工資', url: 'https://www.mol.gov.tw/a/', d: '2026-09-30', agency: '勞動部' }, { t: 'x', url: 'javascript:alert(1)' }], bills: [{ k: '11:07148', n: '學校午餐及營養促進條例', stage: 4 }, { k: 'bad key', n: 'y' }] });
  assert.deepEqual(r.notices, [{ t: '最低工資', url: 'https://www.mol.gov.tw/a/', d: '2026-09-30', agency: '勞動部' }]);
  assert.deepEqual(r.bills, [{ k: '11:07148', n: '學校午餐及營養促進條例', stage: 4 }]);
});

test('chat: an answer grounded in a notice is covered without article cites', async () => {
  const { cleanChat } = await import('../public/lib/chat.mjs');
  const r = cleanChat({ covered: true, answer: '明年每月30,900元', points: [{ text: '每小時205元', cites: [] }], sources: [], notices: [{ t: '最低工資', url: 'https://www.mol.gov.tw/a/' }] });
  assert.equal(r.covered, true);
  assert.equal(r.points.length, 1);
  assert.equal(cleanChat({ covered: true, answer: 'x', points: [{ text: 'y', cites: [] }], sources: [] }).covered, false);
});

test('chat: budget sources (budget:<k>, Chinese keys too) are kept', async () => {
  const { cleanChat } = await import('../public/lib/chat.mjs');
  const r = cleanChat({ covered: true, answer: 'a', points: [], sources: [], bills: [{ k: 'budget:116', n: '116年度中央政府總預算案', stage: -1 }, { k: 'budget:114追加', n: 'x', stage: -1 }, { k: 'budget:<b>', n: 'y' }] });
  assert.deepEqual(r.bills.map(b => b.k), ['budget:116', 'budget:114追加']);
});

test('bills: a party counts once whatever its spelling', () => {
  const k1 = compactBill(raw('11', { '提案單位/提案委員': '本院中國國民黨黨團' }));
  const k2 = compactBill(raw('12', { '提案單位/提案委員': '本院國民黨黨團' }));
  const d1 = compactBill(raw('13', { '提案單位/提案委員': '本院民主進步黨黨團' }));
  const [it] = foldBills([k1, k2, d1]);
  assert.deepEqual(it.by, [['國民黨', 2], ['民進黨', 1]]);
});

test('a judgment id reads as its kind and 案號', async () => {
  const { caseKind, caseNo } = await import('../public/lib/rulings.mjs');
  assert.deepEqual(caseKind('TPSM,115,台上,3024,20260930,1'), ['刑事', 'Criminal', 'red']);
  assert.equal(caseKind('TPAA,115,上,300,20260930,1')[0], '行政');
  assert.equal(caseKind('JCCC,114,憲判,1,20250101,1')[0], '憲法');
  assert.equal(caseNo('TPSV,115,台上,12,20260930,1'), '115年度台上字第12號');
});

test('a bill version’s 案由 reads as its reason', async () => {
  const { whyOf } = await import('../public/lib/bills.mjs');
  assert.equal(whyOf('本院台灣民眾黨黨團，有鑑於勞動基準法第五十五條勞工退休金給與標準未有調整，爰擬具「勞動基準法第五十五條條文修正草案」。是否有當？敬請公決。'), '因為勞動基準法第五十五條勞工退休金給與標準未有調整。');
  assert.equal(whyOf('本院委員邱鎮軍、廖偉翔等19人，有鑑於少子女化問題日趨嚴重，爰擬具「勞動基準法第五十條條文修正草案」，將婚假全面周延。是否有當？敬請公決。'), '因為少子女化問題日趨嚴重，將婚假全面周延。');
  assert.equal(whyOf('本院委員李坤城等21人，為提升學校午餐品質，爰擬具「學校午餐及飲食教育條例草案」，俾利提升品質。是否有當？敬請公決。'), '為了提升學校午餐品質，俾利提升品質。');
  assert.equal(whyOf(''), '');
  const { aboutOf } = await import('../public/lib/bills.mjs');
  // A card's line: the purpose clause when there is one, else the reason; none for a motion.
  assert.equal(aboutOf('本院委員甲等16人，鑑於就學貸款負擔沉重，為減輕學生負擔，爰擬具「大學法第三十五條條文修正草案」。是否有當？敬請公決。'), '為了減輕學生負擔');
  assert.equal(aboutOf('本院委員乙等20人，有鑑於少子女化問題日趨嚴重，爰擬具「甲法草案」。是否有當？敬請公決。'), '少子女化問題日趨嚴重');
  assert.equal(aboutOf('針對第11屆第6會期第2次會議報告事項第32案院會所作之決定提出復議。'), '');
});

test('立委 feed: bills, one 質詢 per meeting a day, whole-bill votes, newest first', async () => {
  const { personFeed, feedNew } = await import('../public/lib/ly.mjs');
  const x = { n: '王小明', bills: [['1', '2026-09-01', 'A法修正草案', '交付審查']], clips: [['2026-09-10', '院會', 7, '10:00', 120], ['2026-09-10', '院會', 8, '11:00', 60], ['2026-08-01', '內政委員會', 9, '', 30]] };
  const votes = { names: ['王小明'], votes: [['v1', '2026-09-20', '討論事項 A法 全案', 'a', [0], [], [], []], ['v2', '2026-09-19', '第3條', 'a', [0], [], [], []]] };
  const f = personFeed(x, votes);
  assert.deepEqual(f.map(e => [e.k, e.d]), [['vote', '2026-09-20'], ['clip', '2026-09-10'], ['bill', '2026-09-01'], ['clip', '2026-08-01']]);
  assert.equal(f[1].sec, 180);
  assert.equal(f[0].m, 'y');
  assert.equal(feedNew(f, '2026-09-05'), 2);
  assert.equal(feedNew(f, ''), 0);
});

test('授權: 訂之 wording, spaced article numbers, a former name, and a name with its 制定 date', async () => {
  const { basisOf, delegations, formerNames } = await import('../public/lib/deleg.mjs');
  const { nameMap } = await import('../public/lib/refs.mjs');
  const rows = [['A0010001', '規費法', '法律'], ['L0040001', '食品安全衛生管理法', '法律'], ['D0020053', '總統副總統選舉罷免法（舊 36.03.31 制定）', '法律', '', '', '廢'], ['D0020054', '總統副總統選舉罷免法（新 84.08.09 制定）', '法律']];
  const names = nameMap(rows);
  assert.equal(names.get('總統副總統選舉罷免法'), 'D0020054');
  assert.deepEqual(basisOf('本標準依規費法第十條第一項規定訂之。', names), ['A0010001:10']);
  assert.deepEqual(basisOf('編      註：本編制表依據規費法第 4  條第 1  項訂定，內容請參閱相關圖表附檔。', names), ['A0010001:4']);
  assert.deepEqual(basisOf('本辦法依總統副總統選舉罷免法第六十二條第四項規定訂定之。', names), ['D0020054:62']);
  const former = formerNames([{ p: 'L0040001', h: '修正公布名稱及全文（原名稱：食品衛生管理法；新名稱：食品安全衛生管理法）' }], names);
  assert.equal(former.get('食品衛生管理法'), 'L0040001');
  const d = delegations([{ p: 'L0040099', n: '卵磷脂衛生標準', a: [['A', '1', '本標準依食品衛生管理法第十七條規定訂定之。']] }], names, rows, former);
  assert.deepEqual(d.L0040001.rest, [['L0040099', '卵磷脂衛生標準']]);
});

import { compactMeet, sittings, sittingState, nextSitting, roomOf, liveOf, liveHls } from '../public/lib/agenda.mjs';
test('議程: meetings kept small, live by Taiwan time, a bill’s next sitting, IVOD’s channel', () => {
  const raw = {
    會議代碼: '委員會-11-6-26-3', 會議種類: '委員會', 會議標題: '社福委員會第3次全體委員會議', '委員會代號:str': ['社會福利及衛生環境委員會'],
    會議資料: [{ 日期: '2026-10-22', 開始時間: '2026-10-22T09:00:00', 結束時間: '2026-10-22T17:30:00', 會議地點: '群賢樓801會議室', 會議單位: '社會福利及衛生環境委員會', 會議事由: '一、繼續審查行政院函請審議「食品安全衛生管理法部分條文修正草案」案。', ppg_url: 'u' }],
    議事網資料: [{ 關係文書: { 議案: [{ 標題: '一、宣讀議事錄。' }, { 標題: '二、本院委員甲等16人擬具「乙法第一條條文修正草案」，請審議案。', 議案編號: '202110000010000', 法律編號: ['09999'] }] }, 連結: [{ 類型: 'video', 連結: 'https://ivod.ly.gov.tw/Demand/Meetvod?Meet=1' }] }],
    發言紀錄: [{ smeetingDate: '2026-10-22', legislatorNameList: ['王一', '李二'] }, { smeetingDate: '2026-10-22', legislatorNameList: ['王一'] }]
  };
  const m = compactMeet(raw);
  assert.equal(m.room, '社會福利及衛生環境委員會');
  assert.deepEqual(m.days, [{ d: '2026-10-22', from: '09:00', to: '17:30', place: '群賢樓801會議室', ppg: 'u' }]);
  assert.deepEqual(m.bills, [{ id: '202110000010000', t: '乙法第一條條文修正草案', laws: ['09999'], cat: '' }]);
  assert.deepEqual(m.speakers, { '2026-10-22': ['王一', '李二'] });
  assert.equal(m.videos.length, 1);
  assert.equal(roomOf({ 會議種類: '院會', 會議資料: [{ 會議單位: '院會' }] }), '立法院會議');
  const s = sittings([m])[0];
  assert.equal(sittingState(s, new Date('2026-10-22T00:30:00Z')), 'later'); // 08:30 in Taipei
  assert.equal(sittingState(s, new Date('2026-10-22T03:00:00Z')), 'live');
  assert.equal(sittingState(s, new Date('2026-10-22T10:00:00Z')), 'done');
  assert.equal(sittingState(s, new Date('2026-10-21T03:00:00Z')), 'ahead');
  const now = new Date('2026-10-20T03:00:00Z');
  assert.equal(nextSitting([m], { law: '09999' }, now)?.d, '2026-10-22');
  assert.equal(nextSitting([m], { name: '食品安全衛生管理法' }, now)?.m.id, m.id);
  assert.equal(nextSitting([m], { name: '安全衛生管理法' }, now), null);
  assert.equal(nextSitting([m], { law: '09999' }, new Date('2026-10-23T03:00:00Z')), null);
  const rows = [{ unit: '社會福利及衛生環境委員會', time: '2026-10-22 09:00', place: '群賢樓801會議室', status: '會議進行中', title: '社福委員會第3次全體委員會議（事由：…）', ch: 3 }, { unit: '院會', time: '2026-10-22 14:00', place: '本院議場', status: '會議尚未開始', title: '', ch: null }];
  assert.equal(liveOf(rows, m, s).place, '群賢樓801會議室');
  assert.equal(liveOf(rows, m, { ...s, from: '14:00' }), null);
  assert.match(liveHls(3), /ly-live3\/live-hls-cl-tv\/index\.m3u8$/);
});

test('問法律 streamed: each step heard, then the answer with its verdict, facts and timeline', async () => {
  const { chatLaw, stageText } = await import('../public/lib/chat.mjs');
  const lines = [{ stage: 'find' }, { stage: 'found', arts: 4 }, { stage: 'write' }, { status: 200, covered: true, verdict: '房東不能扣光押金', facts: [{ k: '時效', v: '2 年' }, { k: '', v: 'x' }], timeline: [{ d: '2026-01-10', t: '三讀' }], answer: 'a', points: [{ text: 'x', cites: ['B0000001:421'] }], sources: [{ p: 'B0000001', n: '民法', key: '421' }] }];
  const text = lines.map(o => JSON.stringify(o)).join('\n');
  const enc = new TextEncoder().encode(text);
  // Split mid-line, as a network would.
  const body = new ReadableStream({ start(c) { c.enqueue(enc.slice(0, 30)); c.enqueue(enc.slice(30)); c.close(); } });
  const heard = [];
  let sent;
  const r = await chatLaw({ q: 'x' }, { fetcher: async (u, o) => ((sent = JSON.parse(o.body)), { status: 200, headers: new Headers({ 'content-type': 'application/x-ndjson' }), body }), onStage: o => heard.push(o.stage) });
  assert.equal(sent.stream, true);
  assert.deepEqual(heard, ['find', 'found', 'write']);
  assert.equal(r.verdict, '房東不能扣光押金');
  assert.deepEqual(r.facts, [{ k: '時效', v: '2 年' }]);
  assert.deepEqual(r.timeline, [{ d: '2026-01-10', t: '三讀' }]);
  assert.match(stageText({ stage: 'found', arts: 4 }), /找到 4 條/);
  // (What it's really looking at: a legislator's record, a budget, not 找條文 all along.)
  assert.equal(stageText({ stage: 'find' }), '理解問題，找相關資料…');
  assert.equal(stageText({ stage: 'found', arts: 2, look: ['people'] }), '找到 2 條條文，查立委的提案與表決…');
  assert.equal(stageText({ stage: 'found', arts: 0, look: ['budget', 'bills'] }), '查預算進度和立法院進度…');
  assert.equal(stageText({ stage: 'write', arts: 3, people: ['林思銘'], votes: 6 }), '依林思銘的紀錄和3 條條文撰寫回答…');
  assert.equal(stageText({ stage: 'write' }), '撰寫回答中…');
  assert.equal(stageText({ stage: 'found', arts: 3, look: ['cases'] }, true), '3 articles found; checking rulings and rules…');
  const cap = await chatLaw({ q: 'x' }, { fetcher: async () => ({ status: 200, headers: new Headers({ 'content-type': 'application/x-ndjson' }), body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"stage":"find"}\n{"status":429,"error":"cap","left":0}\n')); c.close(); } }) }) });
  assert.equal(cap.error, 'cap');
});

test('預告: a draft’s table read from where its words sit; its purpose in a line', async () => {
  const { readDraft, draftWhy } = await import('../public/lib/notices.mjs');
  const w = (page, x0, y0, t) => ({ page, x0, y0, x1: x0 + t.length * 10, t });
  const words = [
    w(0, 70, 84, '行政院公報'), w(0, 100, 120, '某某辦法修正草案總說明'),
    w(0, 100, 140, '某某辦法於九十年訂定。為保障民眾權益，爰擬具本辦法修正草案。'),
    w(0, 100, 165, '某某辦法修正草案條文對照表'),
    w(0, 160, 185, '修正條文'), w(0, 283, 185, '現行條文'), w(0, 416, 185, '說明'),
    w(0, 120, 198, '第二條'), w(0, 175, 198, '本辦法'), w(0, 243, 198, '第二條'), w(0, 298, 198, '本法'), w(0, 366, 198, '一、修正文字。'),
    w(0, 131, 211, '適用於全國。'), w(0, 254, 211, '適用於全國。'),
    w(0, 300, 800, '2'),
    w(1, 120, 198, '第三條'), w(1, 175, 198, '新規定。'), w(1, 366, 198, '一、本條新增。')
  ];
  const d = readDraft(words);
  assert.match(d.about, /^某某辦法於九十年訂定/);
  assert.deepEqual(d.rows.map(r => [r.a, r.now, r.old]), [['第二條', '本辦法適用於全國。', '本法適用於全國。'], ['第三條', '新規定。', '']]);
  assert.equal(draftWhy(d.about), '為保障民眾權益');
});

test('a search also tries 台/臺, a law’s short name and everyday words', async () => {
  const { expand } = await import('../public/lib/find.mjs');
  assert.ok(expand('台北').includes('臺北'));
  assert.ok(expand('勞基法').includes('勞動基準法'));
  assert.ok(expand('食安').includes('食品安全'));
});

test('問法律\'s city: picked, else the family places\' counties; sent with a question', async () => {
  const { citiesOf, readCity, saveCity, chatLaw } = await import('../public/lib/chat.mjs');
  const m = new Map();
  const store = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
  assert.equal(readCity(store), null);
  assert.deepEqual(citiesOf(null, [{ county: '台北市', town: '大安區' }, { lat: 25, lon: 121 }, null, { county: '新北市' }]), ['臺北市', '新北市']);
  saveCity('臺南市', store);
  assert.equal(readCity(store), '臺南市');
  assert.deepEqual(citiesOf(readCity(store), [{ county: '臺北市' }]), ['臺南市']);
  saveCity('', store);
  assert.deepEqual(citiesOf(readCity(store), [{ county: '臺北市' }]), []);
  let sent;
  await chatLaw({ q: 'x', city: ['臺南市'] }, { fetcher: async (u, o) => ((sent = JSON.parse(o.body)), { status: 500, headers: new Headers(), json: async () => ({}) }) });
  assert.deepEqual(sent.city, ['臺南市']);
});

test('a rule\'s text as its points, broken lines joined; laws it names linked', async () => {
  const { ruleBlocks, ruleHtml, linkedHtml } = await import('../public/lib/view.mjs');
  const t = '一、教育部為協助高級中等學校落實高級中等教育法第\n\n　　五十三條規定，特訂定本注意事項。\n\n二、用詞定義如下：\n\n　(一)學生會：以全校學生選舉產生之\n\n　　　會長所成立。\n三、學校應輔導。\n　　前項人員得支領鐘點費。';
  assert.deepEqual(ruleBlocks(t).map(b => [b.k, b.no, b.t]), [
    ['item', '一、', '教育部為協助高級中等學校落實高級中等教育法第五十三條規定，特訂定本注意事項。'],
    ['item', '二、', '用詞定義如下：'],
    ['sub', '（一）', '學生會：以全校學生選舉產生之會長所成立。'],
    ['item', '三、', '學校應輔導。'],
    ['item more', '', '前項人員得支領鐘點費。']
  ]);
  assert.deepEqual(ruleBlocks('第 1 條\n本自治條例依地方制度法訂定之。').map(b => [b.k, b.no, b.t]), [['art', '第1條', '本自治條例依地方制度法訂定之。']]);
  const names = new Map([['刑法', 'C0000001'], ['道路交通管理處罰條例', 'K0040012']]);
  const html = linkedHtml('（道路交通管理處罰條例第五十五條及第五十六條）拖吊；依第三條辦理', names);
  assert.match(html, /href="#law=K0040012&amp;a=55"/);
  assert.match(html, /href="#law=K0040012&amp;a=56"/);
  assert.doesNotMatch(html, /a=3"/);
  assert.match(linkedHtml('釋字第748號解釋', names), /href="#r=s748"/);
  assert.match(ruleHtml('一、依刑法第二百十八條。', names), /<p class="lw-rule item d0"><b>一、<\/b><span>依<a class="lw-ref"/);
});

test('plain text as its structure: points run together split, headings, the court\'s 【N】', async () => {
  const { textBlocks } = await import('../public/lib/view.mjs');
  const brief = b => [b.k, b.no, b.t, b.d, b.head || false, b.pn || ''];
  // One line holding every point (財政部's rules come so), 1. and （1） under them.
  assert.deepEqual(textBlocks('一、為處理驗放，特訂定本要點。二、依下列規定：（一）在港船舶：1.輸出人申報。2.加油用船如下：（1）業者所有。（2）承攬廠商所有。（二）其他。三、附則。').map(brief), [
    ['item', '一、', '為處理驗放，特訂定本要點。', 0, false, ''],
    ['item', '二、', '依下列規定：', 0, false, ''],
    ['sub', '（一）', '在港船舶：', 1, false, ''],
    ['num', '1.', '輸出人申報。', 2, false, ''],
    ['num', '2.', '加油用船如下：', 2, false, ''],
    ['par', '（1）', '業者所有。', 3, false, ''],
    ['par', '（2）', '承攬廠商所有。', 3, false, ''],
    ['sub', '（二）', '其他。', 1, false, ''],
    ['item', '三、', '附則。', 0, false, '']
  ]);
  // Never inside a quote, never a lone number that doesn't run on.
  assert.equal(textBlocks('規定：「有下列情形之一者：一、未成年。二、受監護。」與憲法無違。').length, 1);
  assert.equal(textBlocks('其第三款。二、三級品不在此限。').length, 1);
  // 憲法法庭's reasons: 壹、 and short 一、 lines are headings, the text under them plain.
  assert.deepEqual(textBlocks('壹、聲請人陳述要旨【1】\n聲請人主張：一、甲違憲。二、乙違憲。【2】\n貳、受理要件之審查【3】\n一、系爭規定部分【4】\n經核應予受理。【5】').map(brief), [
    ['top', '壹、', '聲請人陳述要旨', 0, true, '1'],
    ['p', '', '聲請人主張：', 0, false, ''],
    ['item', '一、', '甲違憲。', 1, false, ''],
    ['item', '二、', '乙違憲。', 1, false, '2'],
    ['top', '貳、', '受理要件之審查', 0, true, '3'],
    ['item', '一、', '系爭規定部分', 1, true, '4'],
    ['p', '', '經核應予受理。', 0, false, '5']
  ]);
  // Short points in a list stay points; a lead-in line between two runs is plain.
  assert.deepEqual(textBlocks('有下列情形之一者：\n一、未成年\n二、受監護宣告\n法務部略稱：\n一、甲。').map(b => [b.k, b.head || false]), [['p', false], ['item', false], ['item', false], ['p', false], ['item', false]]);
});

test('施行日期: wrapped lines joined, article numbers linked', async () => {
  const { noteEntries, noteArtsHtml } = await import('../public/lib/view.mjs');
  assert.deepEqual(noteEntries('1.八十八年增訂之第 166-1  條條文施行日期，由行政院會\n  同司法院另定之。'), [{ no: 1, t: '八十八年增訂之第166-1條條文施行日期，由行政院會同司法院另定之。' }]);
  const html = noteArtsHtml('修正公布第32～36、99、979-1條', 'B0000001', new Set(['32', '36', '979-1']));
  assert.match(html, /data-from="32" data-to="36" data-para="0">32～36<\/a>、99、<a [^>]*data-from="979-1"/);
});

test('找法: a question as ideas, the laws holding most of them first, the best-said article first', async () => {
  const { concepts, lawGroups, orderLaws } = await import('../public/lib/find.mjs');
  assert.deepEqual(concepts('網購退貨'), [['網購', '通訊交易'], ['退貨', '解除契約']]);
  assert.deepEqual(concepts('老闆不發薪水怎麼辦'), [['老闆', '雇主'], ['薪水', '工資']]);
  // Said whole in the laws (遺產稅): one idea, not 遺產 and a stray 稅.
  assert.equal(concepts('遺產稅', 40).length, 1);
  const rows = [['L1', '消費者保護法', '法律'], ['L2', '某某辦法', '命令']];
  // Law 0's article 1 holds both ideas; law 1's article 0 one.
  const hits = [[1, 2048], [1, 3]];
  const groups = lawGroups(hits, rows);
  assert.equal(groups[0].law, 0);
  assert.deepEqual(groups[0].arts.find(a => a.i === 1).has, 2);
  const file = { a: [['A', '1', '通則'], ['A', '19', '通訊交易之消費者，得於七日內解除契約。'], ['A', '2', '解除契約'], ['A', '3', '通訊交易']] };
  const ranked = orderLaws([{ ...groups[0], file }], concepts('網購退貨'), { df: [2, 2], N: 100 });
  assert.equal(ranked[0].arts[0].key, '19');
});

test('對話紀錄: chats grouped by day, a gist line, search over questions and verdicts', async () => {
  const { chatGroups, chatGist, chatMatches, questionsIn } = await import('../public/lib/chats.mjs');
  const now = new Date(2026, 9, 31, 12, 0).getTime();
  const at = (d, h = 9) => new Date(2026, 9, 31 - d, h).getTime();
  const c = (id, u, turns = []) => ({ id, t: id, u, turns });
  const groups = chatGroups([c('old', new Date(2026, 8, 3).getTime()), c('a', at(0, 1)), c('b', at(1)), c('c', at(3)), c('d', at(12))], now);
  assert.deepEqual(groups.map(g => [g.key, g.chats.map(x => x.id)]), [['today', ['a']], ['yesterday', ['b']], ['week', ['c']], ['2026-10', ['d']], ['2026-09', ['old']]]);
  const chat = c('房東', 1, [{ role: 'user', text: '房東不退押金' }, { role: 'model', r: { verdict: '', answer: '可以要求退還。必要時提告。' } }, { role: 'user', text: '要寄存證信函嗎' }, { role: 'model', r: { verdict: '建議先寄', answer: '' } }]);
  assert.equal(chatGist(chat), '建議先寄');
  assert.equal(chatGist({ turns: [{ role: 'model', r: { answer: '可以要求退還。必要時提告。' } }] }), '可以要求退還。');
  assert.equal(questionsIn(chat), 2);
  assert.ok(chatMatches(chat, '存證'));
  assert.ok(chatMatches(chat, '先寄 押金'));
  assert.ok(!chatMatches(chat, '機車'));
});

test('no browser popups: confirm, alert and prompt are the kit’s dialogs (Jay 2026-10-31)', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const files = ['public/app.mjs', ...readdirSync(new URL('../public/lib/', import.meta.url)).map(f => `public/lib/${f}`)].filter(f => f.endsWith('.mjs'));
  for (const f of files) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/(?<![\w.$])(window\.)?(confirm|alert|prompt)\(/.test(src), `${f} calls a browser popup`);
  }
});

// 刑法 185-3 (毒駕), 2026-10-30: the committee's report passed 三讀; the 逕付二讀
// versions it took in stayed at 排入院會(討論事項), dated by the 11-03 sitting,
// and a new round (假釋, 77/79-1) was filed the same day. 這週三讀通過 showed
// the law as 政黨協商中 with the new round's purpose (Jay 2026-11-05).
test('bills: versions a 三讀 took in are not open, and 這週三讀通過 shows the passed round', async () => {
  const { passedView } = await import('../public/lib/cards.mjs');
  const { openRound } = await import('../public/lib/bills.mjs');
  const report = compactBill(raw('203', { 議案名稱: '報告併案審查「甲法第二條條文修正草案」', '提案單位/提案委員': '本院司法及法制委員會', 提案日期: '2026-07-30', 最新進度日期: '2026-11-03', 議案狀態: '三讀', 案由: '本院司法及法制委員會 審查報告', 議案流程: [{ 狀態: '排入院會(討論事項)', 日期: ['2026-10-30', '2026-11-03'] }, { 狀態: '三讀', 日期: ['2026-10-30'] }], 關連議案: [{ 議案編號: '201' }] }));
  const direct = compactBill(raw('202', { 提案日期: '2026-08-21', 最新進度日期: '2026-11-03', 議案狀態: '排入院會(討論事項)', 案由: '本院委員甲等16人，為了提高毒駕罰則，爰擬具「甲法第二條條文修正草案」。是否有當？敬請公決。', 議案流程: [{ 狀態: '逕付二讀(交付協商)', 日期: ['2026-08-21'] }, { 狀態: '排入院會(討論事項)', 日期: ['2026-10-30'] }], 關連議案: [{ 議案編號: '203' }] }));
  const listed = compactBill(raw('201', { 提案日期: '2026-06-11', 最新進度日期: '2026-11-03', 議案狀態: '審查完畢', 議案流程: [{ 狀態: '審查完畢', 日期: ['2026-07-30'] }, { 狀態: '排入院會(討論事項)', 日期: ['2026-11-03'] }] }));
  const fresh = compactBill(raw('204', { 議案名稱: '「甲法第七十七條條文修正草案」，請審議案。', 提案日期: '2026-10-30', 最新進度日期: '2026-11-03', 議案狀態: '排入院會', 案由: '本院委員乙等17人，為了配合新增不得假釋之規定，爰擬具「甲法第七十七條條文修正草案」。是否有當？敬請公決。', 議案流程: [{ 狀態: '排入院會', 日期: ['2026-10-30'] }] }));
  const all = [report, direct, listed, fresh];
  assert.deepEqual(openRound(all).map(b => b.id), ['204'], 'only the round filed after the vote is open');
  const [it] = foldBills(all);
  assert.equal(it.passed, '2026-10-30');
  assert.equal(it.open, 1);
  assert.ok(it.stage < PASSED, 'the law itself stands where its new round is');
  const card = passedView(it);
  assert.equal(card.stage, PASSED);
  assert.equal(card.u, '2026-10-30');
  assert.equal(card.count, 3);
  assert.match(card.about, /毒駕/);
  assert.doesNotMatch(card.about, /假釋/);
  // A version tied to a 三讀 but filed after it is a new round, not taken in.
  const later = compactBill(raw('205', { 提案日期: '2026-11-02', 最新進度日期: '2026-11-03', 關連議案: [{ 議案編號: '203' }] }));
  assert.ok(openRound([...all, later]).some(b => b.id === '205'));
});

// The 這週三讀通過 card showed 刑法 已通過 (10/30, 國民黨 +2, 63 版本) and opened
// the newer round's sheet: 剛提出, 民進黨 5, 最新 11/3 排入院會 over a bar at
// 提案 (Jay 2026-11-06). The card opens its own round, and both say the same.
test('bills: a 這週三讀通過 card opens its passed round, and card and sheet agree', async () => {
  const { passedView, billCard, whereNow, stageShort, progress, itemHref } = await import('../public/lib/cards.mjs');
  const { passedRoundOf } = await import('../public/lib/bills.mjs');
  const report = compactBill(raw('203', { 議案名稱: '報告併案審查「甲法第二條條文修正草案」', '提案單位/提案委員': '本院司法及法制委員會', 提案日期: '2026-07-30', 最新進度日期: '2026-11-03', 議案狀態: '三讀', 案由: '本院司法及法制委員會 審查報告', 議案流程: [{ 狀態: '排入院會(討論事項)', 日期: ['2026-10-30', '2026-11-03'] }, { 狀態: '三讀', 日期: ['2026-10-30'] }], 關連議案: [{ 議案編號: '201' }] }));
  const direct = compactBill(raw('202', { 議案名稱: '「甲法第二條條文修正草案」，請審議案。', '提案單位/提案委員': '本院中國國民黨黨團', 提案日期: '2026-08-21', 最新進度日期: '2026-11-03', 議案狀態: '排入院會(討論事項)', 案由: '本院中國國民黨黨團，為了提高毒駕罰則，爰擬具「甲法第二條條文修正草案」。是否有當？敬請公決。', 議案流程: [{ 狀態: '逕付二讀(交付協商)', 日期: ['2026-08-21'] }, { 狀態: '排入院會(討論事項)', 日期: ['2026-10-30'] }], 關連議案: [{ 議案編號: '203' }] }));
  const fresh = compactBill(raw('204', { 議案名稱: '「甲法第七十七條條文修正草案」，請審議案。', '提案單位/提案委員': '本院民主進步黨黨團', 提案日期: '2026-10-30', 最新進度日期: '2026-11-03', 議案狀態: '排入院會', 案由: '本院民主進步黨黨團，為了配合新增不得假釋之規定，爰擬具「甲法第七十七條條文修正草案」。是否有當？敬請公決。', 議案流程: [{ 狀態: '排入院會', 日期: ['2026-10-30'] }] }));
  const all = [report, direct, fresh];
  const [it] = foldBills(all);
  const card = passedView(it);
  // The card's link is the passed round's; the rest of 立法 links the law's open round.
  assert.match(billCard(card), /href="#item=[^"]+&amp;round=passed"/);
  assert.doesNotMatch(billCard(it), /round=passed/);
  assert.equal(itemHref({ k: it.k }), `#item=${it.k.replace(':', '-')}`);
  // The sheet's versions are the card's: the same round, count and articles.
  const round = passedRoundOf(all, card.passed);
  assert.deepEqual(round.map(b => b.id).sort(), ['202', '203']);
  assert.equal(card.count, round.length, 'versions: card = sheet');
  assert.deepEqual(Object.keys(card.arts), ['2'], 'articles: the passed round’s, not 77');
  assert.equal(card.top, '202', 'its newest version, not the new round’s');
  assert.deepEqual(card.by.map(([w]) => w).sort(), ['國民黨'], 'who: the passed round’s');
  // Its sheet reads as the card: passed on the vote's day, the bar at 三讀, the new round a tap on.
  assert.equal(stageShort(card), '已通過');
  assert.match(progress(card, false, { labels: true }), /aria-label="三讀"/);
  const w = whereNow(card, round, false, new Date('2026-11-06T06:00:00Z'));
  assert.equal(w.last, '10/30 三讀通過');
  assert.equal(w.next, '總統公布（收到後 10 天內）');
  assert.equal(w.later, 1, 'the newer round is named, not shown as this one');
  // The open round's sheet: its latest step agrees with its bar (提案, waiting for 一讀).
  assert.match(progress(it, false, { labels: true }), /aria-label="提案"/);
  const o = whereNow(it, all, false, new Date('2026-11-06T06:00:00Z'));
  assert.match(o.last, /排入院會，等一讀$/);
  assert.equal(o.before, '10/30');
});

test('bills: 這週三讀通過 cards and the bill sheet go through the passed round', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/app.mjs', import.meta.url), 'utf8');
  assert.match(src, /passed\.slice\(0, 10\)\.map\(it => card\(passedView\(it\)\)\)/, '這週三讀通過 draws passedView');
  assert.match(src, /openItem\(p\.get\('item'\)\.replace\('-', ':'\), \{ round: p\.get\('round'\) \}\)/, 'the route passes &round=');
  assert.match(src, /round === 'passed' && item\.passed \? passedView\(item\)/, 'the sheet draws the same view as the card');
  assert.match(src, /bills = passedRoundOf\(bills, it\.passed\)/, 'the sheet lists the card’s versions');
});

test('a follow-up sends each answer back as its verdict, answer, facts and points, with their cites', () => {
  const r = { verdict: '最重 3 年', answer: '酒駕成立公共危險罪。', facts: [{ k: '罰鍰', v: '3.6 萬起' }], points: [{ text: '吐氣 0.25 以上即成罪', cites: ['C0000001:185-3'] }], consequences: [{ text: '吊扣駕照', cites: ['K0040012:35'] }] };
  assert.equal(answerText(r), '最重 3 年\n酒駕成立公共危險罪。\n罰鍰：3.6 萬起\n・吐氣 0.25 以上即成罪\n・吊扣駕照');
  assert.deepEqual(answerCites(r), ['C0000001:185-3', 'K0040012:35']);
  // (An answer kept by an older app, only its answer: still sent.)
  assert.equal(answerText({ answer: '可以。' }), '可以。');
  assert.ok(answerText({ answer: 'x'.repeat(900) }).length <= 700);
});

test('問法律 about a council or a 代表會: its bills and rows as cites, each checked; none, no part', () => {
  const c = cleanChat({
    covered: true,
    answer: '有',
    points: [{ text: '有人提案改善停車', cites: ['cc:cha-ab9e-3263', 'cc:nope'] }, { text: '代表會通過回收車', cites: ['tw:10007110:1'] }, { text: '議員質詢過停車費', cites: ['cq:cha-m1-12'] }],
    local: {
      councils: [{ c: 'cha', n: '彰化縣議會', people: [{ id: 'x', n: '楊子賢' }], bills: [{ id: 'cha-ab9e-3263', t: '停車', by: '楊子賢', res: '送縣府研究辦理', d: '' }, { id: 42, t: 'bad' }], talks: [{ id: 'cha-m1-12', who: '楊子賢', d: '2026-08-25', t: '停車費太高' }, { id: 'x', who: '', t: 'no one' }] }, { c: 'BAD', n: 'x', bills: [] }],
      towns: [{ tc: '10007110', n: '溪湖鎮民代表會', rows: [{ id: 'tw:10007110:1', k: '提案', s: '第15次臨時會', t: '資源回收車', by: '', r: '通過' }, { id: 'tw:1:1', t: 'x' }] }]
    }
  });
  assert.deepEqual(c.points.map(p => p.cites), [['cc:cha-ab9e-3263'], ['tw:10007110:1'], ['cq:cha-m1-12']]);
  assert.deepEqual(c.local.councils[0].talks.map(x => x.who), ['楊子賢'], 'a councillor\'s words, named');
  assert.deepEqual(c.local.councils.map(x => [x.c, x.bills.length, x.people[0].n]), [['cha', 1, '楊子賢']]);
  assert.equal(c.local.towns[0].rows.length, 1);
  assert.equal(cleanChat({ covered: true, answer: 'x', points: [] }).local, undefined);
});

test('a wide page\'s columns: each part in its own, and one alone never shown twice', async () => {
  const { spreadCols } = await import('../public/lib/cards.mjs');
  assert.deepEqual(spreadCols([['a', 0], ['b', 1], ['c', 1]], 2), [['a'], ['b', 'c']]);
  assert.deepEqual(spreadCols([['week', 1]], 2), [['week'], []], 'one section on the right only: moved, not copied');
  assert.deepEqual(spreadCols([['a', 1], ['b', 1], ['c', 1]], 2), [['a', 'c'], ['b']]);
});

test('修法追蹤 and following: seen days are Taiwan’s, and a move dated before the data came still shows', async () => {
  const { markSeen, billMoved } = await import('../public/lib/store.mjs');
  // The 03:30 build (19:30 UTC the day before) stamps Taiwan's day: a law looked at the day before shows its change.
  const built = mergeChanges({ items: [] }, [{ p: 'B1', m: '20261116', added: [], amended: ['2'], removed: [] }], new Date('2026-11-16T19:46:00Z'), 120);
  assert.equal(built.items[0].seen, '2026-11-17');
  const mine = { ...loadMine(null), laws: { B1: '2026-11-16' } };
  assert.deepEqual(lawsChanged(mine, built).map(c => c.p), ['B1']);
  // A bill opened on its meeting day, before that day's move is in the data: the move shows the next day.
  const day = new Date('2026-11-17T04:00:00Z');
  mine.items = { 'L:1': '2026-11-01' };
  markSeen(mine, 'items', 'L:1', day, '2026-11-10');
  assert.equal(mine.items['L:1'], '2026-11-10');
  assert.ok(billMoved({ u: '2026-11-17' }, mine.items['L:1'], new Date('2026-11-18T04:00:00Z')));
  // A day still to come (a meeting set for next week) is seen as today, so it counts when it comes.
  markSeen(mine, 'items', 'L:1', day, '2026-11-24');
  assert.equal(mine.items['L:1'], '2026-11-17');
  assert.equal(toggleFollow(mine, 'items', 'L:2', day, '2026-11-12') && mine.items['L:2'], '2026-11-12');
});

// Jay 2026-11-24: 全民共享經濟成果及穩定民生特別條例 passed on 11-20; four days on,
// 立法院's record still said 排入院會(討論事項) and Orbit Law said 政黨協商中, with
// a 復議 motion counted as a second version.
test('a 三讀 the bills record lags: from 立法院’s 咨請公布 list, or three outlets naming the law; never a story that only mentions it', async () => {
  const B = await import('../public/lib/bills.mjs');
  const bill = { id: '202110236990000', t: '全民共享經濟成果及穩定民生特別條例草案', by: '本院國民黨黨團', src: '委員', term: 11, d: '2026-10-02', u: '2026-12-01', st: '排入院會(討論事項)', laws: ['07367'], names: ['全民共享經濟成果及穩定民生特別條例'], flow: [['2026-10-02', 0, '排入院會'], ['2026-10-16', 4, '逕付二讀(交付協商)'], ['2026-11-20', 4, '排入院會(討論事項)']], rel: [], a: '' };
  const motion = { ...bill, id: '202110242190000', t: '針對第11屆第6會期第2次會議報告事項第32案國民黨黨團擬具「全民共享經濟成果及穩定民生特別條例草案」院會所作之決定提出復議。是否有當？請公決案。', flow: [['2026-10-16', 4, '排入院會(討論事項)']] };
  assert.equal(B.isLawBill(motion), false, 'a 復議 motion is no version');
  const [before] = B.foldBills([bill, motion]);
  assert.equal(before.ids.length, 1);
  assert.equal(before.passed, '');
  // The news: headlines naming it (特別條例) and saying passed, three outlets; hedged ones and other laws' don't count.
  const item = (title, who, at) => `<item><title>${title} - ${who}</title><link>https://news.example/${encodeURIComponent(who)}</link><pubDate>${at}</pubDate><source url="x">${who}</source></item>`;
  const xml = [
    item('普發2萬協商破局 藍拚今表決恐難過關', 'Rti', 'Fri, 20 Nov 2026 02:59:54 GMT'),
    item('立院三讀普發2萬特別條例 綠白聯手否決仍不敵藍人數優勢', '公視新聞', 'Fri, 20 Nov 2026 07:56:28 GMT'),
    item('普發現金2萬元特別條例三讀 生效日起三個月內發放完畢', 'UDN', 'Fri, 20 Nov 2026 08:03:15 GMT')
  ].join('');
  assert.equal(B.heardPassed(xml, '2026-10-16', bill.names[0]), null, 'two outlets: not yet');
  const xml3 = xml + item('立院拍板普發2萬元 特別條例三讀過關', 'BigGo 財經', 'Sat, 21 Nov 2026 09:55:00 GMT');
  const heard = B.heardPassed(xml3, '2026-10-16', bill.names[0]);
  assert.equal(heard.d, '2026-11-20');
  assert.equal(B.heardPassed(xml3, '2026-10-16', '預算法'), null, 'a law the stories only mention');
  const [after] = B.foldBills(B.withHeard([bill, motion], new Map([[bill.names[0], heard]])));
  assert.equal(after.passed, '2026-11-20');
  assert.equal(after.stage, 6);
  // 立法院's own 咨請公布 list: passed at the last sitting before it was sent.
  const sent = B.sentIn([{ id: '1150709999', title: '制定全民共享經濟成果及穩定民生特別條例，咨請公布。', content3: '115年11月26日  ( 台立院議字第1150709999號 )' }, { id: '1', title: '本院通過國家運動訓練中心115年度預算案，咨請公布。', content3: '115年9月22日' }]);
  assert.deepEqual(sent.map(x => [x.n, x.sent]), [['全民共享經濟成果及穩定民生特別條例', '2026-11-26']]);
  const [byList] = B.foldBills(B.withHeard([bill], B.sentNews(sent, [bill])));
  assert.equal(byList.passed, '2026-11-20');
  // A law whose 三讀 the record has already, sent days later: nothing to add (a newer version stays open).
  const done = { ...bill, id: 'x', st: '三讀', u: '2026-11-20', flow: [...bill.flow, ['2026-11-20', 6, '三讀']] };
  assert.equal(B.sentNews(sent, [done]).size, 0);
});

// Jay 2026-11-26: 水土保持法 promulgated 11/20 still read 已通過 (MOJ's copy a week behind), and 不副署 showed 6 of 9.
test("bills: 總統公報's list promulgates a law ahead of MOJ; a refused law with new bills filed stays 行政院不副署", async () => {
  const { gazetteIn, unsignedMap } = await import('../public/lib/bills.mjs');
  const { stageShort } = await import('../public/lib/cards.mjs');
  const page = '<td>5</td><td>115年11月20日</td><td>7893</td><td><a>增訂並修正農業發展條例條文</a></td><td>PDF</td><td>6</td><td>115年11月20日</td><td>7893</td><td>修正水土保持法條文</td><td>7</td><td>115年11月25日</td><td>7894</td><td>授予勳章</td>';
  assert.deepEqual(gazetteIn(page), [{ n: '農業發展條例', d: '2026-11-20' }, { n: '水土保持法', d: '2026-11-20' }]);
  const passed = compactBill(raw('9', { 議案狀態: '三讀', 議案流程: [{ 狀態: '三讀', 日期: ['2026-10-30'] }], 法律編號: ['01234'], '法律編號:str': ['水土保持法'] }));
  const pcodes = new Map([['水土保持法', 'M0110001']]);
  const modified = new Map([['M0110001', '20250101']]);
  assert.equal(foldBills([passed], { pcodes, modified })[0].stage, PASSED);
  const [law] = foldBills([passed], { pcodes, modified, published: gazetteIn(page) });
  assert.deepEqual([law.stage, law.pub], [PROMULGATED, '20261120']);
  // Refused, then a new version filed: still 不副署 (it went under the new round's step).
  const refused = compactBill(raw('10', { 議案狀態: '三讀', 議案流程: [{ 狀態: '三讀', 日期: ['2026-10-16'] }], 法律編號: ['05678'], '法律編號:str': ['老人福利法'] }));
  const later = compactBill(raw('11', { 提案日期: '2026-11-18', 最新進度日期: '2026-11-20', 議案流程: [{ 狀態: '排入院會 (交社會福利及衛生環境委員會)', 日期: ['2026-11-20'] }], 法律編號: ['05678'], '法律編號:str': ['老人福利法'] }));
  const [it] = foldBills([refused, later], { unsigned: unsignedMap([{ n: '老人福利法', d: '2026-11-06' }]) });
  assert.ok(it.ns && it.open > 0, JSON.stringify([it.ns, it.open]));
  assert.equal(stageShort(it), '行政院不副署');
});
