import { contextBridge, ipcRenderer } from 'electron';
import { MENU_ACTIONS } from './menuActions.js';

// Sandbox-safe bridge to the main-process project file store (electron/
// projectStore.js). The renderer only passes plain strings and metadata; all
// path handling and file IO stay in the main process.
const projects = {
  loadIndex: () => ipcRenderer.sendSync('projects:index'),
  migrate: (payload) => ipcRenderer.sendSync('projects:migrate', payload),
  readScene: (id) => ipcRenderer.invoke('projects:read-scene', id),
  saveScene: (payload) => ipcRenderer.invoke('projects:save', payload),
  writeIndex: (index) => ipcRenderer.invoke('projects:save', { index }),
  deleteProject: (payload) => ipcRenderer.invoke('projects:delete', payload),
  // Synchronous last-chance save used while the window is unloading.
  flushScene: (payload) => ipcRenderer.sendSync('projects:flush', payload),
};

const allowedMenuActions = new Set(MENU_ACTIONS);

const menu = {
  // Native menu actions arrive as validated names only. Returns an unsubscribe
  // function so future UI callers can clean up if needed.
  onAction: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, action) => {
      if (allowedMenuActions.has(action)) callback(action);
    };
    ipcRenderer.on('menu:action', listener);
    return () => ipcRenderer.removeListener('menu:action', listener);
  },
  // Let the native menu grey out commands that cannot act and reflect the
  // current projection/ruler state. Only booleans cross the bridge.
  syncContext: (state) => {
    if (!state || typeof state !== 'object') return;
    ipcRenderer.send('menu:context', {
      hasProject: state.hasProject === true,
      onHome: state.onHome === true,
      canDuplicate: state.canDuplicate === true,
      canGroup: state.canGroup === true,
      canUngroup: state.canUngroup === true,
      canToggleHole: state.canToggleHole === true,
      canDrop: state.canDrop === true,
      isOrtho: state.isOrtho === true,
      rulerVisible: state.rulerVisible === true,
    });
  },
};

const lighting = {
  // Keep the native Settings > Lighting checkmarks and value labels in sync.
  sync: (state) => {
    if (!state || typeof state !== 'object') return;
    ipcRenderer.send('settings:lighting-state', {
      lightingPreset: String(state.lightingPreset || ''),
      lightingBrightness: Number(state.lightingBrightness),
      lightDirection: Number(state.lightDirection),
    });
  },
};

const workArea = {
  // Keep the native Settings > Work Area radio/checkbox states and labels in sync.
  sync: (state) => {
    if (!state || typeof state !== 'object') return;
    ipcRenderer.send('settings:work-area-state', {
      background: String(state.background || ''),
      grid: state.grid === true,
      units: String(state.units || ''),
      gridWidth: Number(state.gridWidth),
      gridLength: Number(state.gridLength),
    });
  },
};

contextBridge.exposeInMainWorld('panelPrinter', { projects, menu, lighting, workArea });
