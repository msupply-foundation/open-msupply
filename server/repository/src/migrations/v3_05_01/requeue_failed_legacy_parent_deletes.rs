use super::legacy_deletes_on_v7_remote::{
    LegacyDelete, is_v7_remote, rewrite_failed_legacy_deletes_as_v7,
};
use crate::migrations::{v3_03_04::V3_03_04, v3_04_03::V3_04_03, *};

pub(crate) struct Migrate;

const REQUISITION: LegacyDelete = LegacyDelete {
    legacy_table: "requisition",
    table: "requisition",
    store_id: "SELECT r.store_id FROM requisition r WHERE r.id = sync_buffer.record_id",
    transfer_store_id: "SELECT s.id FROM requisition r
        JOIN name_link requisition_name_link ON requisition_name_link.id = r.name_link_id
        JOIN name_link store_name_link ON store_name_link.name_id = requisition_name_link.name_id
        JOIN store s ON s.name_link_id = store_name_link.id
        WHERE r.id = sync_buffer.record_id
        ORDER BY s.is_disabled, s.id
        LIMIT 1",
    patient_id: "NULL",
};

const INVOICE: LegacyDelete = LegacyDelete {
    legacy_table: "transact",
    table: "invoice",
    store_id: "SELECT i.store_id FROM invoice i WHERE i.id = sync_buffer.record_id",
    transfer_store_id: "SELECT i.name_store_id FROM invoice i WHERE i.id = sync_buffer.record_id",
    // As `generate_changelog` sets it, so the v7 integration takes a prescription delete
    patient_id: "SELECT nl.name_id FROM invoice i
        JOIN name_link nl ON nl.id = i.name_link_id
        WHERE i.id = sync_buffer.record_id AND i.type = 'PRESCRIPTION'",
};

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "requeue_failed_legacy_parent_deletes"
    }

    /// Move the failed legacy (v5/v6) deletes of invoices, purchase orders, purchase order
    /// lines and requisitions back to pending, so the next integration applies them. They
    /// failed because they were applied before the deletes of the records that point at
    /// them, and integrated rows are never retried.
    ///
    /// Only a delete that is still the latest buffer row for its record, so a record that
    /// was sent again after its delete failed is left alone.
    ///
    /// On a remote site already on v7 the failed deletes of requisitions and invoices are
    /// rewritten as v7 rows instead, see `rewrite_failed_legacy_deletes_as_v7`. Purchase
    /// orders and purchase order lines are left as they are there: the v7 integration on a
    /// remote refuses them, and nothing on a v7 site reads a pending legacy row.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        // 3.3.4's or 3.4.3's copy already requeued these on a database that ran it
        if helpers::fragment_has_run(
            connection,
            &[V3_03_04.version(), V3_04_03.version()],
            self.identifier(),
        )? {
            return Ok(());
        }

        if is_v7_remote(connection)? {
            rewrite_failed_legacy_deletes_as_v7(connection, &REQUISITION)?;
            rewrite_failed_legacy_deletes_as_v7(connection, &INVOICE)?;
            return Ok(());
        }

        sql!(
            connection,
            r#"
                UPDATE sync_buffer
                    SET is_integrated = FALSE,
                        integration_started_datetime = NULL,
                        integration_datetime = NULL,
                        integration_result = NULL,
                        integration_error = NULL
                    WHERE cursor IN (
                        SELECT MAX(cursor) FROM sync_buffer
                            WHERE table_name IN (
                                'transact',
                                'invoice',
                                'purchase_order',
                                'purchase_order_line',
                                'requisition'
                            )
                            -- An invoice is `transact` on a legacy row and `invoice` on a
                            -- v7 one: count both as the same record
                            GROUP BY
                                CASE WHEN table_name = 'invoice' THEN 'transact' ELSE table_name END,
                                record_id
                            HAVING MAX(cursor) = MAX(
                                CASE WHEN action = 'DELETE'
                                        AND sync_version = 'V5_V6'
                                        AND integration_result = 'ERROR'
                                    THEN cursor END
                            )
                    );
            "#
        )?;

        Ok(())
    }
}
