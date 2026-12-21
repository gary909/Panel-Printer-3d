import { createViewCube } from "./viewcube.js";
import * as THREE from 'three';
import {
  createRenderer,
  createScene,
  createCamera,
  createLights,
  createGround,
  createControls,
  createTransformControls,
  handleResize,
  applyEnvironment,
  applyLighting,
  HOME_CAMERA_POSITION,
  HOME_TARGET,
} from './scene.js';
import {
  LIGHTING_PRESETS,
  LIGHTING_BRIGHTNESS_STEP,
  LIGHT_DIRECTION_STEP,
  normalizeLightingSettings,
  stepLightingBrightness,
  rotateLightDirection,
} from './lighting.js';
import { SHAPE_FACTORIES, SHAPE_DEFS, rebuildShapeGeometry, bakeScaleIntoParams } from './shapes.js';
import { booleanOperation, combineGroupToMesh, evaluateGeometries } from './booleans.js';
import { createResizeFrame, updateResizeFrame, pickResizeHandle, setHoveredResizeHandle, setResizeFrameInk, showResizeMeasures, hideResizeMeasures, showRotationChip, hideRotationChip } from './resizeFrame.js';
import { cornerPoints, cornerTarget, heightTarget, applyCornerScale, applyHeightScale, resetSnapshots, EDGE_HANDLES, edgeTarget } from './selectionResize.js';
import { createSelectionBounds } from './selectionBounds.js';
import { createRotationHandles, updateRotationHandles, pickRotationHandle, setHoveredRotationHandle, setRotationHandlesInk } from './rotationHandles.js';
import { createLineHandles, updateLineHandles, pickLineHandle, setHoveredLineHandle, setLineHandlesInk, updateLineStart, hideLineStart } from './lineHandles.js';
import { createRuler } from './ruler.js';
import { createPlacementGuide } from './placementGuide.js';
import { createFreshOutlines, writeFreshStencil } from './freshOutline.js';
import { findAddItem } from './addCatalog.js';
import { yawAngle, snapAngle, applyRotation, restoreRotations } from './selectionRotate.js';
import { createInteraction } from './interaction.js';
import { createUI, createSettingsPanel, initTooltips } from './ui.js';
import { createHistory } from './history.js';
import { serializeScene, deserializeScene } from './save.js';
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  loadProjectScene,
  renameProject,
  saveProjectScene,
  flushProjectScene,
  setActiveProjectId,
} from './projects.js';
import { playIntro } from './intro.js';
import { createHome } from './home.js';
import { createSaveAsDialog } from './saveAs.js';
import { createTextDialog } from './textDialog.js';
import { createLicencesDialog } from './licencesDialog.js';
import { createPanelDialog } from './createPanelDialog.js';
import { gridFitForPreset } from './panelPresets.js';
import { createTextMesh, rebuildTextMesh, rebuildTextMeshSync, DEFAULT_TEXT_PARAMS, TEXT_PARAM_SPECS } from './text.js';
import { loadImportedFile } from './importer.js';
import { updateGrid, updateGridLod, gridFamily, controlInk, IMPERIAL_GRID_SIZE } from './grid.js';
import { processImageFile, applyReferenceMaterial } from './reference.js';
import { loadSettings, saveSettings, getUnit, formatLength, SNAP_VALUES, snapLabel, UNIT_VALUES } from './settings.js';
import { CHIP_PX_H, worldPerPixel } from './screenScale.js';

const container = document.getElementById('app');

const renderer = createRenderer(container);
const scene = createScene();
let camera = createCamera(container);
const perspectiveCamera = camera;
let orthoCamera = null;
let isOrtho = false;
const lights = createLights(scene);
const { ground, gridGroup } = createGround(scene);

// The default (home) view is derived from the work-area size in applySettings.
const homeView = { position: HOME_CAMERA_POSITION.clone(), target: HOME_TARGET.clone() };
// The gizmo is what the toolbar's three buttons switch: Move = translate arrows,
// Rotate = rotate rings, Scale = scale arrows ending in squares. Pressing the lit
// button again hides it. The on-object squares and the curved arrows are separate
// handles and stay visible whatever the gizmo is doing.
let gizmoMode = "translate";
let gizmoVisible = false;
let homeApplied = false;
applyEnvironment(renderer, scene);

// Tinkercad-style resize frame drawn around the current selection.
const resizeFrame = createResizeFrame();
scene.add(resizeFrame.group);

// Tinkercad-style rotation arrows: four flat yaw arcs plus one pitch arc on top.
const rotationHandles = createRotationHandles();
scene.add(rotationHandles.group);

// Draggable end points for a selected line marking, plus the start dot shown
// while drawing a new line with the two-click tool.
const lineHandles = createLineHandles();
scene.add(lineHandles.group);
scene.add(lineHandles.drawGroup);

// Optional measuring ruler lying on the work plane (added from the toolbar). It
// owns its own toolbar button and drag handling; it only needs the current snap
// step and a way to hit the floor plane.
const ruler = createRuler({
  getSnap: () => state.snap,
  floorPoint: horizontalPoint,
  onVisibilityChange: () => syncMenuContext(),
});
scene.add(ruler.group);

// Live coordinate guide shown while placing a shape: rulers along the main
// panel's top and left edges plus X/Y readouts linked to the ghost.
const placementGuide = createPlacementGuide();
scene.add(placementGuide.group);

// Newly added shapes and the placement ghost draw as a translucent overlay
// with a thin silhouette outline: over the model, under the frame/gizmo
// overlays (980+). The outline renders one step after its shape; the shape
// writes stencil where it draws, so the hull only shows as the ring around it.
const FRESH_RENDER_ORDER = 900;
const FRESH_OPACITY = 0.5;
const freshOutlines = createFreshOutlines({ scene, renderOrder: FRESH_RENDER_ORDER + 1 });

// Text labels printed flat on the grid (scale with the grid, hide with it).
const GRID_LABEL_W = 6; // base plane width (world units, before grid scaling)
const UNIT_LABEL_FRAC = 0.12; // unit label width as a fraction of the grid width
const TITLE_LABEL_FRAC = 0.2; // "Panel 3D" — bigger

function createGridLabel(text, { fontPx = 44, weight = 'bold', spacing = 0, aspect = 4, stroke = 0 } = {}) {
  const canvasH = 64;
  const canvasW = Math.round(canvasH * aspect);
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;

  const baseW = GRID_LABEL_W;
  const baseH = baseW / aspect;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(baseW, baseH),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  scene.add(mesh);

  const draw = (txt, color = '#4a525c') => {
    const cx = canvasW / 2;
    const cy = canvasH / 2;
    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.fillStyle = color;
    ctx.font = `${weight} ${fontPx}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
    if (stroke > 0) {
      ctx.lineWidth = stroke;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.strokeText(txt, cx, cy);
    }
    ctx.fillText(txt, cx, cy);
    texture.needsUpdate = true;
  };

  draw(text);
  return { mesh, draw, baseW, baseH };
}

const unitLabel = createGridLabel('Unit: mm');
const titleLabel = createGridLabel('Panel 3D', {
  fontPx: 52,
  weight: '900',
  spacing: 2,
  aspect: 5,
  stroke: 3,
});

// Labels sit on the work-plane background, so pick a text colour that stays
// legible whether that background is dark or light.
function gridLabelColor(background) {
  const c = new THREE.Color(background);
  const luma = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return luma > 0.35 ? '#4a525c' : '#c9d2dd';
}

// Lie flat near a corner (cornerX -1 = left / 1 = right, cornerZ 1 = near) at a
// width that's `frac` of the grid, so it scales with the grid.
function layoutGridLabel(label, s, frac, cornerX, cornerZ) {
  const labelW = s.gridWidth * frac;
  const scale = labelW / label.baseW;
  const labelD = label.baseH * scale;
  const inset = 0.5 * scale;
  label.mesh.scale.setScalar(scale);
  label.mesh.position.set(
    cornerX * (s.gridWidth / 2 - labelW / 2 - inset),
    0.03,
    cornerZ * (s.gridLength / 2 - labelD / 2 - inset)
  );
  label.mesh.visible = s.grid;
}

// Ruler overlays: a floating readout chip plus mode-specific 3D guides shown
// while a shape is being moved / rotated / scaled.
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

const controls = createControls(camera, renderer.domElement);
controls.maxPolarAngle = Math.PI - 0.02; // allow the nav cube to reach the bottom face
const transformControls = createTransformControls(camera, renderer.domElement);
scene.add(transformControls.getHelper());
handleResize(renderer, () => camera, container);

// Smooth camera transitions for the view buttons (home / fit / zoom).
let viewTween = null;
function flyTo(pos, tgt, ms = 380, zoom = null, done = null) {
  viewTween = {
    p0: camera.position.clone(),
    t0: controls.target.clone(),
    p1: pos.clone(),
    t1: tgt.clone(),
    s: performance.now(),
    ms,
    z0: camera.zoom,
    z1: zoom === null ? camera.zoom : zoom,
    done,
  };
}
function updateViewTween(now) {
  if (!viewTween) return;
  const v = viewTween;
  const k = Math.min(1, (now - v.s) / v.ms);
  const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  camera.position.lerpVectors(v.p0, v.p1, e);
  controls.target.lerpVectors(v.t0, v.t1, e);
  if (v.z0 !== v.z1) {
    camera.zoom = v.z0 + (v.z1 - v.z0) * e;
    camera.updateProjectionMatrix();
  }
  if (k >= 1) {
    viewTween = null;
    if (v.done) v.done();
  }
}
controls.addEventListener("start", () => { viewTween = null; });

// Zoom in / out buttons (top of the toolbar). factor < 1 moves the camera closer.
function zoomView(factor) {
  if (camera.isOrthographicCamera) {
    const z = Math.max(0.05, Math.min(50, camera.zoom / factor));
    flyTo(camera.position, controls.target, 200, z);
    return;
  }
  const offset = camera.position.clone().sub(controls.target);
  const dist = offset.length() * factor;
  offset.setLength(Math.max(controls.minDistance, Math.min(controls.maxDistance, dist)));
  flyTo(controls.target.clone().add(offset), controls.target, 200);
}
document.getElementById('zoom-in').addEventListener('click', () => zoomView(0.85));
document.getElementById('zoom-out').addEventListener('click', () => zoomView(1 / 0.85));

// Reset the camera to the default ("home") view.
// Frame the whole work area from the default viewing direction.
function computeHomeView(s) {
  const max = Math.max(s.gridWidth, s.gridLength);
  const fov = THREE.MathUtils.degToRad(perspectiveCamera.fov);
  const distance = (max * 0.5 / Math.tan(fov / 2)) * 1.1;
  const dir = HOME_CAMERA_POSITION.clone().sub(HOME_TARGET).normalize();
  homeView.target.set(0, max * 0.02, 0);
  homeView.position.copy(homeView.target).addScaledVector(dir, distance);
}

function resetView() {
  if (camera.isOrthographicCamera) {
    const d = homeView.position.distanceTo(homeView.target);
    const desired = 2 * Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2) * d;
    const z = (orthoCamera.top - orthoCamera.bottom) / desired;
    flyTo(homeView.position, homeView.target, 380, z);
  } else {
    flyTo(homeView.position, homeView.target);
  }
}

document.getElementById('home-view').addEventListener('click', resetView);

// Toggle between perspective and orthographic (flat) views.
const projBtn = document.getElementById("projection-view");

function setActiveCamera(cam) {
  camera = cam;
  controls.object = cam;
  transformControls.camera = cam;
  interaction.setCamera(cam);
  cam.updateProjectionMatrix();
  controls.update();
}

function updateProjectionButton() {
  if (!projBtn) return;
  projBtn.textContent = isOrtho ? "2D" : "3D";
  projBtn.dataset.tip = isOrtho ? "Switch to perspective view" : "Switch to flat (orthographic) view";
  projBtn.classList.toggle("active", isOrtho);
  syncMenuContext();
}

// Return the editor camera to the 3D perspective home pose. Used when opening
// or creating a panel from the launcher: the previous panel may have left the
// editor in its flat 2D orthographic view, and the new panel should still tilt
// up from perspective instead of just panning/zooming in 2D.
function resetToHomePerspective() {
  viewTween = null;
  if (isOrtho) {
    isOrtho = false;
    setActiveCamera(perspectiveCamera);
  }
  perspectiveCamera.zoom = 1;
  perspectiveCamera.position.copy(homeView.position);
  controls.target.copy(homeView.target);
  perspectiveCamera.updateProjectionMatrix();
  controls.update();
  updateProjectionButton();
}

function toggleProjection() {
  viewTween = null;
  const target = controls.target.clone();
  const dir = camera.position.clone().sub(target);
  const dist = dir.length() || 1;
  dir.normalize();
  const aspect = container.clientWidth / container.clientHeight;
  if (!isOrtho) {
    const h = 2 * Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2) * dist;
    orthoCamera = new THREE.OrthographicCamera((-h * aspect) / 2, (h * aspect) / 2, h / 2, -h / 2, perspectiveCamera.near, perspectiveCamera.far);
    orthoCamera.position.copy(target).addScaledVector(dir, dist);
    orthoCamera.zoom = 1;
    isOrtho = true;
    setActiveCamera(orthoCamera);
  } else {
    const hEff = (orthoCamera.top - orthoCamera.bottom) / orthoCamera.zoom;
    const d = (hEff / 2) / Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2);
    perspectiveCamera.position.copy(target).addScaledVector(dir, d);
    isOrtho = false;
    setActiveCamera(perspectiveCamera);
  }
  controls.update();
  updateProjectionButton();
}

projBtn?.addEventListener("click", toggleProjection);

// Drops the selection straight down onto the work plane (y = 0).
const dropBtn = document.getElementById("drop-to-plane");

function updateDropButton() {
  if (dropBtn) dropBtn.disabled = state.selected.length === 0;
}

dropBtn?.addEventListener("click", dropSelection);

// Navigation cube (top-right, left of the inspector).
function viewFromAxis(axis) {
  viewTween = null;
  const target = controls.target.clone();
  const dist = camera.position.distanceTo(target) || 10;
  if (!isOrtho) {
    const h = 2 * Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2) * dist;
    const aspect = container.clientWidth / container.clientHeight;
    orthoCamera = new THREE.OrthographicCamera((-h * aspect) / 2, (h * aspect) / 2, h / 2, -h / 2, perspectiveCamera.near, perspectiveCamera.far);
    orthoCamera.zoom = 1;
    isOrtho = true;
    setActiveCamera(orthoCamera);
    updateProjectionButton();
  }
  const dir = new THREE.Vector3(axis[0], axis[1], axis[2]).normalize();
  const pos = target.clone().addScaledVector(dir, dist);
  flyTo(pos, target, 320, camera.zoom);
}

// ---- 2D plan view -----------------------------------------------------------
// Default view for a panel: flat top-down orthographic. The tiny +Z tilt
// matches the nav cube's TOP face — OrbitControls cannot sit on the exact pole
// and this orientation keeps +X right / -Z up.
const PLAN_VIEW_DIR = new THREE.Vector3(0, 1, 0.02).normalize();
const PLAN_VIEW_MS = 550;
const PLAN_VIEW_PAD = 1.35;

// Top-down camera pose for a box plus the view height needed to fit its
// footprint with padding (aspect aware, independent of thickness).
function planViewPose(box) {
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const aspect = Math.max(0.01, container.clientWidth / container.clientHeight || 1);
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2);
  const needH = Math.max(size.z * PLAN_VIEW_PAD, (size.x * PLAN_VIEW_PAD) / aspect);
  const distance = Math.max(needH / (2 * tanHalf), controls.minDistance);
  const target = centre.clone();
  const position = target.clone().addScaledVector(PLAN_VIEW_DIR, distance);
  return { target, position, needH };
}

// Hands the finished tilt over to the orthographic camera, matching the
// perspective framing so the shift is invisible (at top-down the projection of
// a horizontal plane is a uniform scale, so the two views agree).
function finishPlanView(pose) {
  const distance = Math.max(1e-3, camera.position.distanceTo(controls.target));
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov) / 2);
  const height = Math.max(1e-3, 2 * tanHalf * distance);
  const aspect = Math.max(0.01, container.clientWidth / container.clientHeight || 1);
  orthoCamera = new THREE.OrthographicCamera((-height * aspect) / 2, (height * aspect) / 2, height / 2, -height / 2, perspectiveCamera.near, perspectiveCamera.far);
  orthoCamera.position.copy(camera.position);
  orthoCamera.zoom = Math.min(50, Math.max(0.05, height / pose.needH));
  isOrtho = true;
  setActiveCamera(orthoCamera);
  updateProjectionButton();
}

// Tilt up into the flat 2D view of a panel: in perspective the camera rises to
// top-down and then becomes orthographic; if already orthographic it just
// tilts/frames in that camera.
function enterPanelPlanView(panel) {
  if (!panel) return;
  const box = objectBox(panel);
  if (box.isEmpty()) return;
  const pose = planViewPose(box);
  viewTween = null;
  if (isOrtho) {
    const height = Math.max(1e-3, orthoCamera.top - orthoCamera.bottom);
    const zoom = Math.min(50, Math.max(0.05, height / pose.needH));
    flyTo(pose.position, pose.target, PLAN_VIEW_MS, zoom);
    return;
  }
  flyTo(pose.position, pose.target, PLAN_VIEW_MS, null, () => finishPlanView(pose));
}

const viewCube = createViewCube({
  mount: document.getElementById("viewcube"),
  getCamera: () => camera,
  controls,
  cancelTween: () => { viewTween = null; },
  onFaceView: viewFromAxis,
});

// Settings (loaded from localStorage and applied to the scene).
const settings = loadSettings();
let settingsPanel = null;
applySettings(settings);
const licencesDialog = createLicencesDialog();
settingsPanel = createSettingsPanel({ settings, onUpdate: updateSetting, onOpenLicences: () => licencesDialog.open() });
function isHomeOpen() {
  return document.body.classList.contains('home-open');
}

function isTextEntryFocused() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

// Actions that operate on the editor camera or shapes wait while the launcher
// owns the screen or while a placement ghost is following the pointer.
function canUseSceneMenu() {
  return Boolean(currentProjectId) && !isHomeOpen() && !placement;
}

window.panelPrinter?.menu?.onAction?.((action) => {
  if (action === 'licences') {
    licencesDialog.open();
    return;
  }
  if (action === 'open-settings') {
    settingsPanel.open();
    return;
  }
  if (action === 'open-lighting-settings') {
    settingsPanel.open({ section: 'lighting' });
    return;
  }
  if (action.startsWith('lighting-preset:')) {
    const preset = action.slice('lighting-preset:'.length);
    if (LIGHTING_PRESETS[preset]) updateSetting({ lightingPreset: preset });
    return;
  }
  const lighting = normalizeLightingSettings(settings);
  if (action === 'lighting-brightness:down') {
    updateSetting({ lightingBrightness: stepLightingBrightness(lighting.lightingBrightness, -LIGHTING_BRIGHTNESS_STEP) });
    return;
  }
  if (action === 'lighting-brightness:up') {
    updateSetting({ lightingBrightness: stepLightingBrightness(lighting.lightingBrightness, LIGHTING_BRIGHTNESS_STEP) });
    return;
  }
  if (action === 'lighting-brightness:reset') {
    updateSetting({ lightingBrightness: normalizeLightingSettings({}).lightingBrightness });
    return;
  }
  if (action === 'lighting-direction:left') {
    updateSetting({ lightDirection: rotateLightDirection(lighting.lightDirection, -LIGHT_DIRECTION_STEP) });
    return;
  }
  if (action === 'lighting-direction:right') {
    updateSetting({ lightDirection: rotateLightDirection(lighting.lightDirection, LIGHT_DIRECTION_STEP) });
    return;
  }
  if (action === 'lighting-direction:reset') {
    updateSetting({ lightDirection: normalizeLightingSettings({}).lightDirection });
    return;
  }
  if (action === 'work-background:white') {
    updateSetting({ background: '#ffffff' });
    return;
  }
  if (action === 'work-background:black') {
    updateSetting({ background: '#000000' });
    return;
  }
  if (action === 'work-grid:toggle') {
    updateSetting({ grid: !settings.grid });
    return;
  }
  if (action.startsWith('work-units:')) {
    const unit = action.slice('work-units:'.length);
    if (UNIT_VALUES.includes(unit)) updateSetting({ units: unit });
    return;
  }
  if (action === 'work-background:custom') {
    settingsPanel.open({ section: 'work-area', focus: 'background' });
    syncWorkAreaMenuState();
    return;
  }
  if (action === 'work-grid-size') {
    settingsPanel.open({ section: 'work-area', focus: 'grid-width' });
    syncWorkAreaMenuState();
    return;
  }
  if (action === 'open-work-area-settings') {
    settingsPanel.open({ section: 'work-area' });
    syncWorkAreaMenuState();
    return;
  }
  if (action === 'new-panel') {
    createNewPanel();
    return;
  }
  if (action === 'projects') {
    goHome();
    return;
  }
  if (!currentProjectId || isHomeOpen()) return;
  if (action === 'show-controls') {
    toggleHelpBar();
    return;
  }
  if (action === 'save') {
    saveProjectNow();
    return;
  }
  if (action === 'save-as') {
    openSaveAsDialog();
    return;
  }
  if (action === 'import-model') {
    openImportPicker();
    return;
  }
  if (action === 'export-model') {
    openEditorExportDialog();
    return;
  }
  if (!canUseSceneMenu()) return;
  if (action === 'fit-view') {
    fitView();
    return;
  }
  if (action === 'reset-view') {
    resetView();
    return;
  }
  if (action === 'zoom-in') {
    zoomView(0.85);
    return;
  }
  if (action === 'zoom-out') {
    zoomView(1 / 0.85);
    return;
  }
  if (action === 'toggle-projection') {
    toggleProjection();
    return;
  }
  if (action === 'drop-to-plane') {
    dropSelection();
    return;
  }
  if (action === 'toggle-ruler') {
    ruler.toggle();
    return;
  }
  // Cmd/Ctrl+D/G/Shift+G/Shift+H also reach the scene handler; ignore them
  // while a text field is focused so menu accelerators can't edit shapes.
  if (isTextEntryFocused()) return;
  if (action === 'duplicate') {
    duplicateSelected();
  } else if (action === 'group') {
    groupSelected();
  } else if (action === 'ungroup') {
    ungroupSelected();
  } else if (action === 'toggle-hole') {
    toggleHoleShortcut();
  }
});
syncLightingMenuState();
syncWorkAreaMenuState();

// Help bar toggle (info icon to the right of the settings icon).
const helpBtn = document.getElementById('help-btn');
const helpBar = document.getElementById('help');
const bottomNotices = document.getElementById('bottom-notices');
const cornerButtons = document.getElementById('corner-buttons');

// Filled in by initTooltips() once the tooltip layer exists at the end of setup.
let helpTips = { showAll() {}, hideAll() {} };

// On narrow windows the help pill would sit behind the bottom-left buttons
// (they paint on top of it), so lift it above them. Cleared first every time so
// the measurement is always taken in the un-raised position and can't flap.
function positionHelp() {
  if (!bottomNotices || !cornerButtons) return;
  bottomNotices.classList.remove('raised');
  if (!helpBar || helpBar.hidden) return;
  const pill = helpBar.getBoundingClientRect();
  const buttons = cornerButtons.getBoundingClientRect();
  bottomNotices.classList.toggle('raised', pill.left < buttons.right + 8);
}

function toggleHelpBar() {
  helpBar.hidden = !helpBar.hidden;
  helpBtn.classList.toggle('active', !helpBar.hidden);
  positionHelp();
  // Same button turns every control's tooltip on, so the UI can be read at a glance.
  if (helpBar.hidden) helpTips.hideAll();
  else helpTips.showAll();
}

helpBtn.addEventListener('click', toggleHelpBar);
window.addEventListener('resize', positionHelp);

const state = {
  shapes: [],
  selected: [],
  snap: 1,
};

// Selection bounds are shared by the resize frame, measurement fields and move
// guide. They are invalidated on selection/shape changes and recomputed on demand.
const selectionBoundsCache = createSelectionBounds({ getSelection: () => state.selected });

function invalidateSelectionBounds() {
  selectionBoundsCache.invalidate();
}

function getSelectionBounds() {
  return selectionBoundsCache.get();
}

const history = createHistory();

// Most editing commands share the same completion sequence. Centralising it
// keeps every command consistent: history first, then history UI, then autosave,
// with optional command-specific refreshes.
function commitHistory(command, { refresh = false, measure = false, ruler = false } = {}) {
  if (command) history.push(command);
  updateHistoryUI();
  scheduleSave();
  if (refresh) ui.refresh();
  if (measure) updateMeasure();
  if (ruler) updateRuler();
}

// The drop button starts disabled (markup) and follows the selection state.
updateDropButton();

// "Before" snapshots for continuous inputs (scale slider / color picker) so a
// whole gesture collapses into a single undo step.
let scaleBefore = null;
let colorBefore = null;
let gizmoBefore = null;
let resizeGesture = null;
let nudgeGesture = null;
let gesture = null;
let shiftHeld = false;
let clipboard = null;

let saveTimer = null;
// The project currently open in the editor; autosave targets it. Null while the
// launcher is showing and no panel has been opened yet.
let currentProjectId = null;
// The open project's saved name. The rename field edits a draft that is written
// back through commitProjectName() on Save, Enter, or when leaving the editor.
let projectName = '';

function getMeshes(object) {
  if (object.isMesh) return [object];
  const meshes = [];
  object.traverse((o) => {
    if (o.isMesh) meshes.push(o);
  });
  return meshes;
}

function scheduleSave() {
  // Every persisted edit can also move or rebuild selected geometry, so the
  // shared bounds cache is invalidated before the debounced write.
  invalidateSelectionBounds();
  if (!currentProjectId) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveProjectScene(currentProjectId, state.shapes);
  }, 300);
}

// The export dialog pulls in STL/OBJ/GLTF/3MF/fflate code. Load it the first
// time Export is used so the editor's initial bundle stays focused on editing.
let exporter = null;
let exporterPromise = null;

function loadExporter() {
  if (!exporterPromise) {
    exporterPromise = import('./exporter.js').then(({ createExporter }) => {
      exporter = createExporter({ getState: () => state, getMeshes });
      return exporter;
    }).catch((error) => {
      exporterPromise = null;
      throw error;
    });
  }
  return exporterPromise;
}

async function openExportDialog(options = {}) {
  const instance = await loadExporter();
  instance.open(options);
}

function openEditorExportDialog() {
  if (!canUseSceneMenu()) return;
  openExportDialog();
}

// Which Add-panel item is currently being placed (drives its button highlight,
// including after the list re-renders for a tab change).
let placingAddId = null;

const ui = createUI({
  state,
  settings,
  onAdd: onToolbarAdd,
  onScale,
  onScaleCommit,
  onColor,
  onColorCommit,
  onToggleHole,
  onToggleTransparent,
  onDelete,
  onToggleLock,
  onBoolean,
  onExport: () => openExportDialog(),
  onImport: importModel,
  onReferenceImage,
  onReferenceParam,
  onSnap,
  onSetMode,
  onUndo: performUndo,
  onRedo: performRedo,
  onDuplicate: duplicateSelected,
  onGroup: groupSelected,
  onUngroup: ungroupSelected,
  onParamChange,
  onParamCommit,
  onPlacementParamChange,
  onPlacementParamCommit,
  getPlacementDraft: () => placementInspectorDraft(),
  onAlign: alignSelection,
  onCopy: copySelected,
  onPaste: pasteClipboard,
  onTransformField,
  onToggleMainPanel,
  onToggleAutoSubtractHoles,
  getAddActiveId: () => placingAddId,
});

// Nothing lit at start: the object's own squares and arrows are the default UI.
ui.setGizmoState({ mode: gizmoMode, visible: gizmoVisible });

const interaction = createInteraction({
  renderer,
  camera,
  state,
  onSelectionChange: () => {
    pruneFreshShapes();
    invalidateSelectionBounds();
    ui.refresh();
    syncGizmo();
    updateMeasure();
    updateDropButton();
    syncMenuContext();
  },
  onDelete,
  onSetMode,
  onUndo: performUndo,
  onRedo: performRedo,
  onDuplicate: duplicateSelected,
  onGroup: groupSelected,
  onUngroup: ungroupSelected,
  onSelectAll: selectAll,
  onNudge,
  onNudgeEnd,
  onToggleHoleKey: toggleHoleShortcut,
  onFocus: fitView,
  onZoomIn: () => zoomView(0.85),
  onZoomOut: () => zoomView(1 / 0.85),
  onCopy: copySelected,
  onPaste: pasteClipboard,
  onDrop: dropSelection,
  pickFrameHandle: (raycaster) => {
    const lineHandle = pickLineHandle(lineHandles, raycaster);
    if (lineHandle) return lineHandle;
    if (selectionFrameVisible() === false) return null;
    return pickResizeHandle(resizeFrame, raycaster) ?? pickRotationHandle(rotationHandles, raycaster);
  },
  onFrameHover: frameHandleHover,
  onFrameDragStart: frameDragStart,
  onFrameDragMove: frameDragMove,
  onFrameDragEnd: frameDragEnd,
  onBodyDragStart: beginBodyDrag,
  onBodyDragMove: moveBodyDrag,
  onBodyDragEnd: endBodyDrag,
  pickRulerHandle: ruler.pickHandle,
  onRulerHover: ruler.setHover,
  onRulerDragStart: ruler.dragStart,
  onRulerDragMove: ruler.dragMove,
  onRulerDragEnd: ruler.dragEnd,
  // A shape that was just created is drawn on top, so pressing it should grab it
  // rather than whatever it happens to be sitting inside.
  pickPreferred: () => freshObjects,
  // Placement mode routes pointer presses/clicks to the ghost instead.
  isPlacing: () => placement !== null,
  onPlacementMove: (raycaster, event) => updatePlacementFromEvent(event),
  onPlacementConfirm: confirmPlacement,
  onPlacementCancel: cancelPlacement,
});

transformControls.addEventListener('dragging-changed', (event) => {
  controls.enabled = !event.value;
});

transformControls.addEventListener('objectChange', () => {
  ui.refresh();
  updateMeasure();
  updateRuler();
});

transformControls.addEventListener('mouseDown', () => {
  const obj = transformControls.object;
  if (obj) {
    gizmoBefore = captureTransform(obj);
    gesture = {
      mode: transformControls.mode,
      startPos: obj.position.clone(),
      startQuat: obj.quaternion.clone(),
      startScale: obj.scale.clone(),
      startBox: objectBox(obj).clone(),
      startParams: editableMesh(obj) ? { ...obj.userData.params } : null,
    };
    updateRuler();
  }
});

transformControls.addEventListener('mouseUp', () => {
  const obj = transformControls.object;
  if (obj && gizmoBefore) {
    const after = captureTransform(obj);
    const transformed = !transformsEqual(gizmoBefore, after);

    // On a scale gesture, fold the gizmo scale into the shape's dimensions so the
    // inspector Width/Height/Depth stay in sync, then reset the scale to 1×.
    if (transformed && gesture && gesture.mode === 'scale' && gesture.startParams && bakeScaleIntoParams(obj)) {
      commitHistory(
        commandScaleBake(
          obj,
          { params: gesture.startParams, transform: gizmoBefore },
          { params: { ...obj.userData.params }, transform: captureTransform(obj) }
        ),
        { refresh: true, measure: true, ruler: true },
      );
      gizmoBefore = null;
      gesture = null;
      return;
    }

    if (transformed) {
      commitHistory(commandTransform(obj, gizmoBefore, after));
    }
  }
  gizmoBefore = null;
  gesture = null;
  updateMeasure();
  updateRuler();
});

// ---- shape management -------------------------------------------------------

function commitShape(mesh, options = {}) {
  if (options.mainPanel) mesh.userData.mainPanel = true;
  if (options.hole) {
    mesh.userData.solid = false;
    applyAppearance(mesh);
  }
  scene.add(mesh);
  state.shapes.push(mesh);
  applyOnTopGhosts();
  // Continuous line drawing keeps the placement session alive and selection
  // empty until Esc, so committed segments don't flash handles/gizmo mid-chain.
  if (options.select !== false) interaction.setSelected([mesh]);
  else ui.refresh();
  markFreshShapes([mesh]);
  commitHistory(commandAdd(mesh));
  return mesh;
}

function addShape(type, params, options) {
  if (type === 'text') {
    openTextDialog();
    return null;
  }
  return commitShape(SHAPE_FACTORIES[type](params), options);
}

function openTextDialog() {
  textDialog.open(DEFAULT_TEXT_PARAMS.text);
}

let textCreationPending = false;

async function addTextShape(text, options = {}) {
  const value = String(text || '').trim();
  if (!value || textCreationPending) return;
  const orientation = options.orientation === 'upright' ? 'upright' : 'flat';
  const params = { ...DEFAULT_TEXT_PARAMS, orientation };
  textCreationPending = true;
  try {
    const mesh = await createTextMesh(value, params);
    beginPlacement(mesh, 'text', params, true, { liftToPanel: true, itemId: 'text' });
  } finally {
    textCreationPending = false;
  }
}

// ---- shape placement (Tinkercad-style) --------------------------------------
// Clicking a shape in the palette starts placement mode: a translucent ghost
// follows the pointer across the work plane and the next click drops the real
// shape there. The ghost lives outside `state.shapes`, so selection, booleans,
// exports and saves never see it.
let placement = null;
const placementRaycaster = new THREE.Raycaster();
const placementPointer = new THREE.Vector2();

// The Add list re-renders when its tab changes, so the active button is found
// live by its catalogue id (ui.js also re-applies this state when rendering).
function setPlacingButton(itemId) {
  placingAddId = itemId;
  document.querySelectorAll('#toolbar .shape').forEach((btn) => {
    const active = itemId !== null && btn.dataset.addId === itemId;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-pressed', 'true');
    else btn.removeAttribute('aria-pressed');
  });
}

// Placeable markings with pre-add inspector controls. Line length comes from
// the clicked endpoints, so only its stroke width and height are shown.
const PLACEMENT_INSPECTOR_TYPES = new Set(['markingLine', 'markingSection']);
const PLACEMENT_HIDDEN_PARAMS = { markingLine: ['length'] };

function placementInspectorSpecs(type) {
  if (!PLACEMENT_INSPECTOR_TYPES.has(type)) return null;
  const def = SHAPE_DEFS[type];
  if (!def) return null;
  const hidden = PLACEMENT_HIDDEN_PARAMS[type] || [];
  return def.params.filter((spec) => !hidden.includes(spec.key));
}

function coercePlacementParam(spec, value) {
  if (spec.type === 'select') {
    const found = (spec.options || []).find((option) => String(option.value) === String(value));
    return found ? found.value : null;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  let next = number;
  if (Number.isFinite(spec.min)) next = Math.max(spec.min, next);
  if (Number.isFinite(spec.max)) next = Math.min(spec.max, next);
  return Math.round(next * 1e6) / 1e6;
}

function sanitizePlacementParams(type, candidate, base = {}) {
  const next = { ...(base || {}) };
  const specs = placementInspectorSpecs(type);
  if (!specs || !candidate || typeof candidate !== 'object') return next;
  specs.forEach((spec) => {
    const value = coercePlacementParam(spec, candidate[spec.key]);
    if (value !== null) next[spec.key] = value;
  });
  return next;
}

function placementInspectorDraft() {
  if (!placement) return null;
  const specs = placementInspectorSpecs(placement.type);
  if (!specs) return null;
  const def = SHAPE_DEFS[placement.type];
  return {
    shapeType: placement.type,
    label: (def && def.label) || placement.type,
    params: placement.params,
    hiddenKeys: PLACEMENT_HIDDEN_PARAMS[placement.type] || [],
  };
}

function toolParamsForItem(item) {
  const base = { ...(item.params || {}) };
  const specs = placementInspectorSpecs(item.shapeType);
  if (!specs) return base;
  const stored = settings.toolParams && typeof settings.toolParams === 'object' ? settings.toolParams[item.id] : null;
  return sanitizePlacementParams(item.shapeType, stored, base);
}

function rememberPlacementParams() {
  if (!placement) return;
  const specs = placementInspectorSpecs(placement.type);
  if (!specs) return;
  const stored = {};
  specs.forEach((spec) => {
    if (placement.params[spec.key] !== undefined) stored[spec.key] = placement.params[spec.key];
  });
  const all = settings.toolParams && typeof settings.toolParams === 'object' ? settings.toolParams : {};
  settings.toolParams = { ...all, [placement.itemId]: stored };
  saveSettings(settings);
}

function refreshPlacementGhostGeometry() {
  if (!placement) return;
  rebuildShapeGeometry(placement.ghost, placement.params);
  if (placement.lineDraw) {
    placement.lineDraw.baseLength = Math.max(0.5, Number(placement.params.length) || placement.lineDraw.baseLength || 40);
  }
  if (placement.inside && placement.pointer) repositionPlacementGhost();
}

function onPlacementParamChange(params) {
  if (!placement) return;
  const specs = placementInspectorSpecs(placement.type);
  if (!specs) return;
  const next = sanitizePlacementParams(placement.type, params, placement.params);
  const changed = specs.some((spec) => next[spec.key] !== placement.params[spec.key]);
  if (!changed) return;
  placement.params = next;
  refreshPlacementGhostGeometry();
  rememberPlacementParams();
}

function onPlacementParamCommit() {
  rememberPlacementParams();
}

// Temporarily swap the ghost's materials for the see-through "fresh shape" look
// the editor already uses, keeping the originals so the mesh can be restored
// (text reuses its ghost as the committed shape).
function paintPlacementGhost(ghost, originals) {
  ghost.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const original = mesh.material;
    const preview = Array.isArray(original) ? original.map((m) => m.clone()) : original.clone();
    (Array.isArray(preview) ? preview : [preview]).forEach((mat) => {
      mat.transparent = true;
      mat.opacity = Math.min(FRESH_OPACITY, typeof mat.opacity === 'number' ? mat.opacity : 1);
      mat.depthTest = false; // stay visible over existing shapes
      mat.depthWrite = false;
      writeFreshStencil(mat); // the outline hull skips the shape's silhouette
      mat.needsUpdate = true;
    });
    originals.set(mesh, {
      material: original,
      castShadow: mesh.castShadow,
      receiveShadow: mesh.receiveShadow,
      renderOrder: mesh.renderOrder,
    });
    mesh.material = preview;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = FRESH_RENDER_ORDER;
    freshOutlines.attach(mesh);
  });
}

function restorePlacementGhost(ghost, originals) {
  originals.forEach((saved, mesh) => {
    const preview = mesh.material;
    (Array.isArray(preview) ? preview : [preview]).forEach((m) => m.dispose());
    mesh.material = saved.material;
    mesh.castShadow = saved.castShadow;
    mesh.receiveShadow = saved.receiveShadow;
    mesh.renderOrder = saved.renderOrder;
    freshOutlines.detach(mesh);
  });
  originals.clear();
}

// Frees a mesh's own geometry and materials (a ghost that is not committed).
function disposeMeshResources(object) {
  object.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((m) => m.dispose());
    else if (material) material.dispose();
  });
}

function beginPlacement(mesh, type, params, reuseGhost, options = {}) {
  cancelPlacement();
  interaction.setSelected([]);
  if (options.hole) {
    // Show the cutter look (red, translucent) on the ghost too.
    mesh.userData.solid = false;
    applyAppearance(mesh);
  }
  const originals = new Map();
  paintPlacementGhost(mesh, originals);
  mesh.visible = false;
  scene.add(mesh);
  placement = {
    type,
    params,
    ghost: mesh,
    originals,
    reuseGhost,
    hole: options.hole === true,
    autoSubtract: options.autoSubtract === true,
    liftToPanel: options.liftToPanel === true,
    itemId: options.itemId ?? type,
    // Factories rest their geometry on y = 0 by offsetting the mesh itself;
    // keep that offset so placement doesn't sink the shape into the work plane.
    groundOffset: mesh.position.y,
    baseY: 0,
    pointer: null,
    inside: false,
    positioned: false,
  };
  renderer.domElement.style.cursor = 'crosshair';
  setPlacingButton(placement.itemId);
  ui.refresh();
  syncMenuContext();
}

function beginShapePlacement(type, params, options = {}) {
  beginPlacement(SHAPE_FACTORIES[type](params), type, params, false, options);
}

// Hole cutters sit on the work plane and are made taller than the main panel so
// they pass clean through it; the height stays editable in the inspector.
function holeDepthForPanel() {
  const panel = findMainPanel();
  if (!panel) return { h: 10 };
  const box = objectBox(panel);
  if (box.isEmpty()) return { h: 10 };
  return { h: Math.ceil(Math.max(1, box.max.y - box.min.y) + 4) };
}

// Markings (and text) sit just above the main panel's top face.
function panelTopLift() {
  const panel = findMainPanel();
  if (!panel) return 0;
  const box = objectBox(panel);
  if (box.isEmpty()) return 0;
  return box.max.y + 0.01;
}

// ---- line marking drawing & endpoints ---------------------------------------
// Lines are local-X bars centred on their mesh origin. Clicking points chains
// segments from the latest endpoint until Esc; Shift constrains the preview to
// 15-degree steps.

const MIN_LINE_LENGTH = 0.5;
const LINE_SNAP_DEG = 15;
const LINE_SNAP_RAD = THREE.MathUtils.degToRad(LINE_SNAP_DEG);
let lineDrag = null;

function isLineHandle(id) {
  return id === 'line-start' || id === 'line-end';
}

function isLineMarking(object) {
  return Boolean(object && object.isMesh && object.userData && object.userData.shapeType === 'markingLine');
}

function selectedLineMarking() {
  if (state.selected.length !== 1) return null;
  const object = state.selected[0];
  return isLineMarking(object) ? object : null;
}

function lineYawFromDelta(dx, dz) {
  // Local +X maps to world (cos yaw, 0, -sin yaw).
  return Math.atan2(-dz, dx);
}

function lineEndpoints(mesh) {
  const length = Number(mesh.userData.params && mesh.userData.params.length) || 1;
  mesh.updateMatrixWorld(true);
  const half = Math.max(MIN_LINE_LENGTH, length) / 2;
  return {
    start: new THREE.Vector3(-half, 0, 0).applyMatrix4(mesh.matrixWorld),
    end: new THREE.Vector3(half, 0, 0).applyMatrix4(mesh.matrixWorld),
  };
}

function snapLineValue(value, step) {
  return step > 0 ? Math.round(value / step) * step : value;
}

function clampLinePoint(point) {
  const halfW = Math.max(1, settings.gridWidth || 200) / 2;
  const halfL = Math.max(1, settings.gridLength || 200) / 2;
  return {
    x: Math.max(-halfW, Math.min(halfW, point.x)),
    z: Math.max(-halfL, Math.min(halfL, point.z)),
  };
}

function constrainLineEndpoint(start, raw, { shift = false, step = 0 } = {}) {
  const rawDx = raw.x - start.x;
  const rawDz = raw.z - start.z;
  let x;
  let z;
  if (shift) {
    const dist = Math.hypot(rawDx, rawDz);
    if (dist < 1e-9) return { x: start.x, z: start.z, length: 0 };
    const angle = Math.atan2(rawDz, rawDx);
    const turns = Math.round(angle / LINE_SNAP_RAD);
    const snapped = turns * LINE_SNAP_RAD;
    const ux = Math.cos(snapped);
    const uz = Math.sin(snapped);
    const along = rawDx * ux + rawDz * uz;
    const distance = Math.max(0, along);
    const norm = ((turns % 24) + 24) % 24;
    if (norm % 6 === 0) {
      // Axis-aligned: snap the coordinate along that axis to the grid step.
      const d = step > 0 ? Math.round(distance / step) * step : distance;
      const signX = Math.round(ux);
      const signZ = Math.round(uz);
      x = start.x + signX * d;
      z = start.z + signZ * d;
    } else if (norm % 6 === 3) {
      // 45-degree diagonals keep equal snapped X/Z components.
      const comp = step > 0 ? Math.round((distance * Math.SQRT1_2) / step) * step : distance * Math.SQRT1_2;
      x = start.x + (ux >= 0 ? 1 : -1) * comp;
      z = start.z + (uz >= 0 ? 1 : -1) * comp;
    } else {
      // Other 15-degree directions keep the exact angle and snap distance
      // along that ray to the current grid step.
      const d = step > 0 ? Math.round(distance / step) * step : distance;
      x = start.x + ux * d;
      z = start.z + uz * d;
    }
  } else {
    x = snapLineValue(raw.x, step);
    z = snapLineValue(raw.z, step);
  }
  const clamped = clampLinePoint({ x, z });
  return {
    x: clamped.x,
    z: clamped.z,
    length: Math.hypot(clamped.x - start.x, clamped.z - start.z),
  };
}

function updateLineDrawStart(point, baseY) {
  updateLineStart(lineHandles, {
    point: new THREE.Vector3(point.x, baseY, point.z),
    camera,
    viewportHeight: renderer.domElement.clientHeight,
    visible: true,
  });
}

function beginLineDraw(item, inputParams = null) {
  const params = { ...(inputParams || toolParamsForItem(item)) };
  beginPlacement(SHAPE_FACTORIES.markingLine(params), 'markingLine', params, false, {
    liftToPanel: true,
    itemId: item.id,
  });
  placement.lineDraw = {
    start: null,
    end: null,
    point: null,
    baseLength: Math.max(0.5, Number(params.length) || 40),
    meshes: [],
  };
  hideLineStart(lineHandles);
  updateLineHint();
}

// Add-panel item handler (catalogue in addCatalog.js): shapes go on the work
// plane, holes arrive as red cutters sized through the panel, markings/text
// sit on the panel's top face. Panel dialog and template flows add directly.
function onToolbarAdd(itemId) {
  const item = findAddItem(itemId);
  if (!item) return;
  if (item.kind === 'text') {
    openTextDialog();
    return;
  }
  if (item.kind === 'hole') {
    const params = { ...item.params, ...holeDepthForPanel() };
    beginShapePlacement(item.shapeType, params, {
      hole: true,
      autoSubtract: settings.autoSubtractHoles !== false,
      itemId: item.id,
    });
    return;
  }
  if (item.kind === 'marking') {
    const params = toolParamsForItem(item);
    if (item.drawLine === true) {
      beginLineDraw(item, params);
      return;
    }
    beginShapePlacement(item.shapeType, params, { liftToPanel: true, itemId: item.id });
    return;
  }
  beginShapePlacement(item.shapeType || item.id, item.params ? { ...item.params } : undefined, { itemId: item.id });
}

function repositionPlacementGhost() {
  if (!placement || !placement.inside || !placement.pointer) return;
  placementRaycaster.setFromCamera(placementPointer.set(placement.pointer.x, placement.pointer.y), camera);
  const point = horizontalPoint(placementRaycaster, 0);
  if (!point) return;
  const step = state.snap;
  const snap = (value) => (step > 0 ? Math.round(value / step) * step : value);
  const halfW = Math.max(1, settings.gridWidth || 200) / 2;
  const halfL = Math.max(1, settings.gridLength || 200) / 2;
  const x = Math.max(-halfW, Math.min(halfW, snap(point.x)));
  const z = Math.max(-halfL, Math.min(halfL, snap(point.z)));
  // Lift the grounded shape's base: 0 on the work plane, panel top for markings.
  const baseY = placement.liftToPanel ? panelTopLift() : 0;
  placement.baseY = baseY;
  if (placement.lineDraw) {
    const ld = placement.lineDraw;
    if (!ld.start) {
      ld.point = { x, z };
      placement.ghost.visible = false;
      hideLineStart(lineHandles);
      placement.positioned = true;
      showCoordinateGuide(x, z, 'placement');
      return;
    }
    const shift = shiftHeld || placement.shiftKey === true;
    const end = constrainLineEndpoint(ld.start, { x: point.x, z: point.z }, { shift, step });
    ld.end = end && end.length >= MIN_LINE_LENGTH ? end : null;
    if (ld.end) {
      const dx = ld.end.x - ld.start.x;
      const dz = ld.end.z - ld.start.z;
      const length = Math.hypot(dx, dz);
      placement.ghost.visible = true;
      placement.ghost.position.set(
        (ld.start.x + ld.end.x) / 2,
        placement.groundOffset + baseY,
        (ld.start.z + ld.end.z) / 2
      );
      placement.ghost.rotation.set(0, lineYawFromDelta(dx, dz), 0);
      placement.ghost.scale.set(length / ld.baseLength, 1, 1);
      showCoordinateGuide(ld.end.x, ld.end.z, 'placement');
    } else {
      placement.ghost.visible = false;
      showCoordinateGuide(ld.start.x, ld.start.z, 'placement');
    }
    updateLineDrawStart(ld.start, baseY);
    placement.positioned = true;
    return;
  }
  placement.ghost.position.set(x, placement.groundOffset + baseY, z);
  placement.ghost.visible = true;
  placement.positioned = true;
  showCoordinateGuide(x, z, 'placement');
}

// Coordinate rulers anchored at the main panel's top-left corner, measured to
// (x, z). `source` records what is driving the guide ('placement' or 'move') so
// ending one never hides the other.
let coordinateGuideSource = null;

function showCoordinateGuide(x, z, source) {
  const panel = findMainPanel();
  if (!panel) {
    hideCoordinateGuide();
    return;
  }
  coordinateGuideSource = source;
  placementGuide.update({
    panelBox: objectBox(panel),
    ghostX: x,
    ghostZ: z,
    camera,
    viewportWidth: renderer.domElement.clientWidth,
    viewportHeight: renderer.domElement.clientHeight,
    settings,
  });
}

function hideCoordinateGuide() {
  coordinateGuideSource = null;
  placementGuide.hide();
}

// Hides the guide only if it is currently driven by a move gesture, so a
// placement guide in progress is never touched.
function clearMoveCoordinateGuide() {
  if (coordinateGuideSource !== 'move') return;
  hideCoordinateGuide();
}

// Shows the guide for the selection being moved (drag, gizmo, nudge, or typed
// position): the measured point is the selection's centre. Moving the main
// panel itself (or anything containing it) is skipped — it would only ever
// measure the panel against its own corner.
function updateMoveCoordinateGuide() {
  if (!state.selected.length) {
    clearMoveCoordinateGuide();
    return;
  }
  const panel = findMainPanel();
  if (!panel || state.selected.some((object) => hasMainPanelFlag(object))) {
    clearMoveCoordinateGuide();
    return;
  }
  const box = getSelectionBounds();
  if (box.isEmpty()) {
    clearMoveCoordinateGuide();
    return;
  }
  const centre = box.getCenter(new THREE.Vector3());
  showCoordinateGuide(centre.x, centre.z, 'move');
}

function updatePlacementFromEvent(event) {
  if (!placement) return;
  placement.shiftKey = event.shiftKey === true;
  const rect = renderer.domElement.getBoundingClientRect();
  const inside =
    rect.width > 0 &&
    rect.height > 0 &&
    event.clientX >= rect.left &&
    event.clientX <= rect.right &&
    event.clientY >= rect.top &&
    event.clientY <= rect.bottom;
  placement.inside = inside;
  if (!inside) {
    placement.ghost.visible = false;
    if (placement.lineDraw) hideLineStart(lineHandles);
    hideCoordinateGuide();
    return;
  }
  placement.pointer = {
    x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
    y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
  };
  repositionPlacementGhost();
}

function confirmLinePlacement() {
  if (!placement || !placement.lineDraw) return;
  const ld = placement.lineDraw;
  if (!ld.start) {
    if (!placement.positioned || !ld.point) return;
    ld.start = { ...ld.point };
    ld.end = null;
    placement.ghost.visible = false;
    updateLineDrawStart(ld.start, placement.baseY || 0);
    updateLineHint();
    return;
  }
  const end = ld.end;
  if (!end) return;
  const dx = end.x - ld.start.x;
  const dz = end.z - ld.start.z;
  const length = Math.hypot(dx, dz);
  if (length < MIN_LINE_LENGTH) return;
  const { params, baseY } = placement;
  const start = { ...ld.start };
  const mesh = SHAPE_FACTORIES.markingLine({ ...params, length });
  mesh.position.set((start.x + end.x) / 2, mesh.position.y + baseY, (start.z + end.z) / 2);
  mesh.rotation.y = lineYawFromDelta(dx, dz);
  commitShape(mesh, { select: false });
  // Chain the next segment from this endpoint and keep the ghost/tool active.
  ld.meshes.push(mesh);
  const nextStart = { x: end.x, z: end.z };
  ld.start = nextStart;
  ld.end = null;
  ld.point = null;
  placement.ghost.visible = false;
  updateLineDrawStart(nextStart, baseY);
  showCoordinateGuide(nextStart.x, nextStart.z, 'placement');
  updateLineHint();
}

function confirmPlacement(event) {
  if (!placement) return;
  if (placement.lineDraw) {
    if (event) updatePlacementFromEvent(event);
    confirmLinePlacement();
    return;
  }
  if (placement.positioned === false) return;
  const { type, params, ghost, originals, reuseGhost, hole, autoSubtract, baseY } = placement;
  const position = ghost.position.clone();
  placement = null;
  ui.refresh();
  scene.remove(ghost);
  restorePlacementGhost(ghost, originals);
  renderer.domElement.style.cursor = '';
  setPlacingButton(null);
  hideCoordinateGuide();
  let mesh = ghost;
  if (reuseGhost) {
    mesh.visible = true;
    mesh.position.copy(position);
  } else {
    disposeMeshResources(ghost);
    mesh = SHAPE_FACTORIES[type](params);
    // Factories ground the mesh with their own position.y, so add the placement
    // base height (0 on the work plane, panel top + epsilon for lifted items).
    mesh.position.set(position.x, mesh.position.y + baseY, position.z);
  }
  if (hole && autoSubtract) {
    const target = autoHoleTarget(mesh);
    if (target && autoSubtractShape(target, mesh)) {
      syncMenuContext();
      return;
    }
  }
  commitShape(mesh, { hole });
  syncMenuContext();
}

function cancelPlacement() {
  if (!placement) return;
  const { ghost, originals, lineDraw } = placement;
  placement = null;
  updateLineHint();
  scene.remove(ghost);
  restorePlacementGhost(ghost, originals);
  disposeMeshResources(ghost);
  renderer.domElement.style.cursor = '';
  setPlacingButton(null);
  hideLineStart(lineHandles);
  hideCoordinateGuide();
  // Finishing a line chain leaves the last completed segment selected, ready
  // for endpoint editing. Other placement cancellations clear selection next.
  const last = lineDraw && lineDraw.meshes.length ? lineDraw.meshes[lineDraw.meshes.length - 1] : null;
  if (last && state.shapes.includes(last)) interaction.setSelected([last]);
  ui.refresh();
  syncMenuContext();
}

renderer.domElement.addEventListener('pointerleave', () => {
  if (!placement) return;
  placement.inside = false;
  placement.ghost.visible = false;
  if (placement.lineDraw) hideLineStart(lineHandles);
  hideCoordinateGuide();
});

// ---- main panel -------------------------------------------------------------
// One object per project can be flagged as the main panel: the reference the
// placement coordinate guide measures from. The flag lives on the actual object
// (even inside a group) and is persisted with the scene.

function hasMainPanelFlag(object) {
  let found = false;
  object.traverse((node) => {
    if (node.userData && node.userData.mainPanel === true) found = true;
  });
  return found;
}

function findMainPanel() {
  let found = null;
  const visit = (object) => {
    if (found || !object) return;
    if (object.userData && object.userData.mainPanel === true) {
      found = object;
      return;
    }
    if (object.children) object.children.forEach(visit);
  };
  state.shapes.forEach(visit);
  return found;
}

function clearMainPanelFlags(object) {
  object.traverse((node) => {
    if (node.userData && node.userData.mainPanel) delete node.userData.mainPanel;
  });
}

// Checking sets the flag on `target` and clears every other object (including
// descendants of a group); unchecking only clears the target.
function applyMainPanelFlag(target, enabled) {
  const visit = (node) => {
    if (node.userData) {
      if (node === target) {
        if (enabled) node.userData.mainPanel = true;
        else delete node.userData.mainPanel;
      } else if (enabled && node.userData.mainPanel) {
        delete node.userData.mainPanel;
      }
    }
    if (node.children) node.children.forEach(visit);
  };
  state.shapes.forEach(visit);
}

function onToggleMainPanel(enabled) {
  if (lockedSelection()) return;
  if (state.selected.length !== 1) return;
  const target = state.selected[0];
  if (target.userData.referenceImage === true) return;
  const before = [];
  const snapshot = (node) => {
    if (node.userData) before.push([node, node.userData.mainPanel === true]);
    if (node.children) node.children.forEach(snapshot);
  };
  state.shapes.forEach(snapshot);
  applyMainPanelFlag(target, enabled);
  history.push({
    undo: () => {
      before.forEach(([node, had]) => {
        if (!node.userData) return;
        if (had) node.userData.mainPanel = true;
        else delete node.userData.mainPanel;
      });
    },
    redo: () => applyMainPanelFlag(target, enabled),
  });
  ui.refresh();
  scheduleSave();
}

async function importModel(file) {
  try {
    const wrapper = await loadImportedFile(file);
    scene.add(wrapper);
    state.shapes.push(wrapper);
    interaction.setSelected([wrapper]);
    markFreshShapes([wrapper]);
    history.push(commandAdd(wrapper));
    updateHistoryUI();
    frameObjects([wrapper]);
    scheduleSave();
  } catch (error) {
    console.error('Import failed:', error);
    alert(error.message || 'Could not import that file.');
  }
}

function removeShape(object) {
  // Restore a still-fresh shape before its materials are disposed.
  if (freshObjects.includes(object)) clearFreshShapes();
  if (transformControls.object === object) transformControls.detach();
  scene.remove(object);
  state.shapes = state.shapes.filter((o) => o !== object);
  getMeshes(object).forEach((m) => {
    m.geometry.dispose();
    m.material.dispose();
  });
  applyOnTopGhosts();
}

function applyAppearance(mesh) {
  const mat = mesh.material;
  const wasTransparent = mat.transparent;

  if (mesh.userData._prevColor == null) {
    mesh.userData._prevColor = mat.color.getHex();
  }

  const isHole = mesh.userData.solid === false;
  const seeThrough = mesh.userData.transparent === true;

  if (isHole) {
    mat.transparent = true;
    mat.opacity = 0.35;
    mat.depthWrite = false;
    mat.color.set(0xd64545);
  } else if (seeThrough) {
    mat.transparent = true;
    mat.opacity = 0.3;
    mat.depthWrite = false;
    mat.color.set(mesh.userData._prevColor);
  } else {
    mat.transparent = false;
    mat.opacity = 1;
    mat.depthWrite = true;
    mat.color.set(mesh.userData._prevColor);
  }

  // Changing `transparent` on a material that has already rendered needs a
  // program refresh — otherwise the toggle only takes effect on the next reload.
  if (mat.transparent !== wasTransparent) mat.needsUpdate = true;

  // A brand-new shape keeps its on-top look while its colour or state changes.
  if (freshMeshes.has(mesh)) paintFreshMesh(mesh);
}

function setHole(mesh, isHole) {
  mesh.userData.solid = !isHole;
  applyAppearance(mesh);
}

// ---- gizmo -------------------------------------------------------------------

// ---- object lock ------------------------------------------------------------

// A locked object cannot be transformed, edited or deleted until it is unlocked.
function lockedSelection() {
  return state.selected.some((object) => object.userData && object.userData.locked === true);
}

function applyLock(objects, locked) {
  objects.forEach((object) => {
    object.userData.locked = locked;
  });
  syncGizmo();
  ui.refresh();
  scheduleSave();
  syncMenuContext();
}

function onToggleLock() {
  const objects = [...state.selected];
  if (objects.length === 0) return;
  const wasLocked = objects.every((object) => object.userData.locked === true);
  const next = wasLocked === false;
  const undo = () => applyLock(objects, wasLocked);
  const redo = () => applyLock(objects, next);
  redo();
  history.push({ undo, redo });
  updateHistoryUI();
}

// ---- bottom rotate tip ---------------------------------------------------------
// Fades up while one of the curved arrows is being dragged (or while the rotate
// gizmo is lit) and fades back down on release.
const rotateHint = document.getElementById("rotate-hint");
const lineHint = document.getElementById("line-hint");
let rotateDragActive = false;

const LINE_HINT_TEXT = {
  start: 'Click a start point · <strong>Shift</strong> snaps 15° · <strong>Esc</strong> cancels',
  finish: 'Click to add line segments · <strong>Shift</strong> snaps 15° · <strong>Esc</strong> finishes',
  drag: 'Hold <strong>Shift</strong> to snap the endpoint to 15°',
};

// Update the line-tool tip from the draw/endpoint-drag state.
function updateLineHint() {
  if (!lineHint) return;
  let mode = null;
  if (placement && placement.lineDraw) mode = placement.lineDraw.start ? 'finish' : 'start';
  else if (lineDrag) mode = 'drag';
  lineHint.classList.toggle('show', mode !== null);
  if (mode !== null && lineHint.dataset.mode !== mode) {
    lineHint.dataset.mode = mode;
    lineHint.innerHTML = LINE_HINT_TEXT[mode];
  }
  if (mode === null) delete lineHint.dataset.mode;
}

function updateRotateHint() {
  if (!rotateHint) return;
  const gizmoRotating = gizmoVisible === true && gizmoMode === "rotate" && state.selected.length > 0;
  rotateHint.classList.toggle("show", rotateDragActive || gizmoRotating);
}

function syncGizmo() {
  const target = state.selected[0] ?? null;
  // All three modes use the gizmo, including scale (its arms end in squares).
  if (gizmoVisible && target && target.userData.locked !== true) {
    if (transformControls.mode !== gizmoMode) transformControls.setMode(gizmoMode);
    if (transformControls.object !== target) transformControls.attach(target);
  } else {
    transformControls.detach();
  }
  updateRotateHint();
}

function onSetMode(mode) {
  if (frameDrag || transformControls.dragging) return; // never switch mid-drag
  // Same button twice hides the gizmo; any other button switches its function on.
  if (gizmoVisible && gizmoMode === mode) {
    gizmoVisible = false;
  } else {
    gizmoMode = mode;
    gizmoVisible = true;
  }
  syncGizmo();
  ui.setGizmoState({ mode: gizmoMode, visible: gizmoVisible });
  updateRotationSnap();
}

// Rotation snapping for the gizmo: free by default, 15deg steps while Shift is held.
// The on-object arrows read `shiftHeld` directly in frameDragMove.
const ROTATION_SNAP_DEG = 15;
const PITCH_DEG_PER_PX = 0.75; // vertical drag of the tilt arrow
const ROLL_DEG_PER_PX = 0.75; // horizontal drag of the roll arrow

function updateRotationSnap() {
  const snapping = shiftHeld && transformControls.mode === 'rotate';
  transformControls.setRotationSnap(snapping ? THREE.MathUtils.degToRad(ROTATION_SNAP_DEG) : null);
}

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Shift' || shiftHeld) return;
  shiftHeld = true;
  updateRotationSnap();
});

window.addEventListener('keyup', (event) => {
  if (event.key !== 'Shift') return;
  shiftHeld = false;
  updateRotationSnap();
});

// ---- history & commands -----------------------------------------------------

function captureTransform(mesh) {
  return {
    position: mesh.position.clone(),
    quaternion: mesh.quaternion.clone(),
    scale: mesh.scale.clone(),
  };
}

function applyTransform(mesh, t) {
  mesh.position.copy(t.position);
  mesh.quaternion.copy(t.quaternion);
  mesh.scale.copy(t.scale);
  mesh.rotation.setFromQuaternion(mesh.quaternion);
}

function transformsEqual(a, b) {
  return (
    a.position.equals(b.position) &&
    a.quaternion.equals(b.quaternion) &&
    a.scale.equals(b.scale)
  );
}

function setColor(mesh, hex) {
  mesh.userData._prevColor = hex;
  mesh.material.color.setHex(hex);
  applyAppearance(mesh);
}

function commandAdd(mesh) {
  return {
    undo: () => removeShape(mesh),
    redo: () => {
      scene.add(mesh);
      state.shapes.push(mesh);
    },
  };
}

function commandDelete(meshes) {
  return {
    undo: () => {
      meshes.forEach((m) => {
        scene.add(m);
        state.shapes.push(m);
      });
    },
    redo: () => meshes.forEach(removeShape),
  };
}

function commandBoolean(a, b, result) {
  return {
    undo: () => {
      removeShape(result);
      scene.add(a);
      state.shapes.push(a);
      scene.add(b);
      state.shapes.push(b);
    },
    redo: () => {
      removeShape(a);
      removeShape(b);
      scene.add(result);
      state.shapes.push(result);
    },
  };
}

// Automatic hole subtraction is a single placement step: undo restores the
// uncut target and removes the cut result; the temporary cutter is not revived.
function commandAutoSubtract(target, result) {
  return {
    undo: () => {
      removeShape(result);
      scene.add(target);
      state.shapes.push(target);
    },
    redo: () => {
      removeShape(target);
      scene.add(result);
      state.shapes.push(result);
    },
  };
}

function commandTransform(mesh, before, after) {
  return {
    undo: () => applyTransform(mesh, before),
    redo: () => applyTransform(mesh, after),
  };
}

function commandScaleBake(mesh, before, after) {
  return {
    undo: () => {
      rebuildShapeGeometry(mesh, before.params);
      applyTransform(mesh, before.transform);
    },
    redo: () => {
      rebuildShapeGeometry(mesh, after.params);
      applyTransform(mesh, after.transform);
    },
  };
}

function commandScale(meshes, before, after) {
  return {
    undo: () => meshes.forEach((m, i) => m.scale.copy(before[i])),
    redo: () => meshes.forEach((m, i) => m.scale.copy(after[i])),
  };
}

function commandColor(meshes, before, after) {
  return {
    undo: () => meshes.forEach((m, i) => setColor(m, before[i])),
    redo: () => meshes.forEach((m, i) => setColor(m, after[i])),
  };
}

function commandHole(meshes, beforeIsHole, afterIsHole) {
  return {
    undo: () => meshes.forEach((m, i) => setHole(m, beforeIsHole[i])),
    redo: () => meshes.forEach((m, i) => setHole(m, afterIsHole[i])),
  };
}

function commandTransparent(meshes, before, after) {
  return {
    undo: () =>
      meshes.forEach((m, i) => {
        m.userData.transparent = before[i];
        applyAppearance(m);
      }),
    redo: () =>
      meshes.forEach((m, i) => {
        m.userData.transparent = after[i];
        applyAppearance(m);
      }),
  };
}

function commandGroup(objects, group) {
  return {
    undo: () => {
      objects.forEach((o) => scene.attach(o));
      scene.remove(group);
      state.shapes = state.shapes.filter((o) => o !== group);
      state.shapes.push(...objects);
    },
    redo: () => {
      state.shapes = state.shapes.filter((o) => !objects.includes(o));
      scene.add(group);
      objects.forEach((o) => group.attach(o));
      state.shapes.push(group);
    },
  };
}

function commandUngroup(entries) {
  return {
    undo: () => {
      entries.forEach(({ group, children }) => {
        state.shapes = state.shapes.filter((o) => !children.includes(o));
        scene.add(group);
        children.forEach((c) => group.attach(c));
        state.shapes.push(group);
      });
    },
    redo: () => {
      entries.forEach(({ group, children }) => {
        children.forEach((c) => scene.attach(c));
        scene.remove(group);
        state.shapes = state.shapes.filter((o) => o !== group);
        state.shapes.push(...children);
      });
    },
  };
}

function commandReshape(mesh, beforeParams, afterParams) {
  return {
    undo: () => rebuildShape(mesh, beforeParams),
    redo: () => rebuildShape(mesh, afterParams),
  };
}

function updateHistoryUI() {
  ui.setHistoryState(history.canUndo(), history.canRedo());
}

function performUndo() {
  if (!history.canUndo()) return;
  history.undo();
  interaction.setSelected([]);
  applyOnTopGhosts();
  updateHistoryUI();
  scheduleSave();
}

function performRedo() {
  if (!history.canRedo()) return;
  history.redo();
  interaction.setSelected([]);
  applyOnTopGhosts();
  updateHistoryUI();
  scheduleSave();
}

// ---- inspector actions ------------------------------------------------------

function onScale(value) {
  if (lockedSelection()) return;
  if (!scaleBefore) {
    scaleBefore = new Map(state.selected.map((m) => [m, m.scale.clone()]));
  }
  state.selected.forEach((m) => m.scale.setScalar(value));
  updateMeasure();
}

function onScaleCommit() {
  if (!scaleBefore) return;
  const meshes = [...scaleBefore.keys()];
  const before = meshes.map((m) => scaleBefore.get(m));
  const after = meshes.map((m) => m.scale.clone());
  scaleBefore = null;

  if (meshes.some((m, i) => !before[i].equals(after[i]))) {
    commitHistory(commandScale(meshes, before, after));
  }
}

function onColor(hex) {
  if (lockedSelection()) return;
  const value = new THREE.Color(hex).getHex();
  const meshes = state.selected.flatMap(getMeshes);
  if (!colorBefore) {
    // A hole's material carries the red cutter tint; the real colour is _prevColor.
    colorBefore = new Map(meshes.map((m) => [m, m.userData._prevColor ?? m.material.color.getHex()]));
  }
  meshes.forEach((m) => setColor(m, value));
}

function onColorCommit() {
  if (!colorBefore) return;
  const meshes = [...colorBefore.keys()];
  const before = meshes.map((m) => colorBefore.get(m));
  const after = meshes.map((m) => m.userData._prevColor ?? m.material.color.getHex());
  colorBefore = null;

  if (meshes.some((m, i) => before[i] !== after[i])) {
    commitHistory(commandColor(meshes, before, after));
  }
}

function editableMesh(object) {
  if (!object || !object.isMesh) return null;
  // Text is editable through its own inspector rows (font, thickness, bevel,
  // segments) even though it has no parametric SHAPE_DEFS entry.
  if (object.userData.shapeType === "text") return object;
  // A parametric boolean is editable through its operands' rows.
  if (object.userData.shapeType === "boolean") return object.userData.params?.op ? object : null;
  return SHAPE_DEFS[object.userData.shapeType] ? object : null;
}

// The inspector rows for a shape. Text has its own spec list (font, thickness,
// bevel, segments) because it is not a parametric SHAPE_DEFS entry.
function paramSpecsFor(mesh) {
  if (mesh.userData.shapeType === "text") return TEXT_PARAM_SPECS;
  const def = SHAPE_DEFS[mesh.userData.shapeType];
  return def ? def.params : null;
}

// Rebuild a shape after a parameter change. Text geometry needs its font, so it
// rebuilds instantly when that font is cached and asynchronously otherwise.
function rebuildShape(mesh, params) {
  if (mesh.userData.shapeType === "boolean") return rebuildBoolean(mesh, params);
  if (mesh.userData.shapeType !== "text") return rebuildShapeGeometry(mesh, params);
  if (rebuildTextMeshSync(mesh, params)) return true;
  rebuildTextMesh(mesh, params).then(() => {
    ui.refresh();
    updateMeasure();
    scheduleSave();
  });
  return true;
}

function onParamChange(params, operandKey = null) {
  if (lockedSelection()) return;
  const mesh = editableMesh(state.selected[0]);
  if (!mesh) return;
  if (!resizeGesture || resizeGesture.mesh !== mesh) {
    resizeGesture = { mesh, beforeParams: cloneParams(mesh.userData.params) };
  }
  let next;
  if (operandKey && mesh.userData.params?.op) {
    // A boolean result: the edited values belong to one of its operands.
    const current = mesh.userData.params;
    next = cloneParams(current);
    next[operandKey] = { ...current[operandKey], params: { ...params } };
  } else {
    const specs = paramSpecsFor(mesh);
    next = { ...(mesh.userData.params || {}) };
    if (specs) {
      specs.forEach((spec) => {
        if (params[spec.key] !== undefined) next[spec.key] = params[spec.key];
      });
    }
  }
  rebuildShape(mesh, next);
  updateMeasure();
  scheduleSave();
}

function onParamCommit() {
  if (!resizeGesture) return;
  const { mesh, beforeParams } = resizeGesture;
  resizeGesture = null;
  const afterParams = cloneParams(mesh.userData.params);
  if (JSON.stringify(beforeParams) !== JSON.stringify(afterParams)) {
    history.push(commandReshape(mesh, beforeParams, afterParams));
    updateHistoryUI();
  }
}

// ---- reference images -------------------------------------------------------

let referenceGesture = null;

function referenceMesh() {
  const object = state.selected[0];
  return object && object.userData.referenceImage === true ? object : null;
}

function commitReferenceGesture() {
  if (!referenceGesture) return;
  const { mesh, before } = referenceGesture;
  referenceGesture = null;
  const after = { ...mesh.userData.params };
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    history.push(commandReshape(mesh, before, after));
    updateHistoryUI();
  }
  ui.refresh();
}

function onReferenceParam(patch, commit = false) {
  if (lockedSelection()) return;
  const mesh = referenceMesh();
  if (!mesh) return;
  if (!referenceGesture || referenceGesture.mesh !== mesh) {
    referenceGesture = { mesh, before: { ...mesh.userData.params } };
  }
  rebuildShapeGeometry(mesh, { ...mesh.userData.params, ...patch });
  if (patch.onTop !== undefined) applyOnTopGhosts();
  updateMeasure();
  scheduleSave();
  if (commit) commitReferenceGesture();
}

async function onReferenceImage(file) {
  if (lockedSelection()) return;
  const mesh = referenceMesh();
  if (!mesh) return;
  const processed = await processImageFile(file);
  const before = { ...mesh.userData.params };
  const params = { ...before, image: processed.dataUrl, ratio: processed.ratio, name: processed.name };
  if (params.aspect !== false) {
    params.w = Math.max(1, Math.min(100, params.w));
    params.h = Math.max(1, Math.min(100, params.w / (processed.ratio || 1)));
  }
  rebuildShapeGeometry(mesh, params);
  updateMeasure();
  commitHistory(commandReshape(mesh, before, { ...mesh.userData.params }));
}

// ---- fresh shapes -----------------------------------------------------------
// A shape that has just been created is drawn over everything else until it is
// deselected, so it stays visible even when it lands inside another shape. Its
// material is cloned first: `clone(true)` shares materials between a duplicate and
// its original, and the original must not turn into a ghost too. The originals are
// kept in a Map rather than in `userData`, which Object3D.copy() deep-copies
// through JSON — a duplicate would inherit a plain-object "material".
const freshMeshes = new Map(); // mesh -> { original, renderOrder }
let freshObjects = [];

function paintFreshMesh(mesh) {
  let entry = freshMeshes.get(mesh);
  if (entry === undefined) {
    const original = mesh.material;
    const cloned = Array.isArray(original) ? original.map((m) => m.clone()) : original.clone();
    entry = { original, renderOrder: mesh.renderOrder };
    freshMeshes.set(mesh, entry);
    mesh.material = cloned;
  }
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  let changed = false;
  materials.forEach((mat) => {
    if (mat.transparent === false || mat.depthTest !== false || mat.opacity !== FRESH_OPACITY) changed = true;
    mat.transparent = true;
    mat.opacity = FRESH_OPACITY;
    mat.depthTest = false; // ignore the depth buffer, so nothing can hide it
    mat.depthWrite = false;
    writeFreshStencil(mat); // the outline hull skips the shape's silhouette
  });
  if (changed) materials.forEach((mat) => { mat.needsUpdate = true; });
  mesh.renderOrder = FRESH_RENDER_ORDER;
  freshOutlines.attach(mesh);
}

function restoreFreshMesh(mesh) {
  const entry = freshMeshes.get(mesh);
  if (entry === undefined) return;
  freshMeshes.delete(mesh);
  freshOutlines.detach(mesh);
  const cloned = mesh.material;
  if (Array.isArray(cloned)) cloned.forEach((m) => m.dispose());
  else cloned.dispose();
  mesh.material = entry.original;
  mesh.renderOrder = entry.renderOrder;
  // The shape may have been recoloured or made a hole while it was fresh; this
  // puts the real colour, hole and transparency state back on its own material.
  if (!Array.isArray(mesh.material)) refreshMeshAppearance(mesh);
}

function markFreshShapes(objects) {
  clearFreshShapes();
  freshObjects = objects.filter(Boolean);
  freshObjects.forEach((object) => getMeshes(object).forEach(paintFreshMesh));
  applyOnTopGhosts();
}

function clearFreshShapes() {
  if (freshObjects.length === 0) return;
  const previous = freshObjects;
  freshObjects = [];
  previous.forEach((object) => getMeshes(object).forEach(restoreFreshMesh));
  applyOnTopGhosts();
}

// A shape stops being "new" as soon as something else, or nothing, is selected.
function pruneFreshShapes() {
  if (freshObjects.length === 0) return;
  if (freshObjects.every((object) => state.selected.includes(object))) return;
  clearFreshShapes();
}

// While Set on top is ticked every other shape fades back so the picture reads
// as sitting at the top of the stack.
function applyOnTopGhosts() {
  const active = state.shapes.some((object) => object.userData && object.userData.referenceImage && object.userData.params && object.userData.params.onTop === true);
  state.shapes.forEach((object) => {
    if (object.userData && object.userData.referenceImage) return;
    getMeshes(object).forEach((mesh) => {
      if (freshMeshes.has(mesh)) return; // new shapes stay on top
      if (active) {
        mesh.material.transparent = true;
        mesh.material.opacity = 0.2;
        mesh.material.depthWrite = false;
        mesh.material.needsUpdate = true;
        return;
      }
      applyAppearance(mesh);
    });
  });
}

function refreshMeshAppearance(mesh) {
  if (mesh.userData.referenceImage) {
    applyReferenceMaterial(mesh, mesh.userData.params || {});
    return;
  }
  applyAppearance(mesh);
}
function onToggleHole(isHole) {
  if (lockedSelection()) return;
  const meshes = state.selected.flatMap(getMeshes);
  if (!meshes.length) return;
  const before = meshes.map((m) => !m.userData.solid);
  meshes.forEach((m) => setHole(m, isHole));
  commitHistory(commandHole(meshes, before, meshes.map(() => isHole)));
}

function onToggleTransparent(isTransparent) {
  if (lockedSelection()) return;
  const meshes = state.selected.flatMap(getMeshes);
  if (!meshes.length) return;
  const before = meshes.map((m) => m.userData.transparent === true);
  meshes.forEach((m) => {
    m.userData.transparent = isTransparent;
    applyAppearance(m);
  });
  commitHistory(commandTransparent(meshes, before, meshes.map(() => isTransparent)));
}

function onDelete() {
  if (lockedSelection()) return;
  const objects = [...state.selected];
  if (!objects.length) return;
  objects.forEach(removeShape);
  interaction.setSelected([]);
  commitHistory(commandDelete(objects));
}

// ---- booleans ---------------------------------------------------------------

// ---- parametric booleans ----------------------------------------------------
// A boolean result remembers the two shapes it was made from, so their parameters
// (bevel, size, segments…) stay editable instead of being baked away. Operand
// transforms are stored relative to the result, so moving or rotating the result
// carries them along. Anything that cannot be rebuilt from parameters alone
// (groups, text, earlier booleans) falls back to the old baked 'combined' mesh.

const BOOLEAN_OPERAND_KEYS = ["a", "b"];

// A rebuildable recipe for one operand, or null when its geometry can't be
// regenerated from a shape type + params.
function shapeRecipeOf(object, resultWorldInverse) {
  if (!object || !object.isMesh) return null;
  const type = object.userData.shapeType;
  if (type === "text" || type === "boolean") return null;
  if (!SHAPE_DEFS[type] || !object.userData.params) return null;
  object.updateMatrixWorld(true);
  const matrix = resultWorldInverse.clone().multiply(object.matrixWorld);
  return { shapeType: type, params: { ...object.userData.params }, matrix: matrix.toArray() };
}

function booleanParamsFor(aOrig, bOrig, result, op) {
  result.updateMatrixWorld(true);
  const worldInverse = result.matrixWorld.clone().invert();
  const a = shapeRecipeOf(aOrig, worldInverse);
  const b = shapeRecipeOf(bOrig, worldInverse);
  return a && b ? { op, a, b } : null;
}

// Deep copy of a params object, so an undo snapshot keeps its own values rather
// than a live reference to a nested boolean recipe.
function cloneParams(params) {
  if (!params) return null;
  if (!params.op) return { ...params };
  const copy = { op: params.op };
  BOOLEAN_OPERAND_KEYS.forEach((key) => {
    const entry = params[key];
    if (!entry) return;
    copy[key] = {
      shapeType: entry.shapeType,
      params: { ...entry.params },
      matrix: entry.matrix ? [...entry.matrix] : [],
    };
  });
  return copy;
}

// One operand's geometry, built in the result's local space.
function operandGeometry(entry) {
  const def = SHAPE_DEFS[entry.shapeType];
  if (!def) return null;
  const fresh = def.factory({ ...entry.params });
  fresh.updateMatrix();
  const matrix = new THREE.Matrix4().fromArray(entry.matrix || []).multiply(fresh.matrix);
  const geometry = fresh.geometry.clone();
  geometry.applyMatrix4(matrix);
  fresh.geometry.dispose();
  fresh.material.dispose();
  return geometry;
}

// Swap in a freshly evaluated geometry. The result's own transform is left alone:
// operand matrices already carry their placement inside it.
function rebuildBoolean(mesh, params) {
  if (!params || !params.op || !params.a || !params.b) return false;
  const geometryA = operandGeometry(params.a);
  const geometryB = operandGeometry(params.b);
  if (!geometryA || !geometryB) return false;

  const geometry = evaluateGeometries(geometryA, geometryB, params.op);
  geometryA.dispose();
  geometryB.dispose();

  mesh.geometry.dispose();
  mesh.geometry = geometry;
  mesh.userData.params = cloneParams(params);
  return true;
}

function onBoolean(op) {
  if (lockedSelection()) return;
  if (state.selected.length !== 2) return;
  const [aOrig, bOrig] = state.selected;
  const result = runBoolean(aOrig, bOrig, op);
  if (!result) return;
  interaction.setSelected([result]);
  commitHistory(commandBoolean(aOrig, bOrig, result));
}

// Build one boolean result from two operand objects and swap them out of the
// scene/state. Returns the result mesh, or null when the operands cannot form
// a solid (reference image, empty group, empty result). History/selection/save
// bookkeeping stays with the caller.
function runBoolean(aOrig, bOrig, op, { requireNonEmpty = false } = {}) {
  if (!aOrig || !bOrig) return null;
  if (aOrig.userData.referenceImage || bOrig.userData.referenceImage) return null;
  const carriesMainPanel = hasMainPanelFlag(aOrig) || hasMainPanelFlag(bOrig);

  let a = aOrig;
  let b = bOrig;
  if (!a.isMesh) a = combineGroupToMesh(a);
  if (!b.isMesh) b = combineGroupToMesh(b);
  if (!a || !b) return null;

  const disposeTemp = () => {
    if (a !== aOrig) {
      a.geometry.dispose();
      a.material.dispose();
    }
    if (b !== bOrig) {
      b.geometry.dispose();
      b.material.dispose();
    }
  };

  const result = booleanOperation(a, b, op);
  if (requireNonEmpty && (!result.geometry.attributes.position || result.geometry.attributes.position.count === 0)) {
    result.geometry.dispose();
    result.material.dispose();
    disposeTemp();
    return null;
  }

  // Keep both operands' recipes while they are still plain editable shapes, so
  // their parameters stay live in the inspector.
  const recipe = booleanParamsFor(aOrig, bOrig, result, op);
  if (recipe) {
    result.userData.shapeType = "boolean";
    result.userData.params = recipe;
  }
  // The boolean replaces its operands, so the main panel flag carries over.
  if (carriesMainPanel) result.userData.mainPanel = true;

  disposeTemp();
  removeShape(aOrig);
  removeShape(bOrig);
  scene.add(result);
  state.shapes.push(result);
  return result;
}

// Auto-subtraction target for a hole: the top-level main panel, when the
// positioned cutter's world bounds overlap it.
function autoHoleTarget(cutter) {
  const target = state.shapes.find((object) => hasMainPanelFlag(object));
  if (!target) return null;
  if (target.userData?.locked === true || target.userData?.referenceImage === true) return null;
  cutter.updateMatrixWorld(true);
  const cutterBox = new THREE.Box3().setFromObject(cutter);
  if (cutterBox.isEmpty()) return null;
  const targetBox = objectBox(target);
  if (targetBox.isEmpty() || !targetBox.intersectsBox(cutterBox)) return null;
  return target;
}

// Subtract a freshly placed hole cutter from its target and consume both into
// the cut result. Returns false if the cut could not be made (empty result), so
// the caller can fall back to placing a normal cutter.
function autoSubtractShape(target, cutter) {
  const result = runBoolean(target, cutter, "subtract", { requireNonEmpty: true });
  if (!result) return false;
  interaction.setSelected([result]);
  commitHistory(commandAutoSubtract(target, result));
  return true;
}

// ---- duplicate / group / new -------------------------------------------------

function duplicateSelected() {
  const objects = [...state.selected];
  if (!objects.length) return;
  const clones = objects.map((o) => {
    const c = o.clone(true);
    c.userData.locked = false;
    clearMainPanelFlags(c);
    c.position.x += state.snap;
    c.position.z += state.snap;
    return c;
  });
  clones.forEach((c) => {
    scene.add(c);
    state.shapes.push(c);
  });
  interaction.setSelected(clones);
  markFreshShapes(clones);
  commitHistory(commandDelete(clones));
}

function copySelected() {
  if (!state.selected.length) return;
  clipboard = serializeScene(state.selected);
  ui.setClipboardState(true);
}

function pasteClipboard() {
  if (!clipboard) return;
  let objects;
  try {
    objects = deserializeScene(clipboard);
  } catch {
    return;
  }
  if (!objects.length) return;

  objects.forEach((o) => {
    o.userData.locked = false;
    clearMainPanelFlags(o);
    o.position.x += state.snap;
    o.position.z += state.snap;
    scene.add(o);
    state.shapes.push(o);
    getMeshes(o).forEach(refreshMeshAppearance);
  });

  interaction.setSelected(objects);
  markFreshShapes(objects);
  commitHistory(commandDelete(objects));
}

function groupSelected() {
  if (lockedSelection()) return;
  const objects = [...state.selected];
  if (objects.length < 2) return;
  const group = new THREE.Group();
  scene.add(group);
  objects.forEach((o) => group.attach(o));
  state.shapes = state.shapes.filter((o) => !objects.includes(o));
  state.shapes.push(group);
  interaction.setSelected([group]);
  commitHistory(commandGroup(objects, group));
}

function ungroupSelected() {
  if (lockedSelection()) return;
  const groups = state.selected.filter((o) => o.isGroup);
  if (!groups.length) return;
  const entries = groups.map((group) => ({ group, children: [...group.children] }));
  const restored = entries.flatMap((e) => e.children);

  entries.forEach(({ group, children }) => {
    children.forEach((c) => scene.attach(c));
    scene.remove(group);
    state.shapes = state.shapes.filter((o) => o !== group);
  });
  state.shapes.push(...restored);

  interaction.setSelected(restored);
  commitHistory(commandUngroup(entries));
}

// ---- polish helpers ----------------------------------------------------------

function selectAll() {
  interaction.setSelected([...state.shapes]);
}

function onNudge(dx, dz) {
  const objects = [...state.selected];
  if (!objects.length) return;
  if (!nudgeGesture) {
    nudgeGesture = new Map(objects.map((o) => [o, captureTransform(o)]));
  }
  objects.forEach((o) => {
    o.position.x += dx;
    o.position.z += dz;
  });
  updateMoveCoordinateGuide();
  // The render loop no longer recomputes these fields every frame, so each nudge
  // updates them directly.
  updateMeasure();
  scheduleSave();
}

function onNudgeEnd() {
  if (!nudgeGesture) return;
  clearMoveCoordinateGuide();
  const entries = [...nudgeGesture.entries()];
  nudgeGesture = null;

  const changed = entries.some(([o, before]) => !transformsEqual(before, captureTransform(o)));
  if (!changed) return;

  const objects = entries.map(([o]) => o);
  const before = entries.map(([, b]) => b);
  const after = entries.map(([o]) => captureTransform(o));
  history.push({
    undo: () => objects.forEach((o, i) => applyTransform(o, before[i])),
    redo: () => objects.forEach((o, i) => applyTransform(o, after[i])),
  });
  updateHistoryUI();
}

function toggleHoleShortcut() {
  const meshes = state.selected.flatMap(getMeshes);
  if (!meshes.length) return;
  onToggleHole(meshes[0].userData.solid); // flip to opposite of the primary shape
}

// Frame the given objects in view (fit the camera to their combined bounds).
function frameBox(box) {
  if (box.isEmpty()) return;

  const center = box.getCenter(new THREE.Vector3());
  const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
  const direction = camera.position.clone().sub(controls.target).normalize();
  const distance = Math.max(radius * 3, 4);

  if (camera.isOrthographicCamera) {
    const H = camera.top - camera.bottom;
    const aspect = (camera.right - camera.left) / H;
    const pad = 1.2;
    const z = (Math.min(1, aspect) * H) / (2 * Math.max(radius, 0.001) * pad);
    flyTo(center.clone().addScaledVector(direction, distance), center, 380, z);
  } else {
    flyTo(center.clone().addScaledVector(direction, distance), center);
  }
}

function frameObjects(objects) {
  if (!objects.length) return;
  const box = new THREE.Box3();
  objects.forEach((o) => {
    o.updateWorldMatrix(true, false);
    getMeshes(o).forEach((m) => box.expandByObject(m));
  });
  frameBox(box);
}

// Fit-to-view: frame the selection, or the whole work area when the scene is empty.
function fitView() {
  const objects = state.selected.length ? state.selected : state.shapes;
  if (objects.length) {
    frameObjects(objects);
    return;
  }
  const halfW = settings.gridWidth / 2;
  const halfL = settings.gridLength / 2;
  frameBox(new THREE.Box3(new THREE.Vector3(-halfW, 0, -halfL), new THREE.Vector3(halfW, 0, halfL)));
}

document.getElementById("fit-view").addEventListener("click", fitView);

// ---- alignment ---------------------------------------------------------------

function objectBox(object) {
  object.updateWorldMatrix(true, false);
  const box = new THREE.Box3();
  getMeshes(object).forEach((m) => box.expandByObject(m));
  return box;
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

// Live measurement label, attached above the selected object (billboard sprite).
// Fixed-width fields + a fixed number of lines so the label never changes size.
// W/D/H and X/Y/Z of the selection, shown in the inspector Size & Position block.
// Called from mutation paths; the UI only rewrites fields whose text changed.
function updateMeasure() {
  // Called by mutation paths, not by the render loop. Invalidating here keeps
  // the fields correct even when a command updates geometry before saving.
  invalidateSelectionBounds();
  const primary = state.selected[0];
  if (!primary) {
    ui.setTransformValues(null);
    return;
  }
  const box = getSelectionBounds();
  if (box.isEmpty()) {
    ui.setTransformValues(null);
    return;
  }
  const size = box.getSize(new THREE.Vector3());
  ui.setTransformValues({
    w: size.x,
    d: size.z,
    h: size.y,
    x: primary.position.x,
    y: primary.position.y,
    z: primary.position.z,
    locked: lockedSelection(),
  });
}

// ---- inspector size / position fields ---------------------------------------

let transformGesture = null; // a live edit typed into the Size & Position fields

function beginTransformGesture(kind) {
  if (transformGesture && transformGesture.kind === kind) return transformGesture;
  if (transformGesture) commitTransformGesture();
  transformGesture = {
    kind,
    box: getSelectionBounds().clone(),
    origin: state.selected[0].position.clone(),
    entries: state.selected.map((object) => ({
      object,
      position: object.position.clone(),
      scale: object.scale.clone(),
      params: object.userData.params ? { ...object.userData.params } : null,
      baseY: new THREE.Box3().setFromObject(object).min.y,
    })),
  };
  return transformGesture;
}

// Size fields anchor on the min edge (and the base for height) so the opposite
// side stays put, exactly like the frame's east/south/top handles. Position
// fields shift the whole selection by the same delta.
function onTransformField(axis, valueMm, committed) {
  if (lockedSelection()) return;
  if (state.selected.length === 0 || Number.isFinite(valueMm) === false) return;
  const isSize = axis === "w" || axis === "d" || axis === "h";
  const gesture = beginTransformGesture(isSize ? "size" : "position");
  if (isSize) {
    const box = gesture.box;
    if (box.isEmpty()) return;
    const target = Math.max(FRAME_MIN_SIZE, valueMm);
    resetSnapshots(gesture.entries); // rebuild from the pre-edit state so repeated keys can't drift
    if (axis === "h") {
      applyHeightScale(gesture.entries, box.min.y, target / Math.max(1e-4, box.max.y - box.min.y));
    } else if (axis === "w") {
      const sx = target / Math.max(1e-4, box.max.x - box.min.x);
      applyCornerScale(gesture.entries, new THREE.Vector3(box.min.x, box.min.y, box.min.z), sx, 1);
    } else {
      const sz = target / Math.max(1e-4, box.max.z - box.min.z);
      applyCornerScale(gesture.entries, new THREE.Vector3(box.min.x, box.min.y, box.min.z), 1, sz);
    }
    snapBasesToPlane(gesture.entries);
  } else {
    const delta = valueMm - gesture.origin[axis];
    gesture.entries.forEach(({ object, position }) => {
      object.position.set(
        axis === "x" ? position.x + delta : position.x,
        axis === "y" ? position.y + delta : position.y,
        axis === "z" ? position.z + delta : position.z
      );
    });
  }
  updateMeasure();
  ui.refresh();
  if (!isSize && (axis === "x" || axis === "z")) updateMoveCoordinateGuide();
  if (committed) commitTransformGesture();
}

function commitTransformGesture() {
  if (!transformGesture) return;
  const gesture = transformGesture;
  transformGesture = null;
  // Fold any scale into the shape params so the dimension fields stay truthful.
  if (gesture.kind === "size") {
    gesture.entries.forEach(({ object, position }) => {
      const finalPosition = object.position.clone();
      const baseBefore = new THREE.Box3().setFromObject(object).min.y;
      object.position.copy(position);
      if (object.userData.params && SHAPE_DEFS[object.userData.shapeType]) bakeScaleIntoParams(object);
      object.position.copy(finalPosition);
      const baseAfter = new THREE.Box3().setFromObject(object).min.y;
      object.position.y += baseBefore - baseAfter;
    });
  }
  const before = gesture.entries.map(({ object, position, scale, params }) => ({ object, position, scale, params }));
  const after = gesture.entries.map(({ object }) => ({
    object,
    position: object.position.clone(),
    scale: object.scale.clone(),
    params: object.userData.params ? { ...object.userData.params } : null,
  }));
  const changed = before.some((entry, i) => entry.position.equals(after[i].position) === false || entry.scale.equals(after[i].scale) === false);
  if (changed) {
    history.push({ undo: () => restoreFrameStates(before), redo: () => restoreFrameStates(after) });
    updateHistoryUI();
  }
  syncGizmo();
  ui.refresh();
  updateMeasure();
  clearMoveCoordinateGuide();
  scheduleSave();
}

// ---- resize frame -----------------------------------------------------------

const FRAME_MIN_SIZE = 1;
const RULER_OUTSET_PX = 16; // corner dimension lines sit this far outside the outline
let frameDrag = null;
let activeHandle = null;
let rotationExpandedAxis = null; // "yaw" or "tilt" while that arrow is in use
let arrowsShown = false; // last frame's arrow visibility, for clearing hover ink

function selectionFrameVisible() {
  return state.selected.length > 0 && lockedSelection() === false;
}

// The curved rotate arrows sit right where the move and scale gizmos want to put
// their arms, so they step aside while either is lit and come back when it is
// dismissed.
function rotationArrowsVisible(selected) {
  const gizmoInTheWay = gizmoVisible === true && (gizmoMode === "translate" || gizmoMode === "scale");
  return selected && !gizmoInTheWay;
}

// How far the selection has turned from its original orientation about one axis
// ("turnY" yaw, "turnX" tilt, "turnZ" roll), plus the in-progress drag so the
// ticks follow the pointer live.
function selectionTurn(key = "turnY") {
  const object = state.selected[0];
  if (!object) return 0;
  const base = object.userData[key] || 0;
  const drag = frameDrag && frameDrag.rotate && frameDrag.rotate.key === key ? frameDrag.rotate.delta || 0 : 0;
  return base + drag;
}

// The userData slot that records a rotate handle's running angle.
function rotationKeyForHandle(id) {
  if (id === "rotX") return "turnX";
  if (id === "rotZ") return "turnZ";
  return "turnY";
}

function updateFrameFromSelection() {
  // Freeze the frame while a rotation drag runs: the world AABB grows as the
  // selection turns, which would make the handles slide under the pointer.
  const box = frameDrag && frameDrag.rotate ? frameDrag.box : state.selected.length ? getSelectionBounds() : null;
  const selected = selectionFrameVisible();
  const line = selected ? selectedLineMarking() : null;
  const showArrows = rotationArrowsVisible(selected);
  updateResizeFrame(resizeFrame, {
    box,
    camera,
    viewportHeight: renderer.domElement.clientHeight,
    // A single selected line uses its two endpoint handles instead of the
    // generic bounding-box handles.
    visible: selected && !line,
  });
  if (line) {
    const endpoints = lineEndpoints(line);
    updateLineHandles(lineHandles, {
      start: endpoints.start,
      end: endpoints.end,
      camera,
      viewportHeight: renderer.domElement.clientHeight,
      visible: true,
    });
  } else {
    updateLineHandles(lineHandles, { visible: false });
  }
  updateRotationHandles(rotationHandles, {
    box,
    camera,
    viewportHeight: renderer.domElement.clientHeight,
    visible: showArrows,
    turn: selectionTurn("turnY"),
    tilt: selectionTurn("turnX"),
    roll: selectionTurn("turnZ"),
    expandedAxis: rotationExpandedAxis,
  });
  // A hidden arrow must not keep its hover tint, or it would light up again the
  // moment it returns.
  if (arrowsShown && showArrows === false) setHoveredRotationHandle(rotationHandles, null);
  arrowsShown = showArrows;
  if (activeHandle && !isLineHandle(activeHandle) && box && selected) showHandleRuler(activeHandle, box);
  // Keep the draw-start marker in step while the pointer moves.
  if (placement && placement.lineDraw && placement.lineDraw.start && placement.inside) {
    updateLineDrawStart(placement.lineDraw.start, placement.baseY || 0);
  }
  // Always keep the angle chip live while a rotation drag is running.
  if (frameDrag && frameDrag.rotate) showRotationReadout(frameDrag.box);
  // Placement owns the cursor while active; otherwise clearing the selection
  // hands it back to normal hover picking.
  if (placement) renderer.domElement.style.cursor = "crosshair";
  else if (selected === false) renderer.domElement.style.cursor = "";
}

function showHandleRuler(id, box) {
  if (isRotateHandle(id)) {
    showRotationReadout(box);
    return;
  }
  if (!(frameDrag && frameDrag.rotate)) hideRotationChip(resizeFrame);
  const y = box.min.y + 0.02;
  const fmt = (v) => formatLength(v, settings) + getUnit(settings);
  const centre = box.getCenter(new THREE.Vector3());
  const view = {
    camera,
    viewportWidth: renderer.domElement.clientWidth,
    viewportHeight: renderer.domElement.clientHeight,
    centre,
  };
  if (id === "top") {
    showResizeMeasures(resizeFrame, {
      ...view,
      measures: [
        {
          text: fmt(box.max.y - box.min.y),
          from: new THREE.Vector3(centre.x, box.min.y, centre.z),
          to: new THREE.Vector3(centre.x, box.max.y, centre.z),
          gapAxis: "width",
        },
      ],
    });
    return;
  }
  if (EDGE_HANDLES.includes(id)) {
    // Single-axis handle: show only the dimension being changed, measured along
    // that axis through the middle of the footprint.
    const midX = (box.min.x + box.max.x) / 2;
    const midZ = (box.min.z + box.max.z) / 2;
    const isWidth = id === "e" || id === "w";
    const spec = isWidth
      ? {
          text: fmt(box.max.x - box.min.x),
          from: new THREE.Vector3(box.min.x, y, midZ),
          to: new THREE.Vector3(box.max.x, y, midZ),
        }
      : {
          text: fmt(box.max.z - box.min.z),
          from: new THREE.Vector3(midX, y, box.min.z),
          to: new THREE.Vector3(midX, y, box.max.z),
          level: true,
        };
    showResizeMeasures(resizeFrame, { ...view, measures: [spec] });
    return;
  }
  const point = cornerPoints(box)[id];
  if (!point) return;
  const oppositeX = id === "nw" || id === "sw" ? box.max.x : box.min.x;
  const oppositeZ = id === "nw" || id === "ne" ? box.max.z : box.min.z;
  // One chip per edge line; sizes and gaps are in screen pixels, not world units.
  showResizeMeasures(resizeFrame, {
    ...view,
    measures: [
      {
        text: fmt(box.max.x - box.min.x),
        from: new THREE.Vector3(point.x, y, point.z),
        to: new THREE.Vector3(oppositeX, y, point.z),
        outsetPx: RULER_OUTSET_PX,
      },
      {
        text: fmt(box.max.z - box.min.z),
        from: new THREE.Vector3(point.x, y, point.z),
        to: new THREE.Vector3(point.x, y, oppositeZ),
        level: true,
        outsetPx: RULER_OUTSET_PX,
      },
    ],
  });
}

function frameHandleHover(id) {
  if (isLineHandle(id)) {
    activeHandle = id;
    setHoveredLineHandle(lineHandles, id);
    setHoveredResizeHandle(resizeFrame, null);
    setHoveredRotationHandle(rotationHandles, null);
    hideResizeMeasures(resizeFrame);
    renderer.domElement.style.cursor = "grab";
    return;
  }
  setHoveredLineHandle(lineHandles, null);
  activeHandle = id;
  setHoveredResizeHandle(resizeFrame, id);
  setHoveredRotationHandle(rotationHandles, id);
  if (id && selectionFrameVisible()) {
    const cursor = id === "rotZ"
      ? "ew-resize"
      : isRotateHandle(id)
        ? "grab"
        : id === "top" || id === "n" || id === "s"
          ? "ns-resize"
          : id === "e" || id === "w"
            ? "ew-resize"
            : "nwse-resize";
    renderer.domElement.style.cursor = cursor;
    showHandleRuler(id, getSelectionBounds());
  } else {
    renderer.domElement.style.cursor = "";
    hideResizeMeasures(resizeFrame);
  }
}

function dragPointFor(raycaster, box, id) {
  const plane = new THREE.Plane();
  if (id === "top") {
    const normal = new THREE.Vector3();
    camera.getWorldDirection(normal);
    normal.y = 0;
    if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
    normal.normalize();
    plane.setFromNormalAndCoplanarPoint(normal, box.getCenter(new THREE.Vector3()));
  } else {
    plane.set(new THREE.Vector3(0, 1, 0), -box.min.y);
  }
  return raycaster.ray.intersectPlane(plane, new THREE.Vector3());
}

function isRotateHandle(id) {
  return id === "rotY" || id === "rotX" || id === "rotZ";
}

function rotationPoint(raycaster, centre, axis) {
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(axis, centre);
  return raycaster.ray.intersectPlane(plane, new THREE.Vector3());
}

// Live angle readout during a rotation drag, drawn with the same chip style.
// World units per screen pixel at a world point (same maths the frame uses).
function pixelsToWorld(point) {
  const vh = renderer.domElement.clientHeight;
  if (camera.isOrthographicCamera) return ((camera.top - camera.bottom) / camera.zoom) / vh;
  return (2 * camera.position.distanceTo(point) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / vh;
}

// Live angle: the tilt delta while tilting, otherwise how far the object has
// turned from its original orientation. Drawn in its own chip.
function showRotationReadout(box) {
  const drag = frameDrag && frameDrag.rotate ? frameDrag.rotate : null;
  const radians = selectionTurn(drag ? drag.key : rotationKeyForHandle(activeHandle));
  // One decimal of precision, trimmed for whole (e.g. Shift-snapped) values.
  const exact = THREE.MathUtils.radToDeg(radians);
  const degrees = Math.abs(exact % 1) < 0.05 ? String(Math.round(exact)) : exact.toFixed(1);
  const centre = box.getCenter(new THREE.Vector3());
  // Bottom of the object, on the side facing the viewer, just past the red tick.
  const outward = camera.getWorldDirection(new THREE.Vector3());
  outward.y = 0;
  if (outward.lengthSq() < 1e-6) outward.set(0, 0, 1);
  outward.normalize().negate();
  const reach = Math.abs(outward.x) * ((box.max.x - box.min.x) / 2) + Math.abs(outward.z) * ((box.max.z - box.min.z) / 2);
  const base = new THREE.Vector3(centre.x, box.min.y, centre.z).addScaledVector(outward, reach + 60 * pixelsToWorld(centre));
  const along = new THREE.Vector3(-outward.z, 0, outward.x).multiplyScalar(0.4);
  showRotationChip(resizeFrame, {
    camera,
    viewportWidth: renderer.domElement.clientWidth,
    viewportHeight: renderer.domElement.clientHeight,
    centre,
    text: (degrees > 0 ? "+" : "") + degrees + "\u00b0",
    from: base.clone().sub(along),
    to: base.clone().add(along),
  });
}
function restoreRotateStates(states) {
  restoreRotations(states);
  syncGizmo();
  ui.refresh();
  updateMeasure();
  scheduleSave();
}

const LINE_Y_AXIS = new THREE.Vector3(0, 1, 0);

function lineSnapshot(mesh) {
  return {
    position: mesh.position.clone(),
    quaternion: mesh.quaternion.clone(),
    scale: mesh.scale.clone(),
    params: { ...mesh.userData.params },
  };
}

function restoreLineEndpointState(mesh, state) {
  if (state.params && mesh.userData.params) {
    mesh.userData.params = { ...state.params };
    rebuildShapeGeometry(mesh, mesh.userData.params);
  }
  mesh.position.copy(state.position);
  mesh.quaternion.copy(state.quaternion);
  mesh.scale.copy(state.scale);
  ui.refresh();
  updateMeasure();
  scheduleSave();
}

function startLineEndpointDrag(id, raycaster) {
  const mesh = selectedLineMarking();
  if (!mesh || mesh.userData.locked === true) return;
  const endpoints = lineEndpoints(mesh);
  const fixed = (id === 'line-start' ? endpoints.end : endpoints.start).clone();
  lineDrag = {
    id,
    object: mesh,
    fixed,
    baseY: mesh.position.y,
    scaleX: Math.abs(mesh.scale.x) || 1,
    before: lineSnapshot(mesh),
  };
  activeHandle = id;
  updateLineHint();
  hideResizeMeasures(resizeFrame);
}

function moveLineEndpointDrag(raycaster, event) {
  if (!lineDrag) return;
  const { object, fixed, baseY, scaleX, id } = lineDrag;
  const point = horizontalPoint(raycaster, baseY);
  if (!point) return;
  const shift = shiftHeld || (event && event.shiftKey === true);
  const end = constrainLineEndpoint(
    { x: fixed.x, z: fixed.z },
    { x: point.x, z: point.z },
    { shift, step: state.snap }
  );
  if (!end || end.length < MIN_LINE_LENGTH) return;
  const dx = end.x - fixed.x;
  const dz = end.z - fixed.z;
  // Dragging the local -X end means local +X points from the moving end back
  // toward the fixed end.
  const dirX = id === 'line-end' ? dx : -dx;
  const dirZ = id === 'line-end' ? dz : -dz;
  const yaw = lineYawFromDelta(dirX, dirZ);
  const worldLength = Math.hypot(dx, dz);
  object.position.set((fixed.x + end.x) / 2, baseY, (fixed.z + end.z) / 2);
  object.quaternion.setFromAxisAngle(LINE_Y_AXIS, yaw);
  rebuildShapeGeometry(object, {
    ...object.userData.params,
    length: Math.max(MIN_LINE_LENGTH, worldLength / scaleX),
  });
  ui.refresh();
  updateMeasure();
}

function endLineEndpointDrag() {
  if (!lineDrag) return;
  const { object, before } = lineDrag;
  lineDrag = null;
  activeHandle = null;
  updateLineHint();
  const after = lineSnapshot(object);
  const changed =
    before.position.equals(after.position) === false ||
    before.quaternion.equals(after.quaternion) === false ||
    before.params.length !== after.params.length;
  if (changed) {
    history.push({
      undo: () => restoreLineEndpointState(object, before),
      redo: () => restoreLineEndpointState(object, after),
    });
    updateHistoryUI();
  }
  setHoveredLineHandle(lineHandles, null);
  ui.refresh();
  updateMeasure();
  scheduleSave();
}

function frameDragStart(id, raycaster, event) {
  if (isLineHandle(id)) {
    startLineEndpointDrag(id, raycaster);
    return;
  }
  if (selectionFrameVisible() === false) return;
  activeHandle = id;
  const box = getSelectionBounds().clone();
  frameDrag = {
    id,
    box,
    snapshots: state.selected.map((object) => ({
      object,
      position: object.position.clone(),
      scale: object.scale.clone(),
      params: object.userData.params ? { ...object.userData.params } : null,
      baseY: new THREE.Box3().setFromObject(object).min.y,
    })),
  };
  if (isRotateHandle(id)) {
    rotationExpandedAxis = id === "rotY" ? "yaw" : id === "rotX" ? "tilt" : "roll";
    const centre = box.getCenter(new THREE.Vector3());
    const axis = id === "rotY" ? new THREE.Vector3(0, 1, 0) : id === "rotX" ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const point = raycaster && id === "rotY" ? rotationPoint(raycaster, centre, axis) : null;
    frameDrag.rotate = {
      centre,
      axis,
      key: rotationKeyForHandle(id),
      delta: 0,
      startAngle: point ? yawAngle(centre, point) : 0,
      startY: event ? event.clientY : 0,
      startX: event ? event.clientX : 0,
      snapshots: state.selected.map((object) => ({ object, position: object.position.clone(), quaternion: object.quaternion.clone(), turnY: object.userData.turnY || 0, turnX: object.userData.turnX || 0, turnZ: object.userData.turnZ || 0 })),
    };
    // Fade the "hold Shift" tip up for as long as the arrow is held.
    rotateDragActive = true;
    updateRotateHint();
  }
  transformControls.detach();
  showHandleRuler(id, box);
}

// Scaling a rotated object changes the height of its world bounding box, which can
// push it through the bed. Lift such objects back so they keep their original base.
function snapBasesToPlane(snapshots) {
  const box = new THREE.Box3();
  snapshots.forEach((snapshot) => {
    if (snapshot.baseY < -1e-6) return;
    box.setFromObject(snapshot.object);
    if (box.min.y < snapshot.baseY - 1e-6) snapshot.object.position.y += snapshot.baseY - box.min.y;
  });
}

function frameDragMove(raycaster, event) {
  if (lineDrag) {
    moveLineEndpointDrag(raycaster, event);
    return;
  }
  if (frameDrag === null) return;
  if (frameDrag.rotate) {
    const { centre, axis, key, startAngle, startY, startX, snapshots: rotateSnapshots } = frameDrag.rotate;
    let raw = 0;
    if (key === "turnX") {
      // Vertical drag tilts the selection: about PITCH_DEG_PER_PX degrees per pixel.
      // Drag up (forwards) tips the object away from the viewer.
      raw = ((event ? event.clientY : startY) - startY) * THREE.MathUtils.degToRad(PITCH_DEG_PER_PX);
    } else if (key === "turnZ") {
      // Horizontal drag leans the selection: dragging right tips the top towards
      // +X, which is a negative turn about +Z.
      raw = ((event ? event.clientX : startX) - startX) * THREE.MathUtils.degToRad(-ROLL_DEG_PER_PX);
    } else {
      const point = rotationPoint(raycaster, centre, axis);
      if (!point) return;
      raw = yawAngle(centre, point) - startAngle;
    }
    let delta = Math.atan2(Math.sin(raw), Math.cos(raw));
    if (shiftHeld) delta = snapAngle(delta, THREE.MathUtils.degToRad(ROTATION_SNAP_DEG));
    frameDrag.rotate.delta = delta;
    applyRotation(rotateSnapshots, centre, axis, delta);
    showRotationReadout(frameDrag.box);
    updateMeasure();
    return;
  }
  const { box, id, snapshots } = frameDrag;
  const point = dragPointFor(raycaster, box, id);
  if (!point) return;
  if (id === "top") {
    const target = heightTarget(box, point.y, state.snap, FRAME_MIN_SIZE);
    const sy = Math.max(0.001, target.height / Math.max(1e-4, box.max.y - box.min.y));
    applyHeightScale(snapshots, target.baseY, sy);
  } else if (EDGE_HANDLES.includes(id)) {
    const target = edgeTarget(box, id, point, state.snap, FRAME_MIN_SIZE);
    if (id === "e" || id === "w") {
      const sx = Math.max(0.001, target.width / Math.max(1e-4, box.max.x - box.min.x));
      applyCornerScale(snapshots, new THREE.Vector3(target.anchorX, box.min.y, 0), sx, 1);
    } else {
      const sz = Math.max(0.001, target.depth / Math.max(1e-4, box.max.z - box.min.z));
      applyCornerScale(snapshots, new THREE.Vector3(0, box.min.y, target.anchorZ), 1, sz);
    }
    snapBasesToPlane(snapshots);
  } else {
    const target = cornerTarget(box, id, point, state.snap, FRAME_MIN_SIZE);
    const sx = Math.max(0.001, target.width / Math.max(1e-4, box.max.x - box.min.x));
    const sz = Math.max(0.001, target.depth / Math.max(1e-4, box.max.z - box.min.z));
    applyCornerScale(snapshots, new THREE.Vector3(target.anchorX, box.min.y, target.anchorZ), sx, sz);
    snapBasesToPlane(snapshots);
  }
  showHandleRuler(id, getSelectionBounds());
  updateMeasure();
}

function restoreFrameStates(states) {
  states.forEach(({ object, position, scale, params }) => {
    if (params && object.userData.params) {
      object.userData.params = { ...params };
      rebuildShapeGeometry(object, object.userData.params);
    }
    object.position.copy(position);
    object.scale.copy(scale);
  });
  syncGizmo();
  ui.refresh();
  updateMeasure();
  scheduleSave();
}

function frameDragEnd() {
  if (lineDrag) {
    endLineEndpointDrag();
    return;
  }
  if (frameDrag === null) return;
  if (frameDrag.rotate) {
    rotationExpandedAxis = null;
    // Let the tip fade back down now the arrow has been released.
    rotateDragActive = false;
    updateRotateHint();
    const { snapshots: rotateSnapshots, key, delta } = frameDrag.rotate;
    if (delta) {
      rotateSnapshots.forEach(({ object }) => {
        const next = (object.userData[key] || 0) + delta;
        object.userData[key] = Math.atan2(Math.sin(next), Math.cos(next));
      });
    }
    const after = rotateSnapshots.map(({ object }) => ({ object, position: object.position.clone(), quaternion: object.quaternion.clone(), turnY: object.userData.turnY || 0, turnX: object.userData.turnX || 0, turnZ: object.userData.turnZ || 0 }));
    const turned = rotateSnapshots.some((before, i) => before.position.equals(after[i].position) === false || before.quaternion.equals(after[i].quaternion) === false);
    showRotationReadout(frameDrag.box);
    frameDrag = null;
    if (activeHandle === null) hideResizeMeasures(resizeFrame);
    syncGizmo();
    if (turned) {
      history.push({ undo: () => restoreRotateStates(rotateSnapshots), redo: () => restoreRotateStates(after) });
      updateHistoryUI();
    }
    ui.refresh();
    updateMeasure();
    scheduleSave();
    return;
  }
  const { snapshots } = frameDrag;
  snapshots.forEach(({ object, position }) => {
    const finalPosition = object.position.clone();
    const baseBefore = new THREE.Box3().setFromObject(object).min.y;
    // Bake against the pre-drag position so the lift baked into params matches the original,
    // then restore the position the drag produced and pin the world base exactly.
    object.position.copy(position);
    if (object.userData.params && SHAPE_DEFS[object.userData.shapeType]) bakeScaleIntoParams(object);
    object.position.copy(finalPosition);
    const baseAfter = new THREE.Box3().setFromObject(object).min.y;
    object.position.y += baseBefore - baseAfter;
  });
  const after = snapshots.map(({ object }) => ({
    object,
    position: object.position.clone(),
    scale: object.scale.clone(),
    params: object.userData.params ? { ...object.userData.params } : null,
  }));
  const changed = snapshots.some((before, i) => before.position.equals(after[i].position) === false || before.scale.equals(after[i].scale) === false);
  frameDrag = null;
  hideResizeMeasures(resizeFrame);
  syncGizmo();
  if (changed) {
    history.push({ undo: () => restoreFrameStates(snapshots), redo: () => restoreFrameStates(after) });
    updateHistoryUI();
  }
  ui.refresh();
  updateMeasure();
  scheduleSave();
}


// ---- body drag: press a shape and slide it across the floor ------------------
// Vertical movement is impossible by construction: only x/z are ever written.

let bodyDrag = null;

// Where the pointer ray crosses a horizontal plane at `y`.
function horizontalPoint(raycaster, y) {
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
  return raycaster.ray.intersectPlane(plane, new THREE.Vector3());
}

function beginBodyDrag(object, raycaster, event) {
  if (bodyDrag !== null) endBodyDrag(); // self-healing: never inherit a stale session
  if (frameDrag !== null) return false;
  if (event && event.shiftKey) return false; // Shift builds a selection instead
  if (transformControls.dragging || transformControls.axis) return false; // gizmo wins
  if (object.userData.locked === true) return false;
  if (!raycaster) return false;
  // Grab on a plane through the shape's middle: the delta then reads naturally
  // however high the object sits, and only its x/z are ever used.
  const bounds = new THREE.Box3().setFromObject(object);
  const planeY = (bounds.min.y + bounds.max.y) / 2;
  const start = horizontalPoint(raycaster, planeY);
  if (!start) return false;
  // Grab-and-go: pressing an unselected shape selects it and starts dragging.
  if (state.selected.includes(object) === false) interaction.setSelected([object]);
  if (state.selected.length === 0) return false;
  bodyDrag = {
    planeY,
    start,
    entries: state.selected.map((o) => ({ object: o, before: captureTransform(o) })),
  };
  gesture = { mode: "translate", startPos: bodyDrag.entries[0].before.position.clone() };
  activeHandle = null;
  hideResizeMeasures(resizeFrame);
  hideRotationChip(resizeFrame);
  return true;
}

function moveBodyDrag(raycaster) {
  if (bodyDrag === null) return;
  const point = horizontalPoint(raycaster, bodyDrag.planeY);
  if (!point) return;
  let dx = point.x - bodyDrag.start.x;
  let dz = point.z - bodyDrag.start.z;
  // Snap the movement, not the positions, so a multi-selection keeps its offsets.
  const step = state.snap;
  if (step > 0) {
    dx = Math.round(dx / step) * step;
    dz = Math.round(dz / step) * step;
  }
  bodyDrag.entries.forEach(({ object, before }) => {
    object.position.set(before.position.x + dx, before.position.y, before.position.z + dz);
  });
  updateRuler();
  updateMeasure();
  ui.refresh();
}

function endBodyDrag() {
  if (bodyDrag === null) return;
  const entries = bodyDrag.entries;
  bodyDrag = null;
  gesture = null;
  updateRuler(); // hides the ruler groups
  const objects = entries.map((entry) => entry.object);
  const before = entries.map((entry) => entry.before);
  const moved = objects.some((object, i) => object.position.equals(before[i].position) === false);
  if (moved) {
    const after = objects.map((object) => captureTransform(object));
    history.push({
      undo: () => {
        objects.forEach((object, i) => applyTransform(object, before[i]));
        ui.refresh();
        updateMeasure();
        scheduleSave();
      },
      redo: () => {
        objects.forEach((object, i) => applyTransform(object, after[i]));
        ui.refresh();
        updateMeasure();
        scheduleSave();
      },
    });
    updateHistoryUI();
  }
  ui.refresh();
  updateMeasure();
  scheduleSave();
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
function updateRuler() {
  const object = state.selected[0];
  if (!gesture || !object) {
    rulerGroup.visible = false;
    moveGroup.visible = false;
    rotateGroup.visible = false;
    scaleGroup.visible = false;
    clearMoveCoordinateGuide();
    return;
  }

  moveGroup.visible = gesture.mode === 'translate';
  rotateGroup.visible = gesture.mode === 'rotate';
  scaleGroup.visible = gesture.mode === 'scale';

  if (gesture.mode === 'translate') {
    updateMoveRuler(object);
    updateMoveCoordinateGuide();
  } else {
    clearMoveCoordinateGuide();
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
  setChipSize(CHIP_PX_H * worldPerPixel(camera, camera.position.distanceTo(chip), renderer.domElement.clientHeight));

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
  setChipSize(CHIP_PX_H * worldPerPixel(camera, camera.position.distanceTo(chip), renderer.domElement.clientHeight));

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
  const axis = transformControls.axis;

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
  setChipSize(CHIP_PX_H * worldPerPixel(camera, camera.position.distanceTo(chip), renderer.domElement.clientHeight));

  drawRulerText(text);
  rulerGroup.visible = true;
}

function alignSelection(axis, mode) {
  if (lockedSelection()) return;
  const objects = [...state.selected];
  if (objects.length < 2) return;

  const combined = new THREE.Box3();
  objects.forEach((o) => combined.union(objectBox(o)));
  if (combined.isEmpty()) return;

  const reference =
    mode === 'min' ? combined.min[axis] :
    mode === 'max' ? combined.max[axis] :
    (combined.min[axis] + combined.max[axis]) / 2;

  const before = objects.map((o) => captureTransform(o));

  objects.forEach((o) => {
    const b = objectBox(o);
    const current =
      mode === 'min' ? b.min[axis] :
      mode === 'max' ? b.max[axis] :
      (b.min[axis] + b.max[axis]) / 2;
    o.position[axis] += reference - current;
  });

  const after = objects.map((o) => captureTransform(o));
  if (objects.some((o, i) => !transformsEqual(before[i], after[i]))) {
    history.push({
      undo: () => objects.forEach((o, i) => applyTransform(o, before[i])),
      redo: () => objects.forEach((o, i) => applyTransform(o, after[i])),
    });
    updateHistoryUI();
  }
  scheduleSave();
}

// Move each selected object straight down so its lowest point rests on the work plane.
function dropSelection() {
  if (lockedSelection()) return;
  const objects = [...state.selected];
  if (!objects.length) return;

  const before = objects.map(captureTransform);
  objects.forEach((o) => {
    const box = objectBox(o);
    if (!box.isEmpty() && Math.abs(box.min.y) > 1e-6) o.position.y -= box.min.y;
  });
  const after = objects.map(captureTransform);

  if (objects.some((o, i) => !transformsEqual(before[i], after[i]))) {
    history.push({
      undo: () => objects.forEach((o, i) => applyTransform(o, before[i])),
      redo: () => objects.forEach((o, i) => applyTransform(o, after[i])),
    });
    updateHistoryUI();
    scheduleSave();
  }
  ui.refresh();
  updateMeasure();
}

// ---- snap -------------------------------------------------------------------

function onSnap(value) {
  state.snap = value;
  transformControls.setTranslationSnap(value);
}

// ---- boot -------------------------------------------------------------------

function applySettings(s) {
  scene.background.set(s.background);
  scene.fog.color.set(s.background);
  renderer.shadowMap.enabled = s.shadows;
  lights.sun.castShadow = s.shadows;
  gridGroup.visible = s.grid;
  updateGrid(gridGroup, s);
  // The ruler follows the work area, the unit system and the background colour.
  ruler.setSettings(s);

  // Keep the on-object controls readable: white ink on dark planes, dark ink on
  // light ones, so a white background can't swallow the frame or the arrows.
  const ink = controlInk(s.background);
  setResizeFrameInk(resizeFrame, ink);
  setRotationHandlesInk(rotationHandles, ink);
  setLineHandlesInk(lineHandles, ink);
  freshOutlines.setInk(ink.base);
  applyLighting(lights, scene, ground, s);

  // Everything camera- and light-related scales with the work area so a 20 cm
  // print bed can be framed and lit the same way the original 40 mm grid was.
  const maxGrid = Math.max(s.gridWidth, s.gridLength);
  scene.fog.near = maxGrid;
  scene.fog.far = maxGrid * 3.5;
  perspectiveCamera.far = Math.min(2000, Math.max(300, maxGrid * 8));
  perspectiveCamera.updateProjectionMatrix();
  if (orthoCamera) {
    orthoCamera.far = perspectiveCamera.far;
    orthoCamera.updateProjectionMatrix();
  }
  controls.minDistance = Math.max(1, maxGrid * 0.01);
  controls.maxDistance = Math.max(80, Math.hypot(s.gridWidth, s.gridLength) * 1.4);

  computeHomeView(s);
  if (homeApplied === false) {
    homeApplied = true;
    camera.position.copy(homeView.position);
    controls.target.copy(homeView.target);
    camera.lookAt(homeView.target);
    controls.update();
  }

  // Grid labels lie flat near the corners and scale with the grid.
  const labelColor = gridLabelColor(s.background);
  unitLabel.draw('Unit: ' + getUnit(s), labelColor);
  titleLabel.draw('Panel 3D', labelColor);
  layoutGridLabel(unitLabel, s, UNIT_LABEL_FRAC, 1, 1); // lower-right
  layoutGridLabel(titleLabel, s, TITLE_LABEL_FRAC, -1, 1); // lower-left
}

let gridBeforeImperial = null;

// Imperial grids show 1 in squares, which need more room than the 40 mm metric
// default, so the work area grows when switching to imperial and is restored
// when switching back. Sizes the user picked themselves are never overwritten.
function applyUnitGridSize() {
  const imperial = gridFamily(settings) === "imperial";
  const isAuto = Math.abs(settings.gridWidth - IMPERIAL_GRID_SIZE) < 0.01 && Math.abs(settings.gridLength - IMPERIAL_GRID_SIZE) < 0.01;
  if (imperial) {
    const largest = Math.max(settings.gridWidth, settings.gridLength);
    if (largest < IMPERIAL_GRID_SIZE - 0.01) {
      gridBeforeImperial = { gridWidth: settings.gridWidth, gridLength: settings.gridLength };
      settings.gridWidth = IMPERIAL_GRID_SIZE;
      settings.gridLength = IMPERIAL_GRID_SIZE;
    }
    return;
  }
  if (gridBeforeImperial && isAuto) {
    settings.gridWidth = gridBeforeImperial.gridWidth;
    settings.gridLength = gridBeforeImperial.gridLength;
  }
  gridBeforeImperial = null;
}

function syncLightingMenuState() {
  window.panelPrinter?.lighting?.sync?.(normalizeLightingSettings(settings));
}

function syncWorkAreaMenuState() {
  window.panelPrinter?.workArea?.sync?.({
    background: settings.background,
    grid: settings.grid === true,
    units: getUnit(settings),
    gridWidth: settings.gridWidth,
    gridLength: settings.gridLength,
  });
}

function syncMenuContext() {
  const onHome = isHomeOpen();
  const selected = state.selected;
  const ready = canUseSceneMenu();
  window.panelPrinter?.menu?.syncContext?.({
    hasProject: Boolean(currentProjectId),
    onHome,
    canDuplicate: ready && selected.length > 0,
    canGroup: ready && selected.length >= 2 && !lockedSelection(),
    canUngroup: ready && selected.some((object) => object.isGroup) && !lockedSelection(),
    canToggleHole: ready && selected.length > 0 && !lockedSelection(),
    canDrop: ready && selected.length > 0 && !lockedSelection(),
    isOrtho,
    rulerVisible: ruler.visible,
  });
}

function updateSetting(changes) {
  const previousFamily = gridFamily(settings);
  Object.assign(settings, changes);
  if (gridFamily(settings) !== previousFamily) applyUnitGridSize();
  applySettings(settings);
  saveSettings(settings);
  updateMeasure();
  updateRuler();
  renderSnapOptions();
  settingsPanel?.sync();
  syncLightingMenuState();
  syncWorkAreaMenuState();
  ui.refresh();
}

function onToggleAutoSubtractHoles(enabled) {
  settings.autoSubtractHoles = enabled;
  saveSettings(settings);
}

function renderSnapOptions() {
  const select = document.getElementById('snap');
  if (!select) return;
  select.innerHTML = '';
  SNAP_VALUES.forEach((v) => {
    const opt = document.createElement('option');
    opt.value = String(v);
    opt.textContent = snapLabel(v, settings);
    select.appendChild(opt);
  });
  select.value = String(state.snap);
}

// ---- projects & launcher ----------------------------------------------------

const projectNameInput = document.getElementById('project-name');
const saveBtn = document.getElementById('save');
const saveAsBtn = document.getElementById('save-as');
const saveFeedbackTimers = new WeakMap();

function clearScene() {
  cancelPlacement();
  hideCoordinateGuide();
  [...state.shapes].forEach(removeShape);
  state.shapes.length = 0;
  interaction.setSelected([]);
  history.clear();
  updateHistoryUI();
}

async function loadProjectIntoState(id) {
  if (!id) return false;
  const project = getProject(id);
  const loaded = await loadProjectScene(id);
  if (loaded.readOnly) {
    const name = (project && project.name) || 'This panel';
    window.alert(
      loaded.reason === 'newer'
        ? `“${name}” was saved by a newer version of Panel Printer 3D (project format v${loaded.newerVersion}). Update the app to open it — the saved project has not been changed.`
        : `“${name}” could not be read and has been left unchanged. You can delete it from My Projects.`,
    );
    return false;
  }
  const objects = loaded.objects;
  currentProjectId = id;
  projectName = (project && project.name) || 'Untitled panel';
  projectNameInput.value = projectName;
  saveBtn.disabled = false;
  saveAsBtn.disabled = false;
  setActiveProjectId(id);
  clearScene();
  objects.forEach((object) => {
    scene.add(object);
    state.shapes.push(object);
    getMeshes(object).forEach(refreshMeshAppearance);
  });
  applyOnTopGhosts();
  ui.refresh();
  updateMeasure();
  updateDropButton();
  return true;
}

async function openProject(id) {
  if (!id) return false;
  // Coming from the launcher: start from the 3D perspective home view so a new
  // or reopened panel always tilts up into the flat 2D plan view.
  if (document.body.classList.contains("home-open")) resetToHomePerspective();
  if (!(await loadProjectIntoState(id))) return false;
  const panel = findMainPanel() || state.shapes[0];
  if (panel) enterPanelPlanView(panel);
  home.hide();
  syncMenuContext();
  return true;
}

let projectExportPending = false;

async function exportProjectFromHome(id, trigger, options = {}) {
  if (!id || projectExportPending) return;
  projectExportPending = true;
  try {
    if (!(await loadProjectIntoState(id))) return;
    await openExportDialog({ returnFocus: options.restoreFocus === false ? null : trigger });
  } finally {
    projectExportPending = false;
  }
}

async function createNewPanel() {
  // Starting another panel straight from the editor still commits the current
  // name/scene first; the launcher path has already done the same in goHome().
  if (currentProjectId) {
    commitProjectName();
    flushSave();
  }
  resetToHomePerspective();
  const entry = createProject();
  // Ask for the panel base size over the empty 3D scene.
  if (await openProject(entry.id)) panelDialog.open();
}

// A home template already carries its dimensions, so create the panel straight
// away. Rack templates also grow the work grid to fit.
async function createPanelFromTemplate(template) {
  if (template.fitGrid) {
    const changes = gridFitForPreset(template, settings);
    if (Object.keys(changes).length) updateSetting(changes);
  }
  const entry = createProject();
  if (!(await openProject(entry.id))) return;
  const panel = addShape(
    template.rack ? 'rackPanel' : 'box',
    { w: template.w, h: template.h, d: template.d },
    { mainPanel: true }
  );
  enterPanelPlanView(panel);
}

// Trim the draft name; an empty field keeps the last saved name so a stray
// backspace cannot erase it.
function normalizeProjectName(value) {
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed || projectName;
}

function commitProjectName() {
  if (!currentProjectId) return;
  const name = normalizeProjectName(projectNameInput.value);
  projectNameInput.value = name;
  if (!name || name === projectName) return;
  projectName = name;
  renameProject(currentProjectId, name);
}

function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (currentProjectId) saveProjectScene(currentProjectId, state.shapes);
}

function flashSaved(button, label) {
  if (!button) return;
  if (!button.dataset.defaultLabel) button.dataset.defaultLabel = button.textContent;
  button.textContent = label;
  button.classList.add('saved');
  clearTimeout(saveFeedbackTimers.get(button));
  const timer = setTimeout(() => {
    saveFeedbackTimers.delete(button);
    button.textContent = button.dataset.defaultLabel;
    button.classList.remove('saved');
  }, 1500);
  saveFeedbackTimers.set(button, timer);
}

function saveProjectNow() {
  if (!currentProjectId || document.body.classList.contains('home-open')) return;
  commitProjectName();
  flushSave();
  flashSaved(saveBtn, 'Saved ✓');
}

// A fresh copy name that will not collide with an existing panel.
function suggestCopyName() {
  const base = `${normalizeProjectName(projectNameInput.value)} copy`;
  const names = new Set(listProjects().map((project) => project.name || ''));
  if (!names.has(base)) return base;
  let copy = 2;
  while (names.has(`${base} ${copy}`)) copy += 1;
  return `${base} ${copy}`;
}

function saveProjectAs(name) {
  if (!currentProjectId) return;
  // Keep the original panel's pending rename and scene before copying.
  commitProjectName();
  flushSave();
  const entry = createProject(name);
  saveProjectScene(entry.id, state.shapes);
  // Continue editing the copy; the original stays as it was.
  currentProjectId = entry.id;
  projectName = name;
  projectNameInput.value = name;
  flashSaved(saveAsBtn, 'Saved as ✓');
}

function openSaveAsDialog() {
  if (!currentProjectId || isHomeOpen()) return;
  saveAsDialog.open(suggestCopyName());
}

function openImportPicker() {
  if (!canUseSceneMenu()) return;
  const importBtn = document.getElementById('import');
  if (!importBtn || importBtn.disabled) return;
  importBtn.click();
}

function goHome() {
  cancelPlacement();
  hideCoordinateGuide();
  commitProjectName();
  flushSave();
  interaction.setSelected([]);
  home.show();
  syncMenuContext();
}

// The editor boots empty and stays behind the launcher: the splash plays, then
// the user picks an existing panel or creates a new one.
renderSnapOptions();
ui.refresh();
updateHistoryUI();
ui.setClipboardState(false);
helpTips = initTooltips();

const home = createHome({
  settings,
  onOpen: openProject,
  onCreate: createNewPanel,
  onTemplate: createPanelFromTemplate,
  onExport: exportProjectFromHome,
  onDelete: (id) => {
    if (id === currentProjectId) {
      currentProjectId = null;
      projectName = '';
      projectNameInput.value = '';
      saveBtn.disabled = true;
      saveAsBtn.disabled = true;
    }
    deleteProject(id);
    home.refresh();
    syncMenuContext();
  },
});

const saveAsDialog = createSaveAsDialog({ onSave: saveProjectAs });
const textDialog = createTextDialog({ onSubmit: addTextShape });

const panelDialog = createPanelDialog({
  settings,
  onSettingsChange: updateSetting,
  onCreate: (params, options = {}) => {
    const { mainPanel = true, rack = false } = options;
    const panel = addShape(rack ? 'rackPanel' : 'box', params, { mainPanel });
    // Tilt up into the flat 2D plan view of the new panel.
    enterPanelPlanView(panel);
  },
});

document.getElementById('home-btn')?.addEventListener('click', goHome);

projectNameInput.addEventListener('focus', () => projectNameInput.select());
projectNameInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    commitProjectName();
    projectNameInput.blur();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    projectNameInput.value = projectName;
    projectNameInput.blur();
  }
});
projectNameInput.addEventListener('blur', () => {
  // Leaving the field empty restores the saved name rather than clearing it.
  if (!projectNameInput.value.trim()) projectNameInput.value = projectName;
});
saveBtn.addEventListener('click', saveProjectNow);
saveAsBtn.addEventListener('click', openSaveAsDialog);

// Ctrl/Cmd+S saves immediately. The scene shortcuts ignore keys typed into
// inputs, so this works while the rename field still has focus.
document.addEventListener('keydown', (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
  if (!currentProjectId || document.body.classList.contains('home-open')) return;
  event.preventDefault();
  saveProjectNow();
});

// Last-chance save while the window unloads; on the Electron file store this
// is a synchronous IPC write, so the final edit reaches disk before closing.
window.addEventListener('beforeunload', () => {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (currentProjectId) flushProjectScene(currentProjectId, state.shapes);
});

// `?nointro` skips the splash (handy for screenshots and quick reloads).
const skipIntro = new URLSearchParams(window.location.search).has('nointro');
playIntro({ instant: skipIntro }).then((entranceDelayMs) => {
  home.show({ entranceDelayMs });
  syncMenuContext();
});

function animate() {
  requestAnimationFrame(animate);
  updateViewTween(performance.now());
  controls.update();
  updateGridLod(gridGroup, camera, renderer.domElement.clientHeight);
  updateFrameFromSelection();
  // Ruler plates keep a constant size on screen.
  ruler.update(camera, renderer.domElement.clientHeight);
  // Keeps the placement ghost pinned under the pointer while the camera moves.
  if (placement) repositionPlacementGhost();
  // Keeps the fresh-shape outlines glued to their shapes and geometry.
  freshOutlines.sync();
  viewCube.update();
  renderer.render(scene, camera);
}
animate();
