import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  applyCornerScale,
  applyHeightScale,
  cornerTarget,
  edgeTarget,
  heightTarget,
  snapTo,
} from '../src/selectionResize.js';

test('snapTo snaps only to positive steps', () => {
  assert.equal(snapTo(10.4, 1), 10);
  assert.equal(snapTo(10.6, 1), 11);
  assert.equal(snapTo(10.4, 0), 10.4);
  assert.equal(snapTo(10.4, Number.NaN), 10.4);
});

test('cornerTarget anchors the opposite corner and snaps both axes', () => {
  const box = { min: { x: -10, z: -20 }, max: { x: 10, z: 20 } };
  const point = { x: 4.4, z: 11.4 };

  assert.deepEqual(cornerTarget(box, 'se', point, 1), {
    width: 14,
    depth: 31,
    anchorX: -10,
    anchorZ: -20,
  });
  assert.deepEqual(cornerTarget(box, 'nw', { x: -14.4, z: -16.4 }, 1), {
    width: 24,
    depth: 36,
    anchorX: 10,
    anchorZ: 20,
  });
});

test('edgeTarget snaps one axis and anchors the opposite side', () => {
  const box = { min: { x: -10, z: -20 }, max: { x: 10, z: 20 } };

  assert.deepEqual(edgeTarget(box, 'e', { x: 4.4 }, 1), { width: 14, anchorX: -10 });
  assert.deepEqual(edgeTarget(box, 'w', { x: -14.4 }, 1), { width: 24, anchorX: 10 });
  assert.deepEqual(edgeTarget(box, 'n', { z: 16.4 }, 1), { depth: 4, anchorZ: 20 });
  assert.deepEqual(edgeTarget(box, 's', { z: -14.4 }, 1), { depth: 6, anchorZ: -20 });
});

test('heightTarget snaps the height from the base', () => {
  assert.deepEqual(heightTarget({ min: { y: 2 } }, 11.4, 1), { height: 9, baseY: 2 });
});

test('applyCornerScale keeps one axis fixed and scales the other', () => {
  const object = new THREE.Mesh();
  object.position.set(10, 4, 10);
  object.scale.set(1, 1, 1);
  const snapshot = {
    object,
    position: object.position.clone(),
    scale: object.scale.clone(),
  };

  applyCornerScale([snapshot], new THREE.Vector3(0, 0, 0), 2, 3);

  assert.equal(object.position.x, 20);
  assert.equal(object.position.y, 4);
  assert.equal(object.position.z, 30);
  assert.equal(object.scale.x, 2);
  assert.equal(object.scale.y, 1);
  assert.equal(object.scale.z, 3);
});

test('applyHeightScale anchors the bottom of each object', () => {
  const object = new THREE.Mesh();
  object.position.set(5, 10, 5);
  object.scale.set(1, 1, 1);
  const snapshot = {
    object,
    position: object.position.clone(),
    scale: object.scale.clone(),
  };

  applyHeightScale([snapshot], 2, 2);

  assert.equal(object.position.x, 5);
  assert.equal(object.position.y, 18);
  assert.equal(object.position.z, 5);
  assert.equal(object.scale.y, 2);
});
