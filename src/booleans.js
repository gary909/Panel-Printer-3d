import * as THREE from 'three';

// CSG evaluation lives in a Web Worker (csgWorker.js) so heavy boolean passes
// — dice dimples, rack-panel slots, toolbar booleans — never freeze the
// renderer. Geometries travel to the worker as attribute buffers; results
// come back as a clean, non-indexed positions-only buffer. Every public
// evaluation here is therefore asynchronous.

let worker = null;
let requestId = 0;
const pendingRequests = new Map();

function csgWorker() {
  if (!worker) {
    worker = new Worker(new URL('./csgWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (event) => {
      const { id, positions, error } = event.data;
      const settle = pendingRequests.get(id);
      if (!settle) return;
      pendingRequests.delete(id);
      settle(error ? { error } : { positions });
    };
  }
  return worker;
}

// The CSG evaluator requires `position`, `uv` and `normal` on every brush.
// Loaded/legacy geometry may lack them (save/load doesn't persist `uv`), so
// normalise before evaluation to avoid attribute mismatches.
function ensureCSGAttributes(geometry) {
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  if (!geometry.attributes.uv) {
    const uv = new Float32Array(geometry.attributes.position.count * 2);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
}

// A geometry's attributes as transferable buffers. The arrays are copied so
// the caller's geometry stays usable; the worker takes ownership of the
// copies. The index must travel too: three.js primitives (box, cylinder, …)
// are indexed, and a worker that rebuilds them from the raw vertex arrays as
// if they were sequential triangles produces a garbage triangle soup.
function serializeGeometry(geometry) {
  const position = geometry.attributes.position.array.slice();
  const normal = geometry.attributes.normal ? geometry.attributes.normal.array.slice() : null;
  const uv = geometry.attributes.uv ? geometry.attributes.uv.array.slice() : null;
  const index = geometry.index ? geometry.index.array.slice() : null;
  const transfer = [position.buffer];
  if (normal) transfer.push(normal.buffer);
  if (uv) transfer.push(uv.buffer);
  if (index) transfer.push(index.buffer);
  return { attributes: { position, normal, uv, index }, transfer };
}

function evaluateInWorker(geometryA, geometryB, operation) {
  ensureCSGAttributes(geometryA);
  ensureCSGAttributes(geometryB);
  const a = serializeGeometry(geometryA);
  const b = serializeGeometry(geometryB);
  return new Promise((resolve) => {
    const id = requestId++;
    pendingRequests.set(id, resolve);
    csgWorker().postMessage({ id, operation, a: a.attributes, b: b.attributes }, [...a.transfer, ...b.transfer]);
  });
}

// Rebuild a result geometry from the worker's positions. Results get chained
// (combined again), so they must carry the attributes CSG requires and
// sensible normals for lighting.
function geometryFromPositions(positions) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  if (!geometry.attributes.uv) {
    const uv = new Float32Array(geometry.attributes.position.count * 2);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// Bake a mesh's world transform into a fresh geometry. The input geometry is
// cloned so the original mesh (still in the scene) is untouched.
function bakedGeometry(mesh) {
  mesh.updateMatrixWorld(true);
  const geometry = mesh.geometry.clone();
  geometry.applyMatrix4(mesh.matrixWorld);
  ensureCSGAttributes(geometry);
  return geometry;
}

// Geometry-level CSG in a shared local space. Used by shape factories that
// bake a boolean into their own geometry (e.g. the dice pips), and by
// parametric booleans that rebuild a result from its stored operand recipes.
// The inputs are consumed (disposed) by the evaluation.
export async function evaluateGeometries(geometryA, geometryB, operation = 'union') {
  const { positions, error } = await evaluateInWorker(geometryA, geometryB, operation);
  geometryA.dispose();
  geometryB.dispose();
  if (error) throw new Error(error);
  return geometryFromPositions(positions);
}

// Geometry-level CSG subtraction (see evaluateGeometries).
export function subtractGeometries(geometryA, geometryB) {
  return evaluateGeometries(geometryA, geometryB, 'subtract');
}

// Re-center a (world-space) geometry so its pivot matches its visual center, and
// wrap it in a fresh material + mesh. Keeps dragging/rotation intuitive after baking.
function finalizeGeometry(geometry, colorHex) {
  geometry.computeVertexNormals();

  // The CSG evaluator requires `position`, `uv` and `normal` on every brush.
  // We don't use textures, so add a placeholder `uv` so boolean results can be
  // chained (i.e. combined more than once) without an attribute mismatch.
  if (!geometry.attributes.uv) {
    const uv = new Float32Array(geometry.attributes.position.count * 2);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }

  geometry.computeBoundingBox();

  // A 0-triangle result has an empty box: leave it at the origin (getCenter
  // already yields 0,0,0) rather than translating by an undefined centre.
  const center = geometry.boundingBox.isEmpty()
    ? new THREE.Vector3()
    : geometry.boundingBox.getCenter(new THREE.Vector3());
  geometry.translate(-center.x, -center.y, -center.z);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.55,
    metalness: 0.05,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(center);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { solid: true, shapeType: 'combined' };

  return mesh;
}

export async function booleanOperation(meshA, meshB, operation = 'union') {
  const geometryA = bakedGeometry(meshA);
  const geometryB = bakedGeometry(meshB);

  const { positions, error } = await evaluateInWorker(geometryA, geometryB, operation);
  geometryA.dispose();
  geometryB.dispose();
  if (error) throw new Error(error);

  return finalizeGeometry(geometryFromPositions(positions), meshA.material.color.getHex());
}

// Bake a single mesh's world transform into a fresh, re-centered mesh (no CSG).
function bakeMesh(mesh) {
  mesh.updateMatrixWorld(true);
  const geometry = mesh.geometry.clone();
  geometry.applyMatrix4(mesh.matrixWorld);
  return finalizeGeometry(geometry, mesh.material.color.getHex());
}

// Flatten a group into a single mesh: union its solids, subtract its holes.
export async function combineGroupToMesh(group) {
  const meshes = [];
  group.traverse((o) => {
    if (o.isMesh && o.userData.referenceImage !== true) meshes.push(o);
  });

  const solids = meshes.filter((m) => m.userData.solid !== false);
  const holes = meshes.filter((m) => m.userData.solid === false);
  if (!solids.length) return null;

  let result = bakeMesh(solids[0]);
  for (let i = 1; i < solids.length; i++) {
    const next = await booleanOperation(result, solids[i], 'union');
    result.geometry.dispose();
    result.material.dispose();
    result = next;
  }
  for (const hole of holes) {
    const next = await booleanOperation(result, hole, 'subtract');
    result.geometry.dispose();
    result.material.dispose();
    result = next;
  }
  return result;
}
