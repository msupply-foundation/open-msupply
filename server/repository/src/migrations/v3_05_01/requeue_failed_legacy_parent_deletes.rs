use super::legacy_deletes_on_v7_remote::{
    LegacyDelete, is_v7_remote, rewrite_failed_legacy_deletes_as_v7,
};
use crate::migrations::*;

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

#[cfg(test)]
mod test {
    use crate::{
        migrations::{v3_05_01::V3_05_01, *},
        test_db::*,
    };
    use diesel::{RunQueryDsl, connection::SimpleConnection, prelude::*, sql_query};

    table! {
        sync_buffer (cursor) {
            cursor -> Integer,
            is_integrated -> Bool,
            table_name -> Text,
            sync_version -> Text,
            source_site_id -> Integer,
            store_id -> Nullable<Text>,
            transfer_store_id -> Nullable<Text>,
            patient_id -> Nullable<Text>,
        }
    }

    /// An integrated buffer row with the given result.
    fn insert_row(
        connection: &StorageConnection,
        cursor: i32,
        (table_name, record_id, action): (&str, &str, &str),
        sync_version: &str,
        result: &str,
    ) {
        sql_query(format!(
            "INSERT INTO sync_buffer (cursor, record_id, received_datetime, integration_datetime, integration_result, integration_error, table_name, action, data, sync_version, source_site_id, is_integrated) \
             VALUES ({cursor}, '{record_id}', '2026-01-01 00:00:00', '2026-01-01 00:00:01', '{result}', 'error', '{table_name}', '{action}', '{{}}', '{sync_version}', 1, TRUE);"
        ))
        .execute(connection.lock().connection())
        .unwrap();
    }

    fn pending(connection: &StorageConnection) -> Vec<i32> {
        sync_buffer::table
            .filter(sync_buffer::is_integrated.eq(false))
            .select(sync_buffer::cursor)
            .order(sync_buffer::cursor)
            .load(connection.lock().connection())
            .unwrap()
    }

    /// The failed legacy deletes of the four tables that are still their record's latest
    /// row go back to pending; everything else stays integrated.
    #[actix_rt::test]
    async fn requeues_failed_legacy_parent_deletes() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_3_05_01_requeue_failed_legacy_parent_deletes",
            version: Some(V3_05_01.version()),
            ..Default::default()
        })
        .await;

        let delete = |table_name, id| (table_name, id, "DELETE");
        let tables = [
            "transact",
            "purchase_order",
            "purchase_order_line",
            "requisition",
        ];
        for (cursor, table_name) in (1..).zip(tables) {
            insert_row(
                &connection,
                cursor,
                delete(table_name, "a"),
                "V5_V6",
                "ERROR",
            );
        }
        // Sent again after its delete failed: the delete stays put
        insert_row(&connection, 6, delete("transact", "b"), "V5_V6", "ERROR");
        insert_row(
            &connection,
            7,
            ("transact", "b", "UPSERT"),
            "V5_V6",
            "SUCCESS",
        );
        // A v7 delete, another table, a delete that worked, an ignored delete and a failed
        // upsert
        insert_row(&connection, 8, delete("requisition", "c"), "V7", "ERROR");
        insert_row(&connection, 9, delete("trans_line", "d"), "V5_V6", "ERROR");
        insert_row(&connection, 10, delete("transact", "e"), "V5_V6", "SUCCESS");
        insert_row(&connection, 11, delete("transact", "f"), "V5_V6", "IGNORED");
        insert_row(
            &connection,
            12,
            ("transact", "g", "UPSERT"),
            "V5_V6",
            "ERROR",
        );
        // Sent again over v7 after its delete failed: the delete stays put
        insert_row(&connection, 13, delete("transact", "h"), "V5_V6", "ERROR");
        insert_row(&connection, 14, ("invoice", "h", "UPSERT"), "V7", "SUCCESS");

        // Run on its own, as other migrations of this version requeue rows too
        super::Migrate.migrate(&connection).unwrap();

        assert_eq!(pending(&connection), vec![1, 2, 3, 4]);
    }

    /// On a remote site already on v7, the failed legacy deletes of a requisition, an
    /// invoice and a prescription become pending v7 rows with the stores (and patient) of
    /// the record; purchase orders,
    /// purchase order lines and a record that is no longer here are left as they are.
    #[actix_rt::test]
    async fn rewrites_failed_legacy_deletes_as_v7_on_a_v7_remote() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_3_05_01_requeue_failed_legacy_parent_deletes_v7_remote",
            version: Some(V3_05_01.version()),
            ..Default::default()
        })
        .await;

        // This site has `our_store`. The requisition and the invoice belong to
        // `their_store` on another site, with `our_store` as the other party.
        connection
            .lock()
            .connection()
            .batch_execute(
                r#"
                DELETE FROM key_value_store WHERE id = 'SETTINGS_SYNC_VERSION';
                INSERT INTO key_value_store (id, value_string) VALUES
                    ('SETTINGS_SYNC_VERSION', 'V7'),
                    ('SETTINGS_SYNC_V7_TOKEN', 'token');
                INSERT INTO key_value_store (id, value_int) VALUES
                    ('SYNC_PUSH_CURSOR_V7', 10),
                    ('SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID', 2);

                INSERT INTO name (id, type, is_customer, is_supplier, code, name) VALUES
                    ('our_name', 'FACILITY', true, true, 'OUR', 'Our store'),
                    ('their_name', 'FACILITY', true, true, 'THEIR', 'Their store'),
                    ('patient', 'PATIENT', false, false, 'PATIENT', 'Patient');
                INSERT INTO name_link (id, name_id) VALUES
                    ('our_name', 'our_name'),
                    ('their_name', 'their_name'),
                    ('patient', 'patient');
                -- A store merged into `our_store` keeps its row, disabled, on the same name
                INSERT INTO store (id, name_link_id, code, site_id, is_disabled) VALUES
                    ('a_merged_store', 'our_name', 'MERGED', 100, true);
                INSERT INTO store (id, name_link_id, code, site_id) VALUES
                    ('our_store', 'our_name', 'OUR', 100),
                    ('their_store', 'their_name', 'THEIR', 200);

                INSERT INTO requisition (id, name_link_id, store_id, requisition_number, type, status, created_datetime, max_months_of_stock, min_months_of_stock) VALUES
                    ('requisition', 'our_name', 'their_store', 1, 'REQUEST', 'DRAFT', '2026-01-01 00:00:00', 3.0, 1.0);
                INSERT INTO invoice (id, name_link_id, name_store_id, store_id, invoice_number, type, status, created_datetime, currency_rate, on_hold, is_cancellation, charges_local_currency, charges_foreign_currency) VALUES
                    ('invoice', 'our_name', 'our_store', 'their_store', 1, 'OUTBOUND_SHIPMENT', 'PICKED', '2026-01-01 00:00:00', 1.0, false, false, 0, 0),
                    ('prescription', 'patient', NULL, 'their_store', 2, 'PRESCRIPTION', 'PICKED', '2026-01-01 00:00:00', 1.0, false, false, 0, 0),
                    ('edited', 'our_name', 'our_store', 'their_store', 3, 'OUTBOUND_SHIPMENT', 'PICKED', '2026-01-01 00:00:00', 1.0, false, false, 0, 0);
                "#,
            )
            .unwrap();

        let delete = |table_name, id| (table_name, id, "DELETE");
        insert_row(
            &connection,
            1,
            delete("requisition", "requisition"),
            "V5_V6",
            "ERROR",
        );
        insert_row(
            &connection,
            2,
            delete("transact", "invoice"),
            "V5_V6",
            "ERROR",
        );
        // The record is no longer here
        insert_row(&connection, 3, delete("transact", "gone"), "V5_V6", "ERROR");
        // Tables the v7 integration on a remote does not take
        insert_row(
            &connection,
            4,
            delete("purchase_order", "a"),
            "V5_V6",
            "ERROR",
        );
        insert_row(
            &connection,
            5,
            delete("purchase_order_line", "a"),
            "V5_V6",
            "ERROR",
        );
        insert_row(
            &connection,
            6,
            delete("transact", "prescription"),
            "V5_V6",
            "ERROR",
        );
        // Sent again over v7 after its delete failed: the delete stays put
        insert_row(
            &connection,
            7,
            delete("transact", "edited"),
            "V5_V6",
            "ERROR",
        );
        insert_row(
            &connection,
            8,
            ("invoice", "edited", "UPSERT"),
            "V7",
            "SUCCESS",
        );

        super::Migrate.migrate(&connection).unwrap();

        assert_eq!(pending(&connection), vec![1, 2, 6]);

        let rewritten: Vec<(
            i32,
            String,
            String,
            i32,
            Option<String>,
            Option<String>,
            Option<String>,
        )> = sync_buffer::table
            .filter(sync_buffer::is_integrated.eq(false))
            .select((
                sync_buffer::cursor,
                sync_buffer::table_name,
                sync_buffer::sync_version,
                sync_buffer::source_site_id,
                sync_buffer::store_id,
                sync_buffer::transfer_store_id,
                sync_buffer::patient_id,
            ))
            .order(sync_buffer::cursor)
            .load(connection.lock().connection())
            .unwrap();
        let v7_row = |cursor,
                      table_name: &str,
                      transfer_store_id: Option<&str>,
                      patient_id: Option<&str>| {
            (
                cursor,
                table_name.to_string(),
                "V7".to_string(),
                2,
                Some("their_store".to_string()),
                transfer_store_id.map(str::to_string),
                patient_id.map(str::to_string),
            )
        };
        assert_eq!(
            rewritten,
            vec![
                v7_row(1, "requisition", Some("our_store"), None),
                v7_row(2, "invoice", Some("our_store"), None),
                v7_row(6, "invoice", None, Some("patient")),
            ]
        );
    }
}
