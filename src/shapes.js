import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createReferenceImage, applyReferenceMaterial } from './reference.js';
import { subtractGeometries } from './booleans.js';
import { createSectionBox, createLineMarking, createPotMarking, createSliderMarking } from './markings.js';
import {
  rackEarSlots,
  RACK_EAR_INSET,
  RACK_SLOT_WIDTH,
  RACK_SLOT_LENGTH,
} from './rackEarLayout.js';

const SEGMENTS = 48;

// Default pastel blue for newly created panels. Keep in sync with the
// `.template-panel` fill (`#9ccbe8`) in style.css so project thumbnails match
// the Home template previews.
export const DEFAULT_PANEL_COLOR = 0x9ccbe8;

function createMaterial(color) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.55,
    metalness: 0.05,
  });
}

function build(geometry, color, shapeType, params) {
  const mesh = new THREE.Mesh(geometry, createMaterial(color));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { solid: true, shapeType, params };
  return mesh;
}

// Bevels are lengths clamped against the shape's smallest feature so the
// geometry never self-intersects. A requested value of 0 keeps the plain
// primitive geometry (and therefore its original look and triangle count).
function clampBevel(bevel, limit) {
  const b = Number.isFinite(bevel) ? Math.max(0, bevel) : 0;
  return Math.min(b, Math.max(0, limit) * 0.98);
}

// Chamfered lathe profile for a straight-sided solid (cylinder/prism).
function beveledTubeProfile(r, h, b) {
  return [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(r - b, 0),
    new THREE.Vector2(r, b),
    new THREE.Vector2(r, h - b),
    new THREE.Vector2(r - b, h),
    new THREE.Vector2(0, h),
  ];
}

// Chamfered lathe profile for a pointed solid (cone/pyramid). The base rim is
// beveled while the tip stays sharp. The full radius is reached at y = b, so the
// finished solid still measures 2r across.
function beveledConeProfile(r, h, b) {
  return [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(r - b, 0),
    new THREE.Vector2(r, b),
    new THREE.Vector2(0, h),
  ];
}

// Shared extrude options so an extrusion keeps its outside dimensions when the
// bevel grows (the caller insets the profile and depth by the bevel).
function extrudeOptions(depth, b) {
  return { depth, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 3 };
}

// Bevels (mitred extruder corners) and lathe facets can push a solid a fraction of
// a millimetre past its nominal size, which made the on-screen size disagree with
// the inspector. Scaling the finished geometry to the intended outside size keeps
// the two exactly in step. `uniform` lists axes that must share a scale factor, so
// a polygon keeps its proportions.
function fitGeometry(geometry, target, { ground = false, uniform = null } = {}) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const sizeX = box.max.x - box.min.x;
  const sizeY = box.max.y - box.min.y;
  const sizeZ = box.max.z - box.min.z;
  const ratio = (want, have) => (want > 0 && have > 1e-6 ? want / have : 1);
  let sx = ratio(target.x, sizeX);
  let sy = ratio(target.y, sizeY);
  let sz = ratio(target.z, sizeZ);
  if (uniform && uniform.length > 1) {
    const factorOf = (axis) => (axis === "x" ? sx : axis === "y" ? sy : sz);
    const f = Math.min(...uniform.map(factorOf));
    uniform.forEach((axis) => {
      if (axis === "x") sx = f;
      else if (axis === "y") sy = f;
      else sz = f;
    });
  }
  if (Math.abs(sx - 1) > 1e-6 || Math.abs(sy - 1) > 1e-6 || Math.abs(sz - 1) > 1e-6) {
    geometry.scale(sx, sy, sz);
  }
  geometry.computeBoundingBox();
  if (ground) geometry.translate(0, -geometry.boundingBox.min.y, 0);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// Closed annular cross-section for hollow solids (tube/ring): the profile walks
// the outer wall up, across the top ring, down the inner wall and back along the
// bottom ring, so a lathe of it is watertight with flat ends - no CSG needed.
function annulusProfile(rOuter, wall, h) {
  const r = Math.max(0.1, rOuter);
  const rIn = Math.max(0.05, r - Math.max(0.05, Math.min(wall, r * 0.95)));
  return [
    new THREE.Vector2(rIn, 0),
    new THREE.Vector2(r, 0),
    new THREE.Vector2(r, h),
    new THREE.Vector2(rIn, h),
    new THREE.Vector2(rIn, 0),
  ];
}

// All primitives are created with their base resting on the ground plane (y = 0),
// so they drop in nicely on the grid.

export function createBox({ w = 20, h = 20, d = 20, bevel = 0, steps = 3, color = DEFAULT_PANEL_COLOR } = {}) {
  const b = clampBevel(bevel, Math.min(w, h, d) / 2);
  // `steps` is how many facets the rounded bevel uses per quarter arc
  // (1 = a single chamfer facet, higher = smoother).
  const seg = Math.max(1, Math.min(12, Math.round(steps || 3)));
  const geometry = b > 0
    ? new RoundedBoxGeometry(w, h, d, seg, b)
    : new THREE.BoxGeometry(w, h, d);
  const mesh = build(geometry, color, 'box', { w, h, d, bevel, steps: seg });
  mesh.position.y = h / 2;
  return mesh;
}

// Horizontal obround (stadium) through-cutter for one rack ear slot, centred on
// y = 0 and extruded well past both panel faces so the subtraction is clean.
// `slotWidth` is the short vertical side (Z) and `slotLength` the long
// horizontal side (X). `createRackPanel` uses one per mounting row/ear.
function rackSlotCutterGeometry(slotWidth, slotLength, height) {
  const width = Math.max(0.5, slotWidth);
  const length = Math.max(width, slotLength);
  const r = width / 2;
  const cy = length / 2 - r;
  const points = [];
  const steps = 6;
  for (let i = 0; i <= steps; i += 1) {
    const a = (Math.PI * i) / steps;
    points.push(new THREE.Vector2(Math.cos(a) * r, cy + Math.sin(a) * r));
  }
  for (let i = 0; i <= steps; i += 1) {
    const a = Math.PI + (Math.PI * i) / steps;
    points.push(new THREE.Vector2(Math.cos(a) * r, -cy + Math.sin(a) * r));
  }
  const shape = new THREE.Shape(points);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 1,
  });
  // Extrude runs along +Z; lay it along +Y and centre on y = 0, then turn the
  // long stadium axis from Z to X so the slot lies horizontally across the ear.
  geometry.rotateX(-Math.PI / 2);
  geometry.rotateY(Math.PI / 2);
  geometry.translate(0, -height / 2, 0);
  return geometry;
}

export async function createRackPanel({
  w = 482.6,
  h = 5,
  d = 44.45,
  inset = RACK_EAR_INSET,
  slotW = RACK_SLOT_WIDTH,
  slotH = RACK_SLOT_LENGTH,
  color = DEFAULT_PANEL_COLOR,
} = {}) {
  const width = Math.max(2, w);
  const thick = Math.max(0.5, h);
  const depth = Math.max(2, d);
  const slots = rackEarSlots({ w: width, d: depth, inset, slotW, slotH });
  let geometry = new THREE.BoxGeometry(width, thick, depth);
  for (const slot of slots) {
    // slot.d is the short vertical side (cutter diameter), slot.w the long
    // horizontal side.
    const cutter = rackSlotCutterGeometry(slot.d, slot.w, thick + 4);
    cutter.translate(slot.x, 0, slot.z);
    // The subtraction runs in the CSG worker, so cutting the mounting slots
    // never blocks the renderer.
    const next = await subtractGeometries(geometry, cutter);
    geometry.dispose();
    cutter.dispose();
    geometry = next;
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const mesh = build(geometry, color, 'rackPanel', {
    w: width,
    h: thick,
    d: depth,
    inset,
    slotW,
    slotH,
  });
  mesh.position.y = thick / 2;
  return mesh;
}

export function createCylinder({ r = 10, h = 20, sides = SEGMENTS, bevel = 0, color = 0x59a96a } = {}) {
  const seg = Math.max(3, Math.round(sides));
  const b = clampBevel(bevel, Math.min(r, h / 2));
  const geometry = b > 0
    ? new THREE.LatheGeometry(beveledTubeProfile(r, h, b), seg)
    : new THREE.CylinderGeometry(r, r, h, seg);
  fitGeometry(geometry, { x: r * 2, y: h, z: r * 2 });
  const mesh = build(geometry, color, 'cylinder', { r, h, sides: seg, bevel });
  mesh.position.y = b > 0 ? 0 : h / 2;
  return mesh;
}

export function createSphere({ r = 10, steps = SEGMENTS, color = 0xf2b134 } = {}) {
  const seg = Math.max(3, Math.round(steps));
  const heightSeg = Math.max(2, Math.round((seg * 2) / 3));
  const geometry = fitGeometry(new THREE.SphereGeometry(r, seg, heightSeg), { x: r * 2, y: r * 2, z: r * 2 });
  const mesh = build(geometry, color, 'sphere', { r, steps: seg });
  mesh.position.y = r;
  return mesh;
}

export function createCone({ r = 10, h = 20, sides = SEGMENTS, bevel = 0, color = 0xe8844d } = {}) {
  const seg = Math.max(3, Math.round(sides));
  const b = clampBevel(bevel, Math.min(r, h / 2));
  const geometry = b > 0
    ? new THREE.LatheGeometry(beveledConeProfile(r, h, b), seg)
    : new THREE.ConeGeometry(r, h, seg);
  fitGeometry(geometry, { x: r * 2, y: h, z: r * 2 });
  const mesh = build(geometry, color, 'cone', { r, h, sides: seg, bevel });
  mesh.position.y = b > 0 ? 0 : h / 2;
  return mesh;
}

export function createTorus({ r = 10, tube = 4, sides = SEGMENTS, color = 0x9b6dd6 } = {}) {
  const seg = Math.max(3, Math.round(sides));
  const geometry = fitGeometry(new THREE.TorusGeometry(r, tube, 24, seg), { x: (r + tube) * 2, y: tube * 2, z: (r + tube) * 2 });
  const mesh = build(geometry, color, 'torus', { r, tube, sides: seg });
  mesh.position.y = r;
  return mesh;
}

export function createWedge({ w = 20, h = 20, d = 20, bevel = 0, color = 0x5a9bd4 } = {}) {
  const b = clampBevel(bevel, Math.min(w, h, d) / 4);
  // Inset the profile and depth by the bevel so the extrusion still measures
  // w × h × d once the bevel grows it back out.
  const sw = Math.max(0.05, w - 2 * b);
  const sh = Math.max(0.05, h - 2 * b);
  const sd = Math.max(0.05, d - 2 * b);
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(sw, 0);
  shape.lineTo(0, sh);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, extrudeOptions(sd, b));
  geometry.translate(-sw / 2, b, -sd / 2);
  // The extruder's mitred bevel overshoots the nominal box, so fit it back.
  fitGeometry(geometry, { x: w, y: h, z: d }, { ground: true });
  const mesh = build(geometry, color, 'wedge', { w, h, d, bevel });
  mesh.position.y = 0;
  return mesh;
}

export function createPyramid({ s = 20, h = 20, sides = 4, bevel = 0, color = 0xe8a33d } = {}) {
  const seg = Math.max(3, Math.round(sides));
  const b = clampBevel(bevel, Math.min(s, h / 2));
  const geometry = b > 0
    ? new THREE.LatheGeometry(beveledConeProfile(s, h, b), seg)
    : new THREE.ConeGeometry(s, h, seg);
  geometry.rotateY(Math.PI / seg);
  // s is the width across the base, whatever the side count.
  fitGeometry(geometry, { x: s, y: h, z: s });
  const mesh = build(geometry, color, 'pyramid', { s, h, sides: seg, bevel });
  mesh.position.y = b > 0 ? 0 : h / 2;
  return mesh;
}

export function createHemisphere({ r = 10, steps = SEGMENTS, color = 0x4aa88a } = {}) {
  const seg = Math.max(3, Math.round(steps));
  const heightSeg = Math.max(2, Math.round(seg / 3));
  const geometry = fitGeometry(
    new THREE.SphereGeometry(r, seg, heightSeg, 0, Math.PI * 2, 0, Math.PI / 2),
    { x: r * 2, y: r, z: r * 2 }
  );
  const mesh = build(geometry, color, 'hemisphere', { r, steps: seg });
  mesh.position.y = 0;
  return mesh;
}

export function createPrism({ r = 10, h = 20, sides = 3, bevel = 0, color = 0x7d6bd4 } = {}) {
  const seg = Math.max(3, Math.round(sides));
  const b = clampBevel(bevel, Math.min(r, h / 2));
  const geometry = b > 0
    ? new THREE.LatheGeometry(beveledTubeProfile(r, h, b), seg)
    : new THREE.CylinderGeometry(r, r, h, seg);
  geometry.rotateY(Math.PI / 6);
  // r is the width across the prism, so the facets can't shrink it.
  fitGeometry(geometry, { x: r * 2, y: h, z: r * 2 });
  const mesh = build(geometry, color, 'prism', { r, h, sides: seg, bevel });
  mesh.position.y = b > 0 ? 0 : h / 2;
  return mesh;
}

function starShape(outer, inner, points) {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

export function createStar({ outer = 12, points = 5, d = 4, bevel = 0, color = 0xedd24a } = {}) {
  const p = Math.max(3, Math.round(points || 5));
  const b = clampBevel(bevel, Math.min(outer * 0.6, d / 2));
  // Inset the outline/depth by the bevel so the finished star keeps its size.
  const o = Math.max(0.05, outer - b);
  const inner = Math.max(0.02, outer * 0.5 - b);
  const sd = Math.max(0.05, d - 2 * b);
  const geometry = new THREE.ExtrudeGeometry(starShape(o, inner, p), extrudeOptions(sd, b));
  geometry.translate(0, 0, -sd / 2);
  // Sharp star points get a mitred bevel that overshoots the nominal radius, so fit
  // the finished geometry back to the intended size and ground it.
  // The star lies in the XY plane and extrudes along Z, so X/Y are its footprint.
  fitGeometry(geometry, { x: outer * 2, y: outer * 2, z: d }, { uniform: ["x", "y"], ground: true });
  const mesh = build(geometry, color, 'star', { outer, points: p, d, bevel });
  mesh.position.y = 0;
  return mesh;
}

// --- newly added shapes ------------------------------------------------------

// Gable roof: a triangle profile across the width, extruded along the depth so
// the ridge runs front-to-back. As with the wedge, the profile and depth are
// inset by the bevel so the finished solid still measures w x h x d.
export function createRoof({ w = 20, h = 12, d = 20, bevel = 0, color = 0xc9714a } = {}) {
  const b = clampBevel(bevel, Math.min(w, h, d) / 4);
  const sw = Math.max(0.05, w - 2 * b);
  const sh = Math.max(0.05, h - 2 * b);
  const sd = Math.max(0.05, d - 2 * b);
  const shape = new THREE.Shape();
  shape.moveTo(-sw / 2, 0);
  shape.lineTo(sw / 2, 0);
  shape.lineTo(0, sh);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, extrudeOptions(sd, b));
  geometry.translate(0, b, -sd / 2);
  fitGeometry(geometry, { x: w, y: h, z: d }, { ground: true });
  const mesh = build(geometry, color, 'roof', { w, h, d, bevel });
  mesh.position.y = 0;
  return mesh;
}

// Rounded roof: same footprint as the gable roof, but the ridge is a half
// ellipse instead of an apex, giving the curved/barrel roof look.
export function createRoundedRoof({ w = 20, h = 12, d = 20, bevel = 0, color = 0xa8563f } = {}) {
  const b = clampBevel(bevel, Math.min(w / 2, h, d) / 4);
  const rw = Math.max(0.05, w / 2 - b);
  const rh = Math.max(0.05, h - b);
  const sd = Math.max(0.05, d - 2 * b);
  const shape = new THREE.Shape();
  shape.moveTo(-rw, 0);
  shape.lineTo(rw, 0);
  // Half ellipse from (rw, 0) up over the apex (0, rh) and back to (-rw, 0).
  shape.absellipse(0, 0, rw, rh, 0, Math.PI, false);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, extrudeOptions(sd, b));
  geometry.translate(0, b, -sd / 2);
  fitGeometry(geometry, { x: w, y: h, z: d }, { ground: true });
  const mesh = build(geometry, color, 'roundedroof', { w, h, d, bevel });
  mesh.position.y = 0;
  return mesh;
}

// Hollow lathe body shared by the tube (tall pipe) and ring (flat washer).
function hollowMesh({ type, r, wall, h, sides, color }) {
  const seg = Math.max(3, Math.round(sides));
  const geometry = fitGeometry(new THREE.LatheGeometry(annulusProfile(r, wall, h), seg), { x: r * 2, y: h, z: r * 2 });
  const mesh = build(geometry, color, type, { r, wall, h, sides: seg });
  mesh.position.y = 0;
  return mesh;
}

export function createTube({ r = 10, wall = 2, h = 20, sides = SEGMENTS, color = 0x6f8296 } = {}) {
  return hollowMesh({ type: 'tube', r, wall, h, sides, color });
}

export function createRing({ r = 12, wall = 3, h = 4, sides = SEGMENTS, color = 0x5f9ea0 } = {}) {
  return hollowMesh({ type: 'ring', r, wall, h, sides, color });
}

// Pip layouts per face value, in normalised face coordinates (-1 .. 1).
const DICE_PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
  5: [[-1, -1], [-1, 1], [0, 0], [1, -1], [1, 1]],
  6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
};

// Face normals; opposite faces always sum to seven, like a real die.
const DICE_FACES = [
  { normal: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0), value: 1 },
  { normal: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0), value: 6 },
  { normal: new THREE.Vector3(0, 1, 0), up: new THREE.Vector3(0, 0, -1), value: 2 },
  { normal: new THREE.Vector3(0, -1, 0), up: new THREE.Vector3(0, 0, 1), value: 5 },
  { normal: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), value: 3 },
  { normal: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 1, 0), value: 4 },
];

// Cutting a die's dimples costs one CSG pass per pip, which is far too slow to
// repeat on every inspector slider tick, so results are memoised by their
// dimensions. The cache is bounded because dragging a slider generates a new key
// per step.
const diceCache = new Map();
const DICE_CACHE_LIMIT = 12;

function diceGeometry(s, b, seg) {
  const key = `dice|${s.toFixed(4)}|${b.toFixed(4)}|${seg}`;
  const cached = diceCache.get(key);
  if (cached) return cached;

  // The cache stores the in-flight promise, so concurrent builds of the same
  // dice dimensions share one worker round instead of queueing their own.
  const promise = cutDiceGeometry(s, b, seg).then((geometry) => {
    if (diceCache.size >= DICE_CACHE_LIMIT) {
      diceCache.delete(diceCache.keys().next().value);
    }
    return geometry;
  });
  diceCache.set(key, promise);
  return promise;
}

async function cutDiceGeometry(s, b, seg) {
  let geometry = new RoundedBoxGeometry(s, s, s, seg, Math.max(b, 0.001));
  const pipRadius = s * 0.105;
  const pipDepth = s * 0.055; // how far each pip sinks into the face
  const offset = s / 2 - pipDepth; // pip centre distance from the die centre
  const spread = s * 0.25; // pip spacing away from the face centre

  for (const { normal, up, value } of DICE_FACES) {
    const side = new THREE.Vector3().crossVectors(up, normal).normalize();
    // Pips are modelled facing +Z, then rotated onto their face.
    const basis = new THREE.Matrix4().makeBasis(side, up, normal);
    for (const [u, v] of DICE_PIPS[value]) {
      const pip = new THREE.SphereGeometry(pipRadius, 10, 6);
      pip.translate(u * spread, v * spread, offset);
      pip.applyMatrix4(basis);
      // One subtraction per pip: a brush made of several disjoint solids is not
      // handled reliably by the CSG evaluator (it silently drops faces), so each
      // dimple is cut on its own — in the CSG worker, off the main thread.
      const cut = await subtractGeometries(geometry, pip);
      geometry.dispose();
      geometry = cut;
      pip.dispose();
    }
  }

  geometry.computeVertexNormals();
  return geometry;
}

export async function createDice({ s = 20, bevel = 1.5, steps = 3, color = 0xe8e6e1 } = {}) {
  const b = clampBevel(bevel, s / 4);
  const seg = Math.max(1, Math.min(12, Math.round(steps || 3)));
  const geometry = fitGeometry((await diceGeometry(s, b, seg)).clone(), { x: s, y: s, z: s });
  const mesh = build(geometry, color, 'dice', { s, bevel, steps: seg });
  mesh.position.y = s / 2;
  return mesh;
}

// Faceted gem: pointed pavilion, girdle, short crown and a flat table.
export function createDiamond({ r = 10, h = 16, sides = 8, color = 0x7fd4e8 } = {}) {
  const seg = Math.max(4, Math.round(sides));
  const girdle = h * 0.65;
  const profile = [
    new THREE.Vector2(0, 0), // culet (bottom point)
    new THREE.Vector2(r, girdle), // girdle
    new THREE.Vector2(r * 0.62, h * 0.9), // crown break
    new THREE.Vector2(r * 0.45, h), // table rim
    new THREE.Vector2(0, h), // table centre
  ];
  const lathe = new THREE.LatheGeometry(profile, seg);
  // Non-indexed + recomputed normals give crisp facets instead of a smooth revolve.
  const geometry = lathe.toNonIndexed();
  lathe.dispose();
  geometry.computeVertexNormals();
  fitGeometry(geometry, { x: r * 2, y: h, z: r * 2 });
  const mesh = build(geometry, color, 'diamond', { r, h, sides: seg });
  mesh.position.y = 0;
  return mesh;
}

// Paraboloid of revolution: radius r at the base, narrowing to a point at height h.
export function createParaboloid({ r = 10, h = 20, sides = SEGMENTS, color = 0xe0a0b0 } = {}) {
  const seg = Math.max(3, Math.round(sides));
  const steps = 24;
  const profile = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 at the base, 1 at the apex
    profile.push(new THREE.Vector2(r * Math.sqrt(Math.max(0, 1 - t)), h * t));
  }
  const geometry = fitGeometry(new THREE.LatheGeometry(profile, seg), { x: r * 2, y: h, z: r * 2 });
  const mesh = build(geometry, color, 'paraboloid', { r, h, sides: seg });
  mesh.position.y = 0;
  return mesh;
}

// --- registry ----------------------------------------------------------------

const param = (key, label, min, max, step = 0.1, unit = true, def = min) => ({ key, label, min, max, step, unit, def });
const numbersParam = () => ({
  key: 'numbers',
  label: 'Numbers',
  type: 'select',
  options: [
    { value: 'off', label: 'Off' },
    { value: 'on', label: 'On' },
  ],
  def: 'off',
});
const numberAngleParam = () => param('numberAngle', 'Number angle °', -180, 180, 15, false, 0);

export const SHAPE_DEFS = {
  box: { label: 'Box', factory: createBox, params: [param('w', 'Width', 1, 1000, 0.05, true, 20), param('h', 'Height', 1, 1000, 0.05, true, 20), param('d', 'Depth', 1, 1000, 0.05, true, 20), param('bevel', 'Bevel', 0, 5, 0.1, true, 0), param('steps', 'Steps', 1, 8, 1, false, 3)] },
  rackPanel: { label: 'Rack panel', factory: createRackPanel, params: [param('w', 'Width', 20, 1000, 0.05, true, 482.6), param('h', 'Height', 1, 100, 0.1, true, 5), param('d', 'Depth', 10, 500, 0.05, true, 44.45), param('inset', 'Ear inset', 2, 50, 0.01, true, 8.74), param('slotW', 'Slot width', 1, 30, 0.1, true, 7.1), param('slotH', 'Slot length', 1, 50, 0.1, true, 9.5)] },
  cylinder: { label: 'Cylinder', factory: createCylinder, params: [param('r', 'Radius', 1, 100, 0.5, true, 10), param('h', 'Height', 1, 200, 0.5, true, 20), param('sides', 'Sides', 3, 64, 1, false, 48), param('bevel', 'Bevel', 0, 5, 0.1, true, 0)] },
  sphere: { label: 'Sphere', factory: createSphere, params: [param('r', 'Radius', 1, 100, 0.5, true, 10), param('steps', 'Steps', 3, 64, 1, false, 48)] },
  cone: { label: 'Cone', factory: createCone, params: [param('r', 'Radius', 1, 100, 0.5, true, 10), param('h', 'Height', 1, 200, 0.5, true, 20), param('sides', 'Sides', 3, 64, 1, false, 48), param('bevel', 'Bevel', 0, 5, 0.1, true, 0)] },
  torus: { label: 'Torus', factory: createTorus, params: [param('r', 'Radius', 1, 100, 0.5, true, 10), param('tube', 'Tube', 0.5, 50, 0.5, true, 4), param('sides', 'Sides', 3, 64, 1, false, 48)] },
  wedge: { label: 'Wedge', factory: createWedge, params: [param('w', 'Width', 1, 200, 0.5, true, 20), param('h', 'Height', 1, 200, 0.5, true, 20), param('d', 'Depth', 1, 200, 0.5, true, 20), param('bevel', 'Bevel', 0, 5, 0.1, true, 0)] },
  pyramid: { label: 'Pyramid', factory: createPyramid, params: [param('s', 'Base', 1, 100, 0.5, true, 20), param('h', 'Height', 1, 200, 0.5, true, 20), param('sides', 'Sides', 3, 64, 1, false, 4), param('bevel', 'Bevel', 0, 5, 0.1, true, 0)] },
  hemisphere: { label: 'Half Sphere', factory: createHemisphere, params: [param('r', 'Radius', 1, 100, 0.5, true, 10), param('steps', 'Steps', 3, 64, 1, false, 48)] },
  prism: { label: 'Prism', factory: createPrism, params: [param('r', 'Radius', 1, 100, 0.5, true, 10), param('h', 'Height', 1, 200, 0.5, true, 20), param('sides', 'Sides', 3, 64, 1, false, 3), param('bevel', 'Bevel', 0, 5, 0.1, true, 0)] },
  star: { label: 'Star', factory: createStar, params: [param('outer', 'Size', 1, 100, 0.5, true, 12), param('points', 'Points', 3, 12, 1, false), param('d', 'Thickness', 0.5, 50, 0.5, true, 4), param('bevel', 'Bevel', 0, 5, 0.1, true, 0)] },
  roof: { label: 'Roof', factory: createRoof, params: [param('w', 'Width', 1, 200, 0.5, true, 20), param('h', 'Height', 1, 200, 0.5, true, 12), param('d', 'Depth', 1, 200, 0.5, true, 20), param('bevel', 'Bevel', 0, 5, 0.1, true, 0)] },
  roundedroof: { label: 'Rounded Roof', factory: createRoundedRoof, params: [param('w', 'Width', 1, 200, 0.5, true, 20), param('h', 'Height', 1, 200, 0.5, true, 12), param('d', 'Depth', 1, 200, 0.5, true, 20), param('bevel', 'Bevel', 0, 5, 0.1, true, 0)] },
  tube: { label: 'Tube', factory: createTube, params: [param('r', 'Radius', 1, 100, 0.5, true, 10), param('wall', 'Wall', 0.5, 50, 0.5, true, 2), param('h', 'Height', 1, 200, 0.5, true, 20), param('sides', 'Sides', 3, 64, 1, false, 48)] },
  ring: { label: 'Ring', factory: createRing, params: [param('r', 'Radius', 1, 100, 0.5, true, 12), param('wall', 'Wall', 0.5, 50, 0.5, true, 3), param('h', 'Height', 0.5, 50, 0.5, true, 4), param('sides', 'Sides', 3, 64, 1, false, 48)] },
  dice: { label: 'Dice', factory: createDice, params: [param('s', 'Size', 2, 100, 0.5, true, 20), param('bevel', 'Roundness', 0, 5, 0.1, true, 1.5), param('steps', 'Steps', 1, 8, 1, false, 3)] },
  diamond: { label: 'Diamond', factory: createDiamond, params: [param('r', 'Radius', 1, 100, 0.5, true, 10), param('h', 'Height', 1, 200, 0.5, true, 16), param('sides', 'Sides', 4, 32, 1, false, 8)] },
  paraboloid: { label: 'Paraboloid', factory: createParaboloid, params: [param('r', 'Radius', 1, 100, 0.5, true, 10), param('h', 'Height', 1, 200, 0.5, true, 20), param('sides', 'Sides', 3, 64, 1, false, 48)] },
  reference: { label: 'Reference Image', factory: createReferenceImage, params: [param('w', 'Width', 10, 300, 1, true, 100), param('h', 'Height', 10, 300, 1, true, 100)] },
  markingSection: { label: 'Section box', factory: createSectionBox, params: [param('w', 'Width', 2, 500, 0.5, true, 40), param('d', 'Depth', 2, 500, 0.5, true, 30), param('r', 'Corner radius', 0, 100, 0.5, true, 5), param('line', 'Line width', 0.2, 10, 0.1, true, 1.2), param('t', 'Height', 0.1, 5, 0.1, true, 0.4)] },
  markingLine: { label: 'Line marking', factory: createLineMarking, params: [param('length', 'Length', 0.5, 1000, 0.5, true, 40), param('line', 'Line width', 0.2, 10, 0.1, true, 1), param('t', 'Height', 0.1, 5, 0.1, true, 0.4)] },
  markingPot: { label: 'Pot marking', factory: createPotMarking, params: [param('r', 'Radius', 2, 200, 0.5, true, 18), param('ticks', 'Ticks', 2, 51, 1, false, 11), param('sweep', 'Sweep °', 30, 360, 5, false, 270), param('tickLength', 'Tick length', 1, 20, 0.5, true, 4), param('line', 'Line width', 0.2, 5, 0.1, true, 0.8), param('t', 'Height', 0.1, 5, 0.1, true, 0.4), numbersParam(), numberAngleParam()] },
  markingSlider: { label: 'Slider marking', factory: createSliderMarking, params: [param('length', 'Length', 2, 500, 0.5, true, 40), param('ticks', 'Ticks', 2, 51, 1, false, 11), param('tickLength', 'Tick length', 1, 20, 0.5, true, 4), param('line', 'Line width', 0.2, 5, 0.1, true, 0.8), param('t', 'Height', 0.1, 5, 0.1, true, 0.4), numbersParam(), numberAngleParam()] },
};

export const SHAPE_FACTORIES = Object.fromEntries(
  Object.entries(SHAPE_DEFS).map(([type, def]) => [type, def.factory])
);

// Rebuild a shape's geometry in place, keeping its transform, color, and hole flag.
// Factories may bake CSG passes in the worker (rack panels, dice), so the
// rebuild is asynchronous.
export async function rebuildShapeGeometry(mesh, params) {
  const def = SHAPE_DEFS[mesh.userData.shapeType];
  if (!def) return false;

  // Compute the old grounded height so we can preserve any manual lift when the
  // dimensions change (a raised shape stays raised instead of snapping back down).
  const oldParams = mesh.userData.params ?? {};
  const oldProbe = await def.factory({ ...oldParams });
  const oldGroundY = oldProbe.position.y;
  oldProbe.geometry.dispose();
  oldProbe.material.dispose();

  const lift = mesh.position.y - oldGroundY;

  const fresh = await def.factory({ ...params });
  mesh.geometry.dispose();
  mesh.geometry = fresh.geometry;
  mesh.position.y = fresh.position.y + lift;
  mesh.userData.params = { ...params };

  if (mesh.userData.shapeType === 'reference') {
    // Facing changes re-orient the plane; manual rotations are otherwise kept.
    if (params.facing !== oldParams.facing) mesh.rotation.copy(fresh.rotation);
    applyReferenceMaterial(mesh, { ...params });
  }

  fresh.material.dispose();
  return true;
}

// Fold a shape's current (non-unit) scale into its dimension parameters and reset
// the scale back to 1×. Width/Depth fold their own axes, height folds Y, and
// radial parameters (radius/tube/base/size) fold the horizontal XZ scale. Returns
// true if anything changed. Asynchronous: the rebuild may run CSG passes in the
// worker.
export async function bakeScaleIntoParams(mesh) {
  const def = SHAPE_DEFS[mesh.userData.shapeType];
  if (!def || !mesh.userData.params) return false;

  const s = mesh.scale;
  const nearlyOne = (v) => Math.abs(v - 1) < 1e-6;
  if (nearlyOne(s.x) && nearlyOne(s.y) && nearlyOne(s.z)) return false;

  const p = { ...mesh.userData.params };
  const rh = (s.x + s.z) / 2; // radial dimensions live in the XZ plane
  const mul = (k, f) => {
    if (p[k] != null) p[k] *= f;
  };

  switch (mesh.userData.shapeType) {
    case 'box':
    case 'rackPanel':
    case 'wedge':
    case 'roof':
    case 'roundedroof':
      mul('w', s.x);
      mul('h', s.y);
      mul('d', s.z);
      mul('bevel', (s.x + s.y + s.z) / 3);
      if (mesh.userData.shapeType === 'rackPanel') {
        mul('inset', s.x);
        // slotH is the long horizontal (X) side; slotW is the short vertical
        // (Z) side.
        mul('slotH', s.x);
        mul('slotW', s.z);
      }
      break;
    case 'cylinder':
    case 'cone':
    case 'prism':
      mul('r', rh);
      mul('h', s.y);
      mul('bevel', (rh + s.y) / 2);
      break;
    case 'tube':
    case 'ring':
      mul('r', rh);
      mul('wall', rh);
      mul('h', s.y);
      break;
    case 'diamond':
    case 'paraboloid':
      mul('r', rh);
      mul('h', s.y);
      break;
    case 'pyramid':
      mul('s', rh);
      mul('h', s.y);
      mul('bevel', (rh + s.y) / 2);
      break;
    case 'sphere':
    case 'hemisphere':
      mul('r', Math.cbrt(s.x * s.y * s.z));
      break;
    case 'dice':
      mul('s', Math.cbrt(s.x * s.y * s.z));
      mul('bevel', Math.cbrt(s.x * s.y * s.z));
      break;
    case 'torus':
      mul('r', rh);
      mul('tube', rh);
      break;
    case 'star':
      mul('outer', rh);
      mul('d', s.z);
      mul('bevel', (rh + s.z) / 2);
      break;
    case 'reference':
      mul('w', s.x);
      mul('h', s.y);
      break;
    case 'markingSection':
      mul('w', s.x);
      mul('d', s.z);
      mul('r', (s.x + s.z) / 2);
      mul('line', (s.x + s.z) / 2);
      mul('t', s.y);
      break;
    case 'markingLine':
      mul('length', s.x);
      mul('line', s.z);
      mul('t', s.y);
      break;
    case 'markingPot':
      mul('r', rh);
      mul('tickLength', rh);
      mul('line', rh);
      mul('t', s.y);
      break;
    case 'markingSlider':
      mul('length', s.x);
      mul('tickLength', (s.x + s.z) / 2);
      mul('line', (s.x + s.z) / 2);
      mul('t', s.y);
      break;
    default:
      return false;
  }

  await rebuildShapeGeometry(mesh, p);
  mesh.scale.set(1, 1, 1);
  return true;
}

