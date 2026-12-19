import { app, BrowserWindow, Menu } from 'electron';
import {
  LIGHTING_DEFAULTS,
  LIGHTING_PRESETS,
  normalizeLightingSettings,
} from '../src/lighting.js';

export const MENU_ACTION_LICENCES = 'licences';

// Send a validated menu action to whichever editor window is focused (or the
// first live window if the menu was used while no window had focus).
export function sendMenuAction(action) {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows().find((window) => !window.isDestroyed());
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  win.webContents.send('menu:action', action);
}

// Built as a plain template so future top-menu controls can be added here
// without changing the window/preload wiring.
export function buildMenuTemplate({
  isMac = process.platform === 'darwin',
  appName = app.name,
  onAction = sendMenuAction,
} = {}) {
  const template = [
    ...(isMac
      ? [
          {
            label: appName,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [isMac ? { role: 'close' } : { role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac
          ? [
              { role: 'pasteAndMatchStyle' },
              { role: 'delete' },
              { role: 'selectAll' },
            ]
          : [
              { role: 'delete' },
              { type: 'separator' },
              { role: 'selectAll' },
            ]),
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Settings',
      submenu: [
        {
          label: 'Lighting',
          submenu: [
            ...Object.entries(LIGHTING_PRESETS).map(([value, preset]) => ({
              id: `menu-lighting-preset-${value}`,
              label: preset.label,
              type: 'radio',
              checked: value === LIGHTING_DEFAULTS.lightingPreset,
              click: () => onAction(`lighting-preset:${value}`),
            })),
            { type: 'separator' },
            {
              id: 'menu-lighting-brightness',
              label: 'Brightness (100%)',
              submenu: [
                {
                  id: 'menu-lighting-brightness-down',
                  label: 'Decrease 10%',
                  click: () => onAction('lighting-brightness:down'),
                },
                {
                  id: 'menu-lighting-brightness-reset',
                  label: 'Reset Brightness',
                  click: () => onAction('lighting-brightness:reset'),
                },
                {
                  id: 'menu-lighting-brightness-up',
                  label: 'Increase 10%',
                  click: () => onAction('lighting-brightness:up'),
                },
              ],
            },
            {
              id: 'menu-lighting-direction',
              label: 'Light Direction (40°)',
              submenu: [
                {
                  id: 'menu-lighting-direction-left',
                  label: 'Rotate Left 15°',
                  click: () => onAction('lighting-direction:left'),
                },
                {
                  id: 'menu-lighting-direction-reset',
                  label: 'Reset Direction',
                  click: () => onAction('lighting-direction:reset'),
                },
                {
                  id: 'menu-lighting-direction-right',
                  label: 'Rotate Right 15°',
                  click: () => onAction('lighting-direction:right'),
                },
              ],
            },
            { type: 'separator' },
            {
              id: 'menu-lighting-settings',
              label: 'Open Lighting Settings…',
              click: () => onAction('open-lighting-settings'),
            },
          ],
        },
      ],
    },
    {
      label: 'Window',
      submenu: isMac
        ? [
            { role: 'minimize' },
            { role: 'zoom' },
            { type: 'separator' },
            { role: 'front' },
            { type: 'separator' },
            { role: 'window' },
          ]
        : [{ role: 'minimize' }, { role: 'close' }],
    },
    {
      label: 'Help',
      submenu: [
        {
          id: 'menu-licences',
          label: 'Font & Third-party Licences…',
          click: () => onAction(MENU_ACTION_LICENCES),
        },
        ...(isMac ? [] : [{ type: 'separator' }, { role: 'about' }]),
      ],
    },
  ];
  return template;
}

export function installApplicationMenu(options = {}) {
  const menu = Menu.buildFromTemplate(buildMenuTemplate(options));
  Menu.setApplicationMenu(menu);
  return menu;
}

// Reflect the renderer's current lighting values in the native Settings menu.
export function updateLightingMenuState(state) {
  const menu = Menu.getApplicationMenu();
  if (!menu) return null;
  const lighting = normalizeLightingSettings(state || {});
  Object.keys(LIGHTING_PRESETS).forEach((key) => {
    // Electron radio items form one group: checking the chosen item clears the
    // previous sibling. Setting the others to false explicitly breaks that on
    // macOS and can leave the last item checked.
    if (key !== lighting.lightingPreset) return;
    const item = menu.getMenuItemById(`menu-lighting-preset-${key}`);
    if (item) item.checked = true;
  });
  const brightnessItem = menu.getMenuItemById('menu-lighting-brightness');
  if (brightnessItem) brightnessItem.label = `Brightness (${Math.round(lighting.lightingBrightness * 100)}%)`;
  const directionItem = menu.getMenuItemById('menu-lighting-direction');
  if (directionItem) directionItem.label = `Light Direction (${lighting.lightDirection}°)`;
  return lighting;
}
