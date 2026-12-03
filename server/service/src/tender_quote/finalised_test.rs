//! A finalised tender can't change (spec/procurement/rules.md, "Finalising a tender"): its lines,
//! invited suppliers, quotes and documents included.

use chrono::Utc;
use repository::{
    TenderDocumentPurpose, TenderLineRowRepository, TenderQuoteRowRepository, TenderStatus,
    TenderSupplierRowRepository, mock::mock_store_a,
};

use crate::{
    NullableUpdate,
    tender::test_util::tender_at_status,
    tender_document::{
        RemoveTenderDocumentVersionError, RemoveTenderDocumentVersionInput, TenderDocumentOwner,
        UploadTenderDocumentError, UploadTenderDocumentInput,
    },
    tender_line::{UpdateTenderLineError, UpdateTenderLineInput},
    tender_quote::{
        DeleteTenderQuoteError, DeleteTenderQuoteInput, UpdateTenderQuoteError,
        UpdateTenderQuoteInput, test_data::*,
    },
    tender_supplier::{UpdateTenderSupplierError, UpdateTenderSupplierInput},
};

#[actix_rt::test]
async fn a_finalised_tender_rejects_every_change_to_its_parts() {
    let fixture = setup("tender_quote_finalised", TenderStatus::Finalised).await;
    let (context, store_id) = (fixture.context(), mock_store_a().id);
    let services = &fixture.service_provider;
    let line = TenderLineRowRepository::new(&fixture.connection)
        .find_one_by_id_any_store(LINE_1)
        .unwrap();
    let supplier = TenderSupplierRowRepository::new(&fixture.connection)
        .find_one_by_id_any_store(SUPPLIER_A)
        .unwrap();
    let quotes = TenderQuoteRowRepository::new(&fixture.connection)
        .find_many_by_tender_line_ids(&[LINE_1.to_string(), LINE_2.to_string()])
        .unwrap();

    // covers: OMS-REG-PRCM-08.6
    assert_eq!(
        services.tender_line_service.update_tender_line(
            &context,
            &store_id,
            UpdateTenderLineInput {
                id: LINE_1.to_string(),
                internal_comment: Some(NullableUpdate {
                    value: Some("Late note".to_string()),
                }),
                ..Default::default()
            },
        ),
        Err(UpdateTenderLineError::TenderIsFinalised)
    );
    assert_eq!(
        services.tender_supplier_service.update_tender_supplier(
            &context,
            &store_id,
            UpdateTenderSupplierInput {
                id: SUPPLIER_A.to_string(),
                supplier_comment: Some(NullableUpdate {
                    value: Some("Late comment".to_string()),
                }),
                ..Default::default()
            },
            Utc::now().date_naive(),
        ),
        Err(UpdateTenderSupplierError::TenderIsFinalised)
    );
    assert_eq!(
        services.tender_quote_service.update_tender_quote(
            &context,
            &store_id,
            UpdateTenderQuoteInput {
                id: QUOTE_1A.to_string(),
                price_per_pack: Some(1.0),
                reason: "Late correction".to_string(),
                ..Default::default()
            },
        ),
        Err(UpdateTenderQuoteError::TenderIsFinalised)
    );
    assert_eq!(
        services.tender_quote_service.delete_tender_quote(
            &context,
            &store_id,
            DeleteTenderQuoteInput {
                id: QUOTE_1B.to_string(),
                reason: "Late withdrawal".to_string(),
            },
        ),
        Err(DeleteTenderQuoteError::TenderIsFinalised)
    );
    assert_eq!(
        services
            .tender_document_service
            .prepare_tender_document_upload(
                &context,
                &store_id,
                &UploadTenderDocumentInput {
                    tender_id: TENDER.to_string(),
                    owner: TenderDocumentOwner::Quote(QUOTE_1B.to_string()),
                    purpose: TenderDocumentPurpose::ItemSpecific,
                    file_name: "late.pdf".to_string(),
                },
            ),
        Err(UploadTenderDocumentError::TenderIsFinalised)
    );
    assert_eq!(
        services
            .tender_document_service
            .remove_tender_document_version(
                &context,
                &store_id,
                RemoveTenderDocumentVersionInput {
                    id: QUOTE_1B_PHOTO_VERSION.to_string(),
                },
            ),
        Err(RemoveTenderDocumentVersionError::TenderIsFinalised)
    );

    // Nothing changed.
    assert_eq!(
        TenderLineRowRepository::new(&fixture.connection)
            .find_one_by_id_any_store(LINE_1)
            .unwrap(),
        line
    );
    assert_eq!(
        TenderSupplierRowRepository::new(&fixture.connection)
            .find_one_by_id_any_store(SUPPLIER_A)
            .unwrap(),
        supplier
    );
    assert_eq!(
        TenderQuoteRowRepository::new(&fixture.connection)
            .find_many_by_tender_line_ids(&[LINE_1.to_string(), LINE_2.to_string()])
            .unwrap(),
        quotes
    );
    // Its tender is still the finalised one the fixture made.
    assert_eq!(
        repository::TenderRowRepository::new(&fixture.connection)
            .find_one_by_id_any_store(TENDER)
            .unwrap()
            .map(|tender| tender.status),
        Some(tender_at_status(TENDER, 1, TenderStatus::Finalised).status)
    );
}
