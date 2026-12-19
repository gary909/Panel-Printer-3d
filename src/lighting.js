// Shared lighting presets and bounds used by the scene, Settings dialog and
// native Electron menu. All values are multipliers applied on top of the
// renderer's default ACES tone mapping.
export const LIGHTING_DEFAULTS = Object.freeze({
  lightingPreset: 'studio',
  lightingBrightness: 1,
  lightDirection: 40,
});

export const LIGHTING_BRIGHTNESS_MIN = 0.7;
export const LIGHTING_BRIGHTNESS_MAX = 1.3;
export const LIGHTING_BRIGHTNESS_STEP = 0.1;
export const LIGHT_DIRECTION_STEP = 15;

export const LIGHTING_PRESETS = Object.freeze({
  studio: { label: 'Studio', hemi: 1.0, sun: 1.6, environment: 1.0, shadow: 1.0 },
  soft: { label: 'Soft', hemi: 1.35, sun: 0.85, environment: 1.2, shadow: 0.7 },
  bright: { label: 'Bright', hemi: 1.4, sun: 1.45, environment: 1.3, shadow: 0.9 },
  dramatic: { label: 'Dramatic', hemi: 0.55, sun: 2.35, environment: 0.75, shadow: 1.25 },
  flat: { label: 'Flat', hemi: 1.45, sun: 0.35, environment: 1.2, shadow: 0.35 },
});

export const LIGHTING_PRESET_OPTIONS = Object.freeze(
  Object.entries(LIGHTING_PRESETS).map(([value, preset]) => ({ value, label: preset.label }))
);

export function clampLightingBrightness(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return LIGHTING_DEFAULTS.lightingBrightness;
  const clamped = Math.min(LIGHTING_BRIGHTNESS_MAX, Math.max(LIGHTING_BRIGHTNESS_MIN, number));
  return Math.round(clamped * 100) / 100;
}

export function stepLightingBrightness(value, delta) {
  return clampLightingBrightness(Number(value) + Number(delta));
}

export function normalizeLightDirection(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return LIGHTING_DEFAULTS.lightDirection;
  return Math.min(360, Math.max(0, Math.round(number)));
}

export function rotateLightDirection(value, delta) {
  const current = normalizeLightDirection(value);
  return ((Math.round(current + Number(delta)) % 360) + 360) % 360;
}

export function normalizeLightingSettings(source = {}) {
  const preset = LIGHTING_PRESETS[source.lightingPreset]
    ? source.lightingPreset
    : LIGHTING_DEFAULTS.lightingPreset;
  return {
    lightingPreset: preset,
    lightingBrightness: clampLightingBrightness(source.lightingBrightness),
    lightDirection: normalizeLightDirection(source.lightDirection),
  };
}
