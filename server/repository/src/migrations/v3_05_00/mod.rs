use super::{Migration, MigrationFragment, version::Version};
use crate::StorageConnection;

mod add_consumption_estimate_table;
mod add_hsh_settings_key_type;
mod add_instant_to_calendar_date_function;
mod add_item_trim_code_index;
mod add_location_type_fk_indexes;
mod add_location_type_trim_code_index;
mod add_master_list_trim_indexes;
mod add_name_hsh_id;
mod add_name_reference_indexes;
mod add_name_trim_code_index;
mod add_patient_search_indexes;
mod add_standalone_central_admin_key_pg_enum;
mod add_tender_activity_log_types;
mod add_tender_hsh_download;
mod add_tender_hsh_upload;
mod add_tender_hsh_upload_started;
mod add_tender_report_context;
mod add_tender_tables;
mod add_unit_lower_trim_name_index;
mod add_user_deleted_datetime;
mod add_user_lower_trim_username_index;
mod drop_unused_name_indexes;
mod make_tender_advertising_route_optional;
mod make_tender_quote_delivery_method_optional;
mod record_standalone_central_admin;
mod reintegrate_user_store_for_tender_permissions;
mod requeue_failed_v7_central_data_deletes;

pub(crate) struct V3_05_00;

impl Migration for V3_05_00 {
    fn version(&self) -> Version {
        Version::from_str("3.5.0")
    }

    fn migrate(&self, _connection: &StorageConnection) -> anyhow::Result<()> {
        Ok(())
    }

    fn migrate_fragments(&self) -> Vec<Box<dyn MigrationFragment>> {
        vec![
            Box::new(add_consumption_estimate_table::Migrate),
            Box::new(add_patient_search_indexes::Migrate),
            Box::new(drop_unused_name_indexes::Migrate),
            Box::new(add_location_type_fk_indexes::Migrate),
            Box::new(add_location_type_trim_code_index::Migrate),
            Box::new(add_unit_lower_trim_name_index::Migrate),
            Box::new(add_item_trim_code_index::Migrate),
            Box::new(add_standalone_central_admin_key_pg_enum::Migrate),
            Box::new(record_standalone_central_admin::Migrate),
            Box::new(add_user_deleted_datetime::Migrate),
            Box::new(add_user_lower_trim_username_index::Migrate),
            Box::new(add_master_list_trim_indexes::Migrate),
            Box::new(add_name_trim_code_index::Migrate),
            Box::new(add_name_reference_indexes::Migrate),
            Box::new(add_tender_tables::Migrate),
            Box::new(add_tender_activity_log_types::Migrate),
            Box::new(add_tender_report_context::Migrate),
            Box::new(add_hsh_settings_key_type::Migrate),
            Box::new(add_instant_to_calendar_date_function::Migrate),
            Box::new(add_name_hsh_id::Migrate),
            Box::new(make_tender_advertising_route_optional::Migrate),
            Box::new(requeue_failed_v7_central_data_deletes::Migrate),
            Box::new(reintegrate_user_store_for_tender_permissions::Migrate),
            Box::new(add_tender_hsh_upload::Migrate),
            Box::new(add_tender_hsh_upload_started::Migrate),
            Box::new(add_tender_hsh_download::Migrate),
            Box::new(make_tender_quote_delivery_method_optional::Migrate),
        ]
    }
}

#[cfg(test)]
mod test {
    #[actix_rt::test]
    async fn migration_3_05_00() {
        use crate::migrations::*;
        use crate::test_db::*;
        use v3_04_01::V3_04_01;
        use v3_05_00::V3_05_00;

        let previous_version = V3_04_01.version();
        let version = V3_05_00.version();

        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: &format!("migration_{version}"),
            version: Some(previous_version.clone()),
            ..Default::default()
        })
        .await;

        // Run this migration
        migrate(
            &connection,
            Some(version.clone()),
            MigrationConfig::default(),
        )
        .unwrap();
        assert_eq!(get_database_version(&connection), version);

        // A tender document belongs to at most one of the tender's parts
        let run = |statement: &str| {
            use diesel::{RunQueryDsl, sql_query};
            sql_query(statement)
                .execute(connection.lock().connection())
                .map_err(|e| e.to_string())
        };
        run("INSERT INTO name (id, type, is_customer, is_supplier, code, name) VALUES ('tender_supplier_name', 'FACILITY', false, true, 'SUP', 'Supplier');").unwrap();
        run("INSERT INTO name_link (id, name_id) VALUES ('tender_supplier_name', 'tender_supplier_name');").unwrap();
        run("INSERT INTO store (id, name_link_id, code, site_id) VALUES ('tender_store', 'tender_supplier_name', 'TENDER', 1);").unwrap();
        run("INSERT INTO user_account (id, username, hashed_password) VALUES ('tender_user', 'tender_user', 'x');").unwrap();
        run(
            "INSERT INTO tender (id, store_id, tender_number, status, sourcing_type, advertising_route, workflow, created_datetime, created_by) VALUES ('tender_a', 'tender_store', 1, 'PLANNING', 'COMPETITIVE', 'OTHER', 'STANDARD', '2026-01-01 00:00:00', 'tender_user');",
        )
        .unwrap();
        // A tender's route is blank until it is chosen, and a tender keeps the route it had
        run("INSERT INTO tender (id, store_id, tender_number, status, sourcing_type, workflow, created_datetime, created_by) VALUES ('tender_no_route', 'tender_store', 2, 'PLANNING', 'COMPETITIVE', 'STANDARD', '2026-01-01 00:00:00', 'tender_user');").unwrap();
        assert_eq!(
            run(
                "UPDATE tender SET description = 'Kept' WHERE id = 'tender_a' AND advertising_route = 'OTHER';"
            ),
            Ok(1)
        );
        run("INSERT INTO tender_supplier (id, tender_id, supplier_name_link_id, added_by) VALUES ('tender_supplier_a', 'tender_a', 'tender_supplier_name', 'USER');").unwrap();
        run("INSERT INTO tender_contract (id, tender_supplier_id) VALUES ('tender_contract_a', 'tender_supplier_a');").unwrap();

        run("INSERT INTO tender_document (id, tender_id, purpose) VALUES ('doc_tender', 'tender_a', 'INTERNAL');").unwrap();
        run("INSERT INTO tender_document (id, tender_id, tender_supplier_id, purpose) VALUES ('doc_supplier', 'tender_a', 'tender_supplier_a', 'FROM_SUPPLIER');").unwrap();
        assert!(
            run("INSERT INTO tender_document (id, tender_id, tender_supplier_id, tender_contract_id, purpose) VALUES ('doc_two_owners', 'tender_a', 'tender_supplier_a', 'tender_contract_a', 'NEGOTIATION');").is_err()
        );

        // A supplier is invited to a tender at most once, and has at most one contract
        assert!(
            run("INSERT INTO tender_supplier (id, tender_id, supplier_name_link_id, added_by) VALUES ('tender_supplier_b', 'tender_a', 'tender_supplier_name', 'USER');").is_err()
        );
        assert!(
            run("INSERT INTO tender_contract (id, tender_supplier_id) VALUES ('tender_contract_b', 'tender_supplier_a');").is_err()
        );

        // The columns the stages add: a tender's rates confirmation, a line's quantity, details
        // and evaluation, an invited supplier's response details, and a quote's offer and
        // evaluation
        run("UPDATE tender SET exchange_rates_confirmed_datetime = '2026-01-02 00:00:00' WHERE id = 'tender_a';").unwrap();
        // When the tender's upload to HSH completed, and who uploaded it
        run("UPDATE tender SET hsh_uploaded_datetime = '2026-01-02 00:00:00', hsh_uploaded_by = 'tender_user' WHERE id = 'tender_a';").unwrap();
        // When the tender's upload to HSH started
        run("UPDATE tender SET hsh_upload_started_datetime = '2026-01-02 00:00:00' WHERE id = 'tender_a';").unwrap();
        run("UPDATE tender SET advertising_route = 'HSH' WHERE id = 'tender_no_route';").unwrap();
        run("INSERT INTO item (id, name, code, default_pack_size, type, legacy_record) VALUES ('tender_item', 'Item', 'ITEM', 1, 'STOCK', '');").unwrap();
        run("INSERT INTO item_link (id, item_id) VALUES ('tender_item', 'tender_item');").unwrap();
        run("INSERT INTO tender_line (id, tender_id, item_link_id, line_number, pack_size, number_of_packs, total_quantity, supply_conditions, internal_comment, estimated_price_per_unit, evaluation_note) VALUES ('tender_line_a', 'tender_a', 'tender_item', 1, 10.5, 3, 31.5, 'Cold chain', 'Note', 0.25, 'Evaluated');").unwrap();
        // A line is ranked by cost unless set otherwise
        assert_eq!(
            run(
                "UPDATE tender_line SET evaluation_note = 'Checked' WHERE id = 'tender_line_a' AND is_ranked_by_hand = false;"
            ),
            Ok(1)
        );
        run("UPDATE tender_supplier SET date_responded = '2026-01-03', supplier_reference = 'REF', valid_until_date = '2026-06-30', supplier_comment = 'Comment', notes = 'Notes', quotes_file_name = 'quotes.xlsx', quotes_loaded_datetime = '2026-01-03 10:00:00' WHERE id = 'tender_supplier_a';").unwrap();
        run("INSERT INTO currency (id, rate, code, is_home_currency) VALUES ('tender_currency', 1.0, 'TND', false);").unwrap();

        let quote_columns = [
            ("offered_number_of_packs", "2"),
            ("offered_pack_size", "10"),
            ("price_per_pack", "4.5"),
            ("currency_id", "'tender_currency'"),
            ("shelf_life", "'24 months'"),
            ("manufacturer", "'Maker'"),
            ("manufacturer_lead_time_weeks", "4"),
            ("delivery_time_weeks", "2"),
        ];
        let insert_quote = |id: &str, skip: Option<&str>| {
            let (names, values): (Vec<&str>, Vec<&str>) = quote_columns
                .iter()
                .filter(|(name, _)| Some(*name) != skip)
                .cloned()
                .unzip();
            run(&format!(
                "INSERT INTO tender_quote (id, tender_supplier_id, tender_line_id, evaluation_outcome, {}) VALUES ('{id}', 'tender_supplier_a', 'tender_line_a', 'NOT_EVALUATED', {});",
                names.join(", "),
                values.join(", ")
            ))
        };
        insert_quote("tender_quote_a", None).unwrap();
        // The delivery method is blank where the supplier gave none that reads as sea, air or
        // road, and keeps a method it is given
        assert_eq!(
            run(
                "UPDATE tender_quote SET delivery_method = 'SEA' WHERE id = 'tender_quote_a' AND delivery_method IS NULL;"
            ),
            Ok(1)
        );
        // The adjustment starts at 0
        assert_eq!(
            run(
                "UPDATE tender_quote SET evaluator_comment = 'ok' WHERE id = 'tender_quote_a' AND price_adjustment_percent = 0;"
            ),
            Ok(1)
        );
        // Each offer column the supplier must give is required
        for (index, (column, _)) in quote_columns.iter().enumerate() {
            assert!(
                insert_quote(&format!("tender_quote_without_{index}"), Some(column)).is_err(),
                "{column} must be required"
            );
        }
        // A quote's currency is one open mSupply has
        assert!(
            run("INSERT INTO tender_quote (id, tender_supplier_id, tender_line_id, evaluation_outcome, offered_number_of_packs, offered_pack_size, price_per_pack, currency_id, shelf_life, manufacturer, manufacturer_lead_time_weeks, delivery_time_weeks, delivery_method) VALUES ('tender_quote_bad_currency', 'tender_supplier_a', 'tender_line_a', 'NOT_EVALUATED', 1, 1, 1, 'no_such_currency', 'x', 'x', 1, 1, 'AIR');").is_err()
        );
    }
}
