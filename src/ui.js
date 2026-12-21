import { SHAPE_DEFS, DEFAULT_PANEL_COLOR } from './shapes.js';
import { TEXT_PARAM_SPECS, ensureFontPreviews } from './text.js';
import { getUnit, fromMm, toMm, formatLength } from './settings.js';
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
