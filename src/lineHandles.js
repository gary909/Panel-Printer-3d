// Screen-constant endpoint handles for line markings.
import * as THREE from 'three';
import { worldPerPixel } from './screenScale.js';

const HANDLE_PX = 13;
const START_PX = 10;
const BASE_COLOR = 0xffffff;
const HOVER_COLOR = 0xff6a3d;

function makeEndpointTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 26, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 20, 26, 0.92)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 20, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createLineHandles() {
  const texture = makeEndpointTexture();
  const group = new THREE.Group();
  group.name = 'line-endpoints';
  group.visible = false;
  const handles = new Map();

  ['line-start', 'line-end'].forEach((id) => {
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    material.color.setHex(BASE_COLOR);
    const handle = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    handle.rotation.x = -Math.PI / 2;
    handle.renderOrder = 997;
    handle.userData.handle = id;
    handle.visible = false;
    group.add(handle);
    handles.set(id, handle);
  });

  const drawGroup = new THREE.Group();
  drawGroup.name = 'line-draw-start';
  drawGroup.visible = false;
  const startMaterial = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  startMaterial.color.setHex(HOVER_COLOR);
  const startMarker = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), startMaterial);
  startMarker.rotation.x = -Math.PI / 2;
  startMarker.renderOrder = 998;
  drawGroup.add(startMarker);

  return { group, drawGroup, handles, startMarker, ink: { base: BASE_COLOR, hover: HOVER_COLOR } };
}

function handleSize(camera, point, viewportHeight, px) {
  if (!camera || !viewportHeight) return 0;
  const wpp = worldPerPixel(camera, camera.position.distanceTo(point), viewportHeight);
  return Math.max(0.001, px * wpp);
}

export function updateLineHandles(handles, { start, end, camera, viewportHeight, visible }) {
  const show = visible === true && start && end && viewportHeight > 0;
  handles.group.visible = show;
  if (!show) return;
  const points = { 'line-start': start, 'line-end': end };
  handles.handles.forEach((mesh, id) => {
    const point = points[id];
    const size = handleSize(camera, point, viewportHeight, HANDLE_PX);
    mesh.visible = size > 0;
    mesh.position.set(point.x, point.y + 0.03, point.z);
    mesh.scale.set(size, size, 1);
    mesh.userData.size = size;
  });
}

export function pickLineHandle(handles, raycaster) {
  if (handles.group.visible === false) return null;
  const hits = raycaster.intersectObjects([...handles.handles.values()], false);
  return hits.length ? hits[0].object.userData.handle : null;
}

export function setHoveredLineHandle(handles, id) {
  const base = handles.ink?.base ?? BASE_COLOR;
  const hover = handles.ink?.hover ?? HOVER_COLOR;
  handles.handles.forEach((mesh, key) => mesh.material.color.setHex(key === id ? hover : base));
}

export function setLineHandlesInk(handles, ink) {
  handles.ink = ink;
  setHoveredLineHandle(handles, null);
  handles.startMarker.material.color.setHex(ink.hover);
}

export function updateLineStart(handles, { point, camera, viewportHeight, visible }) {
  const show = visible === true && point && viewportHeight > 0;
  handles.drawGroup.visible = show;
  if (!show) return;
  const size = handleSize(camera, point, viewportHeight, START_PX);
  handles.startMarker.position.set(point.x, point.y + 0.03, point.z);
  handles.startMarker.scale.set(size, size, 1);
}

export function hideLineStart(handles) {
  handles.drawGroup.visible = false;
}
