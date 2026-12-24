import { defineConfig } from 'vite';
import electron from 'vite-plugin-electron/simple';

// Content-Security-Policy injected into index.html for both modes. Electron
// warns (in dev) when the renderer has no CSP, and the policy keeps the app
// (which also loads from file:// when packaged) restricted to its own bundled
// assets. Everything the app needs is same-origin: the CSG worker, typeface
// JSON and project previews. Dev additionally needs a websocket for Vite HMR
// and inline styles for its injected CSS. 'wasm-unsafe-eval' permits the
// meshoptimizer WebAssembly used by the exporter's decimation without
// allowing JavaScript eval.
const CSP_DEV = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' ws:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');
const CSP_BUILD = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function contentSecurityPolicy() {
  let isDev = false;
  return {
    name: 'inject-csp',
    configResolved(config) {
      isDev = config.command === 'serve';
    },
    transformIndexHtml(html) {
      return {
        html,
        tags: [
          {
            tag: 'meta',
            attrs: { 'http-equiv': 'Content-Security-Policy', content: isDev ? CSP_DEV : CSP_BUILD },
            injectTo: 'head-prepend',
          },
        ],
      };
    },
  };
}

// Relative base keeps asset URLs working both under a GitHub Pages subpath and
// when the built renderer is loaded from disk by Electron (file://).
export default defineConfig({
  base: './',
  // Long-lived vendor chunks: three and the CSG stack change only on dependency
  // upgrades, so web deployments keep serving them from cache while the app
  // chunk re-downloads on every release.
  build: {
    rolldownOptions: {
      output: {
        advancedChunks: {
          groups: [
            // SimplifyModifier statically pulls in the meshoptimizer WASM and is
            // itself only dynamically imported on first decimation (exporter.js).
            // Matching it first (higher priority) keeps it out of vendor-three,
            // which is loaded at startup.
            {
              name: 'vendor-simplify',
              test: /node_modules[\\/]three[\\/]examples[\\/]jsm[\\/](modifiers[\\/]SimplifyModifier|libs[\\/]meshopt_simplifier)/,
              priority: 10,
            },
            { name: 'vendor-csg', test: /node_modules[\\/](three-bvh-csg|three-mesh-bvh)[\\/]/ },
            { name: 'vendor-three', test: /node_modules[\\/]three[\\/]/ },
          ],
        },
      },
    },
  },
  plugins: [
    contentSecurityPolicy(),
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
