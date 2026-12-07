// A kept chat as text to share (Jay 12-07: "get my chat record out"), and an
// article's 章 over it in its sheet (刑法 §319-3 showed no 妨害性隱私及不實性影像罪).
import test from 'node:test';
import assert from 'node:assert/strict';
import { chatText } from '../public/lib/chats.mjs';
import { headingsOver } from '../public/lib/view.mjs';

test('a chat reads as its questions and answers, each point with what it cites', () => {
  const c = {
    t: '散布性影像',
    turns: [
      { role: 'user', text: 'A 散布小美的性影像會怎樣？' },
      { role: 'model', r: { verdict: 'A 可能有罪', answer: '未經同意散布性影像。', points: [{ text: 'A 成立散布他人性影像罪。', cites: ['C0000001:319-3', 'TPSM,115,台上,1192,20260402,1'] }], consequences: [{ text: '5年以下有期徒刑。', cites: ['C0000001:319-3'] }], next: ['保存截圖'], sources: [{ p: 'C0000001', n: '中華民國刑法', key: '319-3' }], cases: [{ jid: 'TPSM,115,台上,1192,20260402,1', no: '最高法院 115年度台上字第1192號', t: '妨害性隱私' }] } }
    ]
  };
  const t = chatText(c);
  assert.match(t, /^散布性影像\n\n問：A 散布小美的性影像會怎樣？\n答：A 可能有罪\n未經同意散布性影像。/);
  assert.match(t, /・A 成立散布他人性影像罪。（中華民國刑法 第 319-3 條、最高法院 115年度台上字第1192號）/);
  assert.match(t, /後果：\n・5年以下有期徒刑。（中華民國刑法 第 319-3 條）/);
  assert.match(t, /下一步：\n1\. 保存截圖/);
  assert.match(t, /類似判決：最高法院 115年度台上字第1192號 妨害性隱私$/);
});

test('an article’s 章 and 節 over it, never the 編', () => {
  const law = { a: [['C', '', '第 二 編 分則'], ['C', '', '第 二十八 章之一 妨害性隱私及不實性影像罪'], ['A', '319-3', '…'], ['C', '', '第 一 節 通則'], ['A', '320', '…']] };
  assert.deepEqual(headingsOver(law, '319-3').map(x => x.t), ['第 二十八 章之一 妨害性隱私及不實性影像罪']);
  assert.deepEqual(headingsOver(law, '320').map(x => x.t), ['第 二十八 章之一 妨害性隱私及不實性影像罪', '第 一 節 通則']);
  assert.deepEqual(headingsOver({ a: [['A', '1', '…']] }, '1'), []);
});
