// The "Add" panel catalogue: three tabs (Shapes / Holes / Labels) rendered by
// ui.js. Icons are inline SVG markup; `kind` tells main.js how to place the item:
//  - shape:   ordinary parametric shape (work-plane placement)
//  - hole:    cutter preset (solid = false, auto depth to pass through the panel)
//  - marking: thin marking shape that sits on the main panel's top face
//  - text:    the in-app text dialog flow (also placed on the panel top)
export const ADD_ICONS = {
  box: '<path d="M12 2.8 21 7.4v9.2L12 21.2 3 16.6V7.4z"/><path d="M3 7.4l9 4.6 9-4.6"/><path d="M12 12v9.2"/>',
  cylinder: '<ellipse cx="12" cy="6.3" rx="7.5" ry="2.9"/><path d="M4.5 6.3v11.4c0 1.6 3.36 2.9 7.5 2.9s7.5-1.3 7.5-2.9V6.3"/>',
  sphere: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="8.5" ry="3.3"/>',
  cone: '<path d="M12 3 19.5 18"/><path d="M12 3l-7.5 15"/><ellipse cx="12" cy="18" rx="7.5" ry="2.9"/>',
  torus: '<ellipse cx="12" cy="12" rx="9" ry="6"/><ellipse cx="12" cy="12" rx="3.6" ry="2.1"/>',
  wedge: '<path d="M3 19h14L3 6z"/><path d="M3 6l3-2h14v13l-3 2"/>',
  pyramid: '<path d="M12 3 3 20h18z"/><path d="M12 3v17"/>',
  hemisphere: '<path d="M3 17a9 9 0 0 1 18 0"/><ellipse cx="12" cy="17" rx="9" ry="2.5"/>',
  prism: '<path d="M3 19 9 6l6 13z"/><path d="M9 6l3-2 6 13-3 2"/>',
  star: '<path d="M12 3L14.35 8.76L20.56 9.22L15.8 13.24L17.29 19.27L12 16L6.71 19.27L8.2 13.24L3.44 9.22L9.65 8.76Z"/>',
  roof: '<path d="M3 18 12 6l9 12z"/><path d="M8 12h8"/>',
  roundedroof: '<path d="M3 18a9 8 0 0 1 18 0z"/><path d="M3 18h18"/>',
  tube: '<ellipse cx="12" cy="6.3" rx="7.5" ry="2.9"/><ellipse cx="12" cy="6.3" rx="4" ry="1.5"/><path d="M4.5 6.3v11.4c0 1.6 3.36 2.9 7.5 2.9s7.5-1.3 7.5-2.9V6.3"/>',
  ring: '<ellipse cx="12" cy="12" rx="9" ry="6"/><ellipse cx="12" cy="12" rx="4.5" ry="2.7"/>',
  dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><circle cx="8.5" cy="8.5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="15.5" cy="15.5" r="1.2"/>',
  diamond: '<path d="M6.5 3.5h11L21 9l-9 11.5L3 9z"/><path d="M3 9h18"/>',
  paraboloid: '<path d="M3 18c0-8 4-14 9-14s9 6 9 14z"/><path d="M3 18h18"/>',
  reference: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9.5" r="1.6"/><path d="M4.5 18.5 9.5 13l3 3 2.5-2.5 4.5 5"/>',
  text: '<path d="M5 5h14"/><path d="M12 5v14"/>',
  holeRound: '<circle cx="12" cy="12" r="8"/><path d="M9 12h6M12 9v6"/>',
  holeRect: '<rect x="4" y="7" width="16" height="10" rx="2"/><path d="M8.5 10l7 4M15.5 10l-7 4"/>',
  markingSection: '<rect x="4" y="5" width="16" height="14" rx="4"/><rect x="8" y="8.5" width="8" height="7" rx="2"/>',
  markingLine: '<path d="M4 19 20 5"/><circle cx="4" cy="19" r="1.4"/><circle cx="20" cy="5" r="1.4"/>',
  markingPot: '<path d="M5.2 17a9 9 0 1 1 13.6 0"/><path d="M12 3v3M5.8 7.6l2.5 1.8M18.2 7.6 15.7 9.4"/>',
  markingSlider: '<path d="M4 10h16"/><path d="M6.5 10v3.5M9.5 10v2M12 10v3.5M14.5 10v2M17.5 10v3.5"/>',
};

const shape = (id, label) => ({ id, kind: 'shape', shapeType: id, label, icon: id });
const hole = (id, label, shapeType, params, icon) => ({ id, kind: 'hole', shapeType, label, params, icon });
const marking = (id, label, shapeType, params, icon) => ({ id, kind: 'marking', shapeType, label, params, icon });

const SHAPES = [
  shape('box', 'Cube'),
  shape('cylinder', 'Cylinder'),
  shape('sphere', 'Sphere'),
  shape('cone', 'Cone'),
  shape('torus', 'Torus'),
  shape('wedge', 'Wedge'),
  shape('pyramid', 'Pyramid'),
  shape('hemisphere', 'Half Sphere'),
  shape('prism', 'Prism'),
  shape('star', 'Star'),
  shape('roof', 'Roof'),
  shape('roundedroof', 'Rounded Roof'),
  shape('tube', 'Tube'),
  shape('ring', 'Ring'),
  shape('dice', 'Dice'),
  shape('diamond', 'Diamond'),
  shape('paraboloid', 'Paraboloid'),
  shape('reference', 'Ref Image'),
];

// Round cutters: radius is half the clearance diameter (e.g. LED 5 mm → Ø5.2).
// The height is replaced at placement time with the main panel's thickness + 4 mm.
const ROUND_HOLES = [
  ['hole-led-3', 'LED 3 mm', 1.6],
  ['hole-led-5', 'LED 5 mm', 2.6],
  ['hole-led-10', 'LED 10 mm', 5.1],
  ['hole-push-12', 'Push button 12', 6.1],
  ['hole-push-16', 'Push button 16', 8.1],
  ['hole-push-22', 'Push button 22', 11.1],
  ['hole-toggle-6', 'Toggle 6 mm', 3.1],
  ['hole-toggle-12', 'Toggle 12 mm', 6.1],
  ['hole-pot-7', 'Pot 7 mm', 3.6],
  ['hole-dc-8', 'DC jack 8 mm', 4.1],
  ['hole-m3', 'Screw M3', 1.6],
  ['hole-m4', 'Screw M4', 2.25],
  ['hole-round', 'Round hole', 3],
];

const RECT_HOLES = [
  ['hole-usb-a', 'USB-A cutout', 13, 6],
  ['hole-usb-c', 'USB-C cutout', 9, 3.2],
  ['hole-hdmi', 'HDMI cutout', 15, 6],
  ['hole-rj45', 'RJ45 cutout', 16, 14],
  ['hole-iec', 'IEC inlet', 28, 21],
  ['hole-rect', 'Rect cutout', 20, 10],
];

const HOLES = [
  ...ROUND_HOLES.map(([id, label, r]) => hole(id, label, 'cylinder', { r, h: 10 }, 'holeRound')),
  ...RECT_HOLES.map(([id, label, w, d]) => hole(id, label, 'box', { w, h: 10, d }, 'holeRect')),
];

// Pot / slider presets, each offered as a plain version and a numbered version.
const POT_DEFAULTS = { r: 18, ticks: 11, sweep: 270, tickLength: 4, line: 0.8, t: 0.4 };
const SLIDER_DEFAULTS = { length: 40, ticks: 11, tickLength: 4, line: 0.8, t: 0.4 };

const POT_PRESETS = [
  ['marking-pot', 'Pot 270°', {}],
  ['marking-pot-fine', 'Pot 270° fine', { ticks: 21 }],
  ['marking-pot-wide', 'Pot 300°', { sweep: 300 }],
  ['marking-pot-small', 'Pot small', { r: 12, tickLength: 3, line: 0.7 }],
  ['marking-pot-large', 'Pot large', { r: 24, tickLength: 5, line: 0.9 }],
];

const SLIDER_PRESETS = [
  ['marking-slider', 'Slider 40 mm', {}],
  ['marking-slider-fine', 'Slider 40 mm fine', { ticks: 21 }],
  ['marking-slider-60', 'Slider 60 mm', { length: 60 }],
  ['marking-slider-100', 'Slider 100 mm', { length: 100 }],
  ['marking-slider-100-fine', 'Slider 100 mm fine', { length: 100, ticks: 21 }],
];

function markingPresets(presets, defaults, shapeType, icon, numbered, group) {
  return presets.map(([id, label, overrides]) => ({
    ...marking(
      numbered ? `${id}-numbers` : id,
      label,
      shapeType,
      { ...defaults, ...overrides, numbers: numbered ? 'on' : 'off' },
      icon
    ),
    group,
    tip: `Add ${label.toLowerCase()}${numbered ? ' with numbers' : ''}`,
  }));
}

function buildPotMarkings() {
  const args = [POT_PRESETS, POT_DEFAULTS, 'markingPot', 'markingPot'];
  return [
    ...markingPresets(...args, false, 'Pot markings'),
    ...markingPresets(...args, true, 'Pots with numbers'),
  ];
}

function buildSliderMarkings() {
  const args = [SLIDER_PRESETS, SLIDER_DEFAULTS, 'markingSlider', 'markingSlider'];
  return [
    ...markingPresets(...args, false, 'Slider markings'),
    ...markingPresets(...args, true, 'Sliders with numbers'),
  ];
}

const MARKINGS = [
  { id: 'text', kind: 'text', shapeType: 'text', label: 'Text', icon: 'text' },
  marking('marking-section', 'Section box', 'markingSection', { w: 40, d: 30, r: 5, line: 1.2, t: 0.4 }, 'markingSection'),
  {
    id: 'marking-line',
    kind: 'marking',
    shapeType: 'markingLine',
    label: 'Line',
    params: { length: 40, line: 1, t: 0.4 },
    icon: 'markingLine',
    drawLine: true,
    tip: 'Draw chained line segments (click points; Esc finishes; Shift snaps 15°)',
  },
  ...buildPotMarkings(),
  ...buildSliderMarkings(),
];

export const ADD_TABS = [
  { id: 'shapes', label: 'Shapes', items: SHAPES },
  { id: 'holes', label: 'Holes', items: HOLES },
  { id: 'markings', label: 'Labels', items: MARKINGS },
];

const ADD_ITEMS = new Map(ADD_TABS.flatMap((tab) => tab.items.map((item) => [item.id, item])));

export function findAddItem(id) {
  return ADD_ITEMS.get(id) || null;
}
