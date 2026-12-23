import { processImageFile } from './reference.js';
import { rebuildShapeGeometry } from './shapes.js';

// Editing gestures for a selected reference image: upload / replace the
// picture, and the aspect / opacity / on-top / facing parameter tweaks. A
// whole drag of any control collapses into one undo step, exactly like the
// inspector's other continuous gestures. The refreshUI and scheduleSave seams
// below are closures over later-created objects (ui, projects); they are only
// invoked on user action, after initialization.
export function createReferenceEditing({
  state,
  lockedSelection,
  applyOnTopGhosts,
  updateMeasure,
  commitHistory,
  commandReshape,
  history,
  updateHistoryUI,
  refreshUI,
  scheduleSave,
}) {
  let referenceGesture = null;

  function referenceMesh() {
    const object = state.selected[0];
    return object && object.userData.referenceImage === true ? object : null;
  }

  async function commitReferenceGesture() {
    if (!referenceGesture) return;
    const { mesh, before, rebuild } = referenceGesture;
    referenceGesture = null;
    // Let the last in-flight rebuild finish so the after-snapshot is truthful.
    if (rebuild) await rebuild;
    const after = { ...mesh.userData.params };
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      history.push(commandReshape(mesh, before, after));
      updateHistoryUI();
    }
    refreshUI();
  }

  async function onReferenceParam(patch, commit = false) {
    if (lockedSelection()) return;
    const mesh = referenceMesh();
    if (!mesh) return;
    if (!referenceGesture || referenceGesture.mesh !== mesh) {
      referenceGesture = { mesh, before: { ...mesh.userData.params } };
    }
    // The rebuild may run CSG passes in the worker; track it so the commit
    // waits for the geometry (and params) to land before snapshotting.
    const rebuild = rebuildShapeGeometry(mesh, { ...mesh.userData.params, ...patch });
    referenceGesture.rebuild = rebuild;
    await rebuild;
    if (patch.onTop !== undefined) applyOnTopGhosts();
    updateMeasure();
    scheduleSave();
    if (commit) await commitReferenceGesture();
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
    await rebuildShapeGeometry(mesh, params);
    updateMeasure();
    commitHistory(commandReshape(mesh, before, { ...mesh.userData.params }));
  }

  return { onReferenceImage, onReferenceParam };
}
