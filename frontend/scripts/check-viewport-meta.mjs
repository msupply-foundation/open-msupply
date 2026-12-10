/*
 * Viewport meta check (spec/ui-standards/inputs.md § Keyboard & value
 * domain: with the soft keyboard up, the page fits in the space above it).
 *
 * In Chrome on Android the keyboard overlays the page unless the viewport
 * meta asks for `interactive-widget=resizes-content`; then a full-screen
 * dialog's actions sit under the keyboard. The Android app's WebView shrinks
 * itself, so only a browser shows the loss, and no e2e run raises a soft
 * keyboard to catch it. This script fails when the setting is gone from
 * index.html. Exit code 1 with a report on failure. Run via `npm run check`.
 */
import { readFileSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8');
const meta = html.match(/<meta\s+name="viewport"\s+content="([^"]*)"/);

if (!meta) {
  console.error('index.html: no <meta name="viewport" content="…"> found');
  process.exit(1);
}
if (!/\binteractive-widget=resizes-content\b/.test(meta[1])) {
  console.error(
    `index.html: the viewport meta is "${meta[1]}". It must keep ` +
      '"interactive-widget=resizes-content", or in Chrome on Android the ' +
      'soft keyboard covers the page and a full-screen dialog’s actions.'
  );
  process.exit(1);
}
console.log('Viewport meta: interactive-widget=resizes-content ✓');
