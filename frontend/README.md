# open-mSupply front end (`frontend/`)

A [SolidJS](https://www.solidjs.com/) frontend for [open mSupply](https://msupply.foundation/open-msupply/),
built with Vite and typed end-to-end via GraphQL codegen. It talks to the
open-mSupply Rust backend over GraphQL, and ships to Android as a Capacitor app.

## Prerequisites

- **Node.js 24** — pinned in [`.nvmrc`](.nvmrc), so `nvm use` (or `fnm use`)
  picks the right version. Anything matching Vite's `^20.19.0 || >=22.12.0`
  builds, but 24 is what the project is developed and tested on.
- **pnpm 10** — the exact version is pinned in `package.json`
  (`packageManager`), so the easiest path is `corepack enable` and letting
  Corepack pick it up
- **A running open-mSupply backend** on `http://localhost:8000` — the dev
  server proxies all GraphQL requests to it, so the app won't get past login
  without one

## Getting started

```sh
pnpm install
pnpm dev
```

The app is served at <http://localhost:3005>. `pnpm dev` runs Vite plus a
watcher that regenerates type definitions for CSS modules (`*.module.css.d.ts`).

The dev server proxies `/graphql` and `/custom-translations` to the backend.
Two environment variables override the defaults (see `vite.config.ts`):

| Variable               | Default                 | Purpose              |
| ---------------------- | ----------------------- | -------------------- |
| `DEV_SERVER_PORT`      | `3005`                  | Vite dev server port |
| `GRAPHQL_PROXY_TARGET` | `http://localhost:8000` | Backend to proxy to  |

## Scripts

| Command                 | What it does                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------ |
| `pnpm dev`              | Dev server with hot reload + CSS-module type watcher                                 |
| `pnpm build`            | Production build (CSS types → `tsc -b` → `vite build`)                               |
| `pnpm preview`          | Serve the production build locally                                                   |
| `pnpm check`            | Full static check: CSS types, TypeScript, stylelint, theme-token and page-CSS checks |
| `pnpm lint`             | ESLint (`lint:fix` to auto-fix)                                                      |
| `pnpm format`           | Prettier write (`format:check` to verify only)                                       |
| `pnpm test`             | Vitest                                                                               |
| `pnpm codegen`          | Regenerate GraphQL types from the pinned schema — fast, no Rust needed (see below)   |
| `pnpm generate`         | Refresh the pinned schema from `server/`, then run codegen (needs cargo — see below) |
| `pnpm translate-locale` | Draft-translate the English catalogs into another locale (see below)                 |
| `pnpm dev-android`      | One-command Android dev loop (see below)                                             |
| `pnpm build-android`    | Build the Android APK                                                                |
| `pnpm electron`         | Build, then open the desktop (Electron) shell on this machine (see below)            |
| `pnpm electron:package` | Build, then package the desktop shell as a distributable app                         |

Before committing, `pnpm check`, `pnpm lint`, `pnpm format:check`, and
`pnpm test` should all pass.

## GraphQL codegen

Types are generated from the **pinned** schema at [`server/schema.graphql`](../server/schema.graphql),
not from a running server — so the same tree generates the same types on every
machine and in CI. Codegen writes a co-located `<name>.generated.ts` next to
every `.graphql` file under `src/` and the plugin trees. The generated files
and the pin are both committed and neither is ever hand-edited; CI fails if
either drifts, so commit regenerated output alongside the change that caused it.

### Which command to run

**Changed a `.graphql` document and nothing on the server?** `pnpm codegen`.
It reads the committed pin, takes about a second, and needs no Rust toolchain
and no running backend. This is the common case — a new query, an added field
on an existing one — and it stays fast precisely because it doesn't rebuild
anything.

**Changed the server's schema, or pulled someone else's change to it?**
`pnpm generate`. That refreshes the pin from `server/` with the backend's own
exporter and then runs codegen, mirroring `yarn generate` in `client/`:

```sh
pnpm generate   # ≈ cargo export-graphql-schema → server/schema.graphql, then pnpm codegen
```

The export builds the schema from the Rust types, so it needs cargo but no
database and no running server. It is slower only because it compiles the
server.

If you're unsure, `pnpm generate` is always correct — `pnpm codegen` is the
shortcut for when you know the schema hasn't moved. When you get it wrong CI
tells you: the frontend workflow fails if the generated types don't match the
pin, and the schema workflow fails if the pin doesn't match the server.

### Working against an unreleased backend change

To try a query against a backend whose schema hasn't reached the pin yet, set
`SCHEMA_URL` to introspect a running server instead
(`SCHEMA_URL=http://localhost:8000/graphql pnpm codegen`). That is a local
check only — what it generates must not be committed, because the committed
types belong to the pin. Once the server change lands, `pnpm generate` is what
makes it official.

## Draft translations

New locale keys go into `src/intl/locales/en/` only — translating them is a
separate pass, owned by the translation team. To bootstrap a **new** language,
or to temporarily paper over gaps in an existing one, machine-translate the
English catalogs:

```sh
pnpm translate-locale fr-CA          # insert: only fills keys the target lacks
pnpm translate-locale fr-CA update   # update: re-translates every key
```

It walks every `*.json` under `locales/en/`, masks `{{tokens}}` so they survive
the round trip, and writes `locales/<code>/`. It asks for confirmation first
and needs a TTY. Output is a **draft**: it can't pick plural categories (the
English `_one`/`_other` forms are copied as-is) and must never overwrite
reviewed translations — that's what `insert` mode protects.

A brand-new catalog also has to be registered in `src/intl/locales.ts`
(`SUPPORTED_LOCALES` + `LOCALE_META`), or the app won't offer it and
`locales.test.ts` fails; the script reminds you when it's missing.

## Android

The Android app is a Capacitor wrapper around the same frontend. You'll need
the Android SDK (`adb` on PATH) and a JDK for Gradle.

```sh
pnpm dev-android    # dev loop: vite + debug APK + USB tunnels + hot reload
```

`scripts/dev-android.sh` documents the details (device selection, port
tunnelling); background and design live in `kdd/android/`.

## Desktop (Electron)

The desktop app is an Electron shell ([`desktop/`](desktop/)) that shows the
server discovery page and nothing else of its own. Once you choose a server,
the window loads whatever UI **that server** serves. So to test this frontend
in Electron, run a local debug server that serves your build of it.

1. **Build the frontend** into `frontend/dist`:

   ```sh
   pnpm build
   ```

   For the old UI at `/old-ui/` as well, run `yarn build:old-ui` in `client/`.

2. **Start a debug server** from `server/` (port 8000):

   ```sh
   cargo run
   ```

3. **Open the shell**:

   ```sh
   pnpm electron                # client mode: discovery lists the local server
   pnpm electron --standalone   # standalone: goes straight to the local server
   ```

   A debug server turns discovery on by default, so it is listed. You can also
   enter it by hand.

To see a frontend change, run `pnpm build` again and reload the window. The
server reads `frontend/dist` from disk on every request, so it needs no
restart.

### Which frontend a debug server serves

From [`server/server/src/serve_frontend.rs`](../server/server/src/serve_frontend.rs):

- If `server.frontend_dir` exists, it is served. It defaults to `frontend`,
  read from the directory you **launch the server in**, so a `server/frontend`
  folder left over from the old copy-it-in workflow hides your build. Delete it.
- Otherwise a debug build serves `frontend/dist` and
  `client/packages/host/dist` from the checkout it was **compiled in**. The
  path is fixed at compile time, so a server binary built in another worktree
  serves that worktree's build, wherever you run it from.
- A release build has no fallback and serves no UI without `frontend_dir`.

If the window shows an older UI than you expect, check those three things,
then check that `pnpm build` finished: it runs `tsc -b` before `vite build`,
so a type error leaves the previous `dist/` in place.

### The discovery page on its own

`pnpm dev` serves `/discovery.html` with a mocked host, so you can work on the
page without Electron or a server. Add `?mock=none` for the not-found outcome
or `?mock=fail` for failed choices. See
[`src/discovery/README.md`](src/discovery/README.md) for the other flags.

## Where the docs live

- [`spec/`](../spec/README.md) — what the app must do (source of truth)
- [`spec/PROGRESS.md`](../spec/PROGRESS.md) — how far each vertical has come through the
  spec → cases → build → e2e → exploratory pipeline
- [`kdd/`](kdd/README.md) — key design decisions: why the code is shaped the
  way it is
- [`src/ui/CLAUDE.md`](src/ui/CLAUDE.md) — the component library, styling
  rules, and the dev-only showcase
- [`CLAUDE.md`](CLAUDE.md) — working guidelines and project priorities
