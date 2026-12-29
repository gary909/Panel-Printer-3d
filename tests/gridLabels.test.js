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
  assert.match(MAIN, /layoutGridLabel\(gridSizeLabel, s, GRID_SIZE_LABEL_FRAC, 0, 1\)/);
});
