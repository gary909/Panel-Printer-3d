import { app, BrowserWindow, Menu } from 'electron';
import {
  LIGHTING_DEFAULTS,
  LIGHTING_PRESETS,
  normalizeLightingSettings,
} from '../src/lighting.js';
import {
  DEFAULT_SETTINGS,
  UNIT_VALUES,
  fromMm,
  getUnit,
} from '../src/settings.js';
import { MENU_ACTION_LICENCES } from './menuActions.js';

export { MENU_ACTION_LICENCES };

const UNIT_LABELS = {
  mm: 'Millimetres (mm)',
  cm: 'Centimetres (cm)',
  m: 'Metres (m)',
  in: 'Inches (in)',
  ft: 'Feet (ft)',
  yd: 'Yards (yd)',
};
const BACKGROUND_PRESETS = { white: '#ffffff', black: '#000000' };
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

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
      submenu: [
        {
          id: 'menu-new-panel',
          label: 'New Panel…',
          accelerator: 'CmdOrCtrl+N',
          click: () => onAction('new-panel'),
        },
        {
          id: 'menu-projects',
          label: 'Projects…',
          accelerator: 'CmdOrCtrl+O',
          click: () => onAction('projects'),
        },
        { type: 'separator' },
        {
          id: 'menu-save',
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          enabled: false,
          click: () => onAction('save'),
        },
        {
          id: 'menu-save-as',
          label: 'Save As…',
          accelerator: 'CmdOrCtrl+Shift+S',
          enabled: false,
          click: () => onAction('save-as'),
        },
        { type: 'separator' },
        {
          id: 'menu-import',
          label: 'Import Model…',
          accelerator: 'CmdOrCtrl+I',
          enabled: false,
          click: () => onAction('import-model'),
        },
        {
          id: 'menu-export',
          label: 'Export…',
          accelerator: 'CmdOrCtrl+Shift+E',
          enabled: false,
          click: () => onAction('export-model'),
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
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
      label: 'Object',
      submenu: [
        {
          id: 'menu-duplicate',
          label: 'Duplicate',
          accelerator: 'CmdOrCtrl+D',
          enabled: false,
          click: () => onAction('duplicate'),
        },
        {
          id: 'menu-group',
          label: 'Group',
          accelerator: 'CmdOrCtrl+G',
          enabled: false,
          click: () => onAction('group'),
        },
        {
          id: 'menu-ungroup',
          label: 'Ungroup',
          accelerator: 'CmdOrCtrl+Shift+G',
          enabled: false,
          click: () => onAction('ungroup'),
        },
        { type: 'separator' },
        {
          id: 'menu-toggle-hole',
          label: 'Toggle Hole',
          accelerator: 'CmdOrCtrl+Shift+H',
          enabled: false,
          click: () => onAction('toggle-hole'),
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          id: 'menu-fit-view',
          label: 'Fit View',
          accelerator: 'CmdOrCtrl+Shift+F',
          enabled: false,
          click: () => onAction('fit-view'),
        },
        {
          id: 'menu-reset-view',
          label: 'Reset View',
          accelerator: 'CmdOrCtrl+Shift+0',
          enabled: false,
          click: () => onAction('reset-view'),
        },
        { type: 'separator' },
        {
          id: 'menu-zoom-in',
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+=',
          enabled: false,
          click: () => onAction('zoom-in'),
        },
        {
          id: 'menu-zoom-out',
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          enabled: false,
          click: () => onAction('zoom-out'),
        },
        { type: 'separator' },
        {
          id: 'menu-toggle-projection',
          label: 'Switch to 2D View',
          accelerator: 'CmdOrCtrl+Shift+P',
          enabled: false,
          click: () => onAction('toggle-projection'),
        },
        {
          id: 'menu-drop-to-plane',
          label: 'Drop to Work Plane',
          accelerator: 'CmdOrCtrl+Shift+D',
          enabled: false,
          click: () => onAction('drop-to-plane'),
        },
        {
          id: 'menu-toggle-ruler',
          label: 'Measure Ruler',
          type: 'checkbox',
          checked: false,
          accelerator: 'CmdOrCtrl+Shift+M',
          enabled: false,
          click: () => onAction('toggle-ruler'),
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Settings',
      submenu: [
        {
          id: 'menu-settings',
          label: 'Settings…',
          accelerator: 'CmdOrCtrl+,',
          click: () => onAction('open-settings'),
        },
        { type: 'separator' },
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
        {
          label: 'Work Area',
          submenu: [
            {
              label: 'Background',
              submenu: [
                {
                  id: 'menu-work-background-white',
                  label: 'White (Default)',
                  type: 'radio',
                  checked: true,
                  click: () => onAction('work-background:white'),
                },
                {
                  id: 'menu-work-background-black',
                  label: 'Black',
                  type: 'radio',
                  checked: false,
                  click: () => onAction('work-background:black'),
                },
                {
                  id: 'menu-work-background-custom',
                  label: 'Custom Colour…',
                  type: 'radio',
                  checked: false,
                  click: () => onAction('work-background:custom'),
                },
              ],
            },
            {
              id: 'menu-work-grid-toggle',
              label: 'Show Grid',
              type: 'checkbox',
              checked: true,
              click: () => onAction('work-grid:toggle'),
            },
            {
              label: 'Units',
              submenu: UNIT_VALUES.map((unit) => ({
                id: `menu-work-units-${unit}`,
                label: UNIT_LABELS[unit] || unit,
                type: 'radio',
                checked: unit === DEFAULT_SETTINGS.units,
                click: () => onAction(`work-units:${unit}`),
              })),
            },
            {
              id: 'menu-work-grid-size',
              label: `Grid Size (${DEFAULT_SETTINGS.gridWidth} × ${DEFAULT_SETTINGS.gridLength} ${DEFAULT_SETTINGS.units})…`,
              click: () => onAction('work-grid-size'),
            },
            { type: 'separator' },
            {
              id: 'menu-work-area-settings',
              label: 'Open Work Area Settings…',
              click: () => onAction('open-work-area-settings'),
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
          id: 'menu-show-controls',
          label: 'Show Controls',
          accelerator: 'CmdOrCtrl+/',
          enabled: false,
          click: () => onAction('show-controls'),
        },
        { type: 'separator' },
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

function normalizeWorkAreaState(state = {}) {
  const rawBackground = typeof state.background === 'string' ? state.background.trim().toLowerCase() : '';
  const background = HEX_COLOR.test(rawBackground) ? rawBackground : DEFAULT_SETTINGS.background;
  const units = UNIT_VALUES.includes(state.units) ? state.units : DEFAULT_SETTINGS.units;
  const width = Number(state.gridWidth);
  const length = Number(state.gridLength);
  return {
    background,
    grid: state.grid === true,
    units,
    gridWidth: Number.isFinite(width) && width >= 1 ? width : DEFAULT_SETTINGS.gridWidth,
    gridLength: Number.isFinite(length) && length >= 1 ? length : DEFAULT_SETTINGS.gridLength,
  };
}

// Reflect the renderer's current Work area settings in the native menu.
export function updateWorkAreaMenuState(state = {}) {
  const menu = Menu.getApplicationMenu();
  if (!menu) return null;
  const work = normalizeWorkAreaState(state);
  const backgroundKey =
    work.background === BACKGROUND_PRESETS.white
      ? 'white'
      : work.background === BACKGROUND_PRESETS.black
        ? 'black'
        : 'custom';
  const backgroundIds = {
    white: 'menu-work-background-white',
    black: 'menu-work-background-black',
    custom: 'menu-work-background-custom',
  };
  for (const [key, id] of Object.entries(backgroundIds)) {
    if (key !== backgroundKey) continue;
    const item = menu.getMenuItemById(id);
    if (item) item.checked = true;
  }
  const customItem = menu.getMenuItemById(backgroundIds.custom);
  if (customItem) {
    customItem.label = backgroundKey === 'custom' ? `Custom (${work.background})…` : 'Custom Colour…';
  }
  const gridItem = menu.getMenuItemById('menu-work-grid-toggle');
  if (gridItem) gridItem.checked = work.grid;
  for (const unit of UNIT_VALUES) {
    if (unit !== work.units) continue;
    const item = menu.getMenuItemById(`menu-work-units-${unit}`);
    if (item) item.checked = true;
  }
  const gridSizeItem = menu.getMenuItemById('menu-work-grid-size');
  if (gridSizeItem) {
    const display = { units: work.units };
    const format = (mm) => Number(fromMm(mm, display).toFixed(2)).toString();
    gridSizeItem.label = `Grid Size (${format(work.gridWidth)} × ${format(work.gridLength)} ${getUnit(display)})…`;
  }
  return work;
}

// Keep project/selection-dependent commands enabled only when they can act,
// and reflect the current projection/ruler state in the native menu.
export function updateMenuContext(context = {}) {
  const menu = Menu.getApplicationMenu();
  if (!menu) return null;
  const hasProject = context.hasProject === true;
  const onHome = context.onHome === true;
  const editorReady = hasProject && !onHome;
  const setEnabled = (id, enabled) => {
    const item = menu.getMenuItemById(id);
    if (item) item.enabled = enabled === true;
  };

  setEnabled('menu-new-panel', true);
  setEnabled('menu-projects', true);
  setEnabled('menu-save', editorReady);
  setEnabled('menu-save-as', editorReady);
  setEnabled('menu-import', editorReady);
  setEnabled('menu-export', editorReady);
  setEnabled('menu-fit-view', editorReady);
  setEnabled('menu-reset-view', editorReady);
  setEnabled('menu-zoom-in', editorReady);
  setEnabled('menu-zoom-out', editorReady);
  setEnabled('menu-toggle-projection', editorReady);
  setEnabled('menu-toggle-ruler', editorReady);
  setEnabled('menu-duplicate', editorReady && context.canDuplicate === true);
  setEnabled('menu-group', editorReady && context.canGroup === true);
  setEnabled('menu-ungroup', editorReady && context.canUngroup === true);
  setEnabled('menu-toggle-hole', editorReady && context.canToggleHole === true);
  setEnabled('menu-drop-to-plane', editorReady && context.canDrop === true);
  setEnabled('menu-show-controls', editorReady);

  const projectionItem = menu.getMenuItemById('menu-toggle-projection');
  if (projectionItem) {
    projectionItem.label = context.isOrtho === true ? 'Switch to 3D View' : 'Switch to 2D View';
  }
  const rulerItem = menu.getMenuItemById('menu-toggle-ruler');
  if (rulerItem) rulerItem.checked = context.rulerVisible === true;
  return context;
}
