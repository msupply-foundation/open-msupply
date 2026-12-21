use crate::{
    reason_option::{
        UpsertReasonOptionError, reason_option_errors, upsert_reason_option_unchecked,
    },
    service_provider::ServiceContext,
};
use repository::{
    RepositoryError, StorageConnection,
    reason_option_row::{ReasonOptionRow, ReasonOptionRowRepository, ReasonOptionType},
};

pub struct InsertReasonOption {
    pub id: String,
    pub r#type: ReasonOptionType,
    pub reason: String,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateReasonOption {
    pub id: String,
    pub r#type: Option<ReasonOptionType>,
    pub reason: Option<String>,
    /// A reason is never deleted, as remote sites can't apply a delete and history refers to it:
    /// it's made inactive.
    pub is_active: Option<bool>,
}

#[derive(Debug, PartialEq)]
pub enum SaveReasonOptionError {
    ReasonOptionAlreadyExists,
    ReasonOptionDoesNotExist,
    /// The first rule the reason breaks, in the order `reason_option_errors` checks them.
    Rule(UpsertReasonOptionError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveReasonOptionError {
    fn from(error: RepositoryError) -> Self {
        SaveReasonOptionError::DatabaseError(error)
    }
}

/// Every reason, inactive ones too, by type then reason text.
pub fn reason_options(ctx: &ServiceContext) -> Result<Vec<ReasonOptionRow>, RepositoryError> {
    let mut reasons = ReasonOptionRowRepository::new(&ctx.connection).find_all()?;
    // Types in the order the enum lists them.
    reasons.sort_by_key(|reason| (type_order(&reason.r#type), reason.reason.to_lowercase()));
    Ok(reasons)
}

pub fn insert_reason_option(
    ctx: &ServiceContext,
    input: InsertReasonOption,
) -> Result<ReasonOptionRow, SaveReasonOptionError> {
    ctx.connection
        .transaction_sync(|connection| {
            if ReasonOptionRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveReasonOptionError::ReasonOptionAlreadyExists);
            }
            let InsertReasonOption { id, r#type, reason } = input;
            let row = ReasonOptionRow {
                id,
                r#type,
                is_active: true,
                reason,
            };
            save(connection, row)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_reason_option(
    ctx: &ServiceContext,
    input: UpdateReasonOption,
) -> Result<ReasonOptionRow, SaveReasonOptionError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) =
                ReasonOptionRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveReasonOptionError::ReasonOptionDoesNotExist);
            };
            let UpdateReasonOption {
                id: _,
                r#type,
                reason,
                is_active,
            } = input;
            let row = ReasonOptionRow {
                r#type: r#type.unwrap_or(saved.r#type),
                is_active: is_active.unwrap_or(saved.is_active),
                reason: reason.unwrap_or(saved.reason),
                id: saved.id,
            };
            save(connection, row)
        })
        .map_err(|error| error.to_inner_error())
}

fn save(
    connection: &StorageConnection,
    row: ReasonOptionRow,
) -> Result<ReasonOptionRow, SaveReasonOptionError> {
    if let Some(error) = reason_option_errors(connection, &row)?.into_iter().next() {
        return Err(SaveReasonOptionError::Rule(error));
    }
    upsert_reason_option_unchecked(connection, &row)?;
    Ok(row)
}

fn type_order(r#type: &ReasonOptionType) -> u8 {
    use ReasonOptionType::*;
    match r#type {
        PositiveInventoryAdjustment => 0,
        NegativeInventoryAdjustment => 1,
        OpenVialWastage => 2,
        ClosedVialWastage => 3,
        ReturnReason => 4,
        RequisitionLineVariance => 5,
        ShipmentVariance => 6,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{ChangelogTableName, RowActionType, mock::MockDataInserts};

    fn damaged() -> InsertReasonOption {
        InsertReasonOption {
            id: "damaged".to_string(),
            r#type: ReasonOptionType::ReturnReason,
            reason: "Damaged".to_string(),
        }
    }

    #[actix_rt::test]
    async fn a_new_reason_is_saved_active_and_logged_for_sync() {
        let ctx = context(
            "central_records_reason_option_insert",
            MockDataInserts::none(),
        )
        .await;
        let mark = changelog_mark(&ctx.connection);

        let reason = insert_reason_option(&ctx, damaged()).unwrap();

        assert_eq!(
            reason,
            ReasonOptionRow {
                id: "damaged".to_string(),
                r#type: ReasonOptionType::ReturnReason,
                is_active: true,
                reason: "Damaged".to_string(),
            }
        );
        assert_eq!(
            ReasonOptionRowRepository::new(&ctx.connection)
                .find_one_by_id("damaged")
                .unwrap(),
            Some(reason)
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::ReasonOption,
                "damaged".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            insert_reason_option(&ctx, damaged()),
            Err(SaveReasonOptionError::ReasonOptionAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given() {
        let ctx = context(
            "central_records_reason_option_update",
            MockDataInserts::none(),
        )
        .await;
        insert_reason_option(&ctx, damaged()).unwrap();

        let moved = update_reason_option(
            &ctx,
            UpdateReasonOption {
                id: "damaged".to_string(),
                r#type: Some(ReasonOptionType::NegativeInventoryAdjustment),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(moved.reason, "Damaged");
        assert!(moved.is_active);

        let inactive = update_reason_option(
            &ctx,
            UpdateReasonOption {
                id: "damaged".to_string(),
                is_active: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            inactive.r#type,
            ReasonOptionType::NegativeInventoryAdjustment
        );
        assert_eq!(inactive.reason, "Damaged");
        assert!(!inactive.is_active);

        assert_eq!(
            update_reason_option(
                &ctx,
                UpdateReasonOption {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveReasonOptionError::ReasonOptionDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn the_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = context(
            "central_records_reason_option_rules",
            MockDataInserts::none(),
        )
        .await;
        insert_reason_option(&ctx, damaged()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(
            insert_reason_option(
                &ctx,
                InsertReasonOption {
                    id: "blank".to_string(),
                    reason: " ".to_string(),
                    ..damaged()
                }
            ),
            Err(SaveReasonOptionError::Rule(
                UpsertReasonOptionError::ReasonRequired
            ))
        );
        assert_eq!(
            insert_reason_option(
                &ctx,
                InsertReasonOption {
                    id: "second".to_string(),
                    reason: "damaged".to_string(),
                    ..damaged()
                }
            ),
            Err(SaveReasonOptionError::Rule(
                UpsertReasonOptionError::DuplicateReason {
                    other_id: "damaged".to_string()
                }
            ))
        );
        assert_eq!(reason_options(&ctx).unwrap().len(), 1);
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn reasons_are_listed_by_type_then_text_inactive_ones_too() {
        let ctx = context(
            "central_records_reason_option_list",
            MockDataInserts::none(),
        )
        .await;
        use ReasonOptionType::*;
        for (id, r#type, reason) in [
            ("c", ReturnReason, "Wrong item"),
            ("b", ReturnReason, "damaged"),
            ("a", PositiveInventoryAdjustment, "Found"),
        ] {
            insert_reason_option(
                &ctx,
                InsertReasonOption {
                    id: id.to_string(),
                    r#type,
                    reason: reason.to_string(),
                },
            )
            .unwrap();
        }
        update_reason_option(
            &ctx,
            UpdateReasonOption {
                id: "c".to_string(),
                is_active: Some(false),
                ..Default::default()
            },
        )
        .unwrap();

        let ids: Vec<String> = reason_options(&ctx)
            .unwrap()
            .into_iter()
            .map(|reason| reason.id)
            .collect();
        assert_eq!(ids, vec!["a", "b", "c"]);
    }
}
