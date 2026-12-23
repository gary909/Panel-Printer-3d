import { serializeScene, deserializeScene, sceneVersion, SCENE_VERSION } from './save.js';

// Projects persist in one of two stores:
//  - Electron: JSON files under <userData>/projects reached through the preload
//    bridge (window.panelPrinter.projects), lifting the localStorage quota that
//    large panels (especially reference images) can hit.
//  - Browser preview: the original localStorage store (metadata index plus one
//    scene blob per project).
const INDEX_KEY = 'panel-printer-3d:projects';
const SCENE_PREFIX = 'panel-printer-3d:project:';
const BACKUP_PREFIX = 'panel-printer-3d:backup:project:';
const LEGACY_KEY = 'panel-printer-3d:project';
const ACTIVE_KEY = 'panel-printer-3d:active-project';

// Projects whose stored blob this build must never overwrite: written by a
// newer app version, or unreadable (left as found instead of being replaced).
// id -> { reason: 'newer' | 'unreadable', newerVersion }
const readOnlyProjects = new Map();
// Original blobs from an older schema, kept until the first write migrates the
// project to the current format.
const pendingBackups = new Map();

// The preload bridge for the Electron file store, or null in a plain browser.
const fileStore = (() => {
  if (typeof window === 'undefined') return null;
  const bridge = window.panelPrinter && window.panelPrinter.projects;
  return bridge && typeof bridge.loadIndex === 'function' ? bridge : null;
})();

let warnedOverQuota = false;

function warnQuota(error) {
  if (warnedOverQuota) return;
  warnedOverQuota = true;
  console.warn('Could not save project data: browser storage may be full.', error && error.message);
}

function warnWrite(error) {
  console.warn('Could not save project data:', error && error.message);
}

// ---- localStorage helpers (browser fallback + one-time migration source) ----

function readLocalIndex() {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalIndex(list) {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(list));
  } catch (error) {
    warnQuota(error);
  }
}

function sceneKey(id) {
  return SCENE_PREFIX + id;
}

function backupKey(id) {
  return BACKUP_PREFIX + id;
}

function newId() {
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function defaultName(list) {
  return `Panel ${list.length + 1}`;
}

// Older builds stored a single unnamed project. Import it once, so upgrading
// does not lose whatever the user had been working on.
function migrateLegacyLocal() {
  let legacy = null;
  try {
    legacy = localStorage.getItem(LEGACY_KEY);
  } catch {
    legacy = null;
  }
  if (!legacy) return;

  const index = readLocalIndex();
  if (index.length === 0) {
    const id = newId();
    const now = Date.now();
    let shapeCount = 0;
    try {
      // Only the index label needs the count, so read it straight from the
      // JSON instead of deserializing (legacy rack panels would regenerate
      // through the CSG worker).
      const data = JSON.parse(legacy);
      shapeCount = Array.isArray(data.objects) ? data.objects.length : 0;
    } catch {
      shapeCount = 0;
    }
    try {
      localStorage.setItem(sceneKey(id), legacy);
      writeLocalIndex([{ id, name: 'My first panel', createdAt: now, updatedAt: now, shapeCount }]);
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

// Copy localStorage projects into the file store the first time the app runs
// with it. Existing files are never overwritten and localStorage is left intact
// as a fallback.
function migrateLocalStorageToFiles() {
  migrateLegacyLocal();
  const projects = readLocalIndex();
  const scenes = [];
  projects.forEach((project) => {
    try {
      const raw = localStorage.getItem(sceneKey(project.id));
      if (raw != null) scenes.push([project.id, raw]);
    } catch {
      /* ignore */
    }
  });
  try {
    const migrated = fileStore.migrate({ projects, scenes });
    if (Array.isArray(migrated)) return migrated;
  } catch (error) {
    console.warn('Could not migrate saved projects to files:', error && error.message);
  }
  return projects;
}

// ---- index cache & file-store write queue -----------------------------------

let indexCache = null;

function loadIndex() {
  if (indexCache) return indexCache;
  if (!fileStore) {
    migrateLegacyLocal();
    indexCache = readLocalIndex();
    return indexCache;
  }
  let existing = null;
  try {
    existing = fileStore.loadIndex();
  } catch (error) {
    console.warn('Could not read the project index:', error && error.message);
  }
  indexCache = Array.isArray(existing) ? existing : migrateLocalStorageToFiles();
  return indexCache;
}

// File-store writes run through one promise chain so they stay ordered and
// reads can wait until queued saves have landed.
let writeChain = Promise.resolve();

function queueWrite(task) {
  writeChain = writeChain.then(task).catch(warnWrite);
  return writeChain;
}

function persistIndex() {
  const snapshot = indexCache.slice();
  if (!fileStore) {
    writeLocalIndex(snapshot);
    return;
  }
  queueWrite(() => fileStore.writeIndex(snapshot));
}

// ---- public API -------------------------------------------------------------

export function listProjects() {
  return loadIndex()
    .slice()
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function getProject(id) {
  if (!id) return null;
  return loadIndex().find((project) => project.id === id) || null;
}

export function createProject(name) {
  const list = loadIndex();
  const id = newId();
  const now = Date.now();
  const entry = { id, name: name || defaultName(list), createdAt: now, updatedAt: now, shapeCount: 0 };
  indexCache = [...list, entry];
  const emptyScene = serializeScene([]);
  if (!fileStore) {
    writeLocalIndex(indexCache);
    try {
      localStorage.setItem(sceneKey(id), emptyScene);
    } catch (error) {
      warnQuota(error);
    }
  } else {
    const index = indexCache.slice();
    queueWrite(() => fileStore.saveScene({ id, raw: emptyScene, index }));
  }
  setActiveProjectId(id);
  return entry;
}

export function renameProject(id, name) {
  const now = Date.now();
  indexCache = loadIndex().map((project) =>
    project.id === id ? { ...project, name, updatedAt: now } : project
  );
  persistIndex();
}

export function deleteProject(id) {
  indexCache = loadIndex().filter((project) => project.id !== id);
  readOnlyProjects.delete(id);
  pendingBackups.delete(id);
  if (!fileStore) {
    try {
      localStorage.removeItem(sceneKey(id));
      localStorage.removeItem(backupKey(id));
    } catch {
      /* ignore */
    }
    writeLocalIndex(indexCache);
  } else {
    const index = indexCache.slice();
    queueWrite(() => fileStore.deleteProject({ id, index }));
  }
  if (getActiveProjectId() === id) setActiveProjectId(null);
}

// Raw scene JSON for lightweight read-only consumers (e.g. launcher
// thumbnails). Unlike loadProjectScene this never deserializes, migrates or
// touches the read-only bookkeeping.
export async function readProjectSceneRaw(id) {
  if (!id) return null;
  try {
    if (fileStore) {
      await writeChain;
      return await fileStore.readScene(id);
    }
    return localStorage.getItem(sceneKey(id));
  } catch {
    return null;
  }
}

// Load a project's scene. The result reports whether its stored blob may be
// written back: `{ objects, readOnly, reason, newerVersion }`. A blob written
// by a newer app version (`reason: 'newer'`) or one that fails to parse/read
// (`reason: 'unreadable'`) is kept read-only so autosave cannot clobber it.
export async function loadProjectScene(id) {
  const empty = { objects: [], readOnly: false, reason: null, newerVersion: null };
  if (!id) return empty;
  let raw = null;
  try {
    if (fileStore) {
      // Let queued saves land before reading the file back.
      await writeChain;
      raw = await fileStore.readScene(id);
    } else {
      raw = localStorage.getItem(sceneKey(id));
    }
  } catch (error) {
    readOnlyProjects.set(id, { reason: 'unreadable', newerVersion: null });
    console.warn(`Project "${id}" could not be read and was left unchanged.`, error && error.message);
    return { objects: [], readOnly: true, reason: 'unreadable', newerVersion: null };
  }
  if (!raw) return empty;

  try {
    // A legacy rack panel regenerates through the CSG worker, so the restore
    // is asynchronous.
    const objects = await deserializeScene(raw);
    readOnlyProjects.delete(id);
    // Saving a scene stored in an older schema rewrites it in the current
    // format, so remember the original blob to back up before that first write.
    if ((sceneVersion(raw) ?? SCENE_VERSION) < SCENE_VERSION) pendingBackups.set(id, raw);
    return { objects, readOnly: false, reason: null, newerVersion: null };
  } catch (error) {
    if (error && error.name === 'NewerSceneError') {
      readOnlyProjects.set(id, { reason: 'newer', newerVersion: error.sceneVersion });
      console.warn(
        `Project "${id}" was saved by a newer version (data version ${error.sceneVersion}); it stays untouched until the app is updated.`,
      );
      return { objects: [], readOnly: true, reason: 'newer', newerVersion: error.sceneVersion };
    }
    readOnlyProjects.set(id, { reason: 'unreadable', newerVersion: null });
    console.warn(`Project "${id}" could not be read and was left unchanged.`, error && error.message);
    return { objects: [], readOnly: true, reason: 'unreadable', newerVersion: null };
  }
}

// Shared guards + index update for saving a scene. Returns the serialized blob
// and metadata needed by the queued or the synchronous (window-close) path.
function prepareSceneSave(id, shapes) {
  const blocked = readOnlyProjects.get(id);
  if (blocked) {
    console.warn(`Save skipped: project "${id}" is read-only (${blocked.reason}).`);
    return null;
  }
  let raw;
  try {
    raw = serializeScene(shapes);
  } catch (error) {
    console.warn('Could not serialize project:', error && error.message);
    return null;
  }
  // First write after loading an older-format scene: the original blob is
  // snapshotted so the upgrade stays reversible.
  const original = pendingBackups.get(id);
  if (original !== undefined) pendingBackups.delete(id);

  const now = Date.now();
  const list = loadIndex();
  const position = list.findIndex((project) => project.id === id);
  if (position === -1) {
    list.push({ id, name: 'Untitled panel', createdAt: now, updatedAt: now, shapeCount: shapes.length });
  } else {
    list[position] = { ...list[position], updatedAt: now, shapeCount: shapes.length };
  }
  return { raw, original, index: list.slice() };
}

function commitScene(id, { raw, original, index }) {
  if (fileStore) {
    queueWrite(() => fileStore.saveScene({ id, raw, index, backupRaw: original }));
    return;
  }
  if (original !== undefined) {
    try {
      localStorage.setItem(backupKey(id), original);
    } catch (error) {
      console.warn('Could not back up project before format upgrade:', error && error.message);
    }
  }
  try {
    localStorage.setItem(sceneKey(id), raw);
  } catch (error) {
    warnQuota(error);
    return;
  }
  writeLocalIndex(index);
}

export function saveProjectScene(id, shapes) {
  if (!id) return;
  const prepared = prepareSceneSave(id, shapes);
  if (prepared) commitScene(id, prepared);
}

// Last-chance save used while the window is unloading. On the Electron file
// store this goes over synchronous IPC so the write lands before the window
// closes; the browser fallback uses the normal path.
export function flushProjectScene(id, shapes) {
  if (!id) return;
  const prepared = prepareSceneSave(id, shapes);
  if (!prepared) return;
  if (fileStore && typeof fileStore.flushScene === 'function') {
    const { raw, original, index } = prepared;
    try {
      const ok = fileStore.flushScene({ id, raw, index, backupRaw: original });
      if (ok === false) console.warn('Could not flush project on close.');
    } catch (error) {
      console.warn('Could not flush project on close:', error && error.message);
    }
    return;
  }
  commitScene(id, prepared);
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
