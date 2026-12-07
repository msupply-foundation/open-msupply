use repository::{
    RepositoryError, RequisitionLineRow, RequisitionLineRowRepository, RequisitionRow,
    RequisitionStatus, RequisitionType, StorageConnection,
};
use util::uuid::uuid;

use crate::{
    PluginOrRepositoryError,
    requisition::{
        common::check_requisition_row_exists,
        request_requisition::{generate_requisition_lines, recompute_ancillary_dependants},
    },
    service_provider::ServiceContext,
};

use super::{compute::AncillaryDelta, query::get_ancillary_plan};

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum RefreshAncillaryAction {
    /// Insert missing ancillary lines with their computed quantities.
    Add,
    /// Overwrite existing ancillary lines whose quantities are stale.
    Update,
}

#[derive(Debug, PartialEq, Clone)]
pub struct RefreshAncillaryItems {
    pub requisition_id: String,
    pub action: RefreshAncillaryAction,
}

#[derive(Debug, PartialEq)]
pub enum RefreshAncillaryItemsError {
    RequisitionDoesNotExist,
    NotThisStoreRequisition,
    NotARequestRequisition,
    CannotEditRequisition,
    DatabaseError(RepositoryError),
    /// An ancillary item referenced by the plan does not have statistics on
    /// this store (e.g. it has been made invisible). Only surfaced for `Add`.
    CannotGenerateAncillaryLine(String),
}

impl From<RepositoryError> for RefreshAncillaryItemsError {
    fn from(error: RepositoryError) -> Self {
        Self::DatabaseError(error)
    }
}

impl From<PluginOrRepositoryError> for RefreshAncillaryItemsError {
    fn from(error: PluginOrRepositoryError) -> Self {
        match error {
            PluginOrRepositoryError::RepositoryError(e) => Self::DatabaseError(e),
            PluginOrRepositoryError::PluginError(_) => {
                // Forecasting / price plugins shouldn't apply to ancillary fill-in;
                // surface as a generic database error so callers don't need a
                // plugin-specific branch. Realistically this path is rare.
                Self::DatabaseError(RepositoryError::as_db_error("plugin_error", ""))
            }
        }
    }
}

/// Apply the current [`AncillaryPlan`] to a requisition — either inserting the
/// missing lines (`Add`) or refreshing the stale ones (`Update`). Program-
/// requisition ad-hoc-line restriction is intentionally not enforced here:
/// the whole point of ancillary items is to extend the ordered set for
/// vaccine-program requisitions with their non-vaccine supplies.
pub fn refresh_ancillary_items(
    ctx: &ServiceContext,
    input: RefreshAncillaryItems,
) -> Result<Vec<RequisitionLineRow>, RefreshAncillaryItemsError> {
    ctx.connection
        .transaction_sync(|connection| {
            let requisition_row = validate(connection, &ctx.store_id, &input.requisition_id)?;

            let plan =
                get_ancillary_plan(connection, &input.requisition_id).map_err(|e| match e {
                    super::query::GetAncillaryPlanError::RequisitionDoesNotExist => {
                        RefreshAncillaryItemsError::RequisitionDoesNotExist
                    }
                    super::query::GetAncillaryPlanError::DatabaseError(db) => {
                        RefreshAncillaryItemsError::DatabaseError(db)
                    }
                })?;

            let repo = RequisitionLineRowRepository::new(connection);
            let mut changed = Vec::new();

            match input.action {
                RefreshAncillaryAction::Add => {
                    if plan.to_add.is_empty() {
                        return Ok(changed);
                    }
                    let new_lines = generate_ancillary_lines(
                        ctx,
                        &ctx.store_id,
                        &requisition_row,
                        &plan.to_add,
                    )?;
                    let new_item_ids = new_lines.iter().map(|row| row.item_id.clone()).collect();
                    for row in new_lines {
                        repo.upsert_one(&row)?;
                        changed.push(row);
                    }
                    // An added line can be a principal of existing Ancillary-ratio lines
                    recompute_ancillary_dependants(
                        connection,
                        &ctx.store_id,
                        &requisition_row,
                        new_item_ids,
                    )?;
                }
                RefreshAncillaryAction::Update => {
                    for delta in plan.to_update {
                        // Unwrap is safe because `to_update` is only populated when
                        // an existing line is found; the id is captured there.
                        let Some(line_id) = delta.existing_line_id else {
                            continue;
                        };
                        let Some(mut row) = repo.find_one_by_id(&line_id)? else {
                            continue;
                        };
                        row.requested_quantity = delta.required_quantity;
                        repo.upsert_one(&row)?;
                        changed.push(row);
                    }
                }
            }

            Ok(changed)
        })
        .map_err(|e| e.to_inner_error())
}

fn validate(
    connection: &StorageConnection,
    store_id: &str,
    requisition_id: &str,
) -> Result<RequisitionRow, RefreshAncillaryItemsError> {
    let requisition_row = check_requisition_row_exists(connection, requisition_id)?
        .ok_or(RefreshAncillaryItemsError::RequisitionDoesNotExist)?;

    if requisition_row.store_id != store_id {
        return Err(RefreshAncillaryItemsError::NotThisStoreRequisition);
    }
    if requisition_row.r#type != RequisitionType::Request {
        return Err(RefreshAncillaryItemsError::NotARequestRequisition);
    }
    if requisition_row.status != RequisitionStatus::Draft {
        return Err(RefreshAncillaryItemsError::CannotEditRequisition);
    }

    Ok(requisition_row)
}

fn generate_ancillary_lines(
    ctx: &ServiceContext,
    store_id: &str,
    requisition_row: &RequisitionRow,
    to_add: &[AncillaryDelta],
) -> Result<Vec<RequisitionLineRow>, RefreshAncillaryItemsError> {
    let item_ids: Vec<String> = to_add.iter().map(|d| d.item_id.clone()).collect();

    // `generate_requisition_lines` fills in stats, pricing, forecasting for
    // each item. Some items might not resolve (e.g. item made invisible for
    // the store) — those are silently dropped by the generator, so we check
    // the output length matches and report any missing ones explicitly.
    let mut generated = generate_requisition_lines(ctx, store_id, requisition_row, item_ids, None)?;

    // Overlay the computed ancillary quantity onto each generated line,
    // matching by item_id. If a generator missed an item, surface it as a
    // user-facing error so the GUI can explain why a refresh didn't land.
    let mut out = Vec::with_capacity(to_add.len());
    for delta in to_add {
        let pos = generated
            .iter()
            .position(|l| l.item_id == delta.item_id)
            .ok_or_else(|| {
                RefreshAncillaryItemsError::CannotGenerateAncillaryLine(delta.item_id.clone())
            })?;
        let mut row = generated.swap_remove(pos);
        row.id = uuid();
        row.requested_quantity = delta.required_quantity;
        out.push(row);
    }
    Ok(out)
}

#[cfg(test)]
mod test {
    use repository::{
        EqualFilter, ItemRow, ItemRowRepository, RequisitionLineFilter, RequisitionLineRepository,
        RequisitionLineRow, RequisitionRow,
        ancillary_item_row::{AncillaryItemRow, AncillaryItemRowRepository},
        mock::{
            MockData, MockDataInserts, mock_item_a, mock_item_b, mock_item_c,
            mock_request_draft_requisition, mock_store_a,
        },
        test_db::setup_all_with_data,
    };

    use super::{RefreshAncillaryAction, RefreshAncillaryItems};
    use crate::service_provider::ServiceProvider;

    fn link(ancillary: &str) -> AncillaryItemRow {
        AncillaryItemRow {
            id: format!("link_{ancillary}"),
            item_id: mock_item_a().id,
            ancillary_item_id: ancillary.to_string(),
            item_quantity: 1.0,
            ancillary_quantity: 1.0,
            deleted_datetime: None,
            exclude_principal_wastage: false,
            wastage_rate: 0.0,
        }
    }

    // covers: OMS-REG-REPL-04.114
    #[actix_rt::test]
    async fn adding_ancillary_items_leaves_out_an_inactive_one() {
        let requisition = RequisitionRow {
            id: "ancillary_requisition".to_string(),
            requisition_number: 998,
            ..mock_request_draft_requisition()
        };
        let principal = RequisitionLineRow {
            id: "principal_line".to_string(),
            requisition_id: requisition.id.clone(),
            item_id: mock_item_a().id,
            item_name: mock_item_a().name,
            requested_quantity: 10.0,
            ..Default::default()
        };
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "adding_ancillary_items_leaves_out_an_inactive_one",
            MockDataInserts::all(),
            MockData {
                requisitions: vec![requisition.clone()],
                requisition_lines: vec![principal],
                ..Default::default()
            },
        )
        .await;
        let links = AncillaryItemRowRepository::new(&connection);
        links.upsert_one(&link(&mock_item_b().id)).unwrap();
        links.upsert_one(&link(&mock_item_c().id)).unwrap();
        let items = ItemRowRepository::new(&connection);
        items
            .upsert_one(&ItemRow {
                is_active: false,
                ..items.find_one_by_id(&mock_item_b().id).unwrap().unwrap()
            })
            .unwrap();
        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = &service_provider.requisition_line_service;

        // The plan doesn't offer it, so the banner doesn't either.
        let plan = service.get_ancillary_plan(&ctx, &requisition.id).unwrap();
        let to_add: Vec<_> = plan.to_add.iter().map(|d| d.item_id.clone()).collect();
        assert_eq!(to_add, vec![mock_item_c().id]);

        // Add still adds the active one.
        let added = service
            .refresh_ancillary_items(
                &ctx,
                RefreshAncillaryItems {
                    requisition_id: requisition.id.clone(),
                    action: RefreshAncillaryAction::Add,
                },
            )
            .unwrap();
        let added: Vec<_> = added.into_iter().map(|line| line.item_id).collect();
        assert_eq!(added, vec![mock_item_c().id]);
        let item_ids: Vec<_> = RequisitionLineRepository::new(&connection)
            .query_by_filter(
                RequisitionLineFilter::new()
                    .requisition_id(EqualFilter::equal_to(requisition.id.clone())),
            )
            .unwrap()
            .into_iter()
            .map(|line| line.requisition_line_row.item_id)
            .collect();
        assert!(!item_ids.contains(&mock_item_b().id));
    }
}
