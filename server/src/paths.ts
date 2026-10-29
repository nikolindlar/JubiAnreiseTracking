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
  // bootstrap/dist/css/bootstrap.min.css → bootstrap/dist (an explicitly exported subpath, unlike the
  // package's main entry, whose own directory depth changed between bootstrap 5 and 6)
  bootstrap: dirname(dirname(require.resolve('bootstrap/dist/css/bootstrap.min.css'))),
  // bootstrap-icons/font/bootstrap-icons.min.css → bootstrap-icons/font (CSS plus its fonts/ directory)
  bootstrapIcons: dirname(require.resolve('bootstrap-icons/font/bootstrap-icons.min.css')),
  // uplot/dist/uPlot.cjs.js → uplot/dist
  uplot: dirname(require.resolve('uplot')),
} as const;
