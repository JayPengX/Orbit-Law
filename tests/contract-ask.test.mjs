// 拍合約幫你看 is 問法律 (Jay 12-09: "merge law-contract feature into general law AI"): its entries
// attach the contract as any paper and put the question in the box; no checker of its own is left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.mjs', import.meta.url), 'utf8');

test('拍合約幫你看 opens 問法律 with the paper attached and the question in the box', () => {
  const fn = app.slice(app.indexOf('function contractAsk()'), app.indexOf('async function attachDoc()'));
  assert.match(fn, /go\('tab=ask&contract=1'\)/);
  assert.match(fn, /attachDoc\(\)/);
  assert.match(app, /if \(p\.get\('contract'\)\) \{[^]*?input\.value = contractQ\(\)/);
  assert.match(app, /onclick: \(\) => contractAsk\(\) \}, \[h\('i', \{ html: ICON_SPARK \}\), W\('拍合約幫你看'/);
  assert.match(app, /closest\('\.lw-contract-go'\)\) contractAsk\(\)/);
  assert.doesNotMatch(app, /law-contract|contractSheet/);
  assert.ok(!existsSync(new URL('../public/lib/contract.mjs', import.meta.url)));
});
