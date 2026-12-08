use base64::prelude::*;
use chrono::{DateTime, Utc};
use chrono_tz::Tz;
use log::error;
use repository::{
    EqualFilter, Pagination, PaginationOption, Report, ReportFilter, ReportMetaData,
    ReportRepository, ReportRowRepository, ReportSort, RepositoryError, migrations::Version,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    sync::LazyLock,
    time::SystemTime,
};
use thiserror::Error;
use util::{format_error, sanitize_filename, uuid::uuid};

use crate::{
    ListError, ListResult, UploadedFile, UploadedFileConversionError, UploadedFileJsonError,
    boajs::{BoaJsError, call_method_in_timezone},
    get_pagination_or_default, i64_to_u32,
    localisations::{Localisations, TranslationError},
    preference::{Preference, ReportStoreTags},
    service_provider::ServiceContext,
    settings::Settings,
    standard_reports::{ReportsData, StandardReports},
    static_files::{StaticFileCategory, StaticFileService},
};

use super::{
    convert_to_excel::{csv_to_excel, export_html_report_to_excel},
    default_queries::get_default_gql_query,
    definition::{
        ConvertDataType, GraphQlQuery, ReportDefinition, ReportDefinitionEntry, ReportRef,
        SQLQuery, TeraTemplate,
    },
    display::set_report_store_tags,
    html_printing::html_to_pdf,
    qr_code::qr_code_svg,
    timezone::arguments_timezone,
    utils::translate_report_arugment_schema,
};

pub enum PrintFormat {
    Pdf,
    Html,
    Excel,
}

#[derive(Debug, Error)]
pub enum ConvertDataError {
    #[error(transparent)]
    Extism(anyhow::Error),
    #[error("BoaJs error: {0}")]
    BoaJs(String),
}

#[derive(Debug)]
pub enum ReportError {
    RepositoryError(RepositoryError),
    ReportDefinitionNotFound { report_id: String, msg: String },
    TemplateNotSpecified,
    QueryNotSpecified,
    MultipleGraphqlQueriesNotAllowed,
    InvalidReportDefinition(String),
    QueryError(String),
    DocGenerationError(String),
    HTMLToPDFError(String),
    TranslationError,
    ConvertDataError(ConvertDataError),
}

#[derive(Debug, Error)]
pub enum InstallReportError {
    #[error(transparent)]
    RepositoryError(RepositoryError),
    #[error("Invalid file")]
    InvalidFile,
    #[error("File not found")]
    FileNotFound,
}

#[derive(Debug, Error)]
pub enum UpdateReportError {
    #[error(transparent)]
    RepositoryError(RepositoryError),
    #[error("Report not found")]
    ReportNotFound,
    #[error("Store tag not found: {0}")]
    StoreTagNotFound(String),
    #[error("Not running as central server")]
    NotACentralServer,
}

impl From<RepositoryError> for UpdateReportError {
    fn from(error: RepositoryError) -> Self {
        UpdateReportError::RepositoryError(error)
    }
}

/// What an `update_report` call changes. `store_tag_ids` applies to the
/// report's code, so to every version of it (#2033); `None` leaves it as is.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct UpdateReport {
    pub id: String,
    pub is_active: bool,
    pub store_tag_ids: Option<Vec<String>>,
}

/// The updated version, and the store tags of its report as saved.
#[derive(Debug, Clone, PartialEq)]
pub struct UpdatedReport {
    pub row: repository::ReportRow,
    pub store_tag_ids: Vec<String>,
}

#[derive(Debug, Clone)]
pub enum ResolvedReportQuery {
    SQLQuery(SQLQuery),
    /// Custom http query
    GraphQlQuery(GraphQlQuery),
}

/// Resolved and validated report definition, i.e. its guaranteed that there is a main template and
/// query present that can be rendered
#[derive(Default)]
pub struct ResolvedReportDefinition {
    pub name: String,
    /// Reference to the main template in the templates map
    pub template: String,
    /// Reference to the header entry in the templates map
    pub header: Option<String>,
    /// Reference to the footer entry in the templates map
    pub footer: Option<String>,
    /// Map of all found Tera templates in the report definition
    pub templates: HashMap<String, TeraTemplate>,
    pub queries: Vec<ResolvedReportQuery>,
    pub resources: HashMap<String, serde_json::Value>,
    pub convert_data: Option<String>,
    pub convert_data_type: ConvertDataType,
    pub excel_template_buffer: Option<Vec<u8>>,
}

pub struct GeneratedReport {
    pub document: String,
    pub header: Option<String>,
    pub footer: Option<String>,
}

pub trait ReportServiceTrait: Sync + Send {
    fn get_report(
        &self,
        ctx: &ServiceContext,
        localisations: &Localisations,
        user_language: String,
        id: &str,
    ) -> Result<Report, GetReportError> {
        get_report(ctx, localisations, user_language, id)
    }

    fn query_reports(
        &self,
        ctx: &ServiceContext,
        localisations: &Localisations,
        user_language: String,
        filter: Option<ReportFilter>,
        sort: Option<ReportSort>,
    ) -> Result<Vec<Report>, GetReportsError> {
        query_reports(ctx, localisations, user_language, filter, sort)
    }

    fn query_all_report_versions(
        &self,
        ctx: &ServiceContext,
        localisations: &Localisations,
        user_language: String,
        filter: Option<ReportFilter>,
        sort: Option<ReportSort>,
        pagination: Option<PaginationOption>,
    ) -> Result<ListResult<Report>, GetReportsError> {
        query_all_report_versions(ctx, localisations, user_language, filter, sort, pagination)
    }

    /// Loads a report definition by id and resolves it
    fn resolve_report(
        &self,
        ctx: &ServiceContext,
        report_id: &str,
    ) -> Result<ResolvedReportDefinition, ReportError> {
        resolve_report(ctx, report_id)
    }

    /// Resolve a already loaded report definition
    fn resolve_report_definition(
        &self,
        ctx: &ServiceContext,
        name: String,
        report_definition: ReportDefinition,
        excel_template_buffer: Option<Vec<u8>>,
    ) -> Result<ResolvedReportDefinition, ReportError> {
        resolve_report_definition(ctx, name, report_definition, excel_template_buffer)
    }

    /// Converts a HTML report to a file for the target PrintFormat and returns file id. Only
    /// `user_id` can download it.
    fn generate_html_report(
        &self,
        base_dir: &str,
        user_id: &str,
        report: &ResolvedReportDefinition,
        report_data: serde_json::Value,
        arguments: Option<serde_json::Value>,
        format: Option<PrintFormat>,
        localisations: &Localisations,
        current_language: Option<String>,
        store_code: Option<&str>,
    ) -> Result<String, ReportError> {
        let document = generate_report(
            report,
            report_data,
            arguments,
            localisations,
            current_language.clone(),
        )?;

        // Prefix the store code so multi-store users can tell exported files
        // apart without opening them (mirrors the list-view export behaviour).
        let report_name = prefix_store_code(store_code, &report.name);

        match format {
            Some(PrintFormat::Html) => generate_html_report_to_html(
                base_dir,
                user_id,
                document,
                report_name,
                &current_language,
            ),
            Some(PrintFormat::Excel) => export_html_report_to_excel(
                base_dir,
                user_id,
                document,
                report_name,
                &report.excel_template_buffer,
                store_code,
            ),
            Some(PrintFormat::Pdf) | None => generate_html_report_to_pdf(
                base_dir,
                user_id,
                document,
                report_name,
                &current_language,
            ),
        }
    }

    fn install_uploaded_reports(
        &self,
        ctx: &ServiceContext,
        settings: &Settings,
        uploaded_file: UploadedFile,
    ) -> Result<Vec<String>, InstallReportError> {
        // TODO generalise plugin errors to be compatible with reports also
        let report_json: ReportsData =
            uploaded_file
                .as_json_file(settings)
                .map_err(|error| match error {
                    // Expired, or another user's
                    UploadedFileJsonError::UploadedFileConversionError(
                        UploadedFileConversionError::FileNotFound,
                    ) => InstallReportError::FileNotFound,
                    _ => InstallReportError::InvalidFile,
                })?;

        // default overwrite as true
        // TODO add user input to customise overwrite
        let reports = StandardReports::upsert_reports(report_json, &ctx.connection, true).map_err(
            |_error| {
                InstallReportError::RepositoryError(RepositoryError::DBError {
                    msg: String::from("Failed to upsert report"),
                    extra: String::new(),
                })
            },
        )?;

        Ok(reports.iter().map(|r| r.id.clone()).collect())
    }

    /// Only `user_id` can download the workbook.
    fn csv_to_excel(
        &self,
        base_dir: &str,
        user_id: &str,
        csv_data: &str,
        filename: &str,
        sheet_name: Option<&str>,
    ) -> Result<String, ReportError> {
        csv_to_excel(base_dir, user_id, csv_data, filename, sheet_name)
    }

    fn update_report(
        &self,
        ctx: &ServiceContext,
        input: UpdateReport,
    ) -> Result<UpdatedReport, UpdateReportError> {
        update_report(ctx, input)
    }
}

/// Prepend the (sanitised) store code to a report name so it lands in the
/// download filename, e.g. `Stock Report` -> `GEN_Stock Report`. The timestamp
/// is added later by the format-specific filename builders. Falls back to the
/// bare report name when no store code is available.
fn prefix_store_code(store_code: Option<&str>, report_name: &str) -> String {
    match store_code
        .map(|code| sanitize_filename(code.to_string()))
        .filter(|code| !code.is_empty())
    {
        Some(code) => format!("{code}_{report_name}"),
        None => report_name.to_string(),
    }
}

#[cfg(test)]
mod prefix_store_code_test {
    use super::prefix_store_code;

    #[test]
    fn prefixes_store_code_when_present() {
        assert_eq!(
            prefix_store_code(Some("GEN"), "Stock Report"),
            "GEN_Stock Report"
        );
    }

    #[test]
    fn omits_prefix_when_no_store_code() {
        assert_eq!(prefix_store_code(None, "Stock Report"), "Stock Report");
        // An empty (or whitespace-only after sanitising) code adds no prefix.
        assert_eq!(prefix_store_code(Some(""), "Stock Report"), "Stock Report");
    }

    #[test]
    fn sanitises_forbidden_characters_in_store_code() {
        // Path-hostile characters must not leak into the download filename.
        assert_eq!(prefix_store_code(Some("A/B:C"), "report"), "ABC_report");
    }
}

/// Converts a HTML report to a pdf file and returns the file id
fn generate_html_report_to_pdf(
    base_dir: &str,
    user_id: &str,
    document: GeneratedReport,
    report_name: String,
    language: &Option<String>,
) -> Result<String, ReportError> {
    let id = uuid();
    // TODO use a proper tmp dir here instead of base_dir?
    let pdf = html_to_pdf(base_dir, &format_html_document(document, language), &id)
        .map_err(|err| ReportError::HTMLToPDFError(format!("{err}")))?;

    let file_service = StaticFileService::new(base_dir)
        .map_err(|err| ReportError::DocGenerationError(format!("{err}")))?;
    let now: DateTime<Utc> = SystemTime::now().into();
    let file = file_service
        .store_file(
            &format!("{}_{}.pdf", now.format("%Y%m%d_%H%M%S"), report_name),
            StaticFileCategory::Temporary(user_id.to_string()),
            &pdf,
        )
        .map_err(|err| ReportError::DocGenerationError(format!("{err}")))?;
    Ok(file.id)
}

/// Converts the report to a HTML file and returns the file id
fn generate_html_report_to_html(
    base_dir: &str,
    user_id: &str,
    document: GeneratedReport,
    report_name: String,
    language: &Option<String>,
) -> Result<String, ReportError> {
    let file_service = StaticFileService::new(base_dir)
        .map_err(|err| ReportError::DocGenerationError(format!("{err}")))?;
    let now: DateTime<Utc> = SystemTime::now().into();
    let file = file_service
        .store_file(
            &format!("{}_{}.html", now.format("%Y%m%d_%H%M%S"), report_name),
            StaticFileCategory::Temporary(user_id.to_string()),
            format_html_document(document, language).as_bytes(),
        )
        .map_err(|err| ReportError::DocGenerationError(format!("{err}")))?;
    Ok(file.id)
}

const RTL_LOCALES: &[&str] = &["ar", "prs", "ps"];

fn is_rtl_locale(language: &Option<String>) -> bool {
    language
        .as_ref()
        .map(|lang| RTL_LOCALES.contains(&lang.as_str()))
        .unwrap_or(false)
}

/// Puts the document content, header and footer into a <html> template.
/// This assumes that the document contains the html body.
fn format_html_document(document: GeneratedReport, language: &Option<String>) -> String {
    let dir = if is_rtl_locale(language) {
        "rtl"
    } else {
        "ltr"
    };
    // ensure that <html> is at the start of the text
    // if not, the cordova printer plugin renders as text not HTML!
    // The table structure is a formatting hack to show the footer on every page
    let rtl_style = if dir == "rtl" {
        "<style>body, table, th, td { direction: rtl; }</style>"
    } else {
        ""
    };
    // The charset is declared first in <head> (#2850). Headless Chrome opens
    // the PDF's HTML from a file, which carries no charset, so without the
    // <meta> it guesses the encoding from the first 256 KB. A store logo is an
    // all-ASCII data URL: a big one pushes every non-ASCII character past that
    // point, and Chrome decodes the UTF-8 as Windows-1252, printing Dari as
    // "Ø¨Ø±Ú†Ø³Ø¨" and French "Téléphone" as "TÃ©lÃ©phone".
    format!(
        "<html dir=\"{dir}\">
    <head><meta charset=\"utf-8\">{rtl_style}</head>
    <body>
        <table class=\"paging\">
            <thead>
                <tr>
                <td>{}</td>
                </tr>
            </thead>
            <tbody>
                <tr>
                <td>{}</td>
                </tr>
            </tbody>
            <tfoot>
                <tr>
                <td>{}</td>
                </tr>
            </tfoot>
        </table>
    </body>
</html>",
        document.header.unwrap_or("".to_string()),
        document.document,
        document.footer.unwrap_or("".to_string())
    )
}

#[cfg(test)]
mod install_uploaded_reports_test {
    use repository::mock::{MockData, MockDataInserts};

    use super::InstallReportError;
    use crate::{
        UploadedFile,
        standard_reports::ReportsData,
        static_files::{StaticFileCategory, StaticFileService},
        test_helpers::{ServiceTestContext, setup_all_with_data_and_service_provider},
    };

    /// Another user's upload isn't found, so it installs nothing; the uploader's own is found.
    #[actix_rt::test]
    async fn another_users_upload_is_not_found() {
        let ServiceTestContext {
            service_provider,
            service_context,
            settings,
            ..
        } = setup_all_with_data_and_service_provider(
            "install_uploaded_reports_another_users_upload",
            MockDataInserts::none(),
            MockData::default(),
        )
        .await;
        let bundle = serde_json::to_vec(&ReportsData { reports: vec![] }).unwrap();
        let file = StaticFileService::new(&settings.server.base_dir)
            .unwrap()
            .store_file(
                "reports.json",
                StaticFileCategory::Temporary("uploader".to_string()),
                &bundle,
            )
            .unwrap();
        let install = |user_id: &str| {
            service_provider.report_service.install_uploaded_reports(
                &service_context,
                &settings,
                UploadedFile {
                    file_id: file.id.clone(),
                    user_id: user_id.to_string(),
                },
            )
        };

        let refused = install("someone_else");
        assert!(
            matches!(refused, Err(InstallReportError::FileNotFound)),
            "{refused:?}"
        );
        assert_eq!(install("uploader").unwrap(), Vec::<String>::new());
    }
}

#[cfg(test)]
mod format_html_document_test {
    use super::{GeneratedReport, format_html_document};

    fn wrap(language: Option<&str>) -> String {
        format_html_document(
            GeneratedReport {
                document: "<p>برچسب حمل‌ونقل</p>".to_string(),
                header: Some("<p>header</p>".to_string()),
                footer: None,
            },
            &language.map(str::to_string),
        )
    }

    // #2850: browsers only look for a <meta charset> in the first 1024 bytes,
    // and it has to come before any content, or Chrome guesses the encoding.
    fn assert_declares_utf8_first(html: &str) {
        let lower = html.to_ascii_lowercase();
        let meta = lower
            .find("<meta charset=\"utf-8\">")
            .expect("declares UTF-8");
        assert!(meta < 1024, "<meta charset> at byte {meta}, past 1024");
        // Only the rtl wrapper has a <style>; every wrapper has a body and content.
        assert!(lower.contains("<body") && lower.contains("<p>"));
        for later in ["<style", "<body", "<p>"] {
            if let Some(at) = lower.find(later) {
                assert!(meta < at, "<meta charset> comes after {later}");
            }
        }
    }

    #[test]
    fn declares_utf8_first_left_to_right() {
        assert_declares_utf8_first(&wrap(None));
        assert_declares_utf8_first(&wrap(Some("fr")));
    }

    #[test]
    fn declares_utf8_first_right_to_left() {
        // Dari takes the rtl branch, which adds a <style> to <head>.
        let html = wrap(Some("prs"));
        assert!(html.contains("<style>"), "the rtl wrapper has its style");
        assert_declares_utf8_first(&html);
    }
}

pub struct ReportService;
impl ReportServiceTrait for ReportService {}

#[derive(Debug)]
pub enum GetReportError {
    /// No report has this id — an ordinary outcome for a stale or mistyped
    /// link, not a repository failure.
    ReportNotFound,
    TranslationError(TranslationError),
    RepositoryError(RepositoryError),
}

fn get_report(
    ctx: &ServiceContext,
    localisations: &Localisations,
    user_language: String,
    id: &str,
) -> Result<Report, GetReportError> {
    let report = ReportRepository::new(&ctx.connection)
        .query_by_filter(ReportFilter::new().id(EqualFilter::equal_to(id.to_string())))
        .map_err(GetReportError::RepositoryError)?
        .pop()
        .ok_or(GetReportError::ReportNotFound)?;

    let report = translate_report_arugment_schema(report, localisations, &user_language)
        .map_err(GetReportError::TranslationError)?;

    Ok(report)
}

#[derive(Debug)]
pub enum GetReportsError {
    TranslationError(TranslationError),
    ListError(ListError),
}

fn query_reports(
    ctx: &ServiceContext,
    localisations: &Localisations,
    user_language: String,
    filter: Option<ReportFilter>,
    sort: Option<ReportSort>,
) -> Result<Vec<Report>, GetReportsError> {
    let app_version: Version = Version::from_package_json();

    let repo = ReportRepository::new(&ctx.connection);
    let reports_to_show_meta_data = report_filter_method(
        repo.query_meta_data(filter.clone(), None)
            .map_err(|err| GetReportsError::ListError(ListError::DatabaseError(err)))?,
        app_version,
    );

    let filter = ReportFilter::new().id(EqualFilter::equal_any(reports_to_show_meta_data));

    let reports = repo
        .query(Pagination::all(), Some(filter), sort)
        .map_err(|err| GetReportsError::ListError(ListError::DatabaseError(err)))?;

    reports
        .into_iter()
        .map(|r| {
            translate_report_arugment_schema(r, localisations, &user_language)
                .map_err(GetReportsError::TranslationError)
        })
        .collect::<Result<Vec<Report>, GetReportsError>>()
}

fn query_all_report_versions(
    ctx: &ServiceContext,
    localisations: &Localisations,
    user_language: String,
    filter: Option<ReportFilter>,
    sort: Option<ReportSort>,
    pagination: Option<PaginationOption>,
) -> Result<ListResult<Report>, GetReportsError> {
    let pagination = get_pagination_or_default(pagination).map_err(GetReportsError::ListError)?;

    let repo = ReportRepository::new(&ctx.connection);

    let reports = repo
        .query(pagination, filter.clone(), sort)
        .map_err(|err| GetReportsError::ListError(ListError::DatabaseError(err)))?;

    // we don't return schema currently - but maybe we will need so leaving here for now
    let reports = reports
        .into_iter()
        .map(|r| {
            translate_report_arugment_schema(r, localisations, &user_language)
                .map_err(GetReportsError::TranslationError)
        })
        .collect::<Result<Vec<Report>, GetReportsError>>()?;

    Ok(ListResult {
        count: i64_to_u32(
            repo.count(filter)
                .map_err(|err| GetReportsError::ListError(ListError::DatabaseError(err)))?,
        ),
        rows: reports,
    })
}

fn update_report(
    ctx: &ServiceContext,
    UpdateReport {
        id,
        is_active,
        store_tag_ids,
    }: UpdateReport,
) -> Result<UpdatedReport, UpdateReportError> {
    ctx.connection
        .transaction_sync(|connection| {
            let repo = ReportRowRepository::new(connection);
            let mut row = repo
                .find_one_by_id(&id)
                .map_err(UpdateReportError::RepositoryError)?
                .ok_or(UpdateReportError::ReportNotFound)?;

            if row.is_active != is_active {
                row.is_active = is_active;
                repo.upsert_one(&row)
                    .map_err(UpdateReportError::RepositoryError)?;
            }

            let store_tag_ids = match store_tag_ids {
                Some(tag_ids) => set_report_store_tags(connection, &row.code, tag_ids)?,
                None => ReportStoreTags
                    .load(connection, None)
                    .map_err(|e| UpdateReportError::RepositoryError(e.into_repository_error()))?
                    .remove(&row.code)
                    .unwrap_or_default(),
            };

            Ok(UpdatedReport { row, store_tag_ids })
        })
        .map_err(|error| error.to_inner_error())
}

fn report_filter_method(reports: Vec<ReportMetaData>, app_version: Version) -> Vec<String> {
    let reports_with_compatible_versions: Vec<ReportMetaData> = reports
        .into_iter()
        .filter(|r| r.version.is_compatible_by_major_and_minor(&app_version))
        .collect();

    let codes = util::dedup_iter(
        reports_with_compatible_versions
            .iter()
            .map(|r| r.code.clone()),
    );

    let mut reports_to_show: Vec<String> = vec![];
    for code in codes {
        let reports_of_code: Vec<ReportMetaData> = reports_with_compatible_versions
            .clone()
            .into_iter()
            .filter(|r| r.code == code)
            .collect();
        let custom_reports_of_code: Vec<ReportMetaData> = reports_of_code
            .clone()
            .into_iter()
            .filter(|r| r.is_custom)
            .collect();
        if !custom_reports_of_code.is_empty() {
            if let Some(report) = find_latest_report(custom_reports_of_code) {
                reports_to_show.push(report.id);
            }
        } else if let Some(report) = find_latest_report(reports_of_code) {
            reports_to_show.push(report.id);
        }
    }
    reports_to_show
}

fn find_latest_report(reports: Vec<ReportMetaData>) -> Option<ReportMetaData> {
    reports
        .into_iter()
        .max_by(|a, b| a.version.partial_cmp(&b.version).unwrap())
}

fn resolve_report(
    ctx: &ServiceContext,
    report_id: &str,
) -> Result<ResolvedReportDefinition, ReportError> {
    let repo = ReportRowRepository::new(&ctx.connection);

    let (report_name, main, excel_template_buffer) = load_report_definition(&repo, report_id)?;
    resolve_report_definition(ctx, report_name, main, excel_template_buffer)
}

fn resolve_report_definition(
    ctx: &ServiceContext,
    name: String,
    main: ReportDefinition,
    excel_template_buffer: Option<Vec<u8>>,
) -> Result<ResolvedReportDefinition, ReportError> {
    let repo = ReportRowRepository::new(&ctx.connection);
    let fully_loaded_report = load_template_references(&repo, &ctx.store_id, main)?;

    let templates = tera_templates_from_resolved_template(&fully_loaded_report)
        .ok_or(ReportError::TemplateNotSpecified)?;

    // validate index entries are present
    let template =
        fully_loaded_report
            .index
            .template
            .clone()
            .ok_or(ReportError::InvalidReportDefinition(
                "Template reference missing".to_string(),
            ))?;
    if !templates.contains_key(&template) {
        return Err(ReportError::InvalidReportDefinition(format!(
            "Invalid template reference: {template}"
        )));
    }
    if let Some(header) = fully_loaded_report.index.header.clone()
        && !templates.contains_key(&header)
    {
        return Err(ReportError::InvalidReportDefinition(format!(
            "Invalid template header reference: {header}"
        )));
    }
    if let Some(footer) = fully_loaded_report.index.footer.clone()
        && !templates.contains_key(&footer)
    {
        return Err(ReportError::InvalidReportDefinition(format!(
            "Invalid template footer reference: {footer}"
        )));
    }
    let query_entry = fully_loaded_report
        .index
        .query
        .iter()
        .map(|query| match fully_loaded_report.entries.get(query) {
            Some(query_entry) => Ok(query_entry),
            None => Err(ReportError::InvalidReportDefinition(format!(
                "Invalid query reference: {query}"
            ))),
        })
        .collect::<Result<Vec<_>, ReportError>>()?;

    // resolve the query entry
    let queries = query_from_resolved_template(query_entry)?;

    let resources = resources_from_resolved_template(&fully_loaded_report);

    Ok(ResolvedReportDefinition {
        name,
        template,
        header: fully_loaded_report.index.header.clone(),
        footer: fully_loaded_report.index.footer.clone(),
        templates,
        queries,
        resources,
        convert_data: fully_loaded_report.index.convert_data,
        convert_data_type: fully_loaded_report.index.convert_data_type,
        excel_template_buffer,
    })
}

#[derive(Serialize, Deserialize)]
struct ReportData {
    data: serde_json::Value,
    arguments: Option<serde_json::Value>,
}

fn transform_data(
    data: ReportData,
    convert_data: Option<String>,
    convert_data_type: &ConvertDataType,
    timezone: Tz,
) -> Result<ReportData, ConvertDataError> {
    let Some(convert_data) = convert_data else {
        return Ok(data);
    };

    match convert_data_type {
        // Mapping to string via format_error since it's better then debug output on error
        ConvertDataType::BoaJs => transform_data_boajs(data, convert_data, timezone)
            .map_err(|e| ConvertDataError::BoaJs(format_error(&e))),
        ConvertDataType::Extism => Err(ConvertDataError::Extism(anyhow::anyhow!(
            "Extism convert data no longer implemented."
        ))),
    }
}

fn transform_data_boajs(
    data: ReportData,
    convert_data: String,
    timezone: Tz,
) -> Result<ReportData, BoaJsError> {
    call_method_in_timezone(
        data,
        vec!["convert_data"],
        &BASE64_STANDARD.decode(convert_data).unwrap(),
        timezone,
    )
}

/// Tera's built-in `now()`, in the report's timezone rather than the server's.
/// Keeps the built-in's `utc` and `timestamp` arguments.
fn now_function(
    timezone: Tz,
) -> impl Fn(&HashMap<String, serde_json::Value>) -> tera::Result<tera::Value> + Send + Sync {
    move |args| now_at(Utc::now(), timezone, args)
}

fn now_at(
    now: DateTime<Utc>,
    timezone: Tz,
    args: &HashMap<String, serde_json::Value>,
) -> tera::Result<tera::Value> {
    let flag = |name: &str| match args.get(name) {
        Some(value) => value.as_bool().ok_or_else(|| {
            tera::Error::msg(format!(
                "Function `now` received {name}={value} but `{name}` can only be a boolean"
            ))
        }),
        None => Ok(false),
    };
    let utc = flag("utc")?;
    if flag("timestamp")? {
        return Ok(now.timestamp().into());
    }
    let datetime = if utc {
        now.to_rfc3339()
    } else {
        now.with_timezone(&timezone).fixed_offset().to_rfc3339()
    };
    Ok(datetime.into())
}

/// Tera's own filters, for [`date_in_timezone`] and [`round_without_negative_zero`] to wrap.
static TERA_BUILT_INS: LazyLock<tera::Tera> = LazyLock::new(tera::Tera::default);

/// Tera's `round` filter, but zero always shows as `0`. Quantities are floating point, so what's
/// left of a used-up batch can come to a hair below zero, which Tera rounds and prints as `-0`.
fn round_without_negative_zero(
    value: &tera::Value,
    args: &HashMap<String, tera::Value>,
) -> tera::Result<tera::Value> {
    let rounded = TERA_BUILT_INS.get_filter("round")?.filter(value, args)?;
    Ok(match rounded.as_f64() {
        // -0.0 == 0.0
        Some(number) if number == 0.0 => tera::Value::from(0.0),
        _ => rounded,
    })
}

/// Tera's `date` filter, with `timezone` defaulting to the report's; a template's own `timezone=`
/// still wins. Calendar dates (`2026-01-05`) are shown as the day they name.
///
/// An instant with no zone written (`2026-01-05T23:30:00` from postgres' `row_to_json`,
/// `2026-01-05 23:30:00` from sqlite) is read as UTC, as the database stores it. Tera on its own
/// ignores `timezone` for the first and refuses the second.
fn date_in_timezone(timezone: Tz) -> impl tera::Filter {
    move |value: &tera::Value, args: &HashMap<String, tera::Value>| {
        let mut args = args.clone();
        args.entry("timezone".to_string())
            .or_insert_with(|| tera::Value::String(timezone.name().to_string()));
        let value = match value.as_str().and_then(zoneless_instant_as_utc) {
            Some(utc) => tera::Value::String(utc),
            None => value.clone(),
        };
        TERA_BUILT_INS.get_filter("date")?.filter(&value, &args)
    }
}

/// `2026-01-05T23:30:00` or `2026-01-05 23:30:00` (fractional seconds or not) as
/// `2026-01-05T23:30:00+00:00`. `None` for anything else - an instant that already has a zone, a
/// calendar date, or not a date at all - which goes to Tera as it is.
fn zoneless_instant_as_utc(value: &str) -> Option<String> {
    ["%Y-%m-%dT%H:%M:%S%.f", "%Y-%m-%d %H:%M:%S%.f"]
        .iter()
        .find_map(|format| chrono::NaiveDateTime::parse_from_str(value, format).ok())
        .map(|naive| naive.and_utc().to_rfc3339())
}

fn generate_report(
    report: &ResolvedReportDefinition,
    data: serde_json::Value,
    arguments: Option<serde_json::Value>,
    localisations: &Localisations,
    current_language: Option<String>,
) -> Result<GeneratedReport, ReportError> {
    let timezone = arguments_timezone(&arguments);
    let report_data = ReportData { data, arguments };
    let report_data = transform_data(
        report_data,
        report.convert_data.clone(),
        &report.convert_data_type,
        timezone,
    )
    .map_err(|err| {
        error!(
            "Error transforming data for report {}: {}",
            report.name,
            format_error(&err)
        );
        ReportError::ConvertDataError(err)
    })?;

    let mut context = tera::Context::from_serialize(report_data).map_err(|err| {
        ReportError::DocGenerationError(format!("Tera context from data: {err:?}"))
    })?;
    // TODO: Validate if used and if needed
    context.insert("res", &report.resources);
    context.insert("isRtl", &is_rtl_locale(&current_language));

    let mut tera = tera::Tera::default();
    tera.register_filter("date", date_in_timezone(timezone));
    tera.register_filter("round", round_without_negative_zero);

    tera.register_function(
        "qr_code",
        move |args: &HashMap<String, serde_json::Value>| {
            let data = args
                .get("data")
                .ok_or_else(|| tera::Error::msg("qr_code filter expects a `data` argument"))?;
            let data = data.as_str().ok_or_else(|| {
                tera::Error::msg("qr_code filter expects a string `data` argument")
            })?;

            let html_src = qr_code_svg(data);
            Ok(tera::Value::String(html_src))
        },
    );

    tera.register_function(
        "t",
        localisations.get_translation_function(current_language),
    );

    // Replaces Tera's built-in now(), which is the server's clock - UTC on
    // Docker-hosted servers - so printed dates follow the user's clock instead.
    tera.register_function("now", now_function(timezone));

    let mut templates: HashMap<String, String> = report
        .templates
        .iter()
        .map(|(name, template)| (name.to_string(), template.template.to_string()))
        .collect();
    // also add resources to the templates
    for resource in &report.resources {
        let string_value = if let serde_json::Value::String(string) = resource.1 {
            string.clone()
        } else {
            serde_json::to_string(&resource.1).map_err(|err| {
                ReportError::DocGenerationError(format!(
                    "Failed to stringify resource {}: {}",
                    resource.0, err
                ))
            })?
        };
        templates.insert(resource.0.clone(), string_value);
    }
    tera.add_raw_templates(templates.iter()).map_err(|err| {
        ReportError::DocGenerationError(format!("Failed to add templates: {err:?}"))
    })?;

    let document = tera
        .render(&report.template, &context)
        .map_err(|err| ReportError::DocGenerationError(format!("Tera rendering: {err:?}")))?;
    let header = match &report.header {
        Some(header_key) => {
            let header = tera.render(header_key, &context).map_err(|err| {
                ReportError::DocGenerationError(format!("Header generation: {err}"))
            })?;
            Some(header)
        }
        None => None,
    };
    let footer = match &report.footer {
        Some(footer_ref) => {
            let footer = tera.render(footer_ref, &context).map_err(|err| {
                ReportError::DocGenerationError(format!("Footer generation: {err}"))
            })?;
            Some(footer)
        }
        None => None,
    };

    Ok(GeneratedReport {
        document,
        header,
        footer,
    })
}

fn tera_templates_from_resolved_template(
    report: &ReportDefinition,
) -> Option<HashMap<String, TeraTemplate>> {
    let mut templates = HashMap::new();
    for (name, entry) in &report.entries {
        if let ReportDefinitionEntry::TeraTemplate(template) = entry {
            templates.insert(name.clone(), template.clone());
        }
    }
    Some(templates)
}

fn query_from_resolved_template(
    query_entries: Vec<&ReportDefinitionEntry>,
) -> Result<Vec<ResolvedReportQuery>, ReportError> {
    let mut graphql_queries = Vec::<ResolvedReportQuery>::new();
    let mut default_queries = Vec::<ResolvedReportQuery>::new();
    let mut sql_queries = Vec::<ResolvedReportQuery>::new();

    query_entries.into_iter().for_each(|entry| match entry {
        ReportDefinitionEntry::GraphGLQuery(query) => {
            graphql_queries.push(ResolvedReportQuery::GraphQlQuery(query.clone()))
        }
        ReportDefinitionEntry::SQLQuery(query) => {
            sql_queries.push(ResolvedReportQuery::SQLQuery(query.clone()))
        }
        ReportDefinitionEntry::DefaultQuery(query) => default_queries.push(
            ResolvedReportQuery::GraphQlQuery(get_default_gql_query(query.clone())),
        ),
        _ => {}
    });
    if graphql_queries.len() + default_queries.len() > 1 {
        return Err(ReportError::MultipleGraphqlQueriesNotAllowed);
    }
    let queries: Vec<_> = graphql_queries
        .into_iter()
        .chain(default_queries)
        .chain(sql_queries)
        .collect();
    if queries.is_empty() {
        return Err(ReportError::QueryNotSpecified);
    }
    Ok(queries)
}

fn resources_from_resolved_template(
    report: &ReportDefinition,
) -> HashMap<String, serde_json::Value> {
    report
        .entries
        .iter()
        .filter_map(|(name, entry)| match entry {
            ReportDefinitionEntry::Resource(resource) => Some((name.clone(), resource.clone())),
            ReportDefinitionEntry::Manifest(manifest) => {
                let Ok(value) = serde_json::to_value(manifest) else {
                    // should not happen
                    return None;
                };
                Some((name.clone(), value))
            }
            ReportDefinitionEntry::DefaultQuery(_)
            | ReportDefinitionEntry::GraphGLQuery(_)
            | ReportDefinitionEntry::Ref(_)
            | ReportDefinitionEntry::SQLQuery(_)
            | ReportDefinitionEntry::TeraTemplate(_) => None,
        })
        .collect()
}

fn load_report_definition(
    repo: &ReportRowRepository,
    report_id: &str,
) -> Result<
    (
        String,
        ReportDefinition,
        Option<Vec<u8>>, /* excel template */
    ),
    ReportError,
> {
    let row = match repo.find_one_by_id(report_id)? {
        Some(row) => row,
        None => {
            return Err(ReportError::ReportDefinitionNotFound {
                report_id: report_id.to_string(),
                msg: "Can't find root report".to_string(),
            });
        }
    };
    let def = serde_json::from_str::<ReportDefinition>(&row.template).map_err(|err| {
        ReportError::InvalidReportDefinition(format!("Can't parse report: {err}"))
    })?;
    Ok((row.name, def, row.excel_template_buffer))
}

fn load_template_references(
    repo: &ReportRowRepository,
    store_id: &str,
    report: ReportDefinition,
) -> Result<ReportDefinition, ReportError> {
    let mut out = ReportDefinition {
        index: report.index.clone(),
        entries: BTreeMap::new(),
    };
    for (name, entry) in report.entries {
        match entry {
            ReportDefinitionEntry::Ref(reference) => {
                let resolved_ref = resolve_ref(repo, store_id, &name, &reference)?;
                out.entries.insert(name, resolved_ref)
            }
            _ => out.entries.insert(name, entry),
        };
    }
    Ok(out)
}

fn resolve_ref(
    repo: &ReportRowRepository,
    // TODO: should reports stored by store_id?
    _store_id: &str,
    ref_name: &str,
    ref_entry: &ReportRef,
) -> Result<ReportDefinitionEntry, ReportError> {
    let mut ref_report = load_report_definition(repo, &ref_entry.source)?.1;
    let source_name = match &ref_entry.source_name {
        Some(source_name) => source_name,
        None => ref_name,
    };
    let entry =
        ref_report
            .entries
            .remove(source_name)
            .ok_or(ReportError::InvalidReportDefinition(format!(
                "Invalid reference {ref_entry:?}"
            )))?;

    Ok(entry)
}

impl From<RepositoryError> for ReportError {
    fn from(err: RepositoryError) -> Self {
        ReportError::RepositoryError(err)
    }
}

impl From<std::io::Error> for ReportError {
    fn from(_err: std::io::Error) -> Self {
        ReportError::TranslationError
    }
}

#[cfg(test)]
mod report_timezone_test {
    use std::collections::HashMap;

    use base64::prelude::*;
    use serde_json::json;
    use tera::Filter;
    use util::timezone::Tz;

    use super::{ReportData, date_in_timezone, transform_data_boajs};

    #[test]
    fn date_filter_defaults_to_the_report_timezone() {
        let filter = date_in_timezone(Tz::Pacific__Auckland);
        let date = |value: &str, args: &[(&str, &str)]| {
            let mut map = HashMap::from([("format".to_string(), json!("%d/%m/%Y %H:%M"))]);
            for (key, value) in args {
                map.insert(key.to_string(), json!(value));
            }
            filter.filter(&json!(value), &map).unwrap()
        };

        // An instant is shown in the report's timezone...
        assert_eq!(
            date("2026-01-05T23:30:00+00:00", &[]),
            json!("06/01/2026 12:30")
        );
        // ...unless the template names its own
        assert_eq!(
            date("2026-01-05T23:30:00+00:00", &[("timezone", "UTC")]),
            json!("05/01/2026 23:30")
        );
        // An instant with no zone written is UTC, as the database stores it: postgres'
        // `row_to_json` form, and sqlite's (which Tera alone refuses)
        assert_eq!(date("2026-01-05T23:30:00", &[]), json!("06/01/2026 12:30"));
        assert_eq!(
            date("2026-01-05 23:30:00.123456", &[]),
            json!("06/01/2026 12:30")
        );
        // A calendar date is the day it names
        assert_eq!(date("2026-01-05", &[]), json!("05/01/2026 00:00"));
    }

    #[test]
    fn convert_data_local_time_is_the_report_timezone() {
        // 23:30 UTC on the 5th is the 6th in Auckland, and still the 5th in Los Angeles
        let bundle = BASE64_STANDARD.encode(
            r#"
            export function convert_data({ data, arguments: args }) {
                const instant = new Date("2026-01-05T23:30:00Z");
                return { data: { day: instant.getDate(), hours: instant.getHours() }, arguments: args };
            }
            "#,
        );
        let run = |timezone: Tz| {
            transform_data_boajs(
                ReportData {
                    data: json!({}),
                    arguments: None,
                },
                bundle.clone(),
                timezone,
            )
            .unwrap()
            .data
        };

        assert_eq!(run(Tz::Pacific__Auckland), json!({ "day": 6, "hours": 12 }));
        assert_eq!(
            run(Tz::America__Los_Angeles),
            json!({ "day": 5, "hours": 15 })
        );
    }
}

#[cfg(test)]
mod report_service_test {
    use std::collections::BTreeMap;

    use repository::{
        ContextType, ReportRow, ReportRowRepository, mock::MockDataInserts, test_db::setup_all,
    };

    use crate::{
        report::{
            definition::{
                DefaultQuery, ReportDefinition, ReportDefinitionEntry, ReportDefinitionIndex,
                ReportOutputType, ReportRef, TeraTemplate,
            },
            report_service::generate_report,
        },
        service_provider::ServiceProvider,
    };

    #[actix_rt::test]
    async fn generate_tera_html_document() {
        let report_1 = ReportDefinition {
            index: ReportDefinitionIndex {
                template: Some("template.html".to_string()),
                footer: Some("footer.html".to_string()),
                query: vec!["query".to_string()],
                ..Default::default()
            },
            entries: BTreeMap::from([
                (
                    "template.html".to_string(),
                    ReportDefinitionEntry::TeraTemplate(TeraTemplate {
                        output: ReportOutputType::Html,
                        template: "Template: {{data.test}} {% include \"footer.html\" %}"
                            .to_string(),
                    }),
                ),
                (
                    "footer.html".to_string(),
                    ReportDefinitionEntry::Ref(ReportRef {
                        source: "report_base_1".to_string(),
                        source_name: None,
                    }),
                ),
                (
                    "query".to_string(),
                    ReportDefinitionEntry::DefaultQuery(DefaultQuery::Invoice),
                ),
            ]),
        };
        let report_base_1 = ReportDefinition {
            index: ReportDefinitionIndex {
                template: None,
                header: None,
                footer: Some("footer.html".to_string()),
                query: vec![],
                ..Default::default()
            },
            entries: BTreeMap::from([(
                "footer.html".to_string(),
                ReportDefinitionEntry::TeraTemplate(TeraTemplate {
                    output: ReportOutputType::Html,
                    template: "{% block footer %}Footer{% endblock footer %}".to_string(),
                }),
            )]),
        };

        let (_, connection, connection_manager, _) =
            setup_all("generate_tera_html_document", MockDataInserts::all()).await;
        let repo = ReportRowRepository::new(&connection);

        repo.upsert_one(&ReportRow {
            id: "report_1".to_string(),
            name: "Report 1".to_string(),
            template: serde_json::to_string(&report_1).unwrap(),
            context: ContextType::InboundShipment,
            comment: None,
            sub_context: None,
            argument_schema_id: None,
            is_custom: true,
            version: "1.0".to_string(),
            code: "report_1".to_string(),
            is_active: true,
            excel_template_buffer: None,
        })
        .unwrap();

        repo.upsert_one(&ReportRow {
            id: "report_base_1".to_string(),
            name: "Report base 1".to_string(),
            template: serde_json::to_string(&report_base_1).unwrap(),
            context: ContextType::Resource,
            comment: None,
            sub_context: None,
            argument_schema_id: None,
            is_custom: true,
            version: "1.0".to_string(),
            code: "report_base_1".to_string(),
            is_active: true,
            excel_template_buffer: None,
        })
        .unwrap();

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context("store_id".to_string(), "".to_string())
            .unwrap();
        let service = &service_provider.report_service;
        let localisations = &service_provider
            .localisations_service
            .get_localisations(&connection)
            .unwrap();
        let resolved_def = service.resolve_report(&context, "report_1").unwrap();

        let doc = generate_report(
            &resolved_def,
            serde_json::json!({
                "test": "Hello"
            }),
            None,
            localisations,
            None,
        )
        .unwrap();
        assert_eq!(doc.document, "Template: Hello Footer");
    }
}

#[cfg(test)]
mod report_generation_test {
    use std::collections::HashMap;

    use repository::{mock::MockDataInserts, test_db::setup_all};
    use serde_json::json;

    use crate::{
        report::{
            definition::{ReportOutputType, TeraTemplate},
            report_service::{ResolvedReportDefinition, generate_report},
        },
        service_provider::ServiceProvider,
    };
    // adding tests to generate reports

    #[actix_rt::test]

    async fn test_standard_report_generation() {
        let template_content = include_str!("templates/test.html").to_string();

        let tera_template = TeraTemplate {
            template: template_content,
            output: ReportOutputType::Html,
        };

        let (_, connection, connection_manager, _) =
            setup_all("test_report_translations", MockDataInserts::none()).await;

        let localisations = ServiceProvider::new(connection_manager)
            .localisations_service
            .get_localisations(&connection)
            .unwrap();

        let mut templates = HashMap::new();
        templates.insert("test.html".to_string(), tera_template);

        let report = ResolvedReportDefinition {
            name: "test.html".to_string(),
            template: "test.html".to_string(),
            header: None,
            footer: None,
            queries: Vec::new(),
            templates,
            resources: HashMap::new(),
            ..Default::default()
        };

        let report_data = json!(null);

        let generated_report = generate_report(
            &report,
            report_data.clone(),
            None,
            &localisations,
            Some("en".to_string()),
        )
        .unwrap();

        assert!(generated_report.document.contains("some text"));
        assert!(generated_report.document.contains("Name"));

        // // test generation in other languages

        let generated_report = generate_report(
            &report,
            report_data,
            None,
            &localisations,
            Some("fr".to_string()),
        )
        .unwrap();

        assert!(generated_report.document.contains("some text"));
        assert!(generated_report.document.contains("Nom"));
    }
}

#[cfg(test)]
mod now_test {
    use std::collections::HashMap;

    use chrono::{TimeZone, Utc};
    use chrono_tz::Tz;
    use repository::{mock::MockDataInserts, test_db::setup_all};
    use serde_json::json;

    use super::{ResolvedReportDefinition, generate_report, now_at};
    use crate::{
        report::definition::{ReportOutputType, TeraTemplate},
        service_provider::ServiceProvider,
    };

    #[test]
    fn now_is_in_the_users_timezone() {
        let now = Utc.with_ymd_and_hms(2026, 11, 6, 1, 10, 0).unwrap();
        let no_args = HashMap::new();

        let kabul = now_at(now, Tz::Asia__Kabul, &no_args).unwrap();
        assert_eq!(kabul, json!("2026-11-06T05:40:00+04:30"));

        // Behind UTC, so the printed date is the day before
        let los_angeles = now_at(now, Tz::America__Los_Angeles, &no_args).unwrap();
        assert_eq!(los_angeles, json!("2026-11-05T17:10:00-08:00"));
    }

    #[test]
    fn now_keeps_the_built_in_arguments() {
        let now = Utc.with_ymd_and_hms(2026, 11, 6, 1, 10, 0).unwrap();
        let kabul = Tz::Asia__Kabul;

        let utc = now_at(
            now,
            kabul,
            &HashMap::from([("utc".to_string(), json!(true))]),
        );
        assert_eq!(utc.unwrap(), json!("2026-11-06T01:10:00+00:00"));

        let timestamp = now_at(
            now,
            kabul,
            &HashMap::from([("timestamp".to_string(), json!(true))]),
        );
        assert_eq!(timestamp.unwrap(), json!(now.timestamp()));

        let not_a_boolean = now_at(
            now,
            kabul,
            &HashMap::from([("utc".to_string(), json!("yes"))]),
        );
        assert!(not_a_boolean.is_err());
    }

    #[actix_rt::test]
    async fn report_now_follows_the_timezone_argument() {
        let (_, connection, connection_manager, _) = setup_all(
            "report_now_follows_the_timezone_argument",
            MockDataInserts::none(),
        )
        .await;
        let localisations = ServiceProvider::new(connection_manager)
            .localisations_service
            .get_localisations(&connection)
            .unwrap();

        let template = TeraTemplate {
            template: r#"{{ now() | date(format="%z") }}|{{ now() | date(format="%z", timezone="Asia/Kabul") }}"#
                .to_string(),
            output: ReportOutputType::Html,
        };
        let report = ResolvedReportDefinition {
            name: "now.html".to_string(),
            template: "now.html".to_string(),
            templates: HashMap::from([("now.html".to_string(), template)]),
            ..Default::default()
        };
        let render = |arguments| {
            generate_report(
                &report,
                json!(null),
                arguments,
                &localisations,
                Some("en".to_string()),
            )
            .unwrap()
            .document
        };

        // Templates that already convert to the user's timezone are unaffected
        assert_eq!(
            render(Some(json!({ "timezone": "Asia/Kabul" }))),
            "+0430|+0430"
        );
        // A zone without daylight saving, as this reads the real clock
        assert_eq!(
            render(Some(json!({ "timezone": "Pacific/Pago_Pago" }))),
            "-1100|+0430"
        );

        // Without a timezone, or with an unknown one, now() is UTC rather than the server's
        // clock, so a server never needs a timezone set up
        assert_eq!(render(None), "+0000|+0430");
        assert_eq!(render(Some(json!({ "timezone": "Narnia" }))), "+0000|+0430");
    }
}

#[cfg(test)]
mod round_test {
    use std::collections::HashMap;

    use repository::{mock::MockDataInserts, test_db::setup_all};
    use serde_json::json;

    use super::{ResolvedReportDefinition, generate_report};
    use crate::{
        report::definition::{ReportOutputType, TeraTemplate},
        service_provider::ServiceProvider,
    };

    #[actix_rt::test]
    async fn round_never_shows_negative_zero() {
        let (_, connection, connection_manager, _) =
            setup_all("round_never_shows_negative_zero", MockDataInserts::none()).await;
        let localisations = ServiceProvider::new(connection_manager)
            .localisations_service
            .get_localisations(&connection)
            .unwrap();

        let render = |template: &str, data| {
            let report = ResolvedReportDefinition {
                name: "round.html".to_string(),
                template: "round.html".to_string(),
                templates: HashMap::from([(
                    "round.html".to_string(),
                    TeraTemplate {
                        template: template.to_string(),
                        output: ReportOutputType::Html,
                    },
                )]),
                ..Default::default()
            };
            generate_report(&report, data, None, &localisations, Some("en".to_string()))
                .unwrap()
                .document
        };

        // Quantities are floating point, so what's left of a used-up batch can come to a hair
        // below zero, which rounds to zero
        let used_up = -1e-15;
        let data = json!({ "used_up": used_up, "negative_zero": -0.0 });
        assert_eq!(
            render(
                "{{ data.used_up | round(precision=2) }}|{{ data.used_up | round }}|{{ data.negative_zero | round }}",
                data.clone(),
            ),
            "0|0|0"
        );
        assert_eq!(
            render(
                r#"{{ data.used_up | round(method="ceil") }}|{{ data.used_up | round(method="floor") }}"#,
                data,
            ),
            "0|-1"
        );

        // Everything else rounds as Tera's own filter does
        assert_eq!(
            render(
                r#"{{ 2.346 | round(precision=2) }}|{{ -2.346 | round(precision=2) }}|{{ 2.5 | round }}|{{ 2.1 | round(method="ceil") }}|{{ -0.004 | round(precision=2, method="floor") }}"#,
                json!(null),
            ),
            "2.35|-2.35|3|3|-0.01"
        );
    }
}

#[cfg(test)]
mod report_filter_test {
    use crate::{report::report_service::report_filter_method, service_provider::ServiceProvider};
    use repository::{
        ReportFilter, ReportRepository, StringFilter, migrations::Version, mock::MockDataInserts,
        test_db::setup_all,
    };

    // adding tests to generate reports

    #[actix_rt::test]
    async fn test_standard_report_filter_method() {
        let (_, _, connection_manager, _) = setup_all(
            "test_standard_report_filter_method",
            MockDataInserts::none().reports(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();

        // test standard reports
        let filter = ReportFilter::new().code(StringFilter::equal_to("standard_report"));
        let reports = ReportRepository::new(&ctx.connection)
            .query_meta_data(Some(filter), None)
            .unwrap();

        let mut app_version = Version::from_str("2.3.00");
        let mut result = report_filter_method(reports.clone(), app_version);
        assert_eq!(result.len(), 1);
        let mut report = reports
            .clone()
            .into_iter()
            .find(|r| r.id == result.clone().into_iter().next().unwrap())
            .unwrap();
        assert_eq!(report.version, Version::from_str("2.3.5"));

        app_version = Version::from_str("2.4.00");
        result = report_filter_method(reports.clone(), app_version);
        assert_eq!(result.len(), 1);
        report = reports
            .clone()
            .into_iter()
            .find(|r| r.id == result.clone().into_iter().next().unwrap())
            .unwrap();
        assert_eq!(report.version, Version::from_str("2.3.5"));

        app_version = Version::from_str("2.8.00");
        result = report_filter_method(reports.clone(), app_version);
        assert_eq!(result.len(), 1);
        report = reports
            .clone()
            .into_iter()
            .find(|r| r.id == result.clone().into_iter().next().unwrap())
            .unwrap();
        assert_eq!(report.version, Version::from_str("2.8.3"));

        app_version = Version::from_str("3.2.00");
        result = report_filter_method(reports.clone(), app_version);
        assert_eq!(result.len(), 1);
        report = reports
            .clone()
            .into_iter()
            .find(|r| r.id == result.clone().into_iter().next().unwrap())
            .unwrap();
        assert_eq!(report.version, Version::from_str("3.0.1"));

        app_version = Version::from_str("4.5.00");
        result = report_filter_method(reports.clone(), app_version);
        assert_eq!(result.len(), 1);
        report = reports
            .clone()
            .into_iter()
            .find(|r| r.id == result.clone().into_iter().next().unwrap())
            .unwrap();
        assert_eq!(report.version, Version::from_str("3.5.1"));
    }

    #[actix_rt::test]
    async fn test_custom_report_filter_method() {
        let (_, _, connection_manager, _) = setup_all(
            "test_custom_report_filter_method",
            MockDataInserts::none().reports(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();

        // test standard reports
        let filter = ReportFilter::new().code(StringFilter::equal_to("report_with_custom_option"));
        let reports = ReportRepository::new(&ctx.connection)
            .query_meta_data(Some(filter), None)
            .unwrap();

        let mut app_version = Version::from_str("2.3.00");
        let mut result = report_filter_method(reports.clone(), app_version);
        assert_eq!(result.len(), 1);
        let mut report = reports
            .clone()
            .into_iter()
            .find(|r| r.id == result.clone().into_iter().next().unwrap())
            .unwrap();
        assert_eq!(report.version, Version::from_str("2.3.0"));

        app_version = Version::from_str("2.4.00");
        result = report_filter_method(reports.clone(), app_version);
        assert_eq!(result.len(), 1);
        report = reports
            .clone()
            .into_iter()
            .find(|r| r.id == result.clone().into_iter().next().unwrap())
            .unwrap();
        assert_eq!(report.version, Version::from_str("2.3.0"));

        app_version = Version::from_str("2.8.00");
        result = report_filter_method(reports.clone(), app_version);
        assert_eq!(result.len(), 1);
        report = reports
            .clone()
            .into_iter()
            .find(|r| r.id == result.clone().into_iter().next().unwrap())
            .unwrap();
        assert_eq!(report.version, Version::from_str("2.8.2"));

        app_version = Version::from_str("3.2.00");
        result = report_filter_method(reports.clone(), app_version);
        assert_eq!(result.len(), 1);
        report = reports
            .clone()
            .into_iter()
            .find(|r| r.id == result.clone().into_iter().next().unwrap())
            .unwrap();
        assert_eq!(report.version, Version::from_str("2.8.2"));

        app_version = Version::from_str("4.5.00");
        result = report_filter_method(reports.clone(), app_version);
        assert_eq!(result.len(), 1);
        report = reports
            .clone()
            .into_iter()
            .find(|r| r.id == result.clone().into_iter().next().unwrap())
            .unwrap();
        assert_eq!(report.version, Version::from_str("2.8.2"));
    }
}

#[cfg(test)]
mod get_report_test {
    use crate::{report::report_service::GetReportError, service_provider::ServiceProvider};
    use repository::{mock::MockDataInserts, test_db::setup_all};

    // An unknown id is its own typed outcome, not a repository failure, so a
    // detail screen can say "not found" instead of raising an error (#1746).
    #[actix_rt::test]
    async fn get_report_unknown_id_is_report_not_found() {
        let (_, _, connection_manager, _) = setup_all(
            "get_report_unknown_id_is_report_not_found",
            MockDataInserts::none().reports(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider.basic_context().unwrap();
        let localisations = service_provider
            .localisations_service
            .get_localisations(&ctx.connection)
            .unwrap();

        let result = service_provider.report_service.get_report(
            &ctx,
            &localisations,
            "en".to_string(),
            "not_a_report_id",
        );
        assert!(matches!(result, Err(GetReportError::ReportNotFound)));
    }
}
