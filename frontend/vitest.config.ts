import { defineConfig } from 'vitest/config';
import { legacyTableConfigMapPlugin } from './vite/legacyTableConfigMap.ts';

/*
 * The in-repo plugins sit beside frontend/ (../plugins, ../private/plugins),
 * so a bare import in a plugin's test walks up past this package to the repo
 * root's node_modules — the React client's yarn install, with its own graphql
 * and no solid-js. Deduping resolves these from frontend/ instead: one Solid
 * runtime for the plugin and the SDK it calls (two copies don't track each
 * other's signals), and the same graphql the app is built with, whether or
 * not the root happens to be installed.
 */
export const PLUGIN_SHARED_DEPS = ['solid-js', 'graphql'];

// Run west of UTC unless told otherwise. A date bug that reads a calendar day
// as UTC midnight shows the day BEFORE west of Greenwich and nothing at all
// east of it, so a suite run in New Zealand or Timor-Leste would pass with the
// bug in place (#1500). Set here, before the test workers start, so they all
// inherit it; a `TZ` already in the environment wins. East of UTC the same
// mistakes show differently (a day saved as the UTC day of local midnight lands
// on the day before), so after changing date code also run
// `TZ=Pacific/Auckland pnpm test`. An empty `TZ` counts as unset: Node reads
// it as UTC.
process.env.TZ ||= 'America/Los_Angeles';

// Unit tests (intl, codegen helpers) run in node. The deterministic e2e
// suites that need the real backend live under e2e/ (Playwright, not vitest).
export default defineConfig({
  // Mirrors vite.config.ts, so tests import virtual:legacy-table-config-map as
  // the app does.
  plugins: [legacyTableConfigMapPlugin()],
  // Mirror vite.config.ts's APP_VERSION define so a test can import a module
  // that renders it without a ReferenceError. LANG_VERSION is deliberately NOT
  // defined here: dictionaryCache.test.ts stubs it per-test (vi.stubGlobal),
  // which a transform-time define would silence.
  define: {
    APP_VERSION: JSON.stringify('0.0.0-test'),
  },
  // "@/x" → src/x — mirrors vite.config.ts / tsconfig.app.json "paths".
  // "@openmsupply/plugin-sdk" mirrors vite.config.ts / tsconfig.plugins.json,
  // so an in-repo plugin's own unit tests resolve the SDK the same way its
  // build does.
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
      '@openmsupply/plugin-sdk': new URL(
        './src/plugin-sdk/index.ts',
        import.meta.url
      ).pathname,
    },
    // Resolve solid-js (and solid-consuming deps) to the CLIENT build — the
    // one that ships — not the node-default server build, whose createResource
    // refuses to run outside a hydration context. Without this, no test can
    // construct a resource (storeScopedResource.test.ts), and solid-js and
    // @tanstack/solid-table resolve as two disconnected instances (the
    // limitation renderTemplate.test.tsx documents).
    conditions: ['browser'],
    dedupe: PLUGIN_SHARED_DEPS,
  },
  test: {
    // The in-repo country plugins are covered too — co-locating them buys
    // nothing if CI doesn't run their tests.
    include: [
      'src/**/*.test.ts',
      'vite/**/*.test.ts',
      // The e2e scripts' own tests: the nightly workflow's helpers
      // (nightly-lib.mjs) and e2e:affected (affected.mjs).
      'scripts/**/*.test.mjs',
      // The e2e harness's own helpers (the request recorder). Playwright
      // only reads e2e/specs, so these never run as e2e tests.
      'e2e/helpers/**/*.test.ts',
      '../plugins/*/src/**/*.test.ts',
      '../private/plugins/*/src/**/*.test.ts',
      // A form plugin's own tests sit beside its document types under
      // `forms/`, which the `src` glob above does not reach.
      '../plugins/examples/*/forms/**/*.test.ts',
      '../plugins/*/forms/**/*.test.ts',
      '../private/plugins/*/forms/**/*.test.ts',
      // A plugin's data repairs, plain Node scripts beside the plugin.
      '../plugins/*/repair/**/*.test.mjs',
      '../private/plugins/*/repair/**/*.test.mjs',
      // cook_islands' backend half and shared domain core, named rather than
      // globbed: civ's backend tests are jest-style and import `@common/*`,
      // so they would fail the run on sight. `shared/` sits OUTSIDE the
      // `plugins/*/src` globs — leaving it out silently skips the whole
      // domain-core suite, which is exactly what happened when it moved.
      '../private/plugins/cook_islands/backend/src/**/*.test.ts',
      '../private/plugins/cook_islands/shared/**/*.test.ts',
    ],
    environment: 'node',
    // Every language's CLDR data, so a test can setLocale and format.
    setupFiles: ['src/intl/cldr.setup.ts'],
  },
});
