import { LIGHTING_DEFAULTS } from './lighting.js';

const STORAGE_KEY = 'panel-printer-3d:settings';

export const DEFAULT_SETTINGS = {
  background: '#ffffff',
  shadows: true,
  grid: true,
  units: 'mm',
  gridWidth: 200,
  gridLength: 200,
  autoSubtractHoles: true,
  autoSubtractShapes: false,
  toolParams: {},
  ...LIGHTING_DEFAULTS,
  version: 4,
};

export const UNIT_VALUES = ['mm', 'cm', 'm', 'in', 'ft', 'yd'];

const UNIT_FACTORS = {
  mm: 1,
  cm: 0.1,
  m: 0.001,
  in: 1 / 25.4,
  ft: 1 / 304.8,
  yd: 1 / 914.4,
};

const UNIT_DECIMALS = {
  mm: 2,
  cm: 2,
  m: 3,
  in: 2,
  ft: 3,
  yd: 3,
};

export function getUnit(settings) {
  return UNIT_FACTORS[settings.units] ? settings.units : 'mm';
}

export function fromMm(value, settings) {
  const factor = UNIT_FACTORS[settings.units];
  return value * (factor === undefined ? 1 : factor);
}

export function toMm(value, settings) {
  const factor = UNIT_FACTORS[settings.units];
  return value / (factor === undefined ? 1 : factor);
}

export function formatLength(value, settings) {
  const decimals = UNIT_DECIMALS[settings.units] ?? 2;
  return fromMm(value, settings).toFixed(decimals);
}

// Compact "WxL" work-area size in the current unit for the grid label:
// trailing zeros are trimmed (200 mm → "200x200mm", in cm → "20x20cm").
export function formatGridSize(widthMm, lengthMm, settings) {
  const unit = getUnit(settings);
  const decimals = UNIT_DECIMALS[unit] ?? 2;
  const trim = (mm) => fromMm(mm, settings).toFixed(decimals).replace(/\.?0+$/, '');
  return `${trim(widthMm)}x${trim(lengthMm)}${unit}`;
}

export const SNAP_VALUES = [0.1, 0.5, 1, 2, 5, 10];

export function snapLabel(mm, settings) {
  const text = fromMm(mm, settings).toFixed(4).replace(/\.?0+$/, '');
  return `${text} ${getUnit(settings)}`;
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const stored = JSON.parse(raw);
      const settings = { ...DEFAULT_SETTINGS, ...stored };
      // Migrate legacy binary units ('metric'/'imperial') to a specific unit.
      if (settings.units === 'metric') settings.units = 'mm';
      if (settings.units === 'imperial') settings.units = 'in';
      if (!UNIT_FACTORS[settings.units]) settings.units = DEFAULT_SETTINGS.units;
      // v1 wrote the old light background (#dde4ec) whenever any setting changed.
      // Treat that exact value as "not customised" so the current default applies
      // to existing installs; other colours are kept.
      if (stored.version === undefined) {
        if (settings.background === '#dde4ec') {
          settings.background = DEFAULT_SETTINGS.background;
        }
      }
      // v3 moved the default work area from 40 mm to a 20 cm print bed.
      if ((stored.version || 1) < 3 && settings.gridWidth === 40 && settings.gridLength === 40) {
        settings.gridWidth = DEFAULT_SETTINGS.gridWidth;
        settings.gridLength = DEFAULT_SETTINGS.gridLength;
      }
      // v4 switched the default work plane from black to white. Treat the old
      // default black as "not customised"; other colours are preserved.
      if ((stored.version || 1) < 4 && settings.background === '#000000') {
        settings.background = DEFAULT_SETTINGS.background;
      }
      settings.version = DEFAULT_SETTINGS.version;
      return settings;
    }
  } catch {
    // ignore — fall through to defaults
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // storage unavailable — ignore
  }
}