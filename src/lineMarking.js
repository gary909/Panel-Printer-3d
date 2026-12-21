import * as THREE from 'three';

// Pure line-marking math shared by the two-click draw chain
// (placementController.js) and the endpoint drag handles (selectionFrame.js):
// identification helpers, a line mesh's world endpoints, and the pointer-to-
// endpoint constraint with Shift's 15-degree snapping and work-plane clamping.

export const MIN_LINE_LENGTH = 0.5;
const LINE_SNAP_DEG = 15;
const LINE_SNAP_RAD = THREE.MathUtils.degToRad(LINE_SNAP_DEG);

export function isLineHandle(id) {
  return id === 'line-start' || id === 'line-end';
}

export function isLineMarking(object) {
  return Boolean(object && object.isMesh && object.userData && object.userData.shapeType === 'markingLine');
}

// Local +X maps to world (cos yaw, 0, -sin yaw).
export function lineYawFromDelta(dx, dz) {
  return Math.atan2(-dz, dx);
}

export function lineEndpoints(mesh) {
  const length = Number(mesh.userData.params && mesh.userData.params.length) || 1;
  mesh.updateMatrixWorld(true);
  const half = Math.max(MIN_LINE_LENGTH, length) / 2;
  return {
    start: new THREE.Vector3(-half, 0, 0).applyMatrix4(mesh.matrixWorld),
    end: new THREE.Vector3(half, 0, 0).applyMatrix4(mesh.matrixWorld),
  };
}

function snapLineValue(value, step) {
  return step > 0 ? Math.round(value / step) * step : value;
}

function clampLinePoint(point, settings) {
  const halfW = Math.max(1, settings.gridWidth || 200) / 2;
  const halfL = Math.max(1, settings.gridLength || 200) / 2;
  return {
    x: Math.max(-halfW, Math.min(halfW, point.x)),
    z: Math.max(-halfL, Math.min(halfL, point.z)),
  };
}

// Maps a raw pointer point to a line endpoint: Shift snaps the direction to
// 15-degree steps (axis-aligned and 45-degree directions also snap the distance
// to the grid step), the free mode snaps both coordinates, and the result is
// clamped to the work plane. `settings` supplies the plane's extents.
export function constrainLineEndpoint(start, raw, { shift = false, step = 0, settings } = {}) {
  const rawDx = raw.x - start.x;
  const rawDz = raw.z - start.z;
  let x;
  let z;
  if (shift) {
    const dist = Math.hypot(rawDx, rawDz);
    if (dist < 1e-9) return { x: start.x, z: start.z, length: 0 };
    const angle = Math.atan2(rawDz, rawDx);
    const turns = Math.round(angle / LINE_SNAP_RAD);
    const snapped = turns * LINE_SNAP_RAD;
    const ux = Math.cos(snapped);
    const uz = Math.sin(snapped);
    const along = rawDx * ux + rawDz * uz;
    const distance = Math.max(0, along);
    const norm = ((turns % 24) + 24) % 24;
    if (norm % 6 === 0) {
      // Axis-aligned: snap the coordinate along that axis to the grid step.
      const d = step > 0 ? Math.round(distance / step) * step : distance;
      const signX = Math.round(ux);
      const signZ = Math.round(uz);
      x = start.x + signX * d;
      z = start.z + signZ * d;
    } else if (norm % 6 === 3) {
      // 45-degree diagonals keep equal snapped X/Z components.
      const comp = step > 0 ? Math.round((distance * Math.SQRT1_2) / step) * step : distance * Math.SQRT1_2;
      x = start.x + (ux >= 0 ? 1 : -1) * comp;
      z = start.z + (uz >= 0 ? 1 : -1) * comp;
    } else {
      // Other 15-degree directions keep the exact angle and snap distance
      // along that ray to the current grid step.
      const d = step > 0 ? Math.round(distance / step) * step : distance;
      x = start.x + ux * d;
      z = start.z + uz * d;
    }
  } else {
    x = snapLineValue(raw.x, step);
    z = snapLineValue(raw.z, step);
  }
  const clamped = clampLinePoint({ x, z }, settings);
  return {
    x: clamped.x,
    z: clamped.z,
    length: Math.hypot(clamped.x - start.x, clamped.z - start.z),
  };
}
