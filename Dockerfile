# syntax=docker/dockerfile:1
#
# Everything is built here. Previously the server binaries and both frontends
# were produced on the host and COPY'd in, which meant the image build and the
# compile were two systems that had to be kept in step and shared no cache. One
# Dockerfile means CD and the tag builds run the identical path, so a develop
# merge genuinely warms the cache the nightly tag needs.
#
# Build one image:  docker build --target postgres -t <tag> .
# BuildKit only runs the stages a target depends on, so --target sqlite never
# compiles the postgres binaries and vice versa.

# Stage graph
# ===========
# BuildKit runs independent branches concurrently and skips every stage the
# chosen --target does not reach - so `--target sqlite` never compiles the
# postgres binaries, and the frontend build overlaps the server compile rather
# than adding to it.
#
# Cross-compilation: the two compile stages are pinned to $BUILDPLATFORM and
# cross-compile to $TARGETARCH, so `--platform linux/arm64` on an amd64 host
# runs rustc natively rather than emulating it. That is where the emulation
# saving is - rustc is the expensive part, and it never runs emulated.
#
# The runtime stages DO take the target platform, so every RUN in them is
# emulated on a cross build: faketime-builder's make, runtime's apt-get, and
# postgres-runtime's postgresql-17 install. That needs binfmt_misc registered on
# the HOST kernel, and a build without it fails at the first foreign-arch RUN
# with "exec format error". docker-image.yaml checks for it before an arm64
# build; see docs/content/github-actions/self-hosted-runners for the host setup.
#
#   [build host arch]     [build host arch]      [target arch]
#     rust:<ver>            node:<ver>            debian:<ver>-slim
#         |                     |                    |
#         v                     v                    v
#    server-base          frontend-build      faketime-builder
#     .---'---.                 |                    |
#     v       v                 |                    v
#  build-   build-              |                 runtime ---------.
#  sqlite  postgres             |                    |             v
#     |       |                 '--------------->  base     postgres-runtime
#     |       |                                    .-'-.           |
#     |       |                                    v    '------.   |
#     '-------|-------------------------------> sqlite         v   v
#             '------------------------------------|------> postgres
#                                                  v           v
#                                                 dev     postgres-dev
#
#   runtime          <- OS packages, libfaketime, Chromium   (no commit files)
#   postgres-runtime <- runtime + postgresql-17 and gosu     (no commit files)
#   base             <- runtime + both frontends, configuration, server/data
#   sqlite           <- base + its binaries                  (default target)
#   postgres         <- postgres-runtime + base's files + its binaries
#   dev variants     <- + node, yarn, client source
#
# The commit's files come last so that every OS layer stays cached between
# builds; the postgres flavour copies them across from `base` rather than
# installing its packages on top of them.
#
# Everything above the runtime stages is discarded; only those are shipped.
#
# The two server-build stages are deliberately separate rather than one stage
# with an ARG: a build arg could disagree with --target and silently ship the
# wrong binary, whereas the DAG makes that unrepresentable.

ARG RUST_VERSION=1.94
# Keep in sync with client/.nvmrc (a FROM cannot read a file).
ARG NODE_VERSION=24
# Runtime base. rust:<ver>-slim is Debian 13, so this tracks it.
ARG DEBIAN_VERSION=trixie
# Cargo profile for the server compile. `release` for anything shipped;
# `debug` (cargo's `dev` profile) skips the optimisation pass, so it compiles
# faster and produces a slower binary, and is not stripped where release sets
# `strip = true`. The size and speed deltas here are UNMEASURED - see the
# `debug` section of docs/content/docker for what is and is not known.
#
# Accepts any profile name in server/Cargo.toml - `debug` and `dev` are both
# spelled the way cargo names the OUTPUT DIRECTORY, because that is the name
# the copy-out below has to agree with.
ARG CARGO_PROFILE=release

# ---------------------------------------------------------------- server build
# --platform=$BUILDPLATFORM pins this stage to the machine doing the building,
# so rustc always runs natively and merely *targets* the other architecture.
# Without it, buildx would run the whole compile under QEMU emulation - which is
# what makes naive multi-arch Docker builds 5-10x slower, and why dockerise
# cross-compiles by hand today. This is that same recipe, expressed in the DAG.
FROM --platform=$BUILDPLATFORM rust:${RUST_VERSION} AS server-base
# Supplied automatically by buildx. BUILDARCH is the host, TARGETARCH the goal;
# equal means a native build and none of the cross plumbing below applies.
ARG TARGETARCH
ARG BUILDARCH
# Full rust image, not -slim: -slim lacks the system libraries this workspace
# needs and rediscovering them one failed build script at a time is expensive.
# Named explicitly so a base change fails here rather than deep in a build.
#   libfontconfig-dev  yeslogic-fontconfig-sys, via headless_chrome
#   libpq-dev          pq-sys, postgres feature
#   cmake              aws-lc-sys builds AWS-LC from source
# sqlite needs nothing: libsqlite3-sys is `bundled`.
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
      libfontconfig-dev libpq-dev cmake pkg-config; \
    if [ "$TARGETARCH" != "$BUILDARCH" ]; then \
      # PKG and GNU differ for x86_64: Debian names the cross compiler
      # gcc-x86-64-linux-gnu (hyphens) while the multiarch dir and binary
      # prefix are x86_64-linux-gnu (underscore). They coincide for aarch64,
      # so only the amd64 target exposes the difference.
      case "$TARGETARCH" in \
        arm64) DEB=arm64; PKG=aarch64-linux-gnu; GNU=aarch64-linux-gnu ;; \
        amd64) DEB=amd64; PKG=x86-64-linux-gnu;  GNU=x86_64-linux-gnu  ;; \
        *) echo "unsupported TARGETARCH: $TARGETARCH" >&2; exit 1 ;; \
      esac; \
      dpkg --add-architecture "$DEB"; \
      apt-get update; \
      # The -sys crates each need their library for the TARGET arch, not the
      # host's: pq-sys links libpq, and fontconfig-sys probes via pkg-config.
      apt-get install -y --no-install-recommends \
        "gcc-${PKG}" "libc6-dev-${DEB}-cross" \
        "libpq-dev:${DEB}" "libfontconfig-dev:${DEB}"; \
    fi; \
    rm -rf /var/lib/apt/lists/*
# Debug builds only: release already has neither. Full debuginfo was most of a
# debug image - 5.8GB on disk against 1GB compressed - and line tables still
# give file:line in panics and backtraces. Incremental compilation is wasted on
# a cache mount every build changes. Also what lets CI's test builds
# (.github/ci/server.Dockerfile, which sets the same) share the debug cache
# mounts: cargo fingerprints both, so a mismatch keeps two copies of every
# crate in the one mount.
ENV CARGO_INCREMENTAL=0 \
    CARGO_PROFILE_DEV_DEBUG=line-tables-only
WORKDIR /src
COPY server server
# Resolved once and sourced by both build stages, so the cross recipe lives in
# exactly one place. Every value is single-quoted, which is load-bearing:
# `TARGET_FLAG=--target x86_64-unknown-linux-gnu` sourced unquoted is an
# assignment PREFIX plus a command, so the shell tries to run the triple and
# the build dies with "command not found" before cargo is ever reached.
#
# Native builds get an empty TARGET_FLAG and cargo's usual target/ path; cross
# builds get --target, which moves the output under target/<triple>/ and needs
# the linker and lib dirs pointed at the target arch. Deliberately NOT passing
# --target on native builds: it would force proc-macros and build scripts to be
# compiled twice.
RUN set -eux; \
    if [ "$TARGETARCH" = "$BUILDARCH" ]; then \
      echo 'TARGET_FLAG=' > /cross.env; \
      echo 'TARGET_SUBDIR=target' >> /cross.env; \
    else \
      case "$TARGETARCH" in \
        arm64) TRIPLE=aarch64-unknown-linux-gnu; GNU=aarch64-linux-gnu ;; \
        amd64) TRIPLE=x86_64-unknown-linux-gnu;  GNU=x86_64-linux-gnu  ;; \
      esac; \
      rustup target add "$TRIPLE"; \
      { \
        echo "TARGET_FLAG='--target $TRIPLE'"; \
        echo "TARGET_SUBDIR=target/$TRIPLE"; \
        echo "CARGO_TARGET_$(echo "$TRIPLE" | tr 'a-z-' 'A-Z_')_LINKER=${GNU}-gcc"; \
        echo "CC_$(echo "$TRIPLE" | tr 'a-z-' 'a-z_')=${GNU}-gcc"; \
        echo "PKG_CONFIG_PATH=/usr/lib/${GNU}/pkgconfig"; \
        echo "PKG_CONFIG_ALLOW_CROSS=1"; \
        echo "PQ_LIB_DIR=/usr/lib/${GNU}"; \
      } > /cross.env; \
    fi; \
    cat /cross.env

# Profile resolution, in its own RUN and with the ARG declared here rather than
# at the top of the stage: everything above is profile-independent, so a debug
# and a release build differ only in this one echo and share the apt install,
# the source COPY and the cross setup above it.
#
# Two names because cargo does not use one. The FLAG wants the profile as
# Cargo.toml spells it (`dev`), the DIRECTORY is what cargo actually writes
# (`debug`) - the pair only diverges for the dev profile, which is precisely the
# one being asked for here. `--profile release` is accepted and identical to
# `--release`, so release needs no special case.
ARG CARGO_PROFILE
RUN set -eux; \
    case "$CARGO_PROFILE" in \
      debug|dev) echo 'PROFILE_ARG=dev'; echo 'PROFILE_DIR=debug' ;; \
      *) echo "PROFILE_ARG=$CARGO_PROFILE"; echo "PROFILE_DIR=$CARGO_PROFILE" ;; \
    esac > /profile.env; \
    cat /profile.env

# rust-embed reaches OUTSIDE server/ at compile time, so these are build inputs
# even though nothing under server/ references them as paths. Miss one and the
# derive generates no impl, which surfaces as a baffling "function or associated
# item `get` not found" on the asset struct rather than as a missing file. The
# old workflow never hit this because it bind-mounted the whole repo; an
# explicit build context has to name them.
#   repository/src/migrations/version.rs  ../../package.json
#   service/src/localisations.rs          ../../client/packages/common/src/intl/locales
#   service/src/standard_reports.rs       ../../standard_reports/generated
#                                         ../../standard_forms/generated
COPY package.json package.json
COPY client/packages/common/src/intl/locales client/packages/common/src/intl/locales
COPY standard_reports/generated standard_reports/generated
COPY standard_forms/generated standard_forms/generated

# The target dir is a cache mount, so it does NOT survive the RUN - the binaries
# have to be copied out to a real layer before it ends.
#
# No sccache here, deliberately. Benchmarked on the runner, a warm cargo target
# dir alone beat target-dir + sccache: with fingerprints intact cargo skips 
# untouched units without invoking rustc at all, so there is nothing for a
# compilation cache to accelerate. sccache earns its place where the target dir
# is absent or stale, which is not this build.
FROM server-base AS server-build-sqlite
ARG TARGETARCH
ARG CARGO_PROFILE
# How many rustc processes at once. Unset compiles one per CPU, and the build
# lanes share one machine: four builds at that width outgrew its RAM. Declared
# here so a value passed in reaches cargo as an env var; see docker-image.yaml.
ARG CARGO_BUILD_JOBS
# The cache id carries the target arch: an amd64 and an arm64 build produce
# different artifacts, so sharing one target dir would make them evict each
# other on every release.
#
# It also carries CARGO_PROFILE, and the registry mount does too - and that is
# a trust boundary, not tidiness. Debug builds compile pull-request code: every
# preview is one, and CI's test builds (.github/ci/server.Dockerfile) share the
# debug mounts. Build scripts and proc-macros run with write access to every
# mount they are given, so a release build sharing them would compile from
# whatever an unreviewed branch left there. Release builds come only from
# develop, RCs and tags, and keep mounts no pull request ever touches. Callers
# pass `release` or `debug`, never `dev`, so each profile has one id.
#
# sharing=private, not locked: if two builds want the SAME id at once (a tag
# build overlapping a develop merge, say), locked makes the second wait for the
# first - blocking a whole lane. private hands it its own cache instead, so it
# runs immediately. The trade is that the second build's cache starts empty, so
# it is cold rather than free, and orphaned private caches accumulate on disk
# (`docker builder prune --filter type=exec.cachemount`).
#
# Every file under /src gets a fresh mtime before cargo runs - correctness, not
# speed. Cargo decides a workspace crate is fresh by comparing its sources'
# mtimes with when it last built them, never their contents. COPY keeps the
# context's mtimes, and a runner's checkout keeps a file's mtime until git
# rewrites it, so an unchanged file can be older than a build of a DIFFERENT
# version of it that another branch, or CI's base-commit build, left in this
# shared mount - and cargo would link that one. It happened: develop's images
# reported 3.4 after the bump to 3.5, the version being package.json compiled
# into repository. Touched inside the same RUN, so it never survives as a
# cached layer: either BuildKit reuses this whole step, whose output came from
# identical inputs, or the step runs and every workspace crate recompiles.
# Dependencies are untouched: they live in the registry mount, keyed by
# version. Also covers the files build scripts watch outside server/ (locales,
# generated reports).
#
# The registry mount is sharing=shared for the build: it is append-mostly
# downloaded .crate files, and `locked` would serialise EVERY pair of
# concurrent builds on the registry even when their target dirs differ, which
# defeats the per-db and per-arch ids entirely.
#
# But cargo's own locking does NOT cover it. The lock is
# $CARGO_HOME/.package-cache, outside the mount, so each container has its own
# and two builds unpacking the same crate into registry/src collide: "failed to
# unpack package ... File exists". A warm registry hides it - there is nothing
# to unpack - so it shows when the cache is cold, as after a GC under disk
# pressure. Hence the `cargo fetch` before each build, under a flock on a file
# IN the mount: every shared user mounts the same directory, so fetches take
# turns, and the build that follows has nothing left to unpack. Seconds when
# warm, and the lock is gone before the compile starts.
#
# Not a separate RUN with the mount `sharing=locked`. BuildKit's modes don't
# exclude each other both ways: a `shared` request that finds the cache locked
# doesn't wait, it is handed a NEW, empty cache under the same id - so a build
# starting during another's fetch would compile against an empty registry, and
# race on every crate. .github/ci/server.Dockerfile does the same, on the debug
# mount it shares with these builds.
RUN --mount=type=cache,id=cargo-target-sqlite-$CARGO_PROFILE-$TARGETARCH,target=/src/server/target,sharing=private \
    --mount=type=cache,id=cargo-registry-$CARGO_PROFILE,target=/usr/local/cargo/registry,sharing=shared \
    set -eux; \
    find /src -path /src/server/target -prune -o -type f -exec touch {} +; \
    flock /usr/local/cargo/registry/.fetch-lock cargo fetch --manifest-path server/Cargo.toml; \
    . /cross.env; export $(cut -d= -f1 /cross.env); \
    . /profile.env; \
    cargo build --profile "$PROFILE_ARG" --manifest-path server/Cargo.toml $TARGET_FLAG \
        --bin remote_server --bin remote_server_cli; \
    mkdir -p /out; \
    OUT_DIR="$TARGET_SUBDIR/$PROFILE_DIR"; \
    cp "server/$OUT_DIR/remote_server" "server/$OUT_DIR/remote_server_cli" /out/

FROM server-base AS server-build-postgres
ARG TARGETARCH
ARG CARGO_PROFILE
# How many rustc processes at once. Unset compiles one per CPU, and the build
# lanes share one machine: four builds at that width outgrew its RAM. Declared
# here so a value passed in reaches cargo as an env var; see docker-image.yaml.
ARG CARGO_BUILD_JOBS
# The cache id carries the target arch: an amd64 and an arm64 build produce
# different artifacts, so sharing one target dir would make them evict each
# other on every release.
RUN --mount=type=cache,id=cargo-target-postgres-$CARGO_PROFILE-$TARGETARCH,target=/src/server/target,sharing=private \
    --mount=type=cache,id=cargo-registry-$CARGO_PROFILE,target=/usr/local/cargo/registry,sharing=shared \
    set -eux; \
    find /src -path /src/server/target -prune -o -type f -exec touch {} +; \
    flock /usr/local/cargo/registry/.fetch-lock cargo fetch --manifest-path server/Cargo.toml; \
    . /cross.env; export $(cut -d= -f1 /cross.env); \
    . /profile.env; \
    cargo build --profile "$PROFILE_ARG" --manifest-path server/Cargo.toml $TARGET_FLAG \
        --no-default-features --features postgres \
        --bin remote_server --bin remote_server_cli; \
    mkdir -p /out; \
    OUT_DIR="$TARGET_SUBDIR/$PROFILE_DIR"; \
    cp "server/$OUT_DIR/remote_server" "server/$OUT_DIR/remote_server_cli" /out/

# -------------------------------------------------------------- frontend build
# Both frontends come from this commit's tree - no pin, no fetch, no token.
# Architecture-independent output, so pin it to the build host: without this
# buildx would run yarn, tsc and vite under QEMU for an arm64 target, which is
# minutes of emulation for bytes that are identical either way.
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION} AS frontend-build
WORKDIR /src
COPY package.json yarn.lock .yarnrc.yml ./
COPY client client
RUN corepack enable
# Old UI, served under /old-ui/ - the PUBLIC_PATH is what rewrites asset URLs
# and the router base, so it cannot be relocated after the fact.
RUN --mount=type=cache,id=yarn,target=/root/.yarn/berry/cache,sharing=locked \
    yarn install --immutable \
    && cd client \
    && NODE_OPTIONS="--max_old_space_size=4096" yarn build:old-ui
# The new FE's source is copied only now, after the old UI build: it is not a
# yarn workspace and build:old-ui never reads it, but copied above that build
# it made every frontend/-only merge redo ~4 minutes of yarn install and
# build:old-ui - the critical path of a deploy build.
COPY frontend frontend
# The table id map the new FE imports old table layouts with lives in the
# server migration fragment that converts the shared layouts, outside frontend/
# (vite/legacyTableConfigMap.ts). Copied to the same path relative to frontend/.
COPY server/repository/src/migrations/v3_04_01/migrate_global_table_configs_to_default_configs/legacy_table_config_map.json \
     server/repository/src/migrations/v3_04_01/migrate_global_table_configs_to_default_configs/
# tsc -b type-checks the plugins (tsconfig.backend-plugins.json) and the
# example forms the documentForm tests import, all under plugins/ since they
# moved out of frontend/. private/plugins is left out: the vite build never
# bundles plugins, and private/ is absent from the public mirror.
COPY plugins plugins
# New FE, served at /
# The displayed interface version (vite.config.ts § appVersion) comes from
# RELEASE_VERSION or else `git describe` - and .git is not in the build
# context, so without this arg the image shows the bare package.json 0.0.0.
# Declared here, after the old UI build, so a new tag does not invalidate that
# layer. Build args are visible to RUN as environment variables.
ARG RELEASE_VERSION
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store,sharing=locked \
    cd frontend && corepack pnpm install --frozen-lockfile && corepack pnpm build

# ------------------------------------------------------------------- runtime
# Build stage for libfaketime
FROM debian:${DEBIAN_VERSION}-slim AS faketime-builder
# ca-certificates is required for the HTTPS clone below and is NOT in
# debian-slim - the same omission that `runtime` already accounts for. Missing it
# fails as "Problem with the SSL CA cert", which reads like a proxy or network
# fault rather than a missing package.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates git make gcc libc6-dev \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /usr/src/
# Pinned to a release. It is preloaded into every process in the image, apt
# included, so an unpinned master breaks the build whenever master breaks - as
# it did in November 2026, with apt's `sqv` dying mid-install.
ARG LIBFAKETIME_VERSION=v0.9.13
RUN git clone --depth 1 --branch ${LIBFAKETIME_VERSION} https://github.com/wolfcw/libfaketime.git
WORKDIR /usr/src/libfaketime/src
RUN make install

# Common runtime OS (no binaries, nothing from this commit). Kept free of
# per-commit files so every layer here - and in postgres-runtime below - stays
# cached from one build to the next.
#
# Plain Debian, not rust:<ver>-slim. The runtime shipped a full Rust toolchain
# it never used - roughly 700MB of compiler in every production image. What the
# server actually needs from the base is glibc, libgcc and bash, all of which
# are in debian-slim's essential set.
#
# ca-certificates is NOT in debian-slim and is added deliberately. The server's
# own outbound TLS does not need it - util/tls.rs uses webpki_roots, so the
# trust anchors are compiled into the binary - but anything else that reaches
# the network from inside the image would fail confusingly without it, and it
# costs a few hundred KB. tzdata IS already present.
FROM debian:${DEBIAN_VERSION}-slim AS runtime
# curl is here for the container healthcheck, which runs *inside* the image -
# debian-slim ships neither curl nor wget, so without it the probe cannot
# execute and the container reports unhealthy however well the server is
# actually running.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl \
    && apt-get clean && rm -rf /var/lib/apt/lists/*
# Copy only the compiled libfaketime from builder
COPY --from=faketime-builder /usr/local/lib/faketime/libfaketime.so.1 /usr/local/lib/faketime/
RUN echo "/usr/local/lib/faketime/libfaketime.so.1" > /etc/ld.so.preload
# By default libfaketime fakes the monotonic clock too, not just the wall clock.
# FAKETIME only needs the wall clock (it sets the server's dates), and faking the
# monotonic clock stalls timed waits in the server - PDF export hung waiting for
# Chromium with "The event waited for never came", even with FAKETIME unset.
# This keeps the monotonic clock real while FAKETIME still moves the date.
# See issue #12289.
ENV FAKETIME_DONT_FAKE_MONOTONIC=1
# libfaketime keeps shared memory in /dev/shm, which is only for handing a faked
# time between processes started by the `faketime` wrapper. The image does not
# use the wrapper - FAKETIME is set in the environment - so turn it off. Built
# from an unpinned master, it left a faketime_shm_<pid> and faketime_lock_<pid>
# behind for every process: the healthcheck every 10s filled the container's
# 64MB /dev/shm in a couple of days, and from then on every new process (the
# healthcheck, `docker exec`) died with SIGBUS, exit 135, while the server
# itself kept running.
ENV FAKETIME_DISABLE_SHM=1

# PDF report export renders HTML through headless Chromium. Install the headless
# shell (chromium-headless-shell) — the GUI-less build, roughly half the installed
# size of the full chromium package — plus a metric-compatible font set (Liberation
# ~= the Helvetica/Arial the report CSS asks for; the slim base image ships no fonts,
# so text would otherwise render as blank boxes). See issue #12289.
RUN apt-get update && \
    apt-get install -y --no-install-recommends chromium-headless-shell fonts-liberation && \
    apt-get clean && rm -rf /var/lib/apt/lists/*
# headless_chrome finds the binary via the CHROME env var. chromium-headless-shell
# is not one of the names it auto-detects, so point CHROME at it explicitly. Chromium
# also refuses to run as root inside a container unless the sandbox is disabled, so
# signal the server to launch it with --no-sandbox (read in report::html_printing).
ENV CHROME=/usr/bin/chromium-headless-shell
ENV OMS_HEADLESS_CHROME_NO_SANDBOX=true

RUN mkdir -p /database

# The postgres flavour's OS packages, on the same commit-independent footing as
# `runtime`. They used to be installed in `postgres` on top of `base`, whose
# frontend and server/data layers change with every commit - so ~20s of
# apt-get reran on every build to install the same packages.
FROM runtime AS postgres-runtime
RUN apt-get update && apt-get install -y postgresql-17 libpq5 gosu && \
    apt-get clean && rm -rf /var/lib/apt/lists/*
# dbus (pulled in by postgresql-17) bakes a machine-id into the image at build
# time. The machine_uid crate reads /var/lib/dbus/machine-id before
# /etc/machine-id, so symlink them and truncate so entry.sh's runtime UUID
# (or an operator's bind-mounted /etc/machine-id) is what gets read.
RUN ln -sf /etc/machine-id /var/lib/dbus/machine-id && \
    truncate -s 0 /etc/machine-id
ENV PATH="/usr/lib/postgresql/17/bin:$PATH"
RUN chown -R postgres:postgres /var/lib/postgresql

# This commit's files, everything shipped bar the binaries. All of it lives
# under /usr/src/omsupply, which is what lets `postgres` take it in one COPY.
FROM runtime AS base
WORKDIR /usr/src/omsupply/server
COPY --chmod=755 docker/entry.sh .
COPY server/data data
# New FE served at / from server.frontend_dir (default: frontend/ relative to cwd).
COPY --from=frontend-build /src/frontend/dist frontend
# Old UI served at /old-ui/ : this repo's client build (PUBLIC_PATH=/old-ui/).
# The server serves frontend/old-ui at /old-ui/ by convention — no config needed.
COPY --from=frontend-build /src/client/packages/host/dist frontend/old-ui

WORKDIR /usr/src/omsupply/server/configuration
COPY server/configuration/base.yaml .
COPY docker/local.yaml .

WORKDIR /usr/src/omsupply/server

ENTRYPOINT ["/usr/src/omsupply/server/entry.sh"]
EXPOSE 8000

# SQLite target (default)
FROM base AS sqlite
COPY --from=server-build-sqlite --chmod=755 /out/remote_server .
COPY --from=server-build-sqlite --chmod=755 /out/remote_server_cli .

# Postgres target
FROM postgres-runtime AS postgres
COPY --from=base /usr/src/omsupply /usr/src/omsupply
WORKDIR /usr/src/omsupply/server
EXPOSE 8000
COPY --from=server-build-postgres --chmod=755 /out/remote_server .
COPY --from=server-build-postgres --chmod=755 /out/remote_server_cli .
COPY docker/local.postgres.yaml /usr/src/omsupply/server/configuration/local.yaml
COPY --chmod=755 docker/entry-postgres.sh /usr/src/omsupply/server/entry-postgres.sh
ENTRYPOINT ["/usr/src/omsupply/server/entry-postgres.sh"]

FROM sqlite AS dev
WORKDIR /usr/src/omsupply
COPY client/.nvmrc .nvmrc

RUN apt-get update && apt-get install -y curl rsync git && \
    NODE_MAJOR=$(sed 's/^v//' .nvmrc | cut -d. -f1) && \
    curl -fsSL https://deb.nodesource.com/setup_${NODE_MAJOR}.x | bash - && \
    apt-get install -y nodejs && \
    corepack enable && \
    apt-get clean && rm -rf /var/lib/apt/lists/*

COPY package.json yarn.lock .yarnrc.yml ./
COPY client client

RUN yarn install --immutable && yarn cache clean

RUN echo 'export NODE_OPTIONS="--max-old-space-size=8192"' >> ~/.bashrc

WORKDIR /usr/src/omsupply/server
EXPOSE 3003

FROM postgres AS postgres-dev
WORKDIR /usr/src/omsupply
COPY client/.nvmrc .nvmrc

RUN apt-get update && apt-get install -y curl rsync git && \
    NODE_MAJOR=$(sed 's/^v//' .nvmrc | cut -d. -f1) && \
    curl -fsSL https://deb.nodesource.com/setup_${NODE_MAJOR}.x | bash - && \
    apt-get install -y nodejs && \
    corepack enable && \
    apt-get clean && rm -rf /var/lib/apt/lists/*

COPY package.json yarn.lock .yarnrc.yml ./
COPY client client
COPY standard_reports standard_reports
COPY standard_forms standard_forms

RUN yarn install --immutable && yarn cache clean

RUN echo 'export NODE_OPTIONS="--max-old-space-size=8192"' >> ~/.bashrc

WORKDIR /usr/src/omsupply/server
EXPOSE 3003

# Default target (SQLite, no --target needed)
FROM sqlite