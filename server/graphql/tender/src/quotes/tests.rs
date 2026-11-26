use std::sync::Arc;

use graphql_core::test_helpers::{
    TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data,
};
use repository::{
    PermissionType, TenderLineRow, TenderLineRowRepository, TenderQuoteEvaluationOutcome,
    TenderQuoteRow, TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderStatus,
    TenderSupplierRow, TenderSupplierRowRepository, UserAccountRow, UserAccountRowRepository,
    UserPermissionRow, UserPermissionRowRepository,
    mock::{
        MockData, MockDataInserts, currency_b, mock_item_a, mock_item_b, mock_name_a, mock_name_b,
        mock_store_a, mock_store_b,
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
};

use crate::{TenderMutations, TenderQueries};

/// With access control off, GraphQL tests act as this user.
const TEST_USER: &str = "dummy_user";

const QUOTES: &str = r#"
    query ($storeId: String!, $tenderId: String!, $filter: TenderQuoteFilterInput) {
        tenderQuotes(storeId: $storeId, tenderId: $tenderId, filter: $filter) {
            __typename
            ... on NodeError { error { __typename } }
            ... on TenderQuoteConnector {
                totalCount
                nodes {
                    id
                    tenderSupplierId
                    supplierName
                    supplierCode
                    tenderLineId
                    lineNumber
                    itemCode
                    itemName
                    supplierReference
                    offeredNumberOfPacks
                    offeredPackSize
                    pricePerPack
                    currencyId
                    currencyCode
                    shelfLife
                    manufacturer
                    brandName
                    countryOfOrigin
                    manufacturerLeadTimeWeeks
                    deliveryTimeWeeks
                    deliveryMethod
                    leadTimeComment
                    supplierComment
                    evaluationOutcome
                    isPreferred
                    rank
                    documentCount
                }
            }
        }
    }
"#;

/// A tender in Evaluation in store A with two lines and two invited suppliers, each with a quote
/// for each line; supplier A's for line 1 is acceptable, preferred and ranked first.
async fn setup(db_name: &str) -> TestGraphqlSettings<TenderQueries, TenderMutations> {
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

    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            id: "tender".to_string(),
            store_id: mock_store_a().id,
            tender_number: 1,
            status: TenderStatus::Evaluation,
            created_by: TEST_USER.to_string(),
            ..Default::default()
        })
        .unwrap();
    for (id, number, item) in [
        ("line_1", 1, mock_item_a().id),
        ("line_2", 2, mock_item_b().id),
    ] {
        TenderLineRowRepository::new(&connection)
            .upsert_one(&TenderLineRow {
                id: id.to_string(),
                tender_id: "tender".to_string(),
                line_number: number,
                item_id: item,
                ..Default::default()
            })
            .unwrap();
    }
    for (id, name) in [
        ("supplier_a", mock_name_a().id),
        ("supplier_b", mock_name_b().id),
    ] {
        TenderSupplierRowRepository::new(&connection)
            .upsert_one(&TenderSupplierRow {
                id: id.to_string(),
                tender_id: "tender".to_string(),
                supplier_name_id: name,
                ..Default::default()
            })
            .unwrap();
    }
    for (id, supplier, line) in [
        ("quote_b2", "supplier_b", "line_2"),
        ("quote_a2", "supplier_a", "line_2"),
        ("quote_b1", "supplier_b", "line_1"),
        ("quote_a1", "supplier_a", "line_1"),
    ] {
        let judged = id == "quote_a1";
        TenderQuoteRowRepository::new(&connection)
            .upsert_one(&TenderQuoteRow {
                id: id.to_string(),
                tender_supplier_id: supplier.to_string(),
                tender_line_id: line.to_string(),
                evaluation_outcome: if judged {
                    TenderQuoteEvaluationOutcome::Acceptable
                } else {
                    TenderQuoteEvaluationOutcome::NotEvaluated
                },
                is_preferred: judged,
                rank: judged.then_some(1),
                supplier_reference: Some(format!("{id}_ref")),
                offered_number_of_packs: 10.0,
                offered_pack_size: 20.0,
                price_per_pack: 4.5,
                currency_id: currency_b().id,
                shelf_life: "24 months".to_string(),
                manufacturer: "Maker Labs".to_string(),
                brand_name: Some("Brand".to_string()),
                country_of_origin: Some("India".to_string()),
                manufacturer_lead_time_weeks: 4,
                delivery_time_weeks: 2,
                delivery_method: Some(repository::TenderDeliveryMethod::Air),
                lead_time_comment: Some("Lead".to_string()),
                supplier_comment: Some("Comment".to_string()),
                ..Default::default()
            })
            .unwrap();
    }
    settings
}

fn variables(store_id: &str, filter: Value) -> Option<Value> {
    Some(json!({ "storeId": store_id, "tenderId": "tender", "filter": filter }))
}

fn ids(response: &Value) -> Vec<String> {
    response["data"]["tenderQuotes"]["nodes"]
        .as_array()
        .unwrap_or_else(|| panic!("{response:#}"))
        .iter()
        .map(|node| node["id"].as_str().unwrap().to_string())
        .collect()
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

/// A user with only "view tenders" and "view suppliers' quotes" in store A.
const VIEWER: &str = "quote_viewer";

/// The server's own permission check, with access control on, for [`VIEWER`].
struct AsViewer(AuthService);
impl AuthServiceTrait for AsViewer {
    fn validate(
        &self,
        ctx: &ServiceContext,
        _: &AuthData,
        auth_token: &Option<String>,
        _: &Option<String>,
        resource_request: &ResourceAccessRequest,
    ) -> Result<ValidatedUser, AuthError> {
        let auth_data = AuthData {
            session_store: Arc::new(Default::default()),
            cookie_suffix: "test".to_string(),
            no_ssl: true,
            debug_no_access_control: false,
        };
        self.0.validate(
            ctx,
            &auth_data,
            auth_token,
            &Some(VIEWER.to_string()),
            resource_request,
        )
    }
}

/// Adds [`VIEWER`], granted only "view tenders" and "view suppliers' quotes" in store A.
fn add_viewer(settings: &TestGraphqlSettings<TenderQueries, TenderMutations>) {
    let connection = settings.connection_manager.connection().unwrap();
    UserAccountRowRepository::new(&connection)
        .upsert_one(&UserAccountRow {
            id: VIEWER.to_string(),
            username: VIEWER.to_string(),
            ..Default::default()
        })
        .unwrap();
    for permission in [
        PermissionType::TenderQuery,
        PermissionType::TenderQuoteQuery,
    ] {
        UserPermissionRowRepository::new(&connection)
            .upsert_one(&UserPermissionRow {
                id: format!("{VIEWER}_{permission:?}"),
                user_id: VIEWER.to_string(),
                store_id: Some(mock_store_a().id),
                permission,
                context_id: None,
            })
            .unwrap();
    }
}

fn as_viewer(settings: &TestGraphqlSettings<TenderQueries, TenderMutations>) -> ServiceProvider {
    let mut service_provider = ServiceProvider::new(settings.connection_manager.clone());
    service_provider.validation_service = Box::new(AsViewer(AuthService::new()));
    service_provider
}

#[actix_rt::test]
async fn graphql_tender_quotes_by_supplier_and_by_line() {
    let settings = setup("graphql_tender_quotes_read").await;
    add_viewer(&settings);
    let store_a = mock_store_a().id;
    // Access control on: "view suppliers' quotes" is enough to see them.
    let run = |filter: Value| {
        let settings = &settings;
        let store_a = store_a.clone();
        async move {
            run_test_gql_query(
                settings,
                QUOTES,
                &variables(&store_a, filter),
                Some(as_viewer(settings)),
            )
            .await
        }
    };

    // covers: OMS-REG-PRCM-05.18
    let every = run(Value::Null).await;
    assert_eq!(
        ids(&every),
        vec!["quote_a1", "quote_b1", "quote_a2", "quote_b2"],
        "{every:#}"
    );
    assert_eq!(every["data"]["tenderQuotes"]["totalCount"], 4);

    // Each invited supplier's quotes, in line-number order.
    let supplier_b = run(json!({ "tenderSupplierId": "supplier_b" })).await;
    assert_eq!(ids(&supplier_b), vec!["quote_b1", "quote_b2"]);

    // Each line's quotes, in supplier-name order, with every detail.
    let line_1 = run(json!({ "tenderLineId": "line_1" })).await;
    assert_eq!(ids(&line_1), vec!["quote_a1", "quote_b1"]);
    assert_eq!(
        line_1["data"]["tenderQuotes"]["nodes"][0],
        json!({
            "id": "quote_a1",
            "tenderSupplierId": "supplier_a",
            "supplierName": "name_a",
            "supplierCode": "name_a",
            "tenderLineId": "line_1",
            "lineNumber": 1,
            "itemCode": mock_item_a().code,
            "itemName": mock_item_a().name,
            "supplierReference": "quote_a1_ref",
            "offeredNumberOfPacks": 10.0,
            "offeredPackSize": 20.0,
            "pricePerPack": 4.5,
            "currencyId": currency_b().id,
            "currencyCode": "EUR",
            "shelfLife": "24 months",
            "manufacturer": "Maker Labs",
            "brandName": "Brand",
            "countryOfOrigin": "India",
            "manufacturerLeadTimeWeeks": 4,
            "deliveryTimeWeeks": 2,
            "deliveryMethod": "AIR",
            "leadTimeComment": "Lead",
            "supplierComment": "Comment",
            "evaluationOutcome": "ACCEPTABLE",
            "isPreferred": true,
            "rank": 1,
            "documentCount": 0,
        })
    );

    let one = run(json!({ "tenderSupplierId": "supplier_b", "tenderLineId": "line_2" })).await;
    assert_eq!(ids(&one), vec!["quote_b2"]);

    // Another store's tender is as good as missing.
    let elsewhere = run_test_gql_query(
        &settings,
        QUOTES,
        &variables(&mock_store_b().id, Value::Null),
        None,
    )
    .await;
    assert_eq!(
        elsewhere["data"]["tenderQuotes"]["error"]["__typename"], "RecordNotFound",
        "{elsewhere:#}"
    );
}

#[actix_rt::test]
async fn graphql_tender_quotes_need_view_quotes() {
    let settings = setup("graphql_tender_quotes_need_view_quotes").await;
    let mut service_provider = ServiceProvider::new(settings.connection_manager.clone());
    service_provider.validation_service = Box::new(WithoutViewQuotes(AuthService::new()));

    // covers: OMS-REG-PRCM-05.17
    let response = run_test_gql_query(
        &settings,
        QUOTES,
        &variables(&mock_store_a().id, Value::Null),
        Some(service_provider),
    )
    .await;
    assert!(response.get("errors").is_some(), "{response:#}");
    assert!(
        response["data"].is_null() || response["data"]["tenderQuotes"].is_null(),
        "{response:#}"
    );
}
