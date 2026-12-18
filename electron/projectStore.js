import fs from 'node:fs';
import path from 'node:path';

// File-backed project store used by the Electron main process. Everything is
// synchronous: the renderer's preload bridge can then use plain IPC (including
// a synchronous last-chance flush on window close) with writes applied in the
// exact order they were sent, and each save is on disk before its call returns.
const PROJECT_ID = /^[A-Za-z0-9_-]+$/;
const INDEX_VERSION = 1;

function validId(id) {
  return typeof id === 'string' && PROJECT_ID.test(id);
}

function serializeIndex(projects) {
  return JSON.stringify({ version: INDEX_VERSION, projects }, null, 2);
}

function parseIndex(text) {
  const parsed = JSON.parse(text);
  return Array.isArray(parsed.projects) ? parsed.projects : null;
}

// Temp-file-plus-rename so a crash or power cut mid-write can never leave a
// truncated project file behind.
function writeFileAtomic(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, contents, 'utf8');
  fs.renameSync(temp, file);
}

export function createProjectStore(rootDir) {
  const indexFile = path.join(rootDir, 'index.json');
  const scenesDir = path.join(rootDir, 'scenes');
  const backupsDir = path.join(rootDir, 'backups');
  const sceneFile = (id) => path.join(scenesDir, `${id}.json`);
  const backupFile = (id) => path.join(backupsDir, `${id}.json`);

  // Launcher metadata list, or null when no index exists yet (fresh install or
  // first run of the file-backed build: the renderer then migrates).
  function readIndex() {
    let text;
    try {
      text = fs.readFileSync(indexFile, 'utf8');
    } catch {
      return null;
    }
    try {
      return parseIndex(text);
    } catch {
      return null;
    }
  }

  // One-time import of localStorage projects from the renderer. Existing scene
  // files are never overwritten, so a retried migration is harmless.
  function migrate(payload) {
    const incoming = Array.isArray(payload && payload.projects) ? payload.projects : [];
    const scenes = Array.isArray(payload && payload.scenes) ? payload.scenes : [];
    const existing = readIndex();
    const projects = Array.isArray(existing) ? existing.slice() : [];
    const known = new Set(projects.map((entry) => entry && entry.id));
    for (const entry of incoming) {
      if (!entry || !validId(entry.id) || known.has(entry.id)) continue;
      projects.push(entry);
      known.add(entry.id);
    }
    for (const pair of scenes) {
      const [id, raw] = Array.isArray(pair) ? pair : [];
      if (!validId(id) || typeof raw !== 'string') continue;
      const file = sceneFile(id);
      if (fs.existsSync(file)) continue;
      writeFileAtomic(file, raw);
    }
    writeFileAtomic(indexFile, serializeIndex(projects));
    return projects;
  }

  function readScene(id) {
    if (!validId(id)) return null;
    try {
      return fs.readFileSync(sceneFile(id), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  // Saves any combination of a pre-upgrade backup, the project's scene blob and
  // the index snapshot. The backup is best-effort: a failure there must never
  // stop the user's work from being saved.
  function save(payload) {
    const { id, raw, index, backupRaw } = payload || {};
    if (typeof backupRaw === 'string' && validId(id)) {
      try {
        writeFileAtomic(backupFile(id), backupRaw);
      } catch {
        /* best effort */
      }
    }
    if (typeof raw === 'string') {
      if (!validId(id)) throw new Error('Invalid project id');
      writeFileAtomic(sceneFile(id), raw);
    }
    if (Array.isArray(index)) writeFileAtomic(indexFile, serializeIndex(index));
  }

  function remove(payload) {
    const { id, index } = payload || {};
    if (validId(id)) {
      fs.rmSync(sceneFile(id), { force: true });
      fs.rmSync(backupFile(id), { force: true });
    }
    if (Array.isArray(index)) writeFileAtomic(indexFile, serializeIndex(index));
  }

  return { readIndex, migrate, readScene, save, remove };
}
