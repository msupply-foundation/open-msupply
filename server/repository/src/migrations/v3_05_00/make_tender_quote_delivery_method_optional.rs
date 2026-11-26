use crate::migrations::*;

pub(crate) struct Migrate;

/// A quote's delivery method is blank when the supplier didn't give one that reads as sea, air or
/// road: Health Supply Hub holds the method as free text, and a download keeps HSH's words in the
/// lead-time comment rather than guess (spec/procurement/hsh/rules.md, "Downloading quotes").
/// Every quote so far keeps the method it has.
impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "make_tender_quote_delivery_method_optional"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        if cfg!(feature = "postgres") {
            sql!(
                connection,
                r#"
                    ALTER TABLE tender_quote ALTER COLUMN delivery_method DROP NOT NULL;
                "#
            )?;
        } else {
            // SQLite can't drop a NOT NULL constraint, so the column is replaced. Other tables
            // refer to the quote's id, not this column, and no index covers it, so the table
            // itself stays.
            sql!(
                connection,
                r#"
                    ALTER TABLE tender_quote RENAME COLUMN delivery_method TO delivery_method_old;
                    ALTER TABLE tender_quote ADD COLUMN delivery_method TEXT;
                    UPDATE tender_quote SET delivery_method = delivery_method_old;
                    ALTER TABLE tender_quote DROP COLUMN delivery_method_old;
                "#
            )?;
        }

        Ok(())
    }
}
