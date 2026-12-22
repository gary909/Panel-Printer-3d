import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCommands } from '../src/commands.js';
import { createHistory } from '../src/history.js';

// createCommands is a factory over injectable seams, so the whole command
// layer can be exercised with a tiny fake scene/state. These tests lock in
// the undo semantics — in particular commandAddMany, the fix for undo of
// duplicate/paste spawning extra copies.

function createHarness() {
  const scene = {
    objects: [],
    add(object) { this.objects.push(object); },
    remove(object) { this.objects = this.objects.filter((o) => o !== object); },
  };
  const state = { shapes: [] };
  const history = createHistory();
  const calls = { save: 0, refresh: 0, measure: 0, ruler: 0, selected: [], historyState: [] };
  const commands = createCommands({
    scene,
    state,
    history,
    gestureOverlay: { update: () => { calls.ruler += 1; } },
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
    setHistoryState: (canUndo, canRedo) => { calls.historyState.push([canUndo, canRedo]); },
  });
  return { commands, scene, state, history, calls };
}

function makeMesh() {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  mesh.userData = { shapeType: 'box' };
  return mesh;
}

function addMesh(harness, mesh) {
  harness.scene.add(mesh);
  harness.state.shapes.push(mesh);
  return mesh;
}

test('commandAddMany undo removes added meshes and redo puts them back', () => {
  const harness = createHarness();
  const a = addMesh(harness, makeMesh());
  const b = addMesh(harness, makeMesh());
  const command = harness.commands.commandAddMany([a, b]);

  command.undo();
  assert.equal(harness.state.shapes.includes(a), false, 'undo must remove the added meshes');
  assert.equal(harness.state.shapes.includes(b), false, 'undo must remove the added meshes');

  command.redo();
  assert.equal(harness.state.shapes.includes(a), true, 'redo must re-add the meshes');
  assert.equal(harness.state.shapes.includes(b), true, 'redo must re-add the meshes');
});

test('commandDelete undo re-adds removed meshes and redo removes them again', () => {
  const harness = createHarness();
  const mesh = addMesh(harness, makeMesh());
  harness.scene.remove(mesh);
  harness.state.shapes = harness.state.shapes.filter((o) => o !== mesh);
  const command = harness.commands.commandDelete([mesh]);

  command.undo();
  assert.equal(harness.state.shapes.includes(mesh), true, 'undo must restore the deleted mesh');

  command.redo();
  assert.equal(harness.state.shapes.includes(mesh), false, 'redo must remove the mesh again');
});

test('commandAdd undo removes and redo re-adds a single mesh', () => {
  const harness = createHarness();
  const mesh = addMesh(harness, makeMesh());
  const command = harness.commands.commandAdd(mesh);

  command.undo();
  assert.equal(harness.state.shapes.includes(mesh), false);
  command.redo();
  assert.equal(harness.state.shapes.includes(mesh), true);
});

test('commitHistory pushes, updates the history UI, saves, and honours its flags', () => {
  const harness = createHarness();
  const before = harness.calls;
  const command = harness.commands.commandAdd(addMesh(harness, makeMesh()));

  harness.commands.commitHistory(command, { refresh: true, measure: true, ruler: true });
  assert.equal(harness.history.canUndo(), true, 'the command must be on the undo stack');
  assert.equal(before.historyState.length, 1, 'the history UI must be updated once');
  assert.equal(before.save, 1, 'an autosave must be scheduled');
  assert.equal(before.refresh, 1, 'the refresh flag must run ui.refresh');
  assert.equal(before.measure, 1, 'the measure flag must run updateMeasure');
  assert.equal(before.ruler, 1, 'the ruler flag must run gestureOverlay.update');
});

test('performUndo and performRedo replay commands and clear the selection', () => {
  const harness = createHarness();
  const mesh = addMesh(harness, makeMesh());
  harness.commands.commitHistory(harness.commands.commandAddMany([mesh]));

  harness.commands.performUndo();
  assert.equal(harness.state.shapes.includes(mesh), false, 'undo must replay the command');
  assert.deepEqual(harness.calls.selected.at(-1), [], 'undo must clear the selection');

  harness.commands.performRedo();
  assert.equal(harness.state.shapes.includes(mesh), true, 'redo must replay the command');
  assert.deepEqual(harness.calls.selected.at(-1), [], 'redo must clear the selection');
});

test('captureTransform, applyTransform and transformsEqual round-trip a mesh transform', () => {
  const harness = createHarness();
  const mesh = makeMesh();
  mesh.position.set(10, 20, 30);
  mesh.rotation.y = Math.PI / 4;
  const before = harness.commands.captureTransform(mesh);

  mesh.position.set(-5, 2, 8);
  mesh.rotation.y = 0;
  assert.equal(harness.commands.transformsEqual(before, harness.commands.captureTransform(mesh)), false);

  harness.commands.applyTransform(mesh, before);
  assert.equal(harness.commands.transformsEqual(before, harness.commands.captureTransform(mesh)), true);
  assert.deepEqual(mesh.position.toArray(), [10, 20, 30]);
});

test('setColor records the colour in userData and defers to applyAppearance', () => {
  let appearanceCalls = 0;
  const commands = createCommands({
    scene: { objects: [], add() {}, remove() {} },
    state: { shapes: [] },
    history: createHistory(),
    gestureOverlay: { update: () => {} },
    removeShape: () => {},
    rebuildShape: () => true,
    setHole: () => {},
    applyAppearance: () => { appearanceCalls += 1; },
    applyOnTopGhosts: () => {},
    updateMeasure: () => {},
    refreshUI: () => {},
    scheduleSave: () => {},
    setSelected: () => {},
    setHistoryState: () => {},
  });
  const mesh = makeMesh();
  commands.setColor(mesh, 0xff0000);
  assert.equal(mesh.userData._prevColor, 0xff0000, 'the real colour must be recorded for undo');
  assert.equal(mesh.material.color.getHex(), 0xff0000);
  assert.equal(appearanceCalls, 1, 'appearance must be re-applied after a colour change');
});
