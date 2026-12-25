import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCommands } from '../src/commands.js';
import { createHistory } from '../src/history.js';
import { createTransformGestures } from '../src/transformGestures.js';

// transformGestures over real commands/history seams with mock controls and
// overlay. Focus: the body-drag path (grab-and-go selection, snapped movement,
// one undo step per drag).

function createHarness() {
  const state = { shapes: [], selected: [], snap: 2 };
  const history = createHistory();
  const calls = { moveGuide: 0, clearGuide: 0, refresh: 0, save: 0, measure: 0, frameDragging: false, order: [] };
  const scene = { objects: [], add(o) { this.objects.push(o); }, remove(o) { this.objects = this.objects.filter((x) => x !== o); } };
  const commands = createCommands({
    scene,
    state,
    history,
    gestureOverlay: { update: () => {} },
    removeShape: (o) => { scene.remove(o); state.shapes = state.shapes.filter((x) => x !== o); },
    rebuildShape: () => true,
    setHole: () => {},
    applyAppearance: () => {},
    applyOnTopGhosts: () => {},
    updateMeasure: () => { calls.measure += 1; },
    refreshUI: () => { calls.refresh += 1; },
    scheduleSave: () => { calls.save += 1; },
    setSelected: (objects) => { state.selected = objects; },
    setHistoryState: () => {},
  });
  const transformControls = { dragging: false, axis: null, addEventListener() {} };
  const gestureOverlay = {
    current: () => null,
    beginTranslate: () => {},
    beginFromGizmo: () => {},
    end: () => {},
    update: () => { calls.order.push('overlay'); },
  };
  const gestures = createTransformGestures({
    transformControls,
    state,
    gestureOverlay,
    history,
    commitHistory: commands.commitHistory,
    updateHistoryUI: () => {},
    captureTransform: commands.captureTransform,
    applyTransform: commands.applyTransform,
    transformsEqual: commands.transformsEqual,
    editableMesh: (o) => o,
    objectBox: () => new THREE.Box3(),
    getSelectionBounds: () => new THREE.Box3(),
    lockedSelection: () => state.selected.some((o) => o.userData.locked === true),
    updateMeasure: () => { calls.measure += 1; calls.order.push('measure'); },
    syncGizmo: () => {},
    refreshUI: () => { calls.refresh += 1; },
    scheduleSave: () => { calls.save += 1; },
    setSelected: (objects) => { state.selected = objects; },
    getSelectionFrame: () => ({
      isDragging: () => calls.frameDragging,
      clearHoverState: () => {},
      snapBasesToPlane: () => {},
      restoreFrameStates: () => {},
    }),
    updateMoveGuide: () => { calls.moveGuide += 1; },
    clearMoveGuide: () => { calls.clearGuide += 1; },
  });
  return { state, history, calls, gestures, commands, transformControls };
}

function makeMesh(x = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial());
  mesh.position.set(x, 1, z);
  mesh.userData = { shapeType: 'box' };
  mesh.updateMatrixWorld(true);
  return mesh;
}

// A raycaster whose ray starts at (x, 10, z) pointing straight down.
function downRay(x, z) {
  return { ray: new THREE.Ray(new THREE.Vector3(x, 10, z), new THREE.Vector3(0, -1, 0)) };
}

test('beginBodyDrag refuses locked shapes and gizmo drags', () => {
  const h = createHarness();
  const mesh = makeMesh();
  mesh.userData.locked = true;
  h.state.shapes.push(mesh);
  assert.equal(h.gestures.beginBodyDrag(mesh, downRay(0, 0), {}), false, 'a locked shape must not drag');

  mesh.userData.locked = false;
  h.transformControls.dragging = true;
  assert.equal(h.gestures.beginBodyDrag(mesh, downRay(0, 0), {}), false, 'the gizmo wins over a body drag');
  h.transformControls.dragging = false;

  assert.equal(h.gestures.beginBodyDrag(mesh, downRay(0, 0), { shiftKey: true }), false, 'Shift builds a selection');
  assert.equal(h.gestures.beginBodyDrag(mesh, downRay(0, 0), {}), true, 'a plain press starts the drag');
  h.gestures.endBodyDrag();
});

test('beginBodyDrag grab-and-go selects the pressed shape', () => {
  const h = createHarness();
  const mesh = makeMesh();
  h.state.shapes.push(mesh);
  assert.deepEqual(h.state.selected, [], 'nothing selected beforehand');

  assert.equal(h.gestures.beginBodyDrag(mesh, downRay(0, 0), {}), true);
  assert.deepEqual(h.state.selected, [mesh], 'pressing an unselected shape must select it');
  h.gestures.endBodyDrag();
});

test('moveBodyDrag snaps the drag delta to the snap step', () => {
  const h = createHarness();
  const mesh = makeMesh();
  h.state.shapes.push(mesh);
  h.gestures.beginBodyDrag(mesh, downRay(0, 0), {});

  h.gestures.moveBodyDrag(downRay(3, 5)); // snap 2 → 4 and 6
  assert.equal(mesh.position.x, 4, 'x snaps to the nearest snap step');
  assert.equal(mesh.position.z, 6, 'z snaps to the nearest snap step');
  assert.equal(mesh.position.y, 1, 'the height never changes');
});

test('endBodyDrag pushes one undo step only when the shape moved', () => {
  const h = createHarness();
  const mesh = makeMesh(1, 1);
  h.state.shapes.push(mesh);

  h.gestures.beginBodyDrag(mesh, downRay(1, 1), {});
  h.gestures.endBodyDrag();
  assert.equal(h.history.canUndo(), false, 'a press without movement must not create history');

  h.gestures.beginBodyDrag(mesh, downRay(1, 1), {});
  h.gestures.moveBodyDrag(downRay(5, 1)); // 1 → 5
  h.gestures.endBodyDrag();
  assert.equal(h.history.canUndo(), true, 'a move must create an undo step');

  h.commands.performUndo();
  assert.deepEqual(mesh.position.toArray(), [1, 1, 1], 'undo restores the pre-drag position');
  h.commands.performRedo();
  assert.deepEqual(mesh.position.toArray(), [5, 1, 1], 'redo re-applies the move');
});

test('beginBodyDrag self-heals a stale session and refuses while the frame is dragging', () => {
  const h = createHarness();
  const mesh = makeMesh();
  h.state.shapes.push(mesh);

  h.gestures.beginBodyDrag(mesh, downRay(0, 0), {});
  assert.equal(h.gestures.beginBodyDrag(mesh, downRay(0, 0), {}), true, 'a second press replaces the stale session');
  h.gestures.endBodyDrag();

  h.calls.frameDragging = true;
  assert.equal(h.gestures.beginBodyDrag(mesh, downRay(0, 0), {}), false, 'the resize frame wins');
});

test('a drag that snaps back to zero movement does not create history', () => {
  const h = createHarness();
  const mesh = makeMesh();
  h.state.shapes.push(mesh);
  h.state.snap = 10;

  h.gestures.beginBodyDrag(mesh, downRay(0, 0), {});
  h.gestures.moveBodyDrag(downRay(3, 0)); // snaps back to 0 → no movement
  h.gestures.endBodyDrag();
  assert.equal(h.history.canUndo(), false, 'a snapped-to-zero drag must not create history');
  assert.deepEqual(mesh.position.toArray(), [0, 1, 0]);
});

test('moveBodyDrag refreshes the measured bounds before the overlay reads them', () => {
  const h = createHarness();
  const mesh = makeMesh();
  h.state.shapes.push(mesh);

  h.gestures.beginBodyDrag(mesh, downRay(0, 0), {});
  h.calls.order.length = 0;
  h.gestures.moveBodyDrag(downRay(6, 0));

  const measureAt = h.calls.order.indexOf('measure');
  const overlayAt = h.calls.order.indexOf('overlay');
  assert.ok(measureAt !== -1 && overlayAt !== -1, 'both seams run during the move');
  assert.ok(
    measureAt < overlayAt,
    'updateMeasure must run before gestureOverlay.update so the move guide reads the fresh selection bounds',
  );
});
