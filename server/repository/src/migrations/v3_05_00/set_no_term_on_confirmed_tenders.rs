use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "set_no_term_on_confirmed_tenders"
    }

    /// A tender's term is blank until one is chosen, and No term is a choice of its own,
    /// `NO_TERM`. Before 3.5.0, a blank term meant No term, and a tender could be confirmed
    /// with it, so a tender that has been confirmed with a blank term had No term: it gets
    /// `NO_TERM`.
    /// A tender still in Planning keeps its blank term, so the user chooses one before
    /// confirming it. The term is text in both databases, so `NO_TERM` needs no new enum value.
    ///
    /// Tenders don't sync, so there is nothing to tell other sites.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                UPDATE tender SET term = 'NO_TERM'
                WHERE term IS NULL AND status <> 'PLANNING';
            "#
        )?;

        Ok(())
    }
}

#[cfg(test)]
mod test {
    use crate::migrations::*;
    use crate::test_db::*;
    use diesel::{RunQueryDsl, sql_query};
    use v3_05_00::V3_05_00;

    #[derive(QueryableByName, Debug, PartialEq)]
    struct TenderTerm {
        #[diesel(sql_type = diesel::sql_types::Text)]
        id: String,
        #[diesel(sql_type = diesel::sql_types::Nullable<diesel::sql_types::Text>)]
        term: Option<String>,
    }

    fn tender(id: &str, term: Option<&str>) -> TenderTerm {
        TenderTerm {
            id: id.to_string(),
            term: term.map(str::to_string),
        }
    }

    #[actix_rt::test]
    async fn migrate_set_no_term_on_confirmed_tenders() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migrate_set_no_term_on_confirmed_tenders",
            version: Some(V3_05_00.version()),
            ..Default::default()
        })
        .await;
        let run = |statement: &str| {
            sql_query(statement)
                .execute(connection.lock().connection())
                .unwrap();
        };
        run(
            "INSERT INTO name (id, type, is_customer, is_supplier, code, name) VALUES ('no_term_name', 'FACILITY', false, true, 'NT', 'No term');",
        );
        run("INSERT INTO name_link (id, name_id) VALUES ('no_term_name', 'no_term_name');");
        run(
            "INSERT INTO store (id, name_link_id, code, site_id) VALUES ('no_term_store', 'no_term_name', 'NT', 1);",
        );
        run(
            "INSERT INTO user_account (id, username, hashed_password) VALUES ('no_term_user', 'no_term_user', 'x');",
        );
        let insert = |id: &str, number: i32, status: &str, term: &str| {
            run(&format!(
                "INSERT INTO tender (id, store_id, tender_number, status, sourcing_type, term, workflow, created_datetime, created_by) VALUES ('{id}', 'no_term_store', {number}, '{status}', 'COMPETITIVE', {term}, 'STANDARD', '2026-01-01 00:00:00', 'no_term_user');"
            ));
        };
        insert("planning_blank", 1, "PLANNING", "NULL");
        insert("confirmed_blank", 2, "CONFIRMED", "NULL");
        insert("finalised_blank", 3, "FINALISED", "NULL");
        insert("confirmed_one_off", 4, "CONFIRMED", "'ONE_OFF'");

        super::Migrate.migrate(&connection).unwrap();

        let tenders: Vec<TenderTerm> =
            sql_query("SELECT id, term FROM tender ORDER BY tender_number")
                .load(connection.lock().connection())
                .unwrap();
        assert_eq!(
            tenders,
            vec![
                tender("planning_blank", None),
                tender("confirmed_blank", Some("NO_TERM")),
                tender("finalised_blank", Some("NO_TERM")),
                tender("confirmed_one_off", Some("ONE_OFF")),
            ]
        );
    }
}
