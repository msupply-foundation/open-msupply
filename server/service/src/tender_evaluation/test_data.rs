//! A tender part-way through evaluation, for the read tests.

use chrono::NaiveDate;
use repository::{
    StorageConnection, TenderExchangeRateRowRepository, TenderLineRowRepository,
    TenderQuoteEvaluationOutcome, TenderQuoteRow, TenderQuoteRowRepository, TenderRowRepository,
    TenderStatus, TenderSupplierAddedBy, TenderSupplierRowRepository,
    mock::{
        currency_b, mock_item_a, mock_item_b, mock_item_c, mock_item_d, mock_item_e, mock_name_a,
        mock_name_b, mock_name_c,
    },
};

use crate::tender::test_util::{
    LineQuantity, tender_at_status, tender_exchange_rate_row, tender_line_row, tender_quote_row,
    tender_supplier_row,
};

pub(crate) const TENDER: &str = "evaluation_tender";
/// The tender's rate for currency B (EUR); open mSupply's own rate for it is 0.9.
pub(crate) const EUR_RATE: f64 = 2.0;

/// The line id of line `number`. The ids sort in the opposite order to the numbers, so a read
/// that ordered lines by id would not pass for one that orders them by number.
pub(crate) fn line(number: i64) -> String {
    let letter = (b'f' - number as u8) as char;
    format!("line_{letter}")
}

use TenderQuoteEvaluationOutcome::{Acceptable, Disqualified, NotEvaluated};

/// A tender in Evaluation with a rate for EUR, three invited suppliers (name_a, name_b,
/// name_c) and five lines, saved out of line-number order:
///
/// 1. item A, no quotes.
/// 2. item B, two quotes, neither evaluated.
/// 3. item C, three quotes: one acceptable, one disqualified, one not evaluated; none
///    preferred.
/// 4. item D (named "Item E"), three quotes: the preferred one is the cheapest of those not
///    disqualified; a disqualified one costs less still.
/// 5. item E, three quotes: the preferred one costs more than a quote not yet evaluated, in
///    EUR, and more than a disqualified one.
///
/// Each quote is in the home currency at 4.5 per pack of 20, 10 packs, unless it says
/// otherwise: a unit cost of 0.225.
pub(crate) fn seed_evaluation_tender(connection: &StorageConnection) {
    TenderRowRepository::new(connection)
        .upsert_one(&tender_at_status(TENDER, 1, TenderStatus::Evaluation))
        .unwrap();
    TenderExchangeRateRowRepository::new(connection)
        .upsert_one(&tender_exchange_rate_row(
            "eur_rate",
            TENDER,
            &currency_b().id,
            EUR_RATE,
            NaiveDate::from_ymd_opt(2026, 11, 1).unwrap(),
        ))
        .unwrap();
    for (id, name_id) in [
        ("supplier_a", mock_name_a().id),
        ("supplier_b", mock_name_b().id),
        ("supplier_c", mock_name_c().id),
    ] {
        TenderSupplierRowRepository::new(connection)
            .upsert_one(&tender_supplier_row(
                id,
                TENDER,
                &name_id,
                TenderSupplierAddedBy::User,
                None,
            ))
            .unwrap();
    }
    for (number, item_id) in [
        (5, mock_item_e().id),
        (3, mock_item_c().id),
        (1, mock_item_a().id),
        (4, mock_item_d().id),
        (2, mock_item_b().id),
    ] {
        TenderLineRowRepository::new(connection)
            .upsert_one(&tender_line_row(
                &line(number),
                TENDER,
                number,
                &item_id,
                LineQuantity::Packs {
                    pack_size: 20.0,
                    number_of_packs: 10,
                },
            ))
            .unwrap();
    }

    let quotes = [
        quote("q2a", "supplier_a", 2, NotEvaluated, false),
        quote("q2b", "supplier_b", 2, NotEvaluated, false),
        quote("q3a", "supplier_a", 3, Acceptable, false),
        quote("q3b", "supplier_b", 3, Disqualified, false),
        quote("q3c", "supplier_c", 3, NotEvaluated, false),
        TenderQuoteRow {
            manufacturer: "Preferred Labs".to_string(),
            offered_number_of_packs: 12.0,
            offered_pack_size: 25.0,
            price_per_pack: 5.0,
            ..quote("q4a", "supplier_a", 4, Acceptable, true)
        },
        TenderQuoteRow {
            price_per_pack: 9.0,
            ..quote("q4b", "supplier_b", 4, Acceptable, false)
        },
        TenderQuoteRow {
            price_per_pack: 1.0,
            ..quote("q4c", "supplier_c", 4, Disqualified, false)
        },
        quote("q5a", "supplier_a", 5, Acceptable, true),
        // 1 EUR per pack of 20 at 2.0: 0.1 per unit.
        TenderQuoteRow {
            price_per_pack: 1.0,
            currency_id: currency_b().id,
            ..quote("q5b", "supplier_b", 5, NotEvaluated, false)
        },
        TenderQuoteRow {
            price_per_pack: 0.5,
            ..quote("q5c", "supplier_b", 5, Disqualified, false)
        },
    ];
    for quote in quotes {
        TenderQuoteRowRepository::new(connection)
            .upsert_one(&quote)
            .unwrap();
    }
}

fn quote(
    id: &str,
    supplier_id: &str,
    line_number: i64,
    outcome: TenderQuoteEvaluationOutcome,
    is_preferred: bool,
) -> TenderQuoteRow {
    TenderQuoteRow {
        evaluation_outcome: outcome,
        is_preferred,
        ..tender_quote_row(id, supplier_id, &line(line_number))
    }
}
