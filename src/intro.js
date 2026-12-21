// The Digital Sunset Studios splash: a CSS 3D cube that spins while the app
// boots. Mirrors the intro used across the Digital Sunset Studios editors.
const SPLASH_MS = 1600;
const FADE_MS = 450;
const REDUCED_MS = 400;
const COMPLETE_HOLD_MS = 120;

const STATUS_LINES = [
  'Starting up…',
  'Loading settings…',
  'Building 3D workspace…',
  'Preparing work grid…',
  'Loading project library…',
  'Ready',
];

export function playIntro({ instant = false } = {}) {
  const splash = document.getElementById('splash');
  if (!splash) return Promise.resolve(0);

  // `?nointro` (used for screenshots/dev) skips straight to the launcher.
  if (instant) {
    splash.remove();
    return Promise.resolve(0);
  }

  const reduce =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hold = reduce ? REDUCED_MS : SPLASH_MS;
  const fade = reduce ? 0 : FADE_MS;

  // Fill the loading bar fully, then hold it briefly before dismissing.
  const fillMs = Math.max(120, hold - COMPLETE_HOLD_MS);
  splash.style.setProperty("--splash-fill", `${fillMs}ms`);

  // Bottom-of-box status ticker: one line at a time, swapped instantly.
  // The stream always runs, even when reduced motion shortens the splash hold.
  const statusLine = splash.querySelector('#splash-status-line');
  let statusTimer = null;
  let statusIndex = 0;
  const showStatus = (text) => {
    if (statusLine) statusLine.textContent = text;
  };

  if (statusLine) {
    showStatus(STATUS_LINES[0]);
    const step = Math.max(40, Math.floor(hold / STATUS_LINES.length));
    statusTimer = setInterval(() => {
      statusIndex += 1;
      if (statusIndex >= STATUS_LINES.length) {
        clearInterval(statusTimer);
        statusTimer = null;
        return;
      }
      showStatus(STATUS_LINES[statusIndex]);
    }, step);
  }

  return new Promise((resolve) => {
    setTimeout(() => {
      if (statusTimer) {
        clearInterval(statusTimer);
        statusTimer = null;
      }
      splash.classList.add('hide');
      // Start fading the launcher in underneath while the splash fades out.
      resolve(fade);
      setTimeout(() => {
        splash.remove();
      }, fade);
    }, hold);
  });
}