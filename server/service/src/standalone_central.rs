use crate::{
    currency::{is_valid_currency_code, upsert_currency_unchecked},
    service_provider::{ServiceContext, ServiceProvider},
    sync::CentralServerConfig,
    user_account::{CreateUserAccount, CreateUserAccountError, UserAccountService},
};
use chrono::{NaiveDate, Utc};
use repository::{
    CurrencyRepository, CurrencyRow, KeyType, KeyValueStoreRepository, NameRow, NameRowRepository,
    NameRowType, NameStoreJoinRepository, NameStoreJoinRow, PermissionType, RepositoryError,
    SiteRow, SiteRowRepository, StorageConnection, StoreRow, StoreRowRepository, UserPermissionRow,
    UserPermissionRowRepository, UserStoreJoinRow, UserStoreJoinRowRepository,
};
use util::{
    constants::{BUILD_NAME_CODE, INVENTORY_ADJUSTMENT_NAME_CODE, REPACK_NAME_CODE},
    uuid::uuid,
};

pub const STANDALONE_CENTRAL_SITE_ID: i32 = 1;
const CENTRAL_CONFIG_CODE: &str = "CENTRAL_CONFIG";
/// Legacy mSupply's default for a new datafile.
pub const DEFAULT_HOME_CURRENCY_CODE: &str = "USD";

pub struct InitialiseAsCentralServerInput {
    pub store_name: String,
    pub admin_username: String,
    pub admin_password: String,
    /// `DEFAULT_HOME_CURRENCY_CODE` when blank.
    pub home_currency_code: Option<String>,
    /// The user's date in their own time zone, for the home currency's `date_updated`.
    pub today: NaiveDate,
}

#[derive(Debug)]
pub enum InitialiseAsCentralServerError {
    AlreadyInitialised,
    NotSupportedOnAndroid,
    StoreNameRequired,
    AdminUsernameRequired,
    AdminPasswordRequired,
    HomeCurrencyCodeInvalid,
    AdminUserCreationFailed(CreateUserAccountError),
    FailedToGetHardwareId(String),
    DatabaseError(RepositoryError),
}

pub trait StandaloneCentralServiceTrait: Sync + Send {
    fn initialise(
        &self,
        service_provider: &ServiceProvider,
        input: InitialiseAsCentralServerInput,
    ) -> Result<(), InitialiseAsCentralServerError>;
}

pub struct StandaloneCentralService;
impl StandaloneCentralServiceTrait for StandaloneCentralService {
    fn initialise(
        &self,
        service_provider: &ServiceProvider,
        input: InitialiseAsCentralServerInput,
    ) -> Result<(), InitialiseAsCentralServerError> {
        let ctx = service_provider.basic_context()?;
        let store_name = input.store_name.trim().to_string();
        let admin_username = input.admin_username.trim().to_string();
        let admin_password = input.admin_password;
        let today = input.today;
        validate_initialise(&ctx, &store_name, &admin_username, &admin_password)?;
        let home_currency_code = parse_home_currency_code(input.home_currency_code.as_deref())?;

        let hardware_id = service_provider
            .app_data_service
            .get_hardware_id()
            .map_err(|e| InitialiseAsCentralServerError::FailedToGetHardwareId(e.to_string()))?;

        ctx.connection
            .transaction_sync(|con| -> Result<(), InitialiseAsCentralServerError> {
                let kv = KeyValueStoreRepository::new(con);
                kv.set_bool(KeyType::IsStandaloneCentral, Some(true))?;
                kv.set_i32(
                    KeyType::SettingsSyncSiteId,
                    Some(STANDALONE_CENTRAL_SITE_ID),
                )?;
                kv.set_i32(
                    KeyType::SettingsSyncCentralServerSiteId,
                    Some(STANDALONE_CENTRAL_SITE_ID),
                )?;

                SiteRowRepository::new(con).upsert(&SiteRow {
                    id: STANDALONE_CENTRAL_SITE_ID,
                    code: CENTRAL_CONFIG_CODE.to_string(),
                    name: store_name.clone(),
                    hardware_id: (!hardware_id.is_empty()).then(|| hardware_id.clone()),
                    ..Default::default()
                })?;

                let name_id = uuid();
                NameRowRepository::new(con).upsert_one(&NameRow {
                    id: name_id.clone(),
                    name: store_name.clone(),
                    code: CENTRAL_CONFIG_CODE.to_string(),
                    r#type: NameRowType::Store,
                    is_customer: false,
                    is_supplier: false,
                    created_datetime: Some(Utc::now().naive_utc()),
                    ..Default::default()
                })?;

                let store_id = uuid();
                StoreRowRepository::new(con).upsert_one(&StoreRow {
                    id: store_id.clone(),
                    code: CENTRAL_CONFIG_CODE.to_string(),
                    site_id: STANDALONE_CENTRAL_SITE_ID,
                    name_id: name_id.clone(),
                    created_date: Some(Utc::now().naive_utc().date()),
                    ..Default::default()
                })?;

                NameStoreJoinRepository::new(con).upsert_one(&NameStoreJoinRow {
                    id: uuid(),
                    store_id: store_id.clone(),
                    name_id: name_id.clone(),
                    name_is_customer: false,
                    name_is_supplier: false,
                    visible: true,
                })?;

                let user_service = UserAccountService::new(con);
                let admin = user_service.create_user(CreateUserAccount {
                    username: admin_username.clone(),
                    password: admin_password,
                    email: None,
                })?;
                // So import can't remove or change the server's only way in.
                kv.set_string(
                    KeyType::StandaloneCentralAdminUserId,
                    Some(admin.id.clone()),
                )?;

                UserStoreJoinRowRepository::new(con).upsert_one(&UserStoreJoinRow {
                    id: uuid(),
                    user_id: admin.id.clone(),
                    store_id: store_id.clone(),
                    is_default: true,
                })?;

                let perm_repo = UserPermissionRowRepository::new(con);
                for permission in PermissionType::known_iter() {
                    perm_repo.upsert_one(&UserPermissionRow {
                        id: uuid(),
                        user_id: admin.id.clone(),
                        store_id: Some(store_id.clone()),
                        permission,
                        context_id: None,
                    })?;
                }

                seed_standalone_central_records(con, Some(&home_currency_code), today)?;

                Ok(())
            })
            .map_err(|error| error.to_inner_error())?;

        CentralServerConfig::set_standalone_central();

        Ok(())
    }
}

/// Adds the home currency and system names a new datafile has, where missing.
/// `home_currency_code` is read only when a currency is created, and `today` is its
/// `date_updated`.
pub fn seed_standalone_central_records(
    con: &StorageConnection,
    home_currency_code: Option<&str>,
    today: NaiveDate,
) -> Result<(), RepositoryError> {
    let now = Utc::now().naive_utc();

    // Empty table only, so imported currencies are left alone.
    if CurrencyRepository::new(con).count(None)? == 0 {
        upsert_currency_unchecked(
            con,
            &CurrencyRow {
                id: uuid(),
                rate: 1.0,
                code: configured_home_currency_code(home_currency_code),
                is_home_currency: true,
                date_updated: None,
                is_active: true,
            },
            today,
        )?;
    }

    let name_repo = NameRowRepository::new(con);
    for (code, name, r#type) in [
        (
            INVENTORY_ADJUSTMENT_NAME_CODE,
            "Inventory adjustments",
            NameRowType::Invad,
        ),
        (BUILD_NAME_CODE, BUILD_NAME_CODE, NameRowType::Build),
        (REPACK_NAME_CODE, REPACK_NAME_CODE, NameRowType::Repack),
    ] {
        if name_repo.find_one_by_code(code)?.is_none() {
            name_repo.upsert_one(&NameRow {
                id: uuid(),
                name: name.to_string(),
                code: code.to_string(),
                r#type,
                is_customer: false,
                is_supplier: false,
                created_datetime: Some(now),
                ..Default::default()
            })?;
        }
    }

    Ok(())
}

/// The given code, or USD when it's unset or invalid.
fn configured_home_currency_code(setting: Option<&str>) -> String {
    parse_home_currency_code(setting).unwrap_or_else(|_| {
        log::error!("standalone_home_currency_code isn't three letters; using USD");
        DEFAULT_HOME_CURRENCY_CODE.to_string()
    })
}

/// Blank gives `DEFAULT_HOME_CURRENCY_CODE`; otherwise uppercased.
fn parse_home_currency_code(code: Option<&str>) -> Result<String, InitialiseAsCentralServerError> {
    let code = code.map(str::trim).unwrap_or_default().to_ascii_uppercase();
    if code.is_empty() {
        return Ok(DEFAULT_HOME_CURRENCY_CODE.to_string());
    }
    if !is_valid_currency_code(&code) {
        return Err(InitialiseAsCentralServerError::HomeCurrencyCodeInvalid);
    }
    Ok(code)
}

fn validate_initialise(
    ctx: &ServiceContext,
    store_name: &str,
    admin_username: &str,
    admin_password: &str,
) -> Result<(), InitialiseAsCentralServerError> {
    if cfg!(target_os = "android") {
        return Err(InitialiseAsCentralServerError::NotSupportedOnAndroid);
    }

    if store_name.is_empty() {
        return Err(InitialiseAsCentralServerError::StoreNameRequired);
    }

    if admin_username.is_empty() {
        return Err(InitialiseAsCentralServerError::AdminUsernameRequired);
    }

    if admin_password.is_empty() {
        return Err(InitialiseAsCentralServerError::AdminPasswordRequired);
    }

    if let Some(true) =
        KeyValueStoreRepository::new(&ctx.connection).get_bool(KeyType::IsStandaloneCentral)?
    {
        return Err(InitialiseAsCentralServerError::AlreadyInitialised);
    }

    Ok(())
}

impl From<RepositoryError> for InitialiseAsCentralServerError {
    fn from(error: RepositoryError) -> Self {
        InitialiseAsCentralServerError::DatabaseError(error)
    }
}

impl From<CreateUserAccountError> for InitialiseAsCentralServerError {
    fn from(error: CreateUserAccountError) -> Self {
        match error {
            CreateUserAccountError::DatabaseError(e) => {
                InitialiseAsCentralServerError::DatabaseError(e)
            }
            other => InitialiseAsCentralServerError::AdminUserCreationFailed(other),
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use crate::{
        invoice::{
            inventory_adjustment::add_new_stock_line::AddNewStockLine,
            outbound_shipment::insert::InsertOutboundShipment,
        },
        service_provider::ServiceProvider,
        user_account::UserAccountService,
    };
    use repository::{
        CurrencyRowRepository, EqualFilter, ItemRow, ItemRowRepository, ItemType,
        NameRowRepository, SiteRowRepository, StoreRowRepository, UserAccountRowRepository,
        UserPermissionFilter, UserPermissionRepository, mock::MockDataInserts, test_db::setup_all,
    };
    use util::{assert_matches, constants::SYSTEM_NAME_CODES};

    fn input() -> InitialiseAsCentralServerInput {
        InitialiseAsCentralServerInput {
            store_name: "Central Config".to_string(),
            admin_username: "admin".to_string(),
            admin_password: "pass".to_string(),
            home_currency_code: None,
            today: today(),
        }
    }

    /// The user's date, pinned so a run across midnight can't change it.
    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 11, 18).unwrap()
    }

    #[actix_rt::test]
    async fn standalone_error() {
        let (_, _, connection_manager, _) =
            setup_all("standalone_error", MockDataInserts::none()).await;
        let service_provider = ServiceProvider::new(connection_manager);
        let service = StandaloneCentralService;

        for store_name in ["", "   "] {
            let err = service
                .initialise(
                    &service_provider,
                    InitialiseAsCentralServerInput {
                        store_name: store_name.to_string(),
                        ..input()
                    },
                )
                .unwrap_err();
            assert_matches!(err, InitialiseAsCentralServerError::StoreNameRequired);
        }

        for username in ["", "   "] {
            let err = service
                .initialise(
                    &service_provider,
                    InitialiseAsCentralServerInput {
                        admin_username: username.to_string(),
                        ..input()
                    },
                )
                .unwrap_err();
            assert_matches!(err, InitialiseAsCentralServerError::AdminUsernameRequired);
        }

        let err = service
            .initialise(
                &service_provider,
                InitialiseAsCentralServerInput {
                    admin_password: String::new(),
                    ..input()
                },
            )
            .unwrap_err();
        assert_matches!(err, InitialiseAsCentralServerError::AdminPasswordRequired);

        // OMS-REG-LGN-03.33
        for code in ["Dollar", "US$", "U5D", "US"] {
            let err = service
                .initialise(
                    &service_provider,
                    InitialiseAsCentralServerInput {
                        home_currency_code: Some(code.to_string()),
                        ..input()
                    },
                )
                .unwrap_err();
            assert_matches!(err, InitialiseAsCentralServerError::HomeCurrencyCodeInvalid);
        }

        service.initialise(&service_provider, input()).unwrap();
        let err = service
            .initialise(
                &service_provider,
                InitialiseAsCentralServerInput {
                    admin_username: "admin2".to_string(),
                    ..input()
                },
            )
            .unwrap_err();
        assert_matches!(err, InitialiseAsCentralServerError::AlreadyInitialised);
    }

    #[actix_rt::test]
    async fn standalone_central_success() {
        let (_, connection, connection_manager, _) =
            setup_all("standalone_central_success", MockDataInserts::none()).await;
        let service_provider = ServiceProvider::new(connection_manager);
        service_provider
            .app_data_service
            .set_hardware_id("hw-id".to_string())
            .unwrap();

        // OMS-REG-LGN-03.32: blank gives USD.
        StandaloneCentralService
            .initialise(
                &service_provider,
                InitialiseAsCentralServerInput {
                    home_currency_code: Some("  ".to_string()),
                    ..input()
                },
            )
            .unwrap();

        let kv = KeyValueStoreRepository::new(&connection);
        assert_eq!(
            kv.get_bool(KeyType::IsStandaloneCentral).unwrap(),
            Some(true)
        );
        assert_eq!(
            kv.get_i32(KeyType::SettingsSyncSiteId).unwrap(),
            Some(STANDALONE_CENTRAL_SITE_ID)
        );
        assert_eq!(
            kv.get_i32(KeyType::SettingsSyncCentralServerSiteId)
                .unwrap(),
            Some(STANDALONE_CENTRAL_SITE_ID)
        );

        let site = SiteRowRepository::new(&connection)
            .find_one_by_id(STANDALONE_CENTRAL_SITE_ID)
            .unwrap()
            .unwrap();
        assert_eq!(site.name, "Central Config");
        assert_eq!(site.hardware_id.as_deref(), Some("hw-id"));

        let name = NameRowRepository::new(&connection)
            .find_one_by_code("CENTRAL_CONFIG")
            .unwrap()
            .unwrap();
        assert_eq!(name.name, "Central Config");
        let store = StoreRowRepository::new(&connection)
            .find_one_by_name_id(&name.id)
            .unwrap()
            .unwrap();
        assert_eq!(store.site_id, STANDALONE_CENTRAL_SITE_ID);

        let admin = UserAccountRowRepository::new(&connection)
            .find_one_by_user_name("admin")
            .unwrap()
            .unwrap();
        UserAccountService::new(&connection)
            .verify_password("admin", "pass")
            .unwrap();
        assert_eq!(
            kv.get_string(KeyType::StandaloneCentralAdminUserId)
                .unwrap(),
            Some(admin.id.clone())
        );

        let permissions = UserPermissionRepository::new(&connection)
            .query_by_filter(
                UserPermissionFilter::new().user_id(EqualFilter::equal_to(admin.id.clone())),
            )
            .unwrap();
        let expected = PermissionType::known_iter().count();
        assert_eq!(permissions.len(), expected);
        assert!(
            permissions
                .iter()
                .all(|p| p.store_id.as_deref() == Some(store.id.as_str()))
        );

        let currencies = CurrencyRowRepository::new(&connection).find_all().unwrap();
        assert_eq!(currencies.len(), 1);
        let home = &currencies[0];
        assert_eq!(home.code, "USD");
        assert!(home.is_home_currency && home.is_active);
        assert_eq!(home.rate, 1.0);

        let name_repo = NameRowRepository::new(&connection);
        // Legacy mSupply's names for a new datafile.
        for (code, display, r#type) in [
            ("invad", "Inventory adjustments", NameRowType::Invad),
            ("build", "build", NameRowType::Build),
            ("repack", "repack", NameRowType::Repack),
        ] {
            let name = name_repo.find_one_by_code(code).unwrap().unwrap();
            assert_eq!((name.name.as_str(), name.r#type), (display, r#type));
        }
    }

    #[actix_rt::test]
    async fn new_standalone_central_can_take_in_stock_and_ship() {
        let (_, connection, connection_manager, _) = setup_all(
            "new_standalone_central_can_take_in_stock_and_ship",
            MockDataInserts::none(),
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        // OMS-REG-LGN-03.32
        StandaloneCentralService
            .initialise(
                &service_provider,
                InitialiseAsCentralServerInput {
                    home_currency_code: Some(" lak ".to_string()),
                    ..input()
                },
            )
            .unwrap();
        let currencies = CurrencyRowRepository::new(&connection).find_all().unwrap();
        assert_eq!(currencies.len(), 1);
        assert_eq!(currencies[0].code, "LAK");
        assert!(currencies[0].is_home_currency);
        assert_eq!(currencies[0].date_updated, Some(today()));

        let name = NameRowRepository::new(&connection)
            .find_one_by_code("CENTRAL_CONFIG")
            .unwrap()
            .unwrap();
        let store = StoreRowRepository::new(&connection)
            .find_one_by_name_id(&name.id)
            .unwrap()
            .unwrap();
        let admin = UserAccountRowRepository::new(&connection)
            .find_one_by_user_name("admin")
            .unwrap()
            .unwrap();
        let ctx = service_provider
            .context(store.id.clone(), admin.id.clone())
            .unwrap();

        ItemRowRepository::new(&connection)
            .upsert_one(&ItemRow {
                id: "item".to_string(),
                name: "Item".to_string(),
                code: "item".to_string(),
                r#type: ItemType::Stock,
                ..Default::default()
            })
            .unwrap();
        service_provider
            .invoice_service
            .add_new_stock_line(
                &ctx,
                AddNewStockLine {
                    stock_line_id: "stock_line".to_string(),
                    item_id: "item".to_string(),
                    number_of_packs: 10.0,
                    pack_size: 1.0,
                    ..Default::default()
                },
            )
            .unwrap();

        NameRowRepository::new(&connection)
            .upsert_one(&NameRow {
                id: "customer".to_string(),
                name: "Customer".to_string(),
                code: "customer".to_string(),
                r#type: NameRowType::Facility,
                is_customer: true,
                ..Default::default()
            })
            .unwrap();
        NameStoreJoinRepository::new(&connection)
            .upsert_one(&NameStoreJoinRow {
                id: "customer_join".to_string(),
                store_id: store.id.clone(),
                name_id: "customer".to_string(),
                name_is_customer: true,
                name_is_supplier: false,
                visible: true,
            })
            .unwrap();
        service_provider
            .invoice_service
            .insert_outbound_shipment(
                &ctx,
                InsertOutboundShipment {
                    id: "outbound".to_string(),
                    other_party_id: "customer".to_string(),
                    on_hold: None,
                    comment: None,
                    their_reference: None,
                    colour: None,
                },
            )
            .unwrap();
    }

    #[test]
    fn the_repair_uses_the_configured_code_or_usd() {
        assert_eq!(configured_home_currency_code(None), "USD");
        assert_eq!(configured_home_currency_code(Some(" ")), "USD");
        assert_eq!(configured_home_currency_code(Some(" lak ")), "LAK");
        assert_eq!(configured_home_currency_code(Some("Dollar")), "USD");
    }

    #[actix_rt::test]
    async fn seed_creates_the_given_home_currency_when_there_is_none() {
        let (_, connection, _, _) = setup_all(
            "seed_creates_the_given_home_currency",
            MockDataInserts::none(),
        )
        .await;

        seed_standalone_central_records(&connection, Some("LAK"), today()).unwrap();

        let currencies = CurrencyRowRepository::new(&connection).find_all().unwrap();
        assert_eq!(currencies.len(), 1);
        let home = &currencies[0];
        assert_eq!(
            (
                home.code.as_str(),
                home.rate,
                home.is_home_currency,
                home.is_active
            ),
            ("LAK", 1.0, true, true)
        );
        assert_eq!(home.date_updated, Some(today()));
    }

    #[actix_rt::test]
    async fn seed_adds_only_what_is_missing() {
        let (_, connection, _, _) =
            setup_all("seed_adds_only_what_is_missing", MockDataInserts::none()).await;
        let imported = CurrencyRow {
            id: "nzd".to_string(),
            rate: 1.0,
            code: "NZD".to_string(),
            is_home_currency: true,
            date_updated: None,
            is_active: true,
        };
        CurrencyRowRepository::new(&connection)
            .upsert_one(&imported)
            .unwrap();
        let existing_invad = NameRow {
            id: "existing_invad".to_string(),
            name: "Stock adjustments".to_string(),
            code: "invad".to_string(),
            r#type: NameRowType::Invad,
            ..Default::default()
        };
        NameRowRepository::new(&connection)
            .upsert_one(&existing_invad)
            .unwrap();

        // A currency exists, so the bad code is never read.
        seed_standalone_central_records(&connection, Some("Dollar"), today()).unwrap();
        // A second start changes nothing.
        seed_standalone_central_records(&connection, Some("USD"), today()).unwrap();

        assert_eq!(
            CurrencyRowRepository::new(&connection).find_all().unwrap(),
            vec![imported]
        );
        let name_repo = NameRowRepository::new(&connection);
        assert_eq!(
            name_repo.find_by_trimmed_code("invad").unwrap(),
            vec![existing_invad]
        );
        // Catches a system name missing from the seed.
        for code in SYSTEM_NAME_CODES {
            assert_eq!(
                name_repo.find_by_trimmed_code(code).unwrap().len(),
                1,
                "{code}"
            );
        }
    }
}
