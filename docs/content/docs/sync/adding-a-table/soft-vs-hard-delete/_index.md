+++
title = "Soft vs hard delete"
weight = 30
sort_by = "weight"
template = "docs/section.html"
+++

# Soft vs hard delete

How to choose and write the delete for a synced table, for both
[Adding a new table (V7 sync)](../v7-sync/) and [Integrating a v5/v6 table](../v5-v6-and-v7/).

For most tables, use a soft delete: the row is kept and marked as deleted, and syncs as an
upsert. Only use a hard delete, which removes the row and syncs the delete, where it's safe,
and check that case by case. This applies to any delete, whichever site it's made on,
including deletes that come from legacy mSupply.

The `widget` example in both guides soft deletes, and the V7 guide also shows the
hard-delete version.

## Rules

- **How to soft delete** — use `deleted_datetime` when the row is removed and shouldn't be
  used any more. It can be restored, but only as an occasional fix. Use a flag, such as
  `visible`, when it's a setting that gets switched off and on, like a join controlled by a
  checkbox, or a user who can't log in. A table can need both, if it has an off state and can
  also be deleted. For example, `user_account` has `is_active` for a user who can't log in and
  `deleted_datetime` for a deleted user.

  In code, the delete sets `deleted_datetime` and writes an Upsert changelog row instead of a
  Delete one, as `mark_deleted` does in the `widget` example. Soft delete any rows that belong
  to it too, as deleting a vaccine course does with its doses
  (`service/src/vaccine_course/delete.rs`). Queries may need to check for the deletion,
  depending on the case. To restore a row, set `deleted_datetime` back to `None`. Diesel skips
  `None` on update by default, so the row struct needs `#[diesel(treat_none_as_null = true)]`,
  as `WidgetRow` has, or the restore won't save.
- **When a hard delete is safe** — only when the site making the delete is the only site that
  can edit the row, or create records that refer to it (by foreign key or stored id).
- **If OMS itself deletes** — if OMS deletes rows that a remote site can also edit, the
  translator has to keep `deleted_datetime` when that site's copy arrives, or the delete is
  undone. See the V7 name translator (`sync_v7/translations/name.rs`).

## Tables legacy mSupply also has

These rules are only for tables that legacy mSupply also has, which the v5/v6 guide covers:

- **Deletes from legacy mSupply** — if OMS receives a delete from legacy mSupply for the
  table, write a `Delete` impl that soft deletes, and return it from the translator's
  `try_translate_from_delete_sync_record`, as the v5/v6 guide's `widget` does. Without that,
  the delete is dropped and the row stays as it was. If legacy mSupply instead marks the row
  deleted with its own field, OMS receives a normal row, and the translator's upsert code sets
  `deleted_datetime` from that field, as the name translator does with `is_deleted`.
- **Pushing to legacy mSupply** — if the table pushes its changes to legacy mSupply, its
  translator needs to send the soft delete as the field legacy mSupply uses for it, or legacy
  mSupply will show the row as not deleted. The name translator (`sync/translations/name.rs`)
  does this for patients, sending `deleted_datetime` as `is_deleted`. If legacy mSupply
  doesn't have a field for it, one needs adding there.
- **If OMS itself deletes** — if OMS deletes rows that legacy mSupply also sends, the
  translator has to keep `deleted_datetime` when legacy mSupply's copy arrives, or the delete
  is undone. See the name and user translators (`sync/translations/name.rs` and
  `sync/translations/user.rs`).

## Why this affects sync

Sites sync at different frequencies, so a row hard deleted on one site can still be in use on
another. That causes sync integration errors and leaves sites with incorrect data. There are a
few ways this shows up, depending on what the other site did first:

- **Created a record that refers to the row by foreign key** — integration errors on both
  sites. The record fails to integrate on the site that deleted the row, and the delete fails
  to integrate on the site that made the record. Neither is retried, so one site is missing
  the record and the other still has the row.
- **Created a record in legacy mSupply that refers to the row by foreign key** — no
  integration error. The legacy translator sets a missing optional foreign key to null and
  logs it, so the record integrates without its link.
- **Created a record that only stores the row's id** — no integration error, but the record
  points at a row that no longer exists.
- **Edited the row** — no integration error, but the edit re-creates the deleted row and it
  syncs back out to every site.

A soft delete avoids these because the row is never removed.
