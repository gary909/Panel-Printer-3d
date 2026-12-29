import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Static guards on the work-plane labels: the title reads "PP-3d", and the
// grid-size readout is drawn from the shared formatter and centred along the
// near edge between the two corner labels.
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const MAIN = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const RULER = fs.readFileSync(path.join(SRC, 'ruler.js'), 'utf8');

test('the work-plane title label reads PP-3d', () => {
  assert.match(MAIN, /titleLabel\.draw\('PP-3d'/, 'the title label is drawn as PP-3d');
  assert.equal(/Panel 3D/.test(MAIN), false, 'no old title text remains in main.js');
  assert.equal(/Panel 3D/.test(RULER), false, 'ruler comments match the renamed label');
});

test('the grid-size label is drawn from the formatter and centred on the near edge', () => {
  assert.match(MAIN, /gridSizeLabel\.draw\(formatGridSize\(s\.gridWidth, s\.gridLength, s\), labelColor\)/);
  assert.match(MAIN, /layoutGridLabel\(gridSizeLabel, s, GRID_SIZE_LABEL_FRAC, 'centre'\)/);
  assert.match(MAIN, /layoutGridLabel\(unitLabel, s, UNIT_LABEL_FRAC, 'right'\)/);
  assert.match(MAIN, /layoutGridLabel\(titleLabel, s, TITLE_LABEL_FRAC, 'left'\)/);
});

test('the grid-size label matches the unit label’s text size and sits on its baseline', () => {
  const unitFrac = Number(MAIN.match(/UNIT_LABEL_FRAC = ([\d.]+)/)[1]);
  const sizeFrac = Number(MAIN.match(/GRID_SIZE_LABEL_FRAC = ([\d.]+)/)[1]);
  const titleFrac = Number(MAIN.match(/TITLE_LABEL_FRAC = ([\d.]+)/)[1]);
  // frac / aspect sets the world text height: unit is 0.12 / 4, size is 0.18 / 6.
  assert.ok(Math.abs(sizeFrac / 6 - unitFrac / 4) < 1e-9, 'same world text height as the unit label');
  assert.ok(Math.abs(titleFrac / 4 - unitFrac / 4) < 1e-9, 'the title shares the same world text height');
  assert.match(MAIN, /const gridSizeLabel = createGridLabel\('', \{ aspect: 6, fit: true \}\)/, 'default 44px bold font, wider canvas');
  assert.match(MAIN, /const titleLabel = createGridLabel\('PP-3d'\)/, 'the title uses the plain 44px bold recipe');
  assert.match(MAIN, /GRID_LABEL_MARGIN_FRAC = 0\.015/, 'one shared text-edge margin for left, right and bottom');
  assert.equal(/GRID_LABEL_BASELINE_FRAC|GRID_LABEL_SIDE_MARGIN_FRAC/.test(MAIN), false, 'the old split baseline/side constants are gone');
});
