import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  SCENE_VERSION,
  deserializeScene,
  sceneVersion,
  serializeScene,
} from '../src/save.js';

function testMesh() {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(2, 3, 4),
    new THREE.MeshStandardMaterial({ color: 0x123456 }),
  );
  mesh.position.set(5, 6, 7);
  mesh.userData = {
    solid: true,
    transparent: false,
    shapeType: 'box',
    params: { w: 2, h: 3, d: 4 },
    locked: true,
    mainPanel: true,
  };
  mesh.updateMatrix();
  return mesh;
}

test('scenes serialize to the current version and round-trip transforms', async () => {
  const mesh = testMesh();
  const raw = serializeScene([mesh]);
  assert.equal(sceneVersion(raw), SCENE_VERSION);

  const restored = await deserializeScene(raw);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].userData.shapeType, 'box');
  const restoredPosition = restored[0].position.toArray();
  const expectedPosition = mesh.position.toArray();
  assert.ok(restoredPosition.every((value, index) => Math.abs(value - expectedPosition[index]) < 1e-10));
  const restoredQuaternion = restored[0].quaternion.toArray();
  const expectedQuaternion = mesh.quaternion.toArray();
  assert.ok(restoredQuaternion.every((value, index) => Math.abs(value - expectedQuaternion[index]) < 1e-10));
  const restoredScale = restored[0].scale.toArray();
  const expectedScale = mesh.scale.toArray();
  assert.ok(restoredScale.every((value, index) => Math.abs(value - expectedScale[index]) < 1e-10));
  assert.equal(restored[0].userData.solid, true);
  assert.equal(restored[0].userData.locked, true);
  assert.equal(restored[0].userData.mainPanel, true);
  assert.equal(restored[0].geometry.attributes.position.count, 24);
});

test('groups round-trip with their children', async () => {
  const group = new THREE.Group();
  group.position.set(1, 2, 3);
  group.add(testMesh());
  group.updateMatrix(true, true);

  const restored = await deserializeScene(serializeScene([group]));
  assert.equal(restored.length, 1);
  assert.equal(restored[0].isGroup, true);
  assert.deepEqual(restored[0].position.toArray(), group.position.toArray());
  assert.equal(restored[0].children.length, 1);
  assert.equal(restored[0].children[0].userData.shapeType, 'box');
});

test('v1 scenes migrate to the current version and mark a main panel', async () => {
  const mesh = testMesh();
  const raw = JSON.stringify({
    version: 1,
    objects: [{
      kind: 'mesh',
      matrix: new THREE.Matrix4().toArray(),
      color: 0x123456,
      solid: true,
      transparent: false,
      shapeType: 'box',
      params: null,
      locked: false,
      mainPanel: false,
      turnY: 0,
      turnX: 0,
      turnZ: 0,
      geometry: {
        position: [0, 0, 0, 1, 0, 0, 1, 1, 0],
        normal: null,
        index: [0, 1, 2],
      },
    }],
  });
  assert.equal(mesh.userData.mainPanel, true);

  const restored = await deserializeScene(raw);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].userData.mainPanel, true);
  assert.equal(restored[0].geometry.index.count, 3);
});

test('newer scene versions are refused without mutation', async () => {
  const raw = JSON.stringify({ version: SCENE_VERSION + 1, objects: [] });
  await assert.rejects(() => deserializeScene(raw), (error) => {
    assert.equal(error.name, 'NewerSceneError');
    assert.equal(error.sceneVersion, SCENE_VERSION + 1);
    return true;
  });
});

test('sceneVersion rejects unreadable JSON', () => {
  assert.equal(sceneVersion('not-json'), null);
});
