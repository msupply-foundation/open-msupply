//! Uploading a supplier's returned quote template: the supplier's quotes read from the
//! spreadsheet they filled in (spec/procurement/sourcing/rules.md, "Loading quotes").
//!
//! `POST /tender_returned_quote_template/{store_id}/{tender_supplier_id}` takes the file as the
//! multipart field `file`, `reason` when it replaces the supplier's quotes, and
//! `quotesLoadedDatetime`, the check's own, when the check found the supplier's quotes loaded.
//! `?dryRun=true` checks the file and keeps nothing: it returns what would load and each row
//! that can't. Without it the quotes are loaded, the file is kept among the supplier's returned
//! quote templates, and the check is returned with the new quotes' ids. A load is refused with
//! `QUOTES_CHANGED_SINCE_CHECK` when the supplier's quotes were loaded after its check.

use actix_multipart::form::{MultipartForm, tempfile::TempFile, text::Text};
use actix_web::{
    Error, HttpRequest, HttpResponse, ResponseError,
    http::StatusCode,
    post,
    web::{self, Data},
};
use chrono::NaiveDateTime;
use serde::{Deserialize, Serialize};
use serde_json::json;
use service::{
    auth::{AuthDeniedKind, AuthError, Resource},
    auth_data::AuthData,
    service_provider::{ServiceContext, ServiceProvider},
    settings::Settings,
    static_files::{StaticFileCategory, StaticFileService},
    tender::today_in_time_zone,
    tender_document::{
        StoredTenderDocumentFile, TENDER_DOCUMENT_TABLE_NAME, UploadTenderDocumentError,
    },
    tender_quote::{
        LoadTenderQuotesError, LoadTenderQuotesInput, TenderQuotesFile, TenderQuotesFileCheck,
    },
    usize_to_i32,
};
use util::{sanitize_filename, timezone::offset_to_timezone};

use crate::{
    authentication::validate_store_resource_access, static_files::MAX_SYNC_FILE_SIZE_BYTES,
};

pub fn config(cfg: &mut web::ServiceConfig) {
    cfg.service(upload_returned_quote_template);
}

#[derive(Debug, MultipartForm)]
struct ReturnedQuoteTemplateForm {
    file: TempFile,
    /// Why the supplier's quotes are replaced, when it has some.
    reason: Option<Text<String>>,
    /// The check's `quotesLoadedDatetime`, as the check returned it: absent when the check found
    /// no quotes loaded.
    #[multipart(rename = "quotesLoadedDatetime")]
    quotes_loaded_datetime: Option<Text<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReturnedQuoteTemplateQuery {
    /// Check the file and keep nothing.
    dry_run: Option<bool>,
    /// The client's offset from UTC, in hours, that today's date responded is counted in: the
    /// server's own when none is given.
    timezone_offset: Option<i32>,
}

/// What a load returns: the check, with the new quotes' ids and the tender's status after it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadedQuotesResponse {
    #[serde(flatten)]
    check: TenderQuotesFileCheck,
    quote_ids: Vec<String>,
    tender_status: String,
}

/// Checks or loads the invited supplier's returned quote template, for a user who can create
/// and edit tenders and view suppliers' quotes in the tender's store. Loading over the
/// supplier's quotes replaces them, which takes a reason and also needs "change suppliers'
/// quotes".
#[post("/{store_id}/{tender_supplier_id}")]
async fn upload_returned_quote_template(
    MultipartForm(form): MultipartForm<ReturnedQuoteTemplateForm>,
    query: web::Query<ReturnedQuoteTemplateQuery>,
    path: web::Path<(String, String)>,
    settings: Data<Settings>,
    service_provider: Data<ServiceProvider>,
    request: HttpRequest,
    auth_data: Data<AuthData>,
) -> Result<HttpResponse, Error> {
    let (store_id, tender_supplier_id) = path.into_inner();
    let ReturnedQuoteTemplateQuery {
        dry_run,
        timezone_offset,
    } = query.into_inner();
    let ReturnedQuoteTemplateForm {
        file,
        reason,
        quotes_loaded_datetime,
    } = form;
    let reason = reason
        .map(|reason| reason.into_inner())
        .filter(|reason| !reason.trim().is_empty());
    let validate = |resource: Resource| {
        validate_store_resource_access(&request, &service_provider, &auth_data, resource, &store_id)
            .map(|user| user.user_id)
            .map_err(auth_error_response)
    };
    let mut user_id = String::new();
    for resource in [Resource::MutateTender, Resource::QueryTenderQuote] {
        user_id = validate(resource)?;
    }

    let time_zone = offset_to_timezone(&timezone_offset)
        .ok_or_else(|| error_response(StatusCode::BAD_REQUEST, "INVALID_TIMEZONE_OFFSET"))?;
    let checked_quotes_loaded_datetime = quotes_loaded_datetime
        .map(|datetime| datetime.into_inner())
        .filter(|datetime| !datetime.trim().is_empty())
        .map(|datetime| datetime.parse::<NaiveDateTime>())
        .transpose()
        .map_err(|_| error_response(StatusCode::BAD_REQUEST, "INVALID_QUOTES_LOADED_DATETIME"))?;
    if file.size > MAX_SYNC_FILE_SIZE_BYTES {
        return Err(error_response(StatusCode::PAYLOAD_TOO_LARGE, "FILE_TOO_LARGE").into());
    }

    let (quotes_file, prepared) = blocking({
        let service_provider = service_provider.clone();
        let store_id = store_id.clone();
        let user_id = user_id.clone();
        let path = file.file.path().to_path_buf();
        let file_name = sanitize_filename(file.file_name.clone().unwrap_or_default());
        move || {
            let bytes = std::fs::read(path).map_err(|error| {
                log::error!("Error reading a returned quote template: {error}");
                internal_error()
            })?;
            let quotes_file = TenderQuotesFile {
                tender_supplier_id,
                file_name,
                bytes,
            };
            let context = service_context(&service_provider, &store_id, user_id)?;
            let prepared = service_provider
                .tender_quote_service
                .prepare_tender_quotes_load(&context, &store_id, &quotes_file)
                .map_err(load_error_response)?;
            Ok((quotes_file, prepared))
        }
    })
    .await?;
    if dry_run == Some(true) {
        return Ok(HttpResponse::Ok().json(prepared.check));
    }
    // Loading over the supplier's quotes replaces them.
    if prepared.check.replaced_quote_count > 0 || reason.is_some() {
        validate(Resource::MutateTenderQuote)?;
    }

    let input = LoadInput {
        file,
        quotes_file,
        reason,
        checked_quotes_loaded_datetime,
        document_id: prepared.document_id,
        today: today_in_time_zone(&time_zone),
    };
    let loaded = blocking(move || {
        let context = service_context(&service_provider, &store_id, user_id)?;
        load(&context, &service_provider, &settings, &store_id, input)
    })
    .await?;
    Ok(HttpResponse::Ok().json(loaded))
}

/// Runs `work` on the blocking thread pool: reading the file, checking it and loading its quotes
/// hold a thread until they finish, which mustn't be one of the server's async workers.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, Refusal> + Send + 'static,
) -> Result<T, Refusal> {
    web::block(work).await.map_err(|error| {
        log::error!("Error running a returned quote template upload: {error}");
        internal_error()
    })?
}

fn service_context(
    service_provider: &ServiceProvider,
    store_id: &str,
    user_id: String,
) -> Result<ServiceContext, Refusal> {
    service_provider
        .context(store_id.to_string(), user_id)
        .map_err(|error| {
            log::error!("Error loading quotes: {error}");
            internal_error()
        })
}

struct LoadInput {
    file: TempFile,
    quotes_file: TenderQuotesFile,
    reason: Option<String>,
    checked_quotes_loaded_datetime: Option<NaiveDateTime>,
    document_id: String,
    today: chrono::NaiveDate,
}

/// Stores the file under its returned quote template document, then loads the quotes. A file
/// whose quotes can't be loaded is deleted again.
fn load(
    context: &ServiceContext,
    service_provider: &ServiceProvider,
    settings: &Settings,
    store_id: &str,
    input: LoadInput,
) -> Result<LoadedQuotesResponse, Refusal> {
    let LoadInput {
        file,
        quotes_file,
        reason,
        checked_quotes_loaded_datetime,
        document_id,
        today,
    } = input;
    let total_bytes = usize_to_i32(file.size);
    let mime_type = file.content_type.as_ref().map(|mime| mime.to_string());
    let stored = StaticFileService::new(&settings.server.base_dir)
        .and_then(|files| {
            files.move_temp_file(
                &file,
                &StaticFileCategory::SyncFile(
                    TENDER_DOCUMENT_TABLE_NAME.to_string(),
                    document_id.clone(),
                ),
                None,
            )
        })
        .map_err(|error| {
            log::error!("Error storing a returned quote template: {error:#}");
            internal_error()
        })?;

    let loaded = service_provider.tender_quote_service.load_tender_quotes(
        context,
        store_id,
        LoadTenderQuotesInput {
            file: quotes_file,
            reason,
            checked_quotes_loaded_datetime,
            document_id,
            stored_file: StoredTenderDocumentFile {
                id: stored.id.clone(),
                total_bytes,
                mime_type,
            },
        },
        today,
    );
    match loaded {
        Ok(loaded) => Ok(LoadedQuotesResponse {
            check: loaded.check,
            quote_ids: loaded.quote_ids,
            tender_status: loaded.tender.status.as_ref().to_string(),
        }),
        Err(error) => {
            if let Err(remove_error) = std::fs::remove_file(&stored.path) {
                log::error!("Error removing an unloaded quote template file: {remove_error}");
            }
            Err(load_error_response(error))
        }
    }
}

/// A rejection's JSON: `{ "error": CODE }`, with the refused rows when no row can be loaded.
fn load_error_response(error: LoadTenderQuotesError) -> Refusal {
    use LoadTenderQuotesError as E;
    match error {
        E::TenderSupplierDoesNotExist | E::NotThisStoreTender => {
            error_response(StatusCode::NOT_FOUND, "TENDER_SUPPLIER_NOT_FOUND")
        }
        E::TenderNotAdvertised => error_response(StatusCode::BAD_REQUEST, "TENDER_NOT_ADVERTISED"),
        E::ResponseDeadlineNotPassed => {
            error_response(StatusCode::BAD_REQUEST, "RESPONSE_DEADLINE_NOT_PASSED")
        }
        E::TenderIsFinalised => error_response(StatusCode::BAD_REQUEST, "TENDER_IS_FINALISED"),
        E::FileNameRequired => error_response(StatusCode::BAD_REQUEST, "FILE_NAME_REQUIRED"),
        E::FileUnreadable(reason) => {
            log::info!("A returned quote template couldn't be read: {reason}");
            error_response(StatusCode::BAD_REQUEST, "FILE_UNREADABLE")
        }
        E::NotAQuoteTemplate => error_response(StatusCode::BAD_REQUEST, "NOT_A_QUOTE_TEMPLATE"),
        E::TemplateOfAnotherTender => {
            error_response(StatusCode::BAD_REQUEST, "TEMPLATE_OF_ANOTHER_TENDER")
        }
        E::TemplateOfAnotherSupplier => {
            error_response(StatusCode::BAD_REQUEST, "TEMPLATE_OF_ANOTHER_SUPPLIER")
        }
        E::TemplateLayoutChanged => {
            error_response(StatusCode::BAD_REQUEST, "TEMPLATE_LAYOUT_CHANGED")
        }
        E::NoLoadableRows(refused_rows) => Refusal {
            status: StatusCode::BAD_REQUEST,
            code: "NO_LOADABLE_ROWS",
            body: json!({ "error": "NO_LOADABLE_ROWS", "refusedRows": refused_rows }),
        },
        E::QuotesAlreadyEvaluated => {
            error_response(StatusCode::BAD_REQUEST, "QUOTES_ALREADY_EVALUATED")
        }
        E::QuotesDownloadedFromHsh => {
            error_response(StatusCode::BAD_REQUEST, "QUOTES_DOWNLOADED_FROM_HSH")
        }
        E::TenderAdvertisedThroughHsh => {
            error_response(StatusCode::BAD_REQUEST, "TENDER_ADVERTISED_THROUGH_HSH")
        }
        E::ReplaceReasonRequired => {
            error_response(StatusCode::BAD_REQUEST, "REPLACE_REASON_REQUIRED")
        }
        // A first load's check names a new returned quote template, which is refused when
        // another first load for the supplier has started one since: quotes were loaded since
        // the check.
        E::QuotesChangedSinceCheck
        | E::ReturnedQuoteTemplate(UploadTenderDocumentError::DocumentDoesNotMatchUpload) => {
            error_response(StatusCode::BAD_REQUEST, "QUOTES_CHANGED_SINCE_CHECK")
        }
        E::ReturnedQuoteTemplate(error) => {
            log::error!("Error keeping a returned quote template: {error:?}");
            internal_error()
        }
        E::DatabaseError(error) => {
            log::error!("Error loading quotes: {error:?}");
            internal_error()
        }
    }
}

/// A refused request: its status, and its JSON body naming the refusal's code. Unlike
/// [`Error`], it can be returned from the blocking thread pool.
#[derive(Debug)]
struct Refusal {
    status: StatusCode,
    code: &'static str,
    body: serde_json::Value,
}

impl std::fmt::Display for Refusal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.code)
    }
}

impl ResponseError for Refusal {
    fn status_code(&self) -> StatusCode {
        self.status
    }

    fn error_response(&self) -> HttpResponse {
        HttpResponse::build(self.status).json(&self.body)
    }
}

fn error_response(status: StatusCode, code: &'static str) -> Refusal {
    Refusal {
        status,
        code,
        body: json!({ "error": code }),
    }
}

fn internal_error() -> Refusal {
    error_response(StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR")
}

fn auth_error_response(error: AuthError) -> Refusal {
    match error {
        AuthError::Denied(AuthDeniedKind::NotAuthenticated(_)) => {
            error_response(StatusCode::UNAUTHORIZED, "NOT_AUTHENTICATED")
        }
        AuthError::Denied(kind) => {
            log::info!("Returned quote template upload denied: {kind:?}");
            error_response(StatusCode::FORBIDDEN, "FORBIDDEN")
        }
        AuthError::InternalError(error) => {
            log::error!("Error checking returned quote template permissions: {error}");
            internal_error()
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use actix_web::{App, cookie::Cookie, test};
    use repository::{
        EqualFilter, PermissionType, StorageConnection, TenderLineRow, TenderLineRowRepository,
        TenderQuoteFilter, TenderQuoteRepository, TenderRow, TenderRowRepository, TenderStatus,
        TenderSupplierRow, TenderSupplierRowRepository, UserAccountRow, UserPermissionRow,
        mock::{
            MockData, MockDataInserts, mock_item_a, mock_name_a, mock_name_b, mock_store_a,
            mock_store_b,
        },
        test_db::setup_all_with_data,
    };
    use serde_json::Value;
    use service::{
        session_store::SessionStore,
        tender_quote::quote_template::layout::{
            FIRST_LINE_ROW, HEADING_ROW, QuoteTemplateColumn, SUPPLIER_ID_ROW, TENDER_ID_ROW,
            TOP_BLOCK_LABEL_COLUMN, TOP_BLOCK_VALUE_COLUMN,
        },
    };
    use std::sync::{Arc, RwLock};

    const COOKIE_SUFFIX: &str = "test";
    const TENDER: &str = "tender";
    const SUPPLIER: &str = "supplier";
    const OTHER_SUPPLIER: &str = "other_supplier";
    const LINE: &str = "line";

    struct Harness {
        connection: StorageConnection,
        service_provider: Data<ServiceProvider>,
        settings: Settings,
        auth_data: Data<AuthData>,
        base_dir: tempfile::TempDir,
    }

    impl Harness {
        fn session(&self, user_id: &str) -> Cookie<'static> {
            let token = self
                .auth_data
                .session_store
                .write()
                .unwrap()
                .create(user_id);
            Cookie::new(format!("session_{COOKIE_SUFFIX}"), token)
        }

        fn quote_count(&self) -> usize {
            TenderQuoteRepository::new(&self.connection)
                .query_by_filter(
                    TenderQuoteFilter::new()
                        .tender_supplier_id(EqualFilter::equal_to(SUPPLIER.to_string())),
                )
                .unwrap()
                .len()
        }

        /// The files stored under the server's base directory.
        fn stored_files(&self) -> usize {
            fn count(path: &std::path::Path) -> usize {
                std::fs::read_dir(path)
                    .map(|entries| {
                        entries
                            .flatten()
                            .map(|entry| {
                                let path = entry.path();
                                if path.is_dir() { count(&path) } else { 1 }
                            })
                            .sum()
                    })
                    .unwrap_or(0)
            }
            count(self.base_dir.path())
        }
    }

    fn grants(
        user_id: &str,
        store_id: &str,
        permissions: &[PermissionType],
    ) -> Vec<UserPermissionRow> {
        permissions
            .iter()
            .map(|permission| UserPermissionRow {
                id: format!("{user_id}_{store_id}_{permission:?}"),
                user_id: user_id.to_string(),
                store_id: Some(store_id.to_string()),
                permission: permission.clone(),
                context_id: None,
            })
            .collect()
    }

    /// Settings for the route: only `server.base_dir` is read.
    fn test_settings() -> Settings {
        service::settings::test_settings(
            repository::database_settings::DatabaseSettings {
                username: String::new(),
                password: String::new(),
                port: 0,
                host: String::new(),
                database_name: "test".to_string(),
                database_path: None,
                connection_pool_max_connections: None,
                connection_pool_min_idle: None,
                connection_pool_timeout_seconds: None,
                init_sql: None,
            },
            None,
        )
    }

    /// An advertised tender in store A with one line and two invited suppliers, and users with
    /// different tender permissions.
    async fn harness(db_name: &str) -> Harness {
        use PermissionType::*;
        let store_a = mock_store_a().id;
        let loads = [StoreAccess, TenderQuery, TenderMutate, TenderQuoteQuery];
        let users = [
            "loader",
            "changer",
            "no_quotes",
            "blind_changer",
            "viewer",
            "elsewhere",
        ];
        let permissions = [
            grants("loader", &store_a, &loads),
            grants(
                "changer",
                &store_a,
                &[&loads[..], &[TenderQuoteMutate]].concat(),
            ),
            grants(
                "no_quotes",
                &store_a,
                &[StoreAccess, TenderQuery, TenderMutate],
            ),
            grants(
                "blind_changer",
                &store_a,
                &[StoreAccess, TenderQuery, TenderMutate, TenderQuoteMutate],
            ),
            grants(
                "viewer",
                &store_a,
                &[StoreAccess, TenderQuery, TenderQuoteQuery],
            ),
            grants(
                "elsewhere",
                &mock_store_b().id,
                &[&loads[..], &[TenderQuoteMutate]].concat(),
            ),
        ]
        .concat();
        let (_, connection, connection_manager, _) = setup_all_with_data(
            db_name,
            MockDataInserts::all(),
            MockData {
                user_accounts: users
                    .iter()
                    .map(|id| UserAccountRow {
                        id: id.to_string(),
                        username: id.to_string(),
                        ..Default::default()
                    })
                    .collect(),
                user_permissions: permissions,
                ..Default::default()
            },
        )
        .await;

        TenderRowRepository::new(&connection)
            .upsert_one(&TenderRow {
                id: TENDER.to_string(),
                store_id: store_a,
                tender_number: 7,
                status: TenderStatus::Advertised,
                created_by: "loader".to_string(),
                ..Default::default()
            })
            .unwrap();
        let suppliers = TenderSupplierRowRepository::new(&connection);
        for (id, name) in [
            (SUPPLIER, mock_name_a().id),
            (OTHER_SUPPLIER, mock_name_b().id),
        ] {
            suppliers
                .upsert_one(&TenderSupplierRow {
                    id: id.to_string(),
                    tender_id: TENDER.to_string(),
                    supplier_name_id: name,
                    ..Default::default()
                })
                .unwrap();
        }
        TenderLineRowRepository::new(&connection)
            .upsert_one(&TenderLineRow {
                id: LINE.to_string(),
                tender_id: TENDER.to_string(),
                line_number: 1,
                item_id: mock_item_a().id,
                ..Default::default()
            })
            .unwrap();

        let base_dir = tempfile::tempdir().unwrap();
        let mut settings = test_settings();
        settings.server.base_dir = base_dir.path().to_str().unwrap().to_string();
        Harness {
            connection,
            service_provider: Data::new(ServiceProvider::new(connection_manager)),
            settings,
            auth_data: Data::new(AuthData {
                session_store: Arc::new(RwLock::new(SessionStore::new())),
                cookie_suffix: COOKIE_SUFFIX.to_string(),
                no_ssl: true,
                debug_no_access_control: false,
            }),
            base_dir,
        }
    }

    /// The supplier's quote template saved as CSV with the line's quote filled in at `price`.
    fn returned_csv(tender_supplier_id: &str, price: &str) -> Vec<u8> {
        use QuoteTemplateColumn::*;
        let columns = SupplierComment.number() as usize;
        let mut rows = vec![vec![String::new(); columns]; FIRST_LINE_ROW as usize];
        let label = TOP_BLOCK_LABEL_COLUMN as usize - 1;
        let value = TOP_BLOCK_VALUE_COLUMN as usize - 1;
        rows[TENDER_ID_ROW as usize - 1][label] = "Tender ID :".to_string();
        rows[TENDER_ID_ROW as usize - 1][value] = TENDER.to_string();
        rows[SUPPLIER_ID_ROW as usize - 1][label] = "Supplier ID :".to_string();
        rows[SUPPLIER_ID_ROW as usize - 1][value] = tender_supplier_id.to_string();
        for column in QuoteTemplateColumn::all() {
            rows[HEADING_ROW as usize - 1][column.number() as usize - 1] =
                column.heading().to_string();
        }
        let line = &mut rows[FIRST_LINE_ROW as usize - 1];
        for (column, value) in [
            (LineId, LINE),
            (LineNumber, "1"),
            (OfferedNumberOfPacks, "10"),
            (OfferedPackSize, "20"),
            (PricePerPack, price),
            (Currency, "USD"),
            (ShelfLife, "24 months"),
            (DeliveryTime, "12 weeks"),
            (Manufacturer, "Maker Labs"),
            (DeliveryMethod, "Sea"),
        ] {
            line[column.number() as usize - 1] = value.to_string();
        }
        rows.iter()
            .map(|row| row.join(","))
            .collect::<Vec<_>>()
            .join("\r\n")
            .into_bytes()
    }

    fn multipart(
        file: &[u8],
        reason: Option<&str>,
        quotes_loaded_datetime: Option<&str>,
    ) -> (String, Vec<u8>) {
        let boundary = "returned-quote-template-boundary";
        let mut body = Vec::new();
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; \
                 filename=\"returned.csv\"\r\nContent-Type: text/csv\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(file);
        body.extend_from_slice(b"\r\n");
        for (name, value) in [
            ("reason", reason),
            ("quotesLoadedDatetime", quotes_loaded_datetime),
        ] {
            if let Some(value) = value {
                body.extend_from_slice(
                    format!(
                        "--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\
                         \r\n{value}\r\n"
                    )
                    .as_bytes(),
                );
            }
        }
        body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
        (format!("multipart/form-data; boundary={boundary}"), body)
    }

    #[actix_rt::test]
    async fn loading_a_returned_template_through_the_route() {
        let harness = harness("tender_returned_quote_template_route").await;
        let app = test::init_service(
            App::new()
                .app_data(harness.auth_data.clone())
                .app_data(Data::new(harness.settings.clone()))
                .app_data(harness.service_provider.clone())
                .configure(crate::tender_files::config),
        )
        .await;

        // A load sends back the `quotesLoadedDatetime` of the check it follows.
        let upload = async |user: Option<&str>,
                            store_id: &str,
                            dry_run: bool,
                            file: Vec<u8>,
                            reason: Option<&str>,
                            checked: Option<&str>| {
            let (content_type, body) = multipart(&file, reason, checked);
            let dry_run = if dry_run { "?dryRun=true" } else { "" };
            let mut request = test::TestRequest::post()
                .uri(&format!(
                    "/tender_returned_quote_template/{store_id}/{SUPPLIER}{dry_run}"
                ))
                .insert_header(("content-type", content_type))
                .set_payload(body);
            if let Some(user) = user {
                request = request.cookie(harness.session(user));
            }
            let response = test::call_service(&app, request.to_request()).await;
            let status = response.status();
            let body = test::read_body(response).await;
            let json: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            (status, json)
        };
        let store_a = mock_store_a().id;
        let file = || returned_csv(SUPPLIER, "4.5");

        // Loading needs "view suppliers' quotes" as well as "create and edit tenders", in the
        // tender's store, for the dry run and the load.
        // covers: OMS-REG-PRCM-SRC-07.28
        for dry_run in [true, false] {
            let (status, _) =
                upload(Some("no_quotes"), &store_a, dry_run, file(), None, None).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
            let (status, _) = upload(Some("viewer"), &store_a, dry_run, file(), None, None).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
            let (status, _) =
                upload(Some("elsewhere"), &store_a, dry_run, file(), None, None).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
        }
        let (status, _) = upload(None, &store_a, true, file(), None, None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        // Another store's tender isn't reached through a store the user can load in.
        let (status, json) = upload(
            Some("elsewhere"),
            &mock_store_b().id,
            true,
            file(),
            None,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(json["error"], "TENDER_SUPPLIER_NOT_FOUND");
        assert_eq!(harness.quote_count(), 0);

        // The dry run says what would load and keeps nothing.
        let (status, json) = upload(Some("loader"), &store_a, true, file(), None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(json["fileName"], "returned.csv");
        assert_eq!(json["quotes"].as_array().unwrap().len(), 1);
        assert_eq!(json["quotes"][0]["pricePerPack"], 4.5);
        assert_eq!(json["quotes"][0]["deliveryMethod"], "SEA");
        assert_eq!(json["refusedRows"], serde_json::json!([]));
        assert_eq!(json["replacedQuoteCount"], 0);
        assert_eq!(json["quotesLoadedDatetime"], Value::Null);
        assert_eq!(harness.quote_count(), 0);
        assert_eq!(harness.stored_files(), 0);

        // A file the service refuses is not kept.
        let (status, json) = upload(
            Some("loader"),
            &store_a,
            false,
            returned_csv(OTHER_SUPPLIER, "4.5"),
            None,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(json["error"], "TEMPLATE_OF_ANOTHER_SUPPLIER");
        assert_eq!(harness.stored_files(), 0);

        let (status, json) = upload(Some("loader"), &store_a, false, file(), None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(json["quoteIds"].as_array().unwrap().len(), 1);
        assert_eq!(json["tenderStatus"], "RESPONSES_RECEIVED");
        assert_eq!(harness.quote_count(), 1);
        assert_eq!(harness.stored_files(), 1);

        // Replacing also needs "change suppliers' quotes", and a reason.
        // covers: OMS-REG-PRCM-SRC-08.10
        let replacement = || returned_csv(SUPPLIER, "3.9");
        let (status, json) =
            upload(Some("loader"), &store_a, true, replacement(), None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(json["replacedQuoteCount"], 1);
        let checked = json["quotesLoadedDatetime"].as_str().unwrap().to_string();
        let checked = Some(checked.as_str());
        for reason in [None, Some("Corrected prices")] {
            let (status, _) = upload(
                Some("loader"),
                &store_a,
                false,
                replacement(),
                reason,
                checked,
            )
            .await;
            assert_eq!(status, StatusCode::FORBIDDEN);
        }
        // "Change suppliers' quotes" without "view suppliers' quotes" can't replace them.
        // covers: OMS-REG-PRCM-SRC-08.19
        for dry_run in [true, false] {
            let (status, _) = upload(
                Some("blind_changer"),
                &store_a,
                dry_run,
                replacement(),
                Some("Corrected prices"),
                checked,
            )
            .await;
            assert_eq!(status, StatusCode::FORBIDDEN);
        }
        let (status, json) = upload(
            Some("changer"),
            &store_a,
            false,
            replacement(),
            None,
            checked,
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(json["error"], "REPLACE_REASON_REQUIRED");
        assert_eq!(harness.stored_files(), 1);
        // A load whose check found no quotes loaded is refused once they are.
        // covers: OMS-REG-PRCM-SRC-07.29
        let (status, json) = upload(
            Some("changer"),
            &store_a,
            false,
            replacement(),
            Some("Corrected prices"),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(json["error"], "QUOTES_CHANGED_SINCE_CHECK");
        assert_eq!(harness.stored_files(), 1);
        let (status, json) = upload(
            Some("changer"),
            &store_a,
            false,
            replacement(),
            Some("Corrected prices"),
            checked,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(json["replacedQuoteCount"], 1);
        assert_eq!(harness.quote_count(), 1);
        assert_eq!(harness.stored_files(), 2);

        // A load whose check is older than the last load is refused, even with a reason, and
        // keeps nothing.
        // covers: OMS-REG-PRCM-SRC-07.29
        let (status, json) = upload(
            Some("changer"),
            &store_a,
            false,
            replacement(),
            Some("Corrected prices"),
            checked,
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(json["error"], "QUOTES_CHANGED_SINCE_CHECK");
        assert_eq!(harness.stored_files(), 2);
        let (status, json) = upload(
            Some("changer"),
            &store_a,
            false,
            replacement(),
            Some("Corrected prices"),
            Some("not a date"),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(json["error"], "INVALID_QUOTES_LOADED_DATETIME");

        // A file with no row that can be loaded says why each row can't.
        let (status, json) = upload(
            Some("changer"),
            &store_a,
            true,
            returned_csv(SUPPLIER, "0"),
            None,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(json["error"], "NO_LOADABLE_ROWS");
        assert_eq!(
            json["refusedRows"][0]["problems"][0],
            serde_json::json!({ "kind": "NOT_MORE_THAN_ZERO", "column": "PRICE_PER_PACK" })
        );
    }
}
