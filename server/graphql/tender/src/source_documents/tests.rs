use chrono::{Duration, Utc};
use graphql_core::test_helpers::{
    TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data,
};
use repository::{
    PermissionType, StorageConnection, SyncFileReferenceRow, SyncFileReferenceRowRepository,
    TenderDocumentPurpose, TenderDocumentRow, TenderDocumentRowRepository, TenderLineRow,
    TenderLineRowRepository, TenderQuoteRow, TenderQuoteRowRepository, TenderRow,
    TenderRowRepository, TenderStatus, TenderSupplierRow, TenderSupplierRowRepository,
    UserAccountRow, UserPermissionRow, UserPermissionRowRepository,
    mock::{
        MockData, MockDataInserts, currency_a, mock_item_a, mock_name_a, mock_name_b, mock_store_a,
    },
};
use serde_json::{Value, json};
use service::{
    auth::{
        AuthDeniedKind, AuthError, AuthService, AuthServiceTrait, PermissionDSL, Resource,
        ResourceAccessRequest, ValidatedUser,
    },
    auth_data::AuthData,
    service_provider::{ServiceContext, ServiceProvider},
    sync::test_util_set_is_central_server,
    tender_document::TENDER_DOCUMENT_TABLE_NAME,
};

use crate::{TenderMutations, TenderQueries};

/// With access control off, GraphQL tests act as this user.
const TEST_USER: &str = "dummy_user";

/// A tender at the status with an invited supplier ("supplier") and its quote ("quote"), and a
/// second supplier ("other"). The supplier has a letter (versions "letter_v1", "letter_v2"),
/// its quote a certificate ("coa_v1") and the other supplier a brochure ("brochure_v1"). The
/// test user can view suppliers' quotes only when `can_view_quotes`.
async fn setup(
    db_name: &str,
    status: TenderStatus,
    can_view_quotes: bool,
) -> (
    StorageConnection,
    TestGraphqlSettings<TenderQueries, TenderMutations>,
) {
    let (_, connection, _, settings) = setup_graphql_test_with_data(
        TenderQueries::default(),
        TenderMutations::default(),
        db_name,
        MockDataInserts::all(),
        MockData {
            user_accounts: vec![UserAccountRow {
                id: TEST_USER.to_string(),
                username: TEST_USER.to_string(),
                ..Default::default()
            }],
            ..Default::default()
        },
    )
    .await;
    test_util_set_is_central_server(true);
    if can_view_quotes {
        UserPermissionRowRepository::new(&connection)
            .upsert_one(&UserPermissionRow {
                id: "view_quotes".to_string(),
                user_id: TEST_USER.to_string(),
                store_id: Some(mock_store_a().id),
                permission: PermissionType::TenderQuoteQuery,
                context_id: None,
            })
            .unwrap();
    }

    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            id: "tender".to_string(),
            store_id: mock_store_a().id,
            tender_number: 1,
            status,
            created_by: TEST_USER.to_string(),
            ..Default::default()
        })
        .unwrap();
    TenderLineRowRepository::new(&connection)
        .upsert_one(&TenderLineRow {
            id: "line".to_string(),
            tender_id: "tender".to_string(),
            line_number: 1,
            item_id: mock_item_a().id,
            ..Default::default()
        })
        .unwrap();
    for (id, name_id) in [("supplier", mock_name_a().id), ("other", mock_name_b().id)] {
        TenderSupplierRowRepository::new(&connection)
            .upsert_one(&TenderSupplierRow {
                id: id.to_string(),
                tender_id: "tender".to_string(),
                supplier_name_id: name_id,
                ..Default::default()
            })
            .unwrap();
    }
    TenderQuoteRowRepository::new(&connection)
        .upsert_one(&TenderQuoteRow {
            id: "quote".to_string(),
            tender_supplier_id: "supplier".to_string(),
            tender_line_id: "line".to_string(),
            currency_id: currency_a().id,
            ..Default::default()
        })
        .unwrap();

    let documents = TenderDocumentRowRepository::new(&connection);
    for (id, supplier_id, quote_id, purpose) in [
        ("internal", None, None, TenderDocumentPurpose::Internal),
        (
            "letter",
            Some("supplier"),
            None,
            TenderDocumentPurpose::FromSupplier,
        ),
        (
            "coa",
            None,
            Some("quote"),
            TenderDocumentPurpose::ItemSpecific,
        ),
        (
            "brochure",
            Some("other"),
            None,
            TenderDocumentPurpose::FromSupplier,
        ),
    ] {
        documents
            .upsert_one(&TenderDocumentRow {
                id: id.to_string(),
                tender_id: "tender".to_string(),
                tender_supplier_id: supplier_id.map(str::to_string),
                tender_quote_id: quote_id.map(str::to_string),
                purpose,
                ..Default::default()
            })
            .unwrap();
    }
    let now = Utc::now().naive_utc();
    for (id, record_id, minutes_ago) in [
        ("internal_v1", "internal", 6),
        ("letter_v1", "letter", 5),
        ("letter_v2", "letter", 2),
        ("coa_v1", "coa", 4),
        ("brochure_v1", "brochure", 3),
    ] {
        SyncFileReferenceRowRepository::new(&connection)
            .upsert_one(&SyncFileReferenceRow {
                id: id.to_string(),
                table_name: TENDER_DOCUMENT_TABLE_NAME.to_string(),
                record_id: record_id.to_string(),
                file_name: format!("{record_id}.pdf"),
                created_datetime: now - Duration::minutes(minutes_ago),
                user_id: Some(TEST_USER.to_string()),
                ..Default::default()
            })
            .unwrap();
    }
    (connection, settings)
}

async fn run(
    settings: &TestGraphqlSettings<TenderQueries, TenderMutations>,
    query: &str,
    variables: Value,
) -> Value {
    let response = run_test_gql_query(settings, query, &Some(variables), None).await;
    if let Some(errors) = response.get("errors") {
        panic!("Request failed: {errors:#}");
    }
    response["data"].clone()
}

const SUPPLIER_DOCUMENTS: &str = r#"query documents($storeId: String!, $tenderId: String!, $tenderSupplierId: String!) {
    tenderSupplierDocuments(storeId: $storeId, tenderId: $tenderId, tenderSupplierId: $tenderSupplierId) {
        __typename
        ... on TenderDocumentConnector {
            totalCount
            nodes { id purpose tenderSupplierId tenderQuoteId versions { id } }
        }
        ... on NodeError { error { __typename } }
    }
}"#;

const REMOVE: &str = r#"mutation remove($storeId: String!, $input: RemoveTenderDocumentVersionInput!) {
    removeTenderDocumentVersion(storeId: $storeId, input: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on RemoveTenderDocumentVersionError { error { __typename } }
    }
}"#;

fn supplier_documents(supplier_id: &str) -> Value {
    json!({ "storeId": mock_store_a().id, "tenderId": "tender", "tenderSupplierId": supplier_id })
}

fn remove(version_id: &str) -> Value {
    json!({ "storeId": mock_store_a().id, "input": { "id": version_id } })
}

/// Each listed document's id and its versions' ids.
fn listed(documents: &Value) -> Vec<(String, Vec<String>)> {
    documents["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|document| {
            (
                document["id"].as_str().unwrap().to_string(),
                document["versions"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|version| version["id"].as_str().unwrap().to_string())
                    .collect(),
            )
        })
        .collect()
}

#[actix_rt::test]
async fn supplier_documents_list_the_supplier_and_its_quotes_documents() {
    let (_, settings) = setup(
        "graphql_tender_supplier_documents",
        TenderStatus::Evaluation,
        true,
    )
    .await;

    let data = run(
        &settings,
        SUPPLIER_DOCUMENTS,
        supplier_documents("supplier"),
    )
    .await;
    let documents = &data["tenderSupplierDocuments"];
    assert_eq!(documents["__typename"], "TenderDocumentConnector");
    assert_eq!(documents["totalCount"], 2);
    // In the order first uploaded; the other supplier's and the tender's own are left out.
    assert_eq!(
        listed(documents),
        vec![
            (
                "letter".to_string(),
                vec!["letter_v1".to_string(), "letter_v2".to_string()]
            ),
            ("coa".to_string(), vec!["coa_v1".to_string()]),
        ]
    );
    assert_eq!(documents["nodes"][0]["purpose"], "FROM_SUPPLIER");
    assert_eq!(documents["nodes"][0]["tenderSupplierId"], "supplier");
    assert_eq!(documents["nodes"][1]["purpose"], "ITEM_SPECIFIC");
    assert_eq!(documents["nodes"][1]["tenderQuoteId"], "quote");

    // A supplier that isn't the tender's is as good as missing.
    let data = run(&settings, SUPPLIER_DOCUMENTS, supplier_documents("missing")).await;
    assert_eq!(
        data["tenderSupplierDocuments"]["error"]["__typename"],
        "RecordNotFound"
    );
}

#[actix_rt::test]
async fn tender_documents_leave_supplier_documents_out_without_view_quotes() {
    let query = r#"query tender($storeId: String!, $id: String!) {
        tender(storeId: $storeId, id: $id) {
            ... on TenderNode { documents { id } }
        }
    }"#;
    let ids = |data: &Value| -> Vec<String> {
        data["tender"]["documents"]
            .as_array()
            .unwrap()
            .iter()
            .map(|document| document["id"].as_str().unwrap().to_string())
            .collect()
    };
    let variables = json!({ "storeId": mock_store_a().id, "id": "tender" });

    // covers: OMS-REG-PRCM-SRC-09.10
    // covers: OMS-REG-PRCM-SRC-09.11
    let (_, settings) = setup(
        "graphql_tender_documents_without_view_quotes",
        TenderStatus::Evaluation,
        false,
    )
    .await;
    let data = run(&settings, query, variables.clone()).await;
    assert_eq!(ids(&data), vec!["internal"]);
    let data = run(
        &settings,
        SUPPLIER_DOCUMENTS,
        supplier_documents("supplier"),
    )
    .await;
    assert_eq!(data["tenderSupplierDocuments"]["totalCount"], 0);

    let (_, settings) = setup(
        "graphql_tender_documents_with_view_quotes",
        TenderStatus::Evaluation,
        true,
    )
    .await;
    let data = run(&settings, query, variables).await;
    assert_eq!(ids(&data), vec!["internal", "letter", "coa", "brochure"]);
}

#[actix_rt::test]
async fn remove_supplier_and_quote_document_versions() {
    let (connection, settings) = setup(
        "graphql_tender_remove_source_document_versions",
        TenderStatus::NegotiationAndAward,
        true,
    )
    .await;

    // covers: OMS-REG-PRCM-SRC-09.3
    let data = run(&settings, REMOVE, remove("letter_v1")).await;
    assert_eq!(data["removeTenderDocumentVersion"]["id"], "letter_v1");
    let data = run(&settings, REMOVE, remove("coa_v1")).await;
    assert_eq!(data["removeTenderDocumentVersion"]["id"], "coa_v1");
    let data = run(
        &settings,
        SUPPLIER_DOCUMENTS,
        supplier_documents("supplier"),
    )
    .await;
    assert_eq!(
        listed(&data["tenderSupplierDocuments"]),
        vec![("letter".to_string(), vec!["letter_v2".to_string()])]
    );

    let data = run(&settings, REMOVE, remove("letter_v1")).await;
    assert_eq!(
        data["removeTenderDocumentVersion"]["error"]["__typename"],
        "RecordNotFound"
    );

    let mut tender = TenderRowRepository::new(&connection)
        .find_one_by_id("tender")
        .unwrap()
        .unwrap();
    tender.status = TenderStatus::Finalised;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender)
        .unwrap();
    let data = run(&settings, REMOVE, remove("letter_v2")).await;
    assert_eq!(
        data["removeTenderDocumentVersion"]["error"]["__typename"],
        "TenderIsFinalised"
    );
}

/// Denies "view suppliers' quotes" and checks every other resource as usual (all granted with
/// access control off).
struct WithoutViewQuotes(AuthService);
impl AuthServiceTrait for WithoutViewQuotes {
    fn validate(
        &self,
        ctx: &ServiceContext,
        auth_data: &AuthData,
        auth_token: &Option<String>,
        override_user_id: &Option<String>,
        resource_request: &ResourceAccessRequest,
    ) -> Result<ValidatedUser, AuthError> {
        if resource_request.resource == Resource::QueryTenderQuote {
            return Err(AuthError::Denied(AuthDeniedKind::InsufficientPermission {
                msg: "No view suppliers' quotes".to_string(),
                required_permissions: PermissionDSL::HasPermission(
                    PermissionType::TenderQuoteQuery,
                ),
            }));
        }
        self.0.validate(
            ctx,
            auth_data,
            auth_token,
            override_user_id,
            resource_request,
        )
    }
}

#[actix_rt::test]
async fn supplier_and_quote_documents_need_view_quotes_to_read_or_remove() {
    let (connection, settings) = setup(
        "graphql_tender_source_documents_need_view_quotes",
        TenderStatus::Evaluation,
        true,
    )
    .await;
    let without_view_quotes = || {
        let mut service_provider = ServiceProvider::new(settings.connection_manager.clone());
        service_provider.validation_service = Box::new(WithoutViewQuotes(AuthService::new()));
        Some(service_provider)
    };
    let has_errors = |response: &Value| response.get("errors").is_some();

    let response = run_test_gql_query(
        &settings,
        SUPPLIER_DOCUMENTS,
        &Some(supplier_documents("supplier")),
        without_view_quotes(),
    )
    .await;
    assert!(has_errors(&response), "{response:#}");

    for version_id in ["letter_v1", "coa_v1"] {
        let response = run_test_gql_query(
            &settings,
            REMOVE,
            &Some(remove(version_id)),
            without_view_quotes(),
        )
        .await;
        assert!(has_errors(&response), "{version_id}: {response:#}");
        let kept = SyncFileReferenceRowRepository::new(&connection)
            .find_one_by_id(version_id)
            .unwrap()
            .unwrap();
        assert!(kept.deleted_datetime.is_none(), "{version_id}");
    }

    // The tender's own documents don't need it.
    let response = run_test_gql_query(
        &settings,
        REMOVE,
        &Some(remove("internal_v1")),
        without_view_quotes(),
    )
    .await;
    assert_eq!(
        response["data"]["removeTenderDocumentVersion"]["id"], "internal_v1",
        "{response:#}"
    );
}

#[actix_rt::test]
async fn tender_documents_keep_to_one_supplier_or_one_quote() {
    let (connection, settings) = setup(
        "graphql_tender_documents_of_one_owner",
        TenderStatus::Evaluation,
        true,
    )
    .await;
    // A quote of the other supplier, with a photo, so each owner has a document of the purpose.
    TenderQuoteRowRepository::new(&connection)
        .upsert_one(&TenderQuoteRow {
            id: "other_quote".to_string(),
            tender_supplier_id: "other".to_string(),
            tender_line_id: "line".to_string(),
            currency_id: currency_a().id,
            ..Default::default()
        })
        .unwrap();
    TenderDocumentRowRepository::new(&connection)
        .upsert_one(&TenderDocumentRow {
            id: "photo".to_string(),
            tender_id: "tender".to_string(),
            tender_quote_id: Some("other_quote".to_string()),
            purpose: TenderDocumentPurpose::ItemSpecific,
            ..Default::default()
        })
        .unwrap();
    SyncFileReferenceRowRepository::new(&connection)
        .upsert_one(&SyncFileReferenceRow {
            id: "photo_v1".to_string(),
            table_name: TENDER_DOCUMENT_TABLE_NAME.to_string(),
            record_id: "photo".to_string(),
            file_name: "photo.jpg".to_string(),
            created_datetime: Utc::now().naive_utc() - Duration::minutes(1),
            user_id: Some(TEST_USER.to_string()),
            ..Default::default()
        })
        .unwrap();

    let query = r#"query tender($storeId: String!, $id: String!, $purpose: TenderDocumentPurpose, $tenderSupplierId: String, $tenderQuoteId: String) {
        tender(storeId: $storeId, id: $id) {
            ... on TenderNode {
                documents(purpose: $purpose, tenderSupplierId: $tenderSupplierId, tenderQuoteId: $tenderQuoteId) {
                    id
                    versions { id }
                }
            }
        }
    }"#;
    let read = |variables: Value| {
        let settings = &settings;
        async move {
            let mut variables = variables;
            variables["storeId"] = json!(mock_store_a().id);
            variables["id"] = json!("tender");
            run(settings, query, variables).await["tender"]["documents"]
                .as_array()
                .unwrap()
                .iter()
                .map(|document| document["id"].as_str().unwrap().to_string())
                .collect::<Vec<String>>()
        }
    };

    // Without an owner, every supplier's or quote's documents of the purpose.
    assert_eq!(
        read(json!({ "purpose": "FROM_SUPPLIER" })).await,
        vec!["letter", "brochure"]
    );
    assert_eq!(
        read(json!({ "purpose": "ITEM_SPECIFIC" })).await,
        vec!["coa", "photo"]
    );
    // With one, only that supplier's or that quote's.
    assert_eq!(
        read(json!({ "purpose": "FROM_SUPPLIER", "tenderSupplierId": "supplier" })).await,
        vec!["letter"]
    );
    assert_eq!(
        read(json!({ "purpose": "FROM_SUPPLIER", "tenderSupplierId": "other" })).await,
        vec!["brochure"]
    );
    assert_eq!(
        read(json!({ "purpose": "ITEM_SPECIFIC", "tenderQuoteId": "quote" })).await,
        vec!["coa"]
    );
    assert_eq!(
        read(json!({ "purpose": "ITEM_SPECIFIC", "tenderQuoteId": "other_quote" })).await,
        vec!["photo"]
    );
    // The supplier's own documents, not its quotes'.
    assert_eq!(
        read(json!({ "tenderSupplierId": "supplier" })).await,
        vec!["letter"]
    );
    // An owner that isn't the tender's has none.
    assert!(
        read(json!({ "purpose": "ITEM_SPECIFIC", "tenderQuoteId": "missing" }))
            .await
            .is_empty()
    );
}
