import * as THREE from 'three';
import { SHAPE_DEFS, SHAPE_FACTORIES, rebuildShapeGeometry } from './shapes.js';
import { saveSettings } from './settings.js';
import { updateLineStart, hideLineStart } from './lineHandles.js';
import { writeFreshStencil } from './freshOutline.js';
import { findAddItem } from './addCatalog.js';
import { MIN_LINE_LENGTH, constrainLineEndpoint, lineYawFromDelta } from './lineMarking.js';

// Owns Tinkercad-style shape placement: clicking a shape in the palette starts
// placement mode, a translucent ghost follows the pointer across the work plane
// and the next click drops the real shape there. The ghost lives outside
// `state.shapes`, so selection, booleans, exports and saves never see it. The
// two-click line-marking chain and the placement/move coordinate guide live
// here too; main.js keeps the Add-button highlight because the toolbar owns it.
export function createPlacementController({
  scene,
  state,
  settings,
  view,
  renderer,
  placementGuide,
  lineHandles,
  freshOutlines,
  freshOpacity,
  freshRenderOrder,
  isShiftHeld,
  setSelected,
  refresh,
  syncMenuContext,
  commitShape,
  applyAppearance,
  openTextDialog,
  setActiveAddItem,
  findMainPanel,
  objectBox,
  hasMainPanelFlag,
  getSelectionBounds,
  horizontalPoint,
  updateLineHint,
  autoHoleTarget,
  autoSubtractShape,
}) {
  let placement = null;
  const placementRaycaster = new THREE.Raycaster();
  const placementPointer = new THREE.Vector2();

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

  async function refreshPlacementGhostGeometry() {
    if (!placement) return;
    await rebuildShapeGeometry(placement.ghost, placement.params);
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
        mat.opacity = Math.min(freshOpacity, typeof mat.opacity === 'number' ? mat.opacity : 1);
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
      mesh.renderOrder = freshRenderOrder;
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
    setSelected([]);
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
    setActiveAddItem(placement.itemId);
    refresh();
    syncMenuContext();
  }

  // Shape factories may bake CSG passes (dice dimples, rack slots) that run in
  // the worker, so building the ghost mesh is asynchronous. Show the tool as
  // active with a wait cursor while the cut runs.
  async function beginShapePlacement(type, params, options = {}) {
    setActiveAddItem(options.itemId ?? type);
    renderer.domElement.style.cursor = 'wait';
    try {
      const mesh = await SHAPE_FACTORIES[type](params);
      beginPlacement(mesh, type, params, false, options);
    } catch (error) {
      renderer.domElement.style.cursor = '';
      setActiveAddItem(null);
      throw error;
    }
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

  function updateLineDrawStart(point, baseY) {
    updateLineStart(lineHandles, {
      point: new THREE.Vector3(point.x, baseY, point.z),
      camera: view.camera,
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
  // The Shapes tab's "Automatically subtract" option makes placed shapes cut the
  // main panel like holes do (off by default).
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
    beginShapePlacement(item.shapeType || item.id, item.params ? { ...item.params } : undefined, {
      itemId: item.id,
      autoSubtract: settings.autoSubtractShapes === true,
    });
  }

  function repositionPlacementGhost() {
    if (!placement || !placement.inside || !placement.pointer) return;
    placementRaycaster.setFromCamera(placementPointer.set(placement.pointer.x, placement.pointer.y), view.camera);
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
      const shift = isShiftHeld() || placement.shiftKey === true;
      const end = constrainLineEndpoint(ld.start, { x: point.x, z: point.z }, { shift, step, settings });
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
      camera: view.camera,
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

  async function confirmPlacement(event) {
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
    refresh();
    scene.remove(ghost);
    restorePlacementGhost(ghost, originals);
    renderer.domElement.style.cursor = '';
    setActiveAddItem(null);
    hideCoordinateGuide();
    let mesh = ghost;
    if (reuseGhost) {
      mesh.visible = true;
      mesh.position.copy(position);
    } else {
      disposeMeshResources(ghost);
      mesh = await SHAPE_FACTORIES[type](params);
      // Factories ground the mesh with their own position.y, so add the placement
      // base height (0 on the work plane, panel top + epsilon for lifted items).
      mesh.position.set(position.x, mesh.position.y + baseY, position.z);
    }
    // Opt-in cutting: a hole (or a shape with the Shapes tab's auto-subtract
    // option on) is subtracted from the main panel it overlaps; anything the
    // cut cannot consume falls through and places normally.
    if (autoSubtract) {
      const target = autoHoleTarget(mesh);
      if (target && (await autoSubtractShape(target, mesh))) {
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
    setActiveAddItem(null);
    hideLineStart(lineHandles);
    hideCoordinateGuide();
    // Finishing a line chain leaves the last completed segment selected, ready
    // for endpoint editing. Other placement cancellations clear selection next.
    const last = lineDraw && lineDraw.meshes.length ? lineDraw.meshes[lineDraw.meshes.length - 1] : null;
    if (last && state.shapes.includes(last)) setSelected([last]);
    refresh();
    syncMenuContext();
  }

  renderer.domElement.addEventListener('pointerleave', () => {
    if (!placement) return;
    placement.inside = false;
    placement.ghost.visible = false;
    if (placement.lineDraw) hideLineStart(lineHandles);
    hideCoordinateGuide();
  });

  // The bottom line-tool tip's mode while a chain draw is running.
  function lineDrawMode() {
    if (!placement || !placement.lineDraw) return null;
    return placement.lineDraw.start ? 'finish' : 'start';
  }

  return {
    isPlacing: () => placement !== null,
    getPlacement: () => placement,
    begin: beginPlacement,
    addFromToolbar: onToolbarAdd,
    inspectorDraft: placementInspectorDraft,
    onParamChange: onPlacementParamChange,
    onParamCommit: onPlacementParamCommit,
    updateFromEvent: updatePlacementFromEvent,
    confirm: confirmPlacement,
    cancel: cancelPlacement,
    updateLineDrawStart,
    syncToCamera: repositionPlacementGhost,
    lineDrawMode,
    showGuide: showCoordinateGuide,
    hideGuide: hideCoordinateGuide,
    clearMoveGuide: clearMoveCoordinateGuide,
    updateMoveGuide: updateMoveCoordinateGuide,
  };
}
