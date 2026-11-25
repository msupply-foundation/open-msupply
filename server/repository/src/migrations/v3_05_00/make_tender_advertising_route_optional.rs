use crate::migrations::*;

pub(crate) struct Migrate;

/// A tender's advertising route is blank until it is chosen: on a central server connected to
/// HSH, a competitive tender starts with no route, and the Source tab asks how it will reach
/// suppliers (spec/procurement/sourcing/rules.md, "Advertising route"). Every tender so far keeps
/// the route it has.
impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "make_tender_advertising_route_optional"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        if cfg!(feature = "postgres") {
            sql!(
                connection,
                r#"
                    ALTER TABLE tender ALTER COLUMN advertising_route DROP NOT NULL;
                "#
            )?;
        } else {
            // SQLite can't drop a NOT NULL constraint, so the column is replaced. Other tables
            // refer to the tender's id, not this column, so the table itself stays.
            sql!(
                connection,
                r#"
                    ALTER TABLE tender RENAME COLUMN advertising_route TO advertising_route_old;
                    ALTER TABLE tender ADD COLUMN advertising_route TEXT;
                    UPDATE tender SET advertising_route = advertising_route_old;
                    ALTER TABLE tender DROP COLUMN advertising_route_old;
                "#
            )?;
        }

        Ok(())
    }
}
