import { SHAPE_DEFS } from './shapes.js';
import { TEXT_PARAM_SPECS, ensureFontPreviews } from './text.js';
import { getUnit, fromMm, toMm, formatLength } from './settings.js';

// Heading shown above a boolean result's operand rows.
const BOOLEAN_OP_LABELS = { union: 'Union', subtract: 'Subtract', intersect: 'Intersect' };

// The inspector's parameter-row engine: given a selected object (or a shape
// being placed, before it exists in the scene) it renders the editable rows
// for that shape's parameters — sliders, number fields, selects and the
// custom font picker — and reports every edit through the onChange/onCommit
// seams. A parametric boolean shows one row group per operand.
export function createInspectorRows({
  dimContainer,
  settings,
  onParamChange,
  onParamCommit,
  onPlacementParamChange,
  onPlacementParamCommit,
}) {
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

  // Only one custom Font picker popup can be open at a time.
  let openFontPicker = null;
  document.addEventListener('pointerdown', (event) => {
    if (openFontPicker && !openFontPicker.wrap.contains(event.target)) {
      openFontPicker.close();
    }
  });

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

  return { firstMesh, renderDimensions, renderDraftDimensions, describeSelection };
}
