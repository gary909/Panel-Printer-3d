import { fromMm, getUnit, toMm } from './settings.js';
import {
  PANEL_PRESETS as PRESETS,
  PANEL_DIALOG_GROUPS as PRESET_GROUPS,
  formatPanelSize,
  gridFitForPreset,
} from './panelPresets.js';

// Matches the box shape's own dimension limits (SHAPE_DEFS.box).
const MIN_MM = 1;
const MAX_MM = 1000;
const DEFAULT_DIMS = { w: 150, h: 5, d: 100 };

// Asks for the panel base size before the first box is added. Like the Save as
// dialog, it is purely presentational: the editor creates the actual shape
// through the injected onCreate callback, and applies unit/grid changes through
// onSettingsChange.
export function createPanelDialog({ settings, onSettingsChange, onCreate }) {
  const modal = document.getElementById('create-panel-modal');
  const presetRoot = document.getElementById('panel-presets');
  const preview = document.getElementById('panel-size-preview');
  const warning = document.getElementById('panel-size-warning');
  const confirmBtn = document.getElementById('create-panel-confirm');
  const cancelBtn = document.getElementById('create-panel-cancel');
  const mainPanelInput = document.getElementById('panel-main-panel');
  const unitsSelect = document.getElementById('panel-units');
  const fields = {
    w: document.getElementById('panel-width'),
    h: document.getElementById('panel-height'),
    d: document.getElementById('panel-length'),
  };
  const units = {
    w: document.getElementById('panel-width-unit'),
    h: document.getElementById('panel-height-unit'),
    d: document.getElementById('panel-length-unit'),
  };
  const gridFields = {
    gridWidth: document.getElementById('panel-grid-width'),
    gridLength: document.getElementById('panel-grid-length'),
  };
  const gridUnits = {
    gridWidth: document.getElementById('panel-grid-width-unit'),
    gridLength: document.getElementById('panel-grid-length-unit'),
  };

  // Kept between opens so repeat creations start from the last size used.
  let values = { ...DEFAULT_DIMS };
  // True after choosing a rack preset (until a Generic preset is chosen);
  // persists across opens along with the dimensions.
  let selectedRack = false;

  function display(mm) {
    return Number(fromMm(mm, settings).toFixed(2)).toString();
  }

  function sizeLabel(dims) {
    return formatPanelSize(dims, settings);
  }

  // Returns the staged dimensions in mm, or null when a field is unusable.
  function readFields() {
    const next = {};
    for (const key of ['w', 'h', 'd']) {
      const shown = parseFloat(fields[key].value);
      if (!Number.isFinite(shown) || shown <= 0) return null;
      next[key] = Math.min(MAX_MM, Math.max(MIN_MM, toMm(shown, settings)));
    }
    return next;
  }

  function syncPresets() {
    // A small tolerance keeps the highlight after unit-conversion rounding.
    const matches = (a, b) => Math.abs(a - b) < 0.051;
    presetRoot.querySelectorAll('button').forEach((button) => {
      const preset = PRESETS[Number(button.dataset.preset)];
      const on = matches(preset.w, values.w) && matches(preset.h, values.h) && matches(preset.d, values.d);
      button.classList.toggle('preset-active', Boolean(on));
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function syncWarning() {
    const oversized = values.w > settings.gridWidth + 0.01 || values.d > settings.gridLength + 0.01;
    warning.hidden = !oversized;
  }

  function syncFields() {
    Object.entries(fields).forEach(([key, input]) => {
      input.value = display(values[key]);
    });
    preview.textContent = sizeLabel(values);
    preview.classList.remove('error');
    confirmBtn.disabled = false;
    syncPresets();
    syncWarning();
  }

  function onFieldInput() {
    const next = readFields();
    if (next) {
      values = next;
      preview.textContent = sizeLabel(next);
      preview.classList.remove('error');
      confirmBtn.disabled = false;
    } else {
      preview.textContent =
        `Enter width, height and length between ${display(MIN_MM)} and ${display(MAX_MM)} ${getUnit(settings)}.`;
      preview.classList.add('error');
      confirmBtn.disabled = true;
    }
    syncPresets();
  }

  function close() {
    modal.classList.remove('show');
    if (modal.contains(document.activeElement)) document.activeElement.blur();
  }

  function submit() {
    // Validate the fields, but create from the exact staged mm values so unit
    // conversion rounding cannot nudge a preset size.
    if (!readFields()) return;
    close();
    onCreate({ ...values }, {
      mainPanel: mainPanelInput ? mainPanelInput.checked : true,
      rack: selectedRack,
    });
  }

  function open() {
    syncUnitUi();
    if (mainPanelInput) mainPanelInput.checked = true; // new project: the panel is the main panel
    modal.classList.add('show');
    fields.w.focus();
    fields.w.select();
  }

  // Mirrors the Settings window's live updates: unit and grid changes persist
  // immediately, even if the panel creation is then cancelled.
  function syncUnitUi() {
    unitsSelect.value = getUnit(settings);
    Object.entries(fields).forEach(([key, input]) => {
      input.step = 'any';
      input.min = display(MIN_MM);
      input.max = display(MAX_MM);
      units[key].textContent = getUnit(settings);
    });
    presetRoot.querySelectorAll('button').forEach((button) => {
      const preset = PRESETS[Number(button.dataset.preset)];
      const label = sizeLabel(preset);
      button.querySelector('.preset-size').textContent = label;
      button.title = `${preset.name} panel: ${label}`;
    });
    gridFields.gridWidth.value = display(settings.gridWidth);
    gridFields.gridLength.value = display(settings.gridLength);
    Object.values(gridUnits).forEach((label) => {
      label.textContent = getUnit(settings);
    });
    gridFields.gridWidth.min = display(1);
    gridFields.gridLength.min = display(1);
    gridFields.gridWidth.step = 'any';
    gridFields.gridLength.step = 'any';
    syncFields();
  }

  function commitGrid(key, input) {
    const shown = parseFloat(input.value);
    const mm = Math.max(1, Math.round(toMm(Number.isFinite(shown) ? shown : 0, settings)));
    onSettingsChange?.({ [key]: mm });
    // Switching unit families can auto-resize the grid, so re-read the settings.
    syncUnitUi();
  }

  // Rack presets grow the work grid (never shrink it) so the panel fits with
  // room around it. Generic presets leave the work area untouched.
  function fitGridToPreset(preset) {
    const changes = gridFitForPreset(preset, settings);
    if (Object.keys(changes).length) onSettingsChange?.(changes);
  }

  let presetIndex = 0;
  PRESET_GROUPS.forEach((group) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'panel-preset-group';

    const groupLabel = document.createElement('span');
    groupLabel.className = 'panel-preset-group-label';
    groupLabel.textContent = group.label;

    // Groups marked `collapsed` (the rack templates) start folded up so the
    // dialog stays compact; clicking or keyboard-activating the label
    // toggles the group.
    if (group.collapsed === true) {
      wrapper.classList.add('collapsed');
      groupLabel.classList.add('collapsible');
      groupLabel.setAttribute('role', 'button');
      groupLabel.setAttribute('tabindex', '0');
      groupLabel.setAttribute('aria-expanded', 'false');
      const toggle = () => {
        const open = !wrapper.classList.toggle('collapsed');
        groupLabel.setAttribute('aria-expanded', String(open));
      };
      groupLabel.addEventListener('click', toggle);
      groupLabel.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggle();
        }
      });
    }

    const grid = document.createElement('div');
    grid.className = group.columns === 3 ? 'panel-presets panel-presets-3' : 'panel-presets';

    group.presets.forEach((preset) => {
      const index = presetIndex;
      presetIndex += 1;

      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.preset = String(index);

      const name = document.createElement('span');
      name.className = 'preset-name';
      name.textContent = preset.name;
      const size = document.createElement('span');
      size.className = 'preset-size';
      button.append(name, size);

      button.addEventListener('click', () => {
        values = { w: preset.w, h: preset.h, d: preset.d };
        selectedRack = group.rack === true;
        if (group.fitGrid) fitGridToPreset(preset);
        syncUnitUi();
      });
      grid.appendChild(button);
    });

    wrapper.append(groupLabel, grid);
    presetRoot.appendChild(wrapper);
  });

  Object.values(fields).forEach((input) => {
    input.addEventListener('input', onFieldInput);
    // Commit the clamped value into the field once editing settles.
    input.addEventListener('change', () => {
      if (readFields()) syncFields();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submit();
      }
    });
  });

  unitsSelect.addEventListener('change', () => {
    onSettingsChange?.({ units: unitsSelect.value });
    syncUnitUi();
  });

  Object.entries(gridFields).forEach(([key, input]) => {
    input.addEventListener('change', () => commitGrid(key, input));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
      }
    });
  });

  confirmBtn.addEventListener('click', submit);
  cancelBtn.addEventListener('click', close);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) close();
  });
  // Runs after Escape reaches the focused control, then keeps scene shortcuts
  // (deselect, tool keys…) from firing behind the dialog.
  modal.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
    event.stopPropagation();
  });

  return { open, close };
}
