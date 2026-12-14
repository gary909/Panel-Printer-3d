import { defineConfig } from 'vite';
import electron from 'vite-plugin-electron/simple';

// Relative base keeps asset URLs working both under a GitHub Pages subpath and
// when the built renderer is loaded from disk by Electron (file://).
export default defineConfig({
  base: './',
  plugins: [
    electron({
      main: {
        entry: 'electron/main.js',
      },
    }),
  ],
});
