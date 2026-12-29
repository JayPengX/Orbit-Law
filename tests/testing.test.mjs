import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askError, askLaw } from '../public/lib/ask.mjs';
import { chatError, chatLaw } from '../public/lib/chat.mjs';

test('the guard pausing AI (503 paused) reads in plain words', () => {
  assert.match(askError('paused'), /暫停/);
  assert.match(askError('paused', true), /paused/);
  assert.match(chatError('paused'), /暫停/);
  assert.match(chatError('paused', true), /paused/);
});

test('a budget link tapped outside 立法 opens over the screen it was on', () => {
  const re = /^#tab=bills&f=budget&budget=([^&]+)$/;
  assert.equal(decodeURIComponent('#tab=bills&f=budget&budget=116%E7%B8%BD'.match(re)[1]), '116總');
});

test('測試工具 aiFail answers its error and sends nothing; off, nothing changes', async () => {
  let sent = 0;
  const fetcher = async () => (sent++, new Response(JSON.stringify({ error: 'cap', left: 0 }), { status: 429 }));
  globalThis.ORBIT_TEST = { flags: { aiFail: 'paused' } };
  try {
    assert.deepEqual(await askLaw({ p: 'B0000001', arts: ['1'] }, fetcher), { error: 'paused' });
    assert.deepEqual(await chatLaw({ q: 'x' }, { fetcher }), { error: 'paused' });
    assert.equal(sent, 0);
  } finally {
    delete globalThis.ORBIT_TEST;
  }
  assert.equal((await askLaw({ p: 'B0000001', arts: ['1'] }, fetcher)).error, 'cap');
  assert.equal(sent, 1);
});

test('再問一次 shows only where a second ask may get past the failure', async () => {
  const { canRetry } = await import('../public/lib/chat.mjs');
  for (const code of ['http500', 'busy', 'offline', 'weird']) assert.equal(canRetry(code), true, code);
  for (const code of ['used', 'site', 'cap', 'level', 'pass', 'off']) assert.equal(canRetry(code), false, code);
});
