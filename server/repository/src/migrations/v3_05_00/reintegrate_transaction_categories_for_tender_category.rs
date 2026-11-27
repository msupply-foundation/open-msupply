use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "reintegrate_transaction_categories_for_tender_category"
    }

    /// Integrate legacy mSupply's (4D's) `transaction_category` records again, so the tender
    /// categories (type `te`) become options of the `tender_category` custom field.
    /// `TransactionCategoryTranslation` ignored type `te` before 3.5.0, and a central server
    /// has already marked those records integrated. 4D sends a record again only when someone
    /// edits it, so without this the tender Category field has no options on an upgraded
    /// central server, and the server rejects any category a tender is given.
    ///
    /// Same mechanism as `v3_00_00::reintegrate_transaction_categories_for_custom_field_options`:
    /// every `transaction_category` row goes back to pending, and the next sync replays them
    /// through the translator in cursor order, so a category deleted in 4D ends up deleted
    /// again. The other types' options are only ever written by this translator, so replaying
    /// them writes the same values. The translator only runs on central; a remote ignores the
    /// rows.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                UPDATE sync_buffer
                    SET is_integrated = FALSE,
                        integration_started_datetime = NULL,
                        integration_datetime = NULL,
                        integration_result = NULL,
                        integration_error = NULL
                    WHERE table_name = 'transaction_category';
            "#
        )?;

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        migrations::{v3_04_01::V3_04_01, v3_05_00::V3_05_00, *},
        test_db::*,
    };
    use diesel::{connection::SimpleConnection, prelude::*};

    table! {
        sync_buffer (cursor) {
            cursor -> Integer,
            is_integrated -> Bool,
            integration_started_datetime -> Nullable<Timestamp>,
            integration_datetime -> Nullable<Timestamp>,
            integration_result -> Nullable<Text>,
            integration_error -> Nullable<Text>,
        }
    }

    #[actix_rt::test]
    async fn tender_categories_are_integrated_again() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_reintegrate_transaction_categories_for_tender_category",
            version: Some(V3_04_01.version()),
            ..Default::default()
        })
        .await;
        let row = |cursor: i32, table: &str, data: &str| {
            format!(
                "INSERT INTO sync_buffer (cursor, record_id, received_datetime, integration_started_datetime, integration_datetime, integration_result, integration_error, table_name, action, data, sync_version, source_site_id, is_integrated) \
                 VALUES ({cursor}, 'record_{cursor}', '2026-01-01 00:00:00', '2026-01-01 00:00:01', '2026-01-01 00:00:01', 'IGNORED', 'Unsupported transaction category type', '{table}', 'UPSERT', '{data}', 'V5_V6', 1, TRUE);"
            )
        };
        connection
            .lock()
            .connection()
            .batch_execute(
                &[
                    // 1: a tender category, ignored by the translator before 3.5.0
                    row(
                        1,
                        "transaction_category",
                        r#"{"ID":"record_1","category":"Emergency","type":"te"}"#,
                    ),
                    // 2: an inbound shipment category, replayed with the rest
                    row(
                        2,
                        "transaction_category",
                        r#"{"ID":"record_2","category":"Donation","type":"si"}"#,
                    ),
                    // 3: another table
                    row(3, "store", "{}"),
                ]
                .concat(),
            )
            .unwrap();

        migrate(
            &connection,
            Some(V3_05_00.version()),
            MigrationConfig::default(),
        )
        .unwrap();

        // Pending again, with every trace of the earlier integration cleared
        let pending: Vec<(i32, bool, bool, bool, bool)> = sync_buffer::table
            .filter(sync_buffer::is_integrated.eq(false))
            .select((
                sync_buffer::cursor,
                sync_buffer::integration_started_datetime.is_null(),
                sync_buffer::integration_datetime.is_null(),
                sync_buffer::integration_result.is_null(),
                sync_buffer::integration_error.is_null(),
            ))
            .order(sync_buffer::cursor)
            .load(connection.lock().connection())
            .unwrap();
        assert_eq!(
            pending,
            vec![(1, true, true, true, true), (2, true, true, true, true)]
        );
    }
}
