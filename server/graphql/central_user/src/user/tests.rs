use super::{CentralUserMutations, CentralUserQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{
    KeyType, KeyValueStoreRepository, PermissionType, StorageConnection, StoreRowRepository,
    UserAccountRow, UserAccountRowRepository, UserPermissionRow, UserPermissionRowRepository,
    UserStoreJoinRow, UserStoreJoinRowRepository, mock::MockDataInserts,
};
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralUserQueries, CentralUserMutations>;

/// The user tests run as, without access control.
const ME: &str = "dummy_user";

// Queries go into a JSON string as they are, so they hold no double quotes: the store is a
// variable.
const USER_FIELDS: &str = "id username email language firstName lastName phoneNumber jobTitle \
                           isActive isProtected stores { storeId code isDefault permissions }";

/// `saved` is the fragment for a saved response, `error` the response's error type.
fn save(field: &str, input_type: &str, saved: &str, error: &str) -> String {
    format!(
        "mutation($storeId: String!, $input: {input_type}!) {{
            {field}(storeId: $storeId, input: $input) {{
                __typename
                {saved}
                ... on {error} {{ error {{ __typename description }} }}
            }}
        }}"
    )
}

fn save_user(field: &str, input_type: &str) -> String {
    let saved = format!("... on CentralUserNode {{ {USER_FIELDS} }}");
    save(field, input_type, &saved, "SaveCentralUserError")
}

fn store_access(field: &str, input_type: &str) -> String {
    let saved = format!("... on CentralUserNode {{ {USER_FIELDS} }}");
    save(field, input_type, &saved, "CentralUserStoreAccessError")
}

fn insert() -> String {
    save_user("insertUser", "InsertCentralUserInput")
}
fn update() -> String {
    save_user("updateUser", "UpdateCentralUserInput")
}
fn password() -> String {
    save_user("setUserPassword", "SetCentralUserPasswordInput")
}
fn delete() -> String {
    save(
        "deleteUser",
        "DeleteCentralUserInput",
        "... on DeleteResponse { id }",
        "SaveCentralUserError",
    )
}
fn grant() -> String {
    store_access("grantUserStoreAccess", "GrantCentralUserStoreAccessInput")
}
fn revoke() -> String {
    store_access("revokeUserStoreAccess", "CentralUserStoreInput")
}
fn set_default() -> String {
    store_access("setUserDefaultStore", "CentralUserStoreInput")
}
fn permissions() -> String {
    let saved = format!("... on CentralUserNode {{ {USER_FIELDS} }}");
    save(
        "setUserStorePermissions",
        "SetCentralUserStorePermissionsInput",
        &saved,
        "SetCentralUserStorePermissionsError",
    )
}

fn users_query() -> String {
    format!(
        "query($storeId: String!, $input: CentralUserFilterInput) {{
            users(storeId: $storeId, filter: $input, sort: {{ key: name }}) {{
                totalCount nodes {{ {USER_FIELDS} }}
            }}
        }}"
    )
}

fn user_query() -> String {
    format!(
        "query($storeId: String!, $input: String!) {{
            user(storeId: $storeId, id: $input) {{ {USER_FIELDS} }}
        }}"
    )
}

const PERMISSION_TYPES: &str = r#"query($storeId: String!) {
    permissionTypes(storeId: $storeId)
}"#;

/// `store_a` on this server's site 1 and `store_b` on site 2. I can log in to `store_a` as a
/// server admin, as can the setup admin.
async fn setup(db_name: &str) -> Settings {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralUserQueries,
        CentralUserMutations,
        db_name,
        MockDataInserts::none().names().stores(),
    )
    .await;
    CentralServerConfig::set_standalone_central();
    let stores = StoreRowRepository::new(&connection);
    for (id, site_id) in [("store_a", 1), ("store_b", 2)] {
        let mut store = stores.find_one_by_id(id).unwrap().unwrap();
        store.site_id = site_id;
        stores.upsert_one(&store).unwrap();
    }
    let kv = KeyValueStoreRepository::new(&connection);
    kv.set_i32(KeyType::SettingsSyncSiteId, Some(1)).unwrap();
    kv.set_string(
        KeyType::StandaloneCentralAdminUserId,
        Some("admin".to_string()),
    )
    .unwrap();
    for id in [ME, "admin"] {
        admin_in_store_a(&connection, id);
    }
    settings
}

fn admin_in_store_a(connection: &StorageConnection, id: &str) {
    UserAccountRowRepository::new(connection)
        .upsert_one(&UserAccountRow {
            id: id.to_string(),
            username: id.to_string(),
            hashed_password: "hash".to_string(),
            ..Default::default()
        })
        .unwrap();
    UserStoreJoinRowRepository::new(connection)
        .upsert_one(&UserStoreJoinRow {
            id: format!("{id}_store_a"),
            user_id: id.to_string(),
            store_id: "store_a".to_string(),
            is_default: true,
        })
        .unwrap();
    for permission in [PermissionType::StoreAccess, PermissionType::ServerAdmin] {
        UserPermissionRowRepository::new(connection)
            .upsert_one(&UserPermissionRow {
                id: format!("{id}_{permission:?}"),
                user_id: id.to_string(),
                store_id: Some("store_a".to_string()),
                permission,
                context_id: None,
            })
            .unwrap();
    }
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

/// The first field of `data`.
fn result(response: &Value) -> &Value {
    response["data"]
        .as_object()
        .and_then(|data| data.values().next())
        .unwrap_or(&Value::Null)
}

#[actix_rt::test]
async fn a_user_is_added_changed_given_a_store_and_permissions_and_listed() {
    let settings = setup("central_user_graphql_save").await;

    let added = run(
        &settings,
        &insert(),
        json!({
            "id": "anna", "username": "anna", "password": "secret", "language": "FRENCH",
            "firstName": "Anna", "lastName": "Smith", "email": "anna@example.org",
        }),
    )
    .await;
    assert_eq!(
        result(&added),
        &json!({
            "__typename": "CentralUserNode",
            "id": "anna",
            "username": "anna",
            "email": "anna@example.org",
            "language": "FRENCH",
            "firstName": "Anna",
            "lastName": "Smith",
            "phoneNumber": null,
            "jobTitle": null,
            "isActive": true,
            "isProtected": false,
            "stores": [],
        }),
        "{added}"
    );

    // A field left out is kept, and one given as null is cleared.
    let changed = run(
        &settings,
        &update(),
        json!({ "id": "anna", "email": { "value": null }, "jobTitle": { "value": "Nurse" } }),
    )
    .await;
    assert_eq!(result(&changed)["email"], json!(null), "{changed}");
    assert_eq!(result(&changed)["jobTitle"], "Nurse", "{changed}");
    assert_eq!(result(&changed)["firstName"], "Anna", "{changed}");

    let granted = run(
        &settings,
        &grant(),
        json!({ "userId": "anna", "storeId": "store_a", "isDefault": true }),
    )
    .await;
    assert_eq!(
        result(&granted)["stores"],
        json!([{ "storeId": "store_a", "code": "code", "isDefault": true, "permissions": [] }]),
        "{granted}"
    );

    let given = run(
        &settings,
        &permissions(),
        json!({
            "userId": "anna", "storeId": "store_a",
            "permissions": ["STOCKTAKE_MUTATE", "STOCKTAKE_QUERY", "STORE_ACCESS"],
        }),
    )
    .await;
    assert_eq!(
        result(&given)["stores"][0]["permissions"],
        json!(["STOCKTAKE_QUERY", "STOCKTAKE_MUTATE"]),
        "{given}"
    );

    let defaulted = run(
        &settings,
        &set_default(),
        json!({ "userId": "anna", "storeId": "store_a" }),
    )
    .await;
    assert_eq!(
        result(&defaulted)["__typename"],
        "CentralUserNode",
        "{defaulted}"
    );

    let new_password = run(
        &settings,
        &password(),
        json!({ "id": "anna", "password": "new secret" }),
    )
    .await;
    assert_eq!(
        result(&new_password)["__typename"],
        "CentralUserNode",
        "{new_password}"
    );

    // By last name: anna (Smith) after the two without one, by username.
    let listed = run(&settings, &users_query(), json!({ "search": "SMI" })).await;
    assert_eq!(result(&listed)["totalCount"], 1, "{listed}");
    assert_eq!(result(&listed)["nodes"][0]["id"], "anna", "{listed}");
    let listed = run(&settings, &users_query(), json!(null)).await;
    let ids: Vec<&Value> = result(&listed)["nodes"]
        .as_array()
        .map(|nodes| nodes.iter().map(|node| &node["id"]).collect())
        .unwrap_or_default();
    assert_eq!(
        ids,
        [&json!("admin"), &json!(ME), &json!("anna")],
        "{listed}"
    );
    assert_eq!(result(&listed)["nodes"][0]["isProtected"], true, "{listed}");

    let found = run(&settings, &user_query(), json!("anna")).await;
    assert_eq!(result(&found)["jobTitle"], "Nurse", "{found}");

    let types = run(&settings, PERMISSION_TYPES, json!(null)).await;
    let types = result(&types).as_array().cloned().unwrap_or_default();
    assert!(types.contains(&json!("SERVER_ADMIN")), "{types:?}");
    assert!(!types.contains(&json!("STORE_ACCESS")), "{types:?}");

    let revoked = run(
        &settings,
        &revoke(),
        json!({ "userId": "anna", "storeId": "store_a" }),
    )
    .await;
    assert_eq!(result(&revoked)["stores"], json!([]), "{revoked}");

    let deleted = run(&settings, &delete(), json!({ "id": "anna" })).await;
    assert_eq!(
        result(&deleted),
        &json!({ "__typename": "DeleteResponse", "id": "anna" }),
        "{deleted}"
    );
    let gone = run(&settings, &user_query(), json!("anna")).await;
    assert_eq!(result(&gone), &json!(null), "{gone}");
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_user_graphql_errors").await;
    let connection = settings.connection_manager.connection().unwrap();
    for (id, username) in [("ben", "ben"), ("carl", "carl")] {
        UserAccountRowRepository::new(&connection)
            .upsert_one(&UserAccountRow {
                id: id.to_string(),
                username: username.to_string(),
                ..Default::default()
            })
            .unwrap();
    }
    run(
        &settings,
        &grant(),
        json!({ "userId": "ben", "storeId": "store_a", "isDefault": true }),
    )
    .await;
    let new_user = |id: &str, password: &str| json!({ "id": id, "username": id, "password": password, "language": "ENGLISH" });

    for (operation, input, error) in [
        (insert(), new_user("ben", "secret"), "RecordAlreadyExist"),
        (
            insert(),
            new_user("dan", " "),
            "CentralUserPasswordRequired",
        ),
        (
            update(),
            json!({ "id": "missing", "jobTitle": { "value": "Nurse" } }),
            "RecordNotFound",
        ),
        (
            update(),
            json!({ "id": "ben", "username": "" }),
            "CentralUsernameRequired",
        ),
        (
            update(),
            json!({ "id": "ben", "username": " ben" }),
            "CentralUsernamePadded",
        ),
        (
            update(),
            json!({ "id": "ben", "username": "CARL" }),
            "UniqueValueViolation",
        ),
        (
            update(),
            json!({ "id": "admin", "jobTitle": { "value": "Boss" } }),
            "CentralUserProtected",
        ),
        (
            update(),
            json!({ "id": ME, "isActive": false }),
            "CentralUserLocksOutSelf",
        ),
        (delete(), json!({ "id": ME }), "CentralUserLocksOutSelf"),
        (
            password(),
            json!({ "id": "ben", "password": "" }),
            "CentralUserPasswordRequired",
        ),
        (
            grant(),
            json!({ "userId": "ben", "storeId": "missing", "isDefault": false }),
            "CentralStoreDoesNotExist",
        ),
        (
            grant(),
            json!({ "userId": "missing", "storeId": "store_a", "isDefault": false }),
            "RecordNotFound",
        ),
        (
            grant(),
            json!({ "userId": "ben", "storeId": "store_a", "isDefault": false }),
            "CentralUserAlreadyHasStore",
        ),
        (
            grant(),
            json!({ "userId": "admin", "storeId": "store_b", "isDefault": false }),
            "CentralStoreOnAnotherSite",
        ),
        (
            revoke(),
            json!({ "userId": "ben", "storeId": "store_b" }),
            "CentralUserDoesNotHaveStore",
        ),
        (
            revoke(),
            json!({ "userId": ME, "storeId": "store_a" }),
            "CentralUserLocksOutSelf",
        ),
        (
            revoke(),
            json!({ "userId": "admin", "storeId": "store_a" }),
            "CentralUserProtected",
        ),
        (
            set_default(),
            json!({ "userId": "carl", "storeId": "store_a" }),
            "CentralUserDoesNotHaveStore",
        ),
        (
            permissions(),
            json!({ "userId": "carl", "storeId": "store_a", "permissions": [] }),
            "CentralUserDoesNotHaveStore",
        ),
        (
            permissions(),
            json!({ "userId": "ben", "storeId": "missing", "permissions": [] }),
            "CentralStoreDoesNotExist",
        ),
        (
            permissions(),
            json!({ "userId": ME, "storeId": "store_a", "permissions": ["REPORT"] }),
            "CentralUserLocksOutSelf",
        ),
        (
            permissions(),
            json!({ "userId": "admin", "storeId": "store_a", "permissions": [] }),
            "CentralUserProtected",
        ),
    ] {
        let response = run(&settings, &operation, input.clone()).await;
        assert_eq!(
            result(&response)["error"]["__typename"],
            error,
            "{input}: {response}"
        );
    }
}

/// Central records come from legacy mSupply unless this server owns them, so every operation
/// is refused on a central server that doesn't.
#[actix_rt::test]
async fn only_a_central_server_that_owns_its_central_data_edits_users() {
    let settings = setup("central_user_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (
            insert(),
            json!({ "id": "anna", "username": "anna", "password": "secret", "language": "ENGLISH" }),
        ),
        (update(), json!({ "id": "anna" })),
        (password(), json!({ "id": "anna", "password": "secret" })),
        (delete(), json!({ "id": "anna" })),
        (
            grant(),
            json!({ "userId": "anna", "storeId": "store_a", "isDefault": false }),
        ),
        (revoke(), json!({ "userId": "anna", "storeId": "store_a" })),
        (
            set_default(),
            json!({ "userId": "anna", "storeId": "store_a" }),
        ),
        (
            permissions(),
            json!({ "userId": "anna", "storeId": "store_a", "permissions": [] }),
        ),
        (users_query(), json!(null)),
        (user_query(), json!("anna")),
        (PERMISSION_TYPES.to_string(), json!(null)),
    ] {
        let response = run(&settings, &operation, input).await;
        assert_eq!(
            response["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {response}"
        );
    }
}
