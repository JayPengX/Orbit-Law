// 附上文件: several papers in a chat, each a file chip; the question waits
// for their reading, and they share the proxy's 6,000 characters (Jay 12-07).
import test from 'node:test';
import assert from 'node:assert/strict';
import { docsPayload, DOC_CHARS, MAX_DOCS, stageText } from '../public/lib/chat.mjs';
import { chatText } from '../public/lib/chats.mjs';

test('papers read share the room, each under its name; ones still read or failed left out', () => {
  const p = docsPayload([{ state: 'ready', title: '學習單', text: '甲'.repeat(5000) }, { state: 'ready', title: '講義', text: '乙'.repeat(300) }, { state: 'reading', title: '還在讀' }, { state: 'failed', title: '壞的', text: '' }, { state: 'ready', title: '判決', text: '丙'.repeat(9000) }]);
  assert.equal(p.title, '學習單、講義、判決');
  assert.ok(p.text.length <= DOC_CHARS);
  assert.ok(p.text.startsWith('【學習單】\n甲'));
  assert.equal((p.text.match(/乙/g) || []).length, 300, 'a short one whole');
  const a = (p.text.match(/甲/g) || []).length, c = (p.text.match(/丙/g) || []).length;
  assert.ok(Math.abs(a - c) <= 1 && a > 2500, `the rest shared evenly: ${a} / ${c}`);
  assert.deepEqual(docsPayload([{ state: 'ready', title: 'x', text: '丁'.repeat(7000) }]), { title: 'x', text: '丁'.repeat(DOC_CHARS) });
  assert.equal(docsPayload([{ state: 'reading' }]), null);
  assert.equal(MAX_DOCS, 3);
});

test('a question sent while a paper is read says it waits for it; shared, it names its papers', () => {
  assert.equal(stageText({ stage: 'docs' }), '先把文件讀完…');
  const t = chatText({ t: 't', turns: [{ role: 'user', text: 'A到E各犯了什麼罪？', files: ['學習單', '講義'] }, { role: 'model', r: { verdict: 'v', answer: 'a' } }] });
  assert.match(t, /問：A到E各犯了什麼罪？（附上：學習單、講義）/);
});
