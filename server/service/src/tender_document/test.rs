use chrono::Utc;
use repository::{
    ActivityLogType, StorageConnection, SyncFileReferenceRow, SyncFileReferenceRowRepository,
    TenderDocumentPurpose, TenderRow, TenderRowRepository, TenderStatus,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::{Value, json};

use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    tender::test_util::{log_confirmed, seed_tender_parts, tender_logs, tender_row},
    tender_document::{
        RecordTenderDocumentUploadInput, RemoveTenderDocumentVersionError,
        RemoveTenderDocumentVersionInput, StoredTenderDocumentFile, TenderDocumentOwner,
        TenderDocumentServiceTrait, UploadTenderDocumentError, UploadTenderDocumentInput,
    },
};

struct Documents {
    context: ServiceContext,
    service: Box<dyn TenderDocumentServiceTrait>,
}

impl Documents {
    fn upload_to(
        &self,
        tender_id: &str,
        owner: TenderDocumentOwner,
        purpose: TenderDocumentPurpose,
        file_name: &str,
        file_id: &str,
    ) -> Result<SyncFileReferenceRow, UploadTenderDocumentError> {
        let upload = UploadTenderDocumentInput {
            tender_id: tender_id.to_string(),
            owner,
            purpose,
            file_name: file_name.to_string(),
        };
        let target = self.service.prepare_tender_document_upload(
            &self.context,
            &mock_store_a().id,
            &upload,
        )?;
        self.service.record_tender_document_upload(
            &self.context,
            &mock_store_a().id,
            RecordTenderDocumentUploadInput {
                upload,
                document_id: target.document_id,
                file: StoredTenderDocumentFile {
                    id: file_id.to_string(),
                    total_bytes: 1024,
                    mime_type: Some("application/pdf".to_string()),
                },
            },
        )
    }

    fn upload(
        &self,
        tender_id: &str,
        purpose: TenderDocumentPurpose,
        file_name: &str,
        file_id: &str,
    ) -> Result<SyncFileReferenceRow, UploadTenderDocumentError> {
        self.upload_to(
            tender_id,
            TenderDocumentOwner::Tender,
            purpose,
            file_name,
            file_id,
        )
    }

    fn remove(
        &self,
        file_id: &str,
    ) -> Result<SyncFileReferenceRow, RemoveTenderDocumentVersionError> {
        self.service.remove_tender_document_version(
            &self.context,
            &mock_store_a().id,
            RemoveTenderDocumentVersionInput {
                id: file_id.to_string(),
            },
        )
    }

    /// Each shown document of the purpose, as the ids of its versions in version order.
    fn listed(&self, tender_id: &str, purpose: TenderDocumentPurpose) -> Vec<Vec<String>> {
        self.service
            .get_tender_documents(&self.context, &mock_store_a().id, tender_id, Some(purpose))
            .unwrap()
            .into_iter()
            .map(|document| {
                document
                    .versions
                    .into_iter()
                    .map(|version| version.id)
                    .collect()
            })
            .collect()
    }
}

async fn setup(name: &str) -> (StorageConnection, Documents) {
    let (_, connection, connection_manager, _) = setup_all(name, MockDataInserts::all()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    (
        connection,
        Documents {
            context,
            service: service_provider.tender_document_service,
        },
    )
}

fn seed(connection: &StorageConnection, tender: TenderRow) {
    TenderRowRepository::new(connection)
        .upsert_one(&tender)
        .unwrap();
}

use TenderDocumentPurpose::{ForSuppliers, Internal};

#[actix_rt::test]
async fn tender_document_versions() {
    let (connection, documents) = setup("tender_document_versions").await;
    seed(&connection, tender_row("tender", 1, TenderStatus::Planning));
    let before = Utc::now().naive_utc();

    // covers: OMS-REG-PRCM-07.1
    // covers: OMS-REG-PRCM-07.20
    documents
        .upload("tender", Internal, "plan.pdf", "file_1")
        .unwrap();
    assert_eq!(documents.listed("tender", Internal), vec![vec!["file_1"]]);
    let uploaded = tender_logs(
        &connection,
        "tender",
        ActivityLogType::TenderDocumentVersionUploaded,
    );
    assert_eq!(uploaded.len(), 1);
    let to: Value = serde_json::from_str(uploaded[0].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(to["file_name"], json!("plan.pdf"));
    assert_eq!(to["purpose"], json!("INTERNAL"));
    assert_eq!(to["version"], json!(1));

    // covers: OMS-REG-PRCM-07.2
    // covers: OMS-REG-PRCM-07.3
    documents
        .upload("tender", Internal, "plan.pdf", "file_2")
        .unwrap();
    assert_eq!(
        documents.listed("tender", Internal),
        vec![vec!["file_1", "file_2"]]
    );
    let uploaded = tender_logs(
        &connection,
        "tender",
        ActivityLogType::TenderDocumentVersionUploaded,
    );
    let to: Value = serde_json::from_str(uploaded[1].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(to["version"], json!(2));

    // covers: OMS-REG-PRCM-07.4
    let shown = documents
        .service
        .get_tender_documents(&documents.context, &mock_store_a().id, "tender", None)
        .unwrap();
    for version in &shown[0].versions {
        assert_eq!(version.file_name, "plan.pdf");
        assert!(version.created_datetime >= before);
        assert_eq!(version.user_id, Some(mock_user_account_a().id));
    }

    // A different name is a new document.
    documents
        .upload("tender", Internal, "budget.xlsx", "file_3")
        .unwrap();
    assert_eq!(
        documents.listed("tender", Internal),
        vec![vec!["file_1", "file_2"], vec!["file_3"]]
    );

    // covers: OMS-REG-PRCM-PLN-03.1
    // covers: OMS-REG-PRCM-PLN-03.2
    // covers: OMS-REG-PRCM-PLN-03.10
    documents
        .upload("tender", ForSuppliers, "plan.pdf", "file_4")
        .unwrap();
    assert_eq!(
        documents.listed("tender", ForSuppliers),
        vec![vec!["file_4"]]
    );
    assert_eq!(
        documents.listed("tender", Internal),
        vec![vec!["file_1", "file_2"], vec!["file_3"]]
    );

    assert_eq!(
        documents.upload("tender", Internal, " ", "file_5"),
        Err(UploadTenderDocumentError::FileNameRequired)
    );
    assert_eq!(
        documents.upload("tender", Internal, "again.pdf", "file_4"),
        Err(UploadTenderDocumentError::FileAlreadyRecorded)
    );
    assert_eq!(
        documents.upload("missing", Internal, "plan.pdf", "file_6"),
        Err(UploadTenderDocumentError::TenderDoesNotExist)
    );
}

#[actix_rt::test]
async fn tender_document_remove_versions() {
    let (connection, documents) = setup("tender_document_remove_versions").await;
    seed(&connection, tender_row("tender", 1, TenderStatus::Planning));
    for file_id in ["v1", "v2", "v3"] {
        documents
            .upload("tender", Internal, "plan.pdf", file_id)
            .unwrap();
    }
    documents
        .upload("tender", Internal, "single.pdf", "only")
        .unwrap();

    // covers: OMS-REG-PRCM-07.7
    // covers: OMS-REG-PRCM-07.10
    // covers: OMS-REG-PRCM-07.14
    let removed = documents.remove("v2").unwrap();
    assert!(removed.deleted_datetime.is_some());
    assert_eq!(
        documents.listed("tender", Internal),
        vec![vec!["v1", "v3"], vec!["only"]]
    );
    let logs = tender_logs(
        &connection,
        "tender",
        ActivityLogType::TenderDocumentVersionRemoved,
    );
    assert_eq!(logs.len(), 1);
    let from: Value = serde_json::from_str(logs[0].changed_from.as_deref().unwrap()).unwrap();
    assert_eq!(from["version"], json!(2));
    assert_eq!(from["file_name"], json!("plan.pdf"));
    assert_eq!(logs[0].user_id, Some(mock_user_account_a().id));

    // covers: OMS-REG-PRCM-07.6
    documents.remove("v3").unwrap();
    assert_eq!(
        documents.listed("tender", Internal),
        vec![vec!["v1"], vec!["only"]]
    );

    // covers: OMS-REG-PRCM-07.8
    documents.remove("only").unwrap();
    assert_eq!(documents.listed("tender", Internal), vec![vec!["v1"]]);

    // covers: OMS-REG-PRCM-07.13
    // The file reference is kept, marked removed; the file on disk is never touched here.
    let kept = SyncFileReferenceRowRepository::new(&connection)
        .find_one_by_id("only")
        .unwrap()
        .unwrap();
    assert!(kept.deleted_datetime.is_some());
    assert_eq!(kept.file_name, "single.pdf");

    // A removed version can't be removed again.
    assert_eq!(
        documents.remove("only"),
        Err(RemoveTenderDocumentVersionError::VersionDoesNotExist)
    );
    // A new upload under a name whose versions were all removed starts a new document.
    documents
        .upload("tender", Internal, "single.pdf", "fresh")
        .unwrap();
    assert_eq!(
        documents.listed("tender", Internal),
        vec![vec!["v1"], vec!["fresh"]]
    );
}

#[actix_rt::test]
async fn tender_document_owners_and_purposes() {
    let (connection, documents) = setup("tender_document_owners_and_purposes").await;
    seed(
        &connection,
        tender_row("tender", 1, TenderStatus::Advertised),
    );
    seed(
        &connection,
        tender_row("other", 2, TenderStatus::Advertised),
    );
    let parts = seed_tender_parts(&connection, "tender");
    let other_parts = seed_tender_parts(&connection, "other");

    // covers: OMS-REG-PRCM-07.9
    let not_allowed = [
        (
            TenderDocumentOwner::Tender,
            TenderDocumentPurpose::FromSupplier,
        ),
        (
            TenderDocumentOwner::Supplier(parts.supplier_id.clone()),
            TenderDocumentPurpose::Approval,
        ),
        (
            TenderDocumentOwner::Quote(parts.quote_id.clone()),
            TenderDocumentPurpose::SignedAgreement,
        ),
        (
            TenderDocumentOwner::Contract(parts.contract_id.clone()),
            TenderDocumentPurpose::ItemSpecific,
        ),
    ];
    for (index, (owner, purpose)) in not_allowed.into_iter().enumerate() {
        assert_eq!(
            documents.upload_to("tender", owner, purpose, "doc.pdf", &format!("bad_{index}")),
            Err(UploadTenderDocumentError::PurposeNotAllowedForOwner)
        );
    }

    let allowed = [
        (TenderDocumentOwner::Tender, TenderDocumentPurpose::Approval),
        (
            TenderDocumentOwner::Supplier(parts.supplier_id.clone()),
            TenderDocumentPurpose::FromSupplier,
        ),
        (
            TenderDocumentOwner::Quote(parts.quote_id.clone()),
            TenderDocumentPurpose::ItemSpecific,
        ),
        (
            TenderDocumentOwner::Contract(parts.contract_id.clone()),
            TenderDocumentPurpose::Negotiation,
        ),
    ];
    for (index, (owner, purpose)) in allowed.into_iter().enumerate() {
        documents
            .upload_to(
                "tender",
                owner,
                purpose,
                "doc.pdf",
                &format!("good_{index}"),
            )
            .unwrap();
    }
    // Each owner's documents are its own: the same name under another owner is a new document.
    let shown = documents
        .service
        .get_tender_documents(
            &documents.context,
            &mock_store_a().id,
            "tender",
            Some(TenderDocumentPurpose::FromSupplier),
        )
        .unwrap();
    // The seeded supplier document and the one just uploaded.
    assert_eq!(shown.len(), 2);

    // A part of another tender isn't an owner on this one.
    assert_eq!(
        documents.upload_to(
            "tender",
            TenderDocumentOwner::Supplier(other_parts.supplier_id),
            TenderDocumentPurpose::FromSupplier,
            "doc.pdf",
            "wrong_owner"
        ),
        Err(UploadTenderDocumentError::OwnerDoesNotExist)
    );
}

#[actix_rt::test]
async fn tender_documents_by_status() {
    let (connection, documents) = setup("tender_documents_by_status").await;
    seed(&connection, tender_row("tender", 1, TenderStatus::Planning));
    documents
        .upload("tender", ForSuppliers, "rfx.pdf", "rfx_1")
        .unwrap();
    documents
        .upload("tender", Internal, "case.pdf", "case_1")
        .unwrap();
    documents
        .upload("tender", Internal, "case.pdf", "case_2")
        .unwrap();

    for (index, status) in [
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
        TenderStatus::ResponsesReceived,
        TenderStatus::Evaluation,
        TenderStatus::NegotiationAndAward,
    ]
    .into_iter()
    .enumerate()
    {
        seed(&connection, tender_row("tender", 1, status));

        // covers: OMS-REG-PRCM-03.2
        // covers: OMS-REG-PRCM-PLN-03.3
        assert_eq!(
            documents.upload("tender", ForSuppliers, "rfx.pdf", &format!("rfx_{status}")),
            Err(UploadTenderDocumentError::DocumentsForSuppliersLocked),
            "{status:?}"
        );
        // covers: OMS-REG-PRCM-PLN-03.4
        assert_eq!(
            documents.remove("rfx_1"),
            Err(RemoveTenderDocumentVersionError::DocumentsForSuppliersLocked),
            "{status:?}"
        );
        // covers: OMS-REG-PRCM-PLN-03.5
        documents
            .upload("tender", Internal, "case.pdf", &format!("case_{status}"))
            .unwrap();
        // Approval documents too, which often arrive late.
        documents
            .upload(
                "tender",
                TenderDocumentPurpose::Approval,
                "approval.pdf",
                &format!("approval_{index}"),
            )
            .unwrap();
        // covers: OMS-REG-PRCM-PLN-03.8
        documents.remove(&format!("case_{status}")).unwrap();
    }

    // covers: OMS-REG-PRCM-08.6
    // covers: OMS-REG-PRCM-PLN-03.6
    seed(
        &connection,
        tender_row("tender", 1, TenderStatus::Finalised),
    );
    assert_eq!(
        documents.upload("tender", Internal, "late.pdf", "late"),
        Err(UploadTenderDocumentError::TenderIsFinalised)
    );
    assert_eq!(
        documents.remove("case_1"),
        Err(RemoveTenderDocumentVersionError::TenderIsFinalised)
    );
    // A finalised tender's documents are still listed.
    assert_eq!(
        documents.listed("tender", Internal),
        vec![vec!["case_1", "case_2"]]
    );

    // covers: OMS-REG-PRCM-PLN-03.9
    // Returned to Planning: in Planning, with its earlier confirmation in the log.
    seed(
        &connection,
        TenderRow {
            confirmed_datetime: None,
            confirmed_by: None,
            ..tender_row("tender", 1, TenderStatus::Planning)
        },
    );
    log_confirmed(&connection, "tender");
    documents
        .upload("tender", ForSuppliers, "rfx.pdf", "rfx_2")
        .unwrap();
    documents.remove("rfx_1").unwrap();
    assert_eq!(
        documents.listed("tender", ForSuppliers),
        vec![vec!["rfx_2"]]
    );
}
