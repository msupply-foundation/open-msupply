use crate::{
    NullableUpdate, nullable_update,
    service_provider::ServiceContext,
    vvm::vvm_status::upsert::{
        UpsertVVMStatusError, upsert_vvm_status_unchecked, vvm_status_errors,
    },
};
use repository::{
    RepositoryError, StorageConnection,
    vvm_status::vvm_status_row::{VVMStatusRow, VVMStatusRowRepository},
};

pub struct InsertVVMStatus {
    pub id: String,
    pub description: String,
    pub code: String,
    /// The order stock is picked in, lowest first.
    pub priority: i32,
    pub unusable: bool,
    pub reason_id: Option<String>,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateVVMStatus {
    pub id: String,
    pub description: Option<String>,
    pub code: Option<String>,
    pub priority: Option<i32>,
    pub unusable: Option<bool>,
    pub reason_id: Option<NullableUpdate<String>>,
    /// A status is never deleted, as stock and its history refer to it: it's made inactive.
    pub is_active: Option<bool>,
}

#[derive(Debug, PartialEq)]
pub enum SaveVVMStatusError {
    VVMStatusAlreadyExists,
    VVMStatusDoesNotExist,
    /// The first rule the status breaks, in the order `vvm_status_errors` checks them.
    Rule(UpsertVVMStatusError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveVVMStatusError {
    fn from(error: RepositoryError) -> Self {
        SaveVVMStatusError::DatabaseError(error)
    }
}

/// Every VVM status, inactive ones too, by priority then code.
pub fn vvm_statuses(ctx: &ServiceContext) -> Result<Vec<VVMStatusRow>, RepositoryError> {
    VVMStatusRowRepository::new(&ctx.connection).find_all()
}

pub fn insert_vvm_status(
    ctx: &ServiceContext,
    input: InsertVVMStatus,
) -> Result<VVMStatusRow, SaveVVMStatusError> {
    ctx.connection
        .transaction_sync(|connection| {
            if VVMStatusRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveVVMStatusError::VVMStatusAlreadyExists);
            }
            let InsertVVMStatus {
                id,
                description,
                code,
                priority,
                unusable,
                reason_id,
            } = input;
            let row = VVMStatusRow {
                id,
                description,
                code,
                priority,
                is_active: true,
                unusable,
                reason_id,
            };
            save(connection, row)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_vvm_status(
    ctx: &ServiceContext,
    input: UpdateVVMStatus,
) -> Result<VVMStatusRow, SaveVVMStatusError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = VVMStatusRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveVVMStatusError::VVMStatusDoesNotExist);
            };
            let UpdateVVMStatus {
                id: _,
                description,
                code,
                priority,
                unusable,
                reason_id,
                is_active,
            } = input;
            let row = VVMStatusRow {
                description: description.unwrap_or(saved.description),
                code: code.unwrap_or(saved.code),
                priority: priority.unwrap_or(saved.priority),
                is_active: is_active.unwrap_or(saved.is_active),
                unusable: unusable.unwrap_or(saved.unusable),
                reason_id: nullable_update(&reason_id, saved.reason_id),
                id: saved.id,
            };
            save(connection, row)
        })
        .map_err(|error| error.to_inner_error())
}

fn save(
    connection: &StorageConnection,
    row: VVMStatusRow,
) -> Result<VVMStatusRow, SaveVVMStatusError> {
    if let Some(error) = vvm_status_errors(connection, &row)?.into_iter().next() {
        return Err(SaveVVMStatusError::Rule(error));
    }
    upsert_vvm_status_unchecked(connection, &row)?;
    Ok(row)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{
        ChangelogTableName, RowActionType,
        mock::MockDataInserts,
        reason_option_row::{ReasonOptionRow, ReasonOptionRowRepository, ReasonOptionType},
    };

    fn stage_one() -> InsertVVMStatus {
        InsertVVMStatus {
            id: "vvm1".to_string(),
            description: "Stage 1".to_string(),
            code: "VVM1".to_string(),
            priority: 1,
            unusable: false,
            reason_id: None,
        }
    }

    #[actix_rt::test]
    async fn a_new_status_is_saved_active_and_logged_for_sync() {
        let ctx = context("central_records_vvm_status_insert", MockDataInserts::none()).await;
        let mark = changelog_mark(&ctx.connection);

        let status = insert_vvm_status(&ctx, stage_one()).unwrap();

        assert_eq!(
            status,
            VVMStatusRow {
                id: "vvm1".to_string(),
                description: "Stage 1".to_string(),
                code: "VVM1".to_string(),
                priority: 1,
                is_active: true,
                unusable: false,
                reason_id: None,
            }
        );
        assert_eq!(
            VVMStatusRowRepository::new(&ctx.connection)
                .find_one_by_id("vvm1")
                .unwrap(),
            Some(status)
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::VVMStatus,
                "vvm1".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            insert_vvm_status(&ctx, stage_one()),
            Err(SaveVVMStatusError::VVMStatusAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given() {
        let ctx = context("central_records_vvm_status_update", MockDataInserts::none()).await;
        ReasonOptionRowRepository::new(&ctx.connection)
            .upsert_one(&ReasonOptionRow {
                id: "expired".to_string(),
                r#type: ReasonOptionType::ClosedVialWastage,
                is_active: true,
                reason: "VVM expired".to_string(),
            })
            .unwrap();
        insert_vvm_status(&ctx, stage_one()).unwrap();

        let linked = update_vvm_status(
            &ctx,
            UpdateVVMStatus {
                id: "vvm1".to_string(),
                unusable: Some(true),
                reason_id: Some(NullableUpdate {
                    value: Some("expired".to_string()),
                }),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(linked.description, "Stage 1");
        assert_eq!(linked.code, "VVM1");
        assert_eq!(linked.priority, 1);
        assert!(linked.unusable);
        assert_eq!(linked.reason_id, Some("expired".to_string()));

        let cleared = update_vvm_status(
            &ctx,
            UpdateVVMStatus {
                id: "vvm1".to_string(),
                reason_id: Some(NullableUpdate { value: None }),
                is_active: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(cleared.unusable);
        assert_eq!(cleared.reason_id, None);
        assert!(!cleared.is_active);

        assert_eq!(
            update_vvm_status(
                &ctx,
                UpdateVVMStatus {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveVVMStatusError::VVMStatusDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn the_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = context("central_records_vvm_status_rules", MockDataInserts::none()).await;
        insert_vvm_status(&ctx, stage_one()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                InsertVVMStatus {
                    id: "a".to_string(),
                    description: " ".to_string(),
                    code: "VVM2".to_string(),
                    ..stage_one()
                },
                UpsertVVMStatusError::DescriptionRequired,
            ),
            (
                InsertVVMStatus {
                    id: "a".to_string(),
                    code: "".to_string(),
                    ..stage_one()
                },
                UpsertVVMStatusError::CodeRequired,
            ),
            (
                InsertVVMStatus {
                    id: "a".to_string(),
                    code: "VVM2".to_string(),
                    reason_id: Some("missing".to_string()),
                    ..stage_one()
                },
                UpsertVVMStatusError::ReasonDoesNotExist,
            ),
            (
                InsertVVMStatus {
                    id: "a".to_string(),
                    ..stage_one()
                },
                UpsertVVMStatusError::DuplicateCode {
                    other_id: "vvm1".to_string(),
                },
            ),
        ] {
            assert_eq!(
                insert_vvm_status(&ctx, input),
                Err(SaveVVMStatusError::Rule(error))
            );
        }
        assert_eq!(vvm_statuses(&ctx).unwrap().len(), 1);
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn statuses_are_listed_by_priority_then_code_inactive_ones_too() {
        let ctx = context("central_records_vvm_status_list", MockDataInserts::none()).await;
        for (id, code, priority) in [("c", "VVM3", 2), ("b", "VVM2", 1), ("a", "VVM1", 1)] {
            insert_vvm_status(
                &ctx,
                InsertVVMStatus {
                    id: id.to_string(),
                    code: code.to_string(),
                    priority,
                    ..stage_one()
                },
            )
            .unwrap();
        }
        update_vvm_status(
            &ctx,
            UpdateVVMStatus {
                id: "a".to_string(),
                is_active: Some(false),
                ..Default::default()
            },
        )
        .unwrap();

        let ids: Vec<String> = vvm_statuses(&ctx)
            .unwrap()
            .into_iter()
            .map(|status| status.id)
            .collect();
        assert_eq!(ids, vec!["a", "b", "c"]);
    }
}
