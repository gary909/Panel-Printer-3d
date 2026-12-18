// Standard rack-ear mounting slot layout (mm), shared by the rack panel shape
// and the Home template previews so both always agree.
export const RACK_U_HEIGHT = 44.45;
export const RACK_EAR_INSET = 8.74;
export const RACK_SLOT_WIDTH = 7.1;
export const RACK_SLOT_LENGTH = 9.5;
export const RACK_ROW_SPACING = 31.75; // two mounting rows per rack unit

// Returns vertical obround slot specs { x, z, w, d } centred on the panel.
// Each ear gets two slots per rack unit (1U -> 4 total, 2U -> 8, 3U -> 12).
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
  const units = Math.max(1, Math.round(depth / RACK_U_HEIGHT));
  const unitDepth = depth / units;
  const rowOffset = Math.min(
    RACK_ROW_SPACING / 2,
    Math.max(0, unitDepth / 2 - sh / 2 - 0.6)
  );
  const offsets = rowOffset > 0.05 ? [-rowOffset, rowOffset] : [0];
  const slots = [];
  for (let u = 0; u < units; u += 1) {
    const centerZ = -depth / 2 + unitDepth * (u + 0.5);
    for (const dz of offsets) {
      const z = centerZ + dz;
      slots.push({ x: -earX, z, w: sw, d: sh });
      slots.push({ x: earX, z, w: sw, d: sh });
    }
  }
  return slots;
}
