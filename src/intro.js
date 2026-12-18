// The Digital Sunset Studios splash: a CSS 3D cube that spins while the app
// boots. Mirrors the intro used across the Digital Sunset Studios editors.
const SPLASH_MS = 1600;
const FADE_MS = 450;
const REDUCED_MS = 400;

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
  if (!splash) return Promise.resolve();

  // `?nointro` (used for screenshots/dev) skips straight to the launcher.
  if (instant) {
    splash.remove();
    return Promise.resolve();
  }

  const reduce =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hold = reduce ? REDUCED_MS : SPLASH_MS;
  const fade = reduce ? 0 : FADE_MS;

  // Bottom-of-box status ticker: one white line at a time, each flashing in.
  const statusLine = splash.querySelector('#splash-status-line');
  let statusTimer = null;
  let statusIndex = 0;
  const showStatus = (text, flash) => {
    if (!statusLine) return;
    statusLine.textContent = text;
    if (!flash) {
      statusLine.classList.remove('flash');
      return;
    }
    statusLine.classList.remove('flash');
    void statusLine.offsetWidth;
    statusLine.classList.add('flash');
  };

  if (statusLine) {
    if (reduce) {
      showStatus('Loading…', false);
    } else {
      showStatus(STATUS_LINES[0], true);
      const step = Math.max(180, Math.floor(hold / STATUS_LINES.length));
      statusTimer = setInterval(() => {
        statusIndex += 1;
        if (statusIndex >= STATUS_LINES.length) {
          clearInterval(statusTimer);
          statusTimer = null;
          return;
        }
        showStatus(STATUS_LINES[statusIndex], true);
      }, step);
    }
  }

  return new Promise((resolve) => {
    setTimeout(() => {
      if (statusTimer) {
        clearInterval(statusTimer);
        statusTimer = null;
      }
      splash.classList.add('hide');
      // Start fading the launcher in underneath while the splash fades out.
      resolve();
      setTimeout(() => {
        splash.remove();
      }, fade);
    }, hold);
  });
}