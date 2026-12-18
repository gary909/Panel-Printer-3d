// Standard rack-ear mounting slot layout (mm), shared by the rack panel shape
// and the Home template previews so both always agree.
export const RACK_U_HEIGHT = 44.45;
export const RACK_EAR_INSET = 8.74;
export const RACK_SLOT_WIDTH = 7.1; // short side / cutter diameter (vertical, Z)
export const RACK_SLOT_LENGTH = 9.5; // long side (horizontal, X)
export const RACK_EDGE_INSET = 6.35; // 1U–4U two-row centres 0.25 in from top/bottom edges

// Row-centre offsets from the panel centre (mm) for the taller rack panels,
// taken from the Hammond PBPA 5U–10U drawings. On our nominal U x 44.45 mm
// heights every panel here has a symmetrical 38.1 mm outer row margin.
// 5U uses two rows per ear (4 slots total); 6U–10U use four rows per ear
// (8 slots total).
export const RACK_MULTI_ROW_OFFSETS = {
  5: [-73.025, 73.025],
  6: [-95.25, -38.1, 38.1, 95.25],
  7: [-117.475, -28.575, 28.575, 117.475],
  8: [-139.7, -38.1, 38.1, 139.7],
  9: [-161.925, -60.325, 60.325, 161.925],
  10: [-184.15, -82.55, 82.55, 184.15],
};

// Returns horizontal obround slot specs { x, z, w, d } centred on the panel.
// `slotW` is the short vertical side (Z) and `slotH` is the long horizontal
// length (X). Sub-5U panels keep the two outer EIA rows 6.35 mm from the top and
// bottom edges; 5U gets one pair of rows (4 total) and 6U–10U get four rows per
// ear (8 total), all on the same ear columns.
export function rackEarSlots({
  w,
  d,
  inset = RACK_EAR_INSET,
  slotW = RACK_SLOT_WIDTH,
  slotH = RACK_SLOT_LENGTH,
} = {}) {
  const width = Math.max(2, Number(w) || 2);
  const depth = Math.max(2, Number(d) || 2);
  const shortSide = Math.min(
    Math.max(0.5, Number(slotW) || RACK_SLOT_WIDTH),
    depth * 0.5
  );
  const longSide = Math.min(
    Math.max(shortSide, Number(slotH) || RACK_SLOT_LENGTH),
    width * 0.5
  );
  const insetValue = Number.isFinite(Number(inset)) ? Number(inset) : RACK_EAR_INSET;
  const safeInset = Math.min(
    Math.max(0.5, insetValue),
    Math.max(0.5, width / 2 - longSide / 2 - 0.4)
  );
  const earX = width / 2 - safeInset;
  const units = Math.round(depth / RACK_U_HEIGHT);
  let offsets = RACK_MULTI_ROW_OFFSETS[units];
  if (!offsets) {
    const edgeInset = Math.min(
      RACK_EDGE_INSET,
      Math.max(0, depth / 2 - shortSide / 2 - 0.4)
    );
    const rowZ = depth / 2 - edgeInset;
    offsets = rowZ > 0.05 ? [-rowZ, rowZ] : [0];
  }
  const slots = [];
  for (const z of offsets) {
    slots.push({ x: -earX, z, w: longSide, d: shortSide });
    slots.push({ x: earX, z, w: longSide, d: shortSide });
  }
  return slots;
}
