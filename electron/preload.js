import { contextBridge, ipcRenderer } from 'electron';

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

contextBridge.exposeInMainWorld('panelPrinter', { projects });
