// Standard rack-ear mounting slot layout (mm), shared by the rack panel shape
// and the Home template previews so both always agree.
export const RACK_U_HEIGHT = 44.45;
export const RACK_EAR_INSET = 8.74;
export const RACK_SLOT_WIDTH = 7.1; // short side / cutter diameter (vertical, Z)
export const RACK_SLOT_LENGTH = 9.5; // long side (horizontal, X)
export const RACK_EDGE_INSET = 6.35; // mounting row centres 0.25 in from top/bottom edges

// Returns horizontal obround slot specs { x, z, w, d } centred on the panel.
// `slotW` is the short vertical side (Z) and `slotH` is the long horizontal
// length (X). Every rack panel gets one pair of slots per ear (4 total), placed
// on the EIA outer rail rows 6.35 mm from the top and bottom panel edges.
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
  const edgeInset = Math.min(
    RACK_EDGE_INSET,
    Math.max(0, depth / 2 - shortSide / 2 - 0.4)
  );
  const rowZ = depth / 2 - edgeInset;
  const offsets = rowZ > 0.05 ? [-rowZ, rowZ] : [0];
  const slots = [];
  for (const z of offsets) {
    slots.push({ x: -earX, z, w: longSide, d: shortSide });
    slots.push({ x: earX, z, w: longSide, d: shortSide });
  }
  return slots;
}
