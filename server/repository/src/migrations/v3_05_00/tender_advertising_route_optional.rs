use crate::migrations::*;

/// A tender's advertising route can be blank: on a central server connected to Health Supply
/// Hub, a new tender has no route until a user chooses one on the Source tab
/// (spec/procurement/data.md § tender, spec/procurement/sourcing/rules.md § advertising route).
/// Every existing tender keeps its route.
pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "tender_advertising_route_optional"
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
            // SQLite can't drop NOT NULL from a column, so the column is made again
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
