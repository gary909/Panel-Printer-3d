import { serializeScene, deserializeScene } from './save.js';

// Multiple panels live in localStorage: a lightweight index of metadata plus one
// scene blob per project. Keeping the index separate means the launcher can list
// projects without parsing every (potentially large) geometry dump.
const INDEX_KEY = 'panel-printer-3d:projects';
const SCENE_PREFIX = 'panel-printer-3d:project:';
const LEGACY_KEY = 'panel-printer-3d:project';
const ACTIVE_KEY = 'panel-printer-3d:active-project';

let warnedOverQuota = false;

function warnQuota(error) {
  if (warnedOverQuota) return;
  warnedOverQuota = true;
  console.warn('Could not save project data: browser storage may be full.', error && error.message);
}

function readIndex() {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeIndex(list) {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(list));
  } catch (error) {
    warnQuota(error);
  }
}

function sceneKey(id) {
  return SCENE_PREFIX + id;
}

function newId() {
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function defaultName(list) {
  return `Panel ${list.length + 1}`;
}

// Older builds stored a single unnamed project. Import it once, so upgrading does
// not lose whatever the user had been working on.
function migrateLegacy() {
  let legacy = null;
  try {
    legacy = localStorage.getItem(LEGACY_KEY);
  } catch {
    legacy = null;
  }
  if (!legacy) return;

  const index = readIndex();
  if (index.length === 0) {
    const id = newId();
    const now = Date.now();
    let shapeCount = 0;
    try {
      shapeCount = deserializeScene(legacy).length;
    } catch {
      shapeCount = 0;
    }
    try {
      localStorage.setItem(sceneKey(id), legacy);
      writeIndex([{ id, name: 'My first panel', createdAt: now, updatedAt: now, shapeCount }]);
      setActiveProjectId(id);
    } catch (error) {
      warnQuota(error);
      return;
    }
  }
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* ignore */
  }
}

export function listProjects() {
  migrateLegacy();
  return readIndex()
    .slice()
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function getProject(id) {
  if (!id) return null;
  return readIndex().find((project) => project.id === id) || null;
}

export function createProject(name) {
  migrateLegacy();
  const list = readIndex();
  const id = newId();
  const now = Date.now();
  const entry = { id, name: name || defaultName(list), createdAt: now, updatedAt: now, shapeCount: 0 };
  writeIndex([...list, entry]);
  try {
    localStorage.setItem(sceneKey(id), serializeScene([]));
  } catch (error) {
    warnQuota(error);
  }
  setActiveProjectId(id);
  return entry;
}

export function renameProject(id, name) {
  const now = Date.now();
  const list = readIndex().map((project) =>
    project.id === id ? { ...project, name, updatedAt: now } : project
  );
  writeIndex(list);
}

export function deleteProject(id) {
  writeIndex(readIndex().filter((project) => project.id !== id));
  try {
    localStorage.removeItem(sceneKey(id));
  } catch {
    /* ignore */
  }
  if (getActiveProjectId() === id) setActiveProjectId(null);
}

export function loadProjectScene(id) {
  try {
    const raw = localStorage.getItem(sceneKey(id));
    if (!raw) return [];
    return deserializeScene(raw);
  } catch {
    return [];
  }
}

export function saveProjectScene(id, shapes) {
  if (!id) return;
  try {
    localStorage.setItem(sceneKey(id), serializeScene(shapes));
  } catch (error) {
    warnQuota(error);
    return;
  }

  const list = readIndex();
  const now = Date.now();
  const index = list.findIndex((project) => project.id === id);
  if (index === -1) {
    list.push({ id, name: 'Untitled panel', createdAt: now, updatedAt: now, shapeCount: shapes.length });
  } else {
    list[index] = { ...list[index], updatedAt: now, shapeCount: shapes.length };
  }
  writeIndex(list);
}

export function getActiveProjectId() {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function setActiveProjectId(id) {
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id);
    else localStorage.removeItem(ACTIVE_KEY);
  } catch {
    /* ignore */
  }
}