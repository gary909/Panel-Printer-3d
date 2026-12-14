// The Digital Sunset Studios splash: a CSS 3D cube that spins while the app
// boots. Mirrors the intro used across the Digital Sunset Studios editors.
const SPLASH_MS = 1600;
const FADE_MS = 450;
const REDUCED_MS = 400;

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

  return new Promise((resolve) => {
    setTimeout(() => {
      splash.classList.add('hide');
      // Start fading the launcher in underneath while the splash fades out.
      resolve();
      setTimeout(() => {
        splash.remove();
      }, fade);
    }, hold);
  });
}