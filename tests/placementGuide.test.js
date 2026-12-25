import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createPlacementGuide } from '../src/placementGuide.js';

// The coordinate guide paints its tape and readout textures through 2D canvases,
// which node does not provide. The stub swallows every draw call; the tests only
// read the Object3D positions the guide lays out.

function stubCanvas() {
  const ctx = {
    canvas: null,
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    measureText: (text) => ({ width: String(text).length * 18 }),
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() {},
    fill() {},
    stroke() {},
    fillText() {},
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  ctx.canvas = canvas;
  return canvas;
}

function createGuideHarness() {
  globalThis.document = { createElement: (tag) => (tag === 'canvas' ? stubCanvas() : null) };
  const guide = createPlacementGuide();
  const camera = new THREE.PerspectiveCamera(45, 800 / 600, 0.1, 2000);
  camera.position.set(0, 260, 220);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const panelBox = new THREE.Box3(new THREE.Vector3(-100, 0, -75), new THREE.Vector3(100, 0, 75));
  const settings = { background: '#ffffff', units: 'mm', gridWidth: 200, gridLength: 200 };
  const chips = [];
  guide.group.traverse((object) => {
    if (object.isSprite) chips.push(object);
  });
  const show = (ghostX, ghostZ) =>
    guide.update({ panelBox, ghostX, ghostZ, camera, viewportWidth: 800, viewportHeight: 600, settings });
  // [x chip, y chip]: the X measure is created before the Y measure.
  return { guide, chips, show };
}

test('the X readout chip rides the moving end of its line, not its midpoint', () => {
  const { chips, show } = createGuideHarness();
  assert.equal(chips.length, 2, 'the guide owns one readout chip per axis');

  show(20, 10);
  const first = chips[0].position.x;
  show(70, 10); // the object moved 50 along the panel's top edge
  const second = chips[0].position.x;

  // A midpoint-anchored chip would advance 25 here; the readout must track the
  // object 1:1 along the ruler.
  assert.ok(Math.abs(second - first - 50) < 1e-6, `X chip must move with the object (moved ${second - first})`);
});

test('the Y readout chip rides the moving end of its line, not its midpoint', () => {
  const { chips, show } = createGuideHarness();

  show(20, 10);
  const first = chips[1].position.z;
  show(20, 40); // the object moved 30 down the panel's left edge
  const second = chips[1].position.z;

  // Midpoint anchoring would move this 15. The tiny slack allows for the `level`
  // lift, which nudges the chip along camera-up (not pure world-Y) on a tilted view.
  assert.ok(
    Math.abs(second - first - 30) < 0.5,
    `Y chip must move with the object (moved ${second - first})`,
  );
});
