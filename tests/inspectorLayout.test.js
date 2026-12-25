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
