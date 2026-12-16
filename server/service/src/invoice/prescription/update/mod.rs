use crate::custom_field::CustomFieldPatchProblem;
use crate::{
    NullableUpdate,
    activity_log::{activity_log_entry, log_type_from_invoice_status},
    invoice::{query::get_invoice, stock_effect::StockEffect},
    processors::ProcessorType,
    service_provider::ServiceContext,
};
use chrono::{Duration, NaiveDateTime, Utc};
use repository::{
    CustomFieldValueType, EqualFilter, Invoice, InvoiceLineFilter, InvoiceLineRepository,
    InvoiceLineRowRepository, InvoiceRow, InvoiceRowRepository, InvoiceStatus, RepositoryError,
    StockLineRowRepository, StorageConnection,
};
use util::uuid::uuid;

mod generate;
mod validate;
use generate::generate;
use validate::validate;

use self::generate::GenerateResult;

#[derive(Clone, Debug, PartialEq)]
pub enum UpdatePrescriptionStatus {
    Picked,
    Verified,
    Cancelled,
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct UpdatePrescription {
    pub id: String,
    pub status: Option<UpdatePrescriptionStatus>,
    pub patient_id: Option<String>,
    pub clinician_id: Option<NullableUpdate<String>>,
    pub comment: Option<String>,
    pub colour: Option<String>,
    pub backdated_datetime: Option<NaiveDateTime>,
    pub diagnosis_id: Option<NullableUpdate<String>>,
    pub program_id: Option<NullableUpdate<String>>,
    pub their_reference: Option<NullableUpdate<String>>,
    pub name_insurance_join_id: Option<NullableUpdate<String>>,
    pub insurance_discount_amount: Option<f64>,
    pub insurance_discount_percentage: Option<f64>,
    /// Patch of customFields key -> value merged into `invoice.custom_fields`
    /// (a JSON `null` deletes that key; keys absent from the patch are left
    /// as-is). Keys must be visible for the "prescription" scope.
    pub custom_fields: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Debug, PartialEq)]
pub enum UpdatePrescriptionError {
    InvoiceDoesNotExist,
    InvoiceIsNotEditable,
    NotAPrescriptionInvoice,
    NotThisStoreInvoice,
    ClinicianDoesNotExist,
    PatientDoesNotExist,
    /// A change to a field the prescriber owns, on a dispensation generated
    /// from a prescription request. Holds the field's name.
    CannotChangePrescriberField(&'static str),
    UnknownPropertyKey(String),
    /// A customFields patch gives a defined property a value of the wrong
    /// shape for its value type.
    InvalidPropertyValue {
        key: String,
        expected: CustomFieldValueType,
    },
    // Internal
    UpdatedInvoiceDoesNotExist,
    DatabaseError(RepositoryError),
    /// Holds the id of the invalid invoice line
    InvoiceLineHasNoStockLine(String),
    /// Can't backdate an invoice with allocated lines
    CantBackDate(String),
}

impl From<CustomFieldPatchProblem> for UpdatePrescriptionError {
    fn from(problem: CustomFieldPatchProblem) -> Self {
        match problem {
            CustomFieldPatchProblem::UnknownKey(key) => {
                UpdatePrescriptionError::UnknownPropertyKey(key)
            }
            CustomFieldPatchProblem::WrongValueType { key, expected } => {
                UpdatePrescriptionError::InvalidPropertyValue { key, expected }
            }
        }
    }
}

type OutError = UpdatePrescriptionError;

pub fn update_prescription(
    ctx: &ServiceContext,
    patch: UpdatePrescription,
) -> Result<Invoice, OutError> {
    let invoice = ctx
        .connection
        .transaction_sync(|connection| {
            let (invoice, status_changed) = validate(connection, &ctx.store_id, &patch)?;
            let GenerateResult {
                batches_to_update,
                update_invoice,
                stock_effect,
            } = generate(invoice, patch.clone(), connection)?;

            InvoiceRowRepository::new(connection).upsert_one(&update_invoice)?;

            if let Some(stock_lines) = batches_to_update {
                let repository = StockLineRowRepository::new(connection);
                for stock_line in stock_lines {
                    repository.upsert_one(&stock_line)?;
                }
            }

            if status_changed {
                activity_log_entry(
                    ctx,
                    log_type_from_invoice_status(&update_invoice.status, true),
                    Some(update_invoice.id.to_string()),
                    None,
                    None,
                )?;

                if stock_effect == Some(StockEffect::ReverseStock) {
                    create_reverse_prescription(connection, &update_invoice)?;
                }
            }

            get_invoice(ctx, None, &update_invoice.id, None)
                .map_err(OutError::DatabaseError)?
                .ok_or(OutError::UpdatedInvoiceDoesNotExist)
        })
        .map_err(|error| error.to_inner_error())?;

    // A verified dispensation generated from a prescription request flips the
    // order to Dispensed via the processor. Triggering here (the same shape as
    // trigger_invoice_transfer_processors on shipment updates) makes the flip
    // immediate for the same-store flow instead of waiting for the post-sync
    // trigger; the cursor makes a no-op trigger cheap.
    ctx.processors_trigger
        .trigger_processor(ProcessorType::PrescriptionRequestStatus);

    Ok(invoice)
}

pub fn create_reverse_prescription(
    connection: &StorageConnection,
    orig_invoice: &InvoiceRow,
) -> Result<(), UpdatePrescriptionError> {
    // Create a new invoice row based on original invoice
    //
    // The clone carries `prescription_request_id` onto the reversal, and that is
    // deliberate: the cancellation is part of the same episode of prescribing,
    // and a reversal that named no request would read as an unrelated
    // adjustment. Cancelling does NOT reopen the request — it stays Dispensed,
    // because it was: cancellation is only reachable once the dispensation is
    // Verified.
    let mut new_invoice = orig_invoice.clone();

    new_invoice.id = uuid();
    new_invoice.linked_invoice_id = Some(orig_invoice.id.clone());
    new_invoice.is_cancellation = true;
    new_invoice.created_datetime = orig_invoice.created_datetime + Duration::seconds(10);
    new_invoice.picked_datetime = orig_invoice
        .picked_datetime
        .map(|dt| dt + Duration::seconds(10));
    new_invoice.verified_datetime = Some(Utc::now().naive_utc() + Duration::seconds(10));
    new_invoice.status = InvoiceStatus::Verified;
    InvoiceRowRepository::new(connection).upsert_one(&new_invoice)?;

    // Fetch lines from original invoice
    let line_repo = InvoiceLineRepository::new(connection);
    let line_row_repo = InvoiceLineRowRepository::new(connection);
    let lines = line_repo.query_by_filter(
        InvoiceLineFilter::new().invoice_id(EqualFilter::equal_to(orig_invoice.id.to_string())),
    )?;

    // Reverse the stock direction of each line and update DB
    for mut line in lines {
        line.invoice_line_row.id = uuid();
        line.invoice_line_row.invoice_id = new_invoice.id.clone();
        line.invoice_line_row.r#type = match line.invoice_line_row.r#type {
            repository::InvoiceLineType::StockOut => repository::InvoiceLineType::StockIn,
            _ => line.invoice_line_row.r#type,
        };
        line_row_repo.upsert_one(&line.invoice_line_row)?;

        // A service line (a charge, such as a consultation fee) is copied onto
        // the cancellation as it is: it holds no stock to give back
        if line.invoice_line_row.r#type == repository::InvoiceLineType::Service {
            continue;
        }

        // Add the stock back to the stock line
        if let Some(stock_line_id) = &line.invoice_line_row.stock_line_id {
            let stock_line_repo = StockLineRowRepository::new(connection);
            // The line's own stock, on the store's prescription
            let mut stock_line = stock_line_repo
                .find_one_by_id_any_store(stock_line_id)?
                .ok_or(RepositoryError::NotFound)?;

            stock_line.total_number_of_packs += line.invoice_line_row.number_of_packs;
            stock_line.available_number_of_packs += line.invoice_line_row.number_of_packs;
            stock_line_repo.upsert_one(&stock_line)?;
        } else {
            return Err(UpdatePrescriptionError::InvoiceLineHasNoStockLine(
                line.invoice_line_row.id.clone(),
            ));
        }
    }

    Ok(())
}

impl UpdatePrescriptionStatus {
    pub fn full_status(&self) -> InvoiceStatus {
        match self {
            UpdatePrescriptionStatus::Picked => InvoiceStatus::Picked,
            UpdatePrescriptionStatus::Verified => InvoiceStatus::Verified,
            UpdatePrescriptionStatus::Cancelled => InvoiceStatus::Cancelled,
        }
    }

    pub fn full_status_option(status: &Option<UpdatePrescriptionStatus>) -> Option<InvoiceStatus> {
        status.as_ref().map(|status| status.full_status())
    }
}

impl UpdatePrescription {
    pub fn full_status(&self) -> Option<InvoiceStatus> {
        self.status.as_ref().map(|status| status.full_status())
    }
}

impl From<RepositoryError> for UpdatePrescriptionError {
    fn from(error: RepositoryError) -> Self {
        UpdatePrescriptionError::DatabaseError(error)
    }
}

#[cfg(test)]
mod test {
    use chrono::NaiveDate;
    use repository::{
        ActivityLogRowRepository, ActivityLogType, ClinicianRow, ClinicianStoreJoinRow,
        ConsumptionFilter, ConsumptionRepository, EqualFilter, InvoiceFilter, InvoiceLineRow,
        InvoiceLineRowRepository, InvoiceLineType, InvoiceRepository, InvoiceRow,
        InvoiceRowRepository, InvoiceStatus, InvoiceType, StockLineRow, StockLineRowRepository,
        mock::{
            MockData, MockDataInserts, mock_default_service_item, mock_inbound_shipment_a,
            mock_patient, mock_patient_b, mock_prescription_a, mock_prescription_verified,
            mock_stock_line_a, mock_store_a, mock_store_b,
        },
        test_db::setup_all_with_data,
    };

    use crate::{
        NullableUpdate,
        invoice::prescription::{UpdatePrescription, UpdatePrescriptionStatus},
        service_provider::ServiceProvider,
    };

    use super::UpdatePrescriptionError;

    type ServiceError = UpdatePrescriptionError;

    #[actix_rt::test]
    async fn update_prescription_errors() {
        fn prescription_no_stock() -> InvoiceRow {
            InvoiceRow {
                id: String::from("prescription_no_stock"),
                name_id: String::from("name_store_a"),
                store_id: String::from("store_a"),
                r#type: InvoiceType::Prescription,
                status: InvoiceStatus::New,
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
                id: String::from("prescription_no_stock_line_a"),
                invoice_id: String::from("prescription_no_stock"),
                item_id: String::from("item_a"),
                item_name: String::from("Item A"),
                item_code: String::from("item_a_code"),
                batch: None,
                r#type: InvoiceLineType::StockOut,
                ..Default::default()
            }
        }

        let (_, _, connection_manager, _) = setup_all_with_data(
            "update_prescription_errors",
            MockDataInserts::all(),
            MockData {
                invoices: vec![prescription_no_stock()],
                invoice_lines: vec![invoice_line_no_stock()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        // InvoiceDoesNotExist
        assert_eq!(
            service.update_prescription(
                &context,
                UpdatePrescription {
                    id: "invalid".to_string(),
                    ..Default::default()
                }
            ),
            Err(ServiceError::InvoiceDoesNotExist)
        );
        // InvoiceIsNotEditable
        assert_eq!(
            service.update_prescription(
                &context,
                UpdatePrescription {
                    id: mock_prescription_verified().id,
                    status: Some(UpdatePrescriptionStatus::Verified),
                    ..Default::default()
                }
            ),
            Err(ServiceError::InvoiceIsNotEditable)
        );
        // NotAPrescriptionInvoice
        assert_eq!(
            service.update_prescription(
                &context,
                UpdatePrescription {
                    id: mock_inbound_shipment_a().id,
                    ..Default::default()
                }
            ),
            Err(ServiceError::NotAPrescriptionInvoice)
        );

        // InvoiceLineHasNoStockLine
        assert_eq!(
            service.update_prescription(
                &context,
                UpdatePrescription {
                    id: prescription_no_stock().id,
                    status: Some(UpdatePrescriptionStatus::Picked),
                    ..Default::default()
                }
            ),
            Err(ServiceError::InvoiceLineHasNoStockLine(
                invoice_line_no_stock().id.clone()
            ))
        );

        // ClinicianDoesNotExist
        assert_eq!(
            service.update_prescription(
                &context,
                UpdatePrescription {
                    id: prescription_no_stock().id,
                    clinician_id: Some(NullableUpdate {
                        value: Some("invalid".to_string()),
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::ClinicianDoesNotExist)
        );

        // NotThisStoreInvoice
        context.store_id = mock_store_b().id;
        assert_eq!(
            service.update_prescription(
                &context,
                UpdatePrescription {
                    id: mock_prescription_a().id,
                    status: Some(UpdatePrescriptionStatus::Picked),
                    ..Default::default()
                }
            ),
            Err(ServiceError::NotThisStoreInvoice)
        );
    }

    #[actix_rt::test]
    async fn update_prescription_success() {
        fn prescription() -> InvoiceRow {
            InvoiceRow {
                id: "test_prescription_pricing".to_string(),
                name_id: mock_patient().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::Prescription,
                ..Default::default()
            }
        }
        fn clinician() -> ClinicianRow {
            ClinicianRow {
                id: "test_clinician".to_string(),
                code: "test_clinician_code".to_string(),
                last_name: "test_clinician_last_name".to_string(),
                initials: "test_clinician_initials".to_string(),
                is_active: true,
                ..Default::default()
            }
        }
        fn clinician_store_join() -> ClinicianStoreJoinRow {
            ClinicianStoreJoinRow {
                id: "test_clinician_store_join".to_string(),
                store_id: mock_store_a().id,
                clinician_link_id: clinician().id,
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_prescription",
            MockDataInserts::all(),
            MockData {
                invoices: vec![prescription()],
                clinicians: vec![clinician()],
                clinician_store_joins: vec![clinician_store_join()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        // Test all fields apart from status
        fn get_update() -> UpdatePrescription {
            UpdatePrescription {
                id: prescription().id,
                status: None,
                patient_id: Some(mock_patient_b().id),
                clinician_id: Some(NullableUpdate {
                    value: Some(clinician().id),
                }),
                comment: Some("test_comment".to_string()),
                colour: Some("test_colour".to_string()),
                backdated_datetime: None,
                diagnosis_id: None,
                their_reference: None,
                program_id: None,
                name_insurance_join_id: None,
                insurance_discount_amount: None,
                insurance_discount_percentage: None,
                custom_fields: None,
            }
        }

        let result = service.update_prescription(&context, get_update());

        assert!(result.is_ok());

        let updated_record = InvoiceRowRepository::new(&connection)
            .find_one_by_id(&prescription().id)
            .unwrap()
            .unwrap();

        assert_eq!(updated_record, {
            let UpdatePrescription {
                id: _,
                status: _,
                patient_id,
                clinician_id,
                comment,
                colour,
                backdated_datetime: _,
                diagnosis_id: _,
                program_id: _,
                their_reference: _,
                name_insurance_join_id: _,
                insurance_discount_amount: _,
                insurance_discount_percentage: _,
                custom_fields: _,
            } = get_update();
            InvoiceRow {
                name_id: patient_id.unwrap(),
                clinician_link_id: clinician_id.unwrap().value,
                comment,
                colour,
                ..prescription()
            }
        });

        // add an invoice line to the prescription
        let invoice_line_row_repo = InvoiceLineRowRepository::new(&connection);
        let invoice_line = InvoiceLineRow {
            id: "test_invoice_line".to_string(),
            invoice_id: prescription().id.clone(),
            item_id: mock_stock_line_a().item_id.clone(),
            item_name: "Test Item".to_string(),
            item_code: "test_item_code".to_string(),
            batch: mock_stock_line_a().batch.clone(),
            r#type: InvoiceLineType::StockOut,
            number_of_packs: 2.0,
            stock_line_id: Some(mock_stock_line_a().id.clone()),
            location_id: None,
            expiry_date: None,
            manufacture_date: None,
            pack_size: mock_stock_line_a().pack_size,
            cost_price_per_pack: 0.0,
            sell_price_per_pack: 0.0,
            total_before_tax: 0.0,
            total_after_tax: 0.0,
            tax_percentage: None,
            prescribed_quantity: None,
            note: None,
            foreign_currency_price_before_tax: None,
            item_variant_id: None,
            linked_invoice_id: None,
            purchase_order_line_id: None,
            donor_id: None,
            manufacturer_id: None,
            vvm_status_id: None,
            reason_option_id: None,
            campaign_id: None,
            program_id: None,
            shipped_number_of_packs: None,
            volume_per_pack: 0.0,
            shipped_pack_size: None,
            status: None,
            received_number_of_packs: None,
            linked_invoice_line_id: None,
            legacy_goods_received_line_id: None,
            transfer_comment: None,
            barcode: None,
        };

        invoice_line_row_repo.upsert_one(&invoice_line).unwrap();

        // helpers to compare totals
        let stock_lines_for_invoice_lines = |invoice_lines: &Vec<InvoiceLineRow>| {
            let stock_line_ids: Vec<String> = invoice_lines
                .iter()
                .filter_map(|invoice| invoice.stock_line_id.to_owned())
                .collect();
            StockLineRowRepository::new(&connection)
                .find_many_by_id_any_store(&stock_line_ids)
                .unwrap()
        };

        // calculates the expected stock line total for every invoice line row
        let calculate_expected_stock_line_totals = |invoice_lines: &Vec<InvoiceLineRow>| {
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
            .find_one_by_id(&prescription().id)
            .unwrap()
            .unwrap();
        let invoice_lines = InvoiceLineRowRepository::new(&connection)
            .find_many_by_invoice_id(&invoice.id)
            .unwrap();
        let expected_stock_line_totals = calculate_expected_stock_line_totals(&invoice_lines);

        // What the consumption view counts for this prescription's items, which AMC, R&R
        // forms and suggested quantities are built on
        let item_ids: Vec<String> = invoice_lines
            .iter()
            .map(|line| line.item_id.clone())
            .collect();
        let consumed = || -> f64 {
            ConsumptionRepository::new(&connection)
                .query(Some(ConsumptionFilter {
                    store_id: Some(EqualFilter::equal_to(mock_store_a().id)),
                    item_id: Some(EqualFilter::equal_any(item_ids.clone())),
                    ..Default::default()
                }))
                .unwrap()
                .iter()
                .map(|row| row.quantity)
                .sum()
        };
        let issued: f64 = invoice_lines
            .iter()
            .filter(|line| line.r#type == InvoiceLineType::StockOut)
            .map(|line| line.number_of_packs * line.pack_size)
            .sum();
        assert!(issued > 0.0);
        let consumed_before = consumed();

        service
            .update_prescription(
                &context,
                UpdatePrescription {
                    id: prescription().id,
                    status: Some(UpdatePrescriptionStatus::Picked),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_stock_line_totals(&invoice_lines, &expected_stock_line_totals);

        let log = ActivityLogRowRepository::new(&connection)
            .find_many_by_record_id(&prescription().id)
            .unwrap()
            .into_iter()
            .find(|l| l.r#type == ActivityLogType::PrescriptionStatusPicked)
            .unwrap();
        assert_eq!(log.r#type, ActivityLogType::PrescriptionStatusPicked);

        // Test that cancellation of prescription generates reverse invoice

        // Capture the current stockline totals before cancellation
        let stock_lines_before_cancellation = stock_lines_for_invoice_lines(&invoice_lines);

        // Should only be able to set Status to "Cancelled" from "Verified".
        // This is not currently enforced on server, but doing it here to
        // prevent future tests failing.
        let result = service.update_prescription(
            &context,
            UpdatePrescription {
                id: prescription().id,
                status: Some(UpdatePrescriptionStatus::Verified),
                ..Default::default()
            },
        );
        assert!(result.is_ok());
        assert_eq!(consumed(), consumed_before + issued);

        let result = service.update_prescription(
            &context,
            UpdatePrescription {
                id: prescription().id,
                status: Some(UpdatePrescriptionStatus::Cancelled),
                ..Default::default()
            },
        );
        assert!(result.is_ok());

        // A cancelled prescription is no consumption: its reversal takes back what it issued,
        // rather than counting it a second time (#2786)
        assert_eq!(consumed(), consumed_before);

        let reverse_prescription = InvoiceRepository::new(&connection)
            .query_one(
                InvoiceFilter::new().linked_invoice_id(EqualFilter::equal_to(prescription().id)),
            )
            .unwrap()
            .unwrap()
            .invoice_row;
        assert!(reverse_prescription.is_cancellation);

        let reverse_lines = InvoiceLineRowRepository::new(&connection)
            .find_many_by_invoice_id(&reverse_prescription.id)
            .unwrap();
        assert_eq!(reverse_lines.iter().len(), 1);

        let stock_lines_after_cancellation = stock_lines_for_invoice_lines(&invoice_lines);
        // Check that the stock lines have been updated correctly
        for pre_cancel_stock_line in stock_lines_before_cancellation {
            let post_cancel_stock_line = stock_lines_after_cancellation
                .iter()
                .find(|l| l.id == pre_cancel_stock_line.id)
                .unwrap();
            // Check we have more stock than before cancellation
            assert!(
                post_cancel_stock_line.available_number_of_packs
                    >= pre_cancel_stock_line.available_number_of_packs
            );
            assert!(
                post_cancel_stock_line.total_number_of_packs
                    >= pre_cancel_stock_line.total_number_of_packs
            );

            // Calculate the expected stock line total after cancellation
            let line_movement = reverse_lines
                .iter()
                .find(|il| il.stock_line_id == Some(pre_cancel_stock_line.id.clone()))
                .unwrap();

            let expected_total =
                pre_cancel_stock_line.total_number_of_packs + line_movement.number_of_packs;
            assert_eq!(post_cancel_stock_line.total_number_of_packs, expected_total);

            let expected_available =
                pre_cancel_stock_line.available_number_of_packs + line_movement.number_of_packs;
            assert_eq!(
                post_cancel_stock_line.available_number_of_packs,
                expected_available
            );
        }

        // Try to cancel again - should return an error as can't cancel a cancelled prescription
        let result = service.update_prescription(
            &context,
            UpdatePrescription {
                id: prescription().id,
                status: Some(UpdatePrescriptionStatus::Cancelled),
                ..Default::default()
            },
        );
        assert_eq!(result, Err(ServiceError::InvoiceIsNotEditable));

        // Try to cancel the reverse prescription - should return an error as can't cancel a cancelled prescription
        let result = service.update_prescription(
            &context,
            UpdatePrescription {
                id: reverse_prescription.id,
                status: Some(UpdatePrescriptionStatus::Cancelled),
                ..Default::default()
            },
        );
        assert_eq!(result, Err(ServiceError::InvoiceIsNotEditable));
    }

    #[actix_rt::test]
    async fn update_prescription_with_service_line() {
        fn prescription() -> InvoiceRow {
            InvoiceRow {
                id: "prescription_with_service_line".to_string(),
                name_id: mock_patient().id,
                store_id: mock_store_a().id,
                r#type: InvoiceType::Prescription,
                status: InvoiceStatus::New,
                ..Default::default()
            }
        }
        fn service_only_prescription() -> InvoiceRow {
            InvoiceRow {
                id: "prescription_service_only".to_string(),
                ..prescription()
            }
        }
        fn stock_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "pwsl_stock_line".to_string(),
                invoice_id: prescription().id,
                item_id: mock_stock_line_a().item_id,
                stock_line_id: Some(mock_stock_line_a().id),
                pack_size: 1.0,
                number_of_packs: 2.0,
                r#type: InvoiceLineType::StockOut,
                ..Default::default()
            }
        }
        fn service_line(id: &str, invoice_id: &str) -> InvoiceLineRow {
            InvoiceLineRow {
                id: id.to_string(),
                invoice_id: invoice_id.to_string(),
                item_id: mock_default_service_item().id,
                item_name: "Consultation".to_string(),
                r#type: InvoiceLineType::Service,
                total_before_tax: 5.0,
                total_after_tax: 5.0,
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_prescription_with_service_line",
            MockDataInserts::all(),
            MockData {
                invoices: vec![prescription(), service_only_prescription()],
                invoice_lines: vec![
                    stock_line(),
                    service_line("pwsl_service_line", &prescription().id),
                    service_line("pso_service_line", &service_only_prescription().id),
                ],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;
        let stock_line_repo = StockLineRowRepository::new(&connection);
        let stock_total = || {
            stock_line_repo
                .find_one_by_id_any_store(&mock_stock_line_a().id)
                .unwrap()
                .unwrap()
                .total_number_of_packs
        };

        // A service line holds no stock, so it doesn't stop backdating
        let backdated = NaiveDate::from_ymd_opt(2024, 1, 1)
            .unwrap()
            .and_hms_opt(10, 0, 0)
            .unwrap();
        let result = service.update_prescription(
            &context,
            UpdatePrescription {
                id: service_only_prescription().id,
                backdated_datetime: Some(backdated),
                ..Default::default()
            },
        );
        assert!(result.is_ok(), "{result:?}");
        // A stock line still does
        assert_eq!(
            service.update_prescription(
                &context,
                UpdatePrescription {
                    id: prescription().id,
                    backdated_datetime: Some(backdated),
                    ..Default::default()
                },
            ),
            Err(ServiceError::CantBackDate(
                "Can't backdate as invoice has allocated lines".to_string()
            ))
        );

        // New -> Picked takes only the stock line's packs out of stock
        let total_before = stock_total();
        let result = service.update_prescription(
            &context,
            UpdatePrescription {
                id: prescription().id,
                status: Some(UpdatePrescriptionStatus::Picked),
                ..Default::default()
            },
        );
        assert!(result.is_ok(), "{result:?}");
        assert_eq!(stock_total(), total_before - 2.0);

        // Picked -> Verified
        let result = service.update_prescription(
            &context,
            UpdatePrescription {
                id: prescription().id,
                status: Some(UpdatePrescriptionStatus::Verified),
                ..Default::default()
            },
        );
        assert!(result.is_ok(), "{result:?}");

        // Verified -> Cancelled: the cancellation copies the service line and
        // gives back the stock line's packs
        let result = service.update_prescription(
            &context,
            UpdatePrescription {
                id: prescription().id,
                status: Some(UpdatePrescriptionStatus::Cancelled),
                ..Default::default()
            },
        );
        assert!(result.is_ok(), "{result:?}");
        assert_eq!(stock_total(), total_before);

        let reverse_prescription = InvoiceRepository::new(&connection)
            .query_one(
                InvoiceFilter::new().linked_invoice_id(EqualFilter::equal_to(prescription().id)),
            )
            .unwrap()
            .unwrap()
            .invoice_row;
        assert!(reverse_prescription.is_cancellation);

        let reverse_lines = InvoiceLineRowRepository::new(&connection)
            .find_many_by_invoice_id(&reverse_prescription.id)
            .unwrap();
        assert_eq!(reverse_lines.len(), 2);
        let reverse_service_line = reverse_lines
            .iter()
            .find(|line| line.r#type == InvoiceLineType::Service)
            .unwrap();
        assert_eq!(reverse_service_line.total_before_tax, 5.0);
        assert_eq!(reverse_service_line.stock_line_id, None);
        let reverse_stock_line = reverse_lines
            .iter()
            .find(|line| line.r#type == InvoiceLineType::StockIn)
            .unwrap();
        assert_eq!(reverse_stock_line.number_of_packs, 2.0);
    }
}
