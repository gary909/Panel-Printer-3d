import * as THREE from 'three';
import { serializeScene, deserializeScene } from './save.js';

// Selection organization: duplicate, clipboard copy / paste, grouping and
// ungrouping. Every action lands in history as a single undo step — added
// objects undo through the delete command. The setSelected and
// setClipboardState seams below are closures over later-created objects
// (interaction, ui); they are only invoked on user action, after
// initialization.
export function createSelectionOps({
  state,
  scene,
  getMeshes,
  clearMainPanelFlags,
  markFreshShapes,
  refreshMeshAppearance,
  commitHistory,
  commandDelete,
  commandGroup,
  commandUngroup,
  lockedSelection,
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
    commitHistory(commandDelete(clones));
  }

  function copySelected() {
    if (!state.selected.length) return;
    clipboard = serializeScene(state.selected);
    setClipboardState(true);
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

    setSelected(objects);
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

  return { duplicateSelected, copySelected, pasteClipboard, groupSelected, ungroupSelected };
}
