import * as THREE from 'three';
import { serializeScene, deserializeScene } from './save.js';

// Selection operations: duplicate, clipboard copy / paste, grouping and
// ungrouping, plus the selection-wide adjustments — arrow-key nudges, align
// and drop-to-plane. Every action lands in history as a single undo step —
// added objects undo through the add command. The setSelected,
// setClipboardState, refreshUI, updateMoveGuide and clearMoveGuide seams
// below are closures over later-created objects (interaction, ui,
// placementController); they are only invoked on user action, after
// initialization.
export function createSelectionOps({
  state,
  scene,
  getMeshes,
  clearMainPanelFlags,
  markFreshShapes,
  refreshMeshAppearance,
  commitHistory,
  commandAddMany,
  commandGroup,
  commandUngroup,
  captureTransform,
  applyTransform,
  transformsEqual,
  lockedSelection,
  objectBox,
  history,
  updateHistoryUI,
  updateMeasure,
  onToggleHole,
  updateMoveGuide,
  clearMoveGuide,
  refreshUI,
  scheduleSave,
  setSelected,
  setClipboardState,
}) {
  let clipboard = null;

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
    setSelected(clones);
    markFreshShapes(clones);
    commitHistory(commandAddMany(clones));
  }

  function copySelected() {
    if (!state.selected.length) return;
    clipboard = serializeScene(state.selected);
    setClipboardState(true);
  }

  async function pasteClipboard() {
    if (!clipboard) return;
    let objects;
    try {
      // Restoring a legacy rack panel regenerates it through the CSG worker,
      // so the clipboard restore is asynchronous.
      objects = await deserializeScene(clipboard);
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

    setSelected(objects);
    markFreshShapes(objects);
    commitHistory(commandAddMany(objects));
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
    setSelected([group]);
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

    setSelected(restored);
    commitHistory(commandUngroup(entries));
  }

  function selectAll() {
    setSelected([...state.shapes]);
  }

  // Arrow-key nudges collapse into a single undo step for the whole burst.
  let nudgeGesture = null;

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
    // Refresh the measured fields first: updateMeasure also invalidates the
    // selection-bounds cache that the move guide reads.
    updateMeasure();
    updateMoveGuide();
    scheduleSave();
  }

  function onNudgeEnd() {
    if (!nudgeGesture) return;
    clearMoveGuide();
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
    refreshUI();
    updateMeasure();
  }

  return {
    duplicateSelected,
    copySelected,
    pasteClipboard,
    groupSelected,
    ungroupSelected,
    selectAll,
    onNudge,
    onNudgeEnd,
    toggleHoleShortcut,
    alignSelection,
    dropSelection,
  };
}
