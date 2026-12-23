import * as THREE from "three";
import { SHAPE_DEFS, rebuildShapeGeometry, bakeScaleIntoParams } from "./shapes.js";
import {
  updateResizeFrame,
  pickResizeHandle,
  setHoveredResizeHandle,
  showResizeMeasures,
  hideResizeMeasures,
  showRotationChip,
  hideRotationChip,
} from "./resizeFrame.js";
import { cornerPoints, cornerTarget, heightTarget, applyCornerScale, applyHeightScale, EDGE_HANDLES, edgeTarget } from "./selectionResize.js";
import { pickRotationHandle, setHoveredRotationHandle, updateRotationHandles } from "./rotationHandles.js";
import { pickLineHandle, setHoveredLineHandle, updateLineHandles } from "./lineHandles.js";
import { yawAngle, snapAngle, applyRotation, restoreRotations } from "./selectionRotate.js";
import { formatLength, getUnit } from "./settings.js";

// Inspector size fields share the frame's minimum dimension, so the exported
// constant keeps both paths from drifting apart.
export const FRAME_MIN_SIZE = 1;

// Owns the on-selection transform handles: the resize frame, the curved rotation
// arrows, a selected line's endpoint handles and the drags they start. main.js
// keeps the object3d factories here because scene composition, ink settings and
// the line-draw start marker are shared with the rest of the editor.
export function createSelectionFrame({
  state,
  settings,
  view,
  renderer,
  resizeFrame,
  rotationHandles,
  lineHandles,
  history,
  getSelectionBounds,
  isSelectionLocked,
  isGizmoVisible,
  getGizmoMode,
  isShiftHeld,
  getSelectedLine,
  getLineEndpoints,
  isLineHandle,
  constrainLineEndpoint,
  lineYawFromDelta,
  horizontalPoint,
  minLineLength,
  rotationSnapDeg,
  pitchDegPerPixel,
  rollDegPerPixel,
  updateLineHint,
  updateRotateHint,
  setRotateDragActive,
  detachGizmo,
  syncGizmo,
  updateMeasure,
  refresh,
  scheduleSave,
  updateHistoryUI,
  getPlacement,
  updateLineDrawStart,
}) {
  // ---- resize frame -----------------------------------------------------------

  const RULER_OUTSET_PX = 16; // corner dimension lines sit this far outside the outline
  let frameDrag = null;
  let lineDrag = null;
  let activeHandle = null;
  let rotationExpandedAxis = null; // "yaw" or "tilt" while that arrow is in use
  let arrowsShown = false; // last frame's arrow visibility, for clearing hover ink

  function selectionFrameVisible() {
    return state.selected.length > 0 && isSelectionLocked() === false;
  }

  // The curved rotate arrows sit right where the move and scale gizmos want to put
  // their arms, so they step aside while either is lit and come back when it is
  // dismissed.
  function rotationArrowsVisible(selected) {
    const gizmoInTheWay = isGizmoVisible() === true && (getGizmoMode() === "translate" || getGizmoMode() === "scale");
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
    const line = selected ? getSelectedLine() : null;
    const showArrows = rotationArrowsVisible(selected);
    updateResizeFrame(resizeFrame, {
      box,
      camera: view.camera,
      viewportHeight: renderer.domElement.clientHeight,
      // A single selected line uses its two endpoint handles instead of the
      // generic bounding-box handles.
      visible: selected && !line,
    });
    if (line) {
      const endpoints = getLineEndpoints(line);
      updateLineHandles(lineHandles, {
        start: endpoints.start,
        end: endpoints.end,
        camera: view.camera,
        viewportHeight: renderer.domElement.clientHeight,
        visible: true,
      });
    } else {
      updateLineHandles(lineHandles, { visible: false });
    }
    updateRotationHandles(rotationHandles, {
      box,
      camera: view.camera,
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
    const placement = getPlacement();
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
    const viewSpec = {
      camera: view.camera,
      viewportWidth: renderer.domElement.clientWidth,
      viewportHeight: renderer.domElement.clientHeight,
      centre,
    };
    if (id === "top") {
      showResizeMeasures(resizeFrame, {
        ...viewSpec,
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
      showResizeMeasures(resizeFrame, { ...viewSpec, measures: [spec] });
      return;
    }
    const point = cornerPoints(box)[id];
    if (!point) return;
    const oppositeX = id === "nw" || id === "sw" ? box.max.x : box.min.x;
    const oppositeZ = id === "nw" || id === "ne" ? box.max.z : box.min.z;
    // One chip per edge line; sizes and gaps are in screen pixels, not world units.
    showResizeMeasures(resizeFrame, {
      ...viewSpec,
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
      view.camera.getWorldDirection(normal);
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
    if (view.camera.isOrthographicCamera) return ((view.camera.top - view.camera.bottom) / view.camera.zoom) / vh;
    return (2 * view.camera.position.distanceTo(point) * Math.tan(THREE.MathUtils.degToRad(view.camera.fov) / 2)) / vh;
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
    const outward = view.camera.getWorldDirection(new THREE.Vector3());
    outward.y = 0;
    if (outward.lengthSq() < 1e-6) outward.set(0, 0, 1);
    outward.normalize().negate();
    const reach = Math.abs(outward.x) * ((box.max.x - box.min.x) / 2) + Math.abs(outward.z) * ((box.max.z - box.min.z) / 2);
    const base = new THREE.Vector3(centre.x, box.min.y, centre.z).addScaledVector(outward, reach + 60 * pixelsToWorld(centre));
    const along = new THREE.Vector3(-outward.z, 0, outward.x).multiplyScalar(0.4);
    showRotationChip(resizeFrame, {
      camera: view.camera,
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
    refresh();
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

  async function restoreLineEndpointState(mesh, state) {
    if (state.params && mesh.userData.params) {
      mesh.userData.params = { ...state.params };
      await rebuildShapeGeometry(mesh, mesh.userData.params);
    }
    mesh.position.copy(state.position);
    mesh.quaternion.copy(state.quaternion);
    mesh.scale.copy(state.scale);
    refresh();
    updateMeasure();
    scheduleSave();
  }

  function startLineEndpointDrag(id, raycaster) {
    const mesh = getSelectedLine();
    if (!mesh || mesh.userData.locked === true) return;
    const endpoints = getLineEndpoints(mesh);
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
    const shift = isShiftHeld() || (event && event.shiftKey === true);
    const end = constrainLineEndpoint(
      { x: fixed.x, z: fixed.z },
      { x: point.x, z: point.z },
      { shift, step: state.snap }
    );
    if (!end || end.length < minLineLength) return;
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
      length: Math.max(minLineLength, worldLength / scaleX),
    });
    refresh();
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
    refresh();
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
      setRotateDragActive(true);
      updateRotateHint();
    }
    detachGizmo();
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
        // Vertical drag tilts the selection: about pitchDegPerPixel degrees per pixel.
        // Drag up (forwards) tips the object away from the viewer.
        raw = ((event ? event.clientY : startY) - startY) * THREE.MathUtils.degToRad(pitchDegPerPixel);
      } else if (key === "turnZ") {
        // Horizontal drag leans the selection: dragging right tips the top towards
        // +X, which is a negative turn about +Z.
        raw = ((event ? event.clientX : startX) - startX) * THREE.MathUtils.degToRad(-rollDegPerPixel);
      } else {
        const point = rotationPoint(raycaster, centre, axis);
        if (!point) return;
        raw = yawAngle(centre, point) - startAngle;
      }
      let delta = Math.atan2(Math.sin(raw), Math.cos(raw));
      if (isShiftHeld()) delta = snapAngle(delta, THREE.MathUtils.degToRad(rotationSnapDeg));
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

  async function restoreFrameStates(states) {
    for (const { object, position, scale, params } of states) {
      if (params && object.userData.params) {
        object.userData.params = { ...params };
        await rebuildShapeGeometry(object, object.userData.params);
      }
      object.position.copy(position);
      object.scale.copy(scale);
    }
    syncGizmo();
    refresh();
    updateMeasure();
    scheduleSave();
  }

  async function frameDragEnd() {
    if (lineDrag) {
      endLineEndpointDrag();
      return;
    }
    if (frameDrag === null) return;
    if (frameDrag.rotate) {
      rotationExpandedAxis = null;
      // Let the tip fade back down now the arrow has been released.
      setRotateDragActive(false);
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
      refresh();
      updateMeasure();
      scheduleSave();
      return;
    }
    const { snapshots } = frameDrag;
    for (const { object, position } of snapshots) {
      const finalPosition = object.position.clone();
      const baseBefore = new THREE.Box3().setFromObject(object).min.y;
      // Bake against the pre-drag position so the lift baked into params matches the original,
      // then restore the position the drag produced and pin the world base exactly.
      object.position.copy(position);
      if (object.userData.params && SHAPE_DEFS[object.userData.shapeType]) await bakeScaleIntoParams(object);
      object.position.copy(finalPosition);
      const baseAfter = new THREE.Box3().setFromObject(object).min.y;
      object.position.y += baseBefore - baseAfter;
    }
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
    refresh();
    updateMeasure();
    scheduleSave();
  }

  function pickHandle(raycaster) {
    const lineHandle = pickLineHandle(lineHandles, raycaster);
    if (lineHandle) return lineHandle;
    if (selectionFrameVisible() === false) return null;
    return pickResizeHandle(resizeFrame, raycaster) ?? pickRotationHandle(rotationHandles, raycaster);
  }

  // The body drag owns the pointer from here on, so the last hovered handle must
  // not keep its tint or readout alive underneath the move.
  function clearHoverState() {
    activeHandle = null;
    hideResizeMeasures(resizeFrame);
    hideRotationChip(resizeFrame);
  }

  return {
    updateFromSelection: updateFrameFromSelection,
    handleHover: frameHandleHover,
    dragStart: frameDragStart,
    dragMove: frameDragMove,
    dragEnd: frameDragEnd,
    pickHandle,
    isDragging: () => frameDrag !== null,
    isLineDragging: () => lineDrag !== null,
    clearHoverState,
    restoreFrameStates,
    snapBasesToPlane,
  };
}

