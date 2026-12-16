+++
title = "Migration fragments across versions"
weight = 20
template = "docs/page.html"

[extra]
source = "code"
+++

# Migration fragments across versions

This page is for a migration fragment that's added on one release line and then merged into a newer one: an RC fix merged into the next RC, or into `develop`. Anyone carrying a fragment across versions follows it: people, the RC merge automation and reviewers. When the process changes, change it here; other docs and prompts link to this page instead of repeating it.

## When a fragment runs

From [mod.rs](https://github.com/msupply-foundation/open-msupply/blob/develop/server/repository/src/migrations/mod.rs) (`migrate`):

- A version's fragments are looked at only while `migration.version() >= database version`. A database that's already past a version folder never looks at that folder's fragments again.
- Each fragment runs once. `migration_fragment_log` records it as `<version>-<identifier>`, so the same identifier in a different version folder counts as a different fragment and runs again.

## The problem

A fragment added on an older line lives in that line's version folder (say `v3_04_03/`). After it's merged into a newer line, any database already past that version skips it:

- sites on a released version of the newer line
- QA, demo and dev databases on the newer RC or `develop`

Sites that upgrade straight from the older line still run it, so whether a database gets the change depends on its upgrade path.

## What to do today

When a merge brings a fragment into a line where databases may already be past its folder:

1. Leave the original where it is. It's shipped on the older line, so it's never edited or moved.
2. Add a copy in the target branch's current version folder, the one matching its `package.json` version. Give it the original's file or folder name: the RC merge chain finds the copy by that name.
3. Make the copy idempotent, because databases that already ran the original run the copy too. Check before changing: `IF NOT EXISTS` where the database supports it, or look for the column, index or row first. A data fix must give the same result when run twice.
4. If the copy can't be made idempotent, stop and get a person to decide. Don't merge.

## Planned change

We intend to add a way to mark an idempotent fragment to run again across versions, instead of copying it. When that lands, replace step 2 above, and keep the original-stays-put and idempotency rules.
