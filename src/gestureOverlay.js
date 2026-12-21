import * as THREE from 'three';
import { CHIP_PX_H, worldPerPixel } from './screenScale.js';
import { formatLength, getUnit } from './settings.js';

// Ruler overlays: a floating readout chip plus mode-specific 3D guides shown
// while a shape is being moved / rotated / scaled. The live gesture state lives
// here too: main.js's gizmo handlers and body drag begin and end it, and
// update() re-renders the overlay from it.
export function createGestureOverlay({
  scene,
  state,
  settings,
  view,
  renderer,
  objectBox,
  getGizmoAxis,
  updateMoveGuide,
  clearMoveGuide,
}) {
  const rulerGroup = new THREE.Group();
  rulerGroup.visible = false;
  scene.add(rulerGroup);

  const UP = new THREE.Vector3(0, 1, 0);

  const rulerMaterial = new THREE.MeshBasicMaterial({ color: 0xffb300, depthTest: false, side: THREE.DoubleSide });

  // Move: a rod from the start point to the current position, with tick marks.
  const moveGroup = new THREE.Group();
  rulerGroup.add(moveGroup);

  const rulerMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 8), rulerMaterial);
  rulerMesh.renderOrder = 998;
  moveGroup.add(rulerMesh);

  // Tick marks (small perpendicular rods along the ruler).
  const tickGroup = new THREE.Group();
  moveGroup.add(tickGroup);
  const tickMaterial = new THREE.MeshBasicMaterial({ color: 0xffb300, depthTest: false, side: THREE.DoubleSide });
  const TICK_COUNT = 40;
  const ticks = [];
  for (let i = 0; i < TICK_COUNT; i++) {
    const tick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 6), tickMaterial);
    tick.renderOrder = 998;
    tick.visible = false;
    tickGroup.add(tick);
    ticks.push(tick);
  }

  // Rotate: a 3D arc (tube) spanning the swept angle, plus start/end radius lines.
  const rotateGroup = new THREE.Group();
  rotateGroup.visible = false;
  rulerGroup.add(rotateGroup);

  const arcMesh = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 24), rulerMaterial);
  arcMesh.renderOrder = 998;
  arcMesh.visible = false;
  rotateGroup.add(arcMesh);

  const arcRodStart = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 6), rulerMaterial);
  arcRodStart.renderOrder = 998;
  const arcRodEnd = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 6), rulerMaterial);
  arcRodEnd.renderOrder = 998;
  rotateGroup.add(arcRodStart, arcRodEnd);

  // Scale: axis-coloured rods for the current size + faint rods for the original size.
  const scaleGroup = new THREE.Group();
  scaleGroup.visible = false;
  rulerGroup.add(scaleGroup);

  const SCALE_AXIS_COLORS = [0xe74c3c, 0x2ecc71, 0x3498db]; // X, Y, Z
  const scaleCurrent = [];
  const scaleOriginal = [];
  for (let i = 0; i < 3; i++) {
    const current = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 1, 6),
      new THREE.MeshBasicMaterial({ color: SCALE_AXIS_COLORS[i], depthTest: false, side: THREE.DoubleSide })
    );
    current.renderOrder = 998;
    scaleGroup.add(current);
    scaleCurrent.push(current);

    const original = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 1, 6),
      new THREE.MeshBasicMaterial({ color: 0x9aa0a6, opacity: 0.55, transparent: true, depthTest: false, side: THREE.DoubleSide })
    );
    original.renderOrder = 998;
    scaleGroup.add(original);
    scaleOriginal.push(original);
  }

  const rulerCanvas = document.createElement('canvas');
  rulerCanvas.width = 384; // same proportions as the resize-frame readout chips
  rulerCanvas.height = 128;
  const rulerCtx = rulerCanvas.getContext('2d');
  const rulerTexture = new THREE.CanvasTexture(rulerCanvas);
  rulerTexture.minFilter = THREE.LinearFilter;
  const rulerSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: rulerTexture, transparent: true, depthTest: false, depthWrite: false })
  );
  rulerSprite.renderOrder = 999;
  rulerGroup.add(rulerSprite);

  // The live move/rotate/scale gesture driving the overlay. The gizmo handlers
  // and the body drag in main.js begin and end it; update() re-renders from it.
  let gesture = null;

  function beginFromGizmo(descriptor) {
    gesture = descriptor;
    update();
  }

  function beginTranslate(startPos) {
    gesture = { mode: 'translate', startPos: startPos.clone() };
  }

  function current() {
    return gesture;
  }

  function end() {
    gesture = null;
  }

  function roundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // Draw the readout value into the ruler's chip, styled exactly like the
  // resize-frame chips: same canvas proportions, font, corner radius and colour.
  function drawRulerText(text) {
    const ctx = rulerCtx;
    const w = rulerCanvas.width;
    const h = rulerCanvas.height;
    const fontFor = (px) => `bold ${px}px ui-monospace, Menlo, Consolas, monospace`;

    // Auto-fit the font so long readouts never overflow the chip.
    let px = 64;
    ctx.font = fontFor(px);
    while (ctx.measureText(text).width > w - 56 && px > 18) {
      px -= 4;
      ctx.font = fontFor(px);
    }

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    roundedRect(ctx, 4, 4, w - 8, h - 8, 30);
    ctx.fill();
    ctx.strokeStyle = '#dbe2ea';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 2);
    rulerTexture.needsUpdate = true;
  }

  // Keep the chip a constant size on screen, like the other readouts.
  function setChipSize(worldHeight) {
    rulerSprite.scale.set(worldHeight * (rulerCanvas.width / rulerCanvas.height), worldHeight, 1);
  }

  // Position a unit-height cylinder (local +Y) so it spans `from` → `to`.
  function placeRod(mesh, from, to) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 1e-6) {
      mesh.visible = false;
      return false;
    }
    mesh.visible = true;
    mesh.position.copy(from).addScaledVector(dir, 0.5);
    mesh.scale.set(1, len, 1);
    mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
    return true;
  }

  // Live ruler overlay for the active transform gesture (move / rotate / scale).
  function update() {
    const object = state.selected[0];
    if (!gesture || !object) {
      rulerGroup.visible = false;
      moveGroup.visible = false;
      rotateGroup.visible = false;
      scaleGroup.visible = false;
      clearMoveGuide();
      return;
    }

    moveGroup.visible = gesture.mode === 'translate';
    rotateGroup.visible = gesture.mode === 'rotate';
    scaleGroup.visible = gesture.mode === 'scale';

    if (gesture.mode === 'translate') {
      updateMoveRuler(object);
      updateMoveGuide();
    } else {
      clearMoveGuide();
      if (gesture.mode === 'rotate') updateRotateRuler(object);
      else if (gesture.mode === 'scale') updateScaleRuler(object);
    }
  }

  // Move: a line from the start point to the current position, with a distance chip.
  function updateMoveRuler(object) {
    const start = gesture.startPos;
    const end = object.position;
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();

    if (len < 0.001) {
      rulerGroup.visible = false;
      return;
    }

    const d = dir.clone().normalize();
    const tickDir = new THREE.Vector3().crossVectors(d, UP);
    if (tickDir.lengthSq() < 1e-6) tickDir.set(1, 0, 0);
    tickDir.normalize();
    const tickLen = 0.4;

    // Ruler rod from start to end.
    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    rulerMesh.position.copy(mid);
    rulerMesh.scale.set(1, len, 1);
    rulerMesh.quaternion.setFromUnitVectors(UP, d);

    // Tick marks: one at each end, plus one per unit along the ruler.
    const steps = [0];
    for (let s = 1; s < len; s += 1) steps.push(s);
    steps.push(len);

    let n = 0;
    for (const s of steps) {
      if (n >= ticks.length) break;
      const p = new THREE.Vector3().addVectors(start, d.clone().multiplyScalar(s));
      const tick = ticks[n];
      tick.visible = true;
      tick.position.copy(p);
      tick.quaternion.setFromUnitVectors(UP, tickDir);
      tick.scale.set(1, tickLen, 1);
      n += 1;
    }
    for (let i = n; i < ticks.length; i++) ticks[i].visible = false;

    // Distance chip, offset to the side + up so it doesn't crowd the object.
    const chip = mid.clone().addScaledVector(tickDir, 0.9).addScaledVector(UP, 0.4);
    rulerSprite.position.copy(chip);
    setChipSize(CHIP_PX_H * worldPerPixel(view.camera, view.camera.position.distanceTo(chip), renderer.domElement.clientHeight));

    drawRulerText(formatLength(len, settings) + ' ' + getUnit(settings));
    rulerGroup.visible = true;
  }

  // Rotate: a 3D arc from the start orientation to the current orientation, with
  // an angle chip. The arc spans the net rotation (axis + angle) of the shape.
  function updateRotateRuler(object) {
    const delta = new THREE.Quaternion()
      .copy(object.quaternion)
      .multiply(gesture.startQuat.clone().invert())
      .normalize();
    const angle = 2 * Math.acos(THREE.MathUtils.clamp(delta.w, -1, 1));

    if (angle < 1e-4) {
      rulerGroup.visible = false;
      return;
    }

    const axis = new THREE.Vector3(delta.x, delta.y, delta.z);
    if (axis.lengthSq() < 1e-6) {
      rulerGroup.visible = false;
      return;
    }
    axis.normalize();

    const box = objectBox(object);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(sphere.radius * 1.15, 0.5);
    const center = sphere.center.clone();

    // Stable reference direction perpendicular to the rotation axis.
    const ref = new THREE.Vector3(1, 0, 0);
    if (Math.abs(axis.dot(ref)) > 0.99) ref.set(0, 1, 0);
    ref.sub(axis.clone().multiplyScalar(axis.dot(ref))).normalize();
    const tangent = new THREE.Vector3().crossVectors(axis, ref);

    // Arc tube spanning the swept angle (rebuild + dispose to avoid leaks).
    const tubularSegments = Math.max(8, Math.round((angle / (Math.PI * 2)) * 64));
    arcMesh.geometry.dispose();
    arcMesh.geometry = new THREE.TorusGeometry(radius, 0.06, 6, tubularSegments, angle);
    arcMesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ref, tangent, axis));
    arcMesh.position.copy(center);
    arcMesh.visible = true;

    // Start / end radius lines make the sweep readable.
    const endDir = new THREE.Vector3().copy(ref).applyAxisAngle(axis, angle);
    placeRod(arcRodStart, center, center.clone().addScaledVector(ref, radius));
    placeRod(arcRodEnd, center, center.clone().addScaledVector(endDir, radius));

    const midDir = new THREE.Vector3().copy(ref).applyAxisAngle(axis, angle / 2);
    const chip = center.clone().addScaledVector(midDir, radius + 0.9).addScaledVector(UP, 0.4);
    rulerSprite.position.copy(chip);
    setChipSize(CHIP_PX_H * worldPerPixel(view.camera, view.camera.position.distanceTo(chip), renderer.domElement.clientHeight));

    drawRulerText(THREE.MathUtils.radToDeg(angle).toFixed(2) + '\u00b0');
    rulerGroup.visible = true;
  }

  // Scale: axis rods from the original size to the current size, plus a factor chip.
  function updateScaleRuler(object) {
    const current = objectBox(object);
    const original = gesture.startBox;
    if (current.isEmpty() || original.isEmpty()) {
      rulerGroup.visible = false;
      return;
    }

    const axes = ['x', 'y', 'z'];
    const anchor = original.min.clone();
    for (let i = 0; i < 3; i++) {
      const a = axes[i];
      const dir = new THREE.Vector3();
      dir[a] = 1;

      placeRod(scaleCurrent[i], anchor, anchor.clone().addScaledVector(dir, current.max[a] - current.min[a]));
      placeRod(scaleOriginal[i], anchor, anchor.clone().addScaledVector(dir, original.max[a] - original.min[a]));
    }

    const size = current.getSize(new THREE.Vector3());
    const unit = getUnit(settings);
    const axis = getGizmoAxis();

    let text;
    if (axis === 'X') text = `Width ${formatLength(size.x, settings)} ${unit}`;
    else if (axis === 'Y') text = `Height ${formatLength(size.y, settings)} ${unit}`;
    else if (axis === 'Z') text = `Depth ${formatLength(size.z, settings)} ${unit}`;
    else {
      // Uniform (center) or plane handles scale more than one axis: show factor(s).
      const s = object.scale;
      const g = gesture.startScale;
      const uniform = Math.abs(s.x - s.y) < 1e-4 && Math.abs(s.y - s.z) < 1e-4;
      if (uniform) {
        const factor = s.x / Math.max(g.x, 1e-6);
        text = (factor * 100).toFixed(0) + '% · ' + factor.toFixed(2) + '\u00d7';
      } else {
        text = `${(s.x / Math.max(g.x, 1e-6)).toFixed(2)}/${(s.y / Math.max(g.y, 1e-6)).toFixed(2)}/${(s.z / Math.max(g.z, 1e-6)).toFixed(2)}×`;
      }
    }

    // Chip to the side so it doesn't overlap the measurement label above.
    const center = current.getCenter(new THREE.Vector3());
    const chip = center.clone().add(new THREE.Vector3((current.max.x - current.min.x) / 2 + 0.9, 0, 0));
    rulerSprite.position.copy(chip);
    setChipSize(CHIP_PX_H * worldPerPixel(view.camera, view.camera.position.distanceTo(chip), renderer.domElement.clientHeight));

    drawRulerText(text);
    rulerGroup.visible = true;
  }
  return { beginFromGizmo, beginTranslate, current, end, update };
}
