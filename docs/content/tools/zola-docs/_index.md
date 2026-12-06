+++
title = "Zola Docs"
weight = 10
sort_by = "weight"
template = "docs/section.html"

[extra]
source = "docs"
+++

# Docs Site

## Overview

This directory contains developer documentation for Open mSupply, served as a static site using [Zola](https://www.getzola.org/). Content mirrors the repository's README files and can be extended with standalone documentation.

**Site URL**: https://dev-docs.msupply.foundation/

## Directory Layout

```
docs/
├── check-docs-structure.sh      # CI check script
└── content/                     # all site content lives here
    ├── tools/
    │   ├── _index.md            # source = "docs" (standalone)
    │   └── zola-docs/
    │       └── _index.md        # this file (source = "docs")
    ├── build/
    │   └── mac/
    │       └── _index.md        # source = "code"
    ├── client/
    │   ├── _index.md            # source = "code"
    │   └── packages/
    │       ├── common/
    │       │   ├── _index.md
    │       │   └── ui/
    │       │       └── ...
    │       └── android/
    │           ├── _index.md
    │           └── omSupply_android_ndk.png   # section: images sit beside _index.md
    ├── server/
    │   ├── _index.md            # source = "code"
    │   └── service/
    │       ├── _index.md
    │       └── sync/
    │           ├── _index.md
    │           └── synchronisation/
    │               ├── index.md
    │               └── images/      # page: images can go in images/
    ├── docker/
    │   └── _index.md
    └── standard_reports/
        └── _index.md
```

## Setup

### Install Zola for macOS

Zola v0.22.1 is recommended. Later versions might work but haven't been tested. If you want to try on the latest version `brew install zola` would be the easiest.

**Option 1 — install via cargo** (requires [Rust](https://www.rust-lang.org/tools/install)):

```bash
cargo install --locked --version 0.22.1 zola
zola --version
```

**Option 2 — install via [cargo-binstall](https://github.com/cargo-bins/cargo-binstall)** (fetches the prebuilt binary, no compile):

```bash
cargo binstall zola@0.22.1
zola --version
```

**Option 3 - download binary:**

1. Download `zola-v0.22.1-x86_64-apple-darwin.tar.gz` from the [v0.22.1 release](https://github.com/getzola/zola/releases/tag/v0.22.1)
2. Extract and move the `zola` binary to `/usr/local/bin/`
3. In a terminal try run zola. macOS will flag it as unverified — approve it in **System Settings → Privacy & Security**
4. Verify: `zola --version`

### Serve locally

From the repo root:

```bash
cd docs
zola serve
```

The site will be available at the URL shown in the terminal (usually `http://127.0.0.1:1111`). Changes to content files trigger an automatic reload.

## Adding Content

Every documentation file includes a `source` field in its front matter. This is a custom field, so Zola requires this to go under the `[extra]` table.

- `source = "code"` — linked to a README in the codebase. The CI check verifies a matching README exists.
- `source = "docs"` — standalone content that lives only on the docs site. No README counterpart expected.

Every page is a directory with an `_index.md` file. To add standalone content:

1. Create a directory under `docs/content/` (e.g. `tools/zola-docs/`)
2. Add an `_index.md` with `source = "docs"` in the front matter

Example front matter:

```toml
+++
title = "Tools"
weight = 90
sort_by = "weight"
template = "docs/section.html"

[extra]
source = "docs"
+++
```

### Code-related documentation

Documentation that describes a specific module, package, or area of the codebase should have a README in the repo next to the code it documents. This README is then mirrored to the docs site as an `_index.md`.

1. **An `_index.md`** in `docs/content/` at the mirrored path and contains the documentation content.
2. **A pointer README** at the original code location that links to the docs site. Previously, this README contained the documentation content.

To add a new one:

1. Create a `README.md` in the relevant directory in the repository
2. Create a matching `_index.md` in `docs/content/` at the mirrored path (stripping `src/`, see below)
3. Add Zola front matter with `source = "code"` and the title from the first heading
4. Write your documentation content in the `_index.md` file
5. Create a pointer README at the code location
6. If the content references images, store them next to the `_index.md` (see [Images](#images))

The CI check script will flag any README that doesn't have a corresponding `_index.md`, and any `_index.md` with `source = "code"` that has no matching README.

Example front matter:

```toml
+++
title = "Sync - Synchronisation"
weight = 10
sort_by = "weight"
template = "docs/section.html"

[extra]
source = "code"
+++
```

Example pointer README (at the original location in the repo):

```markdown
# Sync - Synchronisation

- **Docs site**: https://dev-docs.msupply.foundation/server/service/sync/
- **Source**: [docs/content/server/service/sync/\_index.md](../../../../docs/content/server/service/sync/_index.md)
```

A relative path is used here so the link still works if someone opens a subfolder (e.g. `client/` or `server/`) as their workspace root.

#### `src/` stripped from paths

The `src/` directory segment is a code-only convention and is removed from docs paths. Module names are preserved as-is.

| Repository path                             | Docs path                                            |
| ------------------------------------------- | ---------------------------------------------------- |
| `server/service/src/sync/README.md`         | `docs/content/server/service/sync/_index.md`         |
| `server/repository/src/db_diesel/README.md` | `docs/content/server/repository/db_diesel/_index.md` |
| `client/packages/common/src/ui/README.md`   | `docs/content/client/packages/common/ui/_index.md`   |

### Standalone documentation

Documentation that isn't tied to a specific part of the codebase — such as guides, tutorials, architecture overviews, or tool documentation — lives only in `docs/content/` with no corresponding README in the repo.

1. Create a directory in the appropriate location (e.g. `tools/jenkins/`)
2. Add an `_index.md` with `source = "docs"` in the front matter
3. The page will appear as a child of the parent section

### Nesting content

A topic can be documented as a single page or split across multiple pages. Use a single page when the content is short enough to read in one go. Split it when the topic has distinct subtopics that are easier to find and maintain as separate pages.

For example, a reports section could be one long page:

```
content/standard_reports/
└── _index.md            # everything about reports in one page
```

Or split into child pages:

```
content/standard_reports/
├── _index.md              # overview: /standard_reports/
├── setup/
│   └── _index.md          # child: /standard_reports/setup/
├── creating-reports/
│   └── _index.md          # child: /standard_reports/creating-reports/
└── support/
    └── _index.md          # child: /standard_reports/support/
```

Nesting can go as deep as needed:

```
content/standard_reports/
├── _index.md              # /standard_reports/
├── support/
│   └── _index.md          # /standard_reports/support/
└── setup/
    ├── _index.md          # /standard_reports/setup/
    ├── mac/
    │   └── _index.md      # /standard_reports/setup/mac/
    └── windows/
        └── _index.md      # /standard_reports/setup/windows/
```

### Images

Where an image goes depends on whether the file that references it is a section or a page, because Zola only publishes a section's subfolders when they are pages themselves:

- **Section (`_index.md`)**: keep the image beside the `_index.md` and link it by name, e.g. `![NDK](omSupply_android_ndk.png)`. An image in an `images/` subfolder of a section is not published and will 404.
- **Page (`index.md`)**: the image can go in an `images/` directory beside the `index.md`, linked as `images/filename.png`.

## Structure Decisions

### Flat content root

Content lives directly under `docs/content/`. Zola generates URLs from the directory structure inside `content/`, so `docs/content/server/service/sync/_index.md` becomes `https://dev-docs.msupply.foundation/server/service/sync/`. This keeps URLs clean and avoids redundancy with the domain name. New top-level sections (e.g. `content/guides/`) can be added within the `content/` directory.

### Pass-through directories

Some directories exist only because a child README is deeper in the tree (e.g. `build/` exists only for `build/mac/`). These are kept to maintain the mirror and accommodate future READMEs at those levels.

## CI Check Script

`docs/check-docs-structure.sh` verifies the docs structure stays in sync with the repository:

- **Missing**: flags any tracked README that has no corresponding `_index.md` in `docs/content/`
- **Orphaned**: flags any `_index.md` without `source = "docs"` that has no corresponding README in the repo
- **Unsafe HTML**: flags security and rendering issues in markdown outside of code blocks:
  - Bare HTML tags (`<script>`, `<style>`, `<iframe>`, `<img>`, `<svg>`, etc.) — Zola renders these as real HTML, which can break the page DOM and is an XSS risk. Wrap in backticks: `` `<script>` ``
  - `javascript:` URLs in markdown links — direct XSS vector
  - HTML event handler attributes (`onclick`, `onerror`, `onload`, etc.) — inline JS execution
- **Broken links**: runs `zola build` and flags any broken internal anchor links (requires Zola installed)

Run it with:

```bash
./docs/check-docs-structure.sh
```

Example failure output:

```
MISSING: some/new/README.md has no corresponding _index.md at docs/content/some/new/_index.md
ORPHANED: docs/content/some/section/_index.md (no corresponding README — add source = "docs" to frontmatter if this is content not relating to a section of code)

Summary: 68 checked, 2 skipped, 2 errors

Checking internal links...

OK: no broken internal links.

Check failed.
```

Skipped READMEs:

- `README.md` (root) — not developer module docs
- `.github/workflows/ACTIONS_README.md` — GitHub-specific, not developer docs
- `docs/themes/*` — theme vendored files
