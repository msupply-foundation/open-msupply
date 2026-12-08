use crate::migrations::*;
use diesel::{dsl::sql, prelude::*, sql_types::Bool};

/// Whether this is a remote site that syncs over v7. Central stores `V7` as its sync
/// version when installed on 3.x but always runs the legacy sync; only a remote has a
/// v7 push cursor.
pub(super) fn is_v7_remote(connection: &StorageConnection) -> anyhow::Result<bool> {
    // Inline key literals: on Postgres `id` is the `key_type` enum.
    let is_v7_remote = diesel::select(sql::<Bool>(
        "(EXISTS (SELECT 1 FROM key_value_store \
            WHERE id = 'SETTINGS_SYNC_VERSION' AND value_string = 'V7') \
          AND EXISTS (SELECT 1 FROM key_value_store WHERE id = 'SYNC_PUSH_CURSOR_V7'))",
    ))
    .get_result(connection.lock().connection())?;
    Ok(is_v7_remote)
}

/// A table whose failed legacy deletes can be applied by the v7 integration.
pub(super) struct LegacyDelete {
    /// Table name on the legacy row
    pub(super) legacy_table: &'static str,
    /// Table name the v7 integration reads the row by
    pub(super) table: &'static str,
    /// Query for the store of the record with id `sync_buffer.record_id`
    pub(super) store_id: &'static str,
    /// Query for the store of the other party on that record
    pub(super) transfer_store_id: &'static str,
    /// Query for the patient on that record, if it has one
    pub(super) patient_id: &'static str,
}

/// For a remote site already on v7. It no longer runs the legacy integration, so a legacy
/// row moved back to pending would never be applied there. The failed legacy deletes are
/// rewritten as pending v7 rows instead, and the next v7 sync applies them.
///
/// A v7 row carries the record's store and the other party's store, which the v7
/// integration checks before it applies the row. A legacy delete carries neither, so
/// they are read from the record, which is still here because the delete failed. The row
/// also takes the central site id that v7 rows are read by.
///
/// A rewritten row the v7 integration refuses, such as a delete for a store this site
/// owns, ends ignored with v7's reason; the legacy error text is not kept.
///
/// Only a delete that is still the latest buffer row for its record, and only while the
/// record exists.
///
/// Only once the site has a v7 token. The central site id is saved with it, so before
/// then the stored id can still be the legacy central's, and v7 would never read a row
/// that carries it. Without a token the deletes keep their legacy error.
pub(super) fn rewrite_failed_legacy_deletes_as_v7(
    connection: &StorageConnection,
    LegacyDelete {
        legacy_table,
        table,
        store_id,
        transfer_store_id,
        patient_id,
    }: &LegacyDelete,
) -> anyhow::Result<()> {
    sql!(
        connection,
        r#"
            UPDATE sync_buffer
                SET sync_version = 'V7',
                    table_name = '{table}',
                    store_id = ({store_id}),
                    transfer_store_id = ({transfer_store_id}),
                    patient_id = ({patient_id}),
                    source_site_id = COALESCE(
                        (SELECT value_int FROM key_value_store
                            WHERE id = 'SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID'),
                        source_site_id
                    ),
                    reference_id = NULL,
                    is_integrated = FALSE,
                    integration_started_datetime = NULL,
                    integration_datetime = NULL,
                    integration_result = NULL,
                    integration_error = NULL
                WHERE ({store_id}) IS NOT NULL
                    AND EXISTS (SELECT 1 FROM key_value_store
                        WHERE id = 'SETTINGS_SYNC_V7_TOKEN' AND value_string IS NOT NULL)
                    AND cursor IN (
                        SELECT MAX(cursor) FROM sync_buffer
                            WHERE table_name IN ('{legacy_table}', '{table}')
                            GROUP BY record_id
                            HAVING MAX(cursor) = MAX(
                                CASE WHEN table_name = '{legacy_table}'
                                        AND action = 'DELETE'
                                        AND sync_version = 'V5_V6'
                                        AND integration_result = 'ERROR'
                                    THEN cursor END
                            )
                    );
        "#
    )?;

    Ok(())
}
