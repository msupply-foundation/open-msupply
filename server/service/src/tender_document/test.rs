use chrono::{SubsecRound, Utc};
use repository::{
    ActivityLogType, ChangelogCondition, ChangelogRepository, ChangelogTableName, CursorAndLimit,
    FilterBuilder, PermissionType, StorageConnection, StorageConnectionManager,
    TenderDocumentPurpose, TenderDocumentRowRepository, TenderDocumentVersionRow,
    TenderDocumentVersionRowRepository, TenderRow, TenderRowRepository, TenderStatus,
    UserPermissionRow, UserPermissionRowRepository,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a, mock_user_account_b},
    test_db::setup_all,
};
use serde_json::{Value, json};

use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    tender::test_util::{
        log_confirmed, seed_tender_parts, tender_logs, tender_quote_row, tender_row,
    },
    tender_document::{
        GetTenderDocumentsError, RecordReturnedQuoteTemplateInput, RecordTenderDocumentUploadInput,
        RemoveTenderDocumentVersionError, RemoveTenderDocumentVersionInput,
        StoredTenderDocumentFile, TenderDocumentOwner, TenderDocumentServiceTrait,
        TenderDocumentsFilter, UploadTenderDocumentError, UploadTenderDocumentInput,
        is_tender_document_file,
    },
};

struct Documents {
    connection_manager: StorageConnectionManager,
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
    ) -> Result<TenderDocumentVersionRow, UploadTenderDocumentError> {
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
    ) -> Result<TenderDocumentVersionRow, UploadTenderDocumentError> {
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
    ) -> Result<TenderDocumentVersionRow, RemoveTenderDocumentVersionError> {
        self.service.remove_tender_document_version(
            &self.context,
            &mock_store_a().id,
            RemoveTenderDocumentVersionInput {
                id: file_id.to_string(),
            },
        )
    }

    /// Records a returned quote template for the invited supplier, as loading its quotes does.
    fn record_returned(
        &self,
        tender_supplier_id: &str,
        file_name: &str,
        file_id: &str,
    ) -> Result<TenderDocumentVersionRow, UploadTenderDocumentError> {
        let target = self.service.prepare_returned_quote_template(
            &self.context,
            &mock_store_a().id,
            tender_supplier_id,
            file_name,
        )?;
        self.service.record_returned_quote_template(
            &self.context,
            &mock_store_a().id,
            RecordReturnedQuoteTemplateInput {
                tender_supplier_id: tender_supplier_id.to_string(),
                file_name: file_name.to_string(),
                document_id: target.document_id,
                file: StoredTenderDocumentFile {
                    id: file_id.to_string(),
                    total_bytes: 2048,
                    mime_type: None,
                },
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

/// The test's user can view suppliers' quotes in store A, so sees supplier and quote documents.
async fn setup(name: &str) -> (StorageConnection, Documents) {
    let (_, connection, connection_manager, _) = setup_all(name, MockDataInserts::all()).await;
    UserPermissionRowRepository::new(&connection)
        .upsert_one(&UserPermissionRow {
            id: "view_quotes".to_string(),
            user_id: mock_user_account_a().id,
            store_id: Some(mock_store_a().id),
            permission: PermissionType::TenderQuoteQuery,
            context_id: None,
        })
        .unwrap();
    let service_provider = ServiceProvider::new(connection_manager.clone());
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    (
        connection,
        Documents {
            connection_manager,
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
    let before = Utc::now().naive_utc().trunc_subsecs(6);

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
    // The detail keys are kebab-case, as every other tender entry's are.
    assert_eq!(to["file-name"], json!("plan.pdf"));
    assert!(to["document-id"].is_string());
    assert!(to.get("file_name").is_none() && to.get("document_id").is_none());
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
        assert_eq!(version.created_by, mock_user_account_a().id);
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
    assert!(removed.removed_datetime.is_some());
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
    assert_eq!(from["file-name"], json!("plan.pdf"));
    assert!(from["document-id"].is_string());
    assert!(from.get("file_name").is_none() && from.get("document_id").is_none());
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
    // The version is kept, marked removed; the file on disk is never touched here.
    let kept = TenderDocumentVersionRowRepository::new(&connection)
        .find_one_by_id_any_store("only")
        .unwrap()
        .unwrap();
    assert!(kept.removed_datetime.is_some());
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
async fn tender_document_versions_do_not_sync() {
    let (connection, documents) = setup("tender_document_versions_do_not_sync").await;
    seed(&connection, tender_row("tender", 1, TenderStatus::Planning));
    documents
        .upload("tender", Internal, "quote.pdf", "kept")
        .unwrap();
    documents
        .upload("tender", Internal, "quote.pdf", "removed")
        .unwrap();
    documents.remove("removed").unwrap();

    // Tender documents stay on central: uploading and removing a version queues no file
    // reference for any site.
    let file_reference_changelogs = ChangelogRepository::new(&connection)
        .query(
            ChangelogCondition::table_name::equal(ChangelogTableName::SyncFileReference),
            CursorAndLimit {
                cursor: 0,
                limit: i64::MAX,
            },
        )
        .unwrap()
        .rows;
    assert!(
        file_reference_changelogs
            .iter()
            .all(|changelog| changelog.record_id != "kept" && changelog.record_id != "removed")
    );
}

/// Central refuses a tender document's file to a site that asks for it: a version's file under
/// any folder, and anything under the tender document folder, whatever its case.
#[actix_rt::test]
async fn which_files_are_tender_documents() {
    let (connection, documents) = setup("which_files_are_tender_documents").await;
    seed(&connection, tender_row("tender", 1, TenderStatus::Planning));
    documents
        .upload("tender", Internal, "plan.pdf", "plan")
        .unwrap();

    for (table_name, file_id) in [
        ("tender_document", "plan"),
        ("purchase_order", "plan"),
        ("Tender_Document", "unknown"),
        ("TENDER_DOCUMENT", "unknown"),
    ] {
        assert!(
            is_tender_document_file(&connection, table_name, file_id).unwrap(),
            "{table_name} {file_id}"
        );
    }
    assert!(!is_tender_document_file(&connection, "purchase_order", "unknown").unwrap());
}

#[actix_rt::test]
async fn tender_document_owners_and_purposes() {
    let (connection, documents) = setup("tender_document_owners_and_purposes").await;
    // Responses Received, so a quote's documents are open.
    seed(
        &connection,
        tender_row("tender", 1, TenderStatus::ResponsesReceived),
    );
    seed(
        &connection,
        tender_row("other", 2, TenderStatus::ResponsesReceived),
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

use TenderDocumentPurpose::{FromSupplier, ItemSpecific, ReturnedQuoteTemplate};

#[actix_rt::test]
async fn tender_supplier_and_quote_document_versions() {
    let (connection, documents) = setup("tender_supplier_and_quote_document_versions").await;
    seed(
        &connection,
        tender_row("tender", 1, TenderStatus::Evaluation),
    );
    let parts = seed_tender_parts(&connection, "tender");
    let supplier = || TenderDocumentOwner::Supplier(parts.supplier_id.clone());
    let quote = || TenderDocumentOwner::Quote(parts.quote_id.clone());
    let supplier_documents = |documents: &Documents| -> Vec<Vec<String>> {
        documents
            .service
            .get_tender_supplier_documents(
                &documents.context,
                &mock_store_a().id,
                "tender",
                &parts.supplier_id,
            )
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
    };
    // The supplier's document seeded with the tender's parts.
    let seeded = vec![parts.file_reference_ids[2].clone()];
    let before = Utc::now().naive_utc().trunc_subsecs(6);

    // covers: OMS-REG-PRCM-07.1
    // covers: OMS-REG-PRCM-07.20
    documents
        .upload_to("tender", supplier(), FromSupplier, "letter.pdf", "letter_1")
        .unwrap();
    // covers: OMS-REG-PRCM-07.2
    // covers: OMS-REG-PRCM-07.3
    documents
        .upload_to("tender", supplier(), FromSupplier, "letter.pdf", "letter_2")
        .unwrap();
    documents
        .upload_to("tender", supplier(), FromSupplier, "letter.pdf", "letter_3")
        .unwrap();
    documents
        .upload_to("tender", quote(), ItemSpecific, "coa.pdf", "coa_1")
        .unwrap();
    documents
        .upload_to("tender", quote(), ItemSpecific, "coa.pdf", "coa_2")
        .unwrap();
    assert_eq!(
        supplier_documents(&documents),
        vec![
            seeded.clone(),
            vec!["letter_1".into(), "letter_2".into(), "letter_3".into()],
            vec!["coa_1".into(), "coa_2".into()],
        ]
    );
    let uploaded = tender_logs(
        &connection,
        "tender",
        ActivityLogType::TenderDocumentVersionUploaded,
    );
    let logged: Vec<Value> = uploaded
        .iter()
        .map(|log| serde_json::from_str(log.changed_to.as_deref().unwrap()).unwrap())
        .collect();
    assert_eq!(logged.len(), 5);
    assert_eq!(
        (&logged[2]["purpose"], &logged[2]["version"]),
        (&json!("FROM_SUPPLIER"), &json!(3))
    );
    assert_eq!(
        (&logged[4]["purpose"], &logged[4]["version"]),
        (&json!("ITEM_SPECIFIC"), &json!(2))
    );

    // covers: OMS-REG-PRCM-07.4
    for document in documents
        .service
        .get_tender_supplier_documents(
            &documents.context,
            &mock_store_a().id,
            "tender",
            &parts.supplier_id,
        )
        .unwrap()
        .into_iter()
        .skip(1)
    {
        for version in &document.versions {
            assert!(["letter.pdf", "coa.pdf"].contains(&version.file_name.as_str()));
            assert!(version.created_datetime >= before);
            assert_eq!(version.created_by, mock_user_account_a().id);
        }
    }

    // covers: OMS-REG-PRCM-07.7
    // covers: OMS-REG-PRCM-07.10
    // covers: OMS-REG-PRCM-07.14
    documents.remove("letter_2").unwrap();
    // covers: OMS-REG-PRCM-07.6
    documents.remove("coa_2").unwrap();
    assert_eq!(
        supplier_documents(&documents),
        vec![
            seeded.clone(),
            vec!["letter_1".into(), "letter_3".into()],
            vec!["coa_1".into()],
        ]
    );
    let removed = tender_logs(
        &connection,
        "tender",
        ActivityLogType::TenderDocumentVersionRemoved,
    );
    let from: Value = serde_json::from_str(removed[0].changed_from.as_deref().unwrap()).unwrap();
    assert_eq!(
        (&from["purpose"], &from["version"]),
        (&json!("FROM_SUPPLIER"), &json!(2))
    );
    let from: Value = serde_json::from_str(removed[1].changed_from.as_deref().unwrap()).unwrap();
    assert_eq!(
        (&from["purpose"], &from["version"]),
        (&json!("ITEM_SPECIFIC"), &json!(2))
    );

    // covers: OMS-REG-PRCM-07.8
    // covers: OMS-REG-PRCM-07.13
    documents.remove("coa_1").unwrap();
    assert_eq!(
        supplier_documents(&documents),
        vec![seeded, vec!["letter_1".into(), "letter_3".into()]]
    );
    let kept = TenderDocumentVersionRowRepository::new(&connection)
        .find_one_by_id_any_store("coa_1")
        .unwrap()
        .unwrap();
    assert!(kept.removed_datetime.is_some());
    assert_eq!(kept.file_name, "coa.pdf");

    // covers: OMS-REG-PRCM-07.9
    for (index, (owner, purpose)) in [
        (supplier(), ItemSpecific),
        (supplier(), TenderDocumentPurpose::Internal),
        (quote(), FromSupplier),
        (quote(), TenderDocumentPurpose::Negotiation),
        (TenderDocumentOwner::Tender, ItemSpecific),
    ]
    .into_iter()
    .enumerate()
    {
        assert_eq!(
            documents.upload_to("tender", owner, purpose, "doc.pdf", &format!("bad_{index}")),
            Err(UploadTenderDocumentError::PurposeNotAllowedForOwner)
        );
    }
    // A quote of another tender isn't an owner on this one.
    seed(
        &connection,
        tender_row("other", 2, TenderStatus::Evaluation),
    );
    let other_parts = seed_tender_parts(&connection, "other");
    assert_eq!(
        documents.upload_to(
            "tender",
            TenderDocumentOwner::Quote(other_parts.quote_id),
            ItemSpecific,
            "coa.pdf",
            "other_quote"
        ),
        Err(UploadTenderDocumentError::OwnerDoesNotExist)
    );
    assert_eq!(
        documents.service.get_tender_supplier_documents(
            &documents.context,
            &mock_store_a().id,
            "tender",
            &other_parts.supplier_id,
        ),
        Err(GetTenderDocumentsError::TenderSupplierDoesNotExist)
    );
}

#[actix_rt::test]
async fn tender_documents_of_one_supplier_or_one_quote() {
    let (connection, documents) = setup("tender_documents_of_one_owner").await;
    seed(
        &connection,
        tender_row("tender", 1, TenderStatus::Evaluation),
    );
    seed(
        &connection,
        tender_row("other", 2, TenderStatus::Evaluation),
    );
    let parts = seed_tender_parts(&connection, "tender");
    let other_parts = seed_tender_parts(&connection, "other");
    // A second quote of the supplier, on the tender's second line.
    repository::TenderQuoteRowRepository::new(&connection)
        .upsert_one(&tender_quote_row(
            "second_quote",
            &parts.supplier_id,
            &parts.line_ids[1],
        ))
        .unwrap();
    for (tender_id, quote_id, file_id) in [
        ("tender", &parts.quote_id, "coa"),
        ("tender", &"second_quote".to_string(), "photo"),
        ("other", &other_parts.quote_id, "other_coa"),
    ] {
        documents
            .upload_to(
                tender_id,
                TenderDocumentOwner::Quote(quote_id.clone()),
                ItemSpecific,
                "doc.pdf",
                file_id,
            )
            .unwrap();
    }
    let read = |tender_id: &str, filter: TenderDocumentsFilter| -> Vec<Vec<String>> {
        documents
            .service
            .get_filtered_tender_documents(
                &documents.context,
                &mock_store_a().id,
                tender_id,
                filter,
            )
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
    };
    let quote = |id: &str| TenderDocumentsFilter {
        purpose: Some(ItemSpecific),
        tender_quote_id: Some(id.to_string()),
        ..Default::default()
    };

    // Every quote's, without an owner.
    assert_eq!(
        read(
            "tender",
            TenderDocumentsFilter {
                purpose: Some(ItemSpecific),
                ..Default::default()
            }
        ),
        vec![vec!["coa".to_string()], vec!["photo".to_string()]]
    );
    // One quote's, with it.
    assert_eq!(read("tender", quote(&parts.quote_id)), vec![vec!["coa"]]);
    assert_eq!(read("tender", quote("second_quote")), vec![vec!["photo"]]);
    // A quote of another tender has none on this one.
    assert_eq!(
        read("tender", quote(&other_parts.quote_id)),
        Vec::<Vec<String>>::new()
    );
    // The supplier's own documents of the purpose, not its quotes'.
    assert_eq!(
        read(
            "tender",
            TenderDocumentsFilter {
                purpose: Some(FromSupplier),
                tender_supplier_id: Some(parts.supplier_id.clone()),
                ..Default::default()
            }
        ),
        vec![vec![parts.file_reference_ids[2].clone()]]
    );
    assert_eq!(
        read(
            "tender",
            TenderDocumentsFilter {
                tender_supplier_id: Some(other_parts.supplier_id.clone()),
                ..Default::default()
            }
        ),
        Vec::<Vec<String>>::new()
    );
}

#[actix_rt::test]
async fn tender_supplier_and_quote_documents_by_status() {
    let (connection, documents) = setup("tender_supplier_and_quote_documents_by_status").await;
    seed(&connection, tender_row("tender", 1, TenderStatus::Planning));
    let parts = seed_tender_parts(&connection, "tender");
    let supplier = || TenderDocumentOwner::Supplier(parts.supplier_id.clone());
    let quote = || TenderDocumentOwner::Quote(parts.quote_id.clone());

    // The supplier's documents are open from Planning, and a quote's only from Responses
    // Received, when quotes first exist; both until Finalised.
    for status in [
        TenderStatus::Planning,
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
    ] {
        seed(&connection, tender_row("tender", 1, status));
        documents
            .upload_to(
                "tender",
                supplier(),
                FromSupplier,
                "letter.pdf",
                &format!("early_{status}"),
            )
            .unwrap();
        documents.remove(&format!("early_{status}")).unwrap();
        assert_eq!(
            documents.upload_to(
                "tender",
                quote(),
                ItemSpecific,
                "coa.pdf",
                &format!("coa_{status}")
            ),
            Err(UploadTenderDocumentError::QuoteDocumentsNotOpen),
            "{status:?}"
        );
    }
    for status in [
        TenderStatus::ResponsesReceived,
        TenderStatus::Evaluation,
        TenderStatus::NegotiationAndAward,
    ] {
        seed(&connection, tender_row("tender", 1, status));
        // covers: OMS-REG-PRCM-SRC-09.1
        // covers: OMS-REG-PRCM-SRC-09.2
        documents
            .upload_to(
                "tender",
                supplier(),
                FromSupplier,
                "letter.pdf",
                &format!("letter_{status}"),
            )
            .unwrap();
        // covers: OMS-REG-PRCM-SRC-09.4
        documents
            .upload_to(
                "tender",
                quote(),
                ItemSpecific,
                "coa.pdf",
                &format!("coa_{status}"),
            )
            .unwrap();
    }

    // covers: OMS-REG-PRCM-SRC-09.3
    // At Negotiation & Award (the last status the loop set).
    documents.remove("letter_RESPONSES_RECEIVED").unwrap();
    documents.remove("coa_RESPONSES_RECEIVED").unwrap();

    seed(
        &connection,
        tender_row("tender", 1, TenderStatus::Finalised),
    );
    // covers: OMS-REG-PRCM-SRC-09.5
    assert_eq!(
        documents.upload_to(
            "tender",
            supplier(),
            FromSupplier,
            "late.pdf",
            "late_letter"
        ),
        Err(UploadTenderDocumentError::TenderIsFinalised)
    );
    // covers: OMS-REG-PRCM-SRC-09.9
    assert_eq!(
        documents.upload_to("tender", quote(), ItemSpecific, "late.pdf", "late_coa"),
        Err(UploadTenderDocumentError::TenderIsFinalised)
    );
    assert_eq!(
        documents.remove("letter_EVALUATION"),
        Err(RemoveTenderDocumentVersionError::TenderIsFinalised)
    );
    assert_eq!(
        documents.remove("coa_EVALUATION"),
        Err(RemoveTenderDocumentVersionError::TenderIsFinalised)
    );
    assert_eq!(
        documents.record_returned(&parts.supplier_id, "template.xlsx", "late_template"),
        Err(UploadTenderDocumentError::TenderIsFinalised)
    );
}

#[actix_rt::test]
async fn tender_supplier_documents_need_view_suppliers_quotes() {
    let (connection, documents) = setup("tender_supplier_documents_need_view_quotes").await;
    seed(
        &connection,
        tender_row("tender", 1, TenderStatus::Evaluation),
    );
    let parts = seed_tender_parts(&connection, "tender");
    documents
        .upload_to(
            "tender",
            TenderDocumentOwner::Quote(parts.quote_id.clone()),
            ItemSpecific,
            "coa.pdf",
            "coa",
        )
        .unwrap();
    documents
        .record_returned(&parts.supplier_id, "template.xlsx", "template")
        .unwrap();
    let purposes = |context: &ServiceContext| -> Vec<TenderDocumentPurpose> {
        documents
            .service
            .get_tender_documents(context, &mock_store_a().id, "tender", None)
            .unwrap()
            .into_iter()
            .map(|document| document.document.purpose)
            .collect()
    };

    // covers: OMS-REG-PRCM-SRC-09.10
    // covers: OMS-REG-PRCM-SRC-09.11
    // Reading them is the server's to refuse too: they are left out of the tender's documents
    // for a user who can't view suppliers' quotes.
    let mut seen = purposes(&documents.context);
    seen.sort_by_key(|purpose| purpose.as_ref().to_string());
    assert_eq!(
        seen,
        vec![
            FromSupplier,
            TenderDocumentPurpose::Internal,
            ItemSpecific,
            ReturnedQuoteTemplate
        ]
    );
    let service_provider = ServiceProvider::new(documents.connection_manager.clone());
    let without = service_provider
        .context(mock_store_a().id, mock_user_account_b().id)
        .unwrap();
    assert_eq!(purposes(&without), vec![TenderDocumentPurpose::Internal]);
    assert_eq!(
        documents
            .service
            .get_tender_supplier_documents(
                &without,
                &mock_store_a().id,
                "tender",
                &parts.supplier_id
            )
            .unwrap(),
        vec![]
    );
    // The permission in another store isn't enough.
    UserPermissionRowRepository::new(&connection)
        .upsert_one(&UserPermissionRow {
            id: "view_quotes_elsewhere".to_string(),
            user_id: mock_user_account_b().id,
            store_id: Some(repository::mock::mock_store_b().id),
            permission: PermissionType::TenderQuoteQuery,
            context_id: None,
        })
        .unwrap();
    assert_eq!(purposes(&without), vec![TenderDocumentPurpose::Internal]);
}

#[actix_rt::test]
async fn returned_quote_template_is_kept_only_when_quotes_are_loaded() {
    let (connection, documents) = setup("returned_quote_template_only_when_loaded").await;
    seed(
        &connection,
        tender_row("tender", 1, TenderStatus::Advertised),
    );
    let parts = seed_tender_parts(&connection, "tender");

    // No upload adds a returned quote template.
    // covers: OMS-REG-PRCM-SRC-07.27
    assert_eq!(
        documents.upload_to(
            "tender",
            TenderDocumentOwner::Supplier(parts.supplier_id.clone()),
            ReturnedQuoteTemplate,
            "template.xlsx",
            "uploaded"
        ),
        Err(UploadTenderDocumentError::ReturnedQuoteTemplateNotUploadable)
    );

    // Loading quotes keeps each returned file as the next version of the supplier's one
    // template, whatever the file is named.
    let first = documents
        .record_returned(&parts.supplier_id, "template.xlsx", "template_1")
        .unwrap();
    documents
        .record_returned(&parts.supplier_id, "template.xlsx", "template_2")
        .unwrap();
    let renamed = documents
        .record_returned(&parts.supplier_id, "returned quotes.csv", "template_3")
        .unwrap();
    assert_eq!(renamed.tender_document_id, first.tender_document_id);
    assert_eq!(
        documents.listed("tender", ReturnedQuoteTemplate),
        vec![vec!["template_1", "template_2", "template_3"]]
    );
    let document = TenderDocumentRowRepository::new(&connection)
        .find_one_by_id_any_store(&first.tender_document_id)
        .unwrap()
        .unwrap();
    assert_eq!(document.tender_supplier_id, Some(parts.supplier_id.clone()));
    assert_eq!(document.purpose, ReturnedQuoteTemplate);
    assert_eq!(first.created_by, mock_user_account_a().id);

    let uploaded = tender_logs(
        &connection,
        "tender",
        ActivityLogType::TenderDocumentVersionUploaded,
    );
    let to: Value = serde_json::from_str(uploaded[1].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(to["purpose"], json!("RETURNED_QUOTE_TEMPLATE"));
    assert_eq!(to["file-name"], json!("template.xlsx"));
    assert_eq!(to["version"], json!(2));

    // A version of it can be removed like any other.
    documents.remove("template_1").unwrap();
    assert_eq!(
        documents.listed("tender", ReturnedQuoteTemplate),
        vec![vec!["template_2", "template_3"]]
    );

    assert_eq!(
        documents.record_returned("missing", "template.xlsx", "template_4"),
        Err(UploadTenderDocumentError::OwnerDoesNotExist)
    );
}

/// Uploads of one file name to one tender, each handled at once with the others as separate
/// requests are: every upload finds the document its file belongs to before any has recorded
/// its file. Returns the logged version numbers in ascending order.
fn overlapping_uploads(
    connection: &StorageConnection,
    documents: &Documents,
    upload: &UploadTenderDocumentInput,
    file_ids: &[&str],
) -> Vec<Value> {
    let service_provider = ServiceProvider::new(documents.connection_manager.clone());
    // Each upload runs on its own connection and thread: all find their document, then all
    // record.
    let all_found = std::sync::Barrier::new(file_ids.len());
    std::thread::scope(|scope| {
        for file_id in file_ids {
            let (service_provider, all_found) = (&service_provider, &all_found);
            scope.spawn(move || {
                let context = service_provider
                    .context(mock_store_a().id, mock_user_account_a().id)
                    .unwrap();
                let service = &service_provider.tender_document_service;
                let target = service
                    .prepare_tender_document_upload(&context, &mock_store_a().id, upload)
                    .unwrap();
                all_found.wait();
                service
                    .record_tender_document_upload(
                        &context,
                        &mock_store_a().id,
                        RecordTenderDocumentUploadInput {
                            upload: upload.clone(),
                            document_id: target.document_id,
                            file: StoredTenderDocumentFile {
                                id: file_id.to_string(),
                                total_bytes: 1024,
                                mime_type: Some("application/pdf".to_string()),
                            },
                        },
                    )
                    .unwrap();
            });
        }
    });

    let mut numbers: Vec<Value> = tender_logs(
        connection,
        &upload.tender_id,
        ActivityLogType::TenderDocumentVersionUploaded,
    )
    .iter()
    .map(|log| {
        let to: Value = serde_json::from_str(log.changed_to.as_deref().unwrap()).unwrap();
        to["version"].clone()
    })
    .collect();
    numbers.sort_by_key(|number| number.as_i64());
    numbers
}

fn plan_upload() -> UploadTenderDocumentInput {
    UploadTenderDocumentInput {
        tender_id: "tender".to_string(),
        owner: TenderDocumentOwner::Tender,
        purpose: Internal,
        file_name: "plan.pdf".to_string(),
    }
}

/// Two uploads of one file name to one tender, handled at once as two requests are: each finds
/// the document its file belongs to before either has recorded its file.
#[actix_rt::test]
async fn overlapping_uploads_of_one_name_make_one_document() {
    let (connection, documents) = setup("overlapping_uploads_of_one_name").await;
    seed(&connection, tender_row("tender", 1, TenderStatus::Planning));

    // covers: OMS-REG-PRCM-07.2
    let numbers = overlapping_uploads(
        &connection,
        &documents,
        &plan_upload(),
        &["first", "second"],
    );

    let listed = documents.listed("tender", Internal);
    assert_eq!(listed.len(), 1, "one document, not two: {listed:?}");
    let mut versions = listed[0].clone();
    versions.sort();
    assert_eq!(versions, vec!["first", "second"]);
    assert_eq!(numbers, vec![json!(1), json!(2)]);
}

/// Two uploads handled at once to a document that already has a version are the next two
/// versions, 2 and 3, and not both version 2. On Postgres this relies on the second upload
/// waiting for the first to commit; SQLite runs one write transaction at a time.
#[actix_rt::test]
async fn overlapping_uploads_to_an_existing_document_take_the_next_versions() {
    let (connection, documents) = setup("overlapping_uploads_to_an_existing_document").await;
    seed(&connection, tender_row("tender", 1, TenderStatus::Planning));
    documents
        .upload("tender", Internal, "plan.pdf", "original")
        .unwrap();

    // covers: OMS-REG-PRCM-07.2
    let numbers = overlapping_uploads(
        &connection,
        &documents,
        &plan_upload(),
        &["first", "second"],
    );

    let listed = documents.listed("tender", Internal);
    assert_eq!(listed.len(), 1, "one document, not two: {listed:?}");
    assert_eq!(listed[0].len(), 3, "three versions: {listed:?}");
    assert_eq!(listed[0][0], "original");
    // The log holds each number once: 1 for the original, then 2 and 3.
    assert_eq!(numbers, vec![json!(1), json!(2), json!(3)]);
}
