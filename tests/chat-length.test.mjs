// Jay 12-01: a long question was cut off at 500 characters; the proxy takes 2000.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CHAT_Q, chatLaw } from '../public/lib/chat.mjs';

test('問法律 sends a question of up to 2000 characters whole', async () => {
  assert.equal(MAX_CHAT_Q, 2000);
  let sent = null;
  const fetcher = async (u, init) => {
    sent = JSON.parse(init.body);
    throw new Error('stop');
  };
  await chatLaw({ q: '我'.repeat(1800) }, { fetcher }).catch(() => {});
  assert.equal(sent.q.length, 1800);
});
