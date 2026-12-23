import * as THREE from 'three';
import { SHAPE_DEFS, rebuildShapeGeometry } from './shapes.js';
import { TEXT_PARAM_SPECS, rebuildTextMesh, rebuildTextMeshSync } from './text.js';

// The inspector's editing actions: the scale slider and colour picker gestures
// (a whole drag collapses into one undo step), the parameter-row change /
// commit flow for selected shapes (including parametric boolean operands),
// and the shape-rebuild helper the history commands replay through. The
// refreshUI and scheduleSave seams below are closures over later-created
// objects (ui, projects); they are only invoked on user action, after
// initialization.
export function createInspectorActions({
  state,
  lockedSelection,
  getMeshes,
  updateMeasure,
  commitHistory,
  commandScale,
  commandColor,
  commandReshape,
  setColor,
  cloneParams,
  rebuildBoolean,
  history,
  updateHistoryUI,
  refreshUI,
  scheduleSave,
}) {
  // "Before" snapshots for continuous inputs so a whole gesture collapses into
  // a single undo step.
  let scaleBefore = null;
  let colorBefore = null;
  let resizeGesture = null;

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
  // A parametric boolean rebuilds through the CSG worker, so the whole
  // function is async; the boolean branch refreshes measurement itself once
  // the new geometry lands.
  async function rebuildShape(mesh, params) {
    if (mesh.userData.shapeType === "boolean") {
      const ok = await rebuildBoolean(mesh, params);
      if (ok) updateMeasure();
      return ok;
    }
    if (mesh.userData.shapeType !== "text") return rebuildShapeGeometry(mesh, params);
    if (rebuildTextMeshSync(mesh, params)) return true;
    rebuildTextMesh(mesh, params).then(() => {
      refreshUI();
      updateMeasure();
      scheduleSave();
    });
    return true;
  }

  async function onParamChange(params, operandKey = null) {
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
    // The rebuild may run CSG passes in the worker; track it so the commit
    // waits for the geometry (and params) to land before snapshotting.
    const rebuild = rebuildShape(mesh, next);
    resizeGesture.rebuild = rebuild;
    await rebuild;
    updateMeasure();
    scheduleSave();
  }

  async function onParamCommit() {
    if (!resizeGesture) return;
    const { mesh, beforeParams, rebuild } = resizeGesture;
    resizeGesture = null;
    // Let the last in-flight rebuild finish so the after-snapshot is truthful.
    if (rebuild) await rebuild;
    const afterParams = cloneParams(mesh.userData.params);
    if (JSON.stringify(beforeParams) !== JSON.stringify(afterParams)) {
      history.push(commandReshape(mesh, beforeParams, afterParams));
      updateHistoryUI();
    }
  }

  return { onScale, onScaleCommit, onColor, onColorCommit, editableMesh, rebuildShape, onParamChange, onParamCommit };
}
