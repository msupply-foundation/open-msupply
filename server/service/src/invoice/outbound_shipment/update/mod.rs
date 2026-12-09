use chrono::{DateTime, NaiveDate, Utc};
use repository::{
    CustomFieldValueType, Invoice, InvoiceLine, InvoiceLineRowRepository, InvoiceRow,
    InvoiceRowRepository, InvoiceStatus, LocationMovementRowRepository, RepositoryError,
    StockLineRowRepository, TransactionError,
};

pub mod generate;
pub mod validate;

use generate::generate;
use validate::validate;

use crate::NullableUpdate;
use crate::activity_log::{activity_log_entry, log_type_from_invoice_status};
use crate::custom_field::CustomFieldPatchProblem;
use crate::invoice::outbound_shipment::update::generate::GenerateResult;
use crate::invoice::query::get_invoice;
use crate::invoice_line::ShipmentTaxUpdate;
use crate::invoice_line::stock_out_line::{
    StockOutType,
    delete::{DeleteStockOutLine, DeleteStockOutLineError, delete_stock_out_line},
};
use crate::processors::ProcessorType::RequisitionAutoFinalise;
use crate::service_provider::ServiceContext;

#[derive(Clone, Debug, PartialEq)]
pub enum UpdateOutboundShipmentStatus {
    Allocated,
    Picked,
    Shipped,
}
#[derive(Clone, Debug, PartialEq, Default)]
pub struct UpdateOutboundShipment {
    pub id: String,
    pub status: Option<UpdateOutboundShipmentStatus>,
    pub on_hold: Option<bool>,
    pub comment: Option<String>,
    pub their_reference: Option<String>,
    pub colour: Option<String>,
    pub transport_reference: Option<String>,
    pub tax: Option<ShipmentTaxUpdate>,
    pub currency_id: Option<String>,
    pub currency_rate: Option<f64>,
    pub expected_delivery_date: Option<NullableUpdate<NaiveDate>>,
    pub shipping_method_id: Option<NullableUpdate<String>>,
    /// The campaign this shipment issues for (null = routine). Existing lines
    /// are left as they are.
    pub campaign_id: Option<NullableUpdate<String>>,
    pub backdated_datetime: Option<DateTime<Utc>>,
    /// Patch of customFields key -> value merged into `invoice.custom_fields`
    /// (a JSON `null` deletes that key; keys absent from the patch are left
    /// as-is). Keys must be visible for the "outbound_shipment" scope.
    pub custom_fields: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Debug, PartialEq)]
pub enum UpdateOutboundShipmentError {
    CannotReverseInvoiceStatus,
    CannotChangeStatusOfInvoiceOnHold,
    InvoiceDoesNotExist,
    InvoiceIsNotEditable,
    NotAnOutboundShipment,
    NotThisStoreInvoice,
    CannotIssueInForeignCurrency,
    OtherPartyDoesNotExist,
    ShippingMethodDoesNotExist,
    CampaignDoesNotExist,
    /// A customFields patch key is not a visible outbound shipment property.
    UnknownPropertyKey(String),
    /// A customFields patch gives a defined property a value of the wrong
    /// shape for its value type.
    InvalidPropertyValue {
        key: String,
        expected: CustomFieldValueType,
    },
    // Error applies to unallocated lines with above zero quantity
    CanOnlyChangeToAllocatedWhenNoUnallocatedLines(Vec<InvoiceLine>),
    CannotHaveEstimatedDeliveryDateBeforeShippedDate,
    CantBackDate(String),
    ExceedsMaximumBackdatingDays,
    // Internal
    UpdatedInvoiceDoesNotExist,
    DatabaseError(RepositoryError),
    PreferenceError(crate::preference::PreferenceError),
    /// Holds the id of the invalid invoice line
    InvoiceLineHasNoStockLine(String),
    /// Deleting one of the lines removed by backdating failed
    LineDeleteError {
        line_id: String,
        error: DeleteStockOutLineError,
    },
}

impl From<CustomFieldPatchProblem> for UpdateOutboundShipmentError {
    fn from(problem: CustomFieldPatchProblem) -> Self {
        match problem {
            CustomFieldPatchProblem::UnknownKey(key) => {
                UpdateOutboundShipmentError::UnknownPropertyKey(key)
            }
            CustomFieldPatchProblem::WrongValueType { key, expected } => {
                UpdateOutboundShipmentError::InvalidPropertyValue { key, expected }
            }
        }
    }
}

type OutError = UpdateOutboundShipmentError;

/// The patch's backdated datetime, but only when it differs from the one the invoice
/// already carries. Backdating is destructive - every line goes - so it must trigger on
/// a *change*, not on the field's mere presence: a client that sends a full patch,
/// echoing the datetime already stored, must not lose its lines.
pub(crate) fn backdated_datetime_change(
    input: Option<DateTime<Utc>>,
    invoice: &InvoiceRow,
) -> Option<DateTime<Utc>> {
    input.filter(|datetime| Some(datetime.naive_utc()) != invoice.backdated_datetime)
}

pub fn update_outbound_shipment(
    ctx: &ServiceContext,
    patch: UpdateOutboundShipment,
) -> Result<Invoice, OutError> {
    let invoice = ctx
        .connection
        .transaction_sync(|connection| {
            let (invoice, status_changed) = validate(connection, &ctx.store_id, &patch)?;
            let GenerateResult {
                batches_to_update,
                update_invoice,
                lines_to_trim,
                backdated_lines_to_delete,
                location_movements,
                update_lines,
            } = generate(&ctx.store_id, invoice, patch.clone(), connection)?;

            // Backdating removes the shipment's lines. They go through the stock out line
            // service so that the stock they had reserved is released - deleting the rows
            // directly leaves the reservation behind, silently reducing available stock
            // (open-msupply#12574). Done before the invoice row is updated so the delete
            // still sees the invoice as New (the only status that can be backdated), which
            // is both editable and reservation-only.
            if let Some(lines) = backdated_lines_to_delete {
                for line in lines {
                    delete_stock_out_line(
                        ctx,
                        DeleteStockOutLine {
                            id: line.id.clone(),
                            r#type: Some(StockOutType::OutboundShipment),
                        },
                    )
                    .map_err(|error| OutError::LineDeleteError {
                        line_id: line.id,
                        error,
                    })?;
                }
            }

            InvoiceRowRepository::new(connection).upsert_one(&update_invoice)?;
            let invoice_line_repo = InvoiceLineRowRepository::new(connection);

            if let Some(stock_lines) = batches_to_update {
                let repository = StockLineRowRepository::new(connection);
                for stock_line in stock_lines {
                    repository.upsert_one(&stock_line)?;
                }
            }

            if let Some(lines) = lines_to_trim {
                for line in lines {
                    invoice_line_repo.delete(&line.id)?;
                }
            }

            if let Some(movements) = location_movements {
                for movement in movements {
                    LocationMovementRowRepository::new(connection).upsert_one(&movement)?;
                }
            }

            if let Some(update_lines) = update_lines {
                for line in update_lines {
                    invoice_line_repo.upsert_one(&line)?;
                }
            }

            if status_changed {
                activity_log_entry(
                    ctx,
                    log_type_from_invoice_status(&update_invoice.status, false),
                    Some(update_invoice.id.to_string()),
                    None,
                    None,
                )?;
            }

            get_invoice(ctx, None, &update_invoice.id, None)
                .map_err(OutError::DatabaseError)?
                .ok_or(OutError::UpdatedInvoiceDoesNotExist)
        })
        .map_err(|error| error.to_inner_error())?;

    ctx.processors_trigger.trigger_invoice_transfer_processors();
    ctx.processors_trigger
        .trigger_processor(RequisitionAutoFinalise);

    Ok(invoice)
}

impl From<RepositoryError> for UpdateOutboundShipmentError {
    fn from(error: RepositoryError) -> Self {
        UpdateOutboundShipmentError::DatabaseError(error)
    }
}

impl From<crate::preference::PreferenceError> for UpdateOutboundShipmentError {
    fn from(error: crate::preference::PreferenceError) -> Self {
        UpdateOutboundShipmentError::PreferenceError(error)
    }
}

impl From<TransactionError<UpdateOutboundShipmentError>> for UpdateOutboundShipmentError {
    fn from(error: TransactionError<UpdateOutboundShipmentError>) -> Self {
        match error {
            TransactionError::Transaction { msg, level } => {
                UpdateOutboundShipmentError::DatabaseError(RepositoryError::TransactionError {
                    msg,
                    level,
                })
            }
            TransactionError::Inner(e) => e,
        }
    }
}

impl UpdateOutboundShipmentStatus {
    pub fn full_status(&self) -> InvoiceStatus {
        match self {
            UpdateOutboundShipmentStatus::Allocated => InvoiceStatus::Allocated,
            UpdateOutboundShipmentStatus::Picked => InvoiceStatus::Picked,
            UpdateOutboundShipmentStatus::Shipped => InvoiceStatus::Shipped,
        }
    }

    pub fn full_status_option(
        status: &Option<UpdateOutboundShipmentStatus>,
    ) -> Option<InvoiceStatus> {
        status.as_ref().map(|status| status.full_status())
    }
}

impl UpdateOutboundShipment {
    pub fn full_status(&self) -> Option<InvoiceStatus> {
        self.status.as_ref().map(|status| status.full_status())
    }
}

#[cfg(test)]
mod test {
    use chrono::NaiveDate;
    use repository::{
        ActivityLogRowRepository, ActivityLogType, ChangelogCondition, ChangelogRepository,
        CursorAndLimit, InvoiceLineRow, InvoiceLineRowRepository, InvoiceLineType, InvoiceRow,
        InvoiceRowRepository, InvoiceStatus, InvoiceType, NameRow, NameStoreJoinRow, PreferenceRow,
        PreferenceRowRepository, StockLineRow, StockLineRowRepository, StorageConnection,
        mock::{
            MockData, MockDataInserts, currency_a, currency_b, mock_campaign_a,
            mock_inbound_shipment_a, mock_item_a, mock_item_service_item, mock_name_a,
            mock_outbound_shipment_b, mock_outbound_shipment_c, mock_outbound_shipment_on_hold,
            mock_outbound_shipment_picked, mock_store_a, mock_store_c,
        },
        test_db::setup_all_with_data,
    };

    use crate::{
        NullableUpdate,
        invoice::outbound_shipment::update::{
            UpdateOutboundShipment, UpdateOutboundShipmentStatus,
        },
        invoice_line::ShipmentTaxUpdate,
        service_provider::ServiceProvider,
    };

    use super::{UpdateOutboundShipmentError, backdated_datetime_change};

    type ServiceError = UpdateOutboundShipmentError;

    #[test]
    fn backdated_datetime_change_gates_on_change_not_presence() {
        use chrono::{Duration, TimeZone, Utc};

        let stored = Utc.with_ymd_and_hms(2026, 7, 26, 22, 59, 59).unwrap();
        let backdated_invoice = InvoiceRow {
            backdated_datetime: Some(stored.naive_utc()),
            ..Default::default()
        };
        let never_backdated = InvoiceRow::default();

        // Absent from the patch: never a change
        assert_eq!(backdated_datetime_change(None, &never_backdated), None);
        assert_eq!(backdated_datetime_change(None, &backdated_invoice), None);

        // First backdate: a change
        assert_eq!(
            backdated_datetime_change(Some(stored), &never_backdated),
            Some(stored)
        );

        // Echo of the stored value: not a change
        assert_eq!(
            backdated_datetime_change(Some(stored), &backdated_invoice),
            None
        );

        // A different value: a change
        let other = stored - Duration::days(1);
        assert_eq!(
            backdated_datetime_change(Some(other), &backdated_invoice),
            Some(other)
        );
    }

    /// Turn the backdating preference on for shipments. `max_days` bounds how far back
    /// the window reaches; zero leaves the past unbounded.
    fn enable_backdating(connection: &StorageConnection, max_days: u32) {
        PreferenceRowRepository::new(connection)
            .upsert_one(&PreferenceRow {
                id: "backdating_global".to_string(),
                key: "backdating".to_string(),
                value: format!(
                    r#"{{"shipmentsEnabled":true,"inventoryAdjustmentsEnabled":false,"maxDays":{max_days}}}"#
                ),
                store_id: None,
            })
            .unwrap();
    }

    #[actix_rt::test]
    async fn update_outbound_shipment_errors() {
        fn outbound_shipment_no_stock() -> InvoiceRow {
            InvoiceRow {
                id: String::from("outbound_shipment_no_stock"),
                name_id: String::from("name_store_a"),
                store_id: String::from("store_a"),
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::Allocated,
                created_datetime: NaiveDate::from_ymd_opt(1970, 1, 7)
                    .unwrap()
                    .and_hms_milli_opt(15, 30, 0, 0)
                    .unwrap(),
                allocated_datetime: Some(
                    NaiveDate::from_ymd_opt(1970, 1, 7)
                        .unwrap()
                        .and_hms_milli_opt(15, 30, 0, 0)
                        .unwrap(),
                ),
                ..Default::default()
            }
        }

        fn invoice_line_no_stock() -> InvoiceLineRow {
            InvoiceLineRow {
                id: String::from("outbound_shipment_no_stock_line_a"),
                invoice_id: String::from("outbound_shipment_no_stock"),
                item_id: String::from("item_a"),
                item_name: String::from("Item A"),
                item_code: String::from("item_a_code"),
                batch: None,
                r#type: InvoiceLineType::StockOut,
                ..Default::default()
            }
        }

        let (_, _, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_errors",
            MockDataInserts::all(),
            MockData {
                invoices: vec![outbound_shipment_no_stock()],
                invoice_lines: vec![invoice_line_no_stock()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_c().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        // CannotReverseInvoiceStatus
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: mock_outbound_shipment_picked().id,
                    status: Some(UpdateOutboundShipmentStatus::Allocated),
                    ..Default::default()
                }
            ),
            Err(ServiceError::CannotReverseInvoiceStatus)
        );
        // InvoiceDoesNotExist
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: "invalid".to_string(),
                    ..Default::default()
                }
            ),
            Err(ServiceError::InvoiceDoesNotExist)
        );
        // InvoiceIsNotEditable
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: mock_outbound_shipment_b().id,
                    status: Some(UpdateOutboundShipmentStatus::Shipped),
                    ..Default::default()
                }
            ),
            Err(ServiceError::InvoiceIsNotEditable)
        );
        // NotAnOutboundShipment
        context.store_id = mock_store_a().id;
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: mock_inbound_shipment_a().id,
                    ..Default::default()
                }
            ),
            Err(ServiceError::NotAnOutboundShipment)
        );
        // InvoiceLineHasNoStockLine
        context.store_id = mock_store_a().id;
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: outbound_shipment_no_stock().id,
                    status: Some(UpdateOutboundShipmentStatus::Picked),
                    ..Default::default()
                }
            ),
            Err(ServiceError::InvoiceLineHasNoStockLine(
                invoice_line_no_stock().id.clone()
            ))
        );
        // CannotChangeStatusOfInvoiceOnHold
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: mock_outbound_shipment_on_hold().id,
                    status: Some(UpdateOutboundShipmentStatus::Picked),
                    ..Default::default()
                }
            ),
            Err(ServiceError::CannotChangeStatusOfInvoiceOnHold)
        );
        // NotThisStoreInvoice
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: mock_outbound_shipment_c().id,
                    status: Some(UpdateOutboundShipmentStatus::Picked),
                    ..Default::default()
                }
            ),
            Err(ServiceError::NotThisStoreInvoice)
        );
    }

    // Wiki rule (Test: Distribution): "Confirm allocation with placeholders →
    // Reject (require batch assignment)". Advancing a New outbound shipment to
    // Allocated/Picked/Shipped must fail while any unallocated line still has a
    // non-zero quantity — zero-qty unallocated lines are trimmed silently
    // (covered by update_outbound_shipment_success_trim_unallocated_line).
    #[actix_rt::test]
    async fn update_outbound_shipment_cannot_change_to_allocated_with_unallocated_lines() {
        fn invoice() -> InvoiceRow {
            InvoiceRow {
                id: "invoice_with_placeholder".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::New,
                ..Default::default()
            }
        }

        fn unallocated_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "placeholder_line".to_string(),
                invoice_id: invoice().id,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::UnallocatedStock,
                pack_size: 1.0,
                number_of_packs: 5.0,
                ..Default::default()
            }
        }

        let (_, _, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_cannot_change_to_allocated_with_unallocated_lines",
            MockDataInserts::all(),
            MockData {
                invoices: vec![invoice()],
                invoice_lines: vec![unallocated_line()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        for status in [
            UpdateOutboundShipmentStatus::Allocated,
            UpdateOutboundShipmentStatus::Picked,
            UpdateOutboundShipmentStatus::Shipped,
        ] {
            let result = service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    status: Some(status.clone()),
                    ..Default::default()
                },
            );

            match result {
                Err(ServiceError::CanOnlyChangeToAllocatedWhenNoUnallocatedLines(lines)) => {
                    let ids: Vec<String> = lines
                        .iter()
                        .map(|l| l.invoice_line_row.id.clone())
                        .collect();
                    assert_eq!(
                        ids,
                        vec![unallocated_line().id],
                        "expected the offending placeholder line to be returned for {:?}",
                        status
                    );
                }
                other => panic!(
                    "expected CanOnlyChangeToAllocatedWhenNoUnallocatedLines for {:?}, got {:?}",
                    status, other
                ),
            }
        }
    }

    #[actix_rt::test]
    async fn update_outbound_shipment_success_trim_unallocated_line() {
        fn invoice() -> InvoiceRow {
            InvoiceRow {
                id: "invoice".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                ..Default::default()
            }
        }

        fn invoice_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "invoice_line".to_string(),
                invoice_id: invoice().id,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::UnallocatedStock,
                pack_size: 1.0,
                number_of_packs: 0.0,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_success_trim_unallocated_line",
            MockDataInserts::all(),
            MockData {
                invoices: vec![invoice()],
                invoice_lines: vec![invoice_line()],
                ..Default::default()
            },
        )
        .await;

        assert_eq!(
            InvoiceLineRowRepository::new(&connection).find_one_by_id(&invoice_line().id),
            Ok(Some(invoice_line()))
        );

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        let update = UpdateOutboundShipment {
            id: invoice().id,
            status: Some(UpdateOutboundShipmentStatus::Picked),
            ..Default::default()
        };
        let result = service.update_outbound_shipment(&context, update);

        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        assert_eq!(
            InvoiceLineRowRepository::new(&connection).find_one_by_id(&invoice_line().id),
            Ok(None)
        );
    }

    #[actix_rt::test]
    async fn update_outbound_shipment_success() {
        fn invoice() -> InvoiceRow {
            InvoiceRow {
                id: "test_invoice_pricing".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                ..Default::default()
            }
        }

        fn customer() -> NameRow {
            NameRow {
                id: "customer".to_string(),
                ..Default::default()
            }
        }

        fn customer_join() -> NameStoreJoinRow {
            NameStoreJoinRow {
                id: "customer_join".to_string(),
                name_id: customer().id,
                store_id: mock_store_a().id,
                name_is_customer: true,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_success",
            MockDataInserts::all(),
            MockData {
                invoices: vec![invoice()],
                names: vec![customer()],
                name_store_joins: vec![customer_join()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        // Test all fields apart from status
        fn get_update() -> UpdateOutboundShipment {
            UpdateOutboundShipment {
                id: invoice().id,
                status: None,
                on_hold: Some(true),
                comment: Some("comment".to_string()),
                their_reference: Some("their_reference".to_string()),
                colour: Some("colour".to_string()),
                transport_reference: Some("transport_reference".to_string()),
                tax: Some(ShipmentTaxUpdate {
                    percentage: Some(15.0),
                }),
                currency_id: None,
                currency_rate: None,
                expected_delivery_date: Some(NullableUpdate {
                    value: NaiveDate::from_ymd_opt(2025, 1, 7),
                }),
                ..Default::default()
            }
        }

        let result = service.update_outbound_shipment(&context, get_update());

        assert!(result.is_ok());

        let updated_record = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&invoice().id)
            .unwrap()
            .unwrap();

        assert_eq!(updated_record, {
            let UpdateOutboundShipment {
                id: _,
                status: _,
                on_hold,
                comment,
                their_reference,
                colour,
                transport_reference,
                tax,
                currency_id: _,
                currency_rate: _,
                expected_delivery_date,
                shipping_method_id: _,
                campaign_id: _,
                backdated_datetime: _,
                custom_fields: _,
            } = get_update();
            InvoiceRow {
                on_hold: on_hold.unwrap(),
                comment,
                their_reference,
                colour,
                transport_reference,
                tax_percentage: tax.map(|tax| tax.percentage.unwrap()),
                expected_delivery_date: expected_delivery_date.and_then(|v| v.value),
                ..invoice()
            }
        });

        // helpers to compare totals
        let stock_lines_for_invoice_lines = |invoice_lines: &Vec<InvoiceLineRow>| {
            let stock_line_ids: Vec<String> = invoice_lines
                .iter()
                .filter_map(|invoice| invoice.stock_line_id.to_owned())
                .collect();
            StockLineRowRepository::new(&connection)
                .find_many_by_ids(&stock_line_ids)
                .unwrap()
        };
        // calculates the expected stock line total for every invoice line row
        let expected_stock_line_totals = |invoice_lines: &Vec<InvoiceLineRow>| {
            let stock_lines = stock_lines_for_invoice_lines(invoice_lines);
            let expected_stock_line_totals: Vec<(StockLineRow, f64)> = stock_lines
                .into_iter()
                .map(|line| {
                    let invoice_line = invoice_lines
                        .iter()
                        .find(|il| il.stock_line_id.clone().unwrap() == line.id)
                        .unwrap();
                    let expected_total = line.total_number_of_packs - invoice_line.number_of_packs;
                    (line, expected_total)
                })
                .collect();
            expected_stock_line_totals
        };
        let assert_stock_line_totals =
            |invoice_lines: &Vec<InvoiceLineRow>, expected: &Vec<(StockLineRow, f64)>| {
                let stock_lines = stock_lines_for_invoice_lines(invoice_lines);
                for line in stock_lines {
                    let expected = expected.iter().find(|l| l.0.id == line.id).unwrap();
                    assert_eq!(line.total_number_of_packs, expected.1);
                }
            };

        let invoice = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&mock_outbound_shipment_c().id)
            .unwrap()
            .unwrap();
        let invoice_lines = InvoiceLineRowRepository::new(&connection)
            .find_many_by_invoice_id(&invoice.id)
            .unwrap();
        let expected_stock_line_totals = expected_stock_line_totals(&invoice_lines);

        context.store_id = mock_store_c().id;
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: mock_outbound_shipment_c().id,
                    status: Some(UpdateOutboundShipmentStatus::Picked),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_stock_line_totals(&invoice_lines, &expected_stock_line_totals);

        let log = ActivityLogRowRepository::new(&connection)
            .find_many_by_record_id(&mock_outbound_shipment_c().id)
            .unwrap()
            .into_iter()
            .find(|l| l.r#type == ActivityLogType::InvoiceStatusPicked)
            .unwrap();
        assert_eq!(log.r#type, ActivityLogType::InvoiceStatusPicked);
    }

    #[actix_rt::test]
    async fn update_outbound_shipment_check_stock_adjustments() {
        fn invoice() -> InvoiceRow {
            InvoiceRow {
                id: "invoice".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                ..Default::default()
            }
        }

        fn stock_line() -> StockLineRow {
            StockLineRow {
                id: "stock_line".to_string(),
                store_id: mock_store_a().id,
                available_number_of_packs: 8.0,
                total_number_of_packs: 10.0,
                pack_size: 1.0,
                item_id: mock_item_a().id,
                ..Default::default()
            }
        }

        fn invoice_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "invoice_line".to_string(),
                invoice_id: invoice().id,
                stock_line_id: Some(stock_line().id),
                number_of_packs: 2.0,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockOut,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_check_stock_adjustments",
            MockDataInserts::none()
                .units()
                .items()
                .names()
                .stores()
                .currencies(),
            MockData {
                invoices: vec![invoice()],
                stock_lines: vec![stock_line()],
                invoice_lines: vec![invoice_line()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        // Change to PICKED
        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: invoice().id,
                status: Some(UpdateOutboundShipmentStatus::Picked),
                ..Default::default()
            },
        );

        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        let stock_line_repo = StockLineRowRepository::new(&connection);

        // Stock line total_number_of_packs should have been reduced
        let new_stock_line = StockLineRow {
            total_number_of_packs: 8.0,
            ..stock_line()
        };
        assert_eq!(
            stock_line_repo
                .find_one_by_id(&new_stock_line.id)
                .unwrap()
                .unwrap(),
            new_stock_line
        );

        // Try changing to shipped again to PICKED
        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: invoice().id,
                status: Some(UpdateOutboundShipmentStatus::Picked),
                ..Default::default()
            },
        );

        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        let stock_line_repo = StockLineRowRepository::new(&connection);

        // Stock line should not have changed
        assert_eq!(
            stock_line_repo
                .find_one_by_id(&new_stock_line.id)
                .unwrap()
                .unwrap(),
            new_stock_line
        );

        // Change to SHIPPED
        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: invoice().id,
                status: Some(UpdateOutboundShipmentStatus::Shipped),
                ..Default::default()
            },
        );

        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        let stock_line_repo = StockLineRowRepository::new(&connection);
        // Stock line should not have changed
        assert_eq!(
            stock_line_repo
                .find_one_by_id(&new_stock_line.id)
                .unwrap()
                .unwrap(),
            new_stock_line
        );

        // Check again, going straight to SHIPPED

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_check_stock_adjustments2",
            MockDataInserts::none()
                .units()
                .items()
                .names()
                .stores()
                .currencies(),
            MockData {
                invoices: vec![invoice()],
                stock_lines: vec![stock_line()],
                invoice_lines: vec![invoice_line()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        // Change to SHIPPED
        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: invoice().id,
                status: Some(UpdateOutboundShipmentStatus::Shipped),
                ..Default::default()
            },
        );

        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        let stock_line_repo = StockLineRowRepository::new(&connection);

        // Stock line total_number_of_packs should have been reduced
        assert_eq!(
            stock_line_repo
                .find_one_by_id(&stock_line().id)
                .unwrap()
                .unwrap(),
            StockLineRow {
                total_number_of_packs: 8.0,
                ..stock_line()
            }
        );
    }

    #[actix_rt::test]
    async fn update_outbound_shipment_backdate_errors() {
        use chrono::{Duration, Utc};

        fn new_outbound() -> InvoiceRow {
            InvoiceRow {
                id: "new_outbound_for_backdate".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::New,
                ..Default::default()
            }
        }

        fn picked_outbound() -> InvoiceRow {
            InvoiceRow {
                id: "picked_outbound_for_backdate".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::Picked,
                picked_datetime: Some(Utc::now().naive_utc()),
                allocated_datetime: Some(Utc::now().naive_utc()),
                ..Default::default()
            }
        }

        fn outbound_with_line() -> InvoiceRow {
            InvoiceRow {
                id: "outbound_with_line_for_backdate".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::New,
                ..Default::default()
            }
        }

        fn line_for_outbound() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "line_for_backdate_test".to_string(),
                invoice_id: outbound_with_line().id,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockOut,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_backdate_errors",
            MockDataInserts::all(),
            MockData {
                invoices: vec![new_outbound(), picked_outbound(), outbound_with_line()],
                invoice_lines: vec![line_for_outbound()],
                ..Default::default()
            },
        )
        .await;

        enable_backdating(&connection, 30);

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        let two_days_ago = Utc::now() - Duration::days(2);

        // CantBackDate: not a New outbound
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: picked_outbound().id,
                    backdated_datetime: Some(two_days_ago),
                    ..Default::default()
                }
            ),
            Err(ServiceError::CantBackDate(
                "Can only backdate new outbound shipments".to_string()
            ))
        );

        // Backdating with existing lines should succeed (lines deleted atomically)
        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: outbound_with_line().id,
                backdated_datetime: Some(two_days_ago),
                ..Default::default()
            },
        );
        assert!(result.is_ok(), "Expected Ok, got {:#?}", result);

        // CantBackDate: future date
        let future = Utc::now() + Duration::days(5);
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: new_outbound().id,
                    backdated_datetime: Some(future),
                    ..Default::default()
                }
            ),
            Err(ServiceError::CantBackDate(
                "Cannot set date in the future".to_string()
            ))
        );

        // ExceedsMaximumBackdatingDays: older than max_days (30) configured above
        let thirty_one_days_ago = Utc::now() - Duration::days(31);
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: new_outbound().id,
                    backdated_datetime: Some(thirty_one_days_ago),
                    ..Default::default()
                }
            ),
            Err(ServiceError::ExceedsMaximumBackdatingDays)
        );
    }

    #[actix_rt::test]
    async fn update_outbound_shipment_backdate_success() {
        use chrono::{Duration, Utc};

        fn new_outbound() -> InvoiceRow {
            InvoiceRow {
                id: "new_outbound_backdate_success".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::New,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_backdate_success",
            MockDataInserts::all(),
            MockData {
                invoices: vec![new_outbound()],
                ..Default::default()
            },
        )
        .await;

        enable_backdating(&connection, 0);

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        let two_days_ago = Utc::now() - Duration::days(2);

        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: new_outbound().id,
                backdated_datetime: Some(two_days_ago),
                ..Default::default()
            },
        );

        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        let updated = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&new_outbound().id)
            .unwrap()
            .unwrap();

        assert_eq!(updated.backdated_datetime, Some(two_days_ago.naive_utc()));
        // Status datetimes should not be set (invoice is still New)
        assert_eq!(updated.allocated_datetime, None);
        assert_eq!(updated.picked_datetime, None);
    }

    // Regression test for #12574: backdating removes the shipment's lines, and the stock
    // those lines had reserved must be released - otherwise available stock stays reduced
    // with no shipment to explain the gap.
    #[actix_rt::test]
    async fn update_outbound_shipment_backdate_releases_reserved_stock() {
        use chrono::{Duration, Utc};

        fn new_outbound() -> InvoiceRow {
            InvoiceRow {
                id: "backdate_release_outbound".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::New,
                ..Default::default()
            }
        }

        // 2 of the 10 packs on hand are reserved by the invoice line below
        fn stock_line() -> StockLineRow {
            StockLineRow {
                id: "backdate_release_stock_line".to_string(),
                store_id: mock_store_a().id,
                available_number_of_packs: 8.0,
                total_number_of_packs: 10.0,
                pack_size: 1.0,
                item_id: mock_item_a().id,
                ..Default::default()
            }
        }

        fn invoice_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "backdate_release_invoice_line".to_string(),
                invoice_id: new_outbound().id,
                stock_line_id: Some(stock_line().id),
                number_of_packs: 2.0,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockOut,
                ..Default::default()
            }
        }

        // A placeholder line reserves nothing, so it should just be removed
        fn unallocated_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "backdate_release_unallocated_line".to_string(),
                invoice_id: new_outbound().id,
                number_of_packs: 5.0,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::UnallocatedStock,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_backdate_releases_reserved_stock",
            MockDataInserts::all(),
            MockData {
                invoices: vec![new_outbound()],
                stock_lines: vec![stock_line()],
                invoice_lines: vec![invoice_line(), unallocated_line()],
                ..Default::default()
            },
        )
        .await;

        enable_backdating(&connection, 30);

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        let two_days_ago = Utc::now() - Duration::days(2);

        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: new_outbound().id,
                backdated_datetime: Some(two_days_ago),
                ..Default::default()
            },
        );
        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        // Both lines are gone
        let invoice_line_repo = InvoiceLineRowRepository::new(&connection);
        assert_eq!(
            invoice_line_repo
                .find_one_by_id(&invoice_line().id)
                .unwrap(),
            None
        );
        assert_eq!(
            invoice_line_repo
                .find_one_by_id(&unallocated_line().id)
                .unwrap(),
            None
        );

        // And the packs the deleted line had reserved are available again, with stock on
        // hand untouched (the shipment was never picked)
        assert_eq!(
            StockLineRowRepository::new(&connection)
                .find_one_by_id(&stock_line().id)
                .unwrap()
                .unwrap(),
            StockLineRow {
                available_number_of_packs: 10.0,
                ..stock_line()
            }
        );
    }

    // A line carrying a VVM status log: the log references the invoice line by a foreign
    // key, so removing the line has to take its log with it.
    #[actix_rt::test]
    async fn update_outbound_shipment_backdate_removes_a_lines_vvm_status_log() {
        use chrono::{Duration, Utc};
        use repository::{
            mock::mock_vvm_status_a,
            vvm_status::vvm_status_log_row::{VVMStatusLogRow, VVMStatusLogRowRepository},
        };

        fn new_outbound() -> InvoiceRow {
            InvoiceRow {
                id: "backdate_vvm_outbound".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::New,
                ..Default::default()
            }
        }

        fn stock_line() -> StockLineRow {
            StockLineRow {
                id: "backdate_vvm_stock_line".to_string(),
                store_id: mock_store_a().id,
                available_number_of_packs: 8.0,
                total_number_of_packs: 10.0,
                pack_size: 1.0,
                item_id: mock_item_a().id,
                ..Default::default()
            }
        }

        fn invoice_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "backdate_vvm_invoice_line".to_string(),
                invoice_id: new_outbound().id,
                stock_line_id: Some(stock_line().id),
                number_of_packs: 2.0,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockOut,
                ..Default::default()
            }
        }

        fn vvm_status_log() -> VVMStatusLogRow {
            VVMStatusLogRow {
                id: "backdate_vvm_status_log".to_string(),
                status_id: mock_vvm_status_a().id,
                created_datetime: Utc::now().naive_utc(),
                stock_line_id: stock_line().id,
                comment: None,
                created_by: "".to_string(),
                invoice_line_id: Some(invoice_line().id),
                store_id: mock_store_a().id,
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_backdate_removes_a_lines_vvm_status_log",
            MockDataInserts::all(),
            MockData {
                invoices: vec![new_outbound()],
                stock_lines: vec![stock_line()],
                invoice_lines: vec![invoice_line()],
                ..Default::default()
            },
        )
        .await;

        let vvm_log_repo = VVMStatusLogRowRepository::new(&connection);
        vvm_log_repo.upsert_one(&vvm_status_log()).unwrap();
        enable_backdating(&connection, 30);

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: new_outbound().id,
                backdated_datetime: Some(Utc::now() - Duration::days(2)),
                ..Default::default()
            },
        );
        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        // The line, and the log that pointed at it, are both gone - and the reservation
        // is still released
        assert_eq!(
            InvoiceLineRowRepository::new(&connection)
                .find_one_by_id(&invoice_line().id)
                .unwrap(),
            None
        );
        assert_eq!(
            vvm_log_repo.find_one_by_id(&vvm_status_log().id).unwrap(),
            None
        );
        assert_eq!(
            StockLineRowRepository::new(&connection)
                .find_one_by_id(&stock_line().id)
                .unwrap()
                .unwrap(),
            StockLineRow {
                available_number_of_packs: 10.0,
                ..stock_line()
            }
        );
    }

    // Backdating triggers on a *change* to the datetime, not on its presence: a client
    // echoing the datetime the invoice already carries keeps its lines.
    #[actix_rt::test]
    async fn update_outbound_shipment_echoed_backdated_datetime_keeps_lines() {
        use chrono::{Duration, Timelike, Utc};

        // Sub-second precision doesn't survive a round trip through every backend, and
        // the point of the test is an exact match against what's stored
        let already_backdated = (Utc::now() - Duration::days(2))
            .naive_utc()
            .with_nanosecond(0)
            .unwrap();

        fn outbound(backdated_datetime: chrono::NaiveDateTime) -> InvoiceRow {
            InvoiceRow {
                id: "echoed_backdate_outbound".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::New,
                backdated_datetime: Some(backdated_datetime),
                ..Default::default()
            }
        }

        fn stock_line() -> StockLineRow {
            StockLineRow {
                id: "echoed_backdate_stock_line".to_string(),
                store_id: mock_store_a().id,
                available_number_of_packs: 8.0,
                total_number_of_packs: 10.0,
                pack_size: 1.0,
                item_id: mock_item_a().id,
                ..Default::default()
            }
        }

        fn invoice_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "echoed_backdate_invoice_line".to_string(),
                invoice_id: "echoed_backdate_outbound".to_string(),
                stock_line_id: Some(stock_line().id),
                number_of_packs: 2.0,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockOut,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_echoed_backdated_datetime_keeps_lines",
            MockDataInserts::all(),
            MockData {
                invoices: vec![outbound(already_backdated)],
                stock_lines: vec![stock_line()],
                invoice_lines: vec![invoice_line()],
                ..Default::default()
            },
        )
        .await;

        enable_backdating(&connection, 30);

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        // A full patch that carries the stored datetime unchanged, alongside a real edit
        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: outbound(already_backdated).id,
                comment: Some("unrelated edit".to_string()),
                backdated_datetime: Some(already_backdated.and_utc()),
                ..Default::default()
            },
        );
        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        let updated = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&outbound(already_backdated).id)
            .unwrap()
            .unwrap();
        assert_eq!(updated.comment, Some("unrelated edit".to_string()));
        assert_eq!(updated.backdated_datetime, Some(already_backdated));

        // The line survived, and its reservation was neither released nor doubled
        assert_eq!(
            InvoiceLineRowRepository::new(&connection)
                .find_one_by_id(&invoice_line().id)
                .unwrap(),
            Some(invoice_line())
        );
        assert_eq!(
            StockLineRowRepository::new(&connection)
                .find_one_by_id(&stock_line().id)
                .unwrap()
                .unwrap(),
            stock_line()
        );
    }

    // The other half of gating on change: an echoed datetime on an invoice that has
    // moved past New is a no-op, not a CantBackDate rejection - a full-patch client must
    // still be able to edit an allocated shipment it once backdated.
    #[actix_rt::test]
    async fn update_outbound_shipment_echoed_backdated_datetime_accepted_past_new() {
        use chrono::{Duration, Timelike, Utc};

        let already_backdated = (Utc::now() - Duration::days(2))
            .naive_utc()
            .with_nanosecond(0)
            .unwrap();

        fn outbound(backdated_datetime: chrono::NaiveDateTime) -> InvoiceRow {
            InvoiceRow {
                id: "echoed_backdate_allocated_outbound".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::Allocated,
                allocated_datetime: Some(backdated_datetime),
                backdated_datetime: Some(backdated_datetime),
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_echoed_backdated_datetime_accepted_past_new",
            MockDataInserts::all(),
            MockData {
                invoices: vec![outbound(already_backdated)],
                ..Default::default()
            },
        )
        .await;

        enable_backdating(&connection, 30);

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: outbound(already_backdated).id,
                comment: Some("edit on an allocated shipment".to_string()),
                backdated_datetime: Some(already_backdated.and_utc()),
                ..Default::default()
            },
        );
        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        let updated = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&outbound(already_backdated).id)
            .unwrap()
            .unwrap();
        assert_eq!(
            updated.comment,
            Some("edit on an allocated shipment".to_string())
        );
        assert_eq!(updated.backdated_datetime, Some(already_backdated));

        // A *changed* datetime on the same invoice is still rejected - only New backdates
        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: outbound(already_backdated).id,
                backdated_datetime: Some(
                    (Utc::now() - Duration::days(1)).with_nanosecond(0).unwrap(),
                ),
                ..Default::default()
            },
        );
        assert_eq!(
            result,
            Err(ServiceError::CantBackDate(
                "Can only backdate new outbound shipments".to_string()
            ))
        );
    }

    // Backdating and advancing the status in one update: the lines are still removed, so
    // no stock is issued and the reservation is released (rather than stock on hand being
    // reduced for lines that no longer exist).
    #[actix_rt::test]
    async fn update_outbound_shipment_backdate_with_status_change_does_not_issue_stock() {
        use chrono::{Duration, Utc};

        fn new_outbound() -> InvoiceRow {
            InvoiceRow {
                id: "backdate_and_pick_outbound".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::New,
                ..Default::default()
            }
        }

        fn stock_line() -> StockLineRow {
            StockLineRow {
                id: "backdate_and_pick_stock_line".to_string(),
                store_id: mock_store_a().id,
                available_number_of_packs: 8.0,
                total_number_of_packs: 10.0,
                pack_size: 1.0,
                item_id: mock_item_a().id,
                ..Default::default()
            }
        }

        fn invoice_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "backdate_and_pick_invoice_line".to_string(),
                invoice_id: new_outbound().id,
                stock_line_id: Some(stock_line().id),
                number_of_packs: 2.0,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockOut,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_backdate_with_status_change_does_not_issue_stock",
            MockDataInserts::all(),
            MockData {
                invoices: vec![new_outbound()],
                stock_lines: vec![stock_line()],
                invoice_lines: vec![invoice_line()],
                ..Default::default()
            },
        )
        .await;

        enable_backdating(&connection, 30);

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        let two_days_ago = Utc::now() - Duration::days(2);

        let result = service.update_outbound_shipment(
            &context,
            UpdateOutboundShipment {
                id: new_outbound().id,
                status: Some(UpdateOutboundShipmentStatus::Picked),
                backdated_datetime: Some(two_days_ago),
                ..Default::default()
            },
        );
        assert!(result.is_ok(), "Not Ok(_) {:#?}", result);

        assert_eq!(
            InvoiceLineRowRepository::new(&connection)
                .find_one_by_id(&invoice_line().id)
                .unwrap(),
            None
        );

        // Reservation released, nothing issued
        assert_eq!(
            StockLineRowRepository::new(&connection)
                .find_one_by_id(&stock_line().id)
                .unwrap()
                .unwrap(),
            StockLineRow {
                available_number_of_packs: 10.0,
                ..stock_line()
            }
        );
    }

    // Regression test for #11546: after backdating, advancing the status to Picked
    // / Shipped must stamp the backdated datetime onto picked_datetime and
    // shipped_datetime so the item ledger reflects the backdated date.
    #[actix_rt::test]
    async fn update_outbound_shipment_backdate_status_transition_uses_backdated_datetime() {
        use chrono::{Duration, Utc};

        fn new_outbound() -> InvoiceRow {
            InvoiceRow {
                id: "backdate_then_status_outbound".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::New,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_backdate_status_transition_uses_backdated_datetime",
            MockDataInserts::all(),
            MockData {
                invoices: vec![new_outbound()],
                ..Default::default()
            },
        )
        .await;

        enable_backdating(&connection, 30);

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        let two_days_ago = Utc::now() - Duration::days(2);

        // Step 1: Backdate the New invoice
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: new_outbound().id,
                    backdated_datetime: Some(two_days_ago),
                    ..Default::default()
                },
            )
            .unwrap();

        // Step 2: Advance to Picked (separate update, no backdated_datetime in patch)
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: new_outbound().id,
                    status: Some(UpdateOutboundShipmentStatus::Picked),
                    ..Default::default()
                },
            )
            .unwrap();

        let after_picked = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&new_outbound().id)
            .unwrap()
            .unwrap();

        assert_eq!(
            after_picked.backdated_datetime,
            Some(two_days_ago.naive_utc())
        );
        assert_eq!(
            after_picked.allocated_datetime,
            Some(two_days_ago.naive_utc())
        );
        assert_eq!(after_picked.picked_datetime, Some(two_days_ago.naive_utc()));

        // Step 3: Advance to Shipped
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: new_outbound().id,
                    status: Some(UpdateOutboundShipmentStatus::Shipped),
                    ..Default::default()
                },
            )
            .unwrap();

        let after_shipped = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&new_outbound().id)
            .unwrap()
            .unwrap();

        assert_eq!(
            after_shipped.shipped_datetime,
            Some(two_days_ago.naive_utc())
        );
        // Earlier status datetimes should not have been bumped to "now"
        assert_eq!(
            after_shipped.picked_datetime,
            Some(two_days_ago.naive_utc())
        );
        assert_eq!(
            after_shipped.allocated_datetime,
            Some(two_days_ago.naive_utc())
        );
    }

    // Mirrors the e2e "un-holding allows status to advance again" flow at the
    // service layer: advancing a held shipment is blocked, but once on_hold is
    // cleared the same patch succeeds.
    #[actix_rt::test]
    async fn update_outbound_shipment_unhold_then_advance() {
        fn invoice() -> InvoiceRow {
            InvoiceRow {
                id: "unhold_then_advance".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::Allocated,
                on_hold: true,
                allocated_datetime: Some(
                    NaiveDate::from_ymd_opt(1970, 1, 7)
                        .unwrap()
                        .and_hms_milli_opt(15, 30, 0, 0)
                        .unwrap(),
                ),
                ..Default::default()
            }
        }

        fn stock_line() -> StockLineRow {
            StockLineRow {
                id: "unhold_stock_line".to_string(),
                store_id: mock_store_a().id,
                available_number_of_packs: 8.0,
                total_number_of_packs: 10.0,
                pack_size: 1.0,
                item_id: mock_item_a().id,
                ..Default::default()
            }
        }

        fn invoice_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "unhold_invoice_line".to_string(),
                invoice_id: invoice().id,
                stock_line_id: Some(stock_line().id),
                number_of_packs: 2.0,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockOut,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_unhold_then_advance",
            MockDataInserts::all(),
            MockData {
                invoices: vec![invoice()],
                stock_lines: vec![stock_line()],
                invoice_lines: vec![invoice_line()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        // Sanity: advancing while still on hold is rejected.
        assert_eq!(
            service.update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    status: Some(UpdateOutboundShipmentStatus::Picked),
                    ..Default::default()
                }
            ),
            Err(ServiceError::CannotChangeStatusOfInvoiceOnHold)
        );

        // Clear the hold in a standalone update.
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    on_hold: Some(false),
                    ..Default::default()
                },
            )
            .unwrap();

        // Status advance now succeeds.
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    status: Some(UpdateOutboundShipmentStatus::Picked),
                    ..Default::default()
                },
            )
            .unwrap();

        let after = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&invoice().id)
            .unwrap()
            .unwrap();
        assert_eq!(after.status, InvoiceStatus::Picked);
        assert!(!after.on_hold);
    }

    #[actix_rt::test]
    async fn update_outbound_shipment_campaign() {
        fn invoice() -> InvoiceRow {
            InvoiceRow {
                id: "outbound_campaign".to_string(),
                name_id: mock_name_a().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_campaign",
            MockDataInserts::all(),
            MockData {
                invoices: vec![invoice()],
                ..Default::default()
            },
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;
        let campaign = |value: Option<String>| UpdateOutboundShipment {
            id: invoice().id,
            campaign_id: Some(NullableUpdate { value }),
            ..Default::default()
        };
        let saved_campaign = || {
            InvoiceRowRepository::new(&connection)
                .find_one_by_id(&invoice().id)
                .unwrap()
                .unwrap()
                .campaign_id
        };

        assert_eq!(
            service
                .update_outbound_shipment(&context, campaign(Some("not_a_campaign".to_string()))),
            Err(ServiceError::CampaignDoesNotExist)
        );

        service
            .update_outbound_shipment(&context, campaign(Some(mock_campaign_a().id)))
            .unwrap();
        assert_eq!(saved_campaign(), Some(mock_campaign_a().id));

        // A patch without the field leaves it alone
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    comment: Some("comment".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(saved_campaign(), Some(mock_campaign_a().id));

        service
            .update_outbound_shipment(&context, campaign(None))
            .unwrap();
        assert_eq!(saved_campaign(), None);
    }

    #[actix_rt::test]
    async fn update_outbound_shipment_currency_change_reprices_service_lines() {
        // #2997: a new currency or rate re-prices every line, service charges included.
        // The shipment's tax rate still only applies to its stock lines.
        fn customer() -> NameRow {
            NameRow {
                id: "fx_customer".to_string(),
                ..Default::default()
            }
        }

        fn customer_join() -> NameStoreJoinRow {
            NameStoreJoinRow {
                id: "fx_customer_join".to_string(),
                name_id: customer().id,
                store_id: mock_store_a().id,
                name_is_customer: true,
                ..Default::default()
            }
        }

        fn invoice() -> InvoiceRow {
            InvoiceRow {
                id: "fx_outbound".to_string(),
                name_id: customer().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::OutboundShipment,
                status: InvoiceStatus::New,
                currency_id: Some(currency_b().id),
                currency_rate: 0.5,
                tax_percentage: Some(10.0),
                ..Default::default()
            }
        }

        fn line(
            id: &str,
            r#type: InvoiceLineType,
            item_id: String,
            before: f64,
            tax: f64,
        ) -> InvoiceLineRow {
            let is_service = r#type == InvoiceLineType::Service;
            InvoiceLineRow {
                id: id.to_string(),
                invoice_id: invoice().id,
                item_id,
                r#type,
                pack_size: 1.0,
                number_of_packs: if is_service { 0.0 } else { 10.0 },
                total_before_tax: before,
                total_after_tax: before * (1.0 + tax / 100.0),
                tax_percentage: Some(tax),
                // Priced at the shipment's opening rate of 0.5
                foreign_currency_price_before_tax: Some(before / 0.5),
                ..Default::default()
            }
        }

        let stock_line = || {
            line(
                "fx_outbound_stock",
                InvoiceLineType::StockOut,
                mock_item_a().id,
                100.0,
                10.0,
            )
        };
        let service_line = || {
            line(
                "fx_outbound_service",
                InvoiceLineType::Service,
                mock_item_service_item().id,
                50.0,
                15.0,
            )
        };

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_outbound_shipment_currency_change_reprices_service_lines",
            MockDataInserts::all(),
            MockData {
                names: vec![customer()],
                name_store_joins: vec![customer_join()],
                invoices: vec![invoice()],
                invoice_lines: vec![stock_line(), service_line()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;
        let line_repo = InvoiceLineRowRepository::new(&connection);
        let find = |id: &str| line_repo.find_one_by_id(id).unwrap().unwrap();

        // Save the currency again at a new rate
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    currency_id: Some(currency_b().id),
                    currency_rate: Some(2.0),
                    ..Default::default()
                },
            )
            .unwrap();

        let stock = find(&stock_line().id);
        assert_eq!(stock.foreign_currency_price_before_tax, Some(50.0));
        assert_eq!(stock.tax_percentage, Some(10.0));

        let service_charge = find(&service_line().id);
        assert_eq!(service_charge.foreign_currency_price_before_tax, Some(25.0));
        assert_eq!(service_charge.tax_percentage, Some(15.0));
        assert_eq!(
            service_charge.total_after_tax,
            service_line().total_after_tax
        );

        // A new rate on its own re-prices them too
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    currency_rate: Some(4.0),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            find(&stock_line().id).foreign_currency_price_before_tax,
            Some(25.0)
        );
        assert_eq!(
            find(&service_line().id).foreign_currency_price_before_tax,
            Some(12.5)
        );

        // The shipment's tax rate changes its stock lines, not its service charges
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    tax: Some(ShipmentTaxUpdate {
                        percentage: Some(20.0),
                    }),
                    ..Default::default()
                },
            )
            .unwrap();
        let stock = find(&stock_line().id);
        assert_eq!(stock.tax_percentage, Some(20.0));
        assert_eq!(stock.total_after_tax, 120.0);
        assert_eq!(
            find(&service_line().id),
            InvoiceLineRow {
                foreign_currency_price_before_tax: Some(12.5),
                ..service_line()
            }
        );

        // A save that changes no line's price writes no line, so nothing extra syncs
        let changelog = ChangelogRepository::new(&connection);
        let changelog_mark = changelog.max_cursor().unwrap();
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    comment: Some("no line changes".to_string()),
                    currency_id: Some(currency_b().id),
                    currency_rate: Some(4.0),
                    ..Default::default()
                },
            )
            .unwrap();
        let changed: Vec<String> = changelog
            .query(
                ChangelogCondition::True(),
                CursorAndLimit {
                    cursor: changelog_mark as i64,
                    limit: 1000,
                },
            )
            .unwrap()
            .rows
            .into_iter()
            .map(|row| row.record_id)
            .collect();
        assert!(!changed.contains(&stock_line().id), "{changed:?}");
        assert!(!changed.contains(&service_line().id), "{changed:?}");

        // A rate that can't be divided by (the outbound API accepts one) gives no
        // foreign price, rather than infinity
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    currency_rate: Some(0.0),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            find(&stock_line().id).foreign_currency_price_before_tax,
            None
        );
        assert_eq!(
            find(&service_line().id).foreign_currency_price_before_tax,
            None
        );

        // Back to the home currency: no line has a foreign price
        service
            .update_outbound_shipment(
                &context,
                UpdateOutboundShipment {
                    id: invoice().id,
                    currency_id: Some(currency_a().id),
                    currency_rate: Some(1.0),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            find(&stock_line().id).foreign_currency_price_before_tax,
            None
        );
        assert_eq!(
            find(&service_line().id).foreign_currency_price_before_tax,
            None
        );
    }
}
