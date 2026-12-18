import { fromMm, getUnit } from './settings.js';

// Shared panel preset catalogue, used by both the Create panel dialog and the
// home-page templates so the two never drift apart. Sizes are in millimetres:
// width × length × height (height is the panel thickness).
export const PANEL_PRESET_GROUPS = [
  {
    label: 'Generic',
    columns: 2,
    presets: [
      { name: 'Small', w: 100, h: 3, d: 70 },
      { name: 'Medium', w: 150, h: 3, d: 100 },
    ],
  },
  {
    label: 'Rack panels',
    columns: 3,
    fitGrid: true,
    rack: true,
    presets: [
      { name: '19″ · 1U', w: 482.6, h: 5, d: 44.45 },
      { name: '19″ · 2U', w: 482.6, h: 5, d: 88.9 },
      { name: '19″ · 3U', w: 482.6, h: 5, d: 133.35 },
      { name: '19″ · 5U', w: 482.6, h: 5, d: 222.25 },
      { name: '19″ · 6U', w: 482.6, h: 5, d: 266.7 },
      { name: '19″ · 7U', w: 482.6, h: 5, d: 311.15 },
      { name: '19″ · 8U', w: 482.6, h: 5, d: 355.6 },
      { name: '19″ · 9U', w: 482.6, h: 5, d: 400.05 },
      { name: '19″ · 10U', w: 482.6, h: 5, d: 444.5 },
      { name: '10″ · 1U', w: 254, h: 5, d: 44.45 },
      { name: '10″ · 2U', w: 254, h: 5, d: 88.9 },
      { name: '10″ · 3U', w: 254, h: 5, d: 133.35 },
      { name: '10″ · 5U', w: 254, h: 5, d: 222.25 },
      // Taller 10-inch panels are pre-turned 90 degrees on the work plane so
      // their long side runs along X; the Home preview matches the rotation.
      { name: '10″ · 6U', w: 254, h: 5, d: 266.7, rotate: true },
      { name: '10″ · 7U', w: 254, h: 5, d: 311.15, rotate: true },
      { name: '10″ · 8U', w: 254, h: 5, d: 355.6, rotate: true },
      { name: '10″ · 9U', w: 254, h: 5, d: 400.05, rotate: true },
      { name: '10″ · 10U', w: 254, h: 5, d: 444.5, rotate: true },
    ],
  },
];

export const PANEL_PRESETS = PANEL_PRESET_GROUPS.flatMap((group) => group.presets);

// The launcher needs the group name and whether selecting the template should
// enlarge the work grid.
export const PANEL_TEMPLATES = PANEL_PRESET_GROUPS.flatMap((group) =>
  group.presets.map((preset) => ({
    ...preset,
    group: group.label,
    fitGrid: group.fitGrid === true,
    rack: group.rack === true,
  }))
);

// Rack presets grow the work grid in clean 50 mm steps so the panel has room.
const GRID_FIT_STEP_MM = 50;

export function gridFitForPreset(preset, settings, { rotate = preset.rotate === true } = {}) {
  const fit = (mm) => Math.ceil(mm / GRID_FIT_STEP_MM) * GRID_FIT_STEP_MM;
  const changes = {};
  const width = fit(rotate ? preset.d : preset.w);
  const length = fit(rotate ? preset.w : preset.d);
  if (width > settings.gridWidth) changes.gridWidth = width;
  if (length > settings.gridLength) changes.gridLength = length;
  return changes;
}

export function formatPanelSize(dims, settings) {
  const display = (mm) => Number(fromMm(mm, settings).toFixed(2)).toString();
  return `${display(dims.w)} × ${display(dims.d)} × ${display(dims.h)} ${getUnit(settings)}`;
}
