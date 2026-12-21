import { SHAPE_DEFS, DEFAULT_PANEL_COLOR } from './shapes.js';
import { TEXT_PARAM_SPECS, ensureFontPreviews } from './text.js';
import { getUnit, DEFAULT_SETTINGS, fromMm, toMm, formatLength } from './settings.js';
import {
  LIGHTING_DEFAULTS,
  LIGHTING_PRESET_OPTIONS,
  normalizeLightingSettings,
} from './lighting.js';
import { ADD_TABS, ADD_ICONS } from './addCatalog.js';

// Heading shown above a boolean result's operand rows.
const BOOLEAN_OP_LABELS = { union: 'Union', subtract: 'Subtract', intersect: 'Intersect' };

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
  // Only one custom Font picker popup can be open at a time.
  let openFontPicker = null;
  document.addEventListener("pointerdown", (event) => {
    if (openFontPicker && !openFontPicker.wrap.contains(event.target)) {
      openFontPicker.close();
    }
  });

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

  function firstMesh(object) {
    if (object.isMesh) return object;
    let found = null;
    object.traverse((o) => {
      if (!found && o.isMesh) found = o;
    });
    return found;
  }

  function renderDimensions(object) {
    dimContainer.innerHTML = '';
    const params = (object && object.userData.params) || {};

    // A parametric boolean keeps both operands' rows, one group each.
    if (object && object.isMesh && object.userData.shapeType === 'boolean' && params.op) {
      renderBooleanDimensions(params);
      dimContainer.hidden = false;
      return;
    }

    // Text has its own rows (font, thickness, bevel, segments) rather than a
    // parametric SHAPE_DEFS entry.
    const isText = Boolean(object && object.isMesh && object.userData.shapeType === 'text');
    const def = object && object.isMesh ? SHAPE_DEFS[object.userData.shapeType] : null;
    const specs = isText ? TEXT_PARAM_SPECS : def ? def.params : null;
    dimContainer.hidden = !specs;
    if (!specs) return;

    const isReference = object.userData.referenceImage === true;
    buildParamRows(specs, { ...params }, {
      onChange: (next) => onParamChange(next),
      aspectLocked: isReference && params.aspect !== false,
      aspectRatio: Math.max(0.0001, params.ratio || 1),
    });
  }

  // A shape previewed for placement has no scene object yet; show its editable
  // parameter rows (minus keys such as Line's endpoint-driven length) directly.
  function renderDraftDimensions(draft) {
    dimContainer.innerHTML = '';
    const def = draft && draft.shapeType ? SHAPE_DEFS[draft.shapeType] : null;
    const hidden = new Set(draft.hiddenKeys || []);
    const specs = def ? def.params.filter((spec) => !hidden.has(spec.key)) : null;
    dimContainer.hidden = !specs;
    if (!specs) return;
    buildParamRows(specs, { ...(draft.params || {}) }, {
      onChange: (next) => onPlacementParamChange?.(next),
      onCommit: () => onPlacementParamCommit?.(),
    });
  }

  // A boolean result: one group of rows per operand, under the operation's name.
  function renderBooleanDimensions(recipe) {
    const title = document.createElement('div');
    title.className = 'dim-group-title';
    title.textContent = BOOLEAN_OP_LABELS[recipe.op] || 'Combined';
    dimContainer.appendChild(title);

    ['a', 'b'].forEach((key) => {
      const entry = recipe[key];
      const def = entry ? SHAPE_DEFS[entry.shapeType] : null;
      if (!def) return;
      const heading = document.createElement('div');
      heading.className = 'dim-group-title';
      heading.textContent = def.label || entry.shapeType;
      dimContainer.appendChild(heading);
      buildParamRows(def.params, { ...(entry.params || {}) }, {
        onChange: (next) => onParamChange(next, key),
      });
    });
  }

  // One set of parameter rows. `onChange` receives the whole params object for the
  // shape (or operand) being edited; a slider drag collapses into one undo step
  // through onParamCommit (or the placement commit handler for a draft shape).
  function buildParamRows(specs, current, { onChange, onCommit = onParamCommit, aspectLocked = false, aspectRatio = 1 } = {}) {
    const unit = getUnit(settings);
    const rows = {};

    const applyAspect = (changedKey) => {
      if (aspectLocked === false) return;
      const partnerKey = changedKey === "w" ? "h" : changedKey === "h" ? "w" : null;
      if (partnerKey === null || rows[partnerKey] === undefined) return;
      const partner = rows[partnerKey];
      const desired = changedKey === "w" ? current.w / aspectRatio : current.h * aspectRatio;
      const next = Math.min(partner.spec.max, Math.max(partner.spec.min, desired));
      current[partnerKey] = next;
      partner.slider.value = partner.toDisplay(next);
      partner.field.value = partner.format(next);
    };
    specs.forEach((spec) => {
      if (spec.type === 'select' && spec.fontPicker) {
        ensureFontPreviews();
        const row = document.createElement('div');
        row.className = 'dim-row font-picker-row';
        const rowLabel = document.createElement('label');
        rowLabel.textContent = spec.label;
        const wrap = document.createElement('div');
        wrap.className = 'font-picker';
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'font-picker-trigger';
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        const menu = document.createElement('div');
        menu.className = 'font-picker-menu';
        menu.hidden = true;
        menu.setAttribute('role', 'listbox');
        menu.setAttribute('aria-label', spec.label);
        const options = spec.options || [];
        current[spec.key] = current[spec.key] ?? spec.def;

        let buttons = [];
        let selectedIndex = 0;
        const selectedChoice = () => options.find((choice) => choice.value === current[spec.key]) || options[0];

        const syncSelected = () => {
          const choice = selectedChoice();
          selectedIndex = Math.max(0, options.findIndex((entry) => entry.value === current[spec.key]));
          buttons.forEach((button, index) => {
            const selected = index === selectedIndex;
            button.classList.toggle('selected', selected);
            button.setAttribute('aria-selected', String(selected));
          });
          trigger.textContent = choice ? choice.label : '';
          trigger.style.fontFamily = choice && choice.previewFamily ? `"${choice.previewFamily}", sans-serif` : '';
        };

        const close = (focusTrigger = false) => {
          if (menu.hidden) return;
          menu.hidden = true;
          wrap.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          if (openFontPicker && openFontPicker.wrap === wrap) openFontPicker = null;
          if (focusTrigger) trigger.focus();
        };

        const open = () => {
          if (openFontPicker && openFontPicker.wrap !== wrap) openFontPicker.close();
          menu.hidden = false;
          wrap.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          openFontPicker = { wrap, close: () => close(false) };
          syncSelected();
          buttons[selectedIndex]?.focus();
        };

        const choose = (value) => {
          current[spec.key] = value;
          syncSelected();
          close(true);
          onChange({ ...current });
          onCommit();
        };

        buttons = options.map((choice) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'font-picker-option';
          button.setAttribute('role', 'option');
          button.dataset.value = choice.value;
          button.textContent = choice.label;
          if (choice.previewFamily) button.style.fontFamily = `"${choice.previewFamily}", sans-serif`;
          button.addEventListener('click', () => choose(choice.value));
          menu.appendChild(button);
          return button;
        });

        syncSelected();
        trigger.addEventListener('click', () => {
          if (menu.hidden) open();
          else close(true);
        });
        trigger.addEventListener('keydown', (event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            open();
          } else if (event.key === 'Escape' && !menu.hidden) {
            event.preventDefault();
            event.stopPropagation();
            close(true);
          }
        });
        menu.addEventListener('keydown', (event) => {
          const currentIndex = Math.max(0, buttons.indexOf(document.activeElement));
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close(true);
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            buttons[(currentIndex + 1) % buttons.length]?.focus();
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            buttons[(currentIndex - 1 + buttons.length) % buttons.length]?.focus();
          } else if (event.key === 'Home') {
            event.preventDefault();
            buttons[0]?.focus();
          } else if (event.key === 'End') {
            event.preventDefault();
            buttons[buttons.length - 1]?.focus();
          } else if (event.key === 'Tab') {
            close(false);
          }
        });
        wrap.append(trigger, menu);
        row.append(rowLabel, wrap);
        dimContainer.appendChild(row);
        return;
      }
      if (spec.type === 'select') {
        const selectRow = document.createElement('div');
        selectRow.className = 'dim-row';
        const selectLabel = document.createElement('label');
        selectLabel.textContent = spec.label;
        const select = document.createElement('select');
        select.className = 'dim-select';
        (spec.options || []).forEach((choice) => {
          const option = document.createElement('option');
          option.value = choice.value;
          option.textContent = choice.label;
          select.appendChild(option);
        });
        current[spec.key] = current[spec.key] ?? spec.def;
        select.value = current[spec.key];
        select.addEventListener('change', () => {
          current[spec.key] = select.value;
          onChange({ ...current });
          onCommit();
        });
        selectRow.appendChild(selectLabel);
        selectRow.appendChild(select);
        dimContainer.appendChild(selectRow);
        return;
      }
      const isLength = spec.unit !== false;
      const valueMm = current[spec.key] ?? spec.def ?? spec.min;
      current[spec.key] = valueMm;

      // Values are stored in mm internally; the slider/field work in the selected unit.
      const format = (mmValue) =>
        isLength ? formatLength(mmValue, settings) : String(Math.round(mmValue));
      const toDisplay = (mmValue) => (isLength ? fromMm(mmValue, settings) : mmValue);
      const fromDisplay = (displayValue) => (isLength ? toMm(displayValue, settings) : displayValue);

      const row = document.createElement('div');
      row.className = 'dim-row';

      const label = document.createElement('label');
      label.textContent = spec.label;

      const field = document.createElement('input');
      field.type = 'text';
      field.inputMode = isLength ? 'decimal' : 'numeric';
      field.className = 'dim-input';
      field.value = format(valueMm);

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'dim-slider';
      slider.min = toDisplay(spec.min);
      slider.max = toDisplay(spec.max);
      slider.step = toDisplay(spec.step);
      slider.value = toDisplay(valueMm);

      row.appendChild(label);
      row.appendChild(slider);
      row.appendChild(field);
      if (isLength) {
        const unitEl = document.createElement('span');
        unitEl.className = 'dim-unit';
        unitEl.textContent = unit;
        row.appendChild(unitEl);
      }

      const setValue = (value, { syncSlider = false, syncField = false } = {}) => {
        let next = Math.min(spec.max, Math.max(spec.min, value));
        if (!isLength) next = Math.round(next);
        current[spec.key] = next;
        if (syncSlider) slider.value = toDisplay(next);
        if (syncField) field.value = format(next);
        applyAspect(spec.key);
        onChange({ ...current });
      };

      const readField = () => {
        const raw = parseFloat(field.value);
        return Number.isFinite(raw) ? fromDisplay(raw) : null;
      };

      slider.addEventListener('input', () => {
        setValue(fromDisplay(parseFloat(slider.value)), { syncField: true });
      });
      slider.addEventListener('change', onCommit);

      field.addEventListener('input', () => {
        const mm = readField();
        if (mm != null) setValue(mm, { syncSlider: true });
      });
      field.addEventListener('change', () => {
        const mm = readField();
        const next = mm == null ? current[spec.key] : Math.min(spec.max, Math.max(spec.min, mm));
        field.value = format(!isLength ? Math.round(next) : next);
        onCommit();
      });

      rows[spec.key] = { spec, slider, field, format, toDisplay };
      dimContainer.appendChild(row);
    });
  }

  function describeSelection(selection) {
    if (selection.length === 0) return "";
    if (selection.length > 1) return selection.length + " objects";
    const object = selection[0];
    if (object.userData && object.userData.referenceImage) return "Ref Image";
    if (object.isGroup && object.name) return object.name;
    const mesh = object.isMesh ? object : firstMesh(object);
    if (mesh) {
      const type = mesh.userData.shapeType;
      if (type === "text") return "Text";
      if (type === "combined") return "Solid";
      const def = SHAPE_DEFS[type];
      if (def) return def.label;
    }
    if (object.isGroup) return "Group";
    return "Object";
  }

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
      : hasSelection ? " - " + describeSelection(sel) : "";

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
      renderDraftDimensions(draft);
      if (referenceControls) referenceControls.hidden = true;
      if (referenceImageBlock) referenceImageBlock.hidden = true;
      shapeOnlyRows.forEach((row) => { row.hidden = true; });
      if (mainPanelRow) mainPanelRow.hidden = true;
      return;
    }
    renderDimensions(primary);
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
      const mesh = firstMesh(primary);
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

export function createSettingsPanel({ settings, onUpdate, onOpenLicences }) {
  const btn = document.getElementById('settings-btn');
  const modal = document.getElementById('settings-modal');
  const dialog = document.getElementById('settings-dialog');
  // First interactive control, so opening the dialog can hand focus to it.
  const firstField = dialog?.querySelector('button, input, select');
  const closeBtn = document.getElementById('s-close');
  const licencesBtn = document.getElementById('licences-btn');
  const lightingPresetSelect = document.getElementById('s-lighting-preset');
  const lightBrightnessInput = document.getElementById('s-light-brightness');
  const lightBrightnessValue = document.getElementById('s-light-brightness-value');
  const lightAngleInput = document.getElementById('s-light-angle');
  const lightAngleValue = document.getElementById('s-light-angle-value');
  const lightingResetBtn = document.getElementById('s-lighting-reset');
  const bgInput = document.getElementById('s-bg');
  const bgReset = document.getElementById('s-bg-reset');
  const bgPresets = Array.from(document.querySelectorAll('.bg-preset'));
  const shadowsInput = document.getElementById('s-shadows');
  const gridInput = document.getElementById('s-grid');
  const unitsSelect = document.getElementById('s-units');
  const gridWInput = document.getElementById('s-gridw');
  const gridLInput = document.getElementById('s-gridl');
  const gridWUnit = document.getElementById('s-gridw-unit');
  const gridLUnit = document.getElementById('s-gridl-unit');

  lightingPresetSelect.innerHTML = '';
  LIGHTING_PRESET_OPTIONS.forEach((preset) => {
    const option = document.createElement('option');
    option.value = preset.value;
    option.textContent = preset.label;
    lightingPresetSelect.appendChild(option);
  });

  function syncUnits() {
    const unit = getUnit(settings);
    gridWUnit.textContent = unit;
    gridLUnit.textContent = unit;
  }

  function gridDisplay(mmValue) {
    return Number(fromMm(mmValue, settings).toFixed(2)).toString();
  }

  // Light the swatch that matches the current background; a custom colour leaves
  // both presets dark.
  function syncPresets() {
    const current = String(settings.background || "").toLowerCase();
    bgPresets.forEach((preset) => {
      const on = preset.dataset.bg.toLowerCase() === current;
      preset.classList.toggle("active", on);
      preset.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function syncLighting() {
    const lighting = normalizeLightingSettings(settings);
    lightingPresetSelect.value = lighting.lightingPreset;
    const brightness = Math.round(lighting.lightingBrightness * 100);
    lightBrightnessInput.value = String(brightness);
    lightBrightnessValue.textContent = `${brightness}%`;
    lightAngleInput.value = String(lighting.lightDirection);
    lightAngleValue.textContent = `${lighting.lightDirection}°`;
  }

  function sync() {
    syncLighting();
    bgInput.value = settings.background;
    shadowsInput.checked = settings.shadows;
    gridInput.checked = settings.grid;
    unitsSelect.value = settings.units;
    gridWInput.value = gridDisplay(settings.gridWidth);
    gridLInput.value = gridDisplay(settings.gridLength);
    syncUnits();
    syncPresets();
  }

  const openModal = ({ section = null, focus = null } = {}) => {
    sync();
    modal.classList.add('show');
    // Move focus into the dialog so it is announced and its keys are handled.
    let target = firstField;
    if (section === 'lighting') target = lightingPresetSelect;
    else if (section === 'work-area') target = bgInput;
    if (focus === 'background') target = bgInput;
    else if (focus === 'grid-width') target = gridWInput;
    else if (focus === 'grid-length') target = gridLInput;
    target?.focus();
    if (section === 'work-area') target?.scrollIntoView?.({ block: 'center' });
  };
  const closeModal = () => {
    modal.classList.remove('show');
    btn.focus();
  };

  btn.addEventListener('click', () => openModal());
  closeBtn.addEventListener('click', closeModal);
  licencesBtn?.addEventListener('click', () => {
    closeModal();
    onOpenLicences?.();
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  // Runs after Escape reaches the focused control, then keeps scene shortcuts
  // (deselect, tool keys…) from firing behind the dialog.
  modal.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeModal();
    event.stopPropagation();
  });

  lightingPresetSelect.addEventListener('change', () => {
    onUpdate({ lightingPreset: lightingPresetSelect.value });
  });
  lightBrightnessInput.addEventListener('input', () => {
    const percent = Number(lightBrightnessInput.value);
    lightBrightnessValue.textContent = `${percent}%`;
    onUpdate({ lightingBrightness: percent / 100 });
  });
  lightAngleInput.addEventListener('input', () => {
    const angle = Number(lightAngleInput.value);
    lightAngleValue.textContent = `${angle}°`;
    onUpdate({ lightDirection: angle });
  });
  lightingResetBtn.addEventListener('click', () => {
    onUpdate({ ...LIGHTING_DEFAULTS });
    syncLighting();
  });
  bgInput.addEventListener('input', () => {
    onUpdate({ background: bgInput.value });
    syncPresets();
  });
  bgPresets.forEach((preset) => {
    preset.addEventListener('click', () => {
      const value = preset.dataset.bg;
      bgInput.value = value;
      onUpdate({ background: value });
      syncPresets();
    });
  });
  bgReset.addEventListener('click', () => {
    bgInput.value = DEFAULT_SETTINGS.background;
    onUpdate({ background: DEFAULT_SETTINGS.background });
    syncPresets();
  });
  shadowsInput.addEventListener('change', () => onUpdate({ shadows: shadowsInput.checked }));
  gridInput.addEventListener('change', () => onUpdate({ grid: gridInput.checked }));
  unitsSelect.addEventListener('change', () => {
    onUpdate({ units: unitsSelect.value });
    gridWInput.value = gridDisplay(settings.gridWidth);
    gridLInput.value = gridDisplay(settings.gridLength);
    syncUnits();
  });
  gridWInput.addEventListener('change', () =>
    onUpdate({ gridWidth: Math.max(1, Math.round(toMm(Number(gridWInput.value) || 0, settings))) })
  );
  gridLInput.addEventListener('change', () =>
    onUpdate({ gridLength: Math.max(1, Math.round(toMm(Number(gridLInput.value) || 0, settings))) })
  );

  return { sync, open: openModal, close: closeModal };
}

// A single floating tooltip, shown after a 1s hover delay. Any element with a
// `data-tip` attribute gets one; an optional `data-key` renders a shortcut chip.
export function initTooltips() {
  const tip = document.getElementById('tooltip');
  if (!tip) return { showAll() {}, hideAll() {} };

  // Convert existing native `title` tooltips into data-tip (+ parsed shortcut).
  document.querySelectorAll('[title]').forEach((el) => {
    const title = el.getAttribute('title');
    el.removeAttribute('title');
    const match = title.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    const isShortcut =
      match &&
      (/⌘|ctrl|cmd|shift|alt|option|del|esc/i.test(match[2]) ||
        /^[a-z]$/i.test(match[2].trim()) ||
        /^f\d+$/i.test(match[2].trim()));
    if (match && isShortcut) {
      el.dataset.tip = match[1].trim();
      el.dataset.key = match[2].trim();
    } else {
      el.dataset.tip = title;
    }
  });

  // Auto-describe repetitive button groups.
  document.querySelectorAll('#toolbar .shape').forEach((el) => {
    if (!el.dataset.tip) el.dataset.tip = 'Add ' + el.textContent.trim().toLowerCase();
  });
  document.querySelectorAll('#align [data-align]').forEach((el) => {
    if (el.dataset.tip) return;
    const [axis, mode] = el.dataset.align.split(',');
    el.dataset.tip = `Align ${axis.toUpperCase()} ${mode}`;
  });

  let timer = null;
  let current = null;
  let allShown = false; // "show every tip at once" mode, driven by the ? button

  const hide = () => {
    clearTimeout(timer);
    tip.classList.remove('show');
  };

  const show = (el) => {
    tip.textContent = el.dataset.tip || '';
    if (el.dataset.key) {
      const kbd = document.createElement('span');
      kbd.className = 'kbd';
      kbd.textContent = el.dataset.key;
      tip.appendChild(kbd);
    }

    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const margin = 8;
    const gap = 6;
    const cx = r.left + r.width / 2;
    const left = Math.min(Math.max(cx, w / 2 + margin), window.innerWidth - w / 2 - margin);

    let top = r.top - gap;
    let transform = 'translate(-50%, -100%)';
    if (r.top - gap - h < margin) {
      top = r.bottom + gap;
      transform = 'translate(-50%, 0)';
    }

    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
    tip.style.transform = transform;
    tip.classList.add('show');
  };

  const activate = (el) => {
    if (allShown) return; // every tip is already on screen
    current = el;
    clearTimeout(timer);
    tip.classList.remove('show');
    timer = setTimeout(() => show(el), 1000);
  };

  // ---- "show every tip" mode ------------------------------------------------
  // The ? button pins concise tips for the workspace controls that benefit
  // from explanation, laid out by region instead of labeling every element.
  const tipLayer = document.getElementById('tip-layer');

  const rectsOverlap = (a, b) =>
    a.left < b.left + b.w && a.left + a.w > b.left && a.top < b.top + b.h && a.top + a.h > b.top;

  // Show Controls pins a curated set of workspace tips. Obvious top-bar
  // actions, corner buttons, disabled controls, and shape-grid buttons stay
  // obstacles only, so they never claim lanes or add visual noise.
  function buildAllTips() {
    if (!tipLayer || !allShown) return;
    tipLayer.textContent = "";
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 6;
    const leaderGap = 16;
    const controls = [];
    const taken = [];
    const rectFor = (el) => {
      const r = el.getBoundingClientRect();
      const onScreen =
        r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
      return onScreen ? r : null;
    };
    document.querySelectorAll("[data-tip]").forEach((el) => {
      if (!el.dataset.tip) return;
      const r = rectFor(el);
      if (!r) return;
      taken.push({ left: r.left, top: r.top, w: r.width, h: r.height });
      if (el.matches("#toolbar .shape")) return;
      const region = el.closest("#zoom-controls") ? "zoom"
        : el.closest("#toolbar") ? "toolbar"
        : el.closest("#inspector") ? "inspector"
        : el.closest("#viewcube") ? "viewcube" : null;
      if (!region) return;
      if (el.id === "lock-toggle" || el.matches("#inspector [data-mode]")) return;
      if (el.disabled || el.getAttribute("aria-disabled") === "true") return;
      controls.push({ el, r, region });
    });
    const toolRow = document.querySelector("#inspector .tool-row");
    if (toolRow) {
      const r = rectFor(toolRow);
      const parts = Array.from(toolRow.querySelectorAll("[data-mode]")).map((b) => ({
        text: b.dataset.tip,
        key: b.dataset.key,
      }));
      if (r && parts.length) controls.push({ el: toolRow, r, region: "inspector", parts });
    }
    const regionRank = { toolbar: 0, zoom: 1, viewcube: 2, inspector: 3 };
    controls.sort((a, b) =>
      regionRank[a.region] - regionRank[b.region] || a.r.top - b.r.top || a.r.left - b.r.left
    );
    const notices = document.getElementById("bottom-notices");
    if (notices && !notices.hidden) {
      const nr = notices.getBoundingClientRect();
      if (nr.width > 1 && nr.height > 1) {
        taken.push({ left: nr.left, top: nr.top, w: nr.width, h: nr.height });
      }
    }
    const clamp = (box) => {
      box.left = Math.min(Math.max(box.left, margin), Math.max(margin, vw - box.w - margin));
      box.top = Math.min(Math.max(box.top, margin), Math.max(margin, vh - box.h - margin));
      return box;
    };
    const fits = (box) => !taken.some((t) => rectsOverlap(box, t));
    const svgNS = "http://www.w3.org/2000/svg";
    const leaders = document.createElementNS(svgNS, "svg");
    leaders.setAttribute("class", "tip-leaders");
    leaders.setAttribute("aria-hidden", "true");
    leaders.innerHTML = `<defs><marker id="tip-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1.5 6.5 4 1 6.5Z"/></marker></defs>`;
    tipLayer.appendChild(leaders);

    const drawLeader = (spot, target, side) => {
      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", side === "up" ? spot.left + spot.w / 2 : spot.left + spot.w - 2);
      line.setAttribute("y1", spot.top + spot.h / 2);
      line.setAttribute("x2", side === "up" ? target.left + target.width / 2 : target.left - 3);
      line.setAttribute("y2", side === "up" ? target.bottom + 2 : target.top + target.height / 2);
      line.setAttribute("class", "tip-leader");
      line.setAttribute("marker-end", "url(#tip-arrow)");
      leaders.appendChild(line);
    };

    const addChip = (el, parts = null) => {
      const chip = document.createElement("span");
      chip.className = "tip-chip";
      if (parts) {
        parts.forEach((part, index) => {
          if (index) chip.append(" · ");
          chip.append(part.text);
          if (part.key) {
            const kbd = document.createElement("span");
            kbd.className = "kbd";
            kbd.textContent = part.key;
            chip.appendChild(kbd);
          }
        });
      } else {
        chip.textContent = el.dataset.tipBrief || el.dataset.tip;
      }
      if (el.dataset.key) {
        const kbd = document.createElement("span");
        kbd.className = "kbd";
        kbd.textContent = el.dataset.key;
        chip.appendChild(kbd);
      }
      tipLayer.appendChild(chip);
      return { chip, w: chip.offsetWidth, h: chip.offsetHeight };
    };
    const zoomControls = controls.filter((c) => c.region === "zoom");
    if (zoomControls.length) {
      const row = document.getElementById("zoom-controls");
      const zr = row ? row.getBoundingClientRect() : zoomControls[0].r;
      zoomControls.forEach(({ el, r }) => {
        const { chip, w, h } = addChip(el);
        const x = r.left + r.width / 2 - w / 2;
        let spot = null;
        for (let lane = 0; lane < 8 && !spot; lane += 1) {
          const candidate = clamp({ left: x, top: zr.bottom + leaderGap + lane * 34, w, h });
          if (fits(candidate)) spot = candidate;
        }
        if (!spot) {
          chip.remove();
          return;
        }
        chip.style.left = `${Math.round(spot.left)}px`;
        chip.style.top = `${Math.round(spot.top)}px`;
        taken.push(spot);
        drawLeader(spot, r, "up");
      });
    }
    controls.filter((c) => c.region === "toolbar").forEach(({ el, r }) => {
      const { chip, w, h } = addChip(el);
      const x = r.left + r.width / 2 - w / 2;
      let spot = null;
      for (let i = 0; i < 4 && !spot; i += 1) {
        const candidate = clamp({ left: x, top: r.bottom + leaderGap + i * 30, w, h });
        if (fits(candidate)) spot = candidate;
      }
      if (!spot) {
        chip.remove();
        return;
      }
      chip.style.left = `${Math.round(spot.left)}px`;
      chip.style.top = `${Math.round(spot.top)}px`;
      taken.push(spot);
      drawLeader(spot, r, "up");
    });
    controls.filter((c) => c.region === "viewcube").forEach(({ el, r }) => {
      const { chip, w, h } = addChip(el);
      const spot = clamp({ left: r.left - leaderGap - w, top: r.top + r.height / 2 - h / 2, w, h });
      chip.style.left = `${Math.round(spot.left)}px`;
      chip.style.top = `${Math.round(spot.top)}px`;
      taken.push(spot);
      drawLeader(spot, r, "right");
    });
    const inspectorControls = controls.filter((c) => c.region === "inspector");
    if (inspectorControls.length) {
      const panel = inspectorControls[0].el.closest("#panel");
      const panelLeft = panel ? panel.getBoundingClientRect().left : vw - margin;
      const cube = document.getElementById("viewcube");
      const cr = cube ? rectFor(cube) : null;
      const minTop = cr ? cr.bottom + leaderGap : margin;
      const placed = [];
      inspectorControls.forEach(({ el, r, parts }) => {
        const { chip, w, h } = addChip(el, parts);
        const right = panelLeft - leaderGap;
        let top = clamp({ left: right - w, top: r.top + r.height / 2 - h / 2, w, h }).top;
        top = Math.max(top, minTop);
        const prev = placed[placed.length - 1];
        if (prev && top < prev.top + prev.h + gap) top = prev.top + prev.h + gap;
        placed.push({ left: right - w, top, w, h, chip, r });
      });
      const last = placed[placed.length - 1];
      const overflow = last ? last.top + last.h + margin - vh : 0;
      if (overflow > 0) {
        const shift = Math.min(overflow, Math.max(0, placed[0].top - margin));
        placed.forEach((spot) => { spot.top -= shift; });
      }
      placed.forEach((spot) => {
        spot.chip.style.left = `${Math.round(spot.left)}px`;
        spot.chip.style.top = `${Math.round(spot.top)}px`;
        taken.push({ left: spot.left, top: spot.top, w: spot.w, h: spot.h });
        drawLeader(spot, spot.r, "right");
      });
    }
  }

  function showAllTips() {
    if (!tipLayer) return;
    allShown = true;
    current = null;
    hide();
    tipLayer.classList.add('show');
    buildAllTips();
  }

  function hideAllTips() {
    allShown = false;
    if (!tipLayer) return;
    // Keep the chips in place so they can fade out; buildAllTips clears them next time.
    tipLayer.classList.remove('show');
  }

  window.addEventListener('resize', () => {
    if (allShown) buildAllTips();
  });

  // The inspector and the shape list come and go with the selection, so re-place
  // the chips after anything is clicked while tips are showing.
  document.addEventListener('click', () => {
    if (allShown) requestAnimationFrame(buildAllTips);
  }, true);

  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest('[data-tip]');
    if (el && el !== current) activate(el);
  });

  document.addEventListener('pointerout', (e) => {
    const el = e.target.closest('[data-tip]');
    if (!el || el !== current) return;
    if (e.relatedTarget && el.contains(e.relatedTarget)) return;
    current = null;
    hide();
  });

  document.addEventListener('pointerdown', () => {
    current = null;
    hide();
  }, true);

  window.addEventListener('scroll', () => {
    current = null;
    hide();
  }, true);

  return { showAll: showAllTips, hideAll: hideAllTips };
}
