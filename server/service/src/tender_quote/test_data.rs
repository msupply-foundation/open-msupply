//! A tender part-way through evaluation, for the tests of changing and deleting quotes.

use chrono::{NaiveDate, Utc};
use repository::{
    ActivityLogRow, ActivityLogType, CurrencyRow, CurrencyRowRepository, EqualFilter,
    StorageConnection, SyncFileReferenceRow, SyncFileReferenceRowRepository, TenderDocumentPurpose,
    TenderDocumentRow, TenderDocumentRowRepository, TenderExchangeRateRowRepository,
    TenderLineRowRepository, TenderQuoteEvaluationOutcome, TenderQuoteRow,
    TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRowRepository,
    activity_log::{ActivityLogFilter, ActivityLogRepository},
    mock::{
        MockDataInserts, currency_b, mock_item_a, mock_item_b, mock_name_a, mock_name_b,
        mock_name_c, mock_store_a, mock_store_b, mock_user_account_a,
    },
    test_db::setup_all,
};
use serde_json::Value;

use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    tender::test_util::{
        LineQuantity, tender_at_status, tender_exchange_rate_row, tender_line_row,
        tender_quote_row, tender_supplier_row,
    },
    tender_document::TENDER_DOCUMENT_TABLE_NAME,
};

pub(crate) const TENDER: &str = "quote_change_tender";
pub(crate) const OTHER_STORE_TENDER: &str = "quote_change_other_store_tender";
pub(crate) const LINE_1: &str = "quote_change_line_1";
pub(crate) const LINE_2: &str = "quote_change_line_2";
pub(crate) const SUPPLIER_A: &str = "quote_change_supplier_a";
pub(crate) const SUPPLIER_B: &str = "quote_change_supplier_b";
pub(crate) const SUPPLIER_C: &str = "quote_change_supplier_c";
/// Line 1's quotes, all acceptable and ranked by cost: A (4.0 a pack, preferred), B (4.5), C
/// (5.0).
pub(crate) const QUOTE_1A: &str = "quote_change_1a";
pub(crate) const QUOTE_1B: &str = "quote_change_1b";
pub(crate) const QUOTE_1C: &str = "quote_change_1c";
/// Line 2's quote, not evaluated.
pub(crate) const QUOTE_2A: &str = "quote_change_2a";
/// A quote on another store's tender.
pub(crate) const OTHER_STORE_QUOTE: &str = "quote_change_other_store";
/// A photo on quote 1B, with one version.
pub(crate) const QUOTE_1B_PHOTO: &str = "quote_change_1b_photo";
pub(crate) const QUOTE_1B_PHOTO_VERSION: &str = "quote_change_1b_photo_v1";

/// Open mSupply's NZD, active, which the tender has no rate for.
pub(crate) fn nzd() -> CurrencyRow {
    CurrencyRow {
        id: "quote_change_nzd".to_string(),
        code: "NZD".to_string(),
        rate: 0.6,
        is_home_currency: false,
        date_updated: NaiveDate::from_ymd_opt(2026, 3, 15),
        is_active: true,
    }
}

pub(crate) struct Fixture {
    pub connection: StorageConnection,
    pub service_provider: ServiceProvider,
}

/// The tender in store A at `status`, with a rate for EUR and two lines of item A and item B,
/// each in packs of 20. Suppliers A, B and C are invited. Open mSupply also has NZD, active,
/// which the tender has no rate for. Another tender, in store B, has a quote.
pub(crate) async fn setup(db_name: &str, status: TenderStatus) -> Fixture {
    let (_, connection, connection_manager, _) = setup_all(db_name, MockDataInserts::all()).await;
    CurrencyRowRepository::new(&connection)
        .upsert_one(&nzd())
        .unwrap();
    let tenders = TenderRowRepository::new(&connection);
    tenders
        .upsert_one(&tender_at_status(TENDER, 1, status))
        .unwrap();
    tenders
        .upsert_one(&TenderRow {
            store_id: mock_store_b().id,
            ..tender_at_status(OTHER_STORE_TENDER, 1, TenderStatus::Evaluation)
        })
        .unwrap();
    TenderExchangeRateRowRepository::new(&connection)
        .upsert_one(&tender_exchange_rate_row(
            "quote_change_eur_rate",
            TENDER,
            &currency_b().id,
            2.0,
            NaiveDate::from_ymd_opt(2026, 11, 1).unwrap(),
        ))
        .unwrap();
    let packs = LineQuantity::Packs {
        pack_size: 20.0,
        number_of_packs: 10,
    };
    let lines = TenderLineRowRepository::new(&connection);
    for (id, tender, number, item) in [
        (LINE_1, TENDER, 1, mock_item_a().id),
        (LINE_2, TENDER, 2, mock_item_b().id),
        (
            "quote_change_other_store_line",
            OTHER_STORE_TENDER,
            1,
            mock_item_a().id,
        ),
    ] {
        lines
            .upsert_one(&tender_line_row(id, tender, number, &item, packs))
            .unwrap();
    }
    let suppliers = TenderSupplierRowRepository::new(&connection);
    for (id, tender, name) in [
        (SUPPLIER_A, TENDER, mock_name_a().id),
        (SUPPLIER_B, TENDER, mock_name_b().id),
        (SUPPLIER_C, TENDER, mock_name_c().id),
        (
            "quote_change_other_store_supplier",
            OTHER_STORE_TENDER,
            mock_name_a().id,
        ),
    ] {
        suppliers
            .upsert_one(&tender_supplier_row(
                id,
                tender,
                &name,
                TenderSupplierAddedBy::User,
                None,
            ))
            .unwrap();
    }
    use TenderQuoteEvaluationOutcome::{Acceptable, NotEvaluated};
    let quotes = TenderQuoteRowRepository::new(&connection);
    for quote in [
        TenderQuoteRow {
            evaluation_outcome: Acceptable,
            is_preferred: true,
            rank: Some(1),
            price_per_pack: 4.0,
            ..tender_quote_row(QUOTE_1A, SUPPLIER_A, LINE_1)
        },
        TenderQuoteRow {
            evaluation_outcome: Acceptable,
            rank: Some(2),
            price_per_pack: 4.5,
            ..tender_quote_row(QUOTE_1B, SUPPLIER_B, LINE_1)
        },
        TenderQuoteRow {
            evaluation_outcome: Acceptable,
            rank: Some(3),
            price_per_pack: 5.0,
            ..tender_quote_row(QUOTE_1C, SUPPLIER_C, LINE_1)
        },
        TenderQuoteRow {
            evaluation_outcome: NotEvaluated,
            ..tender_quote_row(QUOTE_2A, SUPPLIER_A, LINE_2)
        },
        tender_quote_row(
            OTHER_STORE_QUOTE,
            "quote_change_other_store_supplier",
            "quote_change_other_store_line",
        ),
    ] {
        quotes.upsert_one(&quote).unwrap();
    }

    TenderDocumentRowRepository::new(&connection)
        .upsert_one(&TenderDocumentRow {
            id: QUOTE_1B_PHOTO.to_string(),
            tender_id: TENDER.to_string(),
            tender_supplier_id: None,
            tender_quote_id: Some(QUOTE_1B.to_string()),
            tender_contract_id: None,
            purpose: TenderDocumentPurpose::ItemSpecific,
            hsh_file_id: None,
        })
        .unwrap();
    SyncFileReferenceRowRepository::new(&connection)
        .upsert_one(&SyncFileReferenceRow {
            id: QUOTE_1B_PHOTO_VERSION.to_string(),
            table_name: TENDER_DOCUMENT_TABLE_NAME.to_string(),
            record_id: QUOTE_1B_PHOTO.to_string(),
            file_name: "photo.jpg".to_string(),
            created_datetime: Utc::now().naive_utc(),
            ..Default::default()
        })
        .unwrap();

    Fixture {
        connection,
        service_provider: ServiceProvider::new(connection_manager),
    }
}

impl Fixture {
    pub(crate) fn context(&self) -> ServiceContext {
        self.service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap()
    }

    pub(crate) fn quote(&self, id: &str) -> Option<TenderQuoteRow> {
        TenderQuoteRowRepository::new(&self.connection)
            .find_one_by_id(id)
            .unwrap()
    }

    /// Each of line 1's quotes with its rank and preferred mark, by id.
    pub(crate) fn line_1_ranks(&self) -> Vec<(String, Option<i32>, bool)> {
        let mut ranks: Vec<_> = TenderQuoteRowRepository::new(&self.connection)
            .find_many_by_tender_line_ids(&[LINE_1.to_string()])
            .unwrap()
            .into_iter()
            .map(|quote| (quote.id, quote.rank, quote.is_preferred))
            .collect();
        ranks.sort();
        ranks
    }

    pub(crate) fn set_tender(&self, row: TenderRow) {
        TenderRowRepository::new(&self.connection)
            .upsert_one(&row)
            .unwrap();
    }

    /// The log entries of one type recorded against `record_id`.
    pub(crate) fn logs(&self, record_id: &str, log_type: ActivityLogType) -> Vec<ActivityLogRow> {
        ActivityLogRepository::new(&self.connection)
            .query_by_filter(
                ActivityLogFilter::new()
                    .record_id(EqualFilter::equal_to(record_id.to_string()))
                    .r#type(log_type.equal_to()),
            )
            .unwrap()
            .into_iter()
            .map(|log| log.activity_log_row)
            .collect()
    }
}

pub(crate) fn parse(text: &Option<String>) -> Value {
    serde_json::from_str(text.as_deref().unwrap()).unwrap()
}
