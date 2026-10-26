import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

// src/paths.ts and dist/paths.js both sit one level below the project root
export const PROJECT_ROOT = resolve(import.meta.dirname, '..');
export const VIEWS_DIR = join(PROJECT_ROOT, 'views');
export const PUBLIC_DIR = join(PROJECT_ROOT, 'public');
export const LOCALES_DIR = join(PROJECT_ROOT, 'locales');

const require = createRequire(import.meta.url);

/** Vendored frontend libraries, served from node_modules (no CDN, the LAN may be offline). */
export const VENDOR_DIRS = {
  // bootstrap/dist/js/bootstrap.js → bootstrap/dist
  bootstrap: resolve(dirname(require.resolve('bootstrap')), '..'),
  // uplot/dist/uPlot.cjs.js → uplot/dist
  uplot: dirname(require.resolve('uplot')),
} as const;
