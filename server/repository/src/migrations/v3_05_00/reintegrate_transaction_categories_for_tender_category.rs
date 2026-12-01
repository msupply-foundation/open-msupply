use crate::migrations::*;
use diesel::{prelude::*, sql_query, sql_types::Text};

pub(crate) struct Migrate;

#[derive(QueryableByName)]
struct CategoryRecord {
    #[diesel(sql_type = Text)]
    record_id: String,
    #[diesel(sql_type = Text)]
    data: String,
}

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "reintegrate_transaction_categories_for_tender_category"
    }

    /// Integrate legacy mSupply's (4D's) tender categories (`transaction_category` records of
    /// type `te`) again, so they become options of the `tender_category` custom field.
    /// `TransactionCategoryTranslation` ignored type `te` before 3.5.0, and a central server
    /// has already marked those records integrated. 4D sends a record again only when someone
    /// edits it, so without this the tender Category field has no options on an upgraded
    /// central server, and the server rejects any category a tender is given.
    ///
    /// Every record of a tender category goes back to pending, its deletes included, and the
    /// next sync replays them through the translator in cursor order, so a category deleted in
    /// 4D ends up deleted again. Only tender categories are replayed: the translator already
    /// integrated the other types, and replaying a deleted one would give its option the date
    /// of the upgrade as its deletion date. A delete record doesn't say its type, so tender
    /// categories are found from their other records. The translator only runs on central; a
    /// remote ignores the rows.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        let records: Vec<CategoryRecord> = sql_query(
            "SELECT record_id, data FROM sync_buffer WHERE table_name = 'transaction_category'",
        )
        .load(connection.lock().connection())?;
        let mut tender_category_ids: Vec<String> = records
            .into_iter()
            .filter(|record| {
                serde_json::from_str::<serde_json::Value>(&record.data)
                    .ok()
                    .and_then(|data| data.get("type")?.as_str().map(|r#type| r#type == "te"))
                    .unwrap_or(false)
            })
            .map(|record| record.record_id)
            .collect();
        tender_category_ids.sort();
        tender_category_ids.dedup();

        for record_id in tender_category_ids {
            sql_query(
                r#"
                    UPDATE sync_buffer
                        SET is_integrated = FALSE,
                            integration_started_datetime = NULL,
                            integration_datetime = NULL,
                            integration_result = NULL,
                            integration_error = NULL
                        WHERE table_name = 'transaction_category' AND record_id = $1
                "#,
            )
            .bind::<Text, _>(&record_id)
            .execute(connection.lock().connection())?;
        }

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
        let row = |cursor: i32, record_id: &str, table: &str, action: &str, data: &str| {
            format!(
                "INSERT INTO sync_buffer (cursor, record_id, received_datetime, integration_started_datetime, integration_datetime, integration_result, integration_error, table_name, action, data, sync_version, source_site_id, is_integrated) \
                 VALUES ({cursor}, '{record_id}', '2026-01-01 00:00:00', '2026-01-01 00:00:01', '2026-01-01 00:00:01', 'IGNORED', 'Unsupported transaction category type', '{table}', '{action}', '{data}', 'V5_V6', 1, TRUE);"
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
                        "tender",
                        "transaction_category",
                        "UPSERT",
                        r#"{"ID":"tender","category":"Emergency","type":"te"}"#,
                    ),
                    // 2: an inbound shipment category, already integrated
                    row(
                        2,
                        "donation",
                        "transaction_category",
                        "UPSERT",
                        r#"{"ID":"donation","category":"Donation","type":"si"}"#,
                    ),
                    // 3: another table
                    row(3, "store", "store", "UPSERT", "{}"),
                    // 4: the tender category deleted in 4D, a record that doesn't say its type
                    row(4, "tender", "transaction_category", "DELETE", "{}"),
                    // 5: the inbound shipment category deleted in 4D
                    row(5, "donation", "transaction_category", "DELETE", "{}"),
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
        // Only the tender category's records, its delete included
        assert_eq!(
            pending,
            vec![(1, true, true, true, true), (4, true, true, true, true)]
        );
    }
}
