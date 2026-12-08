use repository::{Invoice, InvoiceLine, RepositoryError};

use crate::{
    BatchMutationsProcessor, InputWithResult, WithDBError,
    invoice_line::prescription_service_line::{
        DeletePrescriptionServiceLine, DeletePrescriptionServiceLineError,
        InsertPrescriptionServiceLine, InsertPrescriptionServiceLineError,
        UpdatePrescriptionServiceLine, UpdatePrescriptionServiceLineError,
        delete_prescription_service_line, insert_prescription_service_line,
        update_prescription_service_line,
    },
    invoice_line::stock_out_line::{
        DeleteStockOutLine, DeleteStockOutLineError, InsertStockOutLine, InsertStockOutLineError,
        SetPrescribedQuantity, SetPrescribedQuantityError, UpdateStockOutLine,
        UpdateStockOutLineError, delete_stock_out_line, insert_stock_out_line,
        set_prescribed_quantity, update_stock_out_line,
    },
    service_provider::ServiceContext,
};

use super::{
    DeletePrescriptionError, InsertPrescription, InsertPrescriptionError, UpdatePrescription,
    UpdatePrescriptionError, delete_prescription, insert_prescription, update_prescription,
};

#[derive(Debug, Clone)]
pub struct BatchPrescription {
    pub insert_prescription: Option<Vec<InsertPrescription>>,
    pub insert_line: Option<Vec<InsertStockOutLine>>,
    pub update_line: Option<Vec<UpdateStockOutLine>>,
    pub delete_line: Option<Vec<DeleteStockOutLine>>,
    pub update_prescription: Option<Vec<UpdatePrescription>>,
    pub delete_prescription: Option<Vec<String>>,
    pub continue_on_error: Option<bool>,
    pub set_prescribed_quantity: Option<Vec<SetPrescribedQuantity>>,
    pub insert_service_line: Option<Vec<InsertPrescriptionServiceLine>>,
    pub update_service_line: Option<Vec<UpdatePrescriptionServiceLine>>,
    pub delete_service_line: Option<Vec<DeletePrescriptionServiceLine>>,
}

pub type InsertPrescriptionsResult =
    Vec<InputWithResult<InsertPrescription, Result<Invoice, InsertPrescriptionError>>>;
pub type InsertLinesResult =
    Vec<InputWithResult<InsertStockOutLine, Result<InvoiceLine, InsertStockOutLineError>>>;
pub type UpdateLinesResult =
    Vec<InputWithResult<UpdateStockOutLine, Result<InvoiceLine, UpdateStockOutLineError>>>;
pub type DeleteLinesResult =
    Vec<InputWithResult<DeleteStockOutLine, Result<String, DeleteStockOutLineError>>>;
pub type UpdatePrescriptionsResult =
    Vec<InputWithResult<UpdatePrescription, Result<Invoice, UpdatePrescriptionError>>>;
pub type DeletePrescriptionsResult =
    Vec<InputWithResult<String, Result<String, DeletePrescriptionError>>>;
pub type SetPrescribedQuantityResult =
    Vec<InputWithResult<SetPrescribedQuantity, Result<InvoiceLine, SetPrescribedQuantityError>>>;
pub type InsertServiceLinesResult = Vec<
    InputWithResult<
        InsertPrescriptionServiceLine,
        Result<InvoiceLine, InsertPrescriptionServiceLineError>,
    >,
>;
pub type UpdateServiceLinesResult = Vec<
    InputWithResult<
        UpdatePrescriptionServiceLine,
        Result<InvoiceLine, UpdatePrescriptionServiceLineError>,
    >,
>;
pub type DeleteServiceLinesResult = Vec<
    InputWithResult<
        DeletePrescriptionServiceLine,
        Result<String, DeletePrescriptionServiceLineError>,
    >,
>;

#[derive(Debug, Default)]
pub struct BatchPrescriptionResult {
    pub insert_prescription: InsertPrescriptionsResult,
    pub insert_line: InsertLinesResult,
    pub update_line: UpdateLinesResult,
    pub delete_line: DeleteLinesResult,
    pub update_prescription: UpdatePrescriptionsResult,
    pub delete_prescription: DeletePrescriptionsResult,
    pub set_prescribed_quantity: SetPrescribedQuantityResult,
    pub insert_service_line: InsertServiceLinesResult,
    pub update_service_line: UpdateServiceLinesResult,
    pub delete_service_line: DeleteServiceLinesResult,
}

pub fn batch_prescription(
    ctx: &ServiceContext,
    input: BatchPrescription,
) -> Result<BatchPrescriptionResult, RepositoryError> {
    let result = ctx
        .connection
        .transaction_sync(|_| {
            let continue_on_error = input.continue_on_error.unwrap_or(false);
            let mut results = BatchPrescriptionResult::default();

            let mutations_processor = BatchMutationsProcessor::new(ctx);

            // Insert Prescription
            let (has_errors, result) =
                mutations_processor.do_mutations(input.insert_prescription, insert_prescription);
            results.insert_prescription = result;
            if has_errors && !continue_on_error {
                return Err(WithDBError::err(results));
            }

            // Normal Line
            let (has_errors, result) =
                mutations_processor.do_mutations(input.insert_line, insert_stock_out_line);
            results.insert_line = result;
            if has_errors && !continue_on_error {
                return Err(WithDBError::err(results));
            }

            let (has_errors, result) =
                mutations_processor.do_mutations(input.update_line, update_stock_out_line);
            results.update_line = result;
            if has_errors && !continue_on_error {
                return Err(WithDBError::err(results));
            }

            let (has_errors, result) =
                mutations_processor.do_mutations(input.delete_line, delete_stock_out_line);
            results.delete_line = result;
            if has_errors && !continue_on_error {
                return Err(WithDBError::err(results));
            }

            let (has_errors, result) = mutations_processor
                .do_mutations(input.set_prescribed_quantity, set_prescribed_quantity);
            results.set_prescribed_quantity = result;
            if has_errors && !continue_on_error {
                return Err(WithDBError::err(results));
            }

            // Service lines, before the prescription update so a move to
            // Picked comes last and sees them
            let (has_errors, result) = mutations_processor
                .do_mutations(input.insert_service_line, insert_prescription_service_line);
            results.insert_service_line = result;
            if has_errors && !continue_on_error {
                return Err(WithDBError::err(results));
            }

            let (has_errors, result) = mutations_processor
                .do_mutations(input.update_service_line, update_prescription_service_line);
            results.update_service_line = result;
            if has_errors && !continue_on_error {
                return Err(WithDBError::err(results));
            }

            let (has_errors, result) = mutations_processor
                .do_mutations(input.delete_service_line, delete_prescription_service_line);
            results.delete_service_line = result;
            if has_errors && !continue_on_error {
                return Err(WithDBError::err(results));
            }

            // Update and delete prescription
            let (has_errors, result) =
                mutations_processor.do_mutations(input.update_prescription, update_prescription);
            results.update_prescription = result;
            if has_errors && !continue_on_error {
                return Err(WithDBError::err(results));
            }

            let (has_errors, result) =
                mutations_processor.do_mutations(input.delete_prescription, delete_prescription);
            results.delete_prescription = result;
            if has_errors && !continue_on_error {
                return Err(WithDBError::err(results));
            }

            Ok(results) as Result<BatchPrescriptionResult, WithDBError<BatchPrescriptionResult>>
        })
        .map_err(|error| error.to_inner_error())
        .or_else(|error| match error {
            WithDBError::DatabaseError(repository_error) => Err(repository_error),
            WithDBError::Error(batch_response) => Ok(batch_response),
        })?;

    Ok(result)
}

#[cfg(test)]
mod test {
    use repository::{
        InvoiceLineRowRepository, InvoiceLineType, InvoiceRowRepository, InvoiceStatus,
        StockLineRowRepository,
        mock::{
            MockDataInserts, mock_inbound_shipment_a, mock_patient, mock_stock_line_a, mock_store_a,
        },
        test_db::setup_all,
    };

    use crate::{
        InputWithResult,
        invoice::{
            BatchPrescription, DeletePrescriptionError, InsertPrescription, UpdatePrescription,
            UpdatePrescriptionStatus,
        },
        invoice_line::{
            prescription_service_line::{
                DeletePrescriptionServiceLine, InsertPrescriptionServiceLine,
                InsertPrescriptionServiceLineError, UpdatePrescriptionServiceLine,
            },
            stock_out_line::{InsertStockOutLine, StockOutType},
        },
        service_provider::ServiceProvider,
    };

    #[actix_rt::test]
    async fn batch_prescription_service() {
        let (_, connection, connection_manager, _) =
            setup_all("batch_prescription_service", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;

        let delete_shipment_input = mock_inbound_shipment_a().id;

        let mut input = BatchPrescription {
            insert_prescription: Some(vec![InsertPrescription {
                id: "new_id".to_string(),
                patient_id: mock_patient().id,
                ..Default::default()
            }]),
            insert_line: Some(vec![InsertStockOutLine {
                invoice_id: "new_id".to_string(),
                r#type: StockOutType::Prescription,
                id: "new_line_id".to_string(),
                stock_line_id: mock_stock_line_a().id,
                number_of_packs: 1.0,
                ..Default::default()
            }]),
            update_line: None,
            delete_line: None,
            update_prescription: None,
            delete_prescription: Some(vec![delete_shipment_input.clone()]),
            continue_on_error: None,
            set_prescribed_quantity: None,
            insert_service_line: None,
            update_service_line: None,
            delete_service_line: None,
        };

        // Test rollback
        let result = service.batch_prescription(&context, input.clone()).unwrap();

        assert_eq!(
            result.delete_prescription,
            vec![InputWithResult {
                input: delete_shipment_input,
                result: Err(DeletePrescriptionError::NotAPrescriptionInvoice {})
            }]
        );

        assert_eq!(
            InvoiceRowRepository::new(&connection)
                .find_one_by_id("new_id")
                .unwrap(),
            None
        );

        assert_eq!(
            InvoiceLineRowRepository::new(&connection)
                .find_one_by_id("new_line_id")
                .unwrap(),
            None
        );

        // Test no rollback
        input.continue_on_error = Some(true);

        service.batch_prescription(&context, input).unwrap();

        assert_ne!(
            InvoiceRowRepository::new(&connection)
                .find_one_by_id("new_id")
                .unwrap(),
            None
        );

        assert_ne!(
            InvoiceLineRowRepository::new(&connection)
                .find_one_by_id("new_line_id")
                .unwrap(),
            None
        );
    }

    fn visit(service_line_total: f64) -> BatchPrescription {
        BatchPrescription {
            insert_prescription: Some(vec![InsertPrescription {
                id: "visit".to_string(),
                patient_id: mock_patient().id,
                ..Default::default()
            }]),
            insert_line: Some(vec![InsertStockOutLine {
                invoice_id: "visit".to_string(),
                r#type: StockOutType::Prescription,
                id: "visit_stock_line".to_string(),
                stock_line_id: mock_stock_line_a().id,
                number_of_packs: 2.0,
                ..Default::default()
            }]),
            insert_service_line: Some(vec![InsertPrescriptionServiceLine {
                id: "visit_service_line".to_string(),
                invoice_id: "visit".to_string(),
                total_before_tax: service_line_total,
                ..Default::default()
            }]),
            update_prescription: Some(vec![UpdatePrescription {
                id: "visit".to_string(),
                status: Some(UpdatePrescriptionStatus::Picked),
                ..Default::default()
            }]),
            update_line: None,
            delete_line: None,
            delete_prescription: None,
            continue_on_error: None,
            set_prescribed_quantity: None,
            update_service_line: None,
            delete_service_line: None,
        }
    }

    #[actix_rt::test]
    async fn batch_prescription_visit_with_service_line() {
        let (_, connection, connection_manager, _) = setup_all(
            "batch_prescription_visit_with_service_line",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_service;
        let stock_line_repo = StockLineRowRepository::new(&connection);
        let stock_before = stock_line_repo
            .find_one_by_id_any_store(&mock_stock_line_a().id)
            .unwrap()
            .unwrap();

        // A service line that's refused saves nothing from the visit
        let result = service.batch_prescription(&context, visit(-1.0)).unwrap();
        assert_eq!(
            result.insert_service_line[0].result,
            Err(InsertPrescriptionServiceLineError::TotalBeforeTaxBelowZero)
        );
        // The prescription update after it never ran
        assert!(result.update_prescription.is_empty());
        assert_eq!(
            InvoiceRowRepository::new(&connection)
                .find_one_by_id("visit")
                .unwrap(),
            None
        );
        let line_repo = InvoiceLineRowRepository::new(&connection);
        assert_eq!(line_repo.find_one_by_id("visit_stock_line").unwrap(), None);
        assert_eq!(
            line_repo.find_one_by_id("visit_service_line").unwrap(),
            None
        );
        assert_eq!(
            stock_line_repo
                .find_one_by_id_any_store(&mock_stock_line_a().id)
                .unwrap()
                .unwrap(),
            stock_before
        );

        // The whole visit saves together and ends up Picked
        let result = service.batch_prescription(&context, visit(15.0)).unwrap();
        assert!(result.insert_prescription[0].result.is_ok());
        assert!(result.insert_line[0].result.is_ok());
        assert!(result.insert_service_line[0].result.is_ok());
        assert!(result.update_prescription[0].result.is_ok());

        let invoice = InvoiceRowRepository::new(&connection)
            .find_one_by_id("visit")
            .unwrap()
            .unwrap();
        assert_eq!(invoice.status, InvoiceStatus::Picked);

        let service_line = line_repo
            .find_one_by_id("visit_service_line")
            .unwrap()
            .unwrap();
        assert_eq!(service_line.r#type, InvoiceLineType::Service);
        assert_eq!(service_line.total_before_tax, 15.0);
        assert_eq!(service_line.stock_line_id, None);
        assert!(
            line_repo
                .find_one_by_id("visit_stock_line")
                .unwrap()
                .is_some()
        );

        // Picking took the stock line's packs out of stock
        let stock_after = stock_line_repo
            .find_one_by_id_any_store(&mock_stock_line_a().id)
            .unwrap()
            .unwrap();
        assert_eq!(
            stock_after.total_number_of_packs,
            stock_before.total_number_of_packs - 2.0
        );

        // Service lines can be changed and removed in a later batch
        let result = service
            .batch_prescription(
                &context,
                BatchPrescription {
                    update_service_line: Some(vec![UpdatePrescriptionServiceLine {
                        id: "visit_service_line".to_string(),
                        total_before_tax: Some(20.0),
                        ..Default::default()
                    }]),
                    insert_service_line: Some(vec![InsertPrescriptionServiceLine {
                        id: "visit_service_line_2".to_string(),
                        invoice_id: "visit".to_string(),
                        total_before_tax: 3.0,
                        ..Default::default()
                    }]),
                    ..empty_batch()
                },
            )
            .unwrap();
        assert!(result.update_service_line[0].result.is_ok());
        assert_eq!(
            line_repo
                .find_one_by_id("visit_service_line")
                .unwrap()
                .unwrap()
                .total_before_tax,
            20.0
        );

        let result = service
            .batch_prescription(
                &context,
                BatchPrescription {
                    delete_service_line: Some(vec![DeletePrescriptionServiceLine {
                        id: "visit_service_line_2".to_string(),
                    }]),
                    ..empty_batch()
                },
            )
            .unwrap();
        assert_eq!(
            result.delete_service_line[0].result,
            Ok("visit_service_line_2".to_string())
        );
        assert_eq!(
            line_repo.find_one_by_id("visit_service_line_2").unwrap(),
            None
        );
    }

    fn empty_batch() -> BatchPrescription {
        BatchPrescription {
            insert_prescription: None,
            insert_line: None,
            update_line: None,
            delete_line: None,
            update_prescription: None,
            delete_prescription: None,
            continue_on_error: None,
            set_prescribed_quantity: None,
            insert_service_line: None,
            update_service_line: None,
            delete_service_line: None,
        }
    }
}
