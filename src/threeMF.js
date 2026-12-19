import * as THREE from 'three';
import { zipSync, strToU8 } from 'fflate';

// Effective display colour of a mesh: holes carry their true colour in
// `_prevColor` because their material is tinted red in the editor.
export function meshColourHex(mesh) {
  const previous = mesh?.userData?._prevColor;
  if (Number.isFinite(previous)) return previous & 0xffffff;
  const materials = Array.isArray(mesh?.material) ? mesh.material : [mesh?.material];
  const material = materials.find((entry) => entry && entry.color && typeof entry.color.getHex === 'function');
  return material ? material.color.getHex() & 0xffffff : 0xffffff;
}

function hexColour(value) {
  return `#${(value & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`;
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatNumber(value) {
  const rounded = Math.round(value * 1e5) / 1e5;
  return (Math.abs(rounded) < 5e-6 ? 0 : rounded).toString();
}

function shapeLabel(mesh) {
  const raw = String(mesh.userData?.shapeType || 'Object');
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, (letter) => letter.toUpperCase());
}

function meshObjectXml(mesh, id, name, materialIndex) {
  const geometry = mesh.geometry;
  const position = geometry?.attributes?.position;
  if (!position || position.count === 0) return null;
  const index = geometry.index;
  const matrix = mesh.matrixWorld;
  const flipWinding = matrix.determinant() < 0;
  const vertex = new THREE.Vector3();

  const vertices = [];
  for (let i = 0; i < position.count; i += 1) {
    vertex.fromBufferAttribute(position, i).applyMatrix4(matrix);
    vertices.push(`<vertex x="${formatNumber(vertex.x)}" y="${formatNumber(vertex.y)}" z="${formatNumber(vertex.z)}"/>`);
  }

  const triangleCount = Math.floor((index ? index.count : position.count) / 3);
  const triangles = [];
  for (let t = 0; t < triangleCount; t += 1) {
    let a = index ? index.getX(t * 3) : t * 3;
    let b = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    let c = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    if (flipWinding) [b, c] = [c, b];
    if (a === b || b === c || a === c) continue;
    triangles.push(`<triangle v1="${a}" v2="${b}" v3="${c}"/>`);
  }
  if (!triangles.length) return null;

  return {
    name,
    xml: `<object id="${id}" type="model" name="${xmlEscape(name)}" pid="1" pindex="${materialIndex}"><mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh></object>`,
  };
}

// Build a standard core 3MF archive from a prepared export group. Geometry is
// baked into world coordinates, each leaf mesh becomes its own named object,
// and meshes sharing a display colour share one base-material entry.
export function build3MF(group, { title = 'Panel Printer 3D' } = {}) {
  group.updateMatrixWorld(true);
  const materialMap = new Map();
  const entries = [];
  const counts = new Map();

  group.traverse((mesh) => {
    if (!mesh.isMesh || mesh.userData?.referenceImage) return;
    if (!mesh.geometry?.attributes?.position) return;
    const colour = meshColourHex(mesh);
    if (!materialMap.has(colour)) materialMap.set(colour, materialMap.size);
    const label = shapeLabel(mesh);
    const count = (counts.get(label) || 0) + 1;
    counts.set(label, count);
    entries.push({ mesh, materialIndex: materialMap.get(colour), name: `${label} ${count}` });
  });

  const resources = [];
  const items = [];
  let nextId = 2;
  entries.forEach((entry) => {
    const object = meshObjectXml(entry.mesh, nextId, entry.name, entry.materialIndex);
    if (!object) return;
    resources.push(object.xml);
    items.push(`<item objectid="${nextId}"/>`);
    nextId += 1;
  });

  const baseMaterials = [...materialMap.entries()]
    .map(([colour, index]) => `<base name="Colour ${index + 1} ${hexColour(colour)}" displaycolor="${hexColour(colour)}FF"/>`)
    .join('');

  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Application">Panel Printer 3D</metadata>
<metadata name="Title">${xmlEscape(title)}</metadata>
<resources>
<basematerials id="1">${baseMaterials}</basematerials>
${resources.join('\n')}
</resources>
<build>
${items.join('\n')}
</build>
</model>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;

  const relationships = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

  return zipSync(
    {
      '[Content_Types].xml': strToU8(contentTypes),
      '_rels/.rels': strToU8(relationships),
      '3D/3dmodel.model': strToU8(model),
    },
    { level: 6 }
  );
}
