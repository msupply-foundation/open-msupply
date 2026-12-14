export const GRAPHQL_URL = '/graphql';
export const GRAPHQL_WS_PATH = '/graphql/ws';

// Generated report files (spec/reports "The generated file"): fetched as
// GET /files?id=<fileId> on the API origin — not a GraphQL operation. Proxied
// to the backend in dev (see the dev server proxy in vite.config.ts).
export const FILES_URL = '/files';

/** A stored file's download address under FILES_URL. */
export const fileUrl = (fileId: string) =>
  `${FILES_URL}?id=${encodeURIComponent(fileId)}`;

// Sync-file store: per-record document attachments (an inbound shipment's
// documents, etc.) live behind a REST endpoint, not GraphQL —
// POST   /sync_files/<tableName>/<recordId>          (multipart, field
// "files") GET    /sync_files/<tableName>/<recordId>/<fileId> (download) DELETE
// /sync_files/<tableName>/<recordId>/<fileId> Proxied to the backend in dev
// (see vite.config.ts). Mirrors the reference app's Environment.SYNC_FILES_URL.
export const SYNC_FILES_URL = '/sync_files';

// Custom (server-supplied) translations. The server returns a flat key→value
// map for the requested language, overriding the bundled catalog. Proxied to
// the backend in dev (see the dev server proxy in vite.config.ts).
export const CUSTOM_TRANSLATIONS_URL = '/custom-translations';

// Prescription dispensing labels (spec/prescriptions § label printing): the
// server prints via a REST endpoint, not GraphQL — POST a JSON array of label
// payloads. Proxied to the backend in dev (see vite.config.ts).
export const PRINT_LABEL_PRESCRIPTION_URL = '/print/label-prescription';

// Cold chain asset labels (spec/cold-chain-equipment § S2 Print asset label):
// the same REST shape, POSTing one label's payload. The route is named for the
// QR code it once printed; the label now carries a DataMatrix.
export const PRINT_LABEL_ASSET_URL = '/print/label-qr';

// Support tools (spec/settings/contract.md § Support) — REST, not GraphQL.
// GET /support/database vacuums the server database in place, then streams
// the file (session-cookie auth, SERVER_ADMIN checked in the handler).
// Proxied to the backend in dev (see vite.config.ts).
export const SUPPORT_DATABASE_URL = '/support/database';

// GET /support/log/{name} streams one server log file whole, as it is on disk
// (a rotated .gz stays compressed). Same auth as the database download. The
// viewer's GraphQL query only carries the end of a file; this is the full one.
export const supportLogUrl = (fileName: string) =>
  `/support/log/${encodeURIComponent(fileName)}`;

// Fridge-sensor (Berlinger fridge-tag / Q-tag) log import
// (spec/cold-chain-monitoring/contract.md § importing a fridge-sensor file) —
// REST, not GraphQL: POST multipart (field "files") with `?store-id=<id>`,
// session-cookie auth, answering the import's counts as JSON. Proxied to the
// backend in dev (see vite.config.ts).
export const FRIDGE_TAG_URL = '/fridge-tag';

// Label-printer connection test (spec/settings/contract.md § Devices — label
// printer): POST with no body, expects { is_valid: boolean } (500 + text on
// failure). The server probes the STORED printer settings, not anything the
// client sends — route confirmed in server source
// (server/server/src/print/mod.rs → test_printer).
export const PRINT_LABEL_TEST_URL = '/print/label-test';

// Staged upload (spec/plugin-management/contract.md § file upload,
// spec/manage-reports/contract.md § installing): POST multipart (part
// "files") → `{ "file-id" }` (hyphenated — the Rust struct is kebab-cased),
// which a later GraphQL call consumes. Shared, through api/postFiles.ts's
// `uploadFile`, by the plugin install, the report-bundle install and the
// central data import, so a change here reaches all three. Session auth only, no
// permission, and it answers HTTP 401 when not signed in. The server's form
// caps the body at 50 MB. Proxied to the backend in dev (see vite.config.ts).
export const UPLOAD_URL = '/upload';

// Installed frontend-plugin bundles (spec/plugins/contract.md § discovery &
// loading): the server serves each at `<this>/{path}`, where `path` is what
// the discovery query reports, used verbatim. It is keyed on the plugin ROW
// id rather than its code, because a server can hold a bundle of one code per
// host and their entry files commonly share a name. Immutable-cached, so the
// content hash rides as a `?v=` token (src/plugins/bundleUrl.ts). Proxied to
// the backend in dev AND in preview (see vite.config.ts) — the plugin
// production path is exercised against a real server.
export const FRONTEND_PLUGINS_URL = '/frontend_plugins';

export const DEFAULT_SYNC_INTERVAL_SECONDS = 300;
// The current app's status-poll cadence (spec/sync-modal contract: ~2 s
// while the surface is open and the live channel is down).
export const SYNC_POLL_INTERVAL_MS = 2000;
// The chrome sync indicator's slow cadence (spec/chrome § sync indicator):
// the minutely staleness re-evaluation, doubling as its fallback-poll interval
// while the live channel is down. The modal owns the fast poll while open.
export const SYNC_INDICATOR_REFRESH_MS = 60_000;
// The live channel's heartbeat (spec/sync-modal contract § Subscription wire
// semantics): the client pings the subscription socket on this cadence, and
// at once when the page becomes visible again, and treats a pong that has not
// arrived within the timeout as a dead channel. The server only ever pushes,
// so without the client writing, a socket whose far end has gone — Android
// drops the embedded server's end of the loopback socket while the device
// dozes, and the WebView never sees the close — reads as open forever.
export const SUBSCRIPTION_PING_INTERVAL_MS = 15_000;
export const SUBSCRIPTION_PONG_TIMEOUT_MS = 10_000;
// While a manual sync is armed, the status is also polled on this cadence, so
// a run whose frames never reach the client still releases the Sync-now busy
// state instead of holding it until the next run.
export const SYNC_TRIGGER_BACKSTOP_POLL_MS = 10_000;
// Sync now pressed before the session's first status waits for it (to know
// whether sync is paused, and which run is current) — but no longer than this,
// so a status that can't be read doesn't hold "Syncing…" up with nothing sent.
export const SYNC_NOW_STATUS_WAIT_MS = 10_000;
// The initialisation screen's silent wait for the central server to prepare a
// fresh site (spec/startup/rules.md § Initialisation, D99, issue #504): after
// the user's own submit returns the one transient error, the submit is
// repeated on this cadence, this many more times (~1 min in all), before the
// error is shown.
export const INITIALISE_RETRY_INTERVAL_MS = 5000;
export const INITIALISE_RETRY_ATTEMPTS = 12;
export const ACTIVITY_CHECK_INTERVAL_MS = 1000;
