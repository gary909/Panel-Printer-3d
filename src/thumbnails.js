import { Matrix4 } from 'three';
import { readProjectSceneRaw } from './projects.js';
import { SCENE_VERSION } from './save.js';
import { DEFAULT_PANEL_COLOR } from './shapes.js';

// Launcher thumbnails: a compact 2D top-down projection of each saved scene,
// drawn onto a transparent canvas from the stored geometry (only the upward
// facing surfaces are kept, then meshes are painted bottom-to-top).
const THUMB_W = 360;
const THUMB_H = 240;
const THUMB_PAD = 18;
const DEFAULT_COLOR = DEFAULT_PANEL_COLOR;
const HIDDEN_MESH = 1e-7;
const cache = new Map(); // project id -> { stamp, url }

function fillFor(entry) {
  if (entry.solid === false) return 'rgba(214, 69, 69, 0.38)';
  const base = Number.isFinite(entry.color) ? entry.color : DEFAULT_COLOR;
  const r = (base >> 16) & 255;
  const g = (base >> 8) & 255;
  const b = base & 255;
  if (entry.transparent === true) return `rgba(${r}, ${g}, ${b}, 0.3)`;
  return `rgb(${r}, ${g}, ${b})`;
}

function flattenMeshes(objects, parent, out) {
  if (!Array.isArray(objects)) return;
  for (const entry of objects) {
    if (!entry || typeof entry !== 'object') continue;
    const local = new Matrix4();
    if (Array.isArray(entry.matrix) && entry.matrix.length === 16) local.fromArray(entry.matrix);
    const world = new Matrix4().multiplyMatrices(parent, local);
    if (entry.kind === 'group') {
      flattenMeshes(entry.children, world, out);
    } else if (entry.kind === 'mesh' && entry.shapeType !== 'reference') {
      out.push({ entry, world });
    }
  }
}

function prepareMesh(entry, world) {
  const geometry = entry.geometry;
  const pos = geometry && geometry.position;
  if (!Array.isArray(pos) || pos.length < 9) return null;
  const e = world.elements;
  const count = Math.floor(pos.length / 3);
  const wx = new Float32Array(count);
  const wy = new Float32Array(count);
  const wz = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const x = pos[i * 3];
    const y = pos[i * 3 + 1];
    const z = pos[i * 3 + 2];
    wx[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    wy[i] = e[1] * x + e[5] * y + e[9] * z + e[13];
    wz[i] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  const index = Array.isArray(geometry.index) && geometry.index.length ? geometry.index : null;
  const triTotal = Math.floor((index ? index.length : count) / 3);
  const visible = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxY = -Infinity;
  for (let t = 0; t < triTotal; t += 1) {
    const ia = index ? index[t * 3] : t * 3;
    const ib = index ? index[t * 3 + 1] : t * 3 + 1;
    const ic = index ? index[t * 3 + 2] : t * 3 + 2;
    if (ia >= count || ib >= count || ic >= count) continue;
    // Upward-facing check from the world-space triangle winding (top view).
    const ux = wx[ib] - wx[ia];
    const uz = wz[ib] - wz[ia];
    const vx = wx[ic] - wx[ia];
    const vz = wz[ic] - wz[ia];
    if (uz * vx - ux * vz <= HIDDEN_MESH) continue;
    visible.push(ia, ib, ic);
    minX = Math.min(minX, wx[ia], wx[ib], wx[ic]);
    maxX = Math.max(maxX, wx[ia], wx[ib], wx[ic]);
    minZ = Math.min(minZ, wz[ia], wz[ib], wz[ic]);
    maxZ = Math.max(maxZ, wz[ia], wz[ib], wz[ic]);
    maxY = Math.max(maxY, wy[ia], wy[ib], wy[ic]);
  }
  if (!visible.length) return null;
  return { wx, wz, visible, minX, maxX, minZ, maxZ, maxY, fill: fillFor(entry) };
}

export function renderSceneThumbnail(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  if (typeof data.version === 'number' && data.version > SCENE_VERSION) return null;

  const flattened = [];
  flattenMeshes(data.objects, new Matrix4(), flattened);
  const entries = [];
  for (const { entry, world } of flattened) {
    const prepared = prepareMesh(entry, world);
    if (prepared) entries.push(prepared);
  }
  if (!entries.length) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const mesh of entries) {
    minX = Math.min(minX, mesh.minX);
    maxX = Math.max(maxX, mesh.maxX);
    minZ = Math.min(minZ, mesh.minZ);
    maxZ = Math.max(maxZ, mesh.maxZ);
  }
  const spanX = Math.max(0.001, maxX - minX);
  const spanZ = Math.max(0.001, maxZ - minZ);
  const scale = Math.min(
    (THUMB_W - THUMB_PAD * 2) / spanX,
    (THUMB_H - THUMB_PAD * 2) / spanZ
  );
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const toX = (x) => THUMB_W / 2 + (x - cx) * scale;
  const toY = (z) => THUMB_H / 2 + (z - cz) * scale;

  const canvas = document.createElement('canvas');
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  entries.sort((a, b) => a.maxY - b.maxY);
  for (const mesh of entries) {
    const path = new Path2D();
    for (let i = 0; i < mesh.visible.length; i += 3) {
      const a = mesh.visible[i];
      const b = mesh.visible[i + 1];
      const c = mesh.visible[i + 2];
      path.moveTo(toX(mesh.wx[a]), toY(mesh.wz[a]));
      path.lineTo(toX(mesh.wx[b]), toY(mesh.wz[b]));
      path.lineTo(toX(mesh.wx[c]), toY(mesh.wz[c]));
      path.closePath();
    }
    ctx.fillStyle = mesh.fill;
    ctx.fill(path);
  }
  try {
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export async function getProjectThumbnail(project) {
  if (!project || !project.id) return null;
  const stamp = project.updatedAt || 0;
  const cached = cache.get(project.id);
  if (cached && cached.stamp === stamp) return cached.url;
  let url = null;
  try {
    const raw = await readProjectSceneRaw(project.id);
    if (raw) url = renderSceneThumbnail(raw);
  } catch {
    url = null;
  }
  cache.set(project.id, { stamp, url });
  return url;
}
