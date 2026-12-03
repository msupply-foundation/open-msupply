//! Evaluation's writes over the API: judging, ranking and adjusting a quote, a line's evaluation
//! note and returning it to cost order, their typed errors, and the abilities they need.

use std::sync::Arc;

use chrono::{Duration, NaiveDateTime, SubsecRound, Utc};
use graphql_core::test_helpers::{
    TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data,
};
use repository::{
    PermissionType, StorageConnection, StorageConnectionManager, TenderLineRow,
    TenderLineRowRepository, TenderQuoteEvaluationOutcome, TenderQuoteRow,
    TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderSourcingType, TenderStatus,
    TenderSupplierRow, TenderSupplierRowRepository, UserAccountRow, UserAccountRowRepository,
    UserPermissionRow, UserPermissionRowRepository,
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
};

use crate::{TenderMutations, TenderQueries};

const TENDER: &str = "judged_tender";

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
    (connection, connection_manager, settings)
}

// Whole seconds: Postgres keeps a timestamp to the microsecond, so a deadline read back
// wouldn't equal one with nanoseconds.
fn a_minute_ago() -> NaiveDateTime {
    Utc::now().naive_utc().trunc_subsecs(0) - Duration::minutes(1)
}

/// A tender of store A with one line (item A) and a quote from each of name_a ("quote_a",
/// preferred) and name_b ("quote_b", not evaluated).
fn seed(
    connection: &StorageConnection,
    status: TenderStatus,
    sourcing_type: TenderSourcingType,
    response_deadline: NaiveDateTime,
) {
    TenderRowRepository::new(connection)
        .upsert_one(&TenderRow {
            id: TENDER.to_string(),
            store_id: mock_store_a().id,
            tender_number: 1,
            status,
            sourcing_type,
            response_deadline_datetime: Some(response_deadline),
            created_datetime: Utc::now().naive_utc(),
            created_by: mock_user_account_a().id,
            ..Default::default()
        })
        .unwrap();
    TenderLineRowRepository::new(connection)
        .upsert_one(&TenderLineRow {
            id: "line".to_string(),
            tender_id: TENDER.to_string(),
            line_number: 1,
            item_id: mock_item_a().id,
            pack_size: Some(20.0),
            number_of_packs: Some(10),
            total_quantity: Some(200.0),
            ..Default::default()
        })
        .unwrap();
    for (supplier, name_id, outcome, is_preferred) in [
        (
            "a",
            mock_name_a().id,
            TenderQuoteEvaluationOutcome::Acceptable,
            true,
        ),
        (
            "b",
            mock_name_b().id,
            TenderQuoteEvaluationOutcome::NotEvaluated,
            false,
        ),
    ] {
        TenderSupplierRowRepository::new(connection)
            .upsert_one(&TenderSupplierRow {
                id: format!("supplier_{supplier}"),
                tender_id: TENDER.to_string(),
                supplier_name_id: name_id,
                ..Default::default()
            })
            .unwrap();
        TenderQuoteRowRepository::new(connection)
            .upsert_one(&TenderQuoteRow {
                id: format!("quote_{supplier}"),
                tender_supplier_id: format!("supplier_{supplier}"),
                tender_line_id: "line".to_string(),
                evaluation_outcome: outcome,
                is_preferred,
                offered_number_of_packs: 10.0,
                offered_pack_size: 20.0,
                price_per_pack: 4.5,
                currency_id: currency_a().id,
                manufacturer: "Manufacturer".to_string(),
                ..Default::default()
            })
            .unwrap();
    }
}

fn quote_row(connection: &StorageConnection, id: &str) -> TenderQuoteRow {
    TenderQuoteRowRepository::new(connection)
        .find_one_by_id_any_store(id)
        .unwrap()
        .unwrap()
}

const EVALUATE: &str = r#"
mutation evaluate($storeId: String!, $input: EvaluateTenderQuoteInput!) {
    evaluateTenderQuote(storeId: $storeId, input: $input) {
        __typename
        ... on TenderEvaluationLineNode {
            id
            preferredQuote { id }
            quotes { id evaluationOutcome isPreferred evaluatorComment }
        }
        ... on EvaluateTenderQuoteError {
            error {
                __typename
                description
                ... on TenderResponseDeadlineNotPassed { responseDeadlineDatetime }
            }
        }
    }
}"#;

const UPDATE_LINE: &str = r#"
mutation updateLine($storeId: String!, $input: UpdateTenderLineEvaluationInput!) {
    updateTenderLineEvaluation(storeId: $storeId, input: $input) {
        __typename
        ... on TenderEvaluationLineNode { id evaluationNote quotes { id } }
        ... on UpdateTenderLineEvaluationError {
            error {
                __typename
                description
                ... on TenderResponseDeadlineNotPassed { responseDeadlineDatetime }
            }
        }
    }
}"#;

async fn run(
    settings: &TestGraphqlSettings<TenderQueries, TenderMutations>,
    query: &str,
    variables: Value,
    service_provider: Option<ServiceProvider>,
) -> Value {
    run_test_gql_query(settings, query, &Some(variables), service_provider).await
}

/// The mutation's result, failing the test on a request error.
async fn data(
    settings: &TestGraphqlSettings<TenderQueries, TenderMutations>,
    query: &str,
    variables: Value,
) -> Value {
    let response = run(settings, query, variables, None).await;
    if let Some(errors) = response.get("errors") {
        panic!("Request failed: {errors:#}");
    }
    let data = response["data"].as_object().unwrap();
    data.values().next().unwrap().clone()
}

fn evaluate_input(store_id: &str, input: Value) -> Value {
    let mut full = json!({ "tenderId": TENDER });
    full.as_object_mut()
        .unwrap()
        .extend(input.as_object().unwrap().clone());
    json!({ "storeId": store_id, "input": full })
}

#[actix_rt::test]
async fn graphql_evaluate_tender_quote() {
    let (connection, _, settings) = setup("graphql_evaluate_tender_quote").await;
    seed(
        &connection,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let store_id = mock_store_a().id;

    // Preferring name_b's quote marks it acceptable, and the returned line holds the mark the
    // server took from name_a's quote.
    let result = data(
        &settings,
        EVALUATE,
        evaluate_input(
            &store_id,
            json!({
                "id": "quote_b",
                "isPreferred": true,
                "evaluatorComment": { "value": "Shortest lead time" }
            }),
        ),
    )
    .await;
    assert_eq!(result["__typename"], "TenderEvaluationLineNode");
    assert_eq!(result["id"], "line");
    assert_eq!(result["preferredQuote"]["id"], "quote_b");
    let quotes: Vec<_> = result["quotes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|quote| {
            (
                quote["id"].clone(),
                quote["evaluationOutcome"].clone(),
                quote["isPreferred"].clone(),
            )
        })
        .collect();
    assert_eq!(
        quotes,
        vec![
            (json!("quote_a"), json!("ACCEPTABLE"), json!(false)),
            (json!("quote_b"), json!("ACCEPTABLE"), json!(true)),
        ]
    );
    assert_eq!(
        result["quotes"][1]["evaluatorComment"],
        "Shortest lead time"
    );
    let saved = quote_row(&connection, "quote_b");
    assert!(saved.is_preferred);
    assert_eq!(
        saved.evaluator_comment.as_deref(),
        Some("Shortest lead time")
    );

    // An outcome, and a comment cleared by a missing value.
    let result = data(
        &settings,
        EVALUATE,
        evaluate_input(
            &store_id,
            json!({
                "id": "quote_b",
                "evaluationOutcome": "DISQUALIFIED",
                "evaluatorComment": {}
            }),
        ),
    )
    .await;
    assert_eq!(result["preferredQuote"], Value::Null);
    assert_eq!(result["quotes"][1]["evaluationOutcome"], "DISQUALIFIED");
    assert_eq!(result["quotes"][1]["evaluatorComment"], Value::Null);
}

#[actix_rt::test]
async fn graphql_evaluate_tender_quote_errors() {
    let (connection, _, settings) = setup("graphql_evaluate_tender_quote_errors").await;
    let store_id = mock_store_a().id;
    let error = |result: &Value| result["error"]["__typename"].clone();
    let seed = |status, sourcing_type, deadline| seed(&connection, status, sourcing_type, deadline);
    let acceptable = json!({ "id": "quote_b", "evaluationOutcome": "ACCEPTABLE" });

    seed(
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    // A quote not on the tender, a tender that doesn't exist and another store's tender are
    // all not found, as reading them is.
    for (store, input) in [
        (
            store_id.clone(),
            json!({ "id": "no_quote", "evaluationOutcome": "ACCEPTABLE" }),
        ),
        (
            store_id.clone(),
            json!({ "tenderId": "no_tender", "id": "quote_b", "evaluationOutcome": "ACCEPTABLE" }),
        ),
        (mock_store_b().id, acceptable.clone()),
    ] {
        let result = data(&settings, EVALUATE, evaluate_input(&store, input)).await;
        assert_eq!(result["__typename"], "EvaluateTenderQuoteError");
        assert_eq!(error(&result), "RecordNotFound");
    }

    let result = data(
        &settings,
        EVALUATE,
        evaluate_input(
            &store_id,
            json!({ "id": "quote_b", "isPreferred": true, "evaluationOutcome": "DISQUALIFIED" }),
        ),
    )
    .await;
    assert_eq!(error(&result), "PreferredQuoteMustBeAcceptable");

    // covers: OMS-REG-PRCM-EVL-04.12
    let deadline = Utc::now().naive_utc().trunc_subsecs(0) + Duration::hours(1);
    seed(
        TenderStatus::ResponsesReceived,
        TenderSourcingType::Competitive,
        deadline,
    );
    let result = data(
        &settings,
        EVALUATE,
        evaluate_input(&store_id, acceptable.clone()),
    )
    .await;
    assert_eq!(error(&result), "TenderResponseDeadlineNotPassed");
    assert_eq!(
        result["error"]["responseDeadlineDatetime"],
        json!(deadline.and_utc().to_rfc3339())
    );

    seed(
        TenderStatus::Advertised,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let result = data(
        &settings,
        EVALUATE,
        evaluate_input(&store_id, acceptable.clone()),
    )
    .await;
    assert_eq!(error(&result), "TenderEvaluationNotStarted");

    seed(
        TenderStatus::Finalised,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let result = data(
        &settings,
        EVALUATE,
        evaluate_input(&store_id, acceptable.clone()),
    )
    .await;
    assert_eq!(error(&result), "TenderIsFinalised");

    // covers: OMS-REG-PRCM-04.6
    // covers: OMS-REG-PRCM-04.7
    seed(
        TenderStatus::Evaluation,
        TenderSourcingType::DirectContracting,
        a_minute_ago(),
    );
    for input in [
        json!({ "id": "quote_b", "evaluationOutcome": "DISQUALIFIED" }),
        json!({ "id": "quote_b", "isPreferred": true }),
    ] {
        let result = data(&settings, EVALUATE, evaluate_input(&store_id, input)).await;
        assert_eq!(error(&result), "OutcomeNotAllowedForDirectContracting");
    }
    // covers: OMS-REG-PRCM-04.5
    let result = data(&settings, EVALUATE, evaluate_input(&store_id, acceptable)).await;
    assert_eq!(result["quotes"][1]["evaluationOutcome"], "ACCEPTABLE");
}

#[actix_rt::test]
async fn graphql_update_tender_line_evaluation() {
    let (connection, _, settings) = setup("graphql_update_tender_line_evaluation").await;
    let store_id = mock_store_a().id;
    let error = |result: &Value| result["error"]["__typename"].clone();
    let note = |text: &str| json!({ "id": "line", "evaluationNote": { "value": text } });

    seed(
        &connection,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    // covers: OMS-REG-PRCM-EVL-04.17
    let result = data(
        &settings,
        UPDATE_LINE,
        evaluate_input(&store_id, note("Panel chose the 20s")),
    )
    .await;
    assert_eq!(result["__typename"], "TenderEvaluationLineNode");
    assert_eq!(result["evaluationNote"], "Panel chose the 20s");
    assert_eq!(result["quotes"].as_array().unwrap().len(), 2);
    assert_eq!(
        TenderLineRowRepository::new(&connection)
            .find_one_by_id_any_store("line")
            .unwrap()
            .unwrap()
            .evaluation_note
            .as_deref(),
        Some("Panel chose the 20s")
    );

    for (store, input) in [
        (
            store_id.clone(),
            json!({ "id": "no_line", "evaluationNote": { "value": "x" } }),
        ),
        (mock_store_b().id, note("x")),
    ] {
        let result = data(&settings, UPDATE_LINE, evaluate_input(&store, input)).await;
        assert_eq!(result["__typename"], "UpdateTenderLineEvaluationError");
        assert_eq!(error(&result), "RecordNotFound");
    }

    seed(
        &connection,
        TenderStatus::ResponsesReceived,
        TenderSourcingType::Competitive,
        Utc::now().naive_utc() + Duration::hours(1),
    );
    let result = data(&settings, UPDATE_LINE, evaluate_input(&store_id, note("x"))).await;
    assert_eq!(error(&result), "TenderResponseDeadlineNotPassed");

    seed(
        &connection,
        TenderStatus::Advertised,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let result = data(&settings, UPDATE_LINE, evaluate_input(&store_id, note("x"))).await;
    assert_eq!(error(&result), "TenderEvaluationNotStarted");

    seed(
        &connection,
        TenderStatus::Finalised,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    let result = data(&settings, UPDATE_LINE, evaluate_input(&store_id, note("x"))).await;
    assert_eq!(error(&result), "TenderIsFinalised");
}

const EVALUATOR: &str = "evaluator";

/// The server's own permission check, with access control on, for [`EVALUATOR`].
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
            &Some(EVALUATOR.to_string()),
            resource_request,
        )
    }
}

/// A service provider that checks [`EVALUATOR`]'s permissions in store A, which are given
/// these.
fn evaluator_with(
    connection: &StorageConnection,
    connection_manager: &StorageConnectionManager,
    permissions: &[PermissionType],
) -> ServiceProvider {
    UserAccountRowRepository::new(connection)
        .upsert_one(&UserAccountRow {
            id: EVALUATOR.to_string(),
            username: EVALUATOR.to_string(),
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
        let id = format!("{EVALUATOR}_{permission:?}");
        if permissions.contains(&permission) {
            repository
                .upsert_one(&UserPermissionRow {
                    id,
                    user_id: EVALUATOR.to_string(),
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

/// Takes the seed's preferred mark off name_a's quote, so either quote can be ranked first.
fn no_preferred_quote(connection: &StorageConnection) {
    TenderQuoteRowRepository::new(connection)
        .upsert_one(&TenderQuoteRow {
            is_preferred: false,
            ..quote_row(connection, "quote_a")
        })
        .unwrap();
}

#[actix_rt::test]
async fn graphql_evaluation_write_abilities() {
    let (connection, connection_manager, settings) =
        setup("graphql_evaluation_write_abilities").await;
    seed(
        &connection,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    no_preferred_quote(&connection);
    let store_id = mock_store_a().id;
    let judge = || {
        evaluate_input(
            &store_id,
            json!({ "id": "quote_b", "evaluationOutcome": "ACCEPTABLE" }),
        )
    };
    let note = || {
        evaluate_input(
            &store_id,
            json!({ "id": "line", "evaluationNote": { "value": "Noted" } }),
        )
    };
    use PermissionType::{StoreAccess, TenderMutate, TenderQuery, TenderQuoteQuery};

    // "Create and edit tenders" and "view suppliers' quotes" are enough to judge a quote and
    // write a note: neither needs "change suppliers' quotes".
    // covers: OMS-REG-PRCM-EVL-04.5
    let evaluator = || {
        evaluator_with(
            &connection,
            &connection_manager,
            &[StoreAccess, TenderQuery, TenderMutate, TenderQuoteQuery],
        )
    };
    let result = run(&settings, EVALUATE, judge(), Some(evaluator())).await;
    assert_eq!(
        result["data"]["evaluateTenderQuote"]["__typename"], "TenderEvaluationLineNode",
        "{result:#}"
    );
    assert_eq!(
        quote_row(&connection, "quote_b").evaluation_outcome,
        TenderQuoteEvaluationOutcome::Acceptable
    );
    let result = run(&settings, UPDATE_LINE, note(), Some(evaluator())).await;
    assert_eq!(
        result["data"]["updateTenderLineEvaluation"]["__typename"], "TenderEvaluationLineNode",
        "{result:#}"
    );

    // Ranking and adjusting need the same two.
    let rank = || evaluate_input(&store_id, json!({ "id": "quote_b", "rank": 1 }));
    let adjust = || {
        evaluate_input(
            &store_id,
            json!({ "id": "quote_b", "priceAdjustmentPercent": 10.0 }),
        )
    };
    let return_to_cost_order = || {
        evaluate_input(
            &store_id,
            json!({ "id": "line", "returnToCostOrder": true }),
        )
    };
    for (query, variables) in [
        (EVALUATE, rank()),
        (EVALUATE, adjust()),
        (UPDATE_LINE, return_to_cost_order()),
    ] {
        let result = run(&settings, query, variables, Some(evaluator())).await;
        let response = result["data"].as_object().unwrap().values().next().unwrap();
        assert_eq!(
            response["__typename"], "TenderEvaluationLineNode",
            "{result:#}"
        );
    }
    let saved = quote_row(&connection, "quote_b");
    assert_eq!(saved.price_adjustment_percent, 10.0);

    // Without either one, each write is refused: judging, ranking and adjusting a quote also
    // need "view suppliers' quotes".
    // covers: OMS-REG-PRCM-EVL-04.28
    let judge = || {
        evaluate_input(
            &store_id,
            json!({ "id": "quote_b", "evaluationOutcome": "DISQUALIFIED" }),
        )
    };
    let rank = || evaluate_input(&store_id, json!({ "id": "quote_a", "rank": 1 }));
    let adjust = || {
        evaluate_input(
            &store_id,
            json!({ "id": "quote_b", "priceAdjustmentPercent": 25.0 }),
        )
    };
    for missing in [TenderMutate, TenderQuoteQuery] {
        let granted: Vec<_> = [StoreAccess, TenderQuery, TenderMutate, TenderQuoteQuery]
            .into_iter()
            .filter(|permission| *permission != missing)
            .collect();
        for (query, variables) in [
            (EVALUATE, judge()),
            (EVALUATE, rank()),
            (EVALUATE, adjust()),
            (UPDATE_LINE, note()),
            (UPDATE_LINE, return_to_cost_order()),
        ] {
            let service_provider = evaluator_with(&connection, &connection_manager, &granted);
            let result = run(&settings, query, variables, Some(service_provider)).await;
            assert_eq!(
                result["errors"][0]["message"], "Forbidden",
                "without {missing:?}: {result:#}"
            );
        }
    }
    // A refused change changes nothing.
    let unchanged = quote_row(&connection, "quote_b");
    assert_eq!(
        unchanged.evaluation_outcome,
        TenderQuoteEvaluationOutcome::Acceptable
    );
    assert_eq!(unchanged.price_adjustment_percent, 10.0);
    assert_eq!(unchanged.rank, saved.rank);
}

const RANK: &str = r#"
mutation evaluate($storeId: String!, $input: EvaluateTenderQuoteInput!) {
    evaluateTenderQuote(storeId: $storeId, input: $input) {
        __typename
        ... on TenderEvaluationLineNode {
            isRankedByHand
            quotes { id rank priceAdjustmentPercent unitCost adjustedUnitCost pricePerPack totalInStoreCurrency }
        }
        ... on EvaluateTenderQuoteError {
            error {
                __typename
                description
                ... on TenderQuoteRankOutOfRange { acceptableQuoteCount }
            }
        }
    }
}"#;

const RETURN_TO_COST_ORDER: &str = r#"
mutation updateLine($storeId: String!, $input: UpdateTenderLineEvaluationInput!) {
    updateTenderLineEvaluation(storeId: $storeId, input: $input) {
        __typename
        ... on TenderEvaluationLineNode { isRankedByHand quotes { id rank } }
        ... on UpdateTenderLineEvaluationError { error { __typename description } }
    }
}"#;

/// Each quote's id and rank, as the returned line holds them.
fn returned_ranks(result: &Value) -> Vec<(Value, Value)> {
    result["quotes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|quote| (quote["id"].clone(), quote["rank"].clone()))
        .collect()
}

#[actix_rt::test]
async fn graphql_rank_and_adjust_tender_quotes() {
    let (connection, _, settings) = setup("graphql_rank_and_adjust_tender_quotes").await;
    seed(
        &connection,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
        a_minute_ago(),
    );
    no_preferred_quote(&connection);
    let store_id = mock_store_a().id;
    let error = |result: &Value| result["error"]["__typename"].clone();

    // Both quotes cost 0.225 a unit: by supplier name, name_a's first.
    // covers: OMS-REG-PRCM-EVL-05.2
    let result = data(
        &settings,
        RANK,
        evaluate_input(
            &store_id,
            json!({ "id": "quote_b", "evaluationOutcome": "ACCEPTABLE" }),
        ),
    )
    .await;
    assert_eq!(
        returned_ranks(&result),
        vec![(json!("quote_a"), json!(1)), (json!("quote_b"), json!(2))]
    );
    assert_eq!(result["isRankedByHand"], false);

    // name_b's put first by hand: the two swap, and the line is ranked by hand.
    // covers: OMS-REG-PRCM-EVL-05.5
    // covers: OMS-REG-PRCM-EVL-05.6
    let result = data(
        &settings,
        RANK,
        evaluate_input(&store_id, json!({ "id": "quote_b", "rank": 1 })),
    )
    .await;
    assert_eq!(
        returned_ranks(&result),
        vec![(json!("quote_a"), json!(2)), (json!("quote_b"), json!(1))]
    );
    assert_eq!(result["isRankedByHand"], true);

    // covers: OMS-REG-PRCM-EVL-05.8
    for out_of_range in [0, 3] {
        let result = data(
            &settings,
            RANK,
            evaluate_input(&store_id, json!({ "id": "quote_a", "rank": out_of_range })),
        )
        .await;
        assert_eq!(result["__typename"], "EvaluateTenderQuoteError");
        assert_eq!(error(&result), "TenderQuoteRankOutOfRange");
        assert_eq!(result["error"]["acceptableQuoteCount"], 2);
    }
    let result = data(
        &settings,
        RANK,
        evaluate_input(
            &store_id,
            json!({ "id": "quote_b", "evaluationOutcome": "DISQUALIFIED", "rank": 1 }),
        ),
    )
    .await;
    assert_eq!(error(&result), "RankedQuoteMustBeAcceptable");

    // covers: OMS-REG-PRCM-EVL-06.4
    let result = data(
        &settings,
        RANK,
        evaluate_input(
            &store_id,
            json!({ "id": "quote_a", "priceAdjustmentPercent": -100.0 }),
        ),
    )
    .await;
    assert_eq!(error(&result), "PriceAdjustmentTooLow");

    // Half off name_a's: its adjusted unit cost halves, its price and total don't. The line,
    // ranked by hand, keeps its order.
    // covers: OMS-REG-PRCM-EVL-06.3
    let result = data(
        &settings,
        RANK,
        evaluate_input(
            &store_id,
            json!({ "id": "quote_a", "priceAdjustmentPercent": -50.0 }),
        ),
    )
    .await;
    let quote_a = &result["quotes"][0];
    assert_eq!(quote_a["priceAdjustmentPercent"], -50.0);
    assert_eq!(quote_a["unitCost"], 0.225);
    assert_eq!(quote_a["adjustedUnitCost"], 0.1125);
    assert_eq!(quote_a["pricePerPack"], 4.5);
    assert_eq!(quote_a["totalInStoreCurrency"], 45.0);
    assert_eq!(
        returned_ranks(&result),
        vec![(json!("quote_a"), json!(2)), (json!("quote_b"), json!(1))]
    );

    // Back to cost order: name_a's, now the cheaper, first.
    // covers: OMS-REG-PRCM-EVL-05.15
    let result = data(
        &settings,
        RETURN_TO_COST_ORDER,
        evaluate_input(
            &store_id,
            json!({ "id": "line", "returnToCostOrder": true }),
        ),
    )
    .await;
    assert_eq!(result["isRankedByHand"], false);
    assert_eq!(
        returned_ranks(&result),
        vec![(json!("quote_a"), json!(1)), (json!("quote_b"), json!(2))]
    );

    // name_b's preferred: it goes first, and holds 1 against a rank given by hand.
    // covers: OMS-REG-PRCM-EVL-05.26
    let result = data(
        &settings,
        RANK,
        evaluate_input(&store_id, json!({ "id": "quote_b", "isPreferred": true })),
    )
    .await;
    assert_eq!(
        returned_ranks(&result),
        vec![(json!("quote_a"), json!(2)), (json!("quote_b"), json!(1))]
    );
    // covers: OMS-REG-PRCM-EVL-05.28
    let result = data(
        &settings,
        RANK,
        evaluate_input(&store_id, json!({ "id": "quote_a", "rank": 1 })),
    )
    .await;
    assert_eq!(error(&result), "PreferredQuoteRanksFirst");

    // Before the response deadline, ranking, adjusting and returning to cost order wait.
    // covers: OMS-REG-PRCM-EVL-04.27
    seed(
        &connection,
        TenderStatus::ResponsesReceived,
        TenderSourcingType::Competitive,
        Utc::now().naive_utc().trunc_subsecs(0) + Duration::hours(1),
    );
    for input in [
        json!({ "id": "quote_a", "rank": 1 }),
        json!({ "id": "quote_a", "priceAdjustmentPercent": 5.0 }),
    ] {
        let result = data(&settings, RANK, evaluate_input(&store_id, input)).await;
        assert_eq!(error(&result), "TenderResponseDeadlineNotPassed");
    }
    let result = data(
        &settings,
        RETURN_TO_COST_ORDER,
        evaluate_input(
            &store_id,
            json!({ "id": "line", "returnToCostOrder": true }),
        ),
    )
    .await;
    assert_eq!(error(&result), "TenderResponseDeadlineNotPassed");
}
