// Jay 12-01: 附上文件 in 問法律: a paper read into its words (law-doc-read) goes with each question.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chatLaw } from '../public/lib/chat.mjs';

test("問法律 sends the reader's paper with the question", async () => {
  let sent = null;
  await chatLaw({ q: '可以申訴嗎', doc: { title: '舉發通知單', text: '違規事實：闖紅燈' } }, { fetcher: async (u, init) => ((sent = JSON.parse(init.body)), Promise.reject(new Error('stop'))) }).catch(() => {});
  assert.deepEqual(sent.doc, { title: '舉發通知單', text: '違規事實：闖紅燈' });
  const app = readFileSync(new URL('../public/app.mjs', import.meta.url), 'utf8');
  assert.match(app, /aiCall\('law-doc-read'/);
  assert.match(app, /class: 'lw-attach'/);
});
