import { DEFAULT_PANEL_COLOR } from './shapes.js';
import { getUnit, toMm, formatLength } from './settings.js';
import { ADD_TABS, ADD_ICONS } from './addCatalog.js';
import { createInspectorRows } from './inspectorRows.js';

export function createUI({
  state,
  settings,
  onAdd,
  onScale,
  onScaleCommit,
  onColor,
  onColorCommit,
  onToggleHole,
  onToggleTransparent,
  onDelete,
  onToggleLock,
  onBoolean,
  onExport,
  onImport,
  onReferenceImage,
  onReferenceParam,
  onSnap,
  onSetMode,
  onUndo,
  onRedo,
  onDuplicate,
  onGroup,
  onUngroup,
  onParamChange,
  onParamCommit,
  onPlacementParamChange,
  onPlacementParamCommit,
  getPlacementDraft,
  onAlign,
  onCopy,
  onPaste,
  onTransformField,
  onToggleMainPanel,
  onToggleAutoSubtractHoles,
  getAddActiveId,
}) {
  const inspector = document.getElementById('inspector');
  const inspectorContent = inspector?.querySelector('.inspector-collapsible-inner');
  const inspectorBody = document.getElementById('inspector-body');
  const inspectorName = document.getElementById('inspector-name');
  const scaleInput = document.getElementById('scale');
  const colorInput = document.getElementById('color');
  const holeInput = document.getElementById('hole');
  const transparentInput = document.getElementById('transparent');
  const mainPanelInput = document.getElementById('main-panel');
  const mainPanelRow = document.getElementById('main-panel-row');
  const snapSelect = document.getElementById('snap');
  const deleteBtn = document.getElementById('delete');
  const unionBtn = document.getElementById('union');
  const subtractBtn = document.getElementById('subtract');
  const intersectBtn = document.getElementById('intersect');
  const modeBtns = Array.from(document.querySelectorAll('#inspector [data-mode]'));
  const undoBtn = document.getElementById('undo');
  const redoBtn = document.getElementById('redo');
  const duplicateBtn = document.getElementById('duplicate');
  const groupBtn = document.getElementById('group');
  const ungroupBtn = document.getElementById('ungroup');
  const dimContainer = document.getElementById('dimensions');
  const alignBtns = Array.from(document.querySelectorAll('#align [data-align]'));
  const alignSection = document.getElementById('align');
  const copyBtn = document.getElementById('copy');
  const pasteBtn = document.getElementById('paste');
  const transformSection = document.getElementById('transform-values');
  const transformFields = ['w', 'd', 'h', 'x', 'y', 'z'].reduce((fields, key) => {
    const input = document.getElementById('value-' + key);
    if (input) fields[key] = input;
    return fields;
  }, {});
  const transformUnitSize = document.getElementById('value-unit-size');
  const transformUnitPos = document.getElementById('value-unit-pos');

  // Six editable fields mirroring the old floating readout: W/D/H of the box and
  // X/Y/Z of the object. Typing applies live; leaving the field commits an undo step.
  Object.entries(transformFields).forEach(([axis, input]) => {
    input.addEventListener('input', () => {
      const parsed = parseFloat(input.value);
      if (Number.isFinite(parsed)) onTransformField(axis, toMm(parsed, settings), false);
    });
    input.addEventListener('change', () => {
      const parsed = parseFloat(input.value);
      if (Number.isFinite(parsed)) onTransformField(axis, toMm(parsed, settings), true);
      input.blur();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
      }
    });
  });

  // The inspector's parameter-row engine lives in inspectorRows.js: it renders
  // the editable rows for a selected shape (or a placement draft) and reports
  // edits through the param-change seams.
  const inspectorRows = createInspectorRows({
    dimContainer,
    settings,
    onParamChange,
    onParamCommit,
    onPlacementParamChange,
    onPlacementParamCommit,
  });

  // "Add" panel: three category tabs above the list; only the selected
  // category renders its items (catalogue in addCatalog.js).
  const shapesToggle = document.getElementById('shapes-toggle');
  const addPanel = document.getElementById('add-panel');
  const addTabs = document.getElementById('add-tabs');
  const addOptions = document.getElementById('add-options');
  const autoSubtractInput = document.getElementById('auto-subtract-holes');
  const addList = document.getElementById('add-list');
  let activeAddTab = ADD_TABS[0].id;
  addList?.addEventListener('animationend', (event) => {
    if (event.animationName === 'add-list-in') addList.classList.remove('switching');
  });
  if (autoSubtractInput) {
    autoSubtractInput.checked = settings.autoSubtractHoles !== false;
    autoSubtractInput.addEventListener('change', () => {
      onToggleAutoSubtractHoles?.(autoSubtractInput.checked);
    });
  }

  function renderAddItem(item) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shape';
    btn.dataset.addId = item.id;
    btn.dataset.tip = item.tip || `Add ${item.label.toLowerCase()}`;
    const isActive = typeof getAddActiveId === 'function' && getAddActiveId() === item.id;
    if (isActive) {
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
    }
    btn.innerHTML =
      `<svg class="shape-icon" viewBox="0 0 24 24" aria-hidden="true">${ADD_ICONS[item.icon] || ''}</svg>` +
      '<span class="shape-label"></span>';
    btn.querySelector('.shape-label').textContent = item.label;
    btn.addEventListener('click', () => onAdd(item.id));
    return btn;
  }

  function renderAddPanel({ animate = false } = {}) {
    if (!addTabs || !addList) return;
    const tab = ADD_TABS.find((entry) => entry.id === activeAddTab) || ADD_TABS[0];
    addTabs.querySelectorAll('button').forEach((btn) => {
      const selected = btn.dataset.tab === tab.id;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-selected', String(selected));
    });
    if (addOptions) addOptions.hidden = tab.id !== 'holes';
    addList.setAttribute('aria-labelledby', `add-tab-${tab.id}`);
    const nodes = [];
    let currentGroup = null;
    tab.items.forEach((item) => {
      const itemGroup = item.group || null;
      if (itemGroup !== currentGroup) {
        currentGroup = itemGroup;
        if (itemGroup) {
          const heading = document.createElement('div');
          heading.className = 'add-group-title';
          heading.textContent = itemGroup;
          nodes.push(heading);
        }
      }
      nodes.push(renderAddItem(item));
    });
    addList.replaceChildren(...nodes);
    if (animate) {
      // Replay the subtle enter animation on every tab switch.
      addList.classList.remove('switching');
      void addList.offsetWidth;
      addList.classList.add('switching');
    } else {
      // Opening the panel animates the panel itself, never a stale list switch.
      addList.classList.remove('switching');
    }
  }

  if (addTabs) {
    ADD_TABS.forEach((tab) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `add-tab-${tab.id}`;
      btn.dataset.tab = tab.id;
      btn.setAttribute('role', 'tab');
      btn.textContent = tab.label;
      btn.addEventListener('click', () => {
        if (activeAddTab === tab.id) return;
        activeAddTab = tab.id;
        renderAddPanel({ animate: true });
      });
      addTabs.appendChild(btn);
    });
  }
  renderAddPanel();

  let addPanelOpen = false;
  let addPanelCloseTimer = null;
  function finishAddPanelClose() {
    if (addPanelOpen || !addPanel.classList.contains('closing')) return;
    clearTimeout(addPanelCloseTimer);
    addPanelCloseTimer = null;
    addPanel.classList.remove('closing');
    addPanel.hidden = true;
  }

  if (shapesToggle && addPanel) {
    addPanel.addEventListener('animationend', (event) => {
      if (event.target === addPanel && (event.animationName === 'add-panel-out' || event.animationName === 'add-panel-fade-out')) finishAddPanelClose();
    });
    shapesToggle.addEventListener('click', () => {
      const willOpen = !addPanelOpen;
      addPanelOpen = willOpen;
      shapesToggle.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        clearTimeout(addPanelCloseTimer);
        addPanelCloseTimer = null;
        addPanel.classList.remove('closing');
        addPanel.hidden = false;
        renderAddPanel();
        addPanel.classList.remove('appearing');
        void addPanel.offsetWidth;
        addPanel.classList.add('appearing');
      } else {
        addPanel.classList.remove('appearing');
        addList?.classList.remove('switching');
        addPanel.classList.add('closing');
        clearTimeout(addPanelCloseTimer);
        addPanelCloseTimer = setTimeout(finishAddPanelClose, 560);
      }
    });
  }

  modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => onSetMode(btn.dataset.mode));
  });

  scaleInput.addEventListener('input', () => onScale(Number(scaleInput.value)));
  scaleInput.addEventListener('change', onScaleCommit);
  colorInput.addEventListener('input', () => onColor(colorInput.value));
  colorInput.addEventListener('change', onColorCommit);
  holeInput.addEventListener('change', () => onToggleHole(holeInput.checked));
  transparentInput.addEventListener('change', () => onToggleTransparent(transparentInput.checked));
  mainPanelInput?.addEventListener('change', () => onToggleMainPanel?.(mainPanelInput.checked));
  deleteBtn.addEventListener('click', onDelete);

  undoBtn.addEventListener('click', onUndo);
  redoBtn.addEventListener('click', onRedo);
  duplicateBtn.addEventListener('click', onDuplicate);
  groupBtn.addEventListener('click', onGroup);
  ungroupBtn.addEventListener('click', onUngroup);
  copyBtn.addEventListener('click', onCopy);
  pasteBtn.addEventListener('click', onPaste);

  alignBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const [axis, mode] = btn.dataset.align.split(',');
      onAlign(axis, mode);
    });
  });

  unionBtn.addEventListener('click', () => onBoolean('union'));
  subtractBtn.addEventListener('click', () => onBoolean('subtract'));
  intersectBtn.addEventListener('click', () => onBoolean('intersect'));

  document.getElementById('export').addEventListener('click', onExport);

  const importBtn = document.getElementById('import');
  const importInput = document.getElementById('import-file');
  importBtn?.addEventListener('click', () => importInput.click());
  importInput?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const label = importBtn ? importBtn.textContent : '';
    if (importBtn) {
      importBtn.disabled = true;
      importBtn.textContent = 'Importing...';
    }
    try {
      await onImport(file);
    } finally {
      if (importBtn) {
        importBtn.disabled = false;
        importBtn.textContent = label;
      }
    }
  });
  const referenceControls = document.getElementById("reference-controls");
  const referenceImageBlock = document.getElementById("reference-image");
  const referenceUpload = document.getElementById("reference-upload");
  const referenceFile = document.getElementById("reference-file");
  const referenceHint = document.getElementById("reference-hint");
  const referenceAspect = document.getElementById("reference-aspect");
  const referenceOpacity = document.getElementById("reference-opacity");
  const referenceOpacityValue = document.getElementById("reference-opacity-value");
  const referenceOnTop = document.getElementById("reference-ontop");
  const referenceFacing = document.getElementById("reference-facing");
  const shapeOnlyRows = Array.from(document.querySelectorAll(".js-shape-only"));

  referenceUpload?.addEventListener("click", () => referenceFile.click());
  referenceFile?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) return;
    const label = referenceUpload.textContent;
    referenceUpload.disabled = true;
    referenceUpload.textContent = "Loading...";
    referenceHint.classList.remove("error");
    referenceHint.textContent = "Reading image...";
    try {
      await onReferenceImage(file);
      referenceHint.textContent = "Image loaded - choose another to replace it";
      refresh();
    } catch (error) {
      referenceHint.textContent = error && error.message ? error.message : "Could not load that image.";
      referenceHint.classList.add("error");
    } finally {
      referenceUpload.disabled = false;
      referenceUpload.textContent = label;
    }
  });

  referenceAspect?.addEventListener("change", () => onReferenceParam({ aspect: referenceAspect.checked }, true));
  referenceOpacity?.addEventListener("input", () => {
    const value = Number(referenceOpacity.value);
    referenceOpacityValue.textContent = Math.round(value * 100) + "%";
    onReferenceParam({ opacity: value }, false);
  });
  referenceOpacity?.addEventListener("change", () => onReferenceParam({}, true));
  referenceOnTop?.addEventListener("change", () => onReferenceParam({ onTop: referenceOnTop.checked }, true));
  referenceFacing?.addEventListener("change", () => {
    onReferenceParam({ facing: referenceFacing.value }, true);
    refresh();
  });

  const lockToggle = document.getElementById('lock-toggle');
  lockToggle?.addEventListener('click', () => onToggleLock());

  snapSelect.addEventListener('change', () => onSnap(Number(snapSelect.value)));

  let inspectorOpen = false;
  let inspectorCloseTimer = null;

  function finishInspectorClose() {
    if (inspectorOpen || !inspector?.classList.contains("closing")) return;
    clearTimeout(inspectorCloseTimer);
    inspectorCloseTimer = null;
    inspector.classList.remove("closing");
    inspectorBody.hidden = true;
    if (inspectorName) inspectorName.textContent = "";
    if (transformSection) transformSection.hidden = true;
    if (alignSection) alignSection.hidden = true;
    if (lockToggle) lockToggle.hidden = true;
  }

  function openInspector() {
    if (!inspector) return;
    clearTimeout(inspectorCloseTimer);
    inspectorCloseTimer = null;
    inspectorOpen = true;
    inspector.classList.remove("closing", "appearing");
    inspector.classList.add("open");
    inspectorBody.hidden = false;
    void inspector.offsetWidth;
    inspector.classList.add("appearing");
  }

  function closeInspector() {
    if (!inspector) return;
    inspectorOpen = false;
    inspector.classList.remove("open", "appearing");
    inspector.classList.add("closing");
    clearTimeout(inspectorCloseTimer);
    inspectorCloseTimer = setTimeout(finishInspectorClose, 420);
  }

  if (inspector && inspectorContent) {
    inspector.addEventListener("animationend", (event) => {
      if (event.target !== inspectorContent) return;
      if (event.animationName === "inspector-content-out" || event.animationName === "inspector-fade-out") {
        finishInspectorClose();
      }
    });
  }

  function refresh() {
    const draft = getPlacementDraft ? getPlacementDraft() : null;
    const hasDraft = Boolean(draft);
    const sel = state.selected;
    const primary = sel[0];
    const hasSelection = sel.length > 0;

    const inspectorShouldOpen = hasSelection || hasDraft;
    if (inspectorShouldOpen && !inspectorOpen) openInspector();
    else if (!inspectorShouldOpen && inspectorOpen) closeInspector();
    const inspectorClosing = inspector?.classList.contains("closing") === true;
    if (!inspectorClosing) inspectorBody.classList.toggle("placement", hasDraft);
    const locked = !hasDraft && hasSelection && sel.every((o) => o.userData.locked === true);
    if (lockToggle && !inspectorClosing) {
      lockToggle.hidden = hasDraft || hasSelection === false;
      lockToggle.classList.toggle('locked', locked);
      lockToggle.setAttribute('aria-pressed', String(locked));
      lockToggle.dataset.tip = locked ? 'Unlock this object' : 'Lock this object so it cannot be moved or edited';
      lockToggle.dataset.tipBrief = locked ? "Unlock" : "Lock";
    }
    if (!inspectorClosing) inspectorBody.classList.toggle("locked", locked);
    if (!inspectorClosing) inspectorName.textContent = hasDraft
      ? " - " + (draft.label || "New shape")
      : hasSelection ? " - " + inspectorRows.describeSelection(sel) : "";

    const canCombine = !hasDraft && sel.length === 2 && sel.every((o) => o.userData.referenceImage !== true);
    unionBtn.disabled = !canCombine;
    subtractBtn.disabled = !canCombine;
    intersectBtn.disabled = !canCombine;
    deleteBtn.disabled = !hasSelection;
    copyBtn.disabled = !hasSelection;
    duplicateBtn.disabled = !hasSelection;
    groupBtn.disabled = sel.length < 2;
    ungroupBtn.disabled = !sel.some((o) => o.isGroup);
    // Align needs two or more shapes, and stays fixed during the close fade.
    if (inspectorClosing) return;
    if (alignSection) alignSection.hidden = sel.length < 2;
    alignBtns.forEach((b) => { b.disabled = sel.length < 2; });
    if (hasDraft) {
      inspectorRows.renderDraftDimensions(draft);
      if (referenceControls) referenceControls.hidden = true;
      if (referenceImageBlock) referenceImageBlock.hidden = true;
      shapeOnlyRows.forEach((row) => { row.hidden = true; });
      if (mainPanelRow) mainPanelRow.hidden = true;
      return;
    }
    inspectorRows.renderDimensions(primary);
    const reference = Boolean(primary && primary.userData.referenceImage === true);
    if (referenceControls) referenceControls.hidden = reference === false;
    if (referenceImageBlock) referenceImageBlock.hidden = reference === false;
    shapeOnlyRows.forEach((row) => { row.hidden = reference; });
    // A project has at most one main panel, so the row only shows for a single
    // selection (reference images are covered by the shape-only rows above).
    if (mainPanelRow) mainPanelRow.hidden = reference || sel.length !== 1;
    if (mainPanelInput) {
      mainPanelInput.checked = Boolean(primary && primary.userData && primary.userData.mainPanel === true);
    }
    if (reference) {
      const params = primary.userData.params || {};
      referenceAspect.checked = params.aspect !== false;
      const opacity = params.opacity ?? 0.85;
      referenceOpacity.value = String(opacity);
      referenceOpacityValue.textContent = Math.round(opacity * 100) + "%";
      referenceOnTop.checked = params.onTop === true;
      referenceFacing.value = params.facing || "top";
      referenceHint.textContent = params.image ? "Image loaded - choose another to replace it" : "PNG or JPG, up to 5 MB";
      referenceHint.classList.remove("error");
    }


    if (primary) {
      const mesh = inspectorRows.firstMesh(primary);
      scaleInput.value = String(primary.scale.x);
      // A hole's material is tinted red for the cutter look; its real colour is
      // kept in _prevColor (the same source save.js uses).
      const colorHex = mesh ? mesh.userData._prevColor ?? mesh.material.color.getHex() : DEFAULT_PANEL_COLOR;
      colorInput.value = '#' + colorHex.toString(16).padStart(6, '0');
      holeInput.checked = mesh ? !mesh.userData.solid : false;
      transparentInput.checked = mesh ? mesh.userData.transparent === true : false;
    }
  }

  // One gizmo function at a time: a button is lit only while its mode is showing.
  // Pressing the lit button again hides the gizmo, so every button can be dark.
  function setGizmoState({ mode, visible }) {
    if (inspector?.classList.contains("closing")) return;
    modeBtns.forEach((btn) => {
      const on = visible === true && btn.dataset.mode === mode;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  // Values arrive in mm and are shown in the current unit. A field that has focus
  // is left alone so typing is never overwritten mid-edit.
  function setTransformValues(values) {
    if (!transformSection || inspector?.classList.contains("closing")) return;
    transformSection.hidden = !values;
    if (!values) return;
    const unit = getUnit(settings);
    if (transformUnitSize) transformUnitSize.textContent = unit;
    if (transformUnitPos) transformUnitPos.textContent = unit;
    Object.entries(transformFields).forEach(([axis, input]) => {
      const disabled = values.locked === true;
      if (input.disabled !== disabled) input.disabled = disabled;
      if (document.activeElement === input) return;
      const text = formatLength(values[axis], settings);
      if (input.value !== text) input.value = text;
    });
  }

  function setHistoryState(canUndo, canRedo) {
    undoBtn.disabled = !canUndo;
    redoBtn.disabled = !canRedo;
  }

  function setClipboardState(hasClipboard) {
    pasteBtn.disabled = !hasClipboard;
  }

  return { refresh, setGizmoState, setTransformValues, setHistoryState, setClipboardState };
}
