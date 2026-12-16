use std::any::Any;

use crate::db_diesel::{
    StorageConnection, item_link_row::item_link, name_row::name, period::period_row::period,
    program_requisition::program_row::program, store_row::store, user_row::user_account,
};
use crate::diesel_macros::define_linked_tables;
use crate::repository_error::RepositoryError;

use crate::db_diesel::changelog::changelog::RowOrId;
use crate::{ChangelogRepository, RowActionType};
use crate::{ChangelogSyncType, Delete, SourceSiteId, Upsert};
use chrono::{NaiveDate, NaiveDateTime};
use diesel::prelude::*;
use diesel_derive_enum::DbEnum;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

define_linked_tables! {
    view: requisition = "requisition_view",
    core: requisition_with_links = "requisition",
    struct: RequisitionRow,
    repo: RequisitionRowRepository,
    shared: {
        requisition_number -> Bigint,
        store_id -> Text,
        user_id -> Nullable<Text>,
        #[sql_name = "type"]
        type_ -> crate::db_diesel::requisition::requisition_row::RequisitionTypeMapping,
        #[sql_name = "status"]
        status -> crate::db_diesel::requisition::requisition_row::RequisitionStatusMapping,
        created_datetime -> Timestamp,
        sent_datetime -> Nullable<Timestamp>,
        finalised_datetime -> Nullable<Timestamp>,
        expected_delivery_date -> Nullable<Date>,
        colour -> Nullable<Text>,
        comment -> Nullable<Text>,
        their_reference -> Nullable<Text>,
        max_months_of_stock -> Double,
        min_months_of_stock -> Double,
        approval_status -> Nullable<crate::db_diesel::requisition::requisition_row::ApprovalStatusTypeMapping>,
        linked_requisition_id -> Nullable<Text>,
        program_id -> Nullable<Text>,
        period_id -> Nullable<Text>,
        order_type -> Nullable<Text>,
        is_emergency -> Bool,
        created_from_requisition_id -> Nullable<Text>,
        name_store_id -> Nullable<Text>,
    },
    links: {
        name_link_id -> name_id,
    },
    optional_links: {
        destination_customer_link_id -> destination_customer_id,
    }

}

joinable!(requisition -> name (name_id));
joinable!(requisition -> store (store_id));
joinable!(requisition -> user_account (user_id));
joinable!(requisition -> period (period_id));
joinable!(requisition -> program (program_id));
allow_tables_to_appear_in_same_query!(requisition, item_link);

#[derive(DbEnum, Debug, Clone, PartialEq, Eq, TS, Serialize, Deserialize, Default)]
#[DbValueStyle = "SCREAMING_SNAKE_CASE"]
pub enum RequisitionType {
    #[default]
    Request,
    Response,
    Imprest,
    StockHistory,
}
#[derive(DbEnum, Debug, Clone, PartialEq, Eq, TS, Serialize, Deserialize, Default)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[DbValueStyle = "SCREAMING_SNAKE_CASE"]
pub enum RequisitionStatus {
    #[default]
    Draft,
    New,
    Sent,
    Finalised,
}
#[derive(DbEnum, Debug, Clone, PartialEq, Eq, TS, Serialize, Deserialize)]
#[cfg_attr(test, derive(strum::EnumIter))]
#[DbValueStyle = "SCREAMING_SNAKE_CASE"]
pub enum ApprovalStatusType {
    None,
    Approved,
    Pending,
    Denied,
    AutoApproved,
    ApprovedByAnother,
    DeniedByAnother,
}

#[derive(
    Clone, Queryable, Insertable, AsChangeset, Debug, PartialEq, TS, Serialize, Deserialize, Default,
)]
#[diesel(treat_none_as_null = true)]
#[diesel(table_name = requisition)]
pub struct RequisitionRow {
    pub id: String,
    pub requisition_number: i64,
    pub store_id: String,
    pub user_id: Option<String>,
    #[diesel(column_name = type_)]
    pub r#type: RequisitionType,
    pub status: RequisitionStatus,
    pub created_datetime: NaiveDateTime,
    pub sent_datetime: Option<NaiveDateTime>,
    pub finalised_datetime: Option<NaiveDateTime>,
    pub expected_delivery_date: Option<NaiveDate>,
    pub colour: Option<String>,
    pub comment: Option<String>,
    pub their_reference: Option<String>,
    pub max_months_of_stock: f64,
    pub min_months_of_stock: f64,
    pub approval_status: Option<ApprovalStatusType>,
    pub linked_requisition_id: Option<String>,
    pub program_id: Option<String>,
    pub period_id: Option<String>,
    pub order_type: Option<String>,
    pub is_emergency: bool,
    pub created_from_requisition_id: Option<String>, // for Internal Orders created from a Requisition
    pub name_store_id: Option<String>,
    // Resolved from name_link - must be last to match view column order
    pub name_id: String,
    pub destination_customer_id: Option<String>,
}
pub struct RequisitionRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> RequisitionRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        RequisitionRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &RequisitionRow) -> Result<(), RepositoryError> {
        self._upsert(row)?;
        let changelog = RequisitionRow::generate_changelog(
            RowOrId::Row(row),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn delete(&self, requisition_id: &str) -> Result<(), RepositoryError> {
        let changelog = RequisitionRow::generate_changelog(
            RowOrId::Id(requisition_id),
            self.connection,
            RowActionType::Delete,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)?;

        diesel::delete(
            requisition_with_links::table.filter(requisition_with_links::id.eq(requisition_id)),
        )
        .execute(self.connection.lock().connection())?;

        Ok(())
    }

    pub fn find_one_by_id(&self, id: &str) -> Result<Option<RequisitionRow>, RepositoryError> {
        let result = requisition::table
            .filter(requisition::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// Like `find_one_by_id`, but takes a row-level lock (`SELECT ... FOR NO KEY UPDATE`) on the
    /// requisition row for the rest of the current transaction, so nothing else can change the
    /// row between this read and a write based on it.
    ///
    /// The lock is taken on the `requisition` table (`requisition_with_links`), not on
    /// `requisition_view`, which joins `name_link` and would lock that row too. The row is then
    /// read through the view as usual: under READ COMMITTED that read sees whatever a writer the
    /// lock waited for committed.
    // feature postgres
    #[cfg(feature = "postgres")]
    pub fn find_one_by_id_for_update(
        &self,
        id: &str,
    ) -> Result<Option<RequisitionRow>, RepositoryError> {
        let locked_id: Option<String> = requisition_with_links::table
            .filter(requisition_with_links::id.eq(id))
            .select(requisition_with_links::id)
            // FOR NO KEY UPDATE, not the FOR UPDATE `StocktakeRowRepository` uses: it still
            // conflicts with every UPDATE and DELETE of the row, but not with the KEY SHARE lock a
            // foreign-key check takes. So inserting a line that points at this row doesn't wait
            // for the lock, and taking the lock doesn't wait for such an insert in progress.
            .for_no_key_update()
            .first(self.connection.lock().connection())
            .optional()?;
        match locked_id {
            Some(_) => self.find_one_by_id(id),
            None => Ok(None),
        }
    }

    // feature sqlite
    // SQLite allows only a single write transaction at a time (transactions are opened with
    // `BEGIN IMMEDIATE`), so writers are already serialised and no row-level lock is needed.
    #[cfg(not(feature = "postgres"))]
    pub fn find_one_by_id_for_update(
        &self,
        id: &str,
    ) -> Result<Option<RequisitionRow>, RepositoryError> {
        self.find_one_by_id(id)
    }

    pub fn find_max_requisition_number(
        &self,
        r#type: RequisitionType,
        store_id: &str,
    ) -> Result<Option<i64>, RepositoryError> {
        let result = requisition::table
            .filter(
                requisition::type_
                    .eq(r#type)
                    .and(requisition::store_id.eq(store_id)),
            )
            .select(diesel::dsl::max(requisition::requisition_number))
            .first(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn find_many_by_id(&self, ids: &[String]) -> Result<Vec<RequisitionRow>, RepositoryError> {
        Ok(requisition::table
            .filter(requisition::id.eq_any(ids))
            .load(self.connection.lock().connection())?)
    }

    pub fn check_exists_by_id(&self, id: &str) -> Result<bool, RepositoryError> {
        let exists: bool = diesel::select(diesel::dsl::exists(
            requisition::table.filter(requisition::id.eq(id)),
        ))
        .get_result(self.connection.lock().connection())?;
        Ok(exists)
    }

    /// The stores that hold a requisition linked to this one by a transfer. The link is
    /// checked both ways, as the transfer processor does: the other requisition is the
    /// one this row's `linked_requisition_id` names, or one whose `linked_requisition_id`
    /// names this row.
    pub fn find_linked_store_ids(
        &self,
        requisition: &RequisitionRow,
    ) -> Result<Vec<String>, RepositoryError> {
        let mut query = requisition::table
            .filter(requisition::linked_requisition_id.eq(&requisition.id))
            .select(requisition::store_id)
            .distinct()
            .into_boxed();
        if let Some(linked_requisition_id) = &requisition.linked_requisition_id {
            query = query.or_filter(requisition::id.eq(linked_requisition_id));
        }
        Ok(query.load(self.connection.lock().connection())?)
    }
}

#[derive(Debug, Clone)]
pub struct RequisitionRowDelete(pub String);
impl Delete for RequisitionRowDelete {
    fn delete_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                RequisitionRow::generate_changelog(
                    RowOrId::Id(&self.0),
                    con,
                    RowActionType::Delete,
                    SourceSiteId::SourceSiteId(source_site_id),
                )?
            }
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        diesel::delete(
            requisition_with_links::table.filter(requisition_with_links::id.eq(&self.0)),
        )
        .execute(con.lock().connection())?;
        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }
    // Test only
    fn assert_deleted(&self, con: &StorageConnection) {
        assert_eq!(
            RequisitionRowRepository::new(con).find_one_by_id(&self.0),
            Ok(None)
        )
    }
}

impl Upsert for RequisitionRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        RequisitionRowRepository::new(con)._upsert(self)?;

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                RequisitionRow::generate_changelog(
                    RowOrId::Row(self),
                    con,
                    RowActionType::Upsert,
                    SourceSiteId::SourceSiteId(source_site_id),
                )?
            }
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }

    // Test only
    fn assert_upserted(&self, con: &StorageConnection) {
        assert_eq!(
            RequisitionRowRepository::new(con).find_one_by_id(&self.id),
            Ok(Some(self.clone()))
        )
    }

    fn as_mut_any(&mut self) -> Option<&mut dyn Any> {
        Some(self)
    }
}

impl ApprovalStatusType {
    pub fn is_approved(&self) -> bool {
        matches!(
            self,
            ApprovalStatusType::ApprovedByAnother
                | ApprovalStatusType::AutoApproved
                | ApprovalStatusType::Approved
        )
    }
}

#[cfg(test)]
mod test {
    use std::{
        sync::mpsc,
        thread,
        time::{Duration, Instant},
    };

    use crate::{
        ApprovalStatusType, RequisitionRow, RequisitionRowRepository, RequisitionStatus,
        RequisitionType,
        mock::{
            MockData, MockDataInserts, mock_name_store_a, mock_name_store_b,
            mock_request_draft_requisition_all_fields, mock_store_a, mock_store_b,
        },
        test_db::{setup_all, setup_all_with_data},
    };
    use strum::IntoEnumIterator;

    /// A transfer processor step reads a requisition with `find_one_by_id_for_update`, then
    /// writes it. A second writer that locks the row in the meantime waits until the step
    /// commits, then reads the step's write rather than the row as it was. On Postgres that's the
    /// row lock; on SQLite, `BEGIN IMMEDIATE` lets only one write transaction in at a time.
    #[actix_rt::test]
    async fn find_one_by_id_for_update_holds_the_next_writer_until_commit() {
        let request = RequisitionRow {
            id: "for_update_request".to_string(),
            requisition_number: 1,
            name_id: mock_name_store_b().id,
            store_id: mock_store_a().id,
            r#type: RequisitionType::Request,
            status: RequisitionStatus::Sent,
            ..Default::default()
        };
        let response = RequisitionRow {
            id: "for_update_response".to_string(),
            requisition_number: 2,
            name_id: mock_name_store_a().id,
            store_id: mock_store_b().id,
            r#type: RequisitionType::Response,
            status: RequisitionStatus::Finalised,
            ..Default::default()
        };
        let (_, _, connection_manager, _) = setup_all_with_data(
            "requisition_find_one_by_id_for_update_holds_the_next_writer_until_commit",
            MockDataInserts::none().names().stores(),
            MockData {
                requisitions: vec![request.clone(), response.clone()],
                ..Default::default()
            },
        )
        .await;

        // The step: lock and read the request, take a while, then link it from its copy
        let (locked_sender, locked) = mpsc::channel();
        let step = {
            let connection_manager = connection_manager.clone();
            let request_id = request.id.clone();
            let response_id = response.id.clone();
            thread::spawn(move || {
                let connection = connection_manager.connection().unwrap();
                connection
                    .transaction_sync(|connection| {
                        let repo = RequisitionRowRepository::new(connection);
                        let row = repo.find_one_by_id_for_update(&request_id)?.unwrap();
                        locked_sender.send(Instant::now()).unwrap();
                        thread::sleep(Duration::from_millis(500));
                        repo.upsert_one(&RequisitionRow {
                            linked_requisition_id: Some(response_id),
                            ..row
                        })
                    })
                    .unwrap();
            })
        };

        // The second writer: finalise the request while the step holds it. It's timed from when the
        // step took the lock, not from here, so a slow wake-up of this thread under load can't
        // make the wait look shorter than it was
        let locked_at = locked.recv().unwrap();
        let connection = connection_manager.connection().unwrap();
        connection
            .transaction_sync(|connection| {
                let repo = RequisitionRowRepository::new(connection);
                let row = repo.find_one_by_id_for_update(&request.id)?.unwrap();
                repo.upsert_one(&RequisitionRow {
                    status: RequisitionStatus::Finalised,
                    ..row
                })
            })
            .unwrap();
        let finished_after = locked_at.elapsed();
        step.join().unwrap();

        assert!(
            finished_after >= Duration::from_millis(500),
            "the second writer should finish after the step commits, 500 ms after it took the \
             lock, but finished {finished_after:?} after"
        );
        let request_after = RequisitionRowRepository::new(&connection)
            .find_one_by_id(&request.id)
            .unwrap()
            .unwrap();
        assert_eq!(
            request_after.linked_requisition_id,
            Some(response.id.clone())
        );
        assert_eq!(request_after.status, RequisitionStatus::Finalised);
    }

    #[actix_rt::test]
    async fn approval_status_enum() {
        let (_, connection, _, _) = setup_all(
            "approval_status_enum",
            MockDataInserts::none().names().stores(),
        )
        .await;

        let repo = RequisitionRowRepository::new(&connection);
        // Try upsert all variants of RequisitionRowApprovalStatus, confirm that diesel enums match postgres
        for variant in ApprovalStatusType::iter() {
            let row = RequisitionRow {
                approval_status: Some(variant),
                ..mock_request_draft_requisition_all_fields().requisition
            };
            let result = repo.upsert_one(&row);
            assert!(result.is_ok());

            let result = repo
                .find_one_by_id(&mock_request_draft_requisition_all_fields().requisition.id)
                .unwrap()
                .unwrap();
            assert_eq!(result.approval_status, row.approval_status);
        }

        assert!(ApprovalStatusType::Approved.is_approved());
        assert!(ApprovalStatusType::ApprovedByAnother.is_approved());
        assert!(ApprovalStatusType::AutoApproved.is_approved());
        assert!(!ApprovalStatusType::Denied.is_approved());
        assert!(!ApprovalStatusType::DeniedByAnother.is_approved());
        assert!(!ApprovalStatusType::Pending.is_approved());
        assert!(!ApprovalStatusType::None.is_approved());
    }
}
