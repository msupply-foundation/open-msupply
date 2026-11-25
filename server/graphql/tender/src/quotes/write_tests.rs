//! Changing and deleting a quote, and the supplier's Quotes tab, over the API: their typed
//! errors and the abilities they need.

use std::sync::Arc;

use graphql_core::test_helpers::{
    TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data,
};
use repository::{
    PermissionType, StorageConnection, StorageConnectionManager, TenderLineRow,
    TenderLineRowRepository, TenderQuoteEvaluationOutcome, TenderQuoteRow,
    TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderStatus, TenderSupplierRow,
    TenderSupplierRowRepository, UserAccountRow, UserAccountRowRepository, UserPermissionRow,
    UserPermissionRowRepository,
    mock::{
        MockDataInserts, currency_a, mock_item_a, mock_name_a, mock_name_b, mock_store_a,
        mock_store_b, mock_user_account_a,
    },
};
use serde_json::{Value, json};
use service::{
    auth::{AuthError, AuthService, AuthServiceTrait, ResourceAccessRequest, ValidatedUser},
    auth_data::AuthData,
    service_provider::{ServiceContext, ServiceProvider},
    sync::test_util_set_is_central_server,
};

use crate::{TenderMutations, TenderQueries};

const TENDER: &str = "changed_tender";

async fn setup(
    db_name: &str,
) -> (
    StorageConnection,
    StorageConnectionManager,
    TestGraphqlSettings<TenderQueries, TenderMutations>,
) {
    let (_, connection, connection_manager, settings) = setup_graphql_test_with_data(
        TenderQueries::default(),
        TenderMutations::default(),
        db_name,
        MockDataInserts::all(),
        Default::default(),
    )
    .await;
    test_util_set_is_central_server(true);
    (connection, connection_manager, settings)
}

/// A tender of store A at `status` with one line (item A) and a quote from each of name_a
/// ("quote_a", acceptable, preferred, ranked first at 4.0 a pack) and name_b ("quote_b",
/// acceptable, ranked second at 4.5 a pack), both in the home currency. Store B has a tender
/// with a quote from name_a.
fn seed(connection: &StorageConnection, status: TenderStatus) {
    for (tender, store, number) in [
        (TENDER, mock_store_a().id, 1),
        ("other_store_tender", mock_store_b().id, 1),
    ] {
        TenderRowRepository::new(connection)
            .upsert_one(&TenderRow {
                id: tender.to_string(),
                store_id: store,
                tender_number: number,
                status,
                description: Some(format!("{tender} description")),
                created_by: mock_user_account_a().id,
                ..Default::default()
            })
            .unwrap();
        TenderLineRowRepository::new(connection)
            .upsert_one(&TenderLineRow {
                id: format!("{tender}_line"),
                tender_id: tender.to_string(),
                line_number: 1,
                item_id: mock_item_a().id,
                ..Default::default()
            })
            .unwrap();
    }
    for (id, tender, name) in [
        ("supplier_a", TENDER, mock_name_a().id),
        ("supplier_b", TENDER, mock_name_b().id),
        (
            "other_store_supplier",
            "other_store_tender",
            mock_name_a().id,
        ),
    ] {
        TenderSupplierRowRepository::new(connection)
            .upsert_one(&TenderSupplierRow {
                id: id.to_string(),
                tender_id: tender.to_string(),
                supplier_name_id: name,
                ..Default::default()
            })
            .unwrap();
    }
    for (id, supplier, line, price, rank) in [
        ("quote_a", "supplier_a", "changed_tender_line", 4.0, Some(1)),
        ("quote_b", "supplier_b", "changed_tender_line", 4.5, Some(2)),
        (
            "other_store_quote",
            "other_store_supplier",
            "other_store_tender_line",
            4.0,
            None,
        ),
    ] {
        TenderQuoteRowRepository::new(connection)
            .upsert_one(&TenderQuoteRow {
                id: id.to_string(),
                tender_supplier_id: supplier.to_string(),
                tender_line_id: line.to_string(),
                evaluation_outcome: if rank.is_some() {
                    TenderQuoteEvaluationOutcome::Acceptable
                } else {
                    TenderQuoteEvaluationOutcome::NotEvaluated
                },
                is_preferred: rank == Some(1),
                rank,
                offered_number_of_packs: 10.0,
                offered_pack_size: 20.0,
                price_per_pack: price,
                currency_id: currency_a().id,
                shelf_life: "24 months".to_string(),
                manufacturer: "Maker Labs".to_string(),
                manufacturer_lead_time_weeks: 4,
                delivery_time_weeks: 2,
                ..Default::default()
            })
            .unwrap();
    }
}

fn quote_row(connection: &StorageConnection, id: &str) -> Option<TenderQuoteRow> {
    TenderQuoteRowRepository::new(connection)
        .find_one_by_id(id)
        .unwrap()
}

const UPDATE: &str = r#"
mutation update($storeId: String!, $input: UpdateTenderQuoteInput!) {
    updateTenderQuote(storeId: $storeId, input: $input) {
        __typename
        ... on TenderQuoteNode {
            id pricePerPack manufacturer brandName evaluationOutcome isPreferred rank changeReason
        }
        ... on UpdateTenderQuoteError {
            error {
                __typename
                description
                ... on TenderQuoteDetailNotMoreThanZero { field }
                ... on TenderQuoteDetailRequired { field }
                ... on TenderQuoteWeeksNegative { field }
            }
        }
    }
}"#;

const DELETE: &str = r#"
mutation delete($storeId: String!, $input: DeleteTenderQuoteInput!) {
    deleteTenderQuote(storeId: $storeId, input: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on DeleteTenderQuoteError { error { __typename description } }
    }
}"#;

const SUPPLIER_QUOTES: &str = r#"
query supplierQuotes($storeId: String!, $supplierId: String!) {
    supplierTenderQuotes(storeId: $storeId, supplierId: $supplierId) {
        totalCount
        nodes {
            tenderId tenderNumber tenderDescription tenderStatus dateResponded
            quote {
                id lineNumber itemCode itemName offeredPackSize offeredNumberOfPacks
                pricePerPack currencyCode manufacturer evaluationOutcome isPreferred
            }
        }
    }
}"#;

fn input(input: Value) -> Option<Value> {
    Some(json!({ "storeId": mock_store_a().id, "input": input }))
}

async fn run(
    settings: &TestGraphqlSettings<TenderQueries, TenderMutations>,
    query: &str,
    variables: Option<Value>,
    service_provider: Option<ServiceProvider>,
) -> Value {
    run_test_gql_query(settings, query, &variables, service_provider).await
}

fn response<'a>(result: &'a Value, operation: &str) -> &'a Value {
    &result["data"][operation]
}

fn error_type(result: &Value, operation: &str) -> String {
    response(result, operation)["error"]["__typename"]
        .as_str()
        .unwrap_or_else(|| panic!("{result:#}"))
        .to_string()
}

#[actix_rt::test]
async fn graphql_update_tender_quote() {
    let (connection, _, settings) = setup("graphql_update_tender_quote").await;
    seed(&connection, TenderStatus::Evaluation);

    let result = run(
        &settings,
        UPDATE,
        input(json!({
            "id": "quote_a",
            "pricePerPack": 5.0,
            "brandName": { "value": "Brand" },
            "reason": "Supplier corrected the price",
        })),
        None,
    )
    .await;
    // Quote A is now the dearest, keeps its outcome and mark, and holds the reason. Preferred,
    // it stays ranked first.
    assert_eq!(
        response(&result, "updateTenderQuote"),
        &json!({
            "__typename": "TenderQuoteNode",
            "id": "quote_a",
            "pricePerPack": 5.0,
            "manufacturer": "Maker Labs",
            "brandName": "Brand",
            "evaluationOutcome": "ACCEPTABLE",
            "isPreferred": true,
            "rank": 1,
            "changeReason": "Supplier corrected the price",
        }),
        "{result:#}"
    );
    assert_eq!(quote_row(&connection, "quote_b").unwrap().rank, Some(2));

    // Each rejection is its own error type.
    for (change, expected, field) in [
        (
            json!({ "id": "quote_a", "pricePerPack": 6.0, "reason": " " }),
            "TenderQuoteChangeReasonRequired",
            None,
        ),
        (
            json!({ "id": "quote_a", "offeredPackSize": 0.0, "reason": "Pack size" }),
            "TenderQuoteDetailNotMoreThanZero",
            Some("OFFERED_PACK_SIZE"),
        ),
        (
            json!({ "id": "quote_a", "manufacturer": "", "reason": "Maker" }),
            "TenderQuoteDetailRequired",
            Some("MANUFACTURER"),
        ),
        (
            json!({ "id": "quote_a", "deliveryTimeWeeks": -1, "reason": "Weeks" }),
            "TenderQuoteWeeksNegative",
            Some("DELIVERY_TIME_WEEKS"),
        ),
        (
            json!({ "id": "quote_a", "currencyId": "no_such_currency", "reason": "Currency" }),
            "TenderQuoteCurrencyNotFound",
            None,
        ),
        (
            json!({ "id": "other_store_quote", "pricePerPack": 6.0, "reason": "Elsewhere" }),
            "RecordNotFound",
            None,
        ),
        (
            json!({ "id": "no_such_quote", "pricePerPack": 6.0, "reason": "Missing" }),
            "RecordNotFound",
            None,
        ),
    ] {
        let result = run(&settings, UPDATE, input(change), None).await;
        assert_eq!(error_type(&result, "updateTenderQuote"), expected);
        assert_eq!(
            response(&result, "updateTenderQuote")["error"]["field"].as_str(),
            field,
            "{result:#}"
        );
    }
    assert_eq!(
        quote_row(&connection, "quote_a").unwrap().price_per_pack,
        5.0
    );

    for (status, expected) in [
        (TenderStatus::Finalised, "TenderIsFinalised"),
        (TenderStatus::Advertised, "TenderQuotesNotReceived"),
    ] {
        seed(&connection, status);
        let result = run(
            &settings,
            UPDATE,
            input(json!({ "id": "quote_a", "pricePerPack": 6.0, "reason": "Late" })),
            None,
        )
        .await;
        assert_eq!(error_type(&result, "updateTenderQuote"), expected);
    }
}

#[actix_rt::test]
async fn graphql_delete_tender_quote() {
    let (connection, _, settings) = setup("graphql_delete_tender_quote").await;
    seed(&connection, TenderStatus::Evaluation);

    for (delete, expected) in [
        (
            json!({ "id": "quote_a", "reason": "" }),
            "TenderQuoteChangeReasonRequired",
        ),
        (
            json!({ "id": "other_store_quote", "reason": "Withdrawn" }),
            "RecordNotFound",
        ),
    ] {
        let result = run(&settings, DELETE, input(delete), None).await;
        assert_eq!(error_type(&result, "deleteTenderQuote"), expected);
    }
    assert!(quote_row(&connection, "quote_a").is_some());
    assert!(quote_row(&connection, "other_store_quote").is_some());

    let result = run(
        &settings,
        DELETE,
        input(json!({ "id": "quote_a", "reason": "Withdrawn" })),
        None,
    )
    .await;
    assert_eq!(
        response(&result, "deleteTenderQuote"),
        &json!({ "__typename": "DeleteResponse", "id": "quote_a" }),
        "{result:#}"
    );
    assert_eq!(quote_row(&connection, "quote_a"), None);
    // The line's ranks close up.
    assert_eq!(quote_row(&connection, "quote_b").unwrap().rank, Some(1));

    for (status, expected) in [
        (TenderStatus::Finalised, "TenderIsFinalised"),
        (TenderStatus::Confirmed, "TenderQuotesNotReceived"),
    ] {
        seed(&connection, status);
        let result = run(
            &settings,
            DELETE,
            input(json!({ "id": "quote_b", "reason": "Withdrawn" })),
            None,
        )
        .await;
        assert_eq!(error_type(&result, "deleteTenderQuote"), expected);
    }
}

#[actix_rt::test]
async fn graphql_supplier_tender_quotes() {
    let (connection, _, settings) = setup("graphql_supplier_tender_quotes").await;
    seed(&connection, TenderStatus::Finalised);
    let supplier = TenderSupplierRowRepository::new(&connection)
        .find_one_by_id("supplier_a")
        .unwrap()
        .unwrap();
    TenderSupplierRowRepository::new(&connection)
        .upsert_one(&TenderSupplierRow {
            date_responded: chrono::NaiveDate::from_ymd_opt(2026, 10, 1),
            ..supplier
        })
        .unwrap();

    let result = run(
        &settings,
        SUPPLIER_QUOTES,
        Some(json!({ "storeId": mock_store_a().id, "supplierId": mock_name_a().id })),
        None,
    )
    .await;
    // Store A's tender only, though name_a also quoted on store B's.
    assert_eq!(
        result["data"]["supplierTenderQuotes"],
        json!({
            "totalCount": 1,
            "nodes": [{
                "tenderId": TENDER,
                "tenderNumber": 1,
                "tenderDescription": "changed_tender description",
                "tenderStatus": "FINALISED",
                "dateResponded": "2026-10-01",
                "quote": {
                    "id": "quote_a",
                    "lineNumber": 1,
                    "itemCode": mock_item_a().code,
                    "itemName": mock_item_a().name,
                    "offeredPackSize": 20.0,
                    "offeredNumberOfPacks": 10.0,
                    "pricePerPack": 4.0,
                    "currencyCode": "USD",
                    "manufacturer": "Maker Labs",
                    "evaluationOutcome": "ACCEPTABLE",
                    "isPreferred": true,
                },
            }],
        }),
        "{result:#}"
    );
}

const USER: &str = "quote_user";

/// The server's own permission check, with access control on, for [`USER`].
struct CheckedAuth {
    auth: AuthService,
    auth_data: AuthData,
}

impl AuthServiceTrait for CheckedAuth {
    fn validate(
        &self,
        context: &ServiceContext,
        _: &AuthData,
        auth_token: &Option<String>,
        _: &Option<String>,
        resource_request: &ResourceAccessRequest,
    ) -> Result<ValidatedUser, AuthError> {
        self.auth.validate(
            context,
            &self.auth_data,
            auth_token,
            &Some(USER.to_string()),
            resource_request,
        )
    }
}

/// A service provider that checks [`USER`]'s permissions in store A, which are given these.
fn user_with(
    connection: &StorageConnection,
    connection_manager: &StorageConnectionManager,
    permissions: &[PermissionType],
) -> ServiceProvider {
    UserAccountRowRepository::new(connection)
        .upsert_one(&UserAccountRow {
            id: USER.to_string(),
            username: USER.to_string(),
            ..Default::default()
        })
        .unwrap();
    let repository = UserPermissionRowRepository::new(connection);
    for permission in [
        PermissionType::StoreAccess,
        PermissionType::TenderQuery,
        PermissionType::TenderMutate,
        PermissionType::TenderQuoteQuery,
        PermissionType::TenderQuoteMutate,
    ] {
        let id = format!("{USER}_{permission:?}");
        if permissions.contains(&permission) {
            repository
                .upsert_one(&UserPermissionRow {
                    id,
                    user_id: USER.to_string(),
                    store_id: Some(mock_store_a().id),
                    permission,
                    context_id: None,
                })
                .unwrap();
        } else if repository.find_one_by_id(&id).unwrap().is_some() {
            repository.delete(&id).unwrap();
        }
    }
    let mut service_provider = ServiceProvider::new(connection_manager.clone());
    service_provider.validation_service = Box::new(CheckedAuth {
        auth: AuthService::new(),
        auth_data: AuthData {
            session_store: Arc::new(Default::default()),
            cookie_suffix: "test".to_string(),
            no_ssl: true,
            debug_no_access_control: false,
        },
    });
    service_provider
}

#[actix_rt::test]
async fn graphql_changing_and_deleting_quotes_abilities() {
    let (connection, connection_manager, settings) =
        setup("graphql_changing_and_deleting_quotes_abilities").await;
    seed(&connection, TenderStatus::Evaluation);
    use PermissionType::{
        StoreAccess, TenderMutate, TenderQuery, TenderQuoteMutate, TenderQuoteQuery,
    };
    let change = |price: f64| {
        input(json!({ "id": "quote_b", "pricePerPack": price, "reason": "Corrected price" }))
    };
    let delete = || input(json!({ "id": "quote_b", "reason": "Withdrawn" }));

    // Without "change suppliers' quotes", changing and deleting a quote are refused, though the
    // user can create and edit tenders and see quotes.
    // covers: OMS-REG-PRCM-05.7
    // covers: OMS-REG-PRCM-SRC-08.4
    let editor = [StoreAccess, TenderQuery, TenderMutate, TenderQuoteQuery];
    // Without "view suppliers' quotes", each is refused too, though the user can change them.
    // covers: OMS-REG-PRCM-SRC-08.19
    let blind_changer = [StoreAccess, TenderQuery, TenderMutate, TenderQuoteMutate];
    for granted in [&editor[..], &blind_changer[..]] {
        for (query, variables) in [(UPDATE, change(9.0)), (DELETE, delete())] {
            let service_provider = user_with(&connection, &connection_manager, granted);
            let result = run(&settings, query, variables, Some(service_provider)).await;
            assert_eq!(
                result["errors"][0]["message"], "Forbidden",
                "with {granted:?}: {result:#}"
            );
        }
    }
    let unchanged = quote_row(&connection, "quote_b").unwrap();
    assert_eq!(unchanged.price_per_pack, 4.5);

    // With both, and a reason, each succeeds: "create and edit tenders" isn't needed.
    // covers: OMS-REG-PRCM-05.14
    let changer = [StoreAccess, TenderQuoteQuery, TenderQuoteMutate];
    let service_provider = user_with(&connection, &connection_manager, &changer);
    let result = run(&settings, UPDATE, change(3.0), Some(service_provider)).await;
    assert_eq!(
        response(&result, "updateTenderQuote")["__typename"],
        "TenderQuoteNode",
        "{result:#}"
    );
    let changed = quote_row(&connection, "quote_b").unwrap();
    assert_eq!(changed.price_per_pack, 3.0);
    assert_eq!(changed.change_reason.as_deref(), Some("Corrected price"));
    let service_provider = user_with(&connection, &connection_manager, &changer);
    let result = run(&settings, DELETE, delete(), Some(service_provider)).await;
    assert_eq!(
        response(&result, "deleteTenderQuote")["__typename"],
        "DeleteResponse",
        "{result:#}"
    );
    assert_eq!(quote_row(&connection, "quote_b"), None);
}

#[actix_rt::test]
async fn graphql_supplier_tender_quotes_abilities() {
    let (connection, connection_manager, settings) =
        setup("graphql_supplier_tender_quotes_abilities").await;
    seed(&connection, TenderStatus::Evaluation);
    use PermissionType::{StoreAccess, TenderQuery, TenderQuoteQuery};
    let variables =
        || Some(json!({ "storeId": mock_store_a().id, "supplierId": mock_name_a().id }));

    // covers: OMS-REG-PRCM-SRC-11.4
    // covers: OMS-REG-PRCM-SRC-11.11
    for granted in [
        &[StoreAccess, TenderQuoteQuery][..],
        &[StoreAccess, TenderQuery][..],
    ] {
        let service_provider = user_with(&connection, &connection_manager, granted);
        let result = run(
            &settings,
            SUPPLIER_QUOTES,
            variables(),
            Some(service_provider),
        )
        .await;
        assert_eq!(
            result["errors"][0]["message"], "Forbidden",
            "with {granted:?}: {result:#}"
        );
    }

    let service_provider = user_with(
        &connection,
        &connection_manager,
        &[StoreAccess, TenderQuery, TenderQuoteQuery],
    );
    let result = run(
        &settings,
        SUPPLIER_QUOTES,
        variables(),
        Some(service_provider),
    )
    .await;
    assert_eq!(
        result["data"]["supplierTenderQuotes"]["totalCount"], 1,
        "{result:#}"
    );
}
