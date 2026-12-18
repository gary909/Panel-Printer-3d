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
      preload: {
        input: 'electron/preload.js',
        vite: {
          build: {
            rolldownOptions: {
              output: {
                // Sandboxed preload scripts must be CommonJS; pin the .cjs
                // extension even though package.json sets "type": "module".
                format: 'cjs',
                entryFileNames: '[name].cjs',
              },
            },
          },
        },
      },
    }),
  ],
});
