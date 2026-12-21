import { DEFAULT_SETTINGS, fromMm, getUnit, toMm } from './settings.js';
import {
  LIGHTING_DEFAULTS,
  LIGHTING_PRESET_OPTIONS,
  normalizeLightingSettings,
} from './lighting.js';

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
