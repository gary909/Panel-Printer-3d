import * as THREE from 'three';
import { SHAPE_DEFS, bakeScaleIntoParams, rebuildShapeGeometry } from './shapes.js';
import { applyCornerScale, applyHeightScale, resetSnapshots } from './selectionResize.js';
import { FRAME_MIN_SIZE } from './selectionFrame.js';

// Where the pointer ray crosses a horizontal plane at `y`. Shared by the body
// drag here and by the ruler, placement and frame controllers in main.js.
export function horizontalPoint(raycaster, y) {
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
  return raycaster.ray.intersectPlane(plane, new THREE.Vector3());
}


// The three ways a user moves or resizes shapes, each driving the gesture
// overlay's rulers and collapsing into a single undo step:
//   1. gizmo drags (the translate / rotate / scale handles),
//   2. the inspector Size & Position fields (typed edits),
//   3. the body drag (press a shape and slide it across the floor).
// The seams below are closures over later-created objects (ui, interaction,
// selectionFrame, placementController); they are only invoked on user action,
// after initialization.
export function createTransformGestures({
  transformControls,
  state,
  gestureOverlay,
  history,
  commitHistory,
  updateHistoryUI,
  captureTransform,
  applyTransform,
  transformsEqual,
  editableMesh,
  objectBox,
  getSelectionBounds,
  lockedSelection,
  updateMeasure,
  syncGizmo,
  refreshUI,
  scheduleSave,
  setSelected,
  getSelectionFrame,
  updateMoveGuide,
  clearMoveGuide,
}) {
  // ---- gizmo drags -----------------------------------------------------------

  let gizmoBefore = null;

  transformControls.addEventListener('objectChange', () => {
    refreshUI();
    updateMeasure();
    gestureOverlay.update();
  });

  transformControls.addEventListener('mouseDown', () => {
    const obj = transformControls.object;
    if (obj) {
      gizmoBefore = captureTransform(obj);
      gestureOverlay.beginFromGizmo({
        mode: transformControls.mode,
        startPos: obj.position.clone(),
        startQuat: obj.quaternion.clone(),
        startScale: obj.scale.clone(),
        startBox: objectBox(obj).clone(),
        startParams: editableMesh(obj) ? { ...obj.userData.params } : null,
      });
    }
  });

  transformControls.addEventListener('mouseUp', () => { void onGizmoMouseUp(); });

  async function onGizmoMouseUp() {
    const obj = transformControls.object;
    if (obj && gizmoBefore) {
      const after = captureTransform(obj);
      const transformed = !transformsEqual(gizmoBefore, after);

      const activeGesture = gestureOverlay.current();
      // On a scale gesture, fold the gizmo scale into the shape's dimensions so the
      // inspector Width/Height/Depth stay in sync, then reset the scale to 1×.
      if (transformed && activeGesture && activeGesture.mode === 'scale' && activeGesture.startParams && (await bakeScaleIntoParams(obj))) {
        commitHistory(
          commandScaleBake(
            obj,
            { params: activeGesture.startParams, transform: gizmoBefore },
            { params: { ...obj.userData.params }, transform: captureTransform(obj) }
          ),
          { refresh: true, measure: true, ruler: true },
        );
        gizmoBefore = null;
        gestureOverlay.end();
        return;
      }

      if (transformed) {
        commitHistory(commandTransform(obj, gizmoBefore, after));
      }
    }
    gizmoBefore = null;
    gestureOverlay.end();
    updateMeasure();
    gestureOverlay.update();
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

  // ---- inspector size / position fields ---------------------------------------
  // A live edit typed into the Size & Position fields.

  let transformGesture = null;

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
    const isSize = axis === 'w' || axis === 'd' || axis === 'h';
    const gesture = beginTransformGesture(isSize ? 'size' : 'position');
    if (isSize) {
      const box = gesture.box;
      if (box.isEmpty()) return;
      const target = Math.max(FRAME_MIN_SIZE, valueMm);
      resetSnapshots(gesture.entries); // rebuild from the pre-edit state so repeated keys can't drift
      if (axis === 'h') {
        applyHeightScale(gesture.entries, box.min.y, target / Math.max(1e-4, box.max.y - box.min.y));
      } else if (axis === 'w') {
        const sx = target / Math.max(1e-4, box.max.x - box.min.x);
        applyCornerScale(gesture.entries, new THREE.Vector3(box.min.x, box.min.y, box.min.z), sx, 1);
      } else {
        const sz = target / Math.max(1e-4, box.max.z - box.min.z);
        applyCornerScale(gesture.entries, new THREE.Vector3(box.min.x, box.min.y, box.min.z), 1, sz);
      }
      getSelectionFrame().snapBasesToPlane(gesture.entries);
    } else {
      const delta = valueMm - gesture.origin[axis];
      gesture.entries.forEach(({ object, position }) => {
        object.position.set(
          axis === 'x' ? position.x + delta : position.x,
          axis === 'y' ? position.y + delta : position.y,
          axis === 'z' ? position.z + delta : position.z
        );
      });
    }
    updateMeasure();
    refreshUI();
    if (!isSize && (axis === 'x' || axis === 'z')) updateMoveGuide();
    if (committed) commitTransformGesture();
  }

  async function commitTransformGesture() {
    if (!transformGesture) return;
    const gesture = transformGesture;
    transformGesture = null;
    // Fold any scale into the shape params so the dimension fields stay truthful.
    if (gesture.kind === 'size') {
      for (const { object, position } of gesture.entries) {
        const finalPosition = object.position.clone();
        const baseBefore = new THREE.Box3().setFromObject(object).min.y;
        object.position.copy(position);
        if (object.userData.params && SHAPE_DEFS[object.userData.shapeType]) await bakeScaleIntoParams(object);
        object.position.copy(finalPosition);
        const baseAfter = new THREE.Box3().setFromObject(object).min.y;
        object.position.y += baseBefore - baseAfter;
      }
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
      history.push({ undo: () => getSelectionFrame().restoreFrameStates(before), redo: () => getSelectionFrame().restoreFrameStates(after) });
      updateHistoryUI();
    }
    syncGizmo();
    refreshUI();
    updateMeasure();
    clearMoveGuide();
    scheduleSave();
  }


  // ---- body drag ----------------------------------------------------------------
  // Press a shape and slide it across the floor. Vertical movement is impossible
  // by construction: only x/z are ever written.

  let bodyDrag = null;

  function beginBodyDrag(object, raycaster, event) {
    if (bodyDrag !== null) endBodyDrag(); // self-healing: never inherit a stale session
    if (getSelectionFrame().isDragging()) return false;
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
    if (state.selected.includes(object) === false) setSelected([object]);
    if (state.selected.length === 0) return false;
    bodyDrag = {
      planeY,
      start,
      entries: state.selected.map((o) => ({ object: o, before: captureTransform(o) })),
    };
    gestureOverlay.beginTranslate(bodyDrag.entries[0].before.position);
    getSelectionFrame().clearHoverState();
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
    // Measure first: updateMeasure invalidates the shared selection-bounds cache
    // the overlay's move guide reads, so the guide tracks the current position
    // instead of trailing one pointer event behind. Mirrors the gizmo order.
    updateMeasure();
    gestureOverlay.update();
    refreshUI();
  }

  function endBodyDrag() {
    if (bodyDrag === null) return;
    const entries = bodyDrag.entries;
    bodyDrag = null;
    gestureOverlay.end();
    gestureOverlay.update(); // hides the ruler groups
    const objects = entries.map((entry) => entry.object);
    const before = entries.map((entry) => entry.before);
    const moved = objects.some((object, i) => object.position.equals(before[i].position) === false);
    if (moved) {
      const after = objects.map((object) => captureTransform(object));
      history.push({
        undo: () => {
          objects.forEach((object, i) => applyTransform(object, before[i]));
          refreshUI();
          updateMeasure();
          scheduleSave();
        },
        redo: () => {
          objects.forEach((object, i) => applyTransform(object, after[i]));
          refreshUI();
          updateMeasure();
          scheduleSave();
        },
      });
      updateHistoryUI();
    }
    refreshUI();
    updateMeasure();
    scheduleSave();
  }


  return { beginBodyDrag, moveBodyDrag, endBodyDrag, onTransformField };
}
