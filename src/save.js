import * as THREE from 'three';
import { createReferenceImage } from './reference.js';
import { createRackPanel } from './shapes.js';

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
      mainPanel: object.userData.mainPanel === true,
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
    mainPanel: object.userData.mainPanel === true,
    children: object.children.map(objectToJSON),
  };
}

export const SCENE_VERSION = 3;

export function serializeScene(shapes) {
  return JSON.stringify({ version: SCENE_VERSION, objects: shapes.map(objectToJSON) });
}

// Schema version of a stored scene blob; unversioned (legacy) blobs count as v1.
// Returns null when the string is not readable JSON.
export function sceneVersion(jsonString) {
  try {
    const data = JSON.parse(jsonString);
    return typeof data.version === 'number' ? data.version : 1;
  } catch {
    return null;
  }
}

// Upgrade steps for older scene layouts, keyed by the version being upgraded
// FROM. Each entry returns the data for the next version. Adding a breaking
// format change means bumping SCENE_VERSION and registering its migration here
// so older saved projects keep loading.
const SCENE_MIGRATIONS = {
  // v2 flags the main panel explicitly. Projects saved before the flag existed
  // get their first solid shape (the panel they were started from) marked.
  1: (data) => {
    const objects = Array.isArray(data.objects) ? data.objects : [];
    let marked = false;
    const visit = (entry) => {
      if (marked || !entry) return;
      if (entry.kind === 'mesh' && entry.shapeType !== 'reference') {
        entry.mainPanel = true;
        marked = true;
        return;
      }
      if (Array.isArray(entry.children)) entry.children.forEach(visit);
    };
    objects.forEach(visit);
    return { ...data, version: 2, objects };
  },
  // v3 gives text an explicit orientation. Older saved text used the upright
  // geometry, so keep it upright while new text defaults to flat.
  2: (data) => {
    const objects = Array.isArray(data.objects) ? data.objects : [];
    const visit = (entry) => {
      if (!entry) return;
      if (entry.kind === 'mesh' && entry.shapeType === 'text') {
        const params = entry.params && typeof entry.params === 'object' ? entry.params : {};
        entry.params = { ...params, orientation: params.orientation === 'flat' ? 'flat' : 'upright' };
      }
      if (Array.isArray(entry.children)) entry.children.forEach(visit);
    };
    objects.forEach(visit);
    return { ...data, version: 3, objects };
  },
};

function migrateScene(data, fromVersion) {
  let migrated = data;
  for (let version = fromVersion; version < SCENE_VERSION; version += 1) {
    const migrate = SCENE_MIGRATIONS[version];
    if (migrate) migrated = migrate(migrated);
  }
  return migrated;
}

async function objectFromJSON(json) {
  if (json.kind === 'mesh') {
    if (json.shapeType === "reference") {
      const reference = createReferenceImage(json.params || {});
      reference.matrix.fromArray(json.matrix);
      reference.matrix.decompose(reference.position, reference.quaternion, reference.scale);
      reference.rotation.setFromQuaternion(reference.quaternion);
      return reference;
    }
    let geometry = geometryFromJSON(json.geometry);
    // Rack panels are regenerated from their stored params so older projects
    // pick up the current (horizontal) mounting-slot geometry on load. The
    // regeneration runs its CSG passes in the worker, so it is asynchronous.
    if (json.shapeType === 'rackPanel' && json.params) {
      const fresh = await createRackPanel(json.params);
      geometry.dispose();
      geometry = fresh.geometry;
      fresh.material.dispose();
    }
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
      mainPanel: json.mainPanel === true,
      turnY: json.turnY ?? 0,
      turnX: json.turnX ?? 0,
      turnZ: json.turnZ ?? 0,
    };
    return mesh;
  }
  const group = new THREE.Group();
  group.userData.locked = json.locked === true;
  group.userData.mainPanel = json.mainPanel === true;
  group.matrix.fromArray(json.matrix);
  group.matrix.decompose(group.position, group.quaternion, group.scale);
  group.rotation.setFromQuaternion(group.quaternion);
  for (const child of json.children) {
    group.add(await objectFromJSON(child));
  }
  return group;
}

export async function deserializeScene(jsonString) {
  const data = JSON.parse(jsonString);
  const version = typeof data.version === 'number' ? data.version : 1;
  if (version > SCENE_VERSION) {
    // Saved by a newer build. Refuse to parse so callers can keep the project
    // read-only and never rewrite it in this older format.
    const error = new Error(
      `Project data version ${version} is newer than this app supports (${SCENE_VERSION}).`,
    );
    error.name = 'NewerSceneError';
    error.sceneVersion = version;
    throw error;
  }
  const migrated = migrateScene(data, version);
  // Objects are rebuilt in order: a legacy rack panel regenerates through
  // the CSG worker, so the whole restore is asynchronous.
  const objects = [];
  for (const entry of migrated.objects || []) {
    objects.push(await objectFromJSON(entry));
  }
  return objects;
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

