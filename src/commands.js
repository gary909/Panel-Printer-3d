// Undo/redo plumbing for every editing command: the transform snapshot
// helpers, the shared completion sequence (commitHistory), the command
// factories that pair each edit with its inverse, and the undo/redo actions
// themselves. The seams below are closures over later-created objects (ui,
// interaction, projects); they are only invoked on user action, after
// initialization.
export function createCommands({
  scene,
  state,
  history,
  gestureOverlay,
  removeShape,
  rebuildShape,
  setHole,
  applyAppearance,
  applyOnTopGhosts,
  updateMeasure,
  refreshUI,
  scheduleSave,
  setSelected,
  setHistoryState,
}) {
  // ---- transform snapshots ----------------------------------------------------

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

  // A hole's material carries the red cutter tint, so the real colour rides
  // along in userData and is restored from there on undo.
  function setColor(mesh, hex) {
    mesh.userData._prevColor = hex;
    mesh.material.color.setHex(hex);
    applyAppearance(mesh);
  }

  // ---- the shared completion sequence ------------------------------------------

  // Most editing commands share the same completion sequence. Centralising it
  // keeps every command consistent: history first, then history UI, then
  // autosave, with optional command-specific refreshes.
  function commitHistory(command, { refresh = false, measure = false, ruler = false } = {}) {
    if (command) history.push(command);
    updateHistoryUI();
    scheduleSave();
    if (refresh) refreshUI();
    if (measure) updateMeasure();
    if (ruler) gestureOverlay.update();
  }

  // ---- command factories --------------------------------------------------------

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

  // The inverse of commandDelete: for flows that ADD objects to the scene
  // (duplicate, paste). Undo removes them again, redo puts them back.
  function commandAddMany(meshes) {
    return {
      undo: () => meshes.forEach(removeShape),
      redo: () => {
        meshes.forEach((m) => {
          scene.add(m);
          state.shapes.push(m);
        });
      },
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

  // ---- undo / redo --------------------------------------------------------------

  function updateHistoryUI() {
    setHistoryState(history.canUndo(), history.canRedo());
  }

  function performUndo() {
    if (!history.canUndo()) return;
    history.undo();
    setSelected([]);
    applyOnTopGhosts();
    updateHistoryUI();
    scheduleSave();
  }

  function performRedo() {
    if (!history.canRedo()) return;
    history.redo();
    setSelected([]);
    applyOnTopGhosts();
    updateHistoryUI();
    scheduleSave();
  }

  return {
    captureTransform,
    applyTransform,
    transformsEqual,
    setColor,
    commitHistory,
    updateHistoryUI,
    performUndo,
    performRedo,
    commandAdd,
    commandAddMany,
    commandDelete,
    commandBoolean,
    commandAutoSubtract,
    commandScale,
    commandColor,
    commandHole,
    commandTransparent,
    commandGroup,
    commandUngroup,
    commandReshape,
  };
}
