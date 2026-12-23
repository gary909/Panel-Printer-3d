import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createInteraction } from '../src/interaction.js';

// A DOM-less harness: the canvas and window are tiny listener registries and
// handlers are invoked directly with synthetic events. interaction.js is pure
// event routing over callback seams, so this exercises it end to end.

function element() {
  const listeners = new Map();
  return {
    style: {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    emit(type, event) {
      (listeners.get(type) || []).forEach((fn) => fn(event));
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }),
    clientWidth: 800,
    clientHeight: 600,
  };
}

function createHarness() {
  const win = element();
  let homeOpen = false;
  globalThis.window = win;
  globalThis.document = { body: { classList: { contains: (name) => name === 'home-open' && homeOpen } } };

  const canvas = element();
  const renderer = { domElement: canvas };
  const camera = new THREE.PerspectiveCamera(45, 800 / 600, 0.1, 200);
  camera.position.set(0, 10, 0.01);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const makeBox = (x) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial());
    mesh.position.set(x, 0, 0);
    mesh.userData = { shapeType: 'box' };
    return mesh;
  };
  const box = makeBox(0);
  const farBox = makeBox(6);
  const state = { shapes: [box], selected: [], snap: 2 };

  const calls = {
    selection: 0, deleted: 0, mode: [], undo: 0, redo: 0, duplicate: 0, group: 0, ungroup: 0,
    selectAll: 0, copy: 0, paste: 0, drop: 0, focus: 0, toggleHole: 0, zoomIn: 0, zoomOut: 0,
    nudge: [], nudgeEnd: 0, bodyStart: [], bodyMove: 0, bodyEnd: 0,
    placementMove: 0, placementConfirm: 0, placementCancel: 0,
  };
  let placing = false;
  let acceptBodyDrag = true;

  const interaction = createInteraction({
    renderer,
    camera,
    state,
    onSelectionChange: () => { calls.selection += 1; },
    onDelete: () => { calls.deleted += 1; },
    onSetMode: (mode) => { calls.mode.push(mode); },
    onUndo: () => { calls.undo += 1; },
    onRedo: () => { calls.redo += 1; },
    onDuplicate: () => { calls.duplicate += 1; },
    onGroup: () => { calls.group += 1; },
    onUngroup: () => { calls.ungroup += 1; },
    onSelectAll: () => { calls.selectAll += 1; },
    onNudge: (dx, dz) => { calls.nudge.push([dx, dz]); },
    onNudgeEnd: () => { calls.nudgeEnd += 1; },
    onToggleHoleKey: () => { calls.toggleHole += 1; },
    onFocus: () => { calls.focus += 1; },
    onZoomIn: () => { calls.zoomIn += 1; },
    onZoomOut: () => { calls.zoomOut += 1; },
    onCopy: () => { calls.copy += 1; },
    onPaste: () => { calls.paste += 1; },
    onDrop: () => { calls.drop += 1; },
    pickFrameHandle: () => null,
    pickRulerHandle: () => null,
    isPlacing: () => placing,
    onPlacementMove: () => { calls.placementMove += 1; },
    onPlacementConfirm: () => { calls.placementConfirm += 1; },
    onPlacementCancel: () => { calls.placementCancel += 1; },
    onBodyDragStart: (object, raycaster, event) => {
      calls.bodyStart.push({ object, event });
      return acceptBodyDrag;
    },
    onBodyDragMove: () => { calls.bodyMove += 1; },
    onBodyDragEnd: () => { calls.bodyEnd += 1; },
  });

  // Where a world point lands on the 800x600 canvas.
  const screenOf = (point) => {
    const v = point.clone().project(camera);
    return { x: Math.round((v.x + 1) * 400), y: Math.round((1 - v.y) * 300) };
  };

  const event = (type, x, y, extra = {}) => ({
    type, button: 0, clientX: x, clientY: y, shiftKey: false, target: canvas,
    key: '', preventDefault() {}, stopPropagation() {}, ...extra,
  });

  const h = {
    win, canvas, camera, box, farBox, state, calls, interaction,
    setPlacing: (value) => { placing = value; },
    setHomeOpen: (value) => { homeOpen = value; },
    setAcceptBodyDrag: (value) => { acceptBodyDrag = value; },
    screenOf,
    press(x, y, extra) {
      const e = event('pointerdown', x, y, extra);
      win.emit('pointerdown', e); // capture-phase window handler
      canvas.emit('pointerdown', e);
    },
    move(x, y, extra) {
      const e = event('pointermove', x, y, extra);
      canvas.emit('pointermove', e);
      win.emit('pointermove', e);
    },
    release(x, y, extra) {
      win.emit('pointerup', event('pointerup', x, y, extra));
    },
    click(x, y, extra) {
      h.press(x, y, extra);
      h.release(x, y, extra);
    },
    key(type, key, extra = {}) {
      win.emit(type, { type, key, ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: 'BODY' }, preventDefault() {}, ...extra });
    },
  };
  return h;
}

test('click selects the box under the pointer and empty space clears it', () => {
  const h = createHarness();
  const center = h.screenOf(h.box.position);
  h.click(center.x, center.y);
  assert.deepEqual(h.state.selected, [h.box], 'the box must be selected');
  assert.equal(h.calls.selection, 1, 'the selection seam must fire');

  h.click(5, 5);
  assert.deepEqual(h.state.selected, [], 'clicking empty space must clear the selection');
  assert.equal(h.calls.selection, 2);
});

test('shift-click toggles selection membership', () => {
  const h = createHarness();
  const center = h.screenOf(h.box.position);
  h.click(center.x, center.y);

  h.click(center.x, center.y, { shiftKey: true });
  assert.deepEqual(h.state.selected, [], 'shift-clicking a selected box must deselect it');

  h.click(center.x, center.y, { shiftKey: true });
  assert.deepEqual(h.state.selected, [h.box], 'shift-clicking it again must reselect it');
});

test('a press that moves beyond the click threshold is a drag, not a click', () => {
  const h = createHarness();
  const center = h.screenOf(h.box.position);
  h.press(center.x, center.y);
  h.move(center.x + 40, center.y + 40);
  h.release(center.x + 40, center.y + 40);
  assert.deepEqual(h.state.selected, [], 'a dragged press must not change the selection');
  assert.equal(h.calls.selection, 0);
});

test('a body drag forwards press, move and release to its owner', () => {
  const h = createHarness();
  const center = h.screenOf(h.box.position);
  h.press(center.x, center.y);
  assert.equal(h.calls.bodyStart.length, 1, 'the owner must be offered the object');
  assert.equal(h.calls.bodyStart[0].object, h.box);

  h.move(center.x + 30, center.y);
  assert.equal(h.calls.bodyMove, 1, 'moving while dragging must forward to the owner');
  h.release(center.x + 30, center.y);
  assert.equal(h.calls.bodyEnd, 1, 'release must always end the session');
});

test('a refused body drag falls through to click selection', () => {
  const h = createHarness();
  h.setAcceptBodyDrag(false);
  const center = h.screenOf(h.box.position);
  h.click(center.x, center.y);
  assert.equal(h.calls.bodyStart.length, 1, 'the owner was still offered the drag');
  assert.deepEqual(h.state.selected, [h.box], 'a refused drag leaves a plain click');
});

test('placing mode routes the pointer to the placement seams', () => {
  const h = createHarness();
  h.setPlacing(true);
  h.move(300, 200);
  assert.equal(h.calls.placementMove, 1, 'pointer moves must go to the ghost');
  assert.equal(h.canvas.style.cursor, 'crosshair', 'the placement cursor must show');

  h.press(300, 200);
  h.release(300, 200);
  assert.equal(h.calls.placementConfirm, 1, 'the click must confirm the placement');
  assert.deepEqual(h.state.selected, [], 'confirming must not run selection');

  h.key('keydown', 'Escape');
  assert.equal(h.calls.placementCancel, 1, 'Escape must cancel the placement');
  h.key('keydown', 'Delete');
  assert.equal(h.calls.deleted, 0, 'other shortcuts must wait while placing');
});

test('modifier shortcuts route to their seams', () => {
  const h = createHarness();
  const mod = { ctrlKey: true };
  h.key('keydown', 'z', mod);
  h.key('keydown', 'z', { ...mod, shiftKey: true });
  h.key('keydown', 'y', mod);
  h.key('keydown', 'd', mod);
  h.key('keydown', 'a', mod);
  h.key('keydown', 'c', mod);
  h.key('keydown', 'v', mod);
  h.key('keydown', 'g', mod);
  h.key('keydown', 'g', { ...mod, shiftKey: true });
  assert.equal(h.calls.undo, 1);
  assert.equal(h.calls.redo, 2, 'shift+z and y both redo');
  assert.equal(h.calls.duplicate, 1);
  assert.equal(h.calls.selectAll, 1);
  assert.equal(h.calls.copy, 1);
  assert.equal(h.calls.paste, 1);
  assert.equal(h.calls.group, 1);
  assert.equal(h.calls.ungroup, 1);
});

test('tool keys and zoom keys route to their seams', () => {
  const h = createHarness();
  h.key('keydown', 'w');
  h.key('keydown', 'e');
  h.key('keydown', 'r');
  h.key('keydown', 'h');
  h.key('keydown', 'd');
  h.key('keydown', 'f');
  h.key('keydown', '+');
  h.key('keydown', '-');
  assert.deepEqual(h.calls.mode, ['translate', 'rotate', 'scale']);
  assert.equal(h.calls.toggleHole, 1);
  assert.equal(h.calls.drop, 1);
  assert.equal(h.calls.focus, 1);
  assert.equal(h.calls.zoomIn, 1);
  assert.equal(h.calls.zoomOut, 1);
});

test('arrow keys nudge by the snap step and end the burst on keyup', () => {
  const h = createHarness();
  h.key('keydown', 'ArrowRight');
  h.key('keydown', 'ArrowLeft');
  h.key('keydown', 'ArrowUp');
  h.key('keydown', 'ArrowDown');
  assert.deepEqual(h.calls.nudge, [[2, 0], [-2, 0], [0, -2], [0, 2]]);
  h.key('keyup', 'ArrowRight');
  assert.equal(h.calls.nudgeEnd, 1, 'releasing an arrow key must end the nudge burst');
  h.key('keyup', 'a');
  assert.equal(h.calls.nudgeEnd, 1, 'other keys must not end the burst');
});

test('Escape clears the selection and Delete deletes only when something is selected', () => {
  const h = createHarness();
  const center = h.screenOf(h.box.position);
  h.key('keydown', 'Delete');
  assert.equal(h.calls.deleted, 0, 'nothing selected means nothing to delete');

  h.click(center.x, center.y);
  h.key('keydown', 'Delete');
  assert.equal(h.calls.deleted, 1);
  h.key('keydown', 'Escape');
  assert.deepEqual(h.state.selected, [], 'Escape must clear the selection');
});

test('shortcuts are ignored while typing and behind the home screen', () => {
  const h = createHarness();
  h.key('keydown', 'w', { target: { tagName: 'INPUT' } });
  assert.deepEqual(h.calls.mode, [], 'typing in a field must block scene shortcuts');

  h.setHomeOpen(true);
  h.key('keydown', 'w');
  h.key('keydown', 'Delete');
  assert.deepEqual(h.calls.mode, [], 'the launcher must block scene shortcuts');
  assert.equal(h.calls.deleted, 0);
});

test('hovering shows the grab cursor and locked shapes refuse it', () => {
  const h = createHarness();
  const center = h.screenOf(h.box.position);
  h.move(center.x, center.y);
  assert.equal(h.canvas.style.cursor, 'grab', 'an unlocked shape advertises the drag');

  h.box.userData.locked = true;
  h.move(center.x, center.y);
  assert.equal(h.canvas.style.cursor, '', 'a locked shape must not advertise the drag');

  h.move(5, 5);
  assert.equal(h.canvas.style.cursor, '', 'empty space clears the cursor');
});

test('select() via the API respects additive toggling', () => {
  const h = createHarness();
  h.interaction.select(h.box, false);
  assert.deepEqual(h.state.selected, [h.box]);
  h.interaction.select(h.farBox, true);
  assert.deepEqual(h.state.selected, [h.box, h.farBox]);
  h.interaction.select(h.box, true);
  assert.deepEqual(h.state.selected, [h.farBox], 'adding a selected shape removes it');
});
