// Standard rack-ear mounting slot layout (mm), shared by the rack panel shape
// and the Home template previews so both always agree.
export const RACK_U_HEIGHT = 44.45;
export const RACK_EAR_INSET = 8.74;
export const RACK_SLOT_WIDTH = 7.1;
export const RACK_SLOT_LENGTH = 9.5;
export const RACK_EDGE_INSET = 6.35; // mounting row centres 0.25 in from top/bottom edges

// Returns vertical obround slot specs { x, z, w, d } centred on the panel.
// Every rack panel gets one pair of slots per ear (4 total), placed on the EIA
// outer rail rows 6.35 mm from the top and bottom panel edges.
export function rackEarSlots({
  w,
  d,
  inset = RACK_EAR_INSET,
  slotW = RACK_SLOT_WIDTH,
  slotH = RACK_SLOT_LENGTH,
} = {}) {
  const width = Math.max(2, Number(w) || 2);
  const depth = Math.max(2, Number(d) || 2);
  const sw = Math.min(Math.max(0.5, Number(slotW) || RACK_SLOT_WIDTH), width * 0.5);
  const sh = Math.min(Math.max(0.5, Number(slotH) || RACK_SLOT_LENGTH), depth * 0.5);
  const insetValue = Number.isFinite(Number(inset)) ? Number(inset) : RACK_EAR_INSET;
  const safeInset = Math.min(
    Math.max(0.5, insetValue),
    Math.max(0.5, width / 2 - sw / 2 - 0.4)
  );
  const earX = width / 2 - safeInset;
  const edgeInset = Math.min(
    RACK_EDGE_INSET,
    Math.max(0, depth / 2 - sh / 2 - 0.4)
  );
  const rowZ = depth / 2 - edgeInset;
  const offsets = rowZ > 0.05 ? [-rowZ, rowZ] : [0];
  const slots = [];
  for (const z of offsets) {
    slots.push({ x: -earX, z, w: sw, d: sh });
    slots.push({ x: earX, z, w: sw, d: sh });
  }
  return slots;
}
