import { app, BrowserWindow, ipcMain } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createProjectStore } from './projectStore.js';
import { installApplicationMenu, updateLightingMenuState } from './menu.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Projects live under `userData`. Pin that directory to a fixed name so the
// storage location never depends on the app's display name: adding/renaming
// `productName` or `name` in package.json must not move existing users' saved
// projects on update.
app.setPath('userData', path.join(app.getPath('appData'), 'panel-printer-3d'));

// Project files live under <userData>/projects and are reached from the
// renderer through the preload bridge (electron/preload.js).
const projectStore = createProjectStore(path.join(app.getPath('userData'), 'projects'));

function registerProjectIpc() {
  ipcMain.on('projects:index', (event) => {
    event.returnValue = projectStore.readIndex();
  });

  ipcMain.on('projects:migrate', (event, payload) => {
    try {
      event.returnValue = projectStore.migrate(payload);
    } catch (error) {
      console.warn('Project migration failed:', error);
      event.returnValue = null;
    }
  });

  // Synchronous last-chance save while the renderer window is unloading.
  ipcMain.on('projects:flush', (event, payload) => {
    try {
      projectStore.save(payload);
      event.returnValue = true;
    } catch (error) {
      console.warn('Could not flush project:', error);
      event.returnValue = false;
    }
  });

  ipcMain.handle('projects:read-scene', (_event, id) => projectStore.readScene(id));
  ipcMain.handle('projects:save', (_event, payload) => projectStore.save(payload));
  ipcMain.handle('projects:delete', (_event, payload) => projectStore.remove(payload));
}

registerProjectIpc();

function registerLightingIpc() {
  ipcMain.on('settings:lighting-state', (_event, state) => {
    updateLightingMenuState(state);
  });
}

registerLightingIpc();

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    autoHideMenuBar: true,
    show: false,
    // Matches the loading splash base so no dark frame is shown before paint.
    backgroundColor: '#f6f7f9',
    webPreferences: {
      // Sandboxed preload exposing the project file bridge.
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  // Reveal the window only once the light splash has rendered.
  win.once('ready-to-show', () => win.show());

  // vite-plugin-electron/simple injects the dev-server URL during `npm run dev`;
  // otherwise we serve the production renderer straight from disk.
  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  installApplicationMenu();
  createWindow();

  app.on('activate', () => {
    // On macOS re-create the window when the dock icon is clicked.
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});