import * as THREE from 'three';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { zipSync, strToU8 } from 'fflate';
import { build3MF, meshColourHex } from './threeMF.js';

const fmt = (n) => n.toLocaleString();

// The export dialog: scope (selection or whole scene), live vertex/triangle
// counts, optional meshoptimizer decimation and the STL/OBJ/GLB downloads.
// Nothing here touches the rest of the app except the scene state it reads and
// the `getMeshes` traversal helper, both injected by main.js.
export function createExporter({ getState, getMeshes }) {
  const modal = document.getElementById('export-modal');
  const dialog = document.getElementById('export-dialog');
  const scopeSelect = document.getElementById('export-scope');
  const selectionOption = scopeSelect.querySelector('option[value="selection"]');
  const formatButtons = [...document.querySelectorAll('#export-dialog [data-format]')];
  const counts = document.getElementById('export-counts');
  const decimate = document.getElementById('export-decimate');
  const decimateValue = document.getElementById('export-decimate-value');
  const decimated = document.getElementById('export-decimated');
  const empty = document.getElementById('export-empty');
  const exportConfirm = document.getElementById('export-confirm');
  const trigger = document.getElementById('export');

  const MIN_DECIMATE_TRIS = 24;
  let selectedFormat = 'stl';
  let returnFocus = trigger;
  let busy = false;
  let previewTimer = null;
  let previewToken = 0;
  let decimationCache = null;
  let simplifyToolsPromise = null;

  function exportObjects() {
    const state = getState();
    const objects = scopeSelect.value === 'selection' ? [...state.selected] : [...state.shapes];
    // Reference images are tracing guides, not geometry.
    return objects.filter((object) => !getMeshes(object).every((mesh) => mesh.userData.referenceImage === true));
  }

  function triCount(geometry) {
    return Math.round((geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3);
  }

  function collectExportStats(objects) {
    let verts = 0;
    let tris = 0;
    objects.forEach((object) => {
      getMeshes(object).forEach((mesh) => {
        if (mesh.userData.referenceImage) return;
        const geometry = mesh.geometry;
        if (!geometry?.attributes?.position) return;
        verts += geometry.attributes.position.count;
        tris += triCount(geometry);
      });
    });
    return { verts, tris };
  }

  function syncFormatSelection(isEmpty = exportObjects().length === 0) {
    formatButtons.forEach((btn) => {
      const selected = btn.dataset.format === selectedFormat;
      btn.classList.toggle('selected', selected);
      btn.setAttribute('aria-pressed', String(selected));
      btn.disabled = busy || isEmpty;
    });
    if (exportConfirm) exportConfirm.disabled = busy || isEmpty || !selectedFormat;
  }

  function updateExportState() {
    const objects = exportObjects();
    const stats = collectExportStats(objects);
    counts.textContent = `Vertices ${fmt(stats.verts)} · Triangles ${fmt(stats.tris)}`;

    const isEmpty = objects.length === 0;
    empty.hidden = !isEmpty;
    scopeSelect.disabled = busy;
    decimate.disabled = busy || isEmpty;
    syncFormatSelection(isEmpty);
  }

  function setExportBusy(isBusy) {
    busy = isBusy;
    if (isBusy) {
      clearTimeout(previewTimer);
      previewTimer = null;
    }
    dialog.setAttribute('aria-busy', String(isBusy));
    updateExportState();
  }

  // meshoptimizer's WASM is ~55 KB, so only load it when decimation is first used.
  function loadSimplifyTools() {
    if (!simplifyToolsPromise) {
      simplifyToolsPromise = Promise.all([
        import('three/addons/modifiers/SimplifyModifier.js'),
        import('three/addons/utils/BufferGeometryUtils.js'),
      ]).then(([modifierModule, utilsModule]) => ({
        modifier: new modifierModule.SimplifyModifier(),
        mergeVertices: utilsModule.mergeVertices,
      })).catch((error) => {
        simplifyToolsPromise = null;
        throw error;
      });
    }
    return simplifyToolsPromise;
  }

  // Drop the cached decimated group and the geometries we created for it — never
  // the scene's shared geometries.
  function invalidateDecimation() {
    previewToken += 1;
    clearTimeout(previewTimer);
    previewTimer = null;
    if (decimationCache) {
      decimationCache.owned.forEach((geometry) => geometry.dispose());
      decimationCache = null;
    }
    if (decimated) {
      decimated.textContent = '';
    }
  }


  function openExportDialog({ returnFocus: focusTarget } = {}) {
    if (focusTarget === null) returnFocus = null;
    else returnFocus = focusTarget instanceof HTMLElement ? focusTarget : trigger;
    const hasSelection = getState().selected.length > 0;
    selectionOption.disabled = !hasSelection;
    scopeSelect.value = hasSelection ? 'selection' : 'scene';
    decimate.value = '0';
    decimateValue.textContent = '0%';
    invalidateDecimation();
    updateExportState();
    modal.classList.add('show');
    scopeSelect.focus();
  }

  function closeExportDialog() {
    if (busy) return;
    modal.classList.remove('show');
    invalidateDecimation();
    const focusTarget = returnFocus && returnFocus.isConnected ? returnFocus : null;
    if (focusTarget) focusTarget.focus();
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    returnFocus = trigger;
  }

  function buildExportGroup() {
    const group = new THREE.Group();
    exportObjects().forEach((o) => group.add(o.clone(true)));
    // Reference planes are guides only; drop them from the export copy.
    const guides = [];
    group.traverse((object) => { if (object.isMesh && object.userData.referenceImage) guides.push(object); });
    guides.forEach((mesh) => { if (mesh.parent) mesh.parent.remove(mesh); });
    group.updateMatrixWorld(true);
    return group;
  }

  // Simplify one cloned mesh. Its geometry may be shared with the scene, so only
  // the new geometries we create are tracked for later disposal.
  async function decimateMesh(mesh, reduction, tools, owned) {
    const original = mesh.geometry;
    if (!original?.attributes?.position) return;
    const tris = triCount(original);
    if (tris < MIN_DECIMATE_TRIS) return;

    let temporary = null;
    try {
      // Indexed primitives can contain seam-duplicated vertices (UV/normal/cap
      // seams); weld them first so edges can collapse across those seams.
      temporary = tools.mergeVertices(original);
      const welded = temporary;
      const targetTris = Math.max(MIN_DECIMATE_TRIS, Math.round(tris * (1 - reduction)));
      const remove = Math.round((1 - targetTris / tris) * welded.attributes.position.count);
      if (remove <= 0) return;

      const simplified = await tools.modifier.modify(welded, remove);
      if (simplified?.attributes?.position?.count > 0) {
        mesh.geometry = simplified;
        owned.push(simplified);
      } else {
        simplified?.dispose();
      }
    } catch (error) {
      console.warn('Decimation failed for a mesh; keeping the original.', error);
    } finally {
      temporary?.dispose();
    }
  }

  async function buildDecimatedGroup(reduction, token) {
    const tools = await loadSimplifyTools();
    if (token !== previewToken) return null;

    const group = buildExportGroup();
    const owned = [];
    try {
      const meshes = [];
      group.traverse((object) => { if (object.isMesh) meshes.push(object); });

      for (const mesh of meshes) {
        if (token !== previewToken) break;
        await decimateMesh(mesh, reduction, tools, owned);
      }
      if (token !== previewToken) {
        owned.forEach((geometry) => geometry.dispose());
        return null;
      }
      return { group, stats: collectExportStats([group]), owned };
    } catch (error) {
      owned.forEach((geometry) => geometry.dispose());
      throw error;
    }
  }

  async function previewDecimation() {
    const reduction = Number(decimate.value) / 100;
    if (reduction <= 0 || !exportObjects().length) return;

    const token = previewToken;
    decimated.textContent = 'Decimating…';
    try {
      const result = await buildDecimatedGroup(reduction, token);
      if (!result || token !== previewToken) return;
      if (decimationCache) decimationCache.owned.forEach((geometry) => geometry.dispose());
      decimationCache = { key: decimationKey(), ...result };
      decimated.textContent = `Decimated: ${fmt(result.stats.verts)} verts · ${fmt(result.stats.tris)} tris`;
    } catch (error) {
      console.error('Decimation failed:', error);
      if (token === previewToken) decimated.textContent = 'Decimation unavailable.';
    }
  }

  function decimationKey() {
    return `${scopeSelect.value}:${decimate.value}`;
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => { previewDecimation(); }, 200);
  }

  function download(filename, data, type = 'application/octet-stream') {
    const blob = new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Build a separate group per effective display colour. Each leaf mesh becomes
  // a world-transformed clone so STLExporter keeps placement while each colour
  // can be handled as one print/assembly part.
  function partitionByColour(group) {
    group.updateMatrixWorld(true);
    const buckets = new Map();
    group.traverse((mesh) => {
      if (!mesh.isMesh || mesh.userData?.referenceImage) return;
      if (!mesh.geometry?.attributes?.position) return;
      const colour = meshColourHex(mesh);
      let bucket = buckets.get(colour);
      if (!bucket) {
        bucket = { colour, key: colour.toString(16).padStart(6, '0'), group: new THREE.Group(), meshes: 0 };
        buckets.set(colour, bucket);
      }
      const leaf = new THREE.Mesh(mesh.geometry, mesh.material);
      mesh.matrixWorld.decompose(leaf.position, leaf.quaternion, leaf.scale);
      leaf.userData = { ...mesh.userData };
      bucket.group.add(leaf);
      bucket.meshes += 1;
    });
    const result = [...buckets.values()].sort((a, b) => a.colour - b.colour);
    result.forEach((bucket) => bucket.group.updateMatrixWorld(true));
    return result;
  }

  async function downloadExport(format) {
    if (busy || !format || !exportObjects().length) return;

    const reduction = Number(decimate.value) / 100;
    setExportBusy(true);

    try {
      let group;
      if (reduction > 0) {
        const key = decimationKey();
        if (!decimationCache || decimationCache.key !== key) {
          const token = ++previewToken;
          decimated.textContent = 'Decimating…';
          const result = await buildDecimatedGroup(reduction, token);
          if (!result) return;
          if (decimationCache) decimationCache.owned.forEach((geometry) => geometry.dispose());
          decimationCache = { key, ...result };
          decimated.textContent = `Decimated: ${fmt(result.stats.verts)} verts · ${fmt(result.stats.tris)} tris`;
        }
        group = decimationCache.group;
      } else {
        group = buildExportGroup();
      }

      const base = scopeSelect.value === 'selection' ? 'panel-selection' : 'panel-model';
      if (format === 'stl') {
        download(`${base}.stl`, new STLExporter().parse(group), 'model/stl');
      } else if (format === 'obj') {
        download(`${base}.obj`, new OBJExporter().parse(group), 'text/plain');
      } else if (format === 'glb') {
        const result = await new Promise((resolve, reject) => {
          new GLTFExporter().parse(group, resolve, reject, { binary: true });
        });
        download(`${base}.glb`, result, 'model/gltf-binary');
      } else if (format === '3mf') {
        const result = build3MF(group, { title: base });
        download(`${base}.3mf`, result, 'model/3mf');
      } else if (format === 'stl-colours') {
        const buckets = partitionByColour(group);
        const files = {};
        const manifest = [
          'Panel Printer 3D — STL export split by colour',
          `Scope: ${scopeSelect.value === 'selection' ? 'Selected shape' : 'Everything in the scene'}`,
          `Colour groups: ${buckets.length}`,
          '',
          'Files:',
        ];
        buckets.forEach((bucket) => {
          const filename = `${base}-${bucket.key}.stl`;
          files[filename] = strToU8(new STLExporter().parse(bucket.group));
          manifest.push(`- ${filename}`);
          manifest.push(`  Colour: #${bucket.key.toUpperCase()}`);
          manifest.push(`  Meshes: ${bucket.meshes}`);
        });
        manifest.push(
          '',
          'Printing notes:',
          '- Each STL contains only the geometry for one display colour.',
          '- Print each colour separately and assemble, or import the STLs as separate objects in a multi-material slicer.',
          '- Display colours are organisational; confirm filament/extruder assignments in your slicer.'
        );
        files['colour-manifest.txt'] = strToU8(manifest.join('\n') + '\n');
        const result = zipSync(files, { level: 6 });
        download(`${base}-colours.zip`, result, 'application/zip');
      }
    } catch (error) {
      console.error('Export failed:', error);
      decimated.textContent = 'Export failed — see console.';
    } finally {
      setExportBusy(false);
      scopeSelect.focus();
    }
  }

  document.getElementById('export-close')?.addEventListener('click', closeExportDialog);
  modal?.addEventListener('click', (event) => {
    if (event.target === modal) closeExportDialog();
  });
  scopeSelect?.addEventListener('change', () => {
    invalidateDecimation();
    updateExportState();
    if (Number(decimate.value) > 0) schedulePreview();
  });
  decimate?.addEventListener('input', () => {
    decimateValue.textContent = `${decimate.value}%`;
    invalidateDecimation();
    if (Number(decimate.value) > 0) schedulePreview();
  });
  formatButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (busy) return;
      selectedFormat = btn.dataset.format;
      syncFormatSelection();
    });
  });
  exportConfirm?.addEventListener('click', () => downloadExport(selectedFormat));
  syncFormatSelection();
  // Runs after the focused control has handled the key (bubble phase), then keeps
  // scene shortcuts (undo, delete, tool keys…) from firing behind the dialog.
  dialog?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeExportDialog();
    event.stopPropagation();
  });

  return { open: openExportDialog, close: closeExportDialog };
}
