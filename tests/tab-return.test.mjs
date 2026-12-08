import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A tab you come back to stays as you left it (Jay 2026-11-05: "switching tab
// force it to scroll back up and sometimes switching tab cause it to flick").
// The kit's tabBar shows a tab drawn before at once, at its place, and the app
// draws it again once the pill lands. That second drawing must leave the
// same nodes when nothing changed, never empty a part filled later (the page
// goes short and Safari drops the reader up), and never scroll the law being
// read back to its top. Checked in Chromium and WebKit with a probe that taps
// away and back at the foot of every tab.
const src = readFileSync(new URL('../public/app.mjs', import.meta.url), 'utf8');

test('paint() leaves a part alone when its words are the same', () => {
  // (The helper itself, run on a stand-in element.)
  const code = src.slice(src.indexOf('const drawn = new WeakMap();'), src.indexOf('// A part filled after its tab is drawn'));
  const paint = new Function(`${code}; return paint;`)();
  let writes = 0;
  // (Each write puts in new nodes, as innerHTML does.)
  const el = {
    _h: '',
    _node: null,
    get firstChild() {
      return this._node;
    },
    get innerHTML() {
      return this._h;
    },
    set innerHTML(v) {
      writes++;
      this._h = v;
      this._node = v ? { html: v } : null;
    }
  };
  assert.equal(paint(el, '<p>a</p>'), true);
  assert.equal(paint(el, '<p>a</p>'), false);
  assert.equal(paint(el, '<p>b</p>'), true);
  assert.equal(writes, 2);
  // Written over in between (a skeleton, another door's list): the same words are drawn again (Jay 2026-11-11:
  // 議會 → 立委 → 議會 stayed on its skeletons).
  el.innerHTML = '<span class="q-skel"></span>';
  assert.equal(paint(el, '<p>b</p>'), true);
  assert.equal(el.innerHTML, '<p>b</p>');
});

