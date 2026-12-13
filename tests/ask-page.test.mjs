// 問法律's start was six
// fixed questions home already shows ("試試這樣問 is shit"): now four worth
// asking, each saying why it's there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askIdeas, STARTERS, EVERYDAY } from '../public/lib/chat.mjs';

test('four questions, never home’s fixed ones when nothing is known', () => {
  const ideas = askIdeas({ now: Date.UTC(2026, 10, 6) });
  assert.equal(ideas.length, 4);
  for (const x of ideas) {
    assert.ok(!STARTERS.some(([zh]) => zh === x.q), `${x.q} is one of home's`);
    assert.ok(EVERYDAY.some(([zh]) => zh === x.q));
    assert.equal(x.why, '常見情況');
  }
  assert.notDeepEqual(ideas.map(x => x.q), askIdeas({ now: Date.UTC(2026, 10, 7) }).map(x => x.q), 'a different few the next day');
});

test('what you read, follow and what just moved come first, each saying why', () => {
  const ideas = askIdeas({
    reading: [{ kind: 'bill', id: 'x', title: 'x', href: '#item=x' }, { kind: 'law', id: 'B0000001', title: '民法', href: '#law=B0000001&a=184' }],
    items: [
      { k: 'a', n: '勞動基準法', u: '2026-10-01' },
      { k: 'b', n: '道路交通管理處罰條例', u: '2026-11-01' },
      { k: 'c', n: '舊法', u: '2026-11-05', dropped: true }
    ],
    followed: { a: '2026-10-01' },
    people: true,
    lawTopic: p => (p === 'B0000001' ? 'justice' : 'gov'),
    itemTopic: it => (it.k === 'a' ? 'labor' : 'traffic')
  });
  assert.deepEqual(ideas.map(x => [x.q, x.why, x.topic]), [
    ['民法第 184 條在說什麼？', '剛看過', 'justice'],
    ['勞動基準法要改什麼？', '你追蹤的法案', 'labor'],
    ['我追蹤的立委投了什麼票？', '你追蹤的立委', 'gov'],
    ['道路交通管理處罰條例要改什麼？', '立法院最新進度', 'traffic']
  ]);
  assert.equal(askIdeas({ en: true, people: true })[0].q, 'How did my legislators vote?');
});
