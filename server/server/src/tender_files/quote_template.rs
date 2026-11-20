//! Downloading a supplier's quote template: the tender's lines as a spreadsheet the supplier
//! fills in.

use actix_web::{
    Error, HttpRequest, HttpResponse,
    error::InternalError,
    get,
    http::StatusCode,
    http::header::{ContentDisposition, DispositionParam, DispositionType},
    web::{self, Data},
};
use serde::Deserialize;
use service::{
    auth::{AuthDeniedKind, AuthError, Resource},
    auth_data::AuthData,
    service_provider::ServiceProvider,
    tender_quote::{GenerateQuoteTemplateError, QuoteTemplateFile},
};

use crate::authentication::validate_store_resource;

/// `?timezone=`: the downloading user's IANA time zone, which the template's Respond by is
/// written in.
#[derive(Deserialize)]
struct QuoteTemplateQuery {
    timezone: Option<String>,
}

const XLSX_CONTENT_TYPE: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

pub fn config(cfg: &mut web::ServiceConfig) {
    cfg.service(download_generic_quote_template)
        .service(download_quote_template);
}

/// The tender's generic quote template, for any supplier, for a user who can view tenders in the
/// tender's store, at any of the tender's statuses.
#[get("/{store_id}/generic/{tender_id}")]
async fn download_generic_quote_template(
    service_provider: Data<ServiceProvider>,
    path: web::Path<(String, String)>,
    query: web::Query<QuoteTemplateQuery>,
    request: HttpRequest,
    auth_data: Data<AuthData>,
) -> Result<HttpResponse, Error> {
    let (store_id, tender_id) = path.into_inner();
    let user = validate_store_resource(
        &request,
        &service_provider,
        &auth_data,
        Resource::QueryTender,
        &store_id,
    )
    .map_err(auth_error_response)?;

    let context = service_provider
        .context(store_id.clone(), user.user_id)
        .map_err(|error| {
            log::error!("Error producing a quote template: {error}");
            internal_error()
        })?;
    let file = service_provider
        .tender_quote_service
        .generate_generic_quote_template(&context, &store_id, &tender_id, query.timezone.as_deref())
        .map_err(generate_error_response)?;

    Ok(xlsx_response(file))
}

/// The invited supplier's quote template, for a user who can view tenders in the tender's store
/// (spec/procurement/sourcing/rules.md, "The quote template"), at any of the tender's statuses.
#[get("/{store_id}/{tender_supplier_id}")]
async fn download_quote_template(
    service_provider: Data<ServiceProvider>,
    path: web::Path<(String, String)>,
    query: web::Query<QuoteTemplateQuery>,
    request: HttpRequest,
    auth_data: Data<AuthData>,
) -> Result<HttpResponse, Error> {
    let (store_id, tender_supplier_id) = path.into_inner();
    let user = validate_store_resource(
        &request,
        &service_provider,
        &auth_data,
        Resource::QueryTender,
        &store_id,
    )
    .map_err(auth_error_response)?;

    let context = service_provider
        .context(store_id.clone(), user.user_id)
        .map_err(|error| {
            log::error!("Error producing a quote template: {error}");
            internal_error()
        })?;
    // The service finds the supplier's tender in the store, so a user can't reach another
    // store's tender through the store they can view.
    let file = service_provider
        .tender_quote_service
        .generate_quote_template(
            &context,
            &store_id,
            &tender_supplier_id,
            query.timezone.as_deref(),
        )
        .map_err(generate_error_response)?;

    Ok(xlsx_response(file))
}

fn xlsx_response(file: QuoteTemplateFile) -> HttpResponse {
    HttpResponse::Ok()
        .content_type(XLSX_CONTENT_TYPE)
        .insert_header(ContentDisposition {
            disposition: DispositionType::Attachment,
            parameters: vec![DispositionParam::Filename(file.file_name)],
        })
        .body(file.bytes)
}

fn generate_error_response(error: GenerateQuoteTemplateError) -> Error {
    use GenerateQuoteTemplateError::*;
    match error {
        TenderSupplierDoesNotExist | NotThisStoreTender => {
            InternalError::new("The invited supplier doesn't exist", StatusCode::NOT_FOUND).into()
        }
        TenderDoesNotExist => {
            InternalError::new("The tender doesn't exist", StatusCode::NOT_FOUND).into()
        }
        error => {
            log::error!("Error producing a quote template: {error:?}");
            internal_error()
        }
    }
}

fn internal_error() -> Error {
    InternalError::new(
        "Error producing the quote template, please see server logs",
        StatusCode::INTERNAL_SERVER_ERROR,
    )
    .into()
}

fn auth_error_response(error: AuthError) -> Error {
    match error {
        AuthError::Denied(AuthDeniedKind::NotAuthenticated(_)) => {
            InternalError::new("You need to be logged in", StatusCode::UNAUTHORIZED).into()
        }
        AuthError::Denied(kind) => {
            log::info!("Quote template request denied: {kind:?}");
            InternalError::new(
                "You don't have permission to view this tender",
                StatusCode::FORBIDDEN,
            )
            .into()
        }
        AuthError::InternalError(error) => {
            log::error!("Error checking quote template permissions: {error}");
            InternalError::new(
                "Error checking permissions, please see server logs",
                StatusCode::INTERNAL_SERVER_ERROR,
            )
            .into()
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use actix_web::{App, cookie::Cookie, http::header, test};
    use repository::{
        PermissionType, StorageConnection, TenderLineRow, TenderLineRowRepository, TenderRow,
        TenderRowRepository, TenderStatus, TenderSupplierRow, TenderSupplierRowRepository,
        UserAccountRow, UserPermissionRow,
        mock::{MockData, MockDataInserts, mock_item_a, mock_name_a, mock_store_a, mock_store_b},
        test_db::setup_all_with_data,
    };
    use service::session_store::SessionStore;
    use std::sync::{Arc, RwLock};

    const COOKIE_SUFFIX: &str = "test";
    const TENDER: &str = "tender";
    const SUPPLIER: &str = "supplier";

    struct Harness {
        connection: StorageConnection,
        service_provider: Data<ServiceProvider>,
        auth_data: Data<AuthData>,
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

        fn set_status(&self, status: TenderStatus) {
            let repo = TenderRowRepository::new(&self.connection);
            let tender = repo.find_one_by_id(TENDER).unwrap().unwrap();
            repo.upsert_one(&TenderRow { status, ..tender }).unwrap();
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

    /// A planning tender in store A, number 7, with one line and supplier A invited, and users
    /// with different tender permissions.
    async fn harness(db_name: &str) -> Harness {
        use PermissionType::*;
        let store_a = mock_store_a().id;
        let users = ["viewer", "no_tenders", "elsewhere"];
        let permissions = [
            grants("viewer", &store_a, &[StoreAccess, TenderQuery]),
            grants("no_tenders", &store_a, &[StoreAccess]),
            grants("elsewhere", &mock_store_b().id, &[StoreAccess, TenderQuery]),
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
                created_by: "viewer".to_string(),
                ..Default::default()
            })
            .unwrap();
        TenderSupplierRowRepository::new(&connection)
            .upsert_one(&TenderSupplierRow {
                id: SUPPLIER.to_string(),
                tender_id: TENDER.to_string(),
                supplier_name_id: mock_name_a().id,
                ..Default::default()
            })
            .unwrap();
        TenderLineRowRepository::new(&connection)
            .upsert_one(&TenderLineRow {
                id: "line".to_string(),
                tender_id: TENDER.to_string(),
                line_number: 1,
                item_id: mock_item_a().id,
                ..Default::default()
            })
            .unwrap();

        Harness {
            connection,
            service_provider: Data::new(ServiceProvider::new(connection_manager)),
            auth_data: Data::new(AuthData {
                session_store: Arc::new(RwLock::new(SessionStore::new())),
                cookie_suffix: COOKIE_SUFFIX.to_string(),
                no_ssl: true,
                debug_no_access_control: false,
            }),
        }
    }

    #[actix_rt::test]
    async fn tender_quote_template_download_needs_tender_query_in_the_tenders_store() {
        let harness = harness("tender_quote_template_download_route").await;
        let app = test::init_service(
            App::new()
                .app_data(harness.auth_data.clone())
                .app_data(harness.service_provider.clone())
                .configure(crate::tender_files::config),
        )
        .await;

        let download = async |user: Option<&str>, store_id: &str, tender_supplier_id: &str| {
            let mut request = test::TestRequest::get().uri(&format!(
                "/tender_quote_template/{store_id}/{tender_supplier_id}"
            ));
            if let Some(user) = user {
                request = request.cookie(harness.session(user));
            }
            let response = test::call_service(&app, request.to_request()).await;
            let status = response.status();
            let headers = response.headers().clone();
            let body = test::read_body(response).await;
            (status, headers, body)
        };
        let store_a = mock_store_a().id;
        let store_b = mock_store_b().id;

        // covers: OMS-REG-PRCM-SRC-06.1
        // covers: OMS-REG-PRCM-SRC-06.13
        let (status, headers, body) = download(Some("viewer"), &store_a, SUPPLIER).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            headers.get(header::CONTENT_TYPE).unwrap(),
            XLSX_CONTENT_TYPE
        );
        assert_eq!(
            headers.get(header::CONTENT_DISPOSITION).unwrap(),
            "attachment; filename=\"7-name_a quote template DRAFT.xlsx\""
        );
        // The body is the workbook, a zip file.
        assert!(body.starts_with(b"PK"));

        harness.set_status(TenderStatus::Confirmed);
        let (_, headers, _) = download(Some("viewer"), &store_a, SUPPLIER).await;
        assert_eq!(
            headers.get(header::CONTENT_DISPOSITION).unwrap(),
            "attachment; filename=\"7-name_a quote template.xlsx\""
        );

        // covers: OMS-REG-PRCM-SRC-06.15
        harness.set_status(TenderStatus::Finalised);
        let (status, _, _) = download(Some("viewer"), &store_a, SUPPLIER).await;
        assert_eq!(status, StatusCode::OK);

        // Viewing tenders is needed in the tender's store.
        let (status, _, _) = download(Some("no_tenders"), &store_a, SUPPLIER).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        let (status, _, _) = download(Some("elsewhere"), &store_a, SUPPLIER).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        // Viewing tenders in another store doesn't reach this store's tender through it.
        let (status, _, _) = download(Some("elsewhere"), &store_b, SUPPLIER).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        let (status, _, _) = download(None, &store_a, SUPPLIER).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let (status, _, _) = download(Some("viewer"), &store_a, "not_invited").await;
        assert_eq!(status, StatusCode::NOT_FOUND);

        // The generic template, for any supplier, is named for the tender alone.
        // covers: OMS-REG-PRCM-SRC-06.17
        harness.set_status(TenderStatus::Confirmed);
        let generic = format!("generic/{TENDER}");
        let (status, headers, body) = download(Some("viewer"), &store_a, &generic).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            headers.get(header::CONTENT_DISPOSITION).unwrap(),
            "attachment; filename=\"7 quote template.xlsx\""
        );
        assert!(body.starts_with(b"PK"));
        let (status, _, _) = download(Some("no_tenders"), &store_a, &generic).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        let (status, _, _) = download(Some("elsewhere"), &store_b, &generic).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        let (status, _, _) = download(Some("viewer"), &store_a, "generic/no_tender").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }
}
