//! Downloading quotes from HSH (spec/procurement/hsh/cases/OMS-REG-PRCM-HSH-06), the statuses a
//! download moves a tender through (OMS-REG-PRCM-HSH-04) and what HSH locks once quotes are
//! downloaded (OMS-REG-PRCM-HSH-05).

use std::collections::HashMap;

use chrono::{DateTime, Duration, FixedOffset, NaiveDate, Timelike, Utc};
use httpmock::{
    Method::{GET, POST},
    MockServer,
};
use repository::{
    ActivityLogType, CurrencyRow, CurrencyRowRepository, EqualFilter, NameRow, NameRowRepository,
    StorageConnection, TenderAdvertisingRoute, TenderDocumentFilter, TenderDocumentPurpose,
    TenderDocumentRepository, TenderDocumentVersionRow, TenderDocumentVersionRowRepository,
    TenderExchangeRateFilter, TenderExchangeRateRepository, TenderLineRowRepository,
    TenderQuoteFilter, TenderQuoteRepository, TenderQuoteRow, TenderQuoteRowRepository, TenderRow,
    TenderRowRepository, TenderStatus, TenderSupplierAddedBy, TenderSupplierRow,
    TenderSupplierRowRepository,
    mock::{
        MockDataInserts, mock_item_a, mock_item_b, mock_name_store_b, mock_store_a,
        mock_user_account_a,
    },
    test_db::setup_all,
};
use serde_json::{Value, json};

use super::{
    HshSettings,
    download::{
        DownloadHshQuotesError, HshAttachment, HshNotLoaded, HshQuotesDownload, HshSubmittedQuotes,
        StoredHshAttachment, apply_hsh_download, check_downloadable, download_hsh_quotes,
        hsh_download_not_loaded,
    },
    settings::set_hsh_settings,
    types::{
        HshOrganisationRef, HshQuote, HshQuoteLine, HshQuoteStatus, HshQuoteSummary,
        HshQuoteSummaryStatus, HshTenderRequest, HshTenderRequestStatus, HshWorkflowType,
    },
};
use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    static_files::{StaticFileCategory, StaticFileService},
    sync::test_util_set_is_central_server,
    tender::test_util::{LineQuantity, tender_line_row, tender_logs, tender_row},
    tender_document::{
        RemoveTenderDocumentVersionError, RemoveTenderDocumentVersionInput,
        TENDER_DOCUMENT_TABLE_NAME, remove_version::remove_tender_document_version,
    },
    tender_evaluation::check_evaluation_open,
    tender_quote::{
        delete::{DeleteTenderQuoteError, DeleteTenderQuoteInput, delete_tender_quote},
        update::{UpdateTenderQuoteInput, update_tender_quote},
    },
    tender_supplier::test_util::{
        CUSTOMER_ONLY, NOT_VISIBLE, SUPPLIER_A, SUPPLIER_B, SUPPLIER_C, SUPPLIER_ON_HOLD,
        seed_supplier_names,
    },
};

const TENDER: &str = "hsh_download_tender";
const LINES: [&str; 5] = [
    "hsh_download_line_1",
    "hsh_download_line_2",
    "hsh_download_line_3",
    "hsh_download_line_4",
    "hsh_download_line_5",
];

// The HSH organisations, each linked as the sample suppliers are (scripts/hsh/README.md)
const PACIFIC: &str = "org_pacific";
const ISLAND: &str = "org_island";
const HIDDEN: &str = "org_hidden";
const DUPLICATED: &str = "org_duplicated";
const UNLINKED: &str = "org_unlinked";
const MANUFACTURER: &str = "org_manufacturer";

fn utc(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text).unwrap().to_utc()
}

fn connect(connection: &StorageConnection, url: &str) {
    test_util_set_is_central_server(true);
    set_hsh_settings(
        connection,
        &HshSettings {
            is_enabled: true,
            url: url.to_string(),
            username: "integration".to_string(),
            password: "secret".to_string(),
            ..Default::default()
        },
    )
    .unwrap();
}

fn link(connection: &StorageConnection, name_id: &str, hsh_id: &str) {
    let names = NameRowRepository::new(connection);
    let name = names.find_one_by_id(name_id).unwrap().unwrap();
    names
        .upsert_one(&NameRow {
            hsh_id: Some(hsh_id.to_string()),
            ..name
        })
        .unwrap();
}

/// An uploaded tender on the HSH route at `status`, with five lines, the sample suppliers linked:
/// Pacific to supplier A, Island to supplier B, one organisation to a supplier store A doesn't
/// see, and one to two suppliers (C and the one on hold)
async fn setup(name: &str, status: TenderStatus) -> (ServiceProvider, StorageConnection) {
    let (_, connection, connection_manager, _) = setup_all(name, MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    test_util_set_is_central_server(true);
    let now = Utc::now().naive_utc().with_nanosecond(0).unwrap();
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            advertising_route: Some(TenderAdvertisingRoute::Hsh),
            response_deadline_datetime: Some(now - Duration::hours(1)),
            hsh_uploaded_datetime: Some(now - Duration::days(7)),
            hsh_uploaded_by: Some(mock_user_account_a().id),
            advertised_datetime: (status != TenderStatus::Confirmed)
                .then_some(now - Duration::days(7)),
            ..tender_row(TENDER, 1, status)
        })
        .unwrap();
    let packs = LineQuantity::Packs {
        pack_size: 10.0,
        number_of_packs: 5,
    };
    for (index, id) in LINES.iter().enumerate() {
        let item = if index % 2 == 0 {
            mock_item_a().id
        } else {
            mock_item_b().id
        };
        TenderLineRowRepository::new(&connection)
            .upsert_one(&tender_line_row(id, TENDER, index as i64 + 1, &item, packs))
            .unwrap();
    }
    link(&connection, SUPPLIER_A, PACIFIC);
    link(&connection, SUPPLIER_B, ISLAND);
    link(&connection, NOT_VISIBLE, HIDDEN);
    link(&connection, SUPPLIER_C, DUPLICATED);
    link(&connection, SUPPLIER_ON_HOLD, DUPLICATED);
    (ServiceProvider::new(connection_manager), connection)
}

fn organisation(id: &str, name: &str) -> HshOrganisationRef {
    HshOrganisationRef {
        id: id.to_string(),
        code: format!("{}-CODE", name.to_uppercase()),
        name: name.to_string(),
    }
}

fn quote(id: &str, organisation_id: &str, name: &str, modified: &str) -> HshQuote {
    HshQuote {
        id: id.to_string(),
        tender_request_id: TENDER.to_string(),
        organisation_id: organisation_id.to_string(),
        organisation: Some(organisation(organisation_id, name)),
        status: HshQuoteStatus::Confirmed,
        line_count: 0,
        currency: "USD".to_string(),
        freight_type: "CIF".to_string(),
        supplier_notes: Some(format!("Quote from {name}")),
        created_datetime: utc("2026-11-20T00:00:00Z"),
        modified_datetime: utc(modified),
        finalised_datetime: None,
    }
}

fn line(id: &str, quote_id: &str, tender_line: usize, price: f64, currency: &str) -> HshQuoteLine {
    HshQuoteLine {
        id: id.to_string(),
        quote_id: quote_id.to_string(),
        tender_request_line_id: LINES[tender_line - 1].to_string(),
        item_code: "ITEM".to_string(),
        supplier_item_id: Some(format!("REF-{id}")),
        manufacturer_id: MANUFACTURER.to_string(),
        pack_size: 10.0,
        number_of_packs: 5,
        price_per_pack: price,
        currency: currency.to_string(),
        expiry_period: "24 months".to_string(),
        delivery_lead_time: "6 weeks".to_string(),
        method_of_delivery: "Sea freight".to_string(),
        supplier_notes: format!("Notes on {id}"),
        created_datetime: utc("2026-11-20T00:00:00Z"),
        modified_datetime: utc("2026-11-20T00:00:00Z"),
    }
}

fn summary(organisation_id: &str, name: &str, sent: &str) -> HshQuoteSummary {
    HshQuoteSummary {
        id: format!("summary_{organisation_id}"),
        organisation_id: organisation_id.to_string(),
        organisation: Some(organisation(organisation_id, name)),
        status: HshQuoteSummaryStatus::Confirmed,
        line_count: 0,
        modified_datetime: None,
        invited_datetime: Some(utc(sent)),
        email_sent_at: Some(utc(sent)),
    }
}

/// What the sample suppliers submit: Pacific in USD on lines 1 to 4; Island two products for line
/// 1 and a price of 0 on line 2 in EUR, line 3 in AUD (which open mSupply doesn't have), and line
/// 4 naming a manufacturer HSH doesn't list; and three organisations whose quotes can't load.
/// Nobody quotes for line 5.
fn submitted() -> HshSubmittedQuotes {
    let mut unlisted = line("island_4", "q_island", 4, 3.0, "EUR");
    unlisted.manufacturer_id = ISLAND.to_string();
    HshSubmittedQuotes {
        quotes: vec![
            quote(
                "q_pacific",
                PACIFIC,
                "Pacific Pharma Supplies",
                "2026-11-22T23:30:00Z",
            ),
            quote(
                "q_island",
                ISLAND,
                "Island Medical Distributors",
                "2026-11-23T02:00:00Z",
            ),
            quote(
                "q_hidden",
                HIDDEN,
                "Hidden Supplies",
                "2026-11-23T02:00:00Z",
            ),
            quote(
                "q_duplicated",
                DUPLICATED,
                "Twice Linked",
                "2026-11-23T02:00:00Z",
            ),
            quote(
                "q_unlinked",
                UNLINKED,
                "Reef Health",
                "2026-11-23T02:00:00Z",
            ),
        ],
        lines: vec![
            line("pacific_1", "q_pacific", 1, 4.5, "USD"),
            line("pacific_2", "q_pacific", 2, 5.5, "USD"),
            line("pacific_3", "q_pacific", 3, 6.5, "USD"),
            line("pacific_4", "q_pacific", 4, 7.5, "usd"),
            line("island_1a", "q_island", 1, 7.25, "EUR"),
            line("island_1b", "q_island", 1, 6.1, "EUR"),
            line("island_2", "q_island", 2, 0.0, "EUR"),
            line("island_3", "q_island", 3, 2.0, "AUD"),
            unlisted,
            line("hidden_1", "q_hidden", 1, 1.0, "USD"),
            line("duplicated_1", "q_duplicated", 1, 1.0, "USD"),
            line("unlinked_1", "q_unlinked", 1, 1.0, "USD"),
        ],
        summaries: vec![
            summary(PACIFIC, "Pacific Pharma Supplies", "2026-11-15T01:00:00Z"),
            summary(
                ISLAND,
                "Island Medical Distributors",
                "2026-11-15T01:00:00Z",
            ),
        ],
        manufacturers: HashMap::from([(MANUFACTURER.to_string(), "Global Generics".to_string())]),
        attachments: Vec::new(),
        failed_attachments: Vec::new(),
    }
}

fn context(service_provider: &ServiceProvider) -> ServiceContext {
    service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap()
}

/// The user's time zone: 12 hours ahead, so a quote changed late on the 22nd UTC is the 23rd
fn fiji() -> FixedOffset {
    FixedOffset::east_opt(12 * 3600).unwrap()
}

fn apply(
    service_provider: &ServiceProvider,
    submitted: &HshSubmittedQuotes,
    stored: &[StoredHshAttachment],
) -> HshQuotesDownload {
    apply_hsh_download(
        &context(service_provider),
        &mock_store_a().id,
        TENDER,
        submitted,
        stored,
        &fiji(),
    )
    .unwrap()
}

fn invited(connection: &StorageConnection) -> HashMap<String, TenderSupplierRow> {
    TenderSupplierRowRepository::new(connection)
        .find_many_by_tender_id(TENDER)
        .unwrap()
        .into_iter()
        .map(|supplier| (supplier.supplier_name_id.clone(), supplier))
        .collect()
}

fn quotes_of(connection: &StorageConnection, tender_supplier_id: &str) -> Vec<TenderQuoteRow> {
    let mut quotes = TenderQuoteRepository::new(connection)
        .query_by_filter(
            TenderQuoteFilter::new()
                .tender_supplier_id(EqualFilter::equal_to(tender_supplier_id.to_string())),
        )
        .unwrap();
    quotes.sort_by(|a, b| a.hsh_quote_line_id.cmp(&b.hsh_quote_line_id));
    quotes
}

fn tender(connection: &StorageConnection) -> TenderRow {
    TenderRowRepository::new(connection)
        .find_one_by_id_any_store(TENDER)
        .unwrap()
        .unwrap()
}

#[actix_rt::test]
async fn hsh_download_loads_submitted_quotes() {
    let (service_provider, connection) = setup(
        "hsh_download_loads_submitted_quotes",
        TenderStatus::Advertised,
    )
    .await;
    let download = apply(&service_provider, &submitted(), &[]);
    let suppliers = invited(&connection);

    // covers: OMS-REG-PRCM-HSH-06.2 — each quote goes to the supplier linked to its HSH
    // organisation
    // covers: OMS-REG-PRCM-HSH-06.9 — a linked supplier not invited in open mSupply is added,
    // as added by HSH
    let pacific = &suppliers[SUPPLIER_A];
    let island = &suppliers[SUPPLIER_B];
    assert_eq!(pacific.added_by, TenderSupplierAddedBy::Hsh);
    assert_eq!(island.added_by, TenderSupplierAddedBy::Hsh);
    assert_eq!(suppliers.len(), 2);
    assert_eq!(
        download.added_suppliers,
        vec!["Name SUPB".to_string(), "Name SUPA".to_string()]
    );
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderSupplierAdded).len(),
        2
    );

    // covers: OMS-REG-PRCM-HSH-06.1 — each line of a submitted quote is one quote on the tender
    // line it answers
    let pacific_quotes = quotes_of(&connection, &pacific.id);
    let lines: Vec<&str> = pacific_quotes
        .iter()
        .map(|quote| quote.tender_line_id.as_str())
        .collect();
    assert_eq!(lines, LINES[..4].to_vec());
    let first = &pacific_quotes[0];
    assert_eq!(first.price_per_pack, 4.5);
    assert_eq!(first.currency_id, "currency_a");
    assert_eq!(first.offered_number_of_packs, 5.0);
    assert_eq!(first.offered_pack_size, 10.0);
    assert_eq!(first.supplier_reference.as_deref(), Some("REF-pacific_1"));
    assert_eq!(first.manufacturer, "Global Generics");
    assert_eq!(first.shelf_life, "24 months");
    assert_eq!(first.delivery_time, "6 weeks");
    assert_eq!(first.delivery_method, "Sea freight");
    assert_eq!(
        first.supplier_comment.as_deref(),
        Some("Notes on pacific_1")
    );
    // A lower-case currency code still finds its currency
    assert_eq!(pacific_quotes[3].currency_id, "currency_a");

    // covers: OMS-REG-PRCM-HSH-06.12 — each downloaded quote is marked as from HSH
    assert!(
        pacific_quotes
            .iter()
            .all(|quote| quote.hsh_quote_line_id.is_some())
    );
    assert_eq!(first.hsh_quote_line_id.as_deref(), Some("pacific_1"));

    // covers: OMS-REG-PRCM-HSH-06.4 — two products for one tender line are two quotes on it
    let island_quotes = quotes_of(&connection, &island.id);
    let on_line_1 = island_quotes
        .iter()
        .filter(|quote| quote.tender_line_id == LINES[0])
        .count();
    assert_eq!(on_line_1, 2);

    // covers: OMS-REG-PRCM-HSH-06.5 — a price of 0 loads as 0
    let island_2 = island_quotes
        .iter()
        .find(|quote| quote.hsh_quote_line_id.as_deref() == Some("island_2"))
        .unwrap();
    assert_eq!(island_2.price_per_pack, 0.0);

    // covers: OMS-REG-PRCM-HSH-06.7 — a line in a currency open mSupply doesn't have isn't
    // loaded, and is named; the supplier's other lines load
    assert!(
        !island_quotes
            .iter()
            .any(|quote| quote.hsh_quote_line_id.as_deref() == Some("island_3"))
    );
    assert_eq!(island_quotes.len(), 4);
    assert!(
        download
            .not_loaded
            .contains(&HshNotLoaded::CurrencyMissing {
                currency: "AUD".to_string(),
                supplier: "Name SUPB".to_string(),
                quote_count: 1,
            })
    );

    // covers: OMS-REG-PRCM-HSH-06.8 — a manufacturer HSH doesn't list loads blank, and is said
    let unlisted = island_quotes
        .iter()
        .find(|quote| quote.hsh_quote_line_id.as_deref() == Some("island_4"))
        .unwrap();
    assert_eq!(unlisted.manufacturer, "");
    assert!(
        download
            .not_loaded
            .contains(&HshNotLoaded::ManufacturerNotListed {
                supplier: "Name SUPB".to_string(),
                quote_count: 1,
            })
    );

    // covers: OMS-REG-PRCM-HSH-06.6 — a line nobody quoted for has no quotes
    let on_line_5 = TenderQuoteRepository::new(&connection)
        .query_by_filter(
            TenderQuoteFilter::new().tender_line_id(EqualFilter::equal_to(LINES[4].to_string())),
        )
        .unwrap();
    assert!(on_line_5.is_empty());

    // covers: OMS-REG-PRCM-HSH-06.10 — an organisation linked to no supplier is listed by its
    // HSH name and code, with nothing loaded
    assert!(
        download
            .not_loaded
            .contains(&HshNotLoaded::UnlinkedOrganisation {
                hsh_name: "Reef Health".to_string(),
                hsh_code: "REEF HEALTH-CODE".to_string(),
            })
    );
    // covers: OMS-REG-PRCM-HSH-06.18 — a linked supplier not visible in the tender's store is
    // listed, with nothing loaded
    assert!(
        download
            .not_loaded
            .contains(&HshNotLoaded::SupplierNotVisible {
                hsh_name: "Hidden Supplies".to_string(),
                hsh_code: "HIDDEN SUPPLIES-CODE".to_string(),
                supplier: "Name HIDE".to_string(),
            })
    );
    assert!(!suppliers.contains_key(NOT_VISIBLE));
    // covers: OMS-REG-PRCM-HSH-06.19 — an organisation linked to two suppliers is listed with
    // both, to unlink the wrong one or merge them in legacy mSupply, and nothing is loaded
    // against either. The suppliers are in the order of their ids.
    assert!(
        download
            .not_loaded
            .contains(&HshNotLoaded::SeveralSuppliersLinked {
                hsh_name: "Twice Linked".to_string(),
                hsh_code: "TWICE LINKED-CODE".to_string(),
                suppliers: vec!["Name SUPC".to_string(), "Name HOLD".to_string()],
            })
    );
    assert!(!suppliers.contains_key(SUPPLIER_C));
    assert!(!suppliers.contains_key(SUPPLIER_ON_HOLD));

    // covers: OMS-REG-PRCM-HSH-06.11 — the date responded is when the supplier last changed its
    // submitted quote, in the user's time zone; the date sent is when HSH sent the invitation
    assert_eq!(
        pacific.date_responded,
        Some(NaiveDate::from_ymd_opt(2026, 11, 23).unwrap())
    );
    assert_eq!(
        pacific.date_sent,
        Some(NaiveDate::from_ymd_opt(2026, 11, 15).unwrap())
    );
    assert_eq!(
        pacific.supplier_comment.as_deref(),
        Some("Quote from Pacific Pharma Supplies")
    );

    assert_eq!(download.submitted_supplier_count, 5);
    assert_eq!(download.supplier_count, 2);
    assert_eq!(download.quote_count, 8);

    // covers: OMS-REG-PRCM-HSH-04.4 — the first download that loads a quote moves the tender to
    // Responses Received, with the exchange rates of the time
    let after = tender(&connection);
    assert_eq!(after.status, TenderStatus::ResponsesReceived);
    assert!(after.responses_received_datetime.is_some());
    let rates = TenderExchangeRateRepository::new(&connection)
        .query_by_filter(
            TenderExchangeRateFilter::new().tender_id(EqualFilter::equal_to(TENDER.to_string())),
        )
        .unwrap();
    assert!(rates.iter().any(|rate| rate.currency_id == "currency_b"));

    // covers: OMS-REG-PRCM-HSH-06.15 — the download is logged with what it loaded and what it
    // couldn't
    let logs = tender_logs(
        &connection,
        TENDER,
        ActivityLogType::TenderQuotesDownloadedFromHsh,
    );
    assert_eq!(logs.len(), 1);
    let logged: Value = serde_json::from_str(logs[0].changed_to.as_ref().unwrap()).unwrap();
    assert_eq!(logged["supplier-count"], 2);
    assert_eq!(logged["quote-count"], 8);
    let reasons: Vec<&str> = logged["not-loaded"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| entry["reason"].as_str().unwrap())
        .collect();
    for reason in [
        "unlinked-organisation",
        "supplier-not-visible",
        "several-suppliers-linked",
        "currency-missing",
        "manufacturer-not-listed",
    ] {
        assert!(reasons.contains(&reason), "{reason} in {reasons:?}");
    }
}

#[actix_rt::test]
async fn hsh_download_again_loads_only_whats_new() {
    let (service_provider, connection) = setup(
        "hsh_download_again_loads_only_whats_new",
        TenderStatus::Advertised,
    )
    .await;
    apply(&service_provider, &submitted(), &[]);
    let island = invited(&connection)[SUPPLIER_B].clone();

    // A user changes a downloaded quote, with a reason
    // covers: OMS-REG-PRCM-HSH-05.10 — a quote downloaded from HSH can be changed, with a reason
    let changed = quotes_of(&connection, &island.id)[0].clone();
    update_tender_quote(
        &context(&service_provider),
        &mock_store_a().id,
        UpdateTenderQuoteInput {
            id: changed.id.clone(),
            price_per_pack: Some(99.0),
            reason: "Corrected after a call".to_string(),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderQuoteChanged).len(),
        1
    );

    // AUD is added, and the quotes are downloaded again
    CurrencyRowRepository::new(&connection)
        .upsert_one(&CurrencyRow {
            id: "currency_aud".to_string(),
            code: "AUD".to_string(),
            rate: 1.4,
            is_active: true,
            ..Default::default()
        })
        .unwrap();
    let again = apply(&service_provider, &submitted(), &[]);

    // covers: OMS-REG-PRCM-HSH-06.14 — only the line not loaded before loads, nothing is
    // duplicated, and the change made to a downloaded quote is kept
    assert_eq!(again.quote_count, 1);
    assert!(again.added_suppliers.is_empty());
    let island_quotes = quotes_of(&connection, &island.id);
    assert_eq!(island_quotes.len(), 5);
    let kept = island_quotes
        .iter()
        .find(|quote| quote.id == changed.id)
        .unwrap();
    assert_eq!(kept.price_per_pack, 99.0);
    assert_eq!(
        quotes_of(&connection, &invited(&connection)[SUPPLIER_A].id).len(),
        4
    );
    // The new currency gets its rate
    let rates = TenderExchangeRateRepository::new(&connection)
        .query_by_filter(
            TenderExchangeRateFilter::new().tender_id(EqualFilter::equal_to(TENDER.to_string())),
        )
        .unwrap();
    assert!(rates.iter().any(|rate| rate.currency_id == "currency_aud"));
    // It stays at Responses Received, and is logged again
    assert_eq!(tender(&connection).status, TenderStatus::ResponsesReceived);
    assert_eq!(
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderResponsesReceived
        )
        .len(),
        1
    );
    assert_eq!(
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderQuotesDownloadedFromHsh
        )
        .len(),
        2
    );

    // A third download loads nothing new, but still can't load the organisations it couldn't
    // before, so it's logged with them
    // covers: OMS-REG-PRCM-HSH-06.15
    let nothing = apply(&service_provider, &submitted(), &[]);
    assert_eq!(nothing.quote_count, 0);
    assert!(!nothing.not_loaded.is_empty());
    assert_eq!(
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderQuotesDownloadedFromHsh
        )
        .len(),
        3
    );
}

#[actix_rt::test]
async fn hsh_download_keeps_what_it_couldnt_load_until_a_later_download_loads_it() {
    let (service_provider, connection) = setup(
        "hsh_download_keeps_what_it_couldnt_load",
        TenderStatus::Advertised,
    )
    .await;
    let is_twice_linked = |item: &HshNotLoaded| {
        matches!(item, HshNotLoaded::SeveralSuppliersLinked { hsh_name, .. }
            if hsh_name == "Twice Linked")
    };
    let reef = HshNotLoaded::UnlinkedOrganisation {
        hsh_name: "Reef Health".to_string(),
        hsh_code: "REEF HEALTH-CODE".to_string(),
    };
    // Before any download there is nothing to list
    assert!(hsh_download_not_loaded(&tender(&connection)).is_empty());

    // covers: OMS-REG-PRCM-HSH-06.31 — what the download couldn't load is kept on the tender, so
    // it is listed after the tab is left and opened again
    let first = apply(&service_provider, &submitted(), &[]);
    let kept = hsh_download_not_loaded(&tender(&connection));
    assert_eq!(kept, first.not_loaded);
    assert!(kept.contains(&reef));
    assert!(kept.iter().any(is_twice_linked));

    // The duplicate is merged in legacy mSupply, so one supplier is linked, and the quotes are
    // downloaded again
    let names = NameRowRepository::new(&connection);
    let on_hold = names.find_one_by_id(SUPPLIER_ON_HOLD).unwrap().unwrap();
    names
        .upsert_one(&NameRow {
            hsh_id: None,
            ..on_hold
        })
        .unwrap();
    let again = apply(&service_provider, &submitted(), &[]);
    assert!(again.quote_count > 0);

    // covers: OMS-REG-PRCM-HSH-06.32 — what it now loads is no longer listed; what it still
    // can't load stays
    let kept = hsh_download_not_loaded(&tender(&connection));
    assert_eq!(kept, again.not_loaded);
    assert!(!kept.iter().any(is_twice_linked));
    assert!(kept.contains(&reef));

    // covers: OMS-REG-PRCM-HSH-06.33 — a download that finds nothing to list clears the list,
    // even when it loads nothing new and so isn't logged
    let logged = tender_logs(
        &connection,
        TENDER,
        ActivityLogType::TenderQuotesDownloadedFromHsh,
    )
    .len();
    let only_pacific = HshSubmittedQuotes {
        quotes: submitted()
            .quotes
            .into_iter()
            .filter(|quote| quote.organisation_id == PACIFIC)
            .collect(),
        lines: submitted()
            .lines
            .into_iter()
            .filter(|line| line.quote_id == "q_pacific")
            .collect(),
        ..submitted()
    };
    let clean = apply(&service_provider, &only_pacific, &[]);
    assert!(clean.not_loaded.is_empty());
    assert_eq!(clean.quote_count, 0);
    assert_eq!(tender(&connection).hsh_download_not_loaded, None);
    assert!(hsh_download_not_loaded(&clean.tender).is_empty());
    assert_eq!(
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderQuotesDownloadedFromHsh
        )
        .len(),
        logged
    );
}

#[actix_rt::test]
async fn hsh_download_lists_a_linked_name_that_isnt_a_supplier_of_the_store() {
    let (service_provider, connection) = setup(
        "hsh_download_linked_name_not_a_supplier",
        TenderStatus::Advertised,
    )
    .await;
    // Visible in the store, but joined to it as a customer only
    link(&connection, CUSTOMER_ONLY, "org_customer");
    let submitted = HshSubmittedQuotes {
        quotes: vec![quote(
            "q_customer",
            "org_customer",
            "Customer Pharmacy",
            "2026-11-23T02:00:00Z",
        )],
        lines: vec![line("customer_1", "q_customer", 1, 1.0, "USD")],
        summaries: vec![summary(
            "org_customer",
            "Customer Pharmacy",
            "2026-11-15T01:00:00Z",
        )],
        manufacturers: HashMap::from([(MANUFACTURER.to_string(), "Global Generics".to_string())]),
        ..Default::default()
    };
    let download = apply(&service_provider, &submitted, &[]);

    // covers: OMS-REG-PRCM-HSH-06.18 — a linked name that is visible in the store but isn't
    // marked as a supplier there is listed the same way, with nothing loaded
    assert_eq!(download.quote_count, 0);
    assert!(download.not_loaded.iter().any(|reason| matches!(
        reason,
        HshNotLoaded::SupplierNotVisible { supplier, .. } if supplier == "Name CUST"
    )));
    assert!(!invited(&connection).contains_key(CUSTOMER_ONLY));
}

#[actix_rt::test]
async fn hsh_download_that_loads_nothing_but_adds_a_supplier_is_logged() {
    let (service_provider, connection) = setup(
        "hsh_download_loads_nothing_adds_supplier",
        TenderStatus::Advertised,
    )
    .await;
    // Island's only line is in AUD, which open mSupply doesn't have
    let aud_only = HshSubmittedQuotes {
        quotes: vec![quote(
            "q_island",
            ISLAND,
            "Island Medical Distributors",
            "2026-11-23T02:00:00Z",
        )],
        lines: vec![line("island_3", "q_island", 3, 2.0, "AUD")],
        summaries: vec![summary(
            ISLAND,
            "Island Medical Distributors",
            "2026-11-15T01:00:00Z",
        )],
        manufacturers: HashMap::from([(MANUFACTURER.to_string(), "Global Generics".to_string())]),
        ..Default::default()
    };
    let download = apply(&service_provider, &aud_only, &[]);

    // covers: OMS-REG-PRCM-HSH-06.15 — a download that loads no quote is still logged when it
    // couldn't load something, so the reason stays on record; the tender stays Advertised
    assert_eq!(download.quote_count, 0);
    assert!(
        download
            .not_loaded
            .iter()
            .any(|reason| matches!(reason, HshNotLoaded::CurrencyMissing { .. }))
    );
    assert_eq!(tender(&connection).status, TenderStatus::Advertised);
    let logs = tender_logs(
        &connection,
        TENDER,
        ActivityLogType::TenderQuotesDownloadedFromHsh,
    );
    assert_eq!(logs.len(), 1);
    assert!(
        logs[0]
            .changed_to
            .as_deref()
            .unwrap_or_default()
            .contains("AUD")
    );
}

#[actix_rt::test]
async fn hsh_download_with_no_submitted_quotes_leaves_the_tender_advertised() {
    let (service_provider, connection) =
        setup("hsh_download_no_submitted_quotes", TenderStatus::Advertised).await;
    // covers: OMS-REG-PRCM-HSH-04.5 — a download that finds no submitted quotes leaves the
    // tender Advertised, and says so
    let download = apply(&service_provider, &HshSubmittedQuotes::default(), &[]);
    assert_eq!(download.submitted_supplier_count, 0);
    assert_eq!(download.quote_count, 0);
    assert_eq!(tender(&connection).status, TenderStatus::Advertised);
    assert!(
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderQuotesDownloadedFromHsh
        )
        .is_empty()
    );
}

#[actix_rt::test]
async fn hsh_download_keeps_an_invited_suppliers_details() {
    let (service_provider, connection) = setup(
        "hsh_download_keeps_invited_details",
        TenderStatus::Advertised,
    )
    .await;
    // Supplier A was invited before the route was HSH, and has its own comment and dates
    let invited_row = TenderSupplierRow {
        id: "invited_pacific".to_string(),
        tender_id: TENDER.to_string(),
        supplier_name_id: SUPPLIER_A.to_string(),
        added_by: TenderSupplierAddedBy::User,
        date_sent: Some(NaiveDate::from_ymd_opt(2026, 11, 10).unwrap()),
        valid_until_date: Some(NaiveDate::from_ymd_opt(2026, 11, 20).unwrap()),
        supplier_comment: Some("Typed in".to_string()),
        ..Default::default()
    };
    TenderSupplierRowRepository::new(&connection)
        .upsert_one(&invited_row)
        .unwrap();

    let download = apply(&service_provider, &submitted(), &[]);
    let pacific = invited(&connection)[SUPPLIER_A].clone();
    // The invited supplier gets the quotes, and isn't added again
    assert_eq!(pacific.id, "invited_pacific");
    assert_eq!(pacific.added_by, TenderSupplierAddedBy::User);
    assert!(!download.added_suppliers.contains(&"Name SUPA".to_string()));
    assert_eq!(quotes_of(&connection, &pacific.id).len(), 4);
    // Its date sent and comment are kept, and a date responded on or after the valid-until date
    // would break its rules, so none is filled
    assert_eq!(pacific.date_sent, invited_row.date_sent);
    assert_eq!(pacific.supplier_comment.as_deref(), Some("Typed in"));
    assert_eq!(pacific.date_responded, None);
}

/// The quotes with one attachment to Pacific's quote, as kept on this server
fn with_attachment() -> (HshSubmittedQuotes, Vec<StoredHshAttachment>) {
    let attachment = HshAttachment {
        hsh_file_id: "hsh_file_1".to_string(),
        quote_id: "q_pacific".to_string(),
        file_name: "certificate.pdf".to_string(),
        mime_type: Some("application/pdf".to_string()),
        bytes: b"%PDF".to_vec(),
    };
    let stored = StoredHshAttachment {
        hsh_file_id: attachment.hsh_file_id.clone(),
        document_id: "hsh_document_1".to_string(),
        file_id: "hsh_document_1_v1".to_string(),
        total_bytes: 4,
        path: "unused".to_string(),
    };
    (
        HshSubmittedQuotes {
            attachments: vec![attachment],
            ..submitted()
        },
        vec![stored],
    )
}

#[actix_rt::test]
async fn hsh_download_keeps_attachments_and_locks_what_came_from_hsh() {
    let (service_provider, connection) = setup(
        "hsh_download_attachments_and_locks",
        TenderStatus::Advertised,
    )
    .await;
    let (with_attachment, stored) = with_attachment();
    let download = apply(&service_provider, &with_attachment, &stored);
    let pacific = invited(&connection)[SUPPLIER_A].clone();

    // covers: OMS-REG-PRCM-HSH-06.17 — a supplier's attachments are added to its documents,
    // marked as from HSH
    assert_eq!(download.document_count, 1);
    let documents = TenderDocumentRepository::new(&connection)
        .query_by_filter(
            TenderDocumentFilter::new()
                .tender_supplier_id(EqualFilter::equal_to(pacific.id.clone())),
        )
        .unwrap();
    assert_eq!(documents.len(), 1);
    assert_eq!(documents[0].purpose, TenderDocumentPurpose::FromSupplier);
    assert_eq!(documents[0].hsh_file_id.as_deref(), Some("hsh_file_1"));
    let version = TenderDocumentVersionRowRepository::new(&connection)
        .find_one_by_id_any_store("hsh_document_1_v1")
        .unwrap()
        .unwrap();
    assert_eq!(version.tender_document_id, documents[0].id);
    assert_eq!(version.file_name, "certificate.pdf");

    // Downloading again doesn't add the file twice
    let again = apply(&service_provider, &with_attachment, &stored);
    assert_eq!(again.document_count, 0);

    // covers: OMS-REG-PRCM-HSH-05.11 — removing the version downloaded from HSH is rejected
    assert_eq!(
        remove_tender_document_version(
            &context(&service_provider),
            &mock_store_a().id,
            RemoveTenderDocumentVersionInput {
                id: "hsh_document_1_v1".to_string(),
            },
        ),
        Err(RemoveTenderDocumentVersionError::DownloadedFromHsh)
    );
    // A version a user adds after it can be removed
    TenderDocumentVersionRowRepository::new(&connection)
        .upsert_one(&TenderDocumentVersionRow {
            id: "hsh_document_1_v2".to_string(),
            tender_document_id: "hsh_document_1".to_string(),
            file_name: "certificate.pdf".to_string(),
            created_datetime: Utc::now().naive_utc() + Duration::seconds(5),
            created_by: mock_user_account_a().id,
            ..Default::default()
        })
        .unwrap();
    assert!(
        remove_tender_document_version(
            &context(&service_provider),
            &mock_store_a().id,
            RemoveTenderDocumentVersionInput {
                id: "hsh_document_1_v2".to_string(),
            },
        )
        .is_ok()
    );

    // covers: OMS-REG-PRCM-HSH-05.8 — deleting a quote downloaded from HSH is rejected
    let quote = quotes_of(&connection, &pacific.id)[0].clone();
    assert_eq!(
        delete_tender_quote(
            &context(&service_provider),
            &mock_store_a().id,
            DeleteTenderQuoteInput {
                id: quote.id.clone(),
                reason: "Wrong supplier".to_string(),
            },
        ),
        Err(DeleteTenderQuoteError::DownloadedFromHsh)
    );
    assert!(
        TenderQuoteRowRepository::new(&connection)
            .find_one_by_id_any_store(&quote.id)
            .unwrap()
            .is_some()
    );
}

#[actix_rt::test]
async fn hsh_download_is_refused_on_a_finalised_tender() {
    let (service_provider, _connection) =
        setup("hsh_download_refused_finalised", TenderStatus::Finalised).await;
    assert_eq!(
        apply_hsh_download(
            &context(&service_provider),
            &mock_store_a().id,
            TENDER,
            &submitted(),
            &[],
            &fiji(),
        ),
        Err(DownloadHshQuotesError::TenderIsFinalised)
    );
}

#[actix_rt::test]
async fn hsh_download_is_refused_on_a_tender_in_planning() {
    let (service_provider, connection) =
        setup("hsh_download_refused_planning", TenderStatus::Planning).await;
    // covers: OMS-REG-PRCM-HSH-06.23 — a tender in Planning isn't on HSH to download from, even
    // if it was uploaded once: nothing is asked of HSH, and nothing is loaded
    connect(&connection, "http://localhost:1");
    assert_eq!(
        download_hsh_quotes(
            &service_provider,
            &mock_store_a().id,
            &mock_user_account_a().id,
            TENDER,
            "unused",
            fiji(),
        )
        .await,
        Err(DownloadHshQuotesError::TenderInPlanning)
    );
    assert_eq!(
        apply_hsh_download(
            &context(&service_provider),
            &mock_store_a().id,
            TENDER,
            &submitted(),
            &[],
            &fiji(),
        ),
        Err(DownloadHshQuotesError::TenderInPlanning)
    );
    assert!(invited(&connection).is_empty());
    assert_eq!(tender(&connection).status, TenderStatus::Planning);
}

/// A quote on another tender that already holds `hsh_quote_line_id`, so saving that HSH quote line
/// again fails part way through a download (a quote line's id is unique across every tender)
fn hold_quote_line_on_another_tender(connection: &StorageConnection, hsh_quote_line_id: &str) {
    TenderRowRepository::new(connection)
        .upsert_one(&tender_row(
            "hsh_download_other",
            2,
            TenderStatus::Evaluation,
        ))
        .unwrap();
    let packs = LineQuantity::Packs {
        pack_size: 10.0,
        number_of_packs: 5,
    };
    TenderLineRowRepository::new(connection)
        .upsert_one(&tender_line_row(
            "hsh_download_other_line",
            "hsh_download_other",
            1,
            &mock_item_a().id,
            packs,
        ))
        .unwrap();
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&TenderSupplierRow {
            id: "hsh_download_other_supplier".to_string(),
            tender_id: "hsh_download_other".to_string(),
            supplier_name_id: SUPPLIER_A.to_string(),
            added_by: TenderSupplierAddedBy::Hsh,
            ..Default::default()
        })
        .unwrap();
    TenderQuoteRowRepository::new(connection)
        .upsert_one(&TenderQuoteRow {
            id: "hsh_download_other_quote".to_string(),
            tender_supplier_id: "hsh_download_other_supplier".to_string(),
            tender_line_id: "hsh_download_other_line".to_string(),
            offered_number_of_packs: 5.0,
            offered_pack_size: 10.0,
            price_per_pack: 1.0,
            currency_id: "currency_a".to_string(),
            hsh_quote_line_id: Some(hsh_quote_line_id.to_string()),
            ..Default::default()
        })
        .unwrap();
}

#[actix_rt::test]
async fn hsh_download_loads_every_supplier_or_none() {
    let (service_provider, connection) = setup(
        "hsh_download_every_supplier_or_none",
        TenderStatus::Advertised,
    )
    .await;
    // Island's lines save first, by its HSH name; Pacific's last line then fails to save
    hold_quote_line_on_another_tender(&connection, "pacific_4");
    let (with_attachment, stored) = with_attachment();
    let result = apply_hsh_download(
        &context(&service_provider),
        &mock_store_a().id,
        TENDER,
        &with_attachment,
        &stored,
        &fiji(),
    );

    // covers: OMS-REG-PRCM-HSH-06.24 — a download that fails after the bids and lines are read
    // loads nothing: no supplier, quote or document is kept, the tender stays where it was and
    // nothing is logged
    assert!(
        matches!(result, Err(DownloadHshQuotesError::DatabaseError(_))),
        "{result:?}"
    );
    assert!(invited(&connection).is_empty());
    let on_tender = TenderQuoteRepository::new(&connection)
        .query_by_filter(
            TenderQuoteFilter::new().tender_id(EqualFilter::equal_to(TENDER.to_string())),
        )
        .unwrap();
    assert!(on_tender.is_empty());
    let documents = TenderDocumentRepository::new(&connection)
        .query_by_filter(
            TenderDocumentFilter::new().tender_id(EqualFilter::equal_to(TENDER.to_string())),
        )
        .unwrap();
    assert!(documents.is_empty());
    assert_eq!(tender(&connection).status, TenderStatus::Advertised);
    assert!(
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderQuotesDownloadedFromHsh
        )
        .is_empty()
    );
    assert!(tender_logs(&connection, TENDER, ActivityLogType::TenderSupplierAdded).is_empty());
}

#[actix_rt::test]
async fn hsh_download_holds_back_lines_it_cant_use() {
    let (service_provider, connection) =
        setup("hsh_download_lines_it_cant_use", TenderStatus::Advertised).await;
    let mut no_packs = line("pacific_none", "q_pacific", 1, 4.5, "USD");
    no_packs.number_of_packs = 0;
    let mut empty_packs = line("pacific_empty", "q_pacific", 2, 4.5, "USD");
    empty_packs.pack_size = 0.0;
    let mut negative = line("pacific_negative", "q_pacific", 3, -1.0, "USD");
    negative.pack_size = -10.0;
    let not_a_number = line("pacific_nan", "q_pacific", 4, f64::NAN, "USD");
    let mut not_on_tender = line("pacific_gone", "q_pacific", 1, 4.5, "USD");
    not_on_tender.tender_request_line_id = "a_line_hsh_made_up".to_string();
    let submitted = HshSubmittedQuotes {
        quotes: vec![quote(
            "q_pacific",
            PACIFIC,
            "Pacific Pharma Supplies",
            "2026-11-22T23:30:00Z",
        )],
        lines: vec![
            no_packs,
            empty_packs,
            negative,
            not_a_number,
            not_on_tender,
            line("pacific_donated", "q_pacific", 5, 0.0, "USD"),
        ],
        manufacturers: HashMap::from([(MANUFACTURER.to_string(), "Global Generics".to_string())]),
        ..Default::default()
    };
    let download = apply(&service_provider, &submitted, &[]);

    // covers: OMS-REG-PRCM-HSH-06.21 — lines with no packs, an empty or negative pack size, or a
    // price that is negative or not a number aren't loaded, and are listed; a price of 0 loads
    // covers: OMS-REG-PRCM-HSH-06.22 — a line for a tender line the tender doesn't have isn't
    // loaded, and is listed
    let quotes = quotes_of(&connection, &invited(&connection)[SUPPLIER_A].id);
    let loaded: Vec<&str> = quotes
        .iter()
        .filter_map(|quote| quote.hsh_quote_line_id.as_deref())
        .collect();
    assert_eq!(loaded, vec!["pacific_donated"]);
    assert_eq!(quotes[0].price_per_pack, 0.0);
    assert_eq!(
        download.not_loaded,
        vec![
            HshNotLoaded::TenderLineNotFound {
                supplier: "Name SUPA".to_string(),
                quote_count: 1,
            },
            HshNotLoaded::FiguresNotUsable {
                supplier: "Name SUPA".to_string(),
                quote_count: 4,
            },
        ]
    );
    let logs = tender_logs(
        &connection,
        TENDER,
        ActivityLogType::TenderQuotesDownloadedFromHsh,
    );
    let logged = logs[0].changed_to.as_deref().unwrap_or_default();
    assert!(logged.contains("figures-not-usable"), "{logged}");
    assert!(logged.contains("tender-line-not-found"), "{logged}");
}

#[actix_rt::test]
async fn hsh_download_loads_delivery_and_manufacturer_as_the_supplier_wrote_them() {
    let (service_provider, connection) =
        setup("hsh_download_keeps_hshs_words", TenderStatus::Advertised).await;
    let mut courier = line("pacific_courier", "q_pacific", 1, 4.5, "USD");
    courier.delivery_lead_time = "3 months".to_string();
    courier.method_of_delivery = "Courier".to_string();
    let mut on_request = line("pacific_on_request", "q_pacific", 2, 4.5, "USD");
    on_request.delivery_lead_time = "On request".to_string();
    on_request.method_of_delivery = "".to_string();
    let mut by_air = line("pacific_by_air", "q_pacific", 3, 4.5, "USD");
    by_air.delivery_lead_time = " 10 days ".to_string();
    by_air.method_of_delivery = " air ".to_string();
    by_air.manufacturer_id = "hsh_store_b".to_string();
    let submitted = HshSubmittedQuotes {
        quotes: vec![quote(
            "q_pacific",
            PACIFIC,
            "Pacific Pharma Supplies",
            "2026-11-22T23:30:00Z",
        )],
        lines: vec![courier, on_request, by_air],
        manufacturers: HashMap::from([
            (MANUFACTURER.to_string(), "Global Generics".to_string()),
            ("hsh_store_b".to_string(), "store  B".to_string()),
        ]),
        ..Default::default()
    };
    apply(&service_provider, &submitted, &[]);
    let quotes = quotes_of(&connection, &invited(&connection)[SUPPLIER_A].id);

    // covers: OMS-REG-PRCM-HSH-06.26 — the lead time and the method load as the supplier wrote
    // them, as a template's do: the method as SEA, AIR or ROAD when it names one of them
    let downloaded = |hsh_line: &str| {
        quotes
            .iter()
            .find(|quote| quote.hsh_quote_line_id.as_deref() == Some(hsh_line))
            .unwrap()
    };
    let courier = downloaded("pacific_courier");
    assert_eq!(courier.delivery_time, "3 months");
    assert_eq!(courier.delivery_method, "Courier");
    let on_request = downloaded("pacific_on_request");
    assert_eq!(on_request.delivery_time, "On request");
    assert_eq!(on_request.delivery_method, "");
    let by_air = downloaded("pacific_by_air");
    assert_eq!(by_air.delivery_time, "10 days");
    assert_eq!(by_air.delivery_method, "AIR");

    // covers: OMS-REG-PRCM-SRC-07.36 — the manufacturer links to open mSupply's of that name,
    // ignoring capitals and extra spaces, and keeps HSH's words; one with no such name has no link
    assert_eq!(by_air.manufacturer, "store  B");
    assert_eq!(by_air.manufacturer_id, Some(mock_name_store_b().id));
    assert_eq!(courier.manufacturer_id, None);
}

#[actix_rt::test]
async fn hsh_download_into_evaluation_and_negotiation_adds_each_new_rate() {
    for status in [TenderStatus::Evaluation, TenderStatus::NegotiationAndAward] {
        let (service_provider, connection) = setup(
            &format!("hsh_download_into_{status:?}").to_lowercase(),
            status,
        )
        .await;
        let confirmed = Utc::now().naive_utc().with_nanosecond(0).unwrap();
        TenderRowRepository::new(&connection)
            .upsert_one(&TenderRow {
                exchange_rates_confirmed_datetime: Some(confirmed),
                ..tender(&connection)
            })
            .unwrap();
        let download = apply(&service_provider, &submitted(), &[]);

        // covers: OMS-REG-PRCM-HSH-06.25 — a download after Responses Received leaves the tender
        // at its status, adds a rate for each new currency, and the rates must be confirmed again
        assert_eq!(download.quote_count, 8, "{status:?}");
        let after = tender(&connection);
        assert_eq!(after.status, status);
        assert_eq!(after.exchange_rates_confirmed_datetime, None, "{status:?}");
        let rates = TenderExchangeRateRepository::new(&connection)
            .query_by_filter(
                TenderExchangeRateFilter::new()
                    .tender_id(EqualFilter::equal_to(TENDER.to_string())),
            )
            .unwrap();
        assert!(rates.iter().any(|rate| rate.currency_id == "currency_b"));
        assert!(
            tender_logs(
                &connection,
                TENDER,
                ActivityLogType::TenderResponsesReceived
            )
            .is_empty()
        );
    }
}

fn tender_request(
    status: HshTenderRequestStatus,
    workflow_type: HshWorkflowType,
    quotes_downloadable: bool,
) -> HshTenderRequest {
    HshTenderRequest {
        id: TENDER.to_string(),
        description: "Gloves".to_string(),
        status,
        created_datetime: utc("2026-11-20T00:00:00Z"),
        modified_datetime: utc("2026-11-20T00:00:00Z"),
        published_datetime: Some(utc("2026-11-20T00:00:00Z")),
        closing_datetime: utc("2026-12-20T03:00:00Z"),
        organisation_id: "purchaser_org".to_string(),
        line_count: 5,
        incoterm: None,
        workflow_type,
        quotes_downloadable,
    }
}

#[test]
fn hsh_download_waits_for_hsh_to_close_and_release_the_quotes() {
    // covers: OMS-REG-PRCM-HSH-06.13 — before HSH has closed the tender, the download is refused
    // with when quotes close
    assert_eq!(
        check_downloadable(&tender_request(
            HshTenderRequestStatus::Open,
            HshWorkflowType::Standard,
            false,
        )),
        Err(DownloadHshQuotesError::NotClosedOnHsh {
            status: HshTenderRequestStatus::Open,
            closing_datetime: utc("2026-12-20T03:00:00Z"),
        })
    );
    // covers: OMS-REG-PRCM-HSH-06.16 — a Governance tender whose quotes aren't released is
    // refused, saying so
    assert_eq!(
        check_downloadable(&tender_request(
            HshTenderRequestStatus::Closed,
            HshWorkflowType::Governance,
            false,
        )),
        Err(DownloadHshQuotesError::QuotesNotReleased)
    );
    assert_eq!(
        check_downloadable(&tender_request(
            HshTenderRequestStatus::Closed,
            HshWorkflowType::Governance,
            true,
        )),
        Ok(())
    );
}

/// A mock HSH answering the purchaser's reads for a closed tender: one submitted quote, a draft
/// and a withdrawn one, and an attachment
fn mock_hsh(server: &MockServer, status: &str) {
    mock_hsh_closing(server, status, "2026-12-20T03:00:00Z");
}

/// As `mock_hsh`, with HSH's closing date at `closing`
fn mock_hsh_closing(server: &MockServer, status: &str, closing: &str) {
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken");
        then.status(200)
            .json_body(json!({ "data": { "authToken": { "token": "t1" } } }));
    });
    server.mock(|when, then| {
        when.method(POST).path("/graphql").body_includes("query Me");
        then.status(200).json_body(json!({ "data": { "me": {
            "id": "user", "username": "integration", "displayName": "Integration",
            "organisation": { "id": "purchaser_org", "code": "MOH", "name": "Ministry of Health" }
        } } }));
    });
    let request = json!({
        "id": TENDER, "description": "Gloves", "status": status,
        "createdDatetime": "2026-11-20T00:00:00Z", "modifiedDatetime": "2026-11-20T00:00:00Z",
        "publishedDatetime": "2026-11-20T00:00:00Z", "closingDatetime": closing,
        "organisationId": "purchaser_org", "lineCount": 5, "incoterm": null,
        "workflowType": "STANDARD", "quotesDownloadable": status == "CLOSED"
    });
    server.mock(move |when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query TenderRequests(");
        then.status(200)
            .json_body(json!({ "data": { "tenderRequests": {
            "totalCount": 1, "nodes": [request]
        } } }));
    });
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query QuoteSummary(");
        then.status(200)
            .json_body(json!({ "data": { "quoteSummary": {
            "totalCount": 0, "nodes": []
        } } }));
    });
    let hsh_quote = |id: &str, organisation_id: &str, name: &str, status: &str| {
        json!({
            "id": id, "tenderRequestId": TENDER, "organisationId": organisation_id,
            "organisation": { "id": organisation_id, "code": name, "name": name },
            "status": status, "lineCount": 1, "currency": "USD", "freightType": "CIF",
            "supplierNotes": null, "createdDatetime": "2026-11-20T00:00:00Z",
            "modifiedDatetime": "2026-11-21T00:00:00Z", "finalisedDatetime": null
        })
    };
    let quotes = json!([
        hsh_quote("q_pacific", PACIFIC, "Pacific", "CONFIRMED"),
        hsh_quote("q_island", ISLAND, "Island", "DRAFT"),
        hsh_quote("q_unlinked", UNLINKED, "Reef", "WITHDRAWN"),
    ]);
    server.mock(move |when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query Quotes(");
        then.status(200).json_body(json!({ "data": { "quotes": {
            "totalCount": 3, "nodes": quotes
        } } }));
    });
    // Asked for the submitted quote's lines only
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query QuoteLines(")
            .body_includes("\"quoteIds\":[\"q_pacific\"]");
        then.status(200).json_body(json!({ "data": { "quoteLines": {
            "totalCount": 1, "nodes": [{
                "id": "pacific_1", "quoteId": "q_pacific", "tenderRequestLineId": LINES[0],
                "itemCode": "ITEM", "supplierItemId": "PP-1", "manufacturerId": MANUFACTURER,
                "packSize": 10.0, "numberOfPacks": 5, "pricePerPack": 4.5, "currency": "USD",
                "expiryPeriod": "24 months", "deliveryLeadTime": "14 days",
                "methodOfDelivery": "Air", "supplierNotes": "",
                "createdDatetime": "2026-11-20T00:00:00Z", "modifiedDatetime": "2026-11-20T00:00:00Z"
            }]
        } } }));
    });
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query OrganisationsByTenderRequest(");
        let organisation = |id: &str, is_manufacturer: bool| {
            json!({
                "id": id, "code": id, "name": "Global Generics", "isSupplier": !is_manufacturer,
                "isManufacturer": is_manufacturer, "isCustomer": false, "contactName": null,
                "email": null, "phone": null, "website": null, "country": null,
                "postalAddress": null, "operatingAddress": null
            })
        };
        then.status(200)
            .json_body(json!({ "data": { "organisationsByTenderRequest": {
            "__typename": "OrganisationsByTenderRequestNode",
            "suppliers": { "totalCount": 0, "nodes": [] },
            "manufacturers": { "totalCount": 1, "nodes": [organisation(MANUFACTURER, true)] }
        } } }));
    });
}

/// The attachments HSH lists for the submitted quote: each file's id and name, and the status HSH
/// answers its file with
fn mock_attachments(server: &MockServer, files: &[(&str, &str, u16)]) {
    let nodes: Vec<Value> = files
        .iter()
        .map(|(id, file_name, _)| {
            json!({
                "id": id, "quoteId": "q_pacific", "fileName": file_name,
                "contentType": "application/pdf", "description": "Certificate"
            })
        })
        .collect();
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query QuoteUploads(");
        then.status(200)
            .json_body(json!({ "data": { "quoteUploadsByTenderRequestId": {
            "totalCount": nodes.len(), "nodes": nodes
        } } }));
    });
    for (id, _, status) in files {
        server.mock(|when, then| {
            when.method(GET)
                .path("/files/quotes/q_pacific")
                .query_param("id", *id);
            then.status(*status).body("%PDF-1.4");
        });
    }
}

/// The certificate HSH gives with the submitted quote
const CERTIFICATE: (&str, &str, u16) = ("hsh_file_1", "certificate.pdf", 200);

#[actix_rt::test]
async fn hsh_download_against_a_mock_hsh() {
    let (service_provider, connection) =
        setup("hsh_download_against_a_mock_hsh", TenderStatus::Confirmed).await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    mock_hsh(&server, "CLOSED");
    mock_attachments(&server, &[CERTIFICATE]);
    let base_dir = tempfile::tempdir().unwrap();

    let download = download_hsh_quotes(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        base_dir.path().to_str().unwrap(),
        fiji(),
    )
    .await
    .unwrap();

    // covers: OMS-REG-PRCM-HSH-06.3 — the draft and withdrawn quotes aren't loaded: only the
    // submitted one is
    assert_eq!(download.submitted_supplier_count, 1);
    assert_eq!(download.quote_count, 1);
    assert!(download.not_loaded.is_empty());
    let suppliers = invited(&connection);
    assert_eq!(suppliers.len(), 1);
    let quotes = quotes_of(&connection, &suppliers[SUPPLIER_A].id);
    assert_eq!(quotes[0].delivery_time, "14 days");
    assert_eq!(quotes[0].delivery_method, "AIR");

    // covers: OMS-REG-PRCM-HSH-06.17 — the attachment's file is kept on this server, under its
    // document, with the bytes HSH gave
    assert_eq!(download.document_count, 1);
    let document = TenderDocumentRepository::new(&connection)
        .query_by_filter(
            TenderDocumentFilter::new()
                .tender_supplier_id(EqualFilter::equal_to(suppliers[SUPPLIER_A].id.clone())),
        )
        .unwrap()
        .pop()
        .unwrap();
    assert_eq!(document.hsh_file_id.as_deref(), Some("hsh_file_1"));
    let version = TenderDocumentVersionRowRepository::new(&connection)
        .find_many_by_document_ids(std::slice::from_ref(&document.id))
        .unwrap()
        .pop()
        .unwrap();
    assert_eq!(version.file_name, "certificate.pdf");
    let file = StaticFileService::new(base_dir.path().to_str().unwrap())
        .unwrap()
        .find_file(
            &version.id,
            StaticFileCategory::SyncFile(TENDER_DOCUMENT_TABLE_NAME.to_string(), document.id),
        )
        .unwrap()
        .unwrap();
    assert_eq!(std::fs::read(file.path).unwrap(), b"%PDF-1.4");

    // covers: OMS-REG-PRCM-HSH-04.6 — a tender HSH has published, not yet checked, moves through
    // Advertised to Responses Received
    assert_eq!(download.tender.status, TenderStatus::ResponsesReceived);
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderPublishedOnHsh).len(),
        1
    );
    assert_eq!(
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderResponsesReceived
        )
        .len(),
        1
    );
}

#[actix_rt::test]
async fn hsh_download_saves_a_closing_date_brought_forward_on_hsh() {
    let (service_provider, connection) = setup(
        "hsh_download_saves_a_closing_date_brought_forward",
        TenderStatus::Advertised,
    )
    .await;
    // The tender's deadline is a week away; on HSH it was brought forward to yesterday, so HSH
    // has closed the tender
    let now = Utc::now().naive_utc().with_nanosecond(0).unwrap();
    let deadline = now + Duration::days(7);
    let brought_forward = now - Duration::days(1);
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            response_deadline_datetime: Some(deadline),
            ..tender(&connection)
        })
        .unwrap();
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    mock_hsh_closing(&server, "CLOSED", &brought_forward.and_utc().to_rfc3339());
    mock_attachments(&server, &[CERTIFICATE]);
    let base_dir = tempfile::tempdir().unwrap();

    let download = download_hsh_quotes(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        base_dir.path().to_str().unwrap(),
        fiji(),
    )
    .await
    .unwrap();

    // covers: OMS-REG-PRCM-HSH-07.1 — the download's check saves HSH's closing date as the
    // tender's response deadline
    assert_eq!(download.quote_count, 1);
    assert_eq!(download.tender.status, TenderStatus::ResponsesReceived);
    assert_eq!(
        download.tender.response_deadline_datetime,
        Some(brought_forward)
    );
    assert_eq!(
        tender(&connection).response_deadline_datetime,
        Some(brought_forward)
    );

    // covers: OMS-REG-PRCM-HSH-07.2 — logged with the deadline before and after
    let logs = tender_logs(
        &connection,
        TENDER,
        ActivityLogType::TenderClosingDateChangedOnHsh,
    );
    assert_eq!(logs.len(), 1);
    let from: Value = serde_json::from_str(logs[0].changed_from.as_deref().unwrap()).unwrap();
    let to: Value = serde_json::from_str(logs[0].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(from["response-deadline"], json!(deadline));
    assert_eq!(to["response-deadline"], json!(brought_forward));

    // covers: OMS-REG-PRCM-HSH-07.5 — brought forward to a time that has passed: evaluation
    // opens, though the old deadline is still a week away
    assert!(
        check_evaluation_open(
            &connection,
            &mock_store_a().id,
            TENDER,
            Utc::now().naive_utc()
        )
        .is_ok()
    );
}

#[actix_rt::test]
async fn hsh_download_lists_an_attachment_it_couldnt_load_and_tries_it_again() {
    let (service_provider, connection) = setup(
        "hsh_download_attachment_not_loaded",
        TenderStatus::Advertised,
    )
    .await;
    let base_dir = tempfile::tempdir().unwrap();
    let (store_id, user_id) = (mock_store_a().id, mock_user_account_a().id);
    let download = |url: String| {
        connect(&connection, &url);
        download_hsh_quotes(
            &service_provider,
            &store_id,
            &user_id,
            TENDER,
            base_dir.path().to_str().unwrap(),
            fiji(),
        )
    };
    // HSH no longer has the certificate, and the other file's name is empty once cleaned up
    let server = MockServer::start();
    mock_hsh(&server, "CLOSED");
    mock_attachments(
        &server,
        &[
            ("hsh_file_1", "certificate.pdf", 404),
            ("hsh_file_2", "???", 200),
        ],
    );
    let first = download(server.base_url()).await.unwrap();

    // covers: OMS-REG-PRCM-HSH-06.20 — an attachment HSH doesn't give, or that can't be kept, is
    // listed, and the supplier's quotes still load
    assert_eq!(first.quote_count, 1);
    assert_eq!(first.document_count, 0);
    assert_eq!(
        first.not_loaded,
        vec![
            HshNotLoaded::AttachmentNotLoaded {
                supplier: "Name SUPA".to_string(),
                file_name: "certificate.pdf".to_string(),
            },
            HshNotLoaded::AttachmentNotLoaded {
                supplier: "Name SUPA".to_string(),
                file_name: "???".to_string(),
            },
        ]
    );

    // covers: OMS-REG-PRCM-HSH-06.20 — a later download loads it once HSH gives it
    let server = MockServer::start();
    mock_hsh(&server, "CLOSED");
    mock_attachments(&server, &[CERTIFICATE]);
    let again = download(server.base_url()).await.unwrap();
    assert_eq!(again.quote_count, 0);
    assert_eq!(again.document_count, 1);
    assert!(again.not_loaded.is_empty(), "{:?}", again.not_loaded);
}

#[actix_rt::test]
async fn hsh_download_that_fails_leaves_no_file_behind() {
    let (service_provider, connection) =
        setup("hsh_download_fails_no_file", TenderStatus::Advertised).await;
    hold_quote_line_on_another_tender(&connection, "pacific_1");
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    mock_hsh(&server, "CLOSED");
    mock_attachments(&server, &[CERTIFICATE]);
    let base_dir = tempfile::tempdir().unwrap();
    let result = download_hsh_quotes(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        base_dir.path().to_str().unwrap(),
        fiji(),
    )
    .await;

    // covers: OMS-REG-PRCM-HSH-06.24 — the attachment written before the download failed is
    // removed, so no file is left that no document refers to
    assert!(
        matches!(result, Err(DownloadHshQuotesError::DatabaseError(_))),
        "{result:?}"
    );
    assert!(invited(&connection).is_empty());
    let files: Vec<_> = walk_files(base_dir.path());
    assert!(files.is_empty(), "{files:?}");
}

/// Every file under `dir`
fn walk_files(dir: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut files = Vec::new();
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            files.extend(walk_files(&path));
        } else {
            files.push(path);
        }
    }
    files
}

#[actix_rt::test]
async fn hsh_download_before_hsh_closes_is_refused() {
    let (service_provider, connection) =
        setup("hsh_download_before_hsh_closes", TenderStatus::Advertised).await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    mock_hsh(&server, "OPEN");

    // covers: OMS-REG-PRCM-HSH-06.13
    let result = download_hsh_quotes(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        "unused",
        fiji(),
    )
    .await;
    assert_eq!(
        result,
        Err(DownloadHshQuotesError::NotClosedOnHsh {
            status: HshTenderRequestStatus::Open,
            closing_datetime: utc("2026-12-20T03:00:00Z"),
        })
    );
    assert!(invited(&connection).is_empty());
    assert_eq!(tender(&connection).status, TenderStatus::Advertised);
}

#[actix_rt::test]
async fn hsh_download_when_hsh_cant_be_reached_changes_nothing() {
    let (service_provider, connection) =
        setup("hsh_download_hsh_unreachable", TenderStatus::Advertised).await;
    let server = MockServer::start();
    server.mock(|_, then| {
        then.status(503).body("Service Unavailable");
    });
    connect(&connection, &server.base_url());
    let result = download_hsh_quotes(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        "unused",
        fiji(),
    )
    .await;
    assert!(matches!(result, Err(DownloadHshQuotesError::Hsh(_))));
    assert_eq!(tender(&connection).status, TenderStatus::Advertised);
}

#[actix_rt::test]
async fn hsh_download_needs_an_uploaded_tender_and_a_connection() {
    let (service_provider, connection) = setup(
        "hsh_download_needs_upload_connection",
        TenderStatus::Advertised,
    )
    .await;
    // Not connected
    assert_eq!(
        download_hsh_quotes(
            &service_provider,
            &mock_store_a().id,
            &mock_user_account_a().id,
            TENDER,
            "unused",
            fiji(),
        )
        .await,
        Err(DownloadHshQuotesError::NotConnectedToHsh)
    );
    // Not uploaded
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            hsh_uploaded_datetime: None,
            ..tender(&connection)
        })
        .unwrap();
    connect(&connection, "http://localhost:1");
    assert_eq!(
        download_hsh_quotes(
            &service_provider,
            &mock_store_a().id,
            &mock_user_account_a().id,
            TENDER,
            "unused",
            fiji(),
        )
        .await,
        Err(DownloadHshQuotesError::NotUploaded)
    );
}

/// The download against a real HSH, when one is named with a tender request the sample suppliers
/// have quoted on and HSH has closed (scripts/hsh/README.md, "The client's live test"):
/// `seed_hsh.py demo`, or `seed_hsh.py quote <id> --close`. It downloads into a test database
/// whose tender has that id, its lines the ones quoted for and Pacific and Island linked, then
/// adds AUD and downloads again. Without the variables it does nothing, so CI skips it.
#[actix_rt::test]
async fn hsh_download_against_real_hsh() {
    use super::HshClient;

    let (Ok(url), Ok(username), Ok(password), Ok(tender_request_id)) = (
        std::env::var("HSH_TEST_URL"),
        std::env::var("HSH_TEST_USERNAME"),
        std::env::var("HSH_TEST_PASSWORD"),
        std::env::var("HSH_TEST_TENDER_ID"),
    ) else {
        return;
    };
    let settings = HshSettings {
        is_enabled: true,
        url,
        username,
        password,
        ..Default::default()
    };

    // What HSH has, read the way the download reads it
    let client = HshClient::new(settings.clone()).unwrap();
    let organisation = client.organisation().await.unwrap();
    let quotes = client
        .all_quotes(&organisation.id, &tender_request_id)
        .await
        .unwrap();
    let submitted: Vec<&HshQuote> = quotes
        .iter()
        .filter(|quote| quote.status == HshQuoteStatus::Confirmed)
        .collect();
    let organisation_named = |name: &str| {
        submitted
            .iter()
            .find(|quote| quote.organisation.as_ref().is_some_and(|o| o.name == name))
            .map(|quote| quote.organisation_id.clone())
            .unwrap_or_else(|| panic!("no submitted quote from {name}"))
    };
    let pacific = organisation_named("Pacific Pharma Supplies");
    let island = organisation_named("Island Medical Distributors");
    let quote_ids: Vec<String> = submitted.iter().map(|quote| quote.id.clone()).collect();
    let lines = client
        .all_quote_lines(&organisation.id, &quote_ids)
        .await
        .unwrap();
    let mut line_ids: Vec<String> = lines
        .iter()
        .map(|line| line.tender_request_line_id.clone())
        .collect();
    line_ids.sort();
    line_ids.dedup();

    // A test database whose tender is that tender request
    let (_, connection, connection_manager, _) =
        setup_all("hsh_download_against_real_hsh", MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    test_util_set_is_central_server(true);
    set_hsh_settings(&connection, &settings).unwrap();
    let service_provider = ServiceProvider::new(connection_manager);
    let now = Utc::now().naive_utc();
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            advertising_route: Some(TenderAdvertisingRoute::Hsh),
            hsh_uploaded_datetime: Some(now),
            hsh_uploaded_by: Some(mock_user_account_a().id),
            advertised_datetime: Some(now),
            ..tender_row(&tender_request_id, 1, TenderStatus::Advertised)
        })
        .unwrap();
    for (index, id) in line_ids.iter().enumerate() {
        TenderLineRowRepository::new(&connection)
            .upsert_one(&tender_line_row(
                id,
                &tender_request_id,
                index as i64 + 1,
                &mock_item_a().id,
                LineQuantity::PackSizeOnly { pack_size: 1.0 },
            ))
            .unwrap();
    }
    link(&connection, SUPPLIER_A, &pacific);
    link(&connection, SUPPLIER_B, &island);
    let temp = tempfile::tempdir().unwrap();
    let base_dir = temp.path().to_str().unwrap().to_string();
    let (store_id, user_id) = (mock_store_a().id, mock_user_account_a().id);
    let download = || {
        download_hsh_quotes(
            &service_provider,
            &store_id,
            &user_id,
            &tender_request_id,
            &base_dir,
            fiji(),
        )
    };

    let first = download().await.unwrap();
    println!("First download: {first:#?}");
    // Only the two submitted quotes count: the draft and the withdrawn one aren't read
    assert_eq!(first.submitted_supplier_count, 2);
    assert_eq!(first.tender.status, TenderStatus::ResponsesReceived);
    assert!(first.not_loaded.iter().any(|not_loaded| matches!(
        not_loaded,
        HshNotLoaded::CurrencyMissing { currency, .. } if currency == "AUD"
    )));
    let pacific_lines = lines
        .iter()
        .filter(|line| {
            submitted
                .iter()
                .any(|q| q.id == line.quote_id && q.organisation_id == pacific)
        })
        .count();
    assert_eq!(first.quote_count, pacific_lines);
    assert_eq!(first.document_count, 1, "Pacific's certificate");

    CurrencyRowRepository::new(&connection)
        .upsert_one(&CurrencyRow {
            id: "currency_aud".to_string(),
            code: "AUD".to_string(),
            rate: 1.4,
            is_active: true,
            ..Default::default()
        })
        .unwrap();
    let second = download().await.unwrap();
    println!("Second download: {second:#?}");
    assert_eq!(second.quote_count, lines.len() - pacific_lines);
    assert_eq!(second.document_count, 0);
    assert!(
        second
            .not_loaded
            .iter()
            .any(|not_loaded| matches!(not_loaded, HshNotLoaded::ManufacturerNotListed { .. }))
    );
    let quotes = TenderQuoteRepository::new(&connection)
        .query_by_filter(
            TenderQuoteFilter::new()
                .tender_id(EqualFilter::equal_to(tender_request_id.clone()))
                .name_id(EqualFilter::equal_to(SUPPLIER_B.to_string())),
        )
        .unwrap();
    assert!(quotes.iter().any(|quote| quote.price_per_pack == 0.0));

    let third = download().await.unwrap();
    assert_eq!(third.quote_count, 0);
}

#[test]
fn hsh_download_not_loaded_reads_text_it_cant_read_as_nothing() {
    // Only a download writes the list, and the next one replaces it, so text that can't be read
    // lists nothing rather than failing the tender's query
    let unreadable = |text: &str| TenderRow {
        hsh_download_not_loaded: Some(text.to_string()),
        ..tender_row(TENDER, 1, TenderStatus::ResponsesReceived)
    };
    assert!(hsh_download_not_loaded(&unreadable("not json")).is_empty());
    assert!(hsh_download_not_loaded(&unreadable(r#"[{"type":"something-new"}]"#)).is_empty());
    assert!(hsh_download_not_loaded(&unreadable("{}")).is_empty());
}
