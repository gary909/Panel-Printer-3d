import * as THREE from 'three';
import { createReferenceImage } from './reference.js';

const STORAGE_KEY = 'panel-printer-3d:project';

// Serialize geometry ourselves (position/normal/index as plain arrays) rather than
// relying on BufferGeometry.toJSON()/BufferGeometryLoader, whose formats drift
// between three.js releases.
function geometryToJSON(geometry) {
  return {
    position: Array.from(geometry.attributes.position.array),
    normal: geometry.attributes.normal ? Array.from(geometry.attributes.normal.array) : null,
    index: geometry.index ? Array.from(geometry.index.array) : null,
  };
}

function geometryFromJSON(data) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.position, 3));
  if (data.normal) {
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(data.normal, 3));
  }
  if (data.index) {
    geometry.setIndex(new THREE.Uint32BufferAttribute(data.index, 1));
  }
  return geometry;
}

function objectToJSON(object) {
  object.updateMatrix();
  if (object.isMesh) {
    return {
      kind: 'mesh',
      matrix: object.matrix.toArray(),
      // Store the "resting" color: a hole's material is tinted red, but its real
      // color lives in `_prevColor`.
      color: object.userData._prevColor ?? object.material.color.getHex(),
      solid: object.userData.solid !== false,
      transparent: object.userData.transparent === true,
      shapeType: object.userData.shapeType ?? 'combined',
      params: object.userData.params ?? null,
      locked: object.userData.locked === true,
      turnY: object.userData.turnY ?? 0,
      turnX: object.userData.turnX ?? 0,
      turnZ: object.userData.turnZ ?? 0,
      geometry: geometryToJSON(object.geometry),
    };
  }
  return {
    kind: 'group',
    matrix: object.matrix.toArray(),
    locked: object.userData.locked === true,
    children: object.children.map(objectToJSON),
  };
}

export function serializeScene(shapes) {
  return JSON.stringify({ version: 1, objects: shapes.map(objectToJSON) });
}

function objectFromJSON(json) {
  if (json.kind === 'mesh') {
    if (json.shapeType === "reference") {
      const reference = createReferenceImage(json.params || {});
      reference.matrix.fromArray(json.matrix);
      reference.matrix.decompose(reference.position, reference.quaternion, reference.scale);
      reference.rotation.setFromQuaternion(reference.quaternion);
      return reference;
    }
    const geometry = geometryFromJSON(json.geometry);
    const material = new THREE.MeshStandardMaterial({
      color: json.color,
      roughness: 0.55,
      metalness: 0.05,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrix.fromArray(json.matrix);
    mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.rotation.setFromQuaternion(mesh.quaternion);
    mesh.userData = {
      solid: json.solid,
      transparent: json.transparent === true,
      shapeType: json.shapeType ?? 'combined',
      params: json.params ?? null,
      locked: json.locked === true,
      turnY: json.turnY ?? 0,
      turnX: json.turnX ?? 0,
      turnZ: json.turnZ ?? 0,
    };
    return mesh;
  }
  const group = new THREE.Group();
  group.userData.locked = json.locked === true;
  group.matrix.fromArray(json.matrix);
  group.matrix.decompose(group.position, group.quaternion, group.scale);
  group.rotation.setFromQuaternion(group.quaternion);
  json.children.forEach((child) => group.add(objectFromJSON(child)));
  return group;
}

export function deserializeScene(jsonString) {
  const data = JSON.parse(jsonString);
  return (data.objects || []).map(objectFromJSON);
}

export function loadProject() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw == null) return null;
    return deserializeScene(raw);
  } catch {
    return null;
  }
}

let warnedOverQuota = false;

export function saveProject(shapes) {
  try {
    localStorage.setItem(STORAGE_KEY, serializeScene(shapes));
  } catch (error) {
    if (!warnedOverQuota) {
      warnedOverQuota = true;
      console.warn('Autosave skipped: project too large for localStorage.', error && error.message);
    }
  }
}

