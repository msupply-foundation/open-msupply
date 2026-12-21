use super::{CentralItemMutations, CentralItemQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{
    CategoryRow, CategoryRowRepository, ItemDirectionRow, ItemDirectionRowRepository,
    ItemWarningJoinRow, ItemWarningJoinRowRepository, StorageConnection, UnitRow,
    UnitRowRepository, WarningRow, WarningRowRepository,
    item_category_row::{ItemCategoryJoinRow, ItemCategoryJoinRowRepository},
    mock::MockDataInserts,
};
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralItemQueries, CentralItemMutations>;

const NODE: &str = "id code name type isActive unitId unit { id name itemCount } defaultPackSize
    venCategory strength isVaccine vaccineDoses volumePerPack restrictedLocationTypeId
    universalCode";

fn insert() -> String {
    format!(
        r#"mutation($storeId: String!, $input: InsertCentralItemInput!) {{
            insertItem(storeId: $storeId, input: $input) {{
                __typename
                ... on CentralItemNode {{ {NODE} }}
                ... on CentralItemError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

fn update() -> String {
    format!(
        r#"mutation($storeId: String!, $input: UpdateCentralItemInput!) {{
            updateItem(storeId: $storeId, input: $input) {{
                __typename
                ... on CentralItemNode {{ {NODE} }}
                ... on CentralItemError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

const ITEMS: &str = r#"query($storeId: String!, $input: CentralItemFilterInput) {
    items(storeId: $storeId, filter: $input, sort: { key: name, desc: true }, page: { first: 10 }) {
        totalCount nodes { id isActive }
    }
}"#;

const ITEM: &str = r#"query($storeId: String!, $input: String!) {
    item(storeId: $storeId, id: $input) {
        id
        categories { id name isDeleted }
        warnings { id priority warning { code warningText } }
        directions { id directions priority }
    }
}"#;

async fn setup(db_name: &str) -> (StorageConnection, Settings) {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralItemQueries,
        CentralItemMutations,
        db_name,
        MockDataInserts::none().names().stores(),
    )
    .await;
    CentralServerConfig::set_standalone_central();
    UnitRowRepository::new(&connection)
        .upsert_one(&UnitRow {
            id: "tab".to_string(),
            name: "Tablet".to_string(),
            is_active: true,
            ..Default::default()
        })
        .unwrap();
    (connection, settings)
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

fn paracetamol() -> Value {
    json!({
        "id": "para",
        "code": "PARA",
        "name": "Paracetamol",
        "unitId": "tab",
        "type": "STOCK",
        "defaultPackSize": 10.0,
        "venCategory": "E",
        "strength": "500mg",
    })
}

#[actix_rt::test]
async fn an_item_is_added_changed_and_listed_with_what_it_carries() {
    let (connection, settings) = setup("central_item_graphql_save").await;

    let added = run(&settings, &insert(), paracetamol()).await;
    assert_eq!(
        added["data"]["insertItem"],
        json!({
            "__typename": "CentralItemNode",
            "id": "para",
            "code": "PARA",
            "name": "Paracetamol",
            "type": "STOCK",
            "isActive": true,
            "unitId": "tab",
            "unit": { "id": "tab", "name": "Tablet", "itemCount": 1 },
            "defaultPackSize": 10.0,
            "venCategory": "E",
            "strength": "500mg",
            "isVaccine": false,
            "vaccineDoses": 0,
            "volumePerPack": 0.0,
            "restrictedLocationTypeId": null,
            "universalCode": null,
        }),
        "{added}"
    );

    // A field left out is kept, and one given as null is cleared.
    let changed = run(
        &settings,
        &update(),
        json!({ "id": "para", "unitId": { "value": null }, "isVaccine": true, "vaccineDoses": 2, "isActive": false }),
    )
    .await;
    let node = &changed["data"]["updateItem"];
    assert_eq!(node["__typename"], "CentralItemNode", "{changed}");
    assert_eq!(node["unit"], Value::Null);
    assert_eq!(node["strength"], "500mg");
    assert_eq!(node["vaccineDoses"], 2);
    assert_eq!(node["isActive"], false);

    run(
        &settings,
        &insert(),
        json!({ "id": "amox", "code": "AMOX", "name": "Amoxicillin", "type": "STOCK", "defaultPackSize": 1.0 }),
    )
    .await;
    let listed = run(&settings, ITEMS, json!(null)).await;
    assert_eq!(
        listed["data"]["items"],
        json!({
            "totalCount": 2,
            "nodes": [{ "id": "para", "isActive": false }, { "id": "amox", "isActive": true }],
        }),
        "{listed}"
    );
    let active = run(
        &settings,
        ITEMS,
        json!({ "isActive": true, "codeOrName": "amo" }),
    )
    .await;
    assert_eq!(active["data"]["items"]["totalCount"], 1, "{active}");

    // One record page shows the item's categories, warnings and directions.
    CategoryRowRepository::new(&connection)
        .upsert_one(&CategoryRow {
            id: "drugs".to_string(),
            name: "Drugs".to_string(),
            ..Default::default()
        })
        .unwrap();
    ItemCategoryJoinRowRepository::new(&connection)
        .upsert_one(&ItemCategoryJoinRow {
            id: "para-drugs".to_string(),
            category_id: "drugs".to_string(),
            deleted_datetime: None,
            item_id: "para".to_string(),
        })
        .unwrap();
    WarningRowRepository::new(&connection)
        .upsert_one(&WarningRow {
            id: "drowsy".to_string(),
            code: "DROWSY".to_string(),
            warning_text: "May cause drowsiness".to_string(),
        })
        .unwrap();
    ItemWarningJoinRowRepository::new(&connection)
        .upsert_one(&ItemWarningJoinRow {
            id: "para_drowsy".to_string(),
            warning_id: "drowsy".to_string(),
            priority: true,
            item_id: "para".to_string(),
        })
        .unwrap();
    ItemDirectionRowRepository::new(&connection)
        .upsert_one(&ItemDirectionRow {
            id: "twice".to_string(),
            directions: "Twice a day".to_string(),
            priority: 1,
            item_id: "para".to_string(),
        })
        .unwrap();
    let item = run(&settings, ITEM, json!("para")).await;
    assert_eq!(
        item["data"]["item"],
        json!({
            "id": "para",
            "categories": [{ "id": "drugs", "name": "Drugs", "isDeleted": false }],
            "warnings": [{
                "id": "para_drowsy",
                "priority": true,
                "warning": { "code": "DROWSY", "warningText": "May cause drowsiness" },
            }],
            "directions": [{ "id": "twice", "directions": "Twice a day", "priority": 1 }],
        }),
        "{item}"
    );
    let missing = run(&settings, ITEM, json!("missing")).await;
    assert_eq!(missing["data"]["item"], Value::Null, "{missing}");
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let (_, settings) = setup("central_item_graphql_errors").await;
    run(&settings, &insert(), paracetamol()).await;
    let new = |changes: Value| {
        let mut item = json!({ "id": "new", "code": "NEW", "name": "New", "type": "STOCK", "defaultPackSize": 1.0 });
        for (key, value) in changes.as_object().unwrap() {
            item[key] = value.clone();
        }
        item
    };

    for (operation, field, input, error) in [
        (insert(), "insertItem", paracetamol(), "RecordAlreadyExist"),
        (
            insert(),
            "insertItem",
            new(json!({ "code": "PARA" })),
            "UniqueValueViolation",
        ),
        (
            insert(),
            "insertItem",
            new(json!({ "code": " " })),
            "CentralItemCodeRequired",
        ),
        (
            insert(),
            "insertItem",
            new(json!({ "name": "" })),
            "CentralItemNameRequired",
        ),
        (
            insert(),
            "insertItem",
            new(json!({ "defaultPackSize": 0.5 })),
            "CentralItemDefaultPackSizeBelowOne",
        ),
        (
            insert(),
            "insertItem",
            new(json!({ "isVaccine": true, "vaccineDoses": -1 })),
            "CentralItemNegativeVaccineDoses",
        ),
        (
            insert(),
            "insertItem",
            new(json!({ "vaccineDoses": 1 })),
            "CentralItemDosesOnNonVaccine",
        ),
        (
            insert(),
            "insertItem",
            new(json!({ "volumePerPack": -1.0 })),
            "CentralItemNegativeVolumePerPack",
        ),
        (
            insert(),
            "insertItem",
            new(json!({ "unitId": "missing" })),
            "CentralUnitDoesNotExist",
        ),
        (
            insert(),
            "insertItem",
            new(json!({ "restrictedLocationTypeId": "missing" })),
            "CentralLocationTypeDoesNotExist",
        ),
        (
            update(),
            "updateItem",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
    ] {
        let result = run(&settings, &operation, input.clone()).await;
        assert_eq!(
            result["data"][field]["error"]["__typename"], error,
            "{input}: {result}"
        );
    }
}

/// Central records come from legacy mSupply unless this server owns them, so every operation
/// is refused on a central server that doesn't.
#[actix_rt::test]
async fn only_a_central_server_that_owns_its_central_data_edits_items() {
    let (_, settings) = setup("central_item_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (insert(), paracetamol()),
        (update(), json!({ "id": "para" })),
        (ITEMS.to_string(), json!(null)),
        (ITEM.to_string(), json!("para")),
    ] {
        let result = run(&settings, &operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
