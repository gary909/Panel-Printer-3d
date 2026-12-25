import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCommands } from '../src/commands.js';
import { createHistory } from '../src/history.js';
import { createSelectionOps } from '../src/selectionOps.js';

// selectionOps over a real commands/history pair on a mock scene — the same
// injectable-seam pattern as commands.test.js, but end to end: every action
// is verified through its actual undo command.

function createHarness() {
  const scene = {
    objects: [],
    add(object) { this.objects.push(object); },
    remove(object) { this.objects = this.objects.filter((o) => o !== object); },
    attach(object) { this.objects.push(object); },
  };
  const state = { shapes: [], selected: [], snap: 1 };
  const history = createHistory();
  const boxes = new Map();
  const defaultBox = () => ({ min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 0, z: 10 } });
  const calls = {
    save: 0, refresh: 0, measure: 0, historyState: 0, clipboardState: [],
    toggleHole: [], moveGuide: 0, clearGuide: 0, selected: [], order: [],
  };
  const commands = createCommands({
    scene,
    state,
    history,
    gestureOverlay: { update: () => {} },
    removeShape: (object) => {
      scene.remove(object);
      state.shapes = state.shapes.filter((o) => o !== object);
    },
    rebuildShape: () => true,
    setHole: () => {},
    applyAppearance: () => {},
    applyOnTopGhosts: () => {},
    updateMeasure: () => { calls.measure += 1; },
    refreshUI: () => { calls.refresh += 1; },
    scheduleSave: () => { calls.save += 1; },
    setSelected: (objects) => { calls.selected.push(objects); },
    setHistoryState: () => { calls.historyState += 1; },
  });
  const ops = createSelectionOps({
    state,
    scene,
    getMeshes: (object) => {
      if (object.isMesh) return [object];
      const meshes = [];
      object.traverse((o) => { if (o.isMesh) meshes.push(o); });
      return meshes;
    },
    clearMainPanelFlags: (object) => { delete object.userData.mainPanel; },
    markFreshShapes: () => {},
    refreshMeshAppearance: () => {},
    commitHistory: commands.commitHistory,
    commandAddMany: commands.commandAddMany,
    commandGroup: commands.commandGroup,
    commandUngroup: commands.commandUngroup,
    captureTransform: commands.captureTransform,
    applyTransform: commands.applyTransform,
    transformsEqual: commands.transformsEqual,
    lockedSelection: () => state.selected.some((o) => o.userData && o.userData.locked === true),
    objectBox: (object) => boxes.get(object) || defaultBox(),
    history,
    updateHistoryUI: () => { calls.historyState += 1; },
    updateMeasure: () => { calls.measure += 1; calls.order.push('measure'); },
    onToggleHole: (isHole) => { calls.toggleHole.push(isHole); },
    updateMoveGuide: () => { calls.moveGuide += 1; calls.order.push('moveGuide'); },
    clearMoveGuide: () => { calls.clearGuide += 1; },
    refreshUI: () => { calls.refresh += 1; },
    scheduleSave: () => { calls.save += 1; },
    setSelected: (objects) => {
      state.selected = objects;
      calls.selected.push(objects);
    },
    setClipboardState: (has) => { calls.clipboardState.push(has); },
  });
  return { ops, commands, scene, state, history, calls, boxes };
}

function makeMesh() {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  mesh.userData = { shapeType: 'box', solid: true, params: { w: 1, h: 1, d: 1 } };
  return mesh;
}

function addMesh(harness, mesh) {
  harness.scene.add(mesh);
  harness.state.shapes.push(mesh);
  return mesh;
}

test('duplicate offsets a clone by the snap step and undo removes it', () => {
  const harness = createHarness();
  harness.state.snap = 2;
  const mesh = addMesh(harness, makeMesh());
  mesh.userData.mainPanel = true;
  harness.state.selected = [mesh];

  harness.ops.duplicateSelected();
  assert.equal(harness.state.shapes.length, 2, 'the clone must be added');
  const clone = harness.state.shapes.find((o) => o !== mesh);
  assert.equal(clone.position.x, 2, 'the clone must be offset by the snap step');
  assert.equal(clone.userData.locked, false, 'the clone must be unlocked');
  assert.equal(clone.userData.mainPanel, undefined, 'the clone must not inherit the main-panel flag');

  harness.commands.performUndo();
  assert.equal(harness.state.shapes.length, 1, 'undo must remove the clone');

  harness.commands.performRedo();
  assert.equal(harness.state.shapes.length, 2, 'redo must restore the clone');
});

test('copy then paste adds a deserialized copy and undo removes it', async () => {
  const harness = createHarness();
  const mesh = addMesh(harness, makeMesh());
  mesh.userData.transparent = false;
  mesh.userData.locked = true;
  harness.state.selected = [mesh];

  harness.ops.copySelected();
  assert.deepEqual(harness.calls.clipboardState, [true], 'copy must announce the clipboard');

  harness.state.selected = [];
  await harness.ops.pasteClipboard();
  assert.equal(harness.state.shapes.length, 2, 'paste must add the clipboard objects');
  const pasted = harness.state.shapes.find((o) => o !== mesh);
  assert.equal(pasted.userData.locked, false, 'pasted objects must be unlocked');
  assert.equal(pasted.userData.shapeType, 'box', 'the pasted object must be deserialized');

  harness.commands.performUndo();
  assert.equal(harness.state.shapes.length, 1, 'undo must remove the pasted objects');
});

test('group consumes the shapes and undo/redo round-trips', () => {
  const harness = createHarness();
  const a = addMesh(harness, makeMesh());
  const b = addMesh(harness, makeMesh());
  harness.state.selected = [a, b];

  harness.ops.groupSelected();
  assert.equal(harness.state.shapes.length, 1, 'group must consume the shapes');
  const group = harness.state.shapes[0];
  assert.equal(group.isGroup, true, 'the remaining object must be a group');
  assert.equal(group.children.length, 2, 'the group must hold both shapes');

  harness.commands.performUndo();
  assert.equal(harness.state.shapes.length, 2, 'undo must restore the shapes');

  harness.commands.performRedo();
  assert.equal(harness.state.shapes.length, 1, 'redo must re-group');
});

test('ungroup restores the children and undo re-groups', () => {
  const harness = createHarness();
  const a = makeMesh();
  const b = makeMesh();
  const group = new THREE.Group();
  group.add(a, b);
  addMesh(harness, group);
  harness.state.selected = [group];

  harness.ops.ungroupSelected();
  assert.equal(harness.state.shapes.length, 2, 'ungroup must restore the children');
  assert.ok(harness.state.shapes.includes(a) && harness.state.shapes.includes(b));

  harness.commands.performUndo();
  assert.equal(harness.state.shapes.length, 1, 'undo must restore the group');
  assert.equal(harness.state.shapes[0].isGroup, true);
});

test('alignSelection shifts both shapes and undo restores their positions', () => {
  const harness = createHarness();
  const a = addMesh(harness, makeMesh());
  const b = addMesh(harness, makeMesh());
  a.position.set(0, 0, 0);
  b.position.set(30, 0, 0);
  harness.boxes.set(a, { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 0, z: 10 } });
  harness.boxes.set(b, { min: { x: 30, y: 0, z: 0 }, max: { x: 40, y: 0, z: 10 } });
  harness.state.selected = [a, b];
  const before = [a.position.x, b.position.x];

  harness.ops.alignSelection('x', 'min');
  assert.equal(a.position.x, 0, 'the already-min shape must stay put');
  assert.equal(b.position.x, 0, 'the other shape must move to the aligned min edge');

  harness.commands.performUndo();
  assert.equal(a.position.x, before[0], 'undo must restore the first shape');
  assert.equal(b.position.x, before[1], 'undo must restore the second shape');
});

test('dropSelection grounds elevated shapes and undo lifts them back', () => {
  const harness = createHarness();
  const mesh = addMesh(harness, makeMesh());
  mesh.position.y = 20;
  harness.boxes.set(mesh, { min: { x: 0, y: 5, z: 0 }, max: { x: 10, y: 25, z: 10 }, isEmpty: () => false });
  harness.state.selected = [mesh];

  harness.ops.dropSelection();
  assert.equal(mesh.position.y, 15, 'drop must lower the shape by its box min height');

  harness.commands.performUndo();
  assert.equal(mesh.position.y, 20, 'undo must lift the shape back');
});

test('a nudge burst collapses into a single undo step', () => {
  const harness = createHarness();
  const mesh = addMesh(harness, makeMesh());
  harness.state.selected = [mesh];

  harness.ops.onNudge(2, 0);
  harness.ops.onNudge(2, 0);
  harness.ops.onNudge(2, 0);
  assert.equal(mesh.position.x, 6, 'each nudge must move the shape');
  assert.equal(harness.calls.moveGuide, 3, 'the move guide must follow the nudges');

  harness.ops.onNudgeEnd();
  assert.equal(harness.calls.clearGuide, 1, 'ending the burst must clear the guide');

  harness.commands.performUndo();
  assert.equal(mesh.position.x, 0, 'one undo must revert the whole burst');
});

test('onNudge refreshes the measured bounds before the move guide reads them', () => {
  const harness = createHarness();
  const mesh = addMesh(harness, makeMesh());
  harness.state.selected = [mesh];

  harness.ops.onNudge(1, 0);

  const measureAt = harness.calls.order.indexOf('measure');
  const guideAt = harness.calls.order.indexOf('moveGuide');
  assert.ok(measureAt !== -1 && guideAt !== -1, 'both seams run during a nudge');
  assert.ok(
    measureAt < guideAt,
    'updateMeasure must run before updateMoveGuide so the guide reads the fresh selection bounds',
  );
});

test('toggleHoleShortcut flips the primary shape to the opposite state', () => {
  const harness = createHarness();
  const mesh = addMesh(harness, makeMesh());
  harness.state.selected = [mesh];

  harness.ops.toggleHoleShortcut();
  assert.deepEqual(harness.calls.toggleHole, [true], 'a solid shape must flip toward the hole state');

  mesh.userData.solid = false;
  harness.ops.toggleHoleShortcut();
  assert.deepEqual(harness.calls.toggleHole, [true, false], 'a hole must flip back toward solid');
});

test('selectAll hands every shape to the selection seam', () => {
  const harness = createHarness();
  const a = addMesh(harness, makeMesh());
  const b = addMesh(harness, makeMesh());

  harness.ops.selectAll();
  assert.equal(harness.state.selected.length, 2);
  assert.ok(harness.state.selected.includes(a) && harness.state.selected.includes(b));
});
