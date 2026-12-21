//! Saving one central record at a time, for the Configure screens of a central server that owns
//! its central data (a standalone central: there is no legacy mSupply behind it).
//!
//! Each save runs the same rules as the central data import (`crate::central_data`), through the
//! `*_errors` and `upsert_*_unchecked` functions beside each table's service, so a record a
//! screen accepts is one the import accepts and the other way round. A rule the import holds
//! across a whole sheet (one home currency, one default store per user) is held here per save.
//!
//! Saved rows reach remote sites through the changelog, as the import's do: nothing here is
//! specific to sync.
//!
//! The shape every module follows is `unit`: `insert_*` and `update_*` take a
//! [`ServiceContext`](crate::service_provider::ServiceContext), build the whole row, check it and
//! save it in one transaction, and return the saved row or the first rule it breaks.

pub mod abbreviation;
pub mod currency;
pub mod diagnosis;
pub mod item;
pub mod item_category;
pub mod item_direction;
pub mod item_store_join;
pub mod item_warning;
pub mod location_type;
pub mod master_list;
pub mod name;
pub mod name_store_join;
pub mod reason_option;
pub mod store;
pub mod store_preference;
pub mod unit;
pub mod user;
pub mod user_permission;
pub mod user_store_join;
pub mod vvm_status;

#[cfg(test)]
pub(crate) mod test_helpers {
    use crate::service_provider::{ServiceContext, ServiceProvider};
    use repository::{
        ChangelogCondition, ChangelogRepository, ChangelogTableName, CursorAndLimit, RowActionType,
        StorageConnection, mock::MockDataInserts, test_db::setup_all,
    };

    /// A context on a new database holding `inserts`.
    pub(crate) async fn context(db_name: &str, inserts: MockDataInserts) -> ServiceContext {
        let (_, _, connection_manager, _) = setup_all(db_name, inserts).await;
        ServiceProvider::new(connection_manager)
            .basic_context()
            .unwrap()
    }

    /// Where the changelog ends now, to pass to `logged_since` after a save.
    pub(crate) fn changelog_mark(connection: &StorageConnection) -> u64 {
        ChangelogRepository::new(connection).max_cursor().unwrap()
    }

    /// The changelog rows written after `mark`, oldest first. A changelog row is what carries a
    /// saved record to remote sites, so every save is checked to write one.
    pub(crate) fn logged_since(
        connection: &StorageConnection,
        mark: u64,
    ) -> Vec<(ChangelogTableName, String, RowActionType)> {
        ChangelogRepository::new(connection)
            .query(
                ChangelogCondition::True(),
                CursorAndLimit {
                    cursor: mark as i64,
                    limit: 1000,
                },
            )
            .unwrap()
            .rows
            .into_iter()
            .map(|row| (row.table_name, row.record_id, row.row_action))
            .collect()
    }
}
