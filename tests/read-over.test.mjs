import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opensOver, overReads } from '../public/lib/stack.mjs';

test('a bill tapped in a meeting’s sheet on 立法 opens over it; 立法’s own lists open it as before', () => {
  assert.equal(opensOver({ kind: 'bill', tab: 'bills', inSheet: true }), true);
  assert.equal(opensOver({ kind: 'bill', tab: 'bills', inSheet: false }), false);
  assert.equal(opensOver({ kind: 'bill', tab: 'mine', inSheet: false }), true);
});

test('a law from 問法律 or a sheet is read over where you are; in 法規 it is 法規’s page', () => {
  assert.equal(opensOver({ kind: 'law', tab: 'ask', inSheet: false }), true);
  assert.equal(opensOver({ kind: 'law', tab: 'home', inSheet: true }), true);
  assert.equal(opensOver({ kind: 'law', tab: 'laws', inSheet: false }), false);
  assert.equal(opensOver({ kind: 'law', tab: 'mine', inSheet: false }), false);
});

test('reads over reads: closing one takes the ones over it, once', () => {
  const r = overReads();
  const a = r.open({ host: 'A' });
  const b = r.open({ host: 'B' });
  const c = r.open({ host: 'C' });
  assert.equal(r.bottom, a);
  assert.equal(r.of('B'), b);
  assert.deepEqual(r.closed(b), [b, c]);
  assert.deepEqual(r.closed(c), []);
  assert.equal(r.length, 1);
  assert.deepEqual(r.closed(a), [a]);
  assert.equal(r.bottom, null);
});
