import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBooleanTools } from '../src/booleanTools.js';

// Fake CSG worker: evaluateGeometries posts attribute buffers and resolves from
// onmessage. `reply` is the triangle list the next evaluation returns, so a
// test can answer with a real triangle or an empty result.
let reply = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);

class FakeWorker {
  postMessage(data) {
    const positions = reply;
    queueMicrotask(() => this.onmessage?.({ data: { id: data.id, positions } }));
  }
}

globalThis.Worker = FakeWorker;

function createHarness() {
  const state = { shapes: [], selected: [] };
  const scene = {
    children: [],
    add(object) { if (!this.children.includes(object)) this.children.push(object); },
    remove(object) { this.children = this.children.filter((o) => o !== object); },
  };
  const calls = { history: [], selected: [] };
  const tools = createBooleanTools({
    scene,
    state,
    hasMainPanelFlag: (object) => object.userData.mainPanel === true,
    lockedSelection: () => false,
    objectBox: (object) => new THREE.Box3().setFromObject(object),
    removeShape: (object) => {
      scene.remove(object);
      state.shapes = state.shapes.filter((o) => o !== object);
    },
    commitHistory: (command) => { calls.history.push(command); },
    commandBoolean: (a, b, result) => ({ type: 'boolean', a, b, result }),
    commandAutoSubtract: (target, result) => ({ type: 'auto', target, result }),
    setSelected: (objects) => { state.selected = objects; calls.selected.push(objects); },
  });
  return { state, scene, calls, tools };
}

function makeBox(x = 0, main = false) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial());
  mesh.position.x = x;
  mesh.userData = { shapeType: 'box', params: { w: 2, h: 2, d: 2, bevel: 0, steps: 1 }, solid: true, mainPanel: main };
  mesh.updateMatrixWorld(true);
  return mesh;
}

function twoBoxes() {
  const h = createHarness();
  const a = makeBox(0, true);
  const b = makeBox(2);
  h.state.shapes = [a, b];
  h.scene.children = [a, b];
  h.state.selected = [a, b];
  return { ...h, a, b };
}

test('union, subtract and intersect collapse both operands into one editable result', async () => {
  reply = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  for (const op of ['union', 'subtract', 'intersect']) {
    const h = twoBoxes();
    await h.tools.onBoolean(op);

    assert.equal(h.state.shapes.length, 1, `${op}: both operands become one result`);
    const result = h.state.shapes[0];
    assert.equal(result.userData.shapeType, 'boolean', `${op}: result is parametric`);
    assert.equal(result.userData.params?.op, op, `${op}: recipe records the operation`);
    assert.equal(result.userData.params?.a?.shapeType, 'box', `${op}: operand recipe kept`);
    assert.equal(result.userData.mainPanel, true, `${op}: the main panel flag carries over`);
    assert.ok(h.scene.children.includes(result), `${op}: the result is in the scene`);
    assert.ok(!h.scene.children.includes(h.a) && !h.scene.children.includes(h.b), `${op}: operands left the scene`);
    assert.deepEqual(h.state.selected, [result], `${op}: the result is selected`);
    assert.equal(h.calls.history.length, 1, `${op}: one undo step`);
    assert.equal(h.calls.history[0].type, 'boolean');
  }
});

test('an empty intersect leaves both operands untouched', async () => {
  reply = new Float32Array(0);
  const h = twoBoxes();

  await h.tools.onBoolean('intersect');

  assert.deepEqual(h.state.shapes, [h.a, h.b], 'no operands are consumed');
  assert.ok(h.scene.children.includes(h.a) && h.scene.children.includes(h.b), 'scene keeps both');
  assert.equal(h.calls.history.length, 0, 'no undo step is recorded');
  assert.equal(h.calls.selected.length, 0, 'the selection is left alone');
});

test('a subtract whose cutter covers the base is refused', async () => {
  reply = new Float32Array(0);
  const h = twoBoxes();

  await h.tools.onBoolean('subtract');

  assert.deepEqual(h.state.shapes, [h.a, h.b], 'no invisible 0-triangle object replaces the shapes');
  assert.equal(h.calls.history.length, 0);
});

test('rebuildBoolean refuses an empty result and keeps the previous geometry', async () => {
  const h = createHarness();
  const mesh = makeBox();
  const oldGeometry = mesh.geometry;
  const identity = new THREE.Matrix4().toArray();
  const box = { shapeType: 'box', params: { w: 2, h: 2, d: 2, bevel: 0, steps: 1 }, matrix: identity };
  const params = { op: 'intersect', a: box, b: { ...box, matrix: [...identity] } };
  mesh.userData = { shapeType: 'boolean', params };

  reply = new Float32Array(0);
  assert.equal(await h.tools.rebuildBoolean(mesh, { ...params }), false, 'an empty rebuild is refused');
  assert.equal(mesh.geometry, oldGeometry, 'the previous geometry stays in place');
  assert.equal(mesh.userData.params, params, 'the stored recipe stays as it was');

  reply = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  assert.equal(await h.tools.rebuildBoolean(mesh, { ...params, op: 'union' }), true, 'a real rebuild succeeds');
  assert.notEqual(mesh.geometry, oldGeometry, 'the geometry is swapped');
  assert.equal(mesh.userData.params.op, 'union', 'the new recipe is stored');
});

test('autoSubtractShape refuses an empty cut and leaves the target alone', async () => {
  reply = new Float32Array(0);
  const h = createHarness();
  const target = makeBox(0, true);
  const cutter = makeBox(0);
  h.state.shapes = [target];
  h.scene.children = [target];

  assert.equal(await h.tools.autoSubtractShape(target, cutter), false, 'the empty cut is refused');
  assert.deepEqual(h.state.shapes, [target], 'the target is untouched');
  assert.equal(h.calls.history.length, 0);
});
