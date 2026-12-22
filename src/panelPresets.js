import { fromMm, getUnit } from './settings.js';

// Full panel template catalogue for the Home launcher. The Create panel dialog
// uses the compact subset marked `dialog: true` below so its Work area grid
// controls stay visible without scrolling. Sizes are in millimetres:
// width × length × height (height is the panel thickness).
export const PANEL_PRESET_GROUPS = [
  {
    label: 'Generic',
    columns: 2,
    presets: [
      { name: 'Small', w: 100, h: 3, d: 70, dialog: true },
      { name: 'Medium', w: 150, h: 3, d: 100, dialog: true },
    ],
  },
  {
    label: 'Rack panels',
    columns: 3,
    fitGrid: true,
    rack: true,
    // The dialog opens with this group folded up so its Work area controls
    // stay visible without scrolling; the label doubles as the toggle.
    collapsed: true,
    presets: [
      { name: '19″ · 1U', w: 482.6, h: 5, d: 44.45, dialog: true },
      { name: '19″ · 2U', w: 482.6, h: 5, d: 88.9, dialog: true },
      { name: '19″ · 3U', w: 482.6, h: 5, d: 133.35, dialog: true },
      { name: '19″ · 5U', w: 482.6, h: 5, d: 222.25 },
      { name: '19″ · 6U', w: 482.6, h: 5, d: 266.7 },
      { name: '19″ · 7U', w: 482.6, h: 5, d: 311.15 },
      { name: '19″ · 8U', w: 482.6, h: 5, d: 355.6 },
      { name: '19″ · 9U', w: 482.6, h: 5, d: 400.05 },
      { name: '19″ · 10U', w: 482.6, h: 5, d: 444.5 },
      { name: '10″ · 1U', w: 254, h: 5, d: 44.45, dialog: true },
      { name: '10″ · 2U', w: 254, h: 5, d: 88.9, dialog: true },
      { name: '10″ · 3U', w: 254, h: 5, d: 133.35, dialog: true },
      { name: '10″ · 5U', w: 254, h: 5, d: 222.25 },
      { name: '10″ · 6U', w: 254, h: 5, d: 266.7 },
      // The 10-inch range ends at 6U; taller templates are 19-inch only.
    ],
  },
];

export const PANEL_DIALOG_GROUPS = PANEL_PRESET_GROUPS.map((group) => ({
  ...group,
  presets: group.presets.filter((preset) => preset.dialog === true),
}));

export const PANEL_PRESETS = PANEL_DIALOG_GROUPS.flatMap((group) => group.presets);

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

export function gridFitForPreset(preset, settings) {
  const fit = (mm) => Math.ceil(mm / GRID_FIT_STEP_MM) * GRID_FIT_STEP_MM;
  const changes = {};
  const width = fit(preset.w);
  const length = fit(preset.d);
  if (width > settings.gridWidth) changes.gridWidth = width;
  if (length > settings.gridLength) changes.gridLength = length;
  return changes;
}

export function formatPanelSize(dims, settings) {
  const display = (mm) => Number(fromMm(mm, settings).toFixed(2)).toString();
  return `${display(dims.w)} × ${display(dims.d)} × ${display(dims.h)} ${getUnit(settings)}`;
}
