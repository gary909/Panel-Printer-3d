import * as THREE from 'three';
import { Evaluator, Brush, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';

// Worker side of the boolean pipeline: evaluates one CSG pass off the main
// thread. Geometries arrive as attribute buffers; the result leaves as a
// clean, non-indexed positions-only buffer.

const evaluator = new Evaluator();

const OPERATIONS = {
  union: ADDITION,
  subtract: SUBTRACTION,
  intersect: INTERSECTION,
};

function geometryFromAttributes({ position, normal, uv, index }) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  if (normal) geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  if (uv) geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // Rebuild the draw order for indexed sources (box, cylinder, …); without it
  // the vertex list is read as sequential triangles.
  if (index) geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

// three-bvh-csg results use `drawRange` to hide unused triangles, which breaks
// exporters (they read the full buffers) and can leave stale vertices around.
// Rebuild a clean, non-indexed geometry that contains only the drawn
// triangles. Kept in sync with the renderer-side copy in booleans.js.
function extractDrawnTriangles(geometry) {
  const { start, count } = geometry.drawRange;
  const index = geometry.index;
  const position = geometry.attributes.position;

  const total = index ? index.count : position.count;
  const end = count === Infinity ? total : start + count;

  const positions = new Float32Array((end - start) * 3);
  let o = 0;
  for (let i = start; i < end; i += 3) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;

    positions[o++] = position.getX(a);
    positions[o++] = position.getY(a);
    positions[o++] = position.getZ(a);
    positions[o++] = position.getX(b);
    positions[o++] = position.getY(b);
    positions[o++] = position.getZ(b);
    positions[o++] = position.getX(c);
    positions[o++] = position.getY(c);
    positions[o++] = position.getZ(c);
  }

  return positions;
}

self.onmessage = (event) => {
  const { id, operation, a, b } = event.data;
  try {
    const brushA = new Brush(geometryFromAttributes(a));
    const brushB = new Brush(geometryFromAttributes(b));
    brushA.updateMatrixWorld(true);
    brushB.updateMatrixWorld(true);

    const result = evaluator.evaluate(brushA, brushB, OPERATIONS[operation] ?? ADDITION);
    const positions = extractDrawnTriangles(result.geometry);

    result.geometry.dispose();
    brushA.geometry.dispose();
    brushB.geometry.dispose();

    self.postMessage({ id, positions }, [positions.buffer]);
  } catch (error) {
    self.postMessage({ id, error: String((error && error.message) || error) });
  }
};
