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
import { createResizeFrame, setResizeFrameInk } from './resizeFrame.js';
import { applyCornerScale, applyHeightScale, resetSnapshots } from './selectionResize.js';
import { createSelectionBounds } from './selectionBounds.js';
import { createSelectionFrame, FRAME_MIN_SIZE } from './selectionFrame.js';
import { createCameraView } from './cameraView.js';
import { createRotationHandles, setRotationHandlesInk } from './rotationHandles.js';
import { createLineHandles, setLineHandlesInk } from './lineHandles.js';
import { createRuler } from './ruler.js';
import { createPlacementGuide } from './placementGuide.js';
import { createPlacementController } from './placementController.js';
import { MIN_LINE_LENGTH, constrainLineEndpoint, isLineHandle, isLineMarking, lineEndpoints, lineYawFromDelta } from './lineMarking.js';
import { createFreshOutlines, writeFreshStencil } from './freshOutline.js';
import { createInteraction } from './interaction.js';
import { createUI } from './ui.js';
import { createSettingsPanel } from './settingsPanel.js';
import { initTooltips } from './tooltips.js';
import { createHistory } from './history.js';
import { serializeScene, deserializeScene } from './save.js';
import { createProjectController } from './projectController.js';
import { playIntro } from './intro.js';
import { createHome } from './home.js';
import { createTextDialog } from './textDialog.js';
import { createLicencesDialog } from './licencesDialog.js';
import { createPanelDialog } from './createPanelDialog.js';
import { createTextMesh, rebuildTextMesh, rebuildTextMeshSync, DEFAULT_TEXT_PARAMS, TEXT_PARAM_SPECS } from './text.js';
import { loadImportedFile } from './importer.js';
import { updateGrid, updateGridLod, gridFamily, controlInk, IMPERIAL_GRID_SIZE } from './grid.js';
import { processImageFile, applyReferenceMaterial } from './reference.js';
import { loadSettings, saveSettings, getUnit, formatLength, SNAP_VALUES, snapLabel, UNIT_VALUES } from './settings.js';
import { CHIP_PX_H, worldPerPixel } from './screenScale.js';

const container = document.getElementById('app');

const renderer = createRenderer(container);
const scene = createScene();
const initialCamera = createCamera(container);
const lights = createLights(scene);
const { ground, gridGroup } = createGround(scene);

// The gizmo is what the toolbar's three buttons switch: Move = translate arrows,
// Rotate = rotate rings, Scale = scale arrows ending in squares. Pressing the lit
// button again hides it. The on-object squares and the curved arrows are separate
// handles and stay visible whatever the gizmo is doing.
let gizmoMode = "translate";
let gizmoVisible = false;
// Rotation snapping for the gizmo and the on-object arrows: free by default,
// 15deg steps while Shift is held. The tilt/roll arrows map pointer travel to
// degrees at these rates.
const ROTATION_SNAP_DEG = 15;
const PITCH_DEG_PER_PX = 0.75;
const ROLL_DEG_PER_PX = 0.75;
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

const controls = createControls(initialCamera, renderer.domElement);
controls.maxPolarAngle = Math.PI - 0.02; // allow the nav cube to reach the bottom face
const transformControls = createTransformControls(initialCamera, renderer.domElement);
scene.add(transformControls.getHelper());

const cameraView = createCameraView({
  initialCamera,
  container,
  controls,
  transformControls,
  setCamera: (nextCamera) => interaction.setCamera(nextCamera),
  getObjectBox: objectBox,
  onProjectionChange: syncMenuContext,
});
const view = cameraView.view;
handleResize(renderer, () => view.camera, container);

// Drops the selection straight down onto the work plane (y = 0).
const dropBtn = document.getElementById("drop-to-plane");

function updateDropButton() {
  if (dropBtn) dropBtn.disabled = state.selected.length === 0;
}

dropBtn?.addEventListener("click", dropSelection);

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
  return Boolean(projects.session.currentProjectId) && !isHomeOpen() && !placementController.isPlacing();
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
    projects.createNewPanel();
    return;
  }
  if (action === 'projects') {
    projects.goHome();
    return;
  }
  if (!projects.session.currentProjectId || isHomeOpen()) return;
  if (action === 'show-controls') {
    toggleHelpBar();
    return;
  }
  if (action === 'save') {
    projects.saveProjectNow();
    return;
  }
  if (action === 'save-as') {
    projects.openSaveAsDialog();
    return;
  }
  if (action === 'import-model') {
    projects.openImportPicker();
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
    cameraView.resetView();
    return;
  }
  if (action === 'zoom-in') {
    cameraView.zoomView(0.85);
    return;
  }
  if (action === 'zoom-out') {
    cameraView.zoomView(1 / 0.85);
    return;
  }
  if (action === 'toggle-projection') {
    cameraView.toggleProjection();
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
  projects.scheduleSave();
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

function getMeshes(object) {
  if (object.isMesh) return [object];
  const meshes = [];
  object.traverse((o) => {
    if (o.isMesh) meshes.push(o);
  });
  return meshes;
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

// Ghost placement, the two-click line chain and the placement/move coordinate
// guide are owned by placementController.js. Its seams below are closures over
// objects created after it (ui, interaction); they are only invoked on user
// actions, after initialization, so the forward references are safe.
const placementController = createPlacementController({
  scene,
  state,
  settings,
  view,
  renderer,
  placementGuide,
  lineHandles,
  freshOutlines,
  freshOpacity: FRESH_OPACITY,
  freshRenderOrder: FRESH_RENDER_ORDER,
  isShiftHeld: () => shiftHeld,
  setSelected: (objects) => interaction.setSelected(objects),
  refresh: () => ui.refresh(),
  syncMenuContext,
  commitShape,
  applyAppearance,
  openTextDialog,
  setActiveAddItem: setPlacingButton,
  findMainPanel,
  objectBox,
  hasMainPanelFlag,
  getSelectionBounds,
  horizontalPoint,
  updateLineHint,
  autoHoleTarget,
  autoSubtractShape,
});

const ui = createUI({
  state,
  settings,
  onAdd: placementController.addFromToolbar,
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
  onPlacementParamChange: placementController.onParamChange,
  onPlacementParamCommit: placementController.onParamCommit,
  getPlacementDraft: () => placementController.inspectorDraft(),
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

const selectionFrame = createSelectionFrame({
  state,
  settings,
  view,
  renderer,
  resizeFrame,
  rotationHandles,
  lineHandles,
  history,
  getSelectionBounds,
  isSelectionLocked: lockedSelection,
  isGizmoVisible: () => gizmoVisible === true,
  getGizmoMode: () => gizmoMode,
  isShiftHeld: () => shiftHeld,
  getSelectedLine: selectedLineMarking,
  getLineEndpoints: lineEndpoints,
  isLineHandle,
  constrainLineEndpoint: (start, raw, options) => constrainLineEndpoint(start, raw, { ...options, settings }),
  lineYawFromDelta,
  horizontalPoint,
  minLineLength: MIN_LINE_LENGTH,
  rotationSnapDeg: ROTATION_SNAP_DEG,
  pitchDegPerPixel: PITCH_DEG_PER_PX,
  rollDegPerPixel: ROLL_DEG_PER_PX,
  updateLineHint,
  updateRotateHint,
  setRotateDragActive: (active) => {
    rotateDragActive = active;
  },
  detachGizmo: () => transformControls.detach(),
  syncGizmo,
  updateMeasure,
  refresh: () => ui.refresh(),
  scheduleSave: () => projects.scheduleSave(),
  updateHistoryUI,
  getPlacement: placementController.getPlacement,
  updateLineDrawStart: placementController.updateLineDrawStart,
});

const interaction = createInteraction({
  renderer,
  camera: view.camera,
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
  onZoomIn: () => cameraView.zoomView(0.85),
  onZoomOut: () => cameraView.zoomView(1 / 0.85),
  onCopy: copySelected,
  onPaste: pasteClipboard,
  onDrop: dropSelection,
  pickFrameHandle: selectionFrame.pickHandle,
  onFrameHover: selectionFrame.handleHover,
  onFrameDragStart: selectionFrame.dragStart,
  onFrameDragMove: selectionFrame.dragMove,
  onFrameDragEnd: selectionFrame.dragEnd,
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
  isPlacing: placementController.isPlacing,
  onPlacementMove: (raycaster, event) => placementController.updateFromEvent(event),
  onPlacementConfirm: placementController.confirm,
  onPlacementCancel: placementController.cancel,
});

// Project lifecycle and autosave are owned by projectController.js. The Home and
// panel-dialog objects are created later; these callbacks are only invoked after
// initialization, so the closures safely refer to them.
const projects = createProjectController({
  state,
  scene,
  settings,
  interaction,
  history,
  ui,
  cameraView,
  isHomeOpen,
  canUseSceneMenu,
  getMeshes,
  removeShape,
  refreshMeshAppearance,
  applyOnTopGhosts,
  findMainPanel,
  addShape,
  cancelPlacement: placementController.cancel,
  hideCoordinateGuide: placementController.hideGuide,
  updateHistoryUI,
  updateMeasure,
  updateDropButton,
  syncMenuContext,
  updateSetting,
  invalidateSelectionBounds,
  openExportDialog,
  showHome: (options) => home.show(options),
  hideHome: () => home.hide(),
  refreshHome: () => home.refresh(),
  openPanelDialog: () => panelDialog.open(),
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
    placementController.begin(mesh, 'text', params, true, { liftToPanel: true, itemId: 'text' });
  } finally {
    textCreationPending = false;
  }
}

// ---- line marking selection ---------------------------------------------------

// The one selected object when it is a line marking: the selection frame lights
// up its endpoint handles from this.
function selectedLineMarking() {
  if (state.selected.length !== 1) return null;
  const object = state.selected[0];
  return isLineMarking(object) ? object : null;
}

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
  projects.scheduleSave();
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
    projects.scheduleSave();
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
  projects.scheduleSave();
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
  let mode = placementController.lineDrawMode();
  if (mode === null && selectionFrame.isLineDragging()) mode = 'drag';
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
  if (selectionFrame.isDragging() || transformControls.dragging) return; // never switch mid-drag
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
// The on-object arrows read `shiftHeld` directly in the selection-frame controller.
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
  projects.scheduleSave();
}

function performRedo() {
  if (!history.canRedo()) return;
  history.redo();
  interaction.setSelected([]);
  applyOnTopGhosts();
  updateHistoryUI();
  projects.scheduleSave();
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
    projects.scheduleSave();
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
  projects.scheduleSave();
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
  projects.scheduleSave();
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
  placementController.updateMoveGuide();
  // The render loop no longer recomputes these fields every frame, so each nudge
  // updates them directly.
  updateMeasure();
  projects.scheduleSave();
}

function onNudgeEnd() {
  if (!nudgeGesture) return;
  placementController.clearMoveGuide();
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
  const direction = view.camera.position.clone().sub(controls.target).normalize();
  const distance = Math.max(radius * 3, 4);

  if (view.camera.isOrthographicCamera) {
    const H = view.camera.top - view.camera.bottom;
    const aspect = (view.camera.right - view.camera.left) / H;
    const pad = 1.2;
    const z = (Math.min(1, aspect) * H) / (2 * Math.max(radius, 0.001) * pad);
    cameraView.flyTo(center.clone().addScaledVector(direction, distance), center, 380, z);
  } else {
    cameraView.flyTo(center.clone().addScaledVector(direction, distance), center);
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
    selectionFrame.snapBasesToPlane(gesture.entries);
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
  if (!isSize && (axis === "x" || axis === "z")) placementController.updateMoveGuide();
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
    history.push({ undo: () => selectionFrame.restoreFrameStates(before), redo: () => selectionFrame.restoreFrameStates(after) });
    updateHistoryUI();
  }
  syncGizmo();
  ui.refresh();
  updateMeasure();
  placementController.clearMoveGuide();
  projects.scheduleSave();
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
  if (selectionFrame.isDragging()) return false;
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
  selectionFrame.clearHoverState();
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
        projects.scheduleSave();
      },
      redo: () => {
        objects.forEach((object, i) => applyTransform(object, after[i]));
        ui.refresh();
        updateMeasure();
        projects.scheduleSave();
      },
    });
    updateHistoryUI();
  }
  ui.refresh();
  updateMeasure();
  projects.scheduleSave();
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
    placementController.clearMoveGuide();
    return;
  }

  moveGroup.visible = gesture.mode === 'translate';
  rotateGroup.visible = gesture.mode === 'rotate';
  scaleGroup.visible = gesture.mode === 'scale';

  if (gesture.mode === 'translate') {
    updateMoveRuler(object);
    placementController.updateMoveGuide();
  } else {
    placementController.clearMoveGuide();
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
  setChipSize(CHIP_PX_H * worldPerPixel(view.camera, view.camera.position.distanceTo(chip), renderer.domElement.clientHeight));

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
  projects.scheduleSave();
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
    projects.scheduleSave();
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
  cameraView.applySettings(s);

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
    hasProject: Boolean(projects.session.currentProjectId),
    onHome,
    canDuplicate: ready && selected.length > 0,
    canGroup: ready && selected.length >= 2 && !lockedSelection(),
    canUngroup: ready && selected.some((object) => object.isGroup) && !lockedSelection(),
    canToggleHole: ready && selected.length > 0 && !lockedSelection(),
    canDrop: ready && selected.length > 0 && !lockedSelection(),
    isOrtho: view.isOrtho,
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

// The editor boots empty and stays behind the launcher: the splash plays, then
// the user picks an existing panel or creates a new one.
renderSnapOptions();
ui.refresh();
updateHistoryUI();
ui.setClipboardState(false);
helpTips = initTooltips();

const home = createHome({
  settings,
  onOpen: projects.openProject,
  onCreate: projects.createNewPanel,
  onTemplate: projects.createPanelFromTemplate,
  onExport: projects.exportProjectFromHome,
  onDelete: projects.deleteProjectById,
});

const textDialog = createTextDialog({ onSubmit: addTextShape });

const panelDialog = createPanelDialog({
  settings,
  onSettingsChange: updateSetting,
  onCreate: (params, options = {}) => {
    const { mainPanel = true, rack = false } = options;
    const panel = addShape(rack ? 'rackPanel' : 'box', params, { mainPanel });
    // Tilt up into the flat 2D plan view of the new panel.
    cameraView.enterPanelPlanView(panel);
  },
});

// `?nointro` skips the splash (handy for screenshots and quick reloads).
const skipIntro = new URLSearchParams(window.location.search).has('nointro');
playIntro({ instant: skipIntro }).then((entranceDelayMs) => {
  home.show({ entranceDelayMs });
  syncMenuContext();
});

function animate() {
  requestAnimationFrame(animate);
  cameraView.updateViewTween(performance.now());
  controls.update();
  updateGridLod(gridGroup, view.camera, renderer.domElement.clientHeight);
  selectionFrame.updateFromSelection();
  // Ruler plates keep a constant size on screen.
  ruler.update(view.camera, renderer.domElement.clientHeight);
  // Keeps the placement ghost pinned under the pointer while the camera moves.
  placementController.syncToCamera();
  // Keeps the fresh-shape outlines glued to their shapes and geometry.
  freshOutlines.sync();
  cameraView.viewCube.update();
  renderer.render(scene, view.camera);
}
animate();
