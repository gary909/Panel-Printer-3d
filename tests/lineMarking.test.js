import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  MIN_LINE_LENGTH,
  constrainLineEndpoint,
  isLineHandle,
  isLineMarking,
  lineEndpoints,
  lineYawFromDelta,
} from '../src/lineMarking.js';

const settings = { gridWidth: 200, gridLength: 200 };

test('isLineHandle recognises only the two endpoint handles', () => {
  assert.equal(isLineHandle('line-start'), true);
  assert.equal(isLineHandle('line-end'), true);
  assert.equal(isLineHandle('se'), false);
  assert.equal(isLineHandle(null), false);
});

test('isLineMarking recognises line meshes only', () => {
  const line = new THREE.Mesh();
  line.userData.shapeType = 'markingLine';
  const box = new THREE.Mesh();
  box.userData.shapeType = 'box';
  assert.equal(isLineMarking(line), true);
  assert.equal(isLineMarking(box), false);
  assert.equal(isLineMarking(null), false);
});

test('lineYawFromDelta maps local +X to world yaw', () => {
  assert.equal(Math.abs(lineYawFromDelta(1, 0)), 0);
  assert.equal(lineYawFromDelta(0, -1), Math.PI / 2);
  assert.equal(lineYawFromDelta(0, 1), -Math.PI / 2);
});

test('lineEndpoints reports the world-space ends of a line mesh', () => {
  const mesh = new THREE.Mesh();
  mesh.userData.params = { length: 10 };
  mesh.position.set(10, 2, 20);
  mesh.updateMatrixWorld(true);
  const { start, end } = lineEndpoints(mesh);
  assert.deepEqual(start, new THREE.Vector3(5, 2, 20));
  assert.deepEqual(end, new THREE.Vector3(15, 2, 20));
});

test('constrainLineEndpoint snaps both axes in free mode', () => {
  const end = constrainLineEndpoint({ x: 0, z: 0 }, { x: 10.4, z: -5.6 }, { step: 1, settings });
  assert.equal(end.x, 10);
  assert.equal(end.z, -6);
  assert.equal(end.length, Math.hypot(10, 6));
});

test('constrainLineEndpoint snaps axis-aligned Shift drags to the grid step', () => {
  const end = constrainLineEndpoint({ x: 2, z: 3 }, { x: 12.4, z: 3.1 }, { shift: true, step: 1, settings });
  assert.equal(end.x, 12);
  assert.equal(end.z, 3);
});

test('constrainLineEndpoint keeps equal components on 45-degree Shift drags', () => {
  const end = constrainLineEndpoint({ x: 0, z: 0 }, { x: 10.4, z: 10.4 }, { shift: true, step: 1, settings });
  assert.equal(end.x, 10);
  assert.equal(end.z, 10);
});

test('constrainLineEndpoint snaps a 90-degree Shift drag onto the axis', () => {
  const end = constrainLineEndpoint({ x: 5, z: 5 }, { x: 4.8, z: 15.4 }, { shift: true, step: 1, settings });
  assert.equal(end.x, 5);
  assert.equal(end.z, 15);
});

test('constrainLineEndpoint keeps the ray and snaps distance on other 15-degree directions', () => {
  const end = constrainLineEndpoint({ x: 0, z: 0 }, { x: 10, z: -2.679 }, { shift: true, step: 5, settings });
  assert.equal(end.x, 10 * Math.cos(Math.PI / 12));
  assert.equal(end.z, -10 * Math.sin(Math.PI / 12));
});

test('constrainLineEndpoint clamps the result to the work plane', () => {
  const tight = { gridWidth: 20, gridLength: 10 };
  const end = constrainLineEndpoint({ x: 0, z: 0 }, { x: 100, z: -100 }, { step: 1, settings: tight });
  assert.equal(end.x, 10);
  assert.equal(end.z, -5);
});

test('constrainLineEndpoint collapses a zero-length Shift drag', () => {
  const end = constrainLineEndpoint({ x: 4, z: 6 }, { x: 4, z: 6 }, { shift: true, step: 1, settings });
  assert.deepEqual(end, { x: 4, z: 6, length: 0 });
});

test('MIN_LINE_LENGTH is the shared minimum segment length', () => {
  assert.equal(MIN_LINE_LENGTH, 0.5);
});
