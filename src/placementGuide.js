import * as THREE from 'three';
import { GRID_STEPS, gridFamily } from './grid.js';
import { formatLength, getUnit } from './settings.js';
import { worldPerPixel } from './screenScale.js';
import { themeFor, createTape, bakeTape, layoutTape, TAPE_WIDTH } from './ruler.js';
import { createMeasure, layoutMeasure } from './resizeFrame.js';

// Live coordinate guide shown while a shape is being placed: tick-marked
// rulers along the main panel's top and left edges, plus two dimension lines
// that link the ghost to its X/Y coordinates measured from the panel's
// top-left corner (0, 0). Each readout chip rides the moving end of its line so
// it tracks the shape 1:1 instead of advancing at the line midpoint's half
// speed. Purely visual — it sits on the work plane with depth testing off, so
// the panel and other shapes can never hide it.
const UP = new THREE.Vector3(0, 1, 0);
const PLANE_Y = 0.07; // just above the grid (0.02) and the work ruler (0.05)
const TAPE_ORDER = 985;
const CONNECTOR_ORDER = 988;
const CONNECTOR_RADIUS_PX = 0.6;
const CONNECTOR_OPACITY = 0.55;

export function createPlacementGuide() {
  const group = new THREE.Group();
  group.name = 'placement-guide';
  group.visible = false;

  // Strips hug the panel's top (min-Z) edge, running +X, and its left (min-X)
  // edge, running +Z, both starting at the top-left corner.
  const xTape = createTape(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(0, 0, -TAPE_WIDTH / 2),
  );
  const yTape = createTape(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(-TAPE_WIDTH / 2, 0, 0),
  );
  [xTape, yTape].forEach((tape) => {
    tape.mesh.material.depthTest = false;
    tape.mesh.renderOrder = TAPE_ORDER;
    group.add(tape.mesh);
  });

  const xMeasure = createMeasure();
  const yMeasure = createMeasure();
  group.add(xMeasure.group, yMeasure.group);

  const connectorGeometry = new THREE.CylinderGeometry(1, 1, 1, 6);
  const connectors = [0, 1].map(() => {
    const rod = new THREE.Mesh(
      connectorGeometry,
      new THREE.MeshBasicMaterial({
        color: 0x3c434c,
        transparent: true,
        opacity: CONNECTOR_OPACITY,
        depthTest: false,
        depthWrite: false,
      }),
    );
    rod.renderOrder = CONNECTOR_ORDER;
    rod.visible = false;
    group.add(rod);
    return rod;
  });

  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const ghostPoint = new THREE.Vector3();
  const centre = new THREE.Vector3();

  function setMeasureInk(measure, ink) {
    measure.rod.material.color.set(ink);
    measure.heads.forEach((head) => head.material.color.set(ink));
  }

  function placeConnector(rod, x1, z1, x2, z2, camera, viewportHeight) {
    dir.set(x2 - x1, 0, z2 - z1);
    const length = dir.length();
    if (length < 1e-4) {
      rod.visible = false;
      return;
    }
    const wpp = worldPerPixel(camera, camera.position.distanceTo(ghostPoint.set((x1 + x2) / 2, PLANE_Y, (z1 + z2) / 2)), viewportHeight);
    const radius = Math.max(CONNECTOR_RADIUS_PX * wpp, 1e-4);
    rod.visible = true;
    rod.position.set((x1 + x2) / 2, PLANE_Y, (z1 + z2) / 2);
    rod.scale.set(radius, length, radius);
    rod.quaternion.setFromUnitVectors(UP, dir.normalize());
  }

  function update({ panelBox, ghostX, ghostZ, camera, viewportWidth, viewportHeight, settings }) {
    if (!panelBox || panelBox.isEmpty() || !camera || !(viewportWidth > 0) || !(viewportHeight > 0)) {
      group.visible = false;
      return;
    }
    const minX = panelBox.min.x;
    const maxX = panelBox.max.x;
    const minZ = panelBox.min.z;
    const maxZ = panelBox.max.z;
    const width = maxX - minX;
    const depth = maxZ - minZ;
    if (!(width > 0.5) || !(depth > 0.5)) {
      group.visible = false;
      return;
    }

    const theme = themeFor(settings.background);
    const steps = GRID_STEPS[gridFamily(settings)];

    layoutTape(xTape, minX, minZ, width);
    bakeTape(xTape, width, steps.mid, steps.thin, theme, 'top');
    layoutTape(yTape, minX, minZ, depth);
    bakeTape(yTape, depth, steps.mid, steps.thin, theme, 'bottom');

    const unit = getUnit(settings);
    const fmt = (value) => `${formatLength(value, settings)} ${unit}`;
    const dx = ghostX - minX;
    const dy = ghostZ - minZ;

    setMeasureInk(xMeasure, theme.ink);
    setMeasureInk(yMeasure, theme.ink);
    connectors.forEach((rod) => rod.material.color.set(theme.ink));
    centre.set(minX + width / 2, PLANE_Y, minZ + depth / 2);

    // X: along the panel's top edge, 0 at the top-left corner. The readout chip
    // rides the moving end (chipAt) so it tracks the object 1:1 along the ruler.
    const hasX = Math.abs(dx) > 1e-3;
    xMeasure.group.visible = hasX;
    if (hasX) {
      from.set(minX, PLANE_Y, minZ);
      to.set(ghostX, PLANE_Y, minZ);
      layoutMeasure(
        xMeasure,
        { text: `X ${fmt(dx)}`, from, to, level: true, gapAxis: 'width', chipAt: to },
        camera,
        viewportWidth,
        viewportHeight,
        centre,
      );
    }
    // Y (depth on the work plane): along the panel's left edge from the corner.
    const hasY = Math.abs(dy) > 1e-3;
    yMeasure.group.visible = hasY;
    if (hasY) {
      from.set(minX, PLANE_Y, minZ);
      to.set(minX, PLANE_Y, ghostZ);
      layoutMeasure(
        yMeasure,
        { text: `Y ${fmt(dy)}`, from, to, level: true, chipAt: to },
        camera,
        viewportWidth,
        viewportHeight,
        centre,
      );
    }

    // Thin connectors link the ghost's centre to each dimension line's end.
    placeConnector(connectors[0], ghostX, ghostZ, ghostX, minZ, camera, viewportHeight);
    placeConnector(connectors[1], ghostX, ghostZ, minX, ghostZ, camera, viewportHeight);

    group.visible = true;
  }

  function hide() {
    group.visible = false;
  }

  return { group, update, hide };
}
