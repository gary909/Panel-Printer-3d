import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  loadProjectScene,
  renameProject,
  saveProjectScene,
  flushProjectScene,
  setActiveProjectId,
} from './projects.js';
import { gridFitForPreset } from './panelPresets.js';
import { createSaveAsDialog } from './saveAs.js';

// Owns the active project session and its lifecycle: open/create, naming, save,
// save-as, Home navigation and last-chance flushes. Scene editing stays in
// main.js; this module only asks for the editing callbacks it needs.
export function createProjectController({
  state,
  scene,
  settings,
  interaction,
  history,
  ui,
  cameraView,
  isHomeOpen,
  canUseSceneMenu,
  getMeshes,
  removeShape,
  refreshMeshAppearance,
  applyOnTopGhosts,
  findMainPanel,
  addShape,
  cancelPlacement,
  hideCoordinateGuide,
  updateHistoryUI,
  updateMeasure,
  updateDropButton,
  syncMenuContext,
  updateSetting,
  invalidateSelectionBounds,
  openExportDialog,
  showHome,
  hideHome,
  refreshHome,
  openPanelDialog,
}) {
  const projectNameInput = document.getElementById('project-name');
  const saveBtn = document.getElementById('save');
  const saveAsBtn = document.getElementById('save-as');
  const saveFeedbackTimers = new WeakMap();

  // The project currently open in the editor. Autosave targets it; the id is
  // null while the launcher is showing and no panel has been opened yet.
  const session = {
    currentProjectId: null,
    projectName: '',
  };
  let saveTimer = null;
  let projectExportPending = false;

  function clearScene() {
    cancelPlacement();
    hideCoordinateGuide();
    [...state.shapes].forEach(removeShape);
    state.shapes.length = 0;
    interaction.setSelected([]);
    history.clear();
    updateHistoryUI();
  }

  async function loadProjectIntoState(id) {
    if (!id) return false;
    const project = getProject(id);
    const loaded = await loadProjectScene(id);
    if (loaded.readOnly) {
      const name = (project && project.name) || 'This panel';
      window.alert(
        loaded.reason === 'newer'
          ? `“${name}” was saved by a newer version of Panel Printer 3D (project format v${loaded.newerVersion}). Update the app to open it — the saved project has not been changed.`
          : `“${name}” could not be read and has been left unchanged. You can delete it from My Projects.`,
      );
      return false;
    }
    const objects = loaded.objects;
    session.currentProjectId = id;
    session.projectName = (project && project.name) || 'Untitled panel';
    projectNameInput.value = session.projectName;
    saveBtn.disabled = false;
    saveAsBtn.disabled = false;
    setActiveProjectId(id);
    clearScene();
    objects.forEach((object) => {
      scene.add(object);
      state.shapes.push(object);
      getMeshes(object).forEach(refreshMeshAppearance);
    });
    applyOnTopGhosts();
    ui.refresh();
    updateMeasure();
    updateDropButton();
    return true;
  }

  async function openProject(id) {
    if (!id) return false;
    // Coming from the launcher: start from the 3D perspective home view so a new
    // or reopened panel always tilts up into the flat 2D plan view.
    if (isHomeOpen()) cameraView.resetToHomePerspective();
    if (!(await loadProjectIntoState(id))) return false;
    const panel = findMainPanel() || state.shapes[0];
    if (panel) cameraView.enterPanelPlanView(panel);
    hideHome();
    syncMenuContext();
    return true;
  }

  async function exportProjectFromHome(id, trigger, options = {}) {
    if (!id || projectExportPending) return;
    projectExportPending = true;
    try {
      if (!(await loadProjectIntoState(id))) return;
      await openExportDialog({ returnFocus: options.restoreFocus === false ? null : trigger });
    } finally {
      projectExportPending = false;
    }
  }

  async function createNewPanel() {
    // Starting another panel straight from the editor still commits the current
    // name/scene first; the launcher path has already done the same in goHome().
    if (session.currentProjectId) {
      commitProjectName();
      flushSave();
    }
    cameraView.resetToHomePerspective();
    const entry = createProject();
    // Ask for the panel base size over the empty 3D scene.
    if (await openProject(entry.id)) openPanelDialog();
  }

  // A home template already carries its dimensions, so create the panel straight
  // away. Rack templates also grow the work grid to fit.
  async function createPanelFromTemplate(template) {
    if (template.fitGrid) {
      const changes = gridFitForPreset(template, settings);
      if (Object.keys(changes).length) updateSetting(changes);
    }
    const entry = createProject();
    if (!(await openProject(entry.id))) return;
    const panel = await addShape(
      template.rack ? 'rackPanel' : 'box',
      { w: template.w, h: template.h, d: template.d },
      { mainPanel: true }
    );
    cameraView.enterPanelPlanView(panel);
  }

  // Trim the draft name; an empty field keeps the last saved name so a stray
  // backspace cannot erase it.
  function normalizeProjectName(value) {
    const trimmed = value.trim().replace(/\s+/g, ' ');
    return trimmed || session.projectName;
  }

  function commitProjectName() {
    if (!session.currentProjectId) return;
    const name = normalizeProjectName(projectNameInput.value);
    projectNameInput.value = name;
    if (!name || name === session.projectName) return;
    session.projectName = name;
    renameProject(session.currentProjectId, name);
  }

  function scheduleSave() {
    // Every persisted edit can also move or rebuild selected geometry, so the
    // shared bounds cache is invalidated before the debounced write.
    invalidateSelectionBounds();
    if (!session.currentProjectId) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveProjectScene(session.currentProjectId, state.shapes);
    }, 300);
  }

  function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (session.currentProjectId) saveProjectScene(session.currentProjectId, state.shapes);
  }

  function flashSaved(button, label) {
    if (!button) return;
    if (!button.dataset.defaultLabel) button.dataset.defaultLabel = button.textContent;
    button.textContent = label;
    button.classList.add('saved');
    clearTimeout(saveFeedbackTimers.get(button));
    const timer = setTimeout(() => {
      saveFeedbackTimers.delete(button);
      button.textContent = button.dataset.defaultLabel;
      button.classList.remove('saved');
    }, 1500);
    saveFeedbackTimers.set(button, timer);
  }

  function saveProjectNow() {
    if (!session.currentProjectId || isHomeOpen()) return;
    commitProjectName();
    flushSave();
    flashSaved(saveBtn, 'Saved ✓');
  }

  // A fresh copy name that will not collide with an existing panel.
  function suggestCopyName() {
    const base = `${normalizeProjectName(projectNameInput.value)} copy`;
    const names = new Set(listProjects().map((project) => project.name || ''));
    if (!names.has(base)) return base;
    let copy = 2;
    while (names.has(`${base} ${copy}`)) copy += 1;
    return `${base} ${copy}`;
  }

  function saveProjectAs(name) {
    if (!session.currentProjectId) return;
    // Keep the original panel's pending rename and scene before copying.
    commitProjectName();
    flushSave();
    const entry = createProject(name);
    saveProjectScene(entry.id, state.shapes);
    // Continue editing the copy; the original stays as it was.
    session.currentProjectId = entry.id;
    session.projectName = name;
    projectNameInput.value = name;
    flashSaved(saveAsBtn, 'Saved as ✓');
  }

  const saveAsDialog = createSaveAsDialog({ onSave: saveProjectAs });

  function openSaveAsDialog() {
    if (!session.currentProjectId || isHomeOpen()) return;
    saveAsDialog.open(suggestCopyName());
  }

  function openImportPicker() {
    if (!canUseSceneMenu()) return;
    const importBtn = document.getElementById('import');
    if (!importBtn || importBtn.disabled) return;
    importBtn.click();
  }

  function goHome() {
    cancelPlacement();
    hideCoordinateGuide();
    commitProjectName();
    flushSave();
    interaction.setSelected([]);
    showHome();
    syncMenuContext();
  }

  function deleteProjectById(id) {
    if (id === session.currentProjectId) {
      session.currentProjectId = null;
      session.projectName = '';
      projectNameInput.value = '';
      saveBtn.disabled = true;
      saveAsBtn.disabled = true;
    }
    deleteProject(id);
    refreshHome();
    syncMenuContext();
  }

  document.getElementById('home-btn')?.addEventListener('click', goHome);

  projectNameInput.addEventListener('focus', () => projectNameInput.select());
  projectNameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitProjectName();
      projectNameInput.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      projectNameInput.value = session.projectName;
      projectNameInput.blur();
    }
  });
  projectNameInput.addEventListener('blur', () => {
    // Leaving the field empty restores the saved name rather than clearing it.
    if (!projectNameInput.value.trim()) projectNameInput.value = session.projectName;
  });
  saveBtn.addEventListener('click', saveProjectNow);
  saveAsBtn.addEventListener('click', openSaveAsDialog);

  // Ctrl/Cmd+S saves immediately. The scene shortcuts ignore keys typed into
  // inputs, so this works while the rename field still has focus.
  document.addEventListener('keydown', (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
    if (!session.currentProjectId || isHomeOpen()) return;
    event.preventDefault();
    saveProjectNow();
  });

  // Last-chance save while the window unloads; on the Electron file store this
  // is a synchronous IPC write, so the final edit reaches disk before closing.
  window.addEventListener('beforeunload', () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (session.currentProjectId) flushProjectScene(session.currentProjectId, state.shapes);
  });

  return {
    session,
    scheduleSave,
    flushSave,
    saveProjectNow,
    openSaveAsDialog,
    openImportPicker,
    goHome,
    openProject,
    createNewPanel,
    createPanelFromTemplate,
    exportProjectFromHome,
    deleteProjectById,
  };
}

