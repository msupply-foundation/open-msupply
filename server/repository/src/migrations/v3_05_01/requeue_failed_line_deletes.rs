use super::legacy_deletes_on_v7_remote::{
    LegacyDelete, is_v7_remote, rewrite_failed_legacy_deletes_as_v7,
};
use crate::migrations::{v3_03_04::V3_03_04, v3_04_03::V3_04_03, *};

pub(crate) struct Migrate;

const REQUISITION_LINE: LegacyDelete = LegacyDelete {
    legacy_table: "requisition_line",
    table: "requisition_line",
    store_id: "SELECT r.store_id FROM requisition_line rl
        JOIN requisition r ON r.id = rl.requisition_id
        WHERE rl.id = sync_buffer.record_id",
    transfer_store_id: "SELECT s.id FROM requisition_line rl
        JOIN requisition r ON r.id = rl.requisition_id
        JOIN name_link requisition_name_link ON requisition_name_link.id = r.name_link_id
        JOIN name_link store_name_link ON store_name_link.name_id = requisition_name_link.name_id
        JOIN store s ON s.name_link_id = store_name_link.id
        WHERE rl.id = sync_buffer.record_id
        ORDER BY s.is_disabled, s.id
        LIMIT 1",
    patient_id: "NULL",
};

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "requeue_failed_line_deletes"
    }

    /// Move failed deletes of requisition lines, R&R form lines and their parents back to
    /// pending, so the next integration applies them. Integrated rows are never retried.
    ///
    /// Legacy requisition deletes are left to `requeue_failed_legacy_parent_deletes`.
    ///
    /// Only a delete that is still the latest buffer row for its record, so a record that
    /// was sent again after its delete failed is left alone.
    ///
    /// The reference id is cleared, so a v7 row pulled by a store move is picked up by the
    /// main sync.
    ///
    /// On a remote site already on v7 the failed legacy deletes are rewritten as v7 rows
    /// instead, see `rewrite_failed_legacy_deletes_as_v7`, and only v7 rows go back to
    /// pending, as nothing on a v7 site reads a pending legacy row.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        // 3.3.4's or 3.4.3's copy already requeued these on a database that ran it
        if helpers::fragment_has_run(
            connection,
            &[V3_03_04.version(), V3_04_03.version()],
            self.identifier(),
        )? {
            return Ok(());
        }

        let retried = if is_v7_remote(connection)? {
            rewrite_failed_legacy_deletes_as_v7(connection, &REQUISITION_LINE)?;
            "sync_version = 'V7'"
        } else {
            "(table_name IN ('requisition_line', 'rnr_form_line', 'rnr_form') OR sync_version = 'V7')"
        };

        sql!(
            connection,
            r#"
                UPDATE sync_buffer
                    SET is_integrated = FALSE,
                        integration_started_datetime = NULL,
                        integration_datetime = NULL,
                        integration_result = NULL,
                        integration_error = NULL,
                        reference_id = NULL
                    WHERE cursor IN (
                        SELECT MAX(cursor) FROM sync_buffer
                            WHERE table_name IN (
                                'requisition_line',
                                'requisition',
                                'rnr_form_line',
                                'rnr_form'
                            )
                            GROUP BY table_name, record_id
                            HAVING MAX(cursor) = MAX(
                                CASE WHEN action = 'DELETE'
                                        AND integration_result = 'ERROR'
                                        AND {retried}
                                    THEN cursor END
                            )
                    );
            "#
        )?;

        Ok(())
    }
}
