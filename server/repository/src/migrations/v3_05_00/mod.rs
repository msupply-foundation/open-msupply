use super::{Migration, MigrationFragment, version::Version};
use crate::StorageConnection;

mod add_tender_activity_log_types;
mod add_tender_report_context;
mod add_tender_tables;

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
            Box::new(add_tender_tables::Migrate),
            Box::new(add_tender_activity_log_types::Migrate),
            Box::new(add_tender_report_context::Migrate),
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
    }
}
