import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Thin "printed" markings that sit on a panel's top face: a section box outline,
// a pot dial scale and a slider scale. Each factory returns one grounded Mesh
// (base at y = 0, centred in x/z) so placement, inspector edits, undo/save and
// STL export work like any other parametric shape.
const MARKING_COLOR = 0xffffff;
const DEFAULT_EXTRUDE = 0.4;

function createMarkingMaterial() {
  return new THREE.MeshStandardMaterial({ color: MARKING_COLOR, roughness: 0.55, metalness: 0.05 });
}

function numbersEnabled(value) {
  return value === true || value === 'on' || value === '1' || value === 1;
}

function normalizedNumberAngle(value) {
  const angle = Number(value);
  return Number.isFinite(angle) ? Math.max(-180, Math.min(180, Math.round(angle))) : 0;
}

const DIGIT_SEGMENTS = {
  0: ['a', 'b', 'c', 'd', 'e', 'f'],
  1: ['b', 'c'],
  2: ['a', 'b', 'g', 'e', 'd'],
  3: ['a', 'b', 'g', 'c', 'd'],
  4: ['f', 'g', 'b', 'c'],
  5: ['a', 'f', 'g', 'c', 'd'],
  6: ['a', 'f', 'g', 'e', 'c', 'd'],
  7: ['a', 'b', 'c'],
  8: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  9: ['a', 'b', 'c', 'd', 'f', 'g'],
};

function digitWidth(height, stroke) {
  return Math.max(stroke * 2.2, height * 0.58);
}

function numberWidth(value, height, stroke) {
  const text = String(value);
  const dw = digitWidth(height, stroke);
  const gap = Math.max(0.25, dw * 0.28);
  return text.length * dw + Math.max(0, text.length - 1) * gap;
}

// Seven-segment style raised digits, built from thin boxes in the same X/Z plane
// and thickness as the ticks (upright in plan view, top towards -Z).
function pushDigit(out, digit, cx, cz, height, thick, stroke) {
  const segments = DIGIT_SEGMENTS[digit];
  if (!segments) return;
  const w = digitWidth(height, stroke);
  const s = Math.min(stroke, w * 0.45);
  const gap = Math.max(0.04, s * 0.14);
  const topZ = cz - height / 2;
  const midZ = cz;
  const botZ = cz + height / 2;
  const leftX = cx - w / 2 + s / 2;
  const rightX = cx + w / 2 - s / 2;
  const bar = (bw, bd, x, z) => {
    const g = new THREE.BoxGeometry(bw, thick, bd);
    g.translate(x, thick / 2, z);
    out.push(g);
  };
  const hasTop = segments.includes('a');
  const hasMid = segments.includes('g');
  const hasBottom = segments.includes('d');
  if (hasTop) bar(w, s, cx, topZ + s / 2);
  if (hasMid) bar(w, s, cx, midZ);
  if (hasBottom) bar(w, s, cx, botZ - s / 2);
  const upperStart = topZ + (hasTop ? s + gap : gap);
  const upperEnd = midZ - (hasMid ? s / 2 + gap : gap / 2);
  const upperLen = Math.max(0.05, upperEnd - upperStart);
  const upperZ = (upperStart + upperEnd) / 2;
  const lowerStart = midZ + (hasMid ? s / 2 + gap : gap / 2);
  const lowerEnd = botZ - (hasBottom ? s + gap : gap);
  const lowerLen = Math.max(0.05, lowerEnd - lowerStart);
  const lowerZ = (lowerStart + lowerEnd) / 2;
  if (segments.includes('f')) bar(s, upperLen, leftX, upperZ);
  if (segments.includes('b')) bar(s, upperLen, rightX, upperZ);
  if (segments.includes('e')) bar(s, lowerLen, leftX, lowerZ);
  if (segments.includes('c')) bar(s, lowerLen, rightX, lowerZ);
}

function numberGeometries(value, cx, cz, height, thick, stroke, angleDeg = 0) {
  const text = String(value);
  const dw = digitWidth(height, stroke);
  const gap = Math.max(0.25, dw * 0.28);
  const totalW = text.length * dw + Math.max(0, text.length - 1) * gap;
  const out = [];
  let x = -totalW / 2 + dw / 2;
  for (const ch of text) {
    const digit = Number(ch);
    if (Number.isInteger(digit) && digit >= 0 && digit <= 9) {
      pushDigit(out, digit, x, 0, height, thick, stroke);
    }
    x += dw + gap;
  }
  // Rotate the whole number block around its own centre so the digits stay
  // together, then place it at the label position.
  const angle = THREE.MathUtils.degToRad(angleDeg);
  if (angle !== 0) out.forEach((geometry) => geometry.rotateY(angle));
  out.forEach((geometry) => geometry.translate(cx, 0, cz));
  return out;
}

// Labels every tick when the spacing fits the widest number, otherwise falls
// back to the major ticks (ends and every fifth tick).
function labelValues(count, spacing, height, stroke) {
  if (count <= 2) return Array.from({ length: count }, (_, i) => i);
  const needed = numberWidth(count - 1, height, stroke) + Math.max(0.45, height * 0.25);
  if (spacing >= needed) return Array.from({ length: count }, (_, i) => i);
  const majors = [];
  for (let i = 0; i < count; i += 1) {
    if (i === 0 || i === count - 1 || i % 5 === 0) majors.push(i);
  }
  return majors;
}

function finalizeMarking(geometry, shapeType, params) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  geometry.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, createMarkingMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { solid: true, shapeType, params };
  return mesh;
}

function roundedRectPath(target, width, height, radius) {
  const w = Math.max(0.2, width);
  const h = Math.max(0.2, height);
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const x = -w / 2;
  const y = -h / 2;
  target.moveTo(x + r, y);
  target.lineTo(x + w - r, y);
  target.quadraticCurveTo(x + w, y, x + w, y + r);
  target.lineTo(x + w, y + h - r);
  target.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  target.lineTo(x + r, y + h);
  target.quadraticCurveTo(x, y + h, x, y + h - r);
  target.lineTo(x, y + r);
  target.quadraticCurveTo(x, y, x + r, y);
  target.closePath();
  return target;
}

function extrudeFlat(shape, thickness) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.05, thickness),
    bevelEnabled: false,
    curveSegments: 20,
  });
  // Extrusion runs along +Z; lay it flat so the shape's XY becomes the work
  // plane (X/Z) and the thickness rises along +Y.
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

export function createSectionBox({ w = 40, d = 30, r = 5, line = 1.2, t = DEFAULT_EXTRUDE } = {}) {
  const width = Math.max(2, w);
  const depth = Math.max(2, d);
  const thick = Math.max(0.05, t);
  const border = Math.min(Math.max(0.1, line), Math.min(width, depth) / 2 - 0.1);
  const radius = Math.min(Math.max(0, r), width / 2, depth / 2);
  const shape = roundedRectPath(new THREE.Shape(), width, depth, radius);
  const innerW = width - 2 * border;
  const innerD = depth - 2 * border;
  if (innerW > 0.05 && innerD > 0.05) {
    shape.holes.push(roundedRectPath(new THREE.Path(), innerW, innerD, Math.max(0, radius - border)));
  }
  const geometry = extrudeFlat(shape, thick);
  return finalizeMarking(geometry, 'markingSection', { w: width, d: depth, r: radius, line: border, t: thick });
}

export function createLineMarking({ length = 40, line = 1, t = DEFAULT_EXTRUDE } = {}) {
  const len = Math.max(0.5, length);
  const width = Math.max(0.05, line);
  const thick = Math.max(0.05, t);
  const geometry = new THREE.BoxGeometry(len, thick, width);
  geometry.translate(0, thick / 2, 0);
  return finalizeMarking(geometry, 'markingLine', { length: len, line: width, t: thick });
}

export function createPotMarking({ r = 18, ticks = 11, sweep = 270, tickLength = 4, line = 0.8, t = DEFAULT_EXTRUDE, numbers = 'off', numberAngle = 0 } = {}) {
  const radius = Math.max(1, r);
  const count = Math.max(2, Math.round(ticks));
  const spanDeg = Math.min(360, Math.max(5, sweep));
  const span = THREE.MathUtils.degToRad(spanDeg);
  const tickLen = Math.max(0.5, tickLength);
  const width = Math.max(0.2, line);
  const thick = Math.max(0.05, t);
  const numbered = numbersEnabled(numbers);
  const numberAngleValue = normalizedNumberAngle(numberAngle);
  // Start at 135° so the usual bottom (+Z) gap is left for a dial's off stop.
  const start = Math.PI * 0.75;
  const geometries = [];
  for (let i = 0; i < count; i += 1) {
    const angle = start + (span * i) / (count - 1);
    const major = i === 0 || i === count - 1 || i % 5 === 0;
    const length = major ? tickLen : tickLen * 0.6;
    const tick = new THREE.BoxGeometry(length, thick, width);
    tick.translate(radius + length / 2, thick / 2, 0);
    tick.rotateY(-angle); // local +X points outward at `angle` in the X/Z plane
    geometries.push(tick);
  }
  if (numbered) {
    const digitHeight = Math.max(1.4, Math.min(4, tickLen * 0.6));
    const digitStroke = Math.max(0.24, Math.min(0.55, digitHeight * 0.14));
    const clearance = Math.max(0.7, digitHeight * 0.45);
    const labelRadius = radius + tickLen + clearance + digitHeight / 2;
    const values = labelValues(count, labelRadius * (span / (count - 1)), digitHeight, digitStroke);
    for (const i of values) {
      const angle = start + (span * i) / (count - 1);
      geometries.push(
        ...numberGeometries(
          i,
          Math.cos(angle) * labelRadius,
          Math.sin(angle) * labelRadius,
          digitHeight,
          thick,
          digitStroke,
          numberAngleValue
        )
      );
    }
  }
  const geometry = mergeGeometries(geometries, false);
  geometries.forEach((g) => g.dispose());
  return finalizeMarking(geometry, 'markingPot', {
    r: radius,
    ticks: count,
    sweep: spanDeg,
    tickLength: tickLen,
    line: width,
    t: thick,
    numbers: numbered ? 'on' : 'off',
    numberAngle: numberAngleValue,
  });
}

export function createSliderMarking({ length = 40, ticks = 11, tickLength = 4, line = 0.8, t = DEFAULT_EXTRUDE, numbers = 'off', numberAngle = 0 } = {}) {
  const len = Math.max(2, length);
  const count = Math.max(2, Math.round(ticks));
  const tickLen = Math.max(0.5, tickLength);
  const width = Math.max(0.2, line);
  const thick = Math.max(0.05, t);
  const numbered = numbersEnabled(numbers);
  const numberAngleValue = normalizedNumberAngle(numberAngle);
  const geometries = [];
  const baseline = new THREE.BoxGeometry(len + width, thick, width);
  baseline.translate(0, thick / 2, 0);
  geometries.push(baseline);
  for (let i = 0; i < count; i += 1) {
    const x = -len / 2 + (len * i) / (count - 1);
    const major = i === 0 || i === count - 1 || i % 5 === 0;
    const lengthHere = major ? tickLen : tickLen * 0.55;
    const tick = new THREE.BoxGeometry(width, thick, lengthHere);
    tick.translate(x, thick / 2, width / 2 + lengthHere / 2);
    geometries.push(tick);
  }
  if (numbered) {
    const digitHeight = Math.max(1.4, Math.min(4, tickLen * 0.6));
    const digitStroke = Math.max(0.24, Math.min(0.55, digitHeight * 0.14));
    const clearance = Math.max(0.7, digitHeight * 0.45);
    const labelZ = width / 2 + tickLen + clearance + digitHeight / 2;
    const values = labelValues(count, len / (count - 1), digitHeight, digitStroke);
    for (const i of values) {
      const x = -len / 2 + (len * i) / (count - 1);
      geometries.push(...numberGeometries(i, x, labelZ, digitHeight, thick, digitStroke, numberAngleValue));
    }
  }
  const geometry = mergeGeometries(geometries, false);
  geometries.forEach((g) => g.dispose());
  return finalizeMarking(geometry, 'markingSlider', {
    length: len,
    ticks: count,
    tickLength: tickLen,
    line: width,
    t: thick,
    numbers: numbered ? 'on' : 'off',
    numberAngle: numberAngleValue,
  });
}
