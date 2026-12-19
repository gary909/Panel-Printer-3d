import * as THREE from "three";
import { FontLoader } from "three/addons/loaders/FontLoader.js";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";

// Open-source typefaces bundled in public/fonts (see FONTS.md there). Each one is
// fetched the first time it is used, then cached for the rest of the session.
// New plain sans-serif families come first; legacy faces keep their existing IDs.
export const TEXT_FONTS = [
  { id: "roboto_regular", label: "Roboto", weight: "Regular", preview: { family: "PPF_roboto_regular", file: "roboto_regular.woff2" } },
  { id: "roboto_bold", label: "Roboto", weight: "Bold", preview: { family: "PPF_roboto_bold", file: "roboto_bold.woff2" } },
  { id: "inter_regular", label: "Inter", weight: "Regular", preview: { family: "PPF_inter_regular", file: "inter_regular.woff2" } },
  { id: "inter_bold", label: "Inter", weight: "Bold", preview: { family: "PPF_inter_bold", file: "inter_bold.woff2" } },
  { id: "ibm_plex_sans_regular", label: "IBM Plex Sans", weight: "Regular", preview: { family: "PPF_ibm_plex_sans_regular", file: "ibm_plex_sans_regular.woff2" } },
  { id: "ibm_plex_sans_bold", label: "IBM Plex Sans", weight: "Bold", preview: { family: "PPF_ibm_plex_sans_bold", file: "ibm_plex_sans_bold.woff2" } },
  { id: "barlow_regular", label: "Barlow", weight: "Regular", preview: { family: "PPF_barlow_regular", file: "barlow_regular.woff2" } },
  { id: "barlow_bold", label: "Barlow", weight: "Bold", preview: { family: "PPF_barlow_bold", file: "barlow_bold.woff2" } },
  { id: "droid_sans_regular", label: "Droid Sans", weight: "Regular", preview: { family: "PPF_droid_sans_regular", file: "droid_sans_regular.woff2" } },
  { id: "droid_sans_bold", label: "Droid Sans", weight: "Bold", preview: { family: "PPF_droid_sans_bold", file: "droid_sans_bold.woff2" } },
  { id: "helvetiker_regular", label: "Helvetiker", weight: "Regular" },
  { id: "helvetiker_bold", label: "Helvetiker", weight: "Bold" },
  { id: "optimer_regular", label: "Optimer", weight: "Regular" },
  { id: "optimer_bold", label: "Optimer", weight: "Bold" },
  { id: "droid_serif_regular", label: "Droid Serif", weight: "Regular", preview: { family: "PPF_droid_serif_regular", file: "droid_serif_regular.woff2" } },
  { id: "droid_serif_bold", label: "Droid Serif", weight: "Bold", preview: { family: "PPF_droid_serif_bold", file: "droid_serif_bold.woff2" } },
  { id: "gentilis_regular", label: "Gentilis", weight: "Regular" },
  { id: "gentilis_bold", label: "Gentilis", weight: "Bold" },
];

export const TEXT_FONT_OPTIONS = TEXT_FONTS.map((font) => ({
  value: font.id,
  label: `${font.label} ${font.weight}`,
  previewFamily: font.preview ? font.preview.family : null,
}));

const previewLoaded = new Set();
const previewPromises = [];

// Load the WOFF2 previews used by the custom Font picker. They are only for
// UI labels; 3D geometry still comes from the .typeface.json files.
export function ensureFontPreviews() {
  if (typeof document === "undefined" || typeof FontFace === "undefined" || !document.fonts) {
    return Promise.resolve();
  }
  TEXT_FONTS.forEach((font) => {
    if (!font.preview || previewLoaded.has(font.id)) return;
    previewLoaded.add(font.id);
    const url = new URL(`${import.meta.env.BASE_URL}fonts/preview/${font.preview.file}`, document.baseURI).href;
    const face = new FontFace(font.preview.family, `url("${url}") format("woff2")`, {
      style: "normal",
      weight: "normal",
    });
    previewPromises.push(
      face.load()
        .then((loaded) => {
          document.fonts.add(loaded);
        })
        .catch((error) => {
          console.warn(`Font preview failed: ${font.id}`, error);
        })
    );
  });
  return Promise.all(previewPromises);
}

const TEXT_SIZE = 10; // world units — the size text has always been created at

export const DEFAULT_TEXT_PARAMS = {
  text: "Panel 3D",
  font: "helvetiker_regular",
  orientation: "flat",
  thickness: 2,
  bevel: 0,
  segments: 8,
};

// Rows shown in the inspector for a text shape (see renderDimensions in ui.js).
export const TEXT_PARAM_SPECS = [
  { key: "font", label: "Font", type: "select", options: TEXT_FONT_OPTIONS, def: DEFAULT_TEXT_PARAMS.font, fontPicker: true },
  {
    key: "orientation",
    label: "Orientation",
    type: "select",
    options: [
      { value: "flat", label: "Flat on panel" },
      { value: "upright", label: "Upright" },
    ],
    def: DEFAULT_TEXT_PARAMS.orientation,
  },
  { key: "thickness", label: "Thickness", min: 0.5, max: 20, step: 0.5, unit: true, def: DEFAULT_TEXT_PARAMS.thickness },
  { key: "bevel", label: "Bevel", min: 0, max: 2, step: 0.1, unit: true, def: 0 },
  { key: "segments", label: "Segments", min: 1, max: 24, step: 1, unit: false, def: DEFAULT_TEXT_PARAMS.segments },
];

const pending = new Map(); // id -> Promise<Font>
const ready = new Map(); // id -> Font

function resolveId(id) {
  return TEXT_FONTS.some((font) => font.id === id) ? id : DEFAULT_TEXT_PARAMS.font;
}

export function loadFont(id = DEFAULT_TEXT_PARAMS.font) {
  const key = resolveId(id);
  if (ready.has(key)) return Promise.resolve(ready.get(key));
  if (!pending.has(key)) {
    const request = new FontLoader()
      .loadAsync(`${import.meta.env.BASE_URL}fonts/${key}.typeface.json`)
      .then((font) => {
        ready.set(key, font);
        return font;
      });
    pending.set(key, request);
  }
  return pending.get(key);
}

// Thickness/bevel/segments are stored in world units and mapped straight onto
// TextGeometry's extrusion options.
function geometryOptions(params) {
  const thickness = Math.max(0.1, Number(params.thickness ?? DEFAULT_TEXT_PARAMS.thickness));
  const bevel = Math.max(0, Math.min(2, Number(params.bevel ?? 0)));
  const segments = Math.max(1, Math.round(Number(params.segments ?? DEFAULT_TEXT_PARAMS.segments)));
  return {
    size: TEXT_SIZE,
    depth: thickness,
    curveSegments: segments,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel * 0.5,
    bevelSize: bevel * 0.5,
    bevelSegments: 2,
  };
}

// Centre horizontally and sit the bottom on the work plane (y = 0). Upright
// text keeps TextGeometry's XY plane; flat text rotates that plane onto XZ.
function centreGeometry(geometry) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  geometry.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function resolveOrientation(params) {
  // Legacy text params without an orientation were saved standing upright.
  return params.orientation === "flat" ? "flat" : "upright";
}

export function buildTextGeometry(font, params) {
  const text = String(params.text ?? DEFAULT_TEXT_PARAMS.text) || " ";
  const geometry = new TextGeometry(text, { font, ...geometryOptions(params) });
  if (resolveOrientation(params) === "flat") geometry.rotateX(-Math.PI / 2);
  return centreGeometry(geometry);
}

export async function createTextMesh(text, params = {}) {
  const merged = { ...DEFAULT_TEXT_PARAMS, ...params, text };
  const font = await loadFont(merged.font);
  const geometry = buildTextGeometry(font, merged);
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.05 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { solid: true, shapeType: "text", params: merged };
  return mesh;
}

// Rebuild in place when the font is already cached (instant, so undo/redo feels
// immediate). Returns false when the font still needs downloading.
export function rebuildTextMeshSync(mesh, params) {
  const merged = { ...(mesh.userData.params || {}), ...params };
  const font = ready.get(resolveId(merged.font));
  if (!font) return false;
  const geometry = buildTextGeometry(font, merged);
  mesh.geometry.dispose();
  mesh.geometry = geometry;
  mesh.userData.params = merged;
  return true;
}

// Async rebuild with a per-mesh token, so fast slider drags can't apply out of order.
const tokens = new WeakMap();

export async function rebuildTextMesh(mesh, params) {
  const token = (tokens.get(mesh) || 0) + 1;
  tokens.set(mesh, token);
  const merged = { ...(mesh.userData.params || {}), ...params };
  const font = await loadFont(merged.font);
  if (tokens.get(mesh) !== token) return false;
  const geometry = buildTextGeometry(font, merged);
  mesh.geometry.dispose();
  mesh.geometry = geometry;
  mesh.userData.params = merged;
  return true;
}
