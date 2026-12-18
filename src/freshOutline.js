import * as THREE from 'three';

// Thin silhouette outline for "fresh" shapes and the placement ghost. The
// outline is an inflated copy of the mesh geometry. Fresh shape materials write
// to the stencil buffer (writeFreshStencil); the hull tests stencil != 1, so it
// only draws the ring around the shape's silhouette — independent of depth, so
// the translucent fresh look stays on top of everything. Outline meshes live in
// the scene (never as children), so they can never affect bounds, picking,
// cloning or saved data.
const OUTLINE_MM = 0.5; // how far the ring reaches past the shape, in mm

// Make a material paint its pixels into the stencil buffer (ref 1) so the
// outline hull can skip them.
export function writeFreshStencil(material) {
  material.stencilWrite = true;
  material.stencilWriteMask = 0xff;
  material.stencilFunc = THREE.AlwaysStencilFunc;
  material.stencilRef = 1;
  material.stencilFuncMask = 0xff;
  material.stencilFail = THREE.KeepStencilOp;
  material.stencilZFail = THREE.KeepStencilOp;
  material.stencilZPass = THREE.ReplaceStencilOp;
}

function inflateGeometry(source) {
  if (!source || !source.attributes || !source.attributes.position) return null;
  if (!source.boundingBox) source.computeBoundingBox();
  const box = source.boundingBox;
  if (!box || box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  // Flat geometry (no thickness) has no silhouette to thicken.
  if (size.x < 1e-4 || size.y < 1e-4 || size.z < 1e-4) return null;
  const centre = box.getCenter(new THREE.Vector3());
  const factor = (extent) => 1 + (2 * OUTLINE_MM) / extent;
  const fx = factor(size.x);
  const fy = factor(size.y);
  const fz = factor(size.z);
  const outline = source.clone();
  const position = outline.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    position.setXYZ(
      i,
      centre.x + (position.getX(i) - centre.x) * fx,
      centre.y + (position.getY(i) - centre.y) * fy,
      centre.z + (position.getZ(i) - centre.z) * fz,
    );
  }
  position.needsUpdate = true;
  outline.computeBoundingBox();
  outline.computeBoundingSphere();
  return outline;
}

export function createFreshOutlines({ scene, renderOrder = 901 }) {
  // transparent:true keeps the hull in the transparent pass so renderOrder can
  // place it right after the shape it outlines; the stencil test then trims it
  // to the silhouette ring (fresh shapes write stencil ref 1 where they draw).
  const material = new THREE.MeshBasicMaterial({
    color: 0x1b2126,
    transparent: true,
    opacity: 1,
    depthTest: false,
    depthWrite: false,
    stencilWrite: true,
    stencilWriteMask: 0, // read the shape's stencil mask, never modify it
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilRef: 1,
    stencilFuncMask: 0xff,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.KeepStencilOp,
  });
  const entries = new Map(); // source mesh -> { outline, sourceGeometry }

  function updateGeometry(entry, source) {
    if (!source.geometry || source.geometry === entry.sourceGeometry) return true;
    const geometry = inflateGeometry(source.geometry);
    if (!geometry) {
      scene.remove(entry.outline);
      entry.outline.geometry.dispose();
      return false;
    }
    entry.outline.geometry.dispose();
    entry.outline.geometry = geometry;
    entry.sourceGeometry = source.geometry;
    return true;
  }

  function syncEntry(entry, source) {
    if (!updateGeometry(entry, source)) return false;
    source.updateWorldMatrix(true, false);
    entry.outline.matrix.copy(source.matrixWorld);
    entry.outline.matrixWorldNeedsUpdate = true;
    entry.outline.visible = source.visible;
    return true;
  }

  function attach(source) {
    if (!source || !source.isMesh || (source.userData && source.userData.referenceImage === true)) return;
    let entry = entries.get(source);
    if (!entry) {
      const geometry = inflateGeometry(source.geometry);
      if (!geometry) return;
      const outline = new THREE.Mesh(geometry, material);
      outline.matrixAutoUpdate = false;
      outline.renderOrder = renderOrder;
      outline.raycast = () => {};
      scene.add(outline);
      entry = { outline, sourceGeometry: source.geometry };
      entries.set(source, entry);
    }
    syncEntry(entry, source);
  }

  function detach(source) {
    const entry = entries.get(source);
    if (!entry) return;
    entries.delete(source);
    scene.remove(entry.outline);
    entry.outline.geometry.dispose();
  }

  // Keeps each outline glued to its shape and rebuilt when the shape's geometry
  // changes (size sliders, text rebuilds, booleans). Cheap while nothing is fresh.
  function sync() {
    if (entries.size === 0) return;
    entries.forEach((entry, source) => {
      if (!syncEntry(entry, source)) entries.delete(source);
    });
  }

  function setInk(hex) {
    material.color.setHex(hex);
  }

  return { attach, detach, sync, setInk };
}
