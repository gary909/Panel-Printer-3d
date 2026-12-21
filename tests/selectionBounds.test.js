import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createSelectionBounds } from '../src/selectionBounds.js';

function meshAt(x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 4));
  mesh.position.set(x, y, z);
  return mesh;
}

test('selection bounds cover every selected object', () => {
  const first = meshAt(-2, 0, -3);
  const second = meshAt(2, 5, 3);
  const bounds = createSelectionBounds({ getSelection: () => [first, second] });

  const box = bounds.get();
  assert.equal(box.min.x, -3);
  assert.equal(box.min.y, -1.5);
  assert.equal(box.min.z, -5);
  assert.equal(box.max.x, 3);
  assert.equal(box.max.y, 6.5);
  assert.equal(box.max.z, 5);
});

test('selection bounds are cached until explicitly invalidated', () => {
  const mesh = meshAt(0, 0, 0);
  const bounds = createSelectionBounds({ getSelection: () => [mesh] });

  assert.equal(bounds.get().max.x, 1);

  mesh.position.x = 10;
  assert.equal(bounds.get().max.x, 1);

  bounds.invalidate();
  assert.equal(bounds.get().max.x, 11);
});

test('an empty selection produces an empty box', () => {
  const bounds = createSelectionBounds({ getSelection: () => [] });
  assert.equal(bounds.get().isEmpty(), true);
});
