use std::collections::HashMap;

use diesel::prelude::*;
use std::sync::RwLock;

use super::StorageConnection;
use crate::repository_error::RepositoryError;

use diesel_derive_enum::DbEnum;

table! {
    key_value_store (id) {
        id -> crate::db_diesel::key_value_store::KeyTypeMapping,
        value_string -> Nullable<Text>,
        value_int-> Nullable<Integer>,
        value_bigint-> Nullable<BigInt>,
        value_float-> Nullable<Double>,
        value_bool-> Nullable<Bool>,
    }
}

// Snippet for adding new, including migration : https://github.com/msupply-foundation/open-msupply/wiki/Snippets "New Key Type for KeyValueStore"
#[derive(DbEnum, Debug, Clone, PartialEq, Eq, Default, Hash)]
#[cfg_attr(test, derive(strum::EnumIter))]
#[DbValueStyle = "SCREAMING_SNAKE_CASE"]
pub enum KeyType {
    #[default]
    CentralSyncPullCursor,
    SyncPullCursorV6,
    SyncPushCursorV6,
    SyncPullCursorV7,
    SyncPushCursorV7,
    RemoteSyncPushCursor,
    ShipmentTransferProcessorCursor,
    RequisitionTransferProcessorCursor,
    ContactFormProcessorCursor,
    LoadPluginProcessorCursor,
    AssignRequisitionNumberProcessorCursor,
    AssignPrescriptionNumberProcessorCursor,
    PrescriptionRequestStatusProcessorCursor,
    BarcodeAutoConfirmProcessorCursor,
    RequisitionAutoFinaliseProcessorCursor,
    SupportUploadFilesProcessorCursor,
    MergeSyncMessageProcessorCursor,
    ChangelogDedupCursor,
    // Nested key value store to store dynamic cursor values as JSON text
    DynamicCursor,

    SettingsSyncUrl,
    SettingsSyncUsername,
    SettingsSyncPasswordSha256,
    SettingsSyncIntervalSeconds,
    SettingsSyncBatchSizeRemotePull,
    SettingsSyncBatchSizeRemotePush,
    SettingsSyncBatchSizeCentralPull,
    SettingsSyncCentralServerSiteId,
    SettingsSyncSiteId,
    SettingsSyncSiteUuid,
    SettingsSyncIsDisabled,
    /// Set from Admin > Sync settings: while true the synchroniser skips scheduled and
    /// manual runs on an initialised site. Distinct from `SettingsSyncIsDisabled`, which the
    /// CLI sets permanently on a copied datafile.
    SettingsSyncIsPaused,
    SettingsSyncV7Token,
    SettingsSyncVersion,
    SettingsTokenSecret,
    SettingsSyncSiteIsMultiDevice,
    // Central only: refuse inbound v6/v7 sync data requests from remotes (#717)
    SettingsSyncApiIsPaused,
    /// Central only: while true the transfer and general processors drop their triggers (#840).
    SettingsProcessorsArePaused,
    /// Central only: maintenance mode, which holds the sync, sync API and processor pauses
    /// together and locks non-admin users out (#840).
    SettingsMaintenanceModeIsOn,

    DatabaseVersion,

    SettingsDisplayCustomLogo,
    SettingsDisplayCustomLogoHash,
    SettingsDisplayCustomTheme,
    SettingsDisplayCustomThemeHash,
    SettingsLabelPrinter,
    /// Central only: the Health Supply Hub connection, as JSON (spec/procurement/hsh/)
    SettingsHsh,

    LogLevel,
    LogDirectory,
    LogFileName,

    LastLedgerFixRun,

    IsStandaloneCentral,
    /// The admin a standalone central server made at setup.
    StandaloneCentralAdminUserId,

    /// The 4D-to-tender permission map the v5/v6 sync last rebuilt users' permissions with
    /// (`service::apis::tender_permission_map`).
    TenderPermissionMapApplied,
}

#[derive(Clone, Queryable, Insertable, AsChangeset, Debug, PartialEq, Default)]
#[diesel(treat_none_as_null = true)]
#[diesel(table_name = key_value_store)]
pub struct KeyValueStoreRow {
    pub id: KeyType,
    pub value_string: Option<String>,
    pub value_int: Option<i32>,
    pub value_bigint: Option<i64>,
    pub value_float: Option<f64>,
    pub value_bool: Option<bool>,
}

static KEY_VALUE_STORE_CACHE: RwLock<Option<HashMap<KeyType, KeyValueStoreRow>>> =
    RwLock::new(None);

fn get_cached_row(key: &KeyType) -> Option<KeyValueStoreRow> {
    // Disable cache in tests: each test has its own database but shares this
    // process-global static, causing cross-test contamination. `cfg!(test)`
    // only fires for the crate being compiled as a test, so we also gate on
    // the integration_test feature for tests in dependent crates.
    if cfg!(test) || cfg!(feature = "integration_test") {
        return None;
    }
    let cache = KEY_VALUE_STORE_CACHE.read().unwrap();
    cache.as_ref()?.get(key).cloned()
}

fn set_cached_row(row: KeyValueStoreRow) {
    if cfg!(test) || cfg!(feature = "integration_test") {
        return;
    }
    let mut cache = KEY_VALUE_STORE_CACHE.write().unwrap();
    if cache.is_none() {
        *cache = Some(HashMap::new());
    }

    cache.as_mut().unwrap().insert(row.id.clone(), row);
}

pub struct KeyValueStoreRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> KeyValueStoreRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        KeyValueStoreRepository { connection }
    }

    pub fn upsert_one(&self, value: &KeyValueStoreRow) -> Result<(), RepositoryError> {
        set_cached_row(value.clone());
        diesel::insert_into(key_value_store::table)
            .values(value)
            .on_conflict(key_value_store::id)
            .do_update()
            .set(value)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    fn get_row(&self, key: KeyType) -> Result<Option<KeyValueStoreRow>, RepositoryError> {
        if let Some(cached) = get_cached_row(&key) {
            return Ok(Some(cached));
        }

        let result: Option<KeyValueStoreRow> = key_value_store::table
            .filter(key_value_store::id.eq(key))
            .first(self.connection.lock().connection())
            .optional()?;

        if let Some(result) = &result {
            set_cached_row(result.clone());
        }
        Ok(result)
    }

    pub fn set_string(&self, key: KeyType, value: Option<String>) -> Result<(), RepositoryError> {
        self.upsert_one(&KeyValueStoreRow {
            id: key,
            value_string: value,
            value_int: None,
            value_bigint: None,
            value_float: None,
            value_bool: None,
        })
    }

    pub fn get_string(&self, key: KeyType) -> Result<Option<String>, RepositoryError> {
        let row = self.get_row(key)?;
        Ok(row.and_then(|row| row.value_string))
    }

    pub fn set_i32(&self, key: KeyType, value: Option<i32>) -> Result<(), RepositoryError> {
        self.upsert_one(&KeyValueStoreRow {
            id: key,
            value_string: None,
            value_int: value,
            value_bigint: None,
            value_float: None,
            value_bool: None,
        })
    }

    pub fn get_i32(&self, key: KeyType) -> Result<Option<i32>, RepositoryError> {
        let row = self.get_row(key)?;
        Ok(row.and_then(|row| row.value_int))
    }

    pub fn set_i64(&self, key: KeyType, value: Option<i64>) -> Result<(), RepositoryError> {
        self.upsert_one(&KeyValueStoreRow {
            id: key,
            value_string: None,
            value_int: None,
            value_bigint: value,
            value_float: None,
            value_bool: None,
        })
    }

    pub fn get_i64(&self, key: KeyType) -> Result<Option<i64>, RepositoryError> {
        let row = self.get_row(key)?;
        Ok(row.and_then(|row| row.value_bigint))
    }

    pub fn set_f64(&self, key: KeyType, value: Option<f64>) -> Result<(), RepositoryError> {
        self.upsert_one(&KeyValueStoreRow {
            id: key,
            value_string: None,
            value_int: None,
            value_bigint: None,
            value_float: value,
            value_bool: None,
        })
    }

    pub fn get_f64(&self, key: KeyType) -> Result<Option<f64>, RepositoryError> {
        let row = self.get_row(key)?;
        Ok(row.and_then(|row| row.value_float))
    }

    pub fn set_bool(&self, key: KeyType, value: Option<bool>) -> Result<(), RepositoryError> {
        self.upsert_one(&KeyValueStoreRow {
            id: key,
            value_string: None,
            value_int: None,
            value_bigint: None,
            value_float: None,
            value_bool: value,
        })
    }

    pub fn get_bool(&self, key: KeyType) -> Result<Option<bool>, RepositoryError> {
        let row = self.get_row(key)?;
        Ok(row.and_then(|row| row.value_bool))
    }

    pub fn get_current_site_id(&self) -> Result<Option<i32>, RepositoryError> {
        self.get_i32(KeyType::SettingsSyncSiteId)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use strum::IntoEnumIterator;
    use util::assert_matches;

    use crate::{mock::MockDataInserts, test_db::setup_all};

    #[actix_rt::test]
    async fn key_type_enum() {
        let (_, connection, _, _) = setup_all("key_type_enum", MockDataInserts::none()).await;

        let repo = KeyValueStoreRepository::new(&connection);
        // Try upsert all variants, confirm that diesel enums match postgres
        for variant in KeyType::iter() {
            let result = repo.upsert_one(&KeyValueStoreRow {
                id: variant.clone(),
                ..Default::default()
            });
            assert_eq!(result, Ok(()));

            assert_matches!(repo.get_row(variant.clone()), Ok(Some(_)));
        }
    }
}
