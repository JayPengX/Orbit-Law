import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { opensOver, overReads } from '../public/lib/stack.mjs';

// Jay 2026-12-07: "Closing an open tab opened from a legislative yuan schedule
// should not close the schedule sheet (… opening a law on law ai doesn't jump
// you to read full law in another tab but give you a temporary reader that act
// absolute the same and we also need better recording of recent read law …)".
// One way (Orbit-Core docs/DESIGN.md §12): a thing opens over where you are,
// a sheet tapped in a sheet stacks on it, ✕ is back on the one under it.
const src = readFileSync(new URL('../public/app.mjs', import.meta.url), 'utf8');
const body = name => {
  const at = src.search(new RegExp(`^(async )?function ${name}\\(`, 'm'));
  assert.ok(at >= 0, `${name} is there`);
  return src.slice(at, src.indexOf('\n}\n', at));
};

test('a bill tapped in a meeting’s sheet on 立法 opens over it; 立法’s own lists open it as before', () => {
  assert.equal(opensOver({ kind: 'bill', tab: 'bills', inSheet: true }), true);
  assert.equal(opensOver({ kind: 'bill', tab: 'bills', inSheet: false }), false);
  assert.equal(opensOver({ kind: 'bill', tab: 'mine', inSheet: false }), true);
  // (The link handler asks it, with where the link sits.)
  assert.match(src, /const inSheet = Boolean\(a\.closest\('dialog'\)\);/);
  assert.match(src, /opensOver\(\{ kind: 'bill', tab: state\.tab, inSheet \}\) && \(m = [^\n]*\^#\(item\|who\|budget\|notice\|meet\)=/);
  // (No sheet closes itself to open the next: the notice's and the vote's used to.)
  assert.doesNotMatch(src, /\.lw-cites a'\)\.forEach\(a => a\.addEventListener\('click', \(\) => body\.closest\('dialog'\)\?\.close\(\)\)\)/);
  assert.doesNotMatch(src, /s\.close\(\), go\(`who=/);
});

test('a law from 問法律 or a sheet is read over where you are; in 法規 it is 法規’s page', () => {
  assert.equal(opensOver({ kind: 'law', tab: 'ask', inSheet: false }), true);
  assert.equal(opensOver({ kind: 'law', tab: 'home', inSheet: true }), true);
  assert.equal(opensOver({ kind: 'law', tab: 'laws', inSheet: false }), false);
  assert.equal(opensOver({ kind: 'law', tab: 'mine', inSheet: false }), false);
  // An article's sheet and a bill's: 打開整部法規 / 打開現行法規 read over them, never close them.
  assert.match(body('peek'), /onclick: \(\) => readOver\(p, from\)/);
  assert.doesNotMatch(body('peek'), /\.close\(\)/);
  assert.match(body('openItem'), /onclick: \(\) => readOver\(it\.p\)/);
  // A #law= link in a sheet or 問法律 (not an article's own, which peeks).
  assert.match(src, /!a\.classList\.contains\('lw-ref'\) && opensOver\(\{ kind: 'law', tab: state\.tab, inSheet \}\)[^\n]*readOver\(/);
});

test('a law read over where you are is not 最近看過 nor 繼續閱讀; 法規’s reader comes back as it was', () => {
  const open = body('openLaw');
  assert.match(open, /const over = Boolean\(panel\.closest\('dialog'\)\);/);
  assert.match(open, /if \(!over\) addRecent\(state\.mine, p\);/);
  assert.match(body('drawLaw'), /if \(!over\) trackReading\(law, body\);/);
  // Its sheet holds the reader's place while open; closing gives 法規's back.
  const over = body('readOver');
  assert.match(over, /under\.removeAttribute\('id'\);\n  host\.id = 'panel-laws';/);
  assert.match(over, /kept: Object\.fromEntries\(LAW_STATE\.map/);
  const back = body('readClosed');
  assert.match(back, /entry\.under\.id = 'panel-laws';\n  Object\.assign\(state, entry\.kept\);/);
  // A page of its own puts every sheet away, 法規's reader given back at once.
  assert.match(body('route'), /if \(reads\.bottom\) readClosed\(reads\.bottom\);\n  for \(const d of document\.querySelectorAll\('dialog\[open\]'\)\) d\.close\(\);/);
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
