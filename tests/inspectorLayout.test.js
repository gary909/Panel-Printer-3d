import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Static guard on the object inspector's markup: the Hole and Transparent
// checkboxes share one row, and the Main panel row sits at the very top, above
// the Tool (Move/Rotate/Scale) row. Both are plain HTML layout rules that no
// runtime test would notice regressing.

const HTML = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html'),
  'utf8',
);
const CSS = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'style.css'),
  'utf8',
);

test('the Main panel row sits above the Tool row in the inspector body', () => {
  const bodyAt = HTML.indexOf('id="inspector-body"');
  const mainPanelAt = HTML.indexOf('id="main-panel-row"');
  const toolRowAt = HTML.indexOf('class="row tool-row"');
  assert.ok(bodyAt !== -1 && mainPanelAt !== -1 && toolRowAt !== -1, 'expected markup must exist');
  assert.ok(bodyAt < mainPanelAt, 'the Main panel row lives inside #inspector-body');
  assert.ok(mainPanelAt < toolRowAt, 'the Main panel row must come before the Tool row');
});

test('the Hole and Transparent checkboxes share one row', () => {
  const rows = HTML.match(/<div class="row check-row[^"]*">[\s\S]*?<\/div>/g) || [];
  assert.equal(rows.length, 1, 'exactly one combined check row');
  const row = rows[0];
  assert.ok(row.includes('id="hole"'), 'the row holds the Hole checkbox');
  assert.ok(row.includes('id="transparent"'), 'the row holds the Transparent checkbox');
  assert.ok(row.includes('data-key="H"'), 'the Hole shortcut tip stays attached');
  // Neither checkbox may also appear in a row of its own.
  assert.equal(HTML.match(/id="hole"/g).length, 1, 'the Hole checkbox is declared once');
  assert.equal(HTML.match(/id="transparent"/g).length, 1, 'the Transparent checkbox is declared once');
});

test('every inspector slider shares one width', () => {
  assert.match(CSS, /--inspector-slider-w:\s*\d+px/, 'the shared slider width variable is defined');
  const rowRule = CSS.match(/\.row input\[type="range"\]\s*\{[^}]*\}/);
  const dimRule = CSS.match(/#dimensions \.dim-slider\s*\{[^}]*\}/);
  assert.ok(rowRule && dimRule, 'both slider rules exist');
  assert.match(rowRule[0], /width:\s*var\(--inspector-slider-w\)/, 'static rows use the shared width');
  assert.match(dimRule[0], /width:\s*var\(--inspector-slider-w\)/, 'param sliders use the shared width');
  assert.match(dimRule[0], /flex:\s*0 1 var\(--inspector-slider-w\)/, 'param sliders hold a fixed basis');
});

test('the view cube clears the widened inspector panel', () => {
  const panelW = Number(CSS.match(/#panel\s*\{[^}]*width:\s*(\d+)px/)?.[1]);
  const cubeRight = Number(CSS.match(/#viewcube\s*\{[^}]*right:\s*(\d+)px/)?.[1]);
  assert.ok(Number.isFinite(panelW) && Number.isFinite(cubeRight), 'panel width and view cube offset parse');
  assert.equal(cubeRight, panelW + 32, 'view cube right = panel width + 16px margin + 16px gap');
});

test('checkboxes paint a white tick on the accent fill', () => {
  const base = CSS.match(/(?<![#\w-])input\[type='checkbox'\]\s*\{[^}]*\}/);
  const checked = CSS.match(/(?<![#\w-])input\[type='checkbox'\]:checked\s*\{[^}]*\}/);
  assert.ok(base && checked, 'both custom checkbox rules exist');
  assert.match(base[0], /appearance:\s*none/, 'the native control is replaced');
  assert.match(checked[0], /background-color:\s*var\(--accent\)/, 'checked fill uses the accent');
  assert.match(checked[0], /stroke='%23ffffff'/, 'the tick is white, not the browser default');
  // One global rule covers every checkbox (inspector, Add panel, dialogs).
  assert.equal(/#inspector input\[type='checkbox'\]/.test(CSS), false, 'no checkbox rule is scoped to the inspector');
});

test('the Add panel offers an auto-subtract option per tab, shapes off by default', () => {
  const options = HTML.match(/<div id="add-options"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(options, '#add-options exists');
  const block = options[1];
  const shapes = block.match(/<input[^>]*id="auto-subtract-shapes"[^>]*>/);
  const holes = block.match(/<input[^>]*id="auto-subtract-holes"[^>]*>/);
  assert.ok(shapes && holes, 'both auto-subtract checkboxes live in #add-options');
  assert.equal(/\bchecked\b/.test(shapes[0]), false, 'the Shapes option starts unchecked');
  assert.equal(/\bchecked\b/.test(holes[0]), true, 'the Holes option stays checked');
  assert.match(CSS, /\.add-option\[hidden\]\s*\{[^}]*display:\s*none/, 'per-tab option visibility beats the flex rule');
});
