import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { evaluateGeometries } from '../src/booleans.js';

// evaluateGeometries only talks to its CSG worker through postMessage and
// onmessage, so a fake Worker can record exactly what crosses the seam and
// answer with a trivial triangle. That keeps the serialization contract
// (attributes + index + transfer list) testable in node.

const workers = [];

class FakeWorker {
  constructor() {
    this.posted = [];
    workers.push(this);
  }

  postMessage(data, transfer) {
    this.posted.push({ data, transfer });
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    queueMicrotask(() => this.onmessage?.({ data: { id: data.id, positions } }));
  }
}

globalThis.Worker = FakeWorker;

test('indexed source geometries keep their index across the CSG worker', async () => {
  const box = new THREE.BoxGeometry(2, 2, 2);
  assert.ok(box.index, 'three.js primitives are indexed');
  const other = box.clone().translate(1, 0, 0);

  const result = await evaluateGeometries(box, other, 'subtract');
  assert.equal(result.attributes.position.count, 3, 'the worker reply becomes the result geometry');

  const sent = workers[0].posted.at(-1);
  assert.equal(sent.data.operation, 'subtract');
  for (const side of ['a', 'b']) {
    const part = sent.data[side];
    assert.ok(part.index, `${side}: the index must be sent`);
    assert.deepEqual(Array.from(part.index), Array.from(box.index.array), `${side}: the index matches the source`);
    assert.ok(sent.transfer.includes(part.index.buffer), `${side}: the index buffer is transferred`);
  }
  assert.equal(box.index.array[0], 0, 'the source geometry is only copied, never detached');
});

test('non-indexed source geometries send no index', async () => {
  const flat = new THREE.BoxGeometry(2, 2, 2).toNonIndexed();
  assert.equal(flat.index, null, 'toNonIndexed removes the index');

  await evaluateGeometries(flat, flat.clone(), 'union');
  const sent = workers[0].posted.at(-1);
  assert.equal(sent.data.a.index, null, 'no index is invented for flat geometry');
  assert.equal(sent.data.b.index, null);
  assert.ok(sent.transfer.every((buffer) => buffer instanceof ArrayBuffer), 'transfers stay real buffers');
});
