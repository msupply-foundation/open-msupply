use super::StockOutType;
use crate::{
    NullableUpdate,
    invoice::update_picked_date::{UpdatePickedDateError, update_picked_date},
    invoice_line::{ShipmentTaxUpdate, query::get_invoice_line},
    service_provider::ServiceContext,
};
use repository::{
    InvoiceLine, InvoiceLineRow, InvoiceLineRowRepository, RepositoryError, StockLine,
    StockLineRowRepository, vvm_status::vvm_status_log_row::VVMStatusLogRowRepository,
};

mod generate;
use generate::{GenerateResult, generate};

mod validate;
use validate::validate;

#[derive(Clone, Debug, PartialEq, Default)]
pub struct UpdateStockOutLine {
    pub id: String,
    pub r#type: Option<StockOutType>,
    pub stock_line_id: Option<String>,
    pub number_of_packs: Option<f64>,
    pub prescribed_quantity: Option<f64>,
    pub total_before_tax: Option<f64>,
    pub tax: Option<ShipmentTaxUpdate>,
    pub note: Option<String>,
    pub campaign_id: Option<String>,
    pub program_id: Option<String>,
    pub vvm_status_id: Option<String>,
    pub received_number_of_packs: Option<NullableUpdate<f64>>,
    pub reason_option_id: Option<NullableUpdate<String>>,
    /// `None` leaves the stored value alone; `Some(NullableUpdate { value:
    /// None })` clears it.
    pub transfer_comment: Option<NullableUpdate<String>>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum UpdateStockOutLineError {
    LineDoesNotExist,
    DatabaseError(RepositoryError),
    InvoiceDoesNotExist,
    InvoiceTypeDoesNotMatch,
    NoInvoiceType,
    NotThisStoreInvoice,
    NotThisInvoiceLine(String),
    CannotEditFinalised,
    OtherPartyStoreDisabled,
    ItemNotFound,
    StockLineNotFound,
    NumberOfPacksBelowZero,
    ItemDoesNotMatchStockLine,
    LocationIsOnHold,
    LocationNotFound,
    LineDoesNotReferenceStockLine,
    BatchIsOnHold,
    UpdatedLineDoesNotExist,
    StockLineAlreadyExistsInInvoice(String),
    AutoPickFailed(String),
    ReductionBelowZero {
        stock_line_id: String,
        line_id: String,
    },
    VVMStatusDoesNotExist,
    /// The prescribed quantity is the prescriber's, on a dispensation generated
    /// from a prescription request, and this input would change it. Only ever
    /// reachable on a PRESCRIPTION line — nothing else carries the field.
    CannotChangePrescribedQuantity,
    ReasonOptionDoesNotExist,
    ReasonOptionIsNotActive,
    ReasonOptionTypeInvalid,
}

type OutError = UpdateStockOutLineError;

pub fn update_stock_out_line(
    ctx: &ServiceContext,
    input: UpdateStockOutLine,
) -> Result<InvoiceLine, OutError> {
    let updated_line = ctx
        .connection
        .transaction_sync(|connection| {
            let (line, item, batch_pair, invoice, adjusted_input) =
                validate(ctx, input, &ctx.store_id)?;

            let GenerateResult {
                update_line,
                batch_pair,
                vvm_status_log_option,
            } = generate(ctx, adjusted_input, line, item, batch_pair, invoice.clone())?;
            InvoiceLineRowRepository::new(connection).upsert_one(&update_line)?;

            let stock_line_repo = StockLineRowRepository::new(connection);
            stock_line_repo.upsert_one(&batch_pair.main_batch.stock_line_row)?;
            if let Some(previous_batch) = batch_pair.previous_batch_option {
                stock_line_repo.upsert_one(&previous_batch.stock_line_row)?;
            }

            if let Some(vvm_status_log) = vvm_status_log_option {
                VVMStatusLogRowRepository::new(connection).upsert_one(&vvm_status_log)?;
            }

            update_picked_date(ctx, &invoice).map_err(|e| match e {
                UpdatePickedDateError::AutoPickFailed(msg) => OutError::AutoPickFailed(msg),
                UpdatePickedDateError::RepositoryError(repo_error) => {
                    OutError::DatabaseError(repo_error)
                }
            })?;

            get_invoice_line(ctx, &update_line.id)
                .map_err(OutError::DatabaseError)?
                .ok_or(OutError::UpdatedLineDoesNotExist)
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(updated_line)
}

/// During outbound shipment line / prescription line update, stock line may change thus
/// validation and updates need to apply to both batches
pub struct BatchPair {
    /// Main batch to be updated
    pub main_batch: StockLine,
    /// Optional previous batch (if batch was changed)
    pub previous_batch_option: Option<StockLine>,
}

impl BatchPair {
    /// Calculate reduction amount to apply to main batch
    pub fn get_main_batch_reduction(
        &self,
        input_number_of_packs: Option<f64>,
        existing_line: &InvoiceLineRow,
    ) -> f64 {
        // Previous batch exists, this mean new batch was requested means:
        // - reduction should be number of packs from input (or existing line if number of pack is missing in input)
        if self.previous_batch_option.is_some() {
            input_number_of_packs.unwrap_or(existing_line.number_of_packs)
        } else {
            // Previous batch does not exists, this mean updating existing batch, thus:
            // - reduction is the difference between input and existing line number of packs
            if let Some(number_of_packs) = input_number_of_packs {
                number_of_packs - existing_line.number_of_packs
            } else {
                // No changes in input, no reduction
                0.0
            }
        }
    }
}

impl From<RepositoryError> for UpdateStockOutLineError {
    fn from(error: RepositoryError) -> Self {
        UpdateStockOutLineError::DatabaseError(error)
    }
}

#[cfg(test)]
mod test {
    use repository::{
        EqualFilter, InvoiceLineRow, InvoiceLineRowRepository, InvoiceLineType, InvoiceRow,
        InvoiceRowRepository, InvoiceStatus, InvoiceType, LocationRow, StockLineRow,
        StockLineRowRepository,
        mock::{
            MockData, MockDataInserts, currency_b, mock_item_a, mock_item_b_lines,
            mock_location_on_hold, mock_name_store_a, mock_outbound_shipment_a,
            mock_outbound_shipment_a_invoice_lines, mock_outbound_shipment_b_invoice_lines,
            mock_outbound_shipment_c, mock_outbound_shipment_c_invoice_lines,
            mock_outbound_shipment_no_stock_line, mock_patient, mock_prescription_a_invoice_lines,
            mock_stock_line_a, mock_stock_line_b, mock_stock_line_ci_c,
            mock_stock_line_location_is_on_hold, mock_stock_line_on_hold, mock_store_a,
            mock_store_b, mock_store_c, mock_vvm_status_a, mock_vvm_status_b,
            stock_line_with_volume,
        },
        test_db::{setup_all, setup_all_with_data},
        vvm_status::vvm_status_log::{VVMStatusLogFilter, VVMStatusLogRepository},
    };

    use crate::{
        invoice::outbound_shipment::update::{
            UpdateOutboundShipment, UpdateOutboundShipmentStatus,
        },
        invoice_line::{
            InsertStockOutLine,
            stock_out_line::{
                StockOutType, UpdateStockOutLine, UpdateStockOutLineError as ServiceError,
            },
        },
        service_provider::ServiceProvider,
    };

    #[actix_rt::test]
    async fn update_stock_out_line_errors() {
        // The stock and location issued on store_b's outbound shipment, moved into store_b
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_stock_out_line_errors",
            MockDataInserts::all(),
            MockData {
                stock_lines: vec![
                    mock_stock_line_a(),
                    mock_stock_line_on_hold()[0].clone(),
                    mock_stock_line_location_is_on_hold()[0].clone(),
                ]
                .into_iter()
                .map(|stock_line| StockLineRow {
                    store_id: mock_store_b().id,
                    ..stock_line
                })
                .collect(),
                locations: vec![LocationRow {
                    store_id: mock_store_b().id,
                    ..mock_location_on_hold()
                }],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_line_service;

        // LineDoesNotExist
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: "invalid".to_string(),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::LineDoesNotExist)
        );

        // NotThisStoreInvoice
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
                    number_of_packs: Some(10.0),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::NotThisStoreInvoice)
        );

        // InvoiceTypeDoesNotMatch
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_prescription_a_invoice_lines()[0].id.clone(),
                    number_of_packs: Some(10.0),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::InvoiceTypeDoesNotMatch)
        );

        context.store_id = mock_store_c().id;
        // CannotEditFinalised
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_b_invoice_lines()[0].id.clone(),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::CannotEditFinalised)
        );

        // LineDoesNotReferenceStockLine
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_no_stock_line()[0].id.clone(),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::LineDoesNotReferenceStockLine)
        );

        context.store_id = mock_store_b().id;

        // StockLineNotFound
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
                    stock_line_id: Some("invalid".to_string()),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::StockLineNotFound)
        );

        // NumberOfPacksBelowZero
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
                    number_of_packs: Some(-1.0),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::NumberOfPacksBelowZero)
        );

        // LocationIsOnHold
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
                    stock_line_id: Some(mock_stock_line_location_is_on_hold()[0].id.clone()),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::LocationIsOnHold)
        );

        // BatchIsOnHold
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
                    stock_line_id: Some(mock_stock_line_on_hold()[0].id.clone()),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::BatchIsOnHold)
        );

        // ReductionBelowZero
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
                    number_of_packs: Some(100.0),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::ReductionBelowZero {
                stock_line_id: mock_outbound_shipment_a_invoice_lines()[0]
                    .stock_line_id
                    .clone()
                    .unwrap(),
                line_id: mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
            })
        );

        // StockLineAlreadyExistsInInvoice
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
                    stock_line_id: Some(mock_item_b_lines()[0].id.clone()),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::StockLineAlreadyExistsInInvoice(
                mock_outbound_shipment_a_invoice_lines()[1].id.clone()
            ))
        );

        // StockLineNotFound: changing the line to another store's stock line
        let other_store_stock_line = mock_stock_line_b();
        let line_before = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_outbound_shipment_a_invoice_lines()[0].id)
            .unwrap()
            .unwrap();
        assert_eq!(
            service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
                    stock_line_id: Some(other_store_stock_line.id.clone()),
                    number_of_packs: Some(1.0),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            ),
            Err(ServiceError::StockLineNotFound)
        );
        // The line and the other store's stock are unchanged
        assert_eq!(
            InvoiceLineRowRepository::new(&connection)
                .find_one_by_id(&mock_outbound_shipment_a_invoice_lines()[0].id)
                .unwrap(),
            Some(line_before)
        );
        assert_eq!(
            StockLineRowRepository::new(&connection)
                .find_one_by_id_any_store(&other_store_stock_line.id)
                .unwrap(),
            Some(other_store_stock_line)
        );
    }

    // A line saved before the store check existed can already issue another
    // store's stock. Updating it is refused like any other stock line the
    // store can't see, and nothing is saved.
    #[actix_rt::test]
    async fn update_stock_out_line_existing_stock_line_in_another_store() {
        let (_, connection, connection_manager, _) = setup_all(
            "update_stock_out_line_existing_stock_line_in_another_store",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_line_service;

        // store_b's outbound shipment line issues store_a's stock line
        let line = mock_outbound_shipment_a_invoice_lines()[0].clone();
        let other_store_stock_line = mock_stock_line_a();
        assert_eq!(mock_outbound_shipment_a().store_id, context.store_id);
        assert_eq!(line.stock_line_id, Some(other_store_stock_line.id.clone()));
        assert_eq!(other_store_stock_line.store_id, mock_store_a().id);

        let line_before = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&line.id)
            .unwrap()
            .unwrap();
        let stock_line_before = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(&other_store_stock_line.id)
            .unwrap()
            .unwrap();

        // Changing the amount, and naming the same stock line again
        for stock_line_id in [None, Some(other_store_stock_line.id.clone())] {
            assert_eq!(
                service.update_stock_out_line(
                    &context,
                    UpdateStockOutLine {
                        id: line.id.clone(),
                        stock_line_id,
                        number_of_packs: Some(1.0),
                        r#type: Some(StockOutType::OutboundShipment),
                        ..Default::default()
                    },
                ),
                Err(ServiceError::StockLineNotFound)
            );
        }

        // The line and the other store's stock are unchanged
        assert_eq!(
            InvoiceLineRowRepository::new(&connection)
                .find_one_by_id(&line.id)
                .unwrap(),
            Some(line_before)
        );
        assert_eq!(
            StockLineRowRepository::new(&connection)
                .find_one_by_id_any_store(&other_store_stock_line.id)
                .unwrap(),
            Some(stock_line_before)
        );
    }

    #[actix_rt::test]
    async fn update_stock_out_line_success() {
        // The stock each outbound shipment issues, moved into its store
        let in_store = |stock_line: StockLineRow, store_id: String| StockLineRow {
            store_id,
            ..stock_line
        };
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_stock_out_line_success",
            MockDataInserts::all(),
            MockData {
                stock_lines: vec![
                    in_store(mock_stock_line_ci_c()[0].clone(), mock_store_c().id),
                    in_store(mock_stock_line_b(), mock_store_c().id),
                    in_store(mock_stock_line_a(), mock_store_b().id),
                    in_store(stock_line_with_volume(), mock_store_b().id),
                ],
                ..Default::default()
            },
        )
        .await;

        // helpers to compare total
        let stock_line_for_invoice_line = |invoice_line: &InvoiceLineRow| {
            let stock_line_id = invoice_line.stock_line_id.as_ref().unwrap();
            StockLineRowRepository::new(&connection)
                .find_one_by_id_any_store(stock_line_id)
                .unwrap()
                .unwrap()
        };

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_c().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_line_service;
        let invoice_service = service_provider.invoice_service;

        service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_c_invoice_lines()[0].id.clone(),
                    r#type: Some(StockOutType::OutboundShipment),
                    note: Some("new note".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        let updated_invoice_line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_outbound_shipment_c_invoice_lines()[0].id)
            .unwrap()
            .unwrap();

        assert_eq!(
            updated_invoice_line,
            InvoiceLineRow {
                id: mock_outbound_shipment_c_invoice_lines()[0].id.clone(),
                note: Some("new note".to_string()),
                ..mock_outbound_shipment_c_invoice_lines()[0].clone()
            }
        );

        // New line on new outbound invoice
        let previous_available_number_of_packs = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(
                &mock_outbound_shipment_c_invoice_lines()[0]
                    .stock_line_id
                    .clone()
                    .unwrap(),
            )
            .unwrap()
            .unwrap()
            .available_number_of_packs;

        // Line before update
        let previous_line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_outbound_shipment_c_invoice_lines()[0].id.clone())
            .unwrap()
            .unwrap();

        service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_c_invoice_lines()[0].id.clone(),
                    number_of_packs: Some(2.0),
                    total_before_tax: Some(18.00),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            )
            .unwrap();

        let outbound_line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_outbound_shipment_c_invoice_lines()[0].id.clone())
            .unwrap()
            .unwrap();
        let expected_available_number_of_packs = previous_available_number_of_packs
            + previous_line.number_of_packs
            - outbound_line.number_of_packs;

        assert_eq!(
            outbound_line,
            InvoiceLineRow {
                id: mock_outbound_shipment_c_invoice_lines()[0].id.clone(),
                number_of_packs: 2.0,
                total_before_tax: 18.00,
                total_after_tax: 18.00,
                note: Some("new note".to_string()),
                shipped_number_of_packs: Some(2.0),
                ..mock_outbound_shipment_c_invoice_lines()[0].clone()
            }
        );
        assert_eq!(
            expected_available_number_of_packs,
            stock_line_for_invoice_line(&outbound_line).available_number_of_packs
        );

        // Update line for Allocated invoices with different stock line
        let previous_available_number_of_packs = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(
                &mock_outbound_shipment_c_invoice_lines()[0]
                    .stock_line_id
                    .clone()
                    .unwrap(),
            )
            .unwrap()
            .unwrap()
            .available_number_of_packs;
        let new_available_number_of_packs = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(&mock_stock_line_b().id.clone())
            .unwrap()
            .unwrap()
            .available_number_of_packs;
        let previous_line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_outbound_shipment_c_invoice_lines()[0].id.clone())
            .unwrap()
            .unwrap();

        invoice_service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: mock_outbound_shipment_c().id,
                    status: Some(UpdateOutboundShipmentStatus::Allocated),
                    ..Default::default()
                },
            )
            .unwrap();
        service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_c_invoice_lines()[0].id.clone(),
                    stock_line_id: Some(mock_stock_line_b().id.clone()),
                    number_of_packs: Some(2.0),
                    total_before_tax: Some(10.99),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            )
            .unwrap();
        let allocated_outbound_line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_outbound_shipment_c_invoice_lines()[0].id.clone())
            .unwrap()
            .unwrap();
        let previous_available_number_of_packs =
            previous_available_number_of_packs + previous_line.number_of_packs;
        let new_expected_available_number_of_packs =
            new_available_number_of_packs - allocated_outbound_line.number_of_packs;

        assert_eq!(
            previous_available_number_of_packs,
            stock_line_for_invoice_line(&previous_line).available_number_of_packs
        );
        assert_eq!(
            new_expected_available_number_of_packs,
            stock_line_for_invoice_line(&allocated_outbound_line).available_number_of_packs
        );

        // Update line for Picked invoices
        let previous_totals = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(
                &mock_outbound_shipment_a_invoice_lines()[0]
                    .stock_line_id
                    .clone()
                    .unwrap(),
            )
            .unwrap()
            .unwrap();
        let previous_line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_outbound_shipment_a_invoice_lines()[0].id.clone())
            .unwrap()
            .unwrap();

        context.store_id = mock_store_b().id;
        service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: mock_outbound_shipment_a_invoice_lines()[0].id.clone(),
                    number_of_packs: Some(15.0),
                    total_before_tax: Some(10.99),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            )
            .unwrap();
        let allocated_outbound_line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_outbound_shipment_a_invoice_lines()[0].id.clone())
            .unwrap()
            .unwrap();
        let expected_available_number_of_packs = previous_totals.available_number_of_packs
            + previous_line.number_of_packs
            - allocated_outbound_line.number_of_packs;
        let expected_total_number_of_packs = previous_totals.total_number_of_packs
            + previous_line.number_of_packs
            - allocated_outbound_line.number_of_packs;

        assert_eq!(
            expected_available_number_of_packs,
            stock_line_for_invoice_line(&allocated_outbound_line).available_number_of_packs
        );
        assert_eq! {
            expected_total_number_of_packs,
            stock_line_for_invoice_line(&allocated_outbound_line).total_number_of_packs
        }

        // Total volume decrease
        service
            .insert_stock_out_line(
                &context,
                InsertStockOutLine {
                    id: "new_stock_out_line".to_string(),
                    r#type: StockOutType::OutboundShipment,
                    invoice_id: mock_outbound_shipment_a().id.clone(),
                    stock_line_id: stock_line_with_volume().id.clone(),
                    number_of_packs: 1.0,
                    ..Default::default()
                },
            )
            .unwrap();
        let stock_line = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(&stock_line_with_volume().id)
            .unwrap()
            .unwrap();
        assert_eq!(
            stock_line.total_volume,
            stock_line_with_volume().total_volume - stock_line_with_volume().volume_per_pack
        );

        service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: "new_stock_out_line".to_string(),
                    r#type: Some(StockOutType::OutboundShipment),
                    number_of_packs: Some(10.0),
                    ..Default::default()
                },
            )
            .unwrap();
        let stock_line = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(&stock_line_with_volume().id)
            .unwrap()
            .unwrap();
        assert_eq!(
            stock_line.total_volume,
            stock_line_with_volume().total_volume - stock_line_with_volume().volume_per_pack * 10.0
        );
    }

    #[actix_rt::test]
    async fn update_stock_out_line_back_dated() {
        let (_, connection, connection_manager, _) =
            setup_all("update_stock_out_line_back_dated", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, "".to_string())
            .unwrap();
        let invoice_line_service = service_provider.invoice_line_service;
        // Create two invoices, one backdated and one current for the same stock line

        // Invoice from 7 days ago
        let datetime = chrono::Utc::now().naive_utc() - chrono::Duration::days(7);
        let earlier_invoice_id = "stock_in_invoice_id-7".to_string();
        let earlier_stock_in_invoice = InvoiceRow {
            id: earlier_invoice_id.clone(),
            invoice_number: -7,
            name_id: mock_name_store_a().id,
            r#type: InvoiceType::InboundShipment,
            store_id: context.store_id.clone(),
            created_datetime: datetime,
            picked_datetime: Some(datetime),
            received_datetime: Some(datetime),
            verified_datetime: Some(datetime),
            status: InvoiceStatus::Verified,
            ..Default::default()
        };

        InvoiceRowRepository::new(&connection)
            .upsert_one(&earlier_stock_in_invoice)
            .unwrap();

        // Current invoice (1 minute ago)
        let datetime = chrono::Utc::now().naive_utc() - chrono::Duration::minutes(1);
        let current_invoice = InvoiceRow {
            id: "stock_in_invoice_id-0".to_string(),
            invoice_number: 0,
            name_id: mock_name_store_a().id,
            r#type: InvoiceType::InboundShipment,
            store_id: context.store_id.clone(),
            created_datetime: datetime,
            picked_datetime: Some(datetime),
            received_datetime: Some(datetime),
            verified_datetime: Some(datetime),
            status: InvoiceStatus::Verified,
            ..Default::default()
        };

        InvoiceRowRepository::new(&context.connection)
            .upsert_one(&current_invoice)
            .unwrap();

        // Create a stock line for the item
        let stock_line_id = "stock_line_id".to_string();
        let stock_line = StockLineRow {
            id: stock_line_id.clone(),
            item_id: mock_item_a().id,
            pack_size: 10.0,
            available_number_of_packs: 20.0,
            total_number_of_packs: 20.0,
            store_id: context.store_id.clone(),
            batch: Some("batch".to_string()),
            ..Default::default()
        };

        StockLineRowRepository::new(&context.connection)
            .upsert_one(&stock_line)
            .unwrap();

        // Add the invoice lines (each invoice introduces 10 packs)

        // Earlier invoice
        let invoice_line = InvoiceLineRow {
            id: "invoice_line-7".to_string(),
            invoice_id: earlier_invoice_id,
            item_id: mock_item_a().id,
            stock_line_id: Some(stock_line_id.clone()),
            pack_size: 10.0,
            number_of_packs: 10.0,
            batch: Some("batch".to_string()),
            r#type: InvoiceLineType::StockIn,
            ..Default::default()
        };

        InvoiceLineRowRepository::new(&context.connection)
            .upsert_one(&invoice_line)
            .unwrap();

        // Current invoice
        let invoice_line = InvoiceLineRow {
            id: "invoice_line-0".to_string(),
            invoice_id: current_invoice.id,
            item_id: mock_item_a().id,
            stock_line_id: Some(stock_line_id.clone()),
            pack_size: 10.0,
            number_of_packs: 10.0,
            batch: Some("batch".to_string()),
            r#type: InvoiceLineType::StockIn,
            ..Default::default()
        };

        InvoiceLineRowRepository::new(&context.connection)
            .upsert_one(&invoice_line)
            .unwrap();

        // Create a backdated prescription (2 days ago)
        let prescription_id = "prescription_id".to_string();
        let datetime = chrono::Utc::now().naive_utc() - chrono::Duration::days(2);
        let prescription_invoice = InvoiceRow {
            id: prescription_id.clone(),
            invoice_number: 999,
            name_id: mock_patient().id,
            r#type: InvoiceType::Prescription,
            store_id: context.store_id.clone(),
            created_datetime: chrono::Utc::now().naive_utc(), // Created now
            picked_datetime: Some(datetime),
            received_datetime: None,
            verified_datetime: None,
            status: InvoiceStatus::Picked,
            backdated_datetime: Some(datetime), // Backdated to 2 days ago
            ..Default::default()
        };

        InvoiceRowRepository::new(&context.connection)
            .upsert_one(&prescription_invoice)
            .unwrap();

        // Add a stock out line to the prescription (using half available stock)
        invoice_line_service
            .insert_stock_out_line(
                &context,
                InsertStockOutLine {
                    id: "prescription_stock_out_line1".to_string(),
                    r#type: StockOutType::Prescription,
                    invoice_id: prescription_id.clone(),
                    stock_line_id: stock_line_id.clone(),
                    number_of_packs: 5.0,
                    ..Default::default()
                },
            )
            .unwrap();

        let item_stats_service = service_provider.item_stats_service;
        let stats = item_stats_service
            .get_item_stats(
                &context,
                &context.store_id,
                None,
                vec![mock_item_a().id],
                None,
            )
            .unwrap();
        let stats = stats.first().unwrap();
        assert_eq!(
            stats.available_stock_on_hand, 150.0,
            "available_stock_on_hand should be 150.0 units but was {:?}",
            stats.available_stock_on_hand
        );

        // Update the the stock out line of the prescription (using all available stock)
        invoice_line_service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: "prescription_stock_out_line1".to_string(),
                    r#type: Some(StockOutType::Prescription),
                    number_of_packs: Some(10.0),
                    ..Default::default()
                },
            )
            .unwrap();

        let stats = item_stats_service
            .get_item_stats(
                &context,
                &context.store_id,
                None,
                vec![mock_item_a().id],
                None,
            )
            .unwrap();
        let stats = stats.first().unwrap();
        assert_eq!(
            stats.available_stock_on_hand, 100.0,
            "available_stock_on_hand should be 100.0 units but was {:?}",
            stats.available_stock_on_hand
        );

        // Check that we can't update the stock line to use more than the available stock (10 packs)
        assert_eq!(
            invoice_line_service.update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: "prescription_stock_out_line1".to_string(),
                    r#type: Some(StockOutType::Prescription),
                    number_of_packs: Some(11.0),
                    ..Default::default()
                }
            ),
            Err(ServiceError::ReductionBelowZero {
                stock_line_id: stock_line_id.clone(),
                line_id: "prescription_stock_out_line1".to_string()
            })
        );
    }

    #[actix_rt::test]
    async fn update_stock_out_line_picked_date() {
        // mock_stock_line_b, moved into the prescriptions' store (store_b)
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_stock_out_line_picked_date",
            MockDataInserts::all(),
            MockData {
                stock_lines: vec![StockLineRow {
                    store_id: mock_store_b().id,
                    ..mock_stock_line_b()
                }],
                ..Default::default()
            },
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, "".to_string())
            .unwrap();
        let invoice_line_service = service_provider.invoice_line_service;

        let invoice_row_repo = InvoiceRowRepository::new(&connection);

        // 1. Check that pick datetime is updated when lines are updated or added to a prescription invoice

        // Create a prescription invoice with picked status
        // Prescription invoice (1 day ago)
        let datetime = chrono::Utc::now().naive_utc() - chrono::Duration::days(1);
        let prescription = InvoiceRow {
            id: "prescription_invoice-0".to_string(),
            invoice_number: 0,
            name_id: mock_name_store_a().id,
            r#type: InvoiceType::Prescription,
            store_id: context.store_id.clone(),
            created_datetime: datetime,
            picked_datetime: Some(datetime),
            verified_datetime: None,
            status: InvoiceStatus::Picked,
            ..Default::default()
        };

        InvoiceRowRepository::new(&context.connection)
            .upsert_one(&prescription)
            .unwrap();

        // insert a stock out line to the prescription
        let stock_out_line = InsertStockOutLine {
            id: "prescription_invoice-0-1".to_string(),
            r#type: StockOutType::Prescription,
            invoice_id: prescription.id.clone(),
            stock_line_id: mock_stock_line_b().id.clone(),
            number_of_packs: 1.0,
            ..Default::default()
        };

        invoice_line_service
            .insert_stock_out_line(&context, stock_out_line)
            .unwrap();

        // get the invoice to check if the picked date is updated
        let invoice = invoice_row_repo
            .find_one_by_id(&prescription.id)
            .unwrap()
            .unwrap();
        let inserted_picked_date = invoice.picked_datetime.unwrap();
        assert!(inserted_picked_date > prescription.picked_datetime.unwrap());

        // update the stock out line again, check that the picked date is not updated as it's been updated recently
        let stock_out_line = UpdateStockOutLine {
            id: "prescription_invoice-0-1".to_string(),
            r#type: Some(StockOutType::Prescription),
            number_of_packs: Some(2.0),
            ..Default::default()
        };

        invoice_line_service
            .update_stock_out_line(&context, stock_out_line)
            .unwrap();

        // get the invoice to check if the picked date is updated
        let invoice = invoice_row_repo
            .find_one_by_id(&prescription.id)
            .unwrap()
            .unwrap();
        let updated_picked_date = invoice.picked_datetime.unwrap();
        assert_eq!(updated_picked_date, inserted_picked_date);

        // Make sure that the picked date is not updated if the invoice is not in picked status unless it's a prescription
        let outbound1 = InvoiceRow {
            id: "outbound_invoice-1".to_string(),
            invoice_number: 1,
            name_id: mock_name_store_a().id,
            r#type: InvoiceType::OutboundShipment,
            store_id: context.store_id.clone(),
            created_datetime: datetime,
            picked_datetime: None,
            status: InvoiceStatus::New,
            ..Default::default()
        };

        InvoiceRowRepository::new(&context.connection)
            .upsert_one(&outbound1)
            .unwrap();

        let stock_out_line = InsertStockOutLine {
            id: "outbound_invoice-1-1".to_string(),
            r#type: StockOutType::OutboundShipment,
            invoice_id: outbound1.id.clone(),
            stock_line_id: mock_stock_line_b().id.clone(),
            number_of_packs: 1.0,
            ..Default::default()
        };

        invoice_line_service
            .insert_stock_out_line(&context, stock_out_line)
            .unwrap();

        let invoice = invoice_row_repo
            .find_one_by_id(&outbound1.id)
            .unwrap()
            .unwrap();

        assert!(invoice.picked_datetime.is_none());

        let prescription1 = InvoiceRow {
            id: "prescription_invoice-1".to_string(),
            invoice_number: 1,
            name_id: mock_name_store_a().id,
            r#type: InvoiceType::Prescription,
            store_id: context.store_id.clone(),
            created_datetime: datetime,
            picked_datetime: None,
            status: InvoiceStatus::New,
            ..Default::default()
        };

        InvoiceRowRepository::new(&context.connection)
            .upsert_one(&prescription1)
            .unwrap();

        let stock_out_line = InsertStockOutLine {
            id: "prescription_invoice-1-1".to_string(),
            r#type: StockOutType::Prescription,
            invoice_id: prescription1.id.clone(),
            stock_line_id: mock_stock_line_b().id.clone(),
            number_of_packs: 1.0,
            ..Default::default()
        };

        invoice_line_service
            .insert_stock_out_line(&context, stock_out_line)
            .unwrap();

        let invoice = invoice_row_repo
            .find_one_by_id(&prescription1.id)
            .unwrap()
            .unwrap();

        assert!(invoice.picked_datetime.is_some());
    }

    #[actix_rt::test]
    async fn update_stock_out_line_prescribed_quantity() {
        // mock_stock_line_b, moved into the prescription's store (store_b)
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_stock_out_line_prescribed_quantity",
            MockDataInserts::all(),
            MockData {
                stock_lines: vec![StockLineRow {
                    store_id: mock_store_b().id,
                    ..mock_stock_line_b()
                }],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, "".to_string())
            .unwrap();
        let invoice_line_service = service_provider.invoice_line_service;
        let invoice_line_row_repo = InvoiceLineRowRepository::new(&connection);

        // Create a prescription
        let prescription = InvoiceRow {
            id: "prescription_invoice-0".to_string(),
            invoice_number: 0,
            name_id: mock_name_store_a().id,
            r#type: InvoiceType::Prescription,
            store_id: context.store_id.clone(),
            verified_datetime: None,
            status: InvoiceStatus::Picked,
            ..Default::default()
        };

        InvoiceRowRepository::new(&context.connection)
            .upsert_one(&prescription)
            .unwrap();

        // insert a stock out line to the prescription
        let stock_out_line = InsertStockOutLine {
            id: "prescription_invoice-0-1".to_string(),
            r#type: StockOutType::Prescription,
            invoice_id: prescription.id.clone(),
            stock_line_id: mock_stock_line_b().id.clone(),
            number_of_packs: 1.0,
            ..Default::default()
        };

        invoice_line_service
            .insert_stock_out_line(&context, stock_out_line.clone())
            .unwrap();

        // update the stock out line's prescribed quantity
        let updated_prescribed_quantity = Some(5.0);
        invoice_line_service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: "prescription_invoice-0-1".to_string(),
                    r#type: Some(StockOutType::Prescription),
                    prescribed_quantity: updated_prescribed_quantity,
                    ..Default::default()
                },
            )
            .unwrap();

        let updated_invoice_line = invoice_line_row_repo
            .find_one_by_id(&stock_out_line.id)
            .unwrap()
            .unwrap();

        assert_eq!(
            updated_invoice_line.prescribed_quantity,
            updated_prescribed_quantity
        );
    }

    #[actix_rt::test]
    async fn update_stock_out_line_foreign_price_follows_total() {
        // #2997: a line's foreign price follows its new total at the shipment's rate
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_stock_out_line_foreign_price_follows_total",
            MockDataInserts::all(),
            MockData {
                // The stock the line issues, moved into the shipment's store
                stock_lines: vec![StockLineRow {
                    store_id: mock_store_c().id,
                    ..mock_stock_line_ci_c()[0].clone()
                }],
                ..Default::default()
            },
        )
        .await;

        InvoiceRowRepository::new(&connection)
            .upsert_one(&InvoiceRow {
                currency_id: Some(currency_b().id),
                currency_rate: 2.0,
                ..mock_outbound_shipment_c()
            })
            .unwrap();

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_c().id, "".to_string())
            .unwrap();
        let line_id = mock_outbound_shipment_c_invoice_lines()[0].id.clone();

        service_provider
            .invoice_line_service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: line_id.clone(),
                    number_of_packs: Some(2.0),
                    total_before_tax: Some(18.0),
                    r#type: Some(StockOutType::OutboundShipment),
                    ..Default::default()
                },
            )
            .unwrap();

        let line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&line_id)
            .unwrap()
            .unwrap();
        assert_eq!(line.total_before_tax, 18.0);
        assert_eq!(line.foreign_currency_price_before_tax, Some(9.0));
    }

    // spec/prescriptions contract › editing a dispensed visit: changing a
    // prescription line's amount (which takes no VVM status) keeps its
    // batch's VVM status.
    #[actix_rt::test]
    async fn update_stock_out_line_keeps_batch_vvm_status() {
        let (_, connection, connection_manager, _) = setup_all(
            "update_stock_out_line_keeps_batch_vvm_status",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, "".to_string())
            .unwrap();
        let invoice_line_service = service_provider.invoice_line_service;
        let stock_line_repo = StockLineRowRepository::new(&connection);

        // mock_stock_line_b, moved into the request's store
        let batch = StockLineRow {
            store_id: context.store_id.clone(),
            vvm_status_id: Some(mock_vvm_status_a().id),
            ..mock_stock_line_b()
        };
        stock_line_repo.upsert_one(&batch).unwrap();

        let prescription = InvoiceRow {
            id: "prescription_vvm".to_string(),
            name_id: mock_name_store_a().id,
            r#type: InvoiceType::Prescription,
            store_id: context.store_id.clone(),
            status: InvoiceStatus::Picked,
            ..Default::default()
        };
        InvoiceRowRepository::new(&context.connection)
            .upsert_one(&prescription)
            .unwrap();
        invoice_line_service
            .insert_stock_out_line(
                &context,
                InsertStockOutLine {
                    id: "prescription_vvm-1".to_string(),
                    r#type: StockOutType::Prescription,
                    invoice_id: prescription.id.clone(),
                    stock_line_id: batch.id.clone(),
                    number_of_packs: 1.0,
                    ..Default::default()
                },
            )
            .unwrap();

        invoice_line_service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: "prescription_vvm-1".to_string(),
                    r#type: Some(StockOutType::Prescription),
                    number_of_packs: Some(2.0),
                    ..Default::default()
                },
            )
            .unwrap();

        let after = stock_line_repo
            .find_one_by_id_any_store(&batch.id)
            .unwrap()
            .unwrap();
        assert_eq!(after.vvm_status_id, Some(mock_vvm_status_a().id));
        assert_eq!(
            after.available_number_of_packs,
            batch.available_number_of_packs - 2.0
        );
    }

    // Outbound lines send the VVM status they show on every save, so a line
    // update with none clears the batch's: that is how staff clear it in the
    // outbound line editor. Only prescription lines keep it.
    #[actix_rt::test]
    async fn update_stock_out_line_outbound_clears_vvm_status() {
        let (_, connection, connection_manager, _) = setup_all(
            "update_stock_out_line_outbound_clears_vvm_status",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, "".to_string())
            .unwrap();
        let invoice_line_service = service_provider.invoice_line_service;
        let stock_line_repo = StockLineRowRepository::new(&connection);

        // mock_stock_line_b, moved into the request's store
        let batch = StockLineRow {
            store_id: context.store_id.clone(),
            vvm_status_id: Some(mock_vvm_status_a().id),
            ..mock_stock_line_b()
        };
        stock_line_repo.upsert_one(&batch).unwrap();

        let shipment = InvoiceRow {
            id: "outbound_vvm_clear".to_string(),
            name_id: mock_name_store_a().id,
            r#type: InvoiceType::OutboundShipment,
            store_id: context.store_id.clone(),
            status: InvoiceStatus::New,
            ..Default::default()
        };
        InvoiceRowRepository::new(&context.connection)
            .upsert_one(&shipment)
            .unwrap();
        invoice_line_service
            .insert_stock_out_line(
                &context,
                InsertStockOutLine {
                    id: "outbound_vvm_clear-1".to_string(),
                    r#type: StockOutType::OutboundShipment,
                    invoice_id: shipment.id.clone(),
                    stock_line_id: batch.id.clone(),
                    number_of_packs: 1.0,
                    ..Default::default()
                },
            )
            .unwrap();

        invoice_line_service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: "outbound_vvm_clear-1".to_string(),
                    r#type: Some(StockOutType::OutboundShipment),
                    number_of_packs: Some(1.0),
                    vvm_status_id: None,
                    ..Default::default()
                },
            )
            .unwrap();

        let after = stock_line_repo
            .find_one_by_id_any_store(&batch.id)
            .unwrap()
            .unwrap();
        assert_eq!(after.vvm_status_id, None);
    }

    // The other half of the fix above: a line update that does give a VVM
    // status still sets the batch's, and logs the change against the line.
    #[actix_rt::test]
    async fn update_stock_out_line_sets_given_vvm_status() {
        let (_, connection, connection_manager, _) = setup_all(
            "update_stock_out_line_sets_given_vvm_status",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, "".to_string())
            .unwrap();
        let invoice_line_service = service_provider.invoice_line_service;
        let stock_line_repo = StockLineRowRepository::new(&connection);

        // mock_stock_line_b, moved into the request's store
        let batch = StockLineRow {
            store_id: context.store_id.clone(),
            vvm_status_id: Some(mock_vvm_status_a().id),
            ..mock_stock_line_b()
        };
        stock_line_repo.upsert_one(&batch).unwrap();

        let prescription = InvoiceRow {
            id: "prescription_vvm_given".to_string(),
            name_id: mock_name_store_a().id,
            r#type: InvoiceType::Prescription,
            store_id: context.store_id.clone(),
            status: InvoiceStatus::Picked,
            ..Default::default()
        };
        InvoiceRowRepository::new(&context.connection)
            .upsert_one(&prescription)
            .unwrap();
        invoice_line_service
            .insert_stock_out_line(
                &context,
                InsertStockOutLine {
                    id: "prescription_vvm_given-1".to_string(),
                    r#type: StockOutType::Prescription,
                    invoice_id: prescription.id.clone(),
                    stock_line_id: batch.id.clone(),
                    number_of_packs: 1.0,
                    ..Default::default()
                },
            )
            .unwrap();

        invoice_line_service
            .update_stock_out_line(
                &context,
                UpdateStockOutLine {
                    id: "prescription_vvm_given-1".to_string(),
                    r#type: Some(StockOutType::Prescription),
                    vvm_status_id: Some(mock_vvm_status_b().id),
                    ..Default::default()
                },
            )
            .unwrap();

        let after = stock_line_repo
            .find_one_by_id_any_store(&batch.id)
            .unwrap()
            .unwrap();
        assert_eq!(after.vvm_status_id, Some(mock_vvm_status_b().id));

        let logs = VVMStatusLogRepository::new(&connection)
            .query_by_filter(
                VVMStatusLogFilter::new().invoice_line_id(EqualFilter::equal_to(
                    "prescription_vvm_given-1".to_string(),
                )),
            )
            .unwrap();
        assert_eq!(logs.len(), 1);
        assert_eq!(logs[0].status_id, mock_vvm_status_b().id);
    }
}
