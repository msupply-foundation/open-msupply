use crate::{
    PluginOrRepositoryError,
    backend_plugin::{
        plugin_provider::{PluginError, PluginInstance},
        types::transform_request_requisition_lines::Context,
    },
    requisition::common::{
        check_master_list_for_store, check_requisition_row_exists, get_lines_for_requisition,
    },
    service_provider::ServiceContext,
    validate::check_other_party_store_is_disabled,
};
use repository::{EqualFilter, ItemType};
use repository::{
    MasterListLineFilter, MasterListLineRepository, PluginDataRowRepository, RepositoryError,
    RequisitionLine, RequisitionLineFilter, RequisitionLineRepository, RequisitionLineRow,
    RequisitionLineRowRepository, StorageConnection,
    requisition_row::{RequisitionRow, RequisitionStatus, RequisitionType},
};

use super::{generate_requisition_lines, recompute_ancillary_dependants};

#[derive(Debug, PartialEq)]
pub struct AddFromMasterList {
    pub request_requisition_id: String,
    pub master_list_id: String,
}

#[derive(Debug, PartialEq)]
pub enum AddFromMasterListError {
    RequisitionDoesNotExist,
    NotThisStoreRequisition,
    CannotEditRequisition,
    MasterListNotFoundForThisStore,
    NotARequestRequisition,
    PluginError(PluginError),
    DatabaseError(RepositoryError),
}

type OutError = AddFromMasterListError;

pub fn add_from_master_list(
    ctx: &ServiceContext,
    input: AddFromMasterList,
) -> Result<Vec<RequisitionLine>, OutError> {
    let requisition_lines = ctx
        .connection
        .transaction_sync(|connection| {
            let requisition_row = validate(connection, &ctx.store_id, &input)?;
            let new_requisition_line_rows = generate(ctx, &ctx.store_id, &requisition_row, &input)?;

            let (new_requisition_line_rows, plugin_data_rows) =
                PluginInstance::transform_request_requisition_lines(
                    Context::AddFromMasterList,
                    new_requisition_line_rows,
                    &requisition_row,
                )
                .map_err(OutError::PluginError)?;
            let plugin_data_repository = PluginDataRowRepository::new(connection);
            for plugin_data in plugin_data_rows {
                plugin_data_repository.upsert_one(&plugin_data)?;
            }

            let requisition_line_row_repository = RequisitionLineRowRepository::new(connection);

            let new_item_ids = new_requisition_line_rows
                .iter()
                .map(|row| row.item_id.clone())
                .collect();
            for requisition_line_row in new_requisition_line_rows {
                requisition_line_row_repository.upsert_one(&requisition_line_row)?;
            }
            // A new line can be a principal of existing Ancillary-ratio lines
            recompute_ancillary_dependants(
                connection,
                &ctx.store_id,
                &requisition_row,
                new_item_ids,
            )?;

            match RequisitionLineRepository::new(connection).query_by_filter(
                RequisitionLineFilter::new().requisition_id(EqualFilter::equal_to(
                    input.request_requisition_id.to_string(),
                )),
            ) {
                Ok(lines) => Ok(lines),
                Err(error) => Err(OutError::DatabaseError(error)),
            }
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(requisition_lines)
}

fn validate(
    connection: &StorageConnection,
    store_id: &str,
    input: &AddFromMasterList,
) -> Result<RequisitionRow, OutError> {
    let requisition_row = check_requisition_row_exists(connection, &input.request_requisition_id)?
        .ok_or(OutError::RequisitionDoesNotExist)?;

    if requisition_row.store_id != store_id {
        return Err(OutError::NotThisStoreRequisition);
    }

    if requisition_row.r#type != RequisitionType::Request {
        return Err(OutError::NotARequestRequisition);
    }

    if requisition_row.status != RequisitionStatus::Draft {
        return Err(OutError::CannotEditRequisition);
    }

    if check_other_party_store_is_disabled(connection, store_id, &requisition_row.name_id)? {
        return Err(OutError::CannotEditRequisition);
    }

    check_master_list_for_store(connection, store_id, &input.master_list_id)?
        .ok_or(OutError::MasterListNotFoundForThisStore)?;

    Ok(requisition_row)
}

fn generate(
    ctx: &ServiceContext,
    store_id: &str,
    requisition_row: &RequisitionRow,
    input: &AddFromMasterList,
) -> Result<Vec<RequisitionLineRow>, PluginOrRepositoryError> {
    let requisition_lines =
        get_lines_for_requisition(&ctx.connection, &input.request_requisition_id)?;

    let item_ids_in_requisition: Vec<String> = requisition_lines
        .into_iter()
        .map(|requisition_line| requisition_line.item_row.id)
        .collect();

    let master_list_lines_not_in_requisition = MasterListLineRepository::new(&ctx.connection)
        .query_by_filter(
            MasterListLineFilter::new()
                .master_list_id(EqualFilter::equal_to(input.master_list_id.to_string()))
                .item_id(EqualFilter::not_equal_all(item_ids_in_requisition))
                .item_type(ItemType::Stock.equal_to()),
            None,
        )?;

    let items_ids_not_in_requisition: Vec<String> = master_list_lines_not_in_requisition
        .into_iter()
        .map(|master_list_line| master_list_line.item_id)
        .collect();

    generate_requisition_lines(
        ctx,
        store_id,
        requisition_row,
        items_ids_not_in_requisition,
        None,
    )
}

impl From<RepositoryError> for AddFromMasterListError {
    fn from(error: RepositoryError) -> Self {
        AddFromMasterListError::DatabaseError(error)
    }
}

impl From<PluginOrRepositoryError> for AddFromMasterListError {
    fn from(error: PluginOrRepositoryError) -> Self {
        use AddFromMasterListError as to;
        use PluginOrRepositoryError as from;
        match error {
            from::RepositoryError(repository_error) => repository_error.into(),
            from::PluginError(plugin_error) => to::PluginError(plugin_error),
        }
    }
}

#[cfg(test)]
mod test {
    use crate::{
        requisition::{
            common::get_lines_for_requisition,
            request_requisition::{AddFromMasterList, AddFromMasterListError as ServiceError},
        },
        requisition_line::request_requisition_line::{
            InsertRequestRequisitionLine, InsertRequestRequisitionLineError,
        },
        service_provider::ServiceProvider,
    };
    use assert_approx_eq::assert_approx_eq;
    use repository::{
        ItemRow, ItemType, MasterListLineRow, MasterListNameJoinRow, MasterListRow,
        mock::{
            MockData, MockDataInserts,
            common::FullMockMasterList,
            mock_draft_request_requisition_for_update_test,
            mock_full_new_response_requisition_for_update_test, mock_item_a, mock_item_b,
            mock_item_c, mock_item_d, mock_name_store_a,
            mock_request_draft_requisition_calculation_test, mock_sent_request_requisition,
            mock_store_a, mock_store_b, mock_test_not_store_a_master_list,
            test_item_stats::{self},
        },
        test_db::{setup_all, setup_all_with_data},
    };

    #[actix_rt::test]
    async fn add_from_master_list_errors() {
        let (_, _, connection_manager, _) =
            setup_all("add_from_master_list_errors", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.requisition_service;

        // RequisitionDoesNotExist
        assert_eq!(
            service.add_from_master_list(
                &context,
                AddFromMasterList {
                    request_requisition_id: "invalid".to_string(),
                    master_list_id: "n/a".to_string()
                },
            ),
            Err(ServiceError::RequisitionDoesNotExist)
        );

        // CannotEditRequisition
        assert_eq!(
            service.add_from_master_list(
                &context,
                AddFromMasterList {
                    request_requisition_id: mock_sent_request_requisition().id,
                    master_list_id: "n/a".to_string()
                },
            ),
            Err(ServiceError::CannotEditRequisition)
        );

        // NotARequestRequisition
        assert_eq!(
            service.add_from_master_list(
                &context,
                AddFromMasterList {
                    request_requisition_id: mock_full_new_response_requisition_for_update_test()
                        .requisition
                        .id,
                    master_list_id: "n/a".to_string()
                },
            ),
            Err(ServiceError::NotARequestRequisition)
        );

        // MasterListNotFoundForThisStore
        assert_eq!(
            service.add_from_master_list(
                &context,
                AddFromMasterList {
                    request_requisition_id: mock_draft_request_requisition_for_update_test().id,
                    master_list_id: mock_test_not_store_a_master_list().master_list.id
                },
            ),
            Err(ServiceError::MasterListNotFoundForThisStore)
        );

        context.store_id = mock_store_b().id;
        // NotThisStoreRequisition
        assert_eq!(
            service.add_from_master_list(
                &context,
                AddFromMasterList {
                    request_requisition_id: mock_draft_request_requisition_for_update_test().id,
                    master_list_id: "n/a".to_string()
                },
            ),
            Err(ServiceError::NotThisStoreRequisition)
        );
    }

    #[actix_rt::test]
    async fn add_from_master_list_success() {
        fn master_list() -> FullMockMasterList {
            let id = "master_list".to_string();
            let join1 = format!("{id}1");
            let line1 = format!("{id}1");
            let line2 = format!("{id}2");
            let line3 = format!("{id}3");

            FullMockMasterList {
                master_list: MasterListRow {
                    id: id.clone(),
                    name: id.clone(),
                    code: id.clone(),
                    description: id.clone(),
                    is_active: true,
                    ..Default::default()
                },
                joins: vec![MasterListNameJoinRow {
                    id: join1,
                    master_list_id: id.clone(),
                    name_id: mock_name_store_a().id,
                }],
                lines: vec![
                    MasterListLineRow {
                        id: line1.clone(),
                        item_id: mock_item_a().id,
                        master_list_id: id.clone(),
                        ..Default::default()
                    },
                    MasterListLineRow {
                        id: line2.clone(),
                        item_id: test_item_stats::item().id,
                        master_list_id: id.clone(),
                        ..Default::default()
                    },
                    MasterListLineRow {
                        id: line3.clone(),
                        item_id: test_item_stats::item2().id,
                        master_list_id: id.clone(),
                        ..Default::default()
                    },
                ],
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "add_from_master_list_success",
            MockDataInserts::all(),
            test_item_stats::mock_item_stats().join(MockData {
                full_master_lists: vec![master_list()],
                ..Default::default()
            }),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.requisition_service;

        let result = service
            .add_from_master_list(
                &context,
                AddFromMasterList {
                    request_requisition_id: mock_request_draft_requisition_calculation_test()
                        .requisition
                        .id,
                    master_list_id: master_list().master_list.id,
                },
            )
            .unwrap();

        let lines = get_lines_for_requisition(
            &connection,
            &mock_request_draft_requisition_calculation_test()
                .requisition
                .id,
        )
        .unwrap();

        assert_eq!(result, lines);

        let mut item_ids: Vec<String> = lines
            .clone()
            .into_iter()
            .map(|requisition_line| requisition_line.item_row.id)
            .collect();
        item_ids.sort();

        let mut test_item_ids = vec![
            mock_item_a().id,
            mock_item_b().id,
            mock_item_c().id,
            mock_item_d().id,
            test_item_stats::item().id,
            test_item_stats::item2().id,
        ];
        test_item_ids.sort();

        assert_eq!(item_ids, test_item_ids);

        let line = lines
            .iter()
            .find(|line| line.requisition_line_row.item_id == test_item_stats::item().id)
            .unwrap();

        // Regression for #11843: item_name is denormalised onto the line from
        // the item table (not from stock data), so generated lines carry the
        // name regardless of whether the store holds stock for the item.
        assert_eq!(
            line.requisition_line_row.item_name,
            test_item_stats::item().name
        );
        assert_eq!(
            line.requisition_line_row.available_stock_on_hand,
            test_item_stats::item_1_soh()
        );
        assert_eq!(
            line.requisition_line_row.average_monthly_consumption,
            test_item_stats::item1_amc_3_months()
        );
        assert_approx_eq!(
            line.requisition_line_row.suggested_quantity,
            // 10 = requisition max_mos
            (test_item_stats::item1_amc_3_months() * 10.0 - test_item_stats::item_1_soh()).ceil() // 3164
        );

        let line = lines
            .iter()
            .find(|line| line.requisition_line_row.item_id == test_item_stats::item2().id)
            .unwrap();

        assert_eq!(
            line.requisition_line_row.item_name,
            test_item_stats::item2().name
        );
        assert_eq!(
            line.requisition_line_row.available_stock_on_hand,
            test_item_stats::item_2_soh()
        );
        assert_eq!(
            line.requisition_line_row.average_monthly_consumption,
            test_item_stats::item2_amc_3_months()
        );
        assert_eq!(
            line.requisition_line_row.suggested_quantity,
            // 10 = requisition max_mos
            (test_item_stats::item2_amc_3_months() * 10.0 - test_item_stats::item_2_soh()).ceil()
        );
    }

    // covers: OMS-REG-REPL-04.113
    #[actix_rt::test]
    async fn an_internal_order_takes_no_new_line_for_an_inactive_item() {
        let inactive = ItemRow {
            id: "inactive_item".to_string(),
            code: "inactive_item".to_string(),
            name: "Inactive item".to_string(),
            r#type: ItemType::Stock,
            is_active: false,
            ..Default::default()
        };
        let master_list = FullMockMasterList {
            master_list: MasterListRow {
                id: "with_inactive".to_string(),
                name: "with_inactive".to_string(),
                code: "with_inactive".to_string(),
                is_active: true,
                ..Default::default()
            },
            joins: vec![MasterListNameJoinRow {
                id: "with_inactive_join".to_string(),
                master_list_id: "with_inactive".to_string(),
                name_id: mock_name_store_a().id,
            }],
            lines: [mock_item_a().id, inactive.id.clone()]
                .into_iter()
                .map(|item_id| MasterListLineRow {
                    id: format!("with_inactive_{item_id}"),
                    item_id,
                    master_list_id: "with_inactive".to_string(),
                    ..Default::default()
                })
                .collect(),
        };
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "add_from_master_list_inactive_item",
            MockDataInserts::all(),
            MockData {
                items: vec![inactive.clone()],
                full_master_lists: vec![master_list],
                ..Default::default()
            },
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let requisition_id = mock_request_draft_requisition_calculation_test()
            .requisition
            .id;

        service_provider
            .requisition_service
            .add_from_master_list(
                &context,
                AddFromMasterList {
                    request_requisition_id: requisition_id.clone(),
                    master_list_id: "with_inactive".to_string(),
                },
            )
            .unwrap();
        let item_ids: Vec<String> = get_lines_for_requisition(&connection, &requisition_id)
            .unwrap()
            .into_iter()
            .map(|line| line.item_row.id)
            .collect();
        assert!(item_ids.contains(&mock_item_a().id));
        assert!(!item_ids.contains(&inactive.id));

        assert_eq!(
            service_provider
                .requisition_line_service
                .insert_request_requisition_line(
                    &context,
                    InsertRequestRequisitionLine {
                        id: "inactive_line".to_string(),
                        item_id: inactive.id,
                        requisition_id,
                    },
                ),
            Err(InsertRequestRequisitionLineError::ItemDoesNotExist)
        );
    }
}
