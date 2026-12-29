import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SETTINGS,
  UNIT_VALUES,
  formatGridSize,
  formatLength,
  fromMm,
  getUnit,
  loadSettings,
  snapLabel,
  toMm,
} from '../src/settings.js';

function withStorage(value, run) {
  const backing = new Map();
  globalThis.localStorage = {
    getItem: (key) => (backing.has(key) ? backing.get(key) : null),
    setItem: (key, next) => backing.set(key, String(next)),
    removeItem: (key) => backing.delete(key),
  };
  if (value !== undefined) globalThis.localStorage.setItem('panel-printer-3d:settings', value);
  try {
    return run();
  } finally {
    delete globalThis.localStorage;
  }
}

test('default settings use the v4 white work plane', () => {
  assert.equal(DEFAULT_SETTINGS.version, 4);
  assert.equal(DEFAULT_SETTINGS.background, '#ffffff');
  assert.equal(DEFAULT_SETTINGS.units, 'mm');
  assert.equal(DEFAULT_SETTINGS.gridWidth, 200);
  assert.equal(DEFAULT_SETTINGS.gridLength, 200);
  assert.equal(DEFAULT_SETTINGS.autoSubtractHoles, true);
  assert.equal(DEFAULT_SETTINGS.autoSubtractShapes, false, 'shapes auto-subtract is opt-in');
});

test('the grid-size label reads compactly in the current unit', () => {
  assert.equal(formatGridSize(200, 200, { units: 'mm' }), '200x200mm');
  assert.equal(formatGridSize(200, 200, { units: 'cm' }), '20x20cm');
  assert.equal(formatGridSize(300, 200, { units: 'mm' }), '300x200mm');
  assert.equal(formatGridSize(254, 508, { units: 'in' }), '10x20in');
  assert.equal(formatGridSize(200, 200, { units: 'm' }), '0.2x0.2m');
  assert.equal(formatGridSize(10, 10, { units: 'mm' }), '10x10mm');
});

test('unit conversion is reversible and exposes every supported unit', () => {
  assert.deepEqual(UNIT_VALUES, ['mm', 'cm', 'm', 'in', 'ft', 'yd']);
  assert.ok(Math.abs(fromMm(25.4, { units: 'in' }) - 1) < 1e-12);
  assert.equal(toMm(1, { units: 'in' }), 25.4);
  assert.equal(getUnit({ units: 'in' }), 'in');
  assert.equal(getUnit({ units: 'unknown' }), 'mm');
});

test('length formatting follows the selected unit precision', () => {
  assert.equal(formatLength(123.456, { units: 'mm' }), '123.46');
  assert.equal(formatLength(25.4, { units: 'in' }), '1.00');
  assert.equal(formatLength(1000, { units: 'm' }), '1.000');
  assert.equal(snapLabel(1.5, { units: 'mm' }), '1.5 mm');
});

test('missing or invalid storage returns migrated defaults', () => {
  const settings = withStorage(JSON.stringify({
    units: 'imperial',
    background: '#dde4ec',
    gridWidth: 40,
    gridLength: 40,
  }), loadSettings);

  assert.equal(settings.units, 'in');
  assert.equal(settings.background, DEFAULT_SETTINGS.background);
  assert.equal(settings.gridWidth, DEFAULT_SETTINGS.gridWidth);
  assert.equal(settings.gridLength, DEFAULT_SETTINGS.gridLength);
  assert.equal(settings.version, DEFAULT_SETTINGS.version);
});

test('v3 custom colours are preserved', () => {
  const settings = withStorage(JSON.stringify({
    version: 3,
    background: '#123456',
    units: 'cm',
    gridWidth: 400,
    gridLength: 300,
  }), loadSettings);

  assert.equal(settings.background, '#123456');
  assert.equal(settings.units, 'cm');
  assert.equal(settings.gridWidth, 400);
  assert.equal(settings.gridLength, 300);
});

test('unreadable settings fall back to defaults', () => {
  const settings = withStorage('not-json', loadSettings);
  assert.deepEqual(settings, DEFAULT_SETTINGS);
});
