use chrono::{SubsecRound, Utc};
use repository::{
    ActivityLogType, TenderExchangeRateRowRepository, TenderLineRow, TenderLineRowRepository,
    TenderQuoteEvaluationOutcome, TenderRow, TenderRowRepository, TenderStatus,
    mock::{currency_b, mock_name_store_b, mock_user_account_a},
};
use serde_json::json;

use super::*;
use crate::{
    NullableUpdate,
    tender::{common::is_high_risk_tender_log, test_util::tender_at_status},
    tender_quote::test_data::*,
};

fn change(id: &str, reason: &str) -> UpdateTenderQuoteInput {
    UpdateTenderQuoteInput {
        id: id.to_string(),
        reason: reason.to_string(),
        ..Default::default()
    }
}

impl Fixture {
    fn update(
        &self,
        input: UpdateTenderQuoteInput,
    ) -> Result<TenderQuoteDetail, UpdateTenderQuoteError> {
        self.service_provider
            .tender_quote_service
            .update_tender_quote(&self.context(), &repository::mock::mock_store_a().id, input)
    }
}

#[actix_rt::test]
async fn changing_a_quote() {
    let fixture = setup("tender_quote_update", TenderStatus::Evaluation).await;
    let before = fixture.quote(QUOTE_1A).unwrap();

    // covers: OMS-REG-PRCM-05.14
    let reason = "Supplier corrected the pack count by email";
    let changed = fixture
        .update(UpdateTenderQuoteInput {
            offered_number_of_packs: Some(12.0),
            manufacturer: Some("Other Labs".to_string()),
            delivery_time: Some(" 3 weeks by air ".to_string()),
            delivery_method: Some(" air".to_string()),
            ..change(QUOTE_1A, reason)
        })
        .unwrap();
    assert_eq!(changed.quote.id, QUOTE_1A);
    assert_eq!(changed.supplier_name, "name_a");
    assert_eq!(changed.line_number, 1);
    let after = fixture.quote(QUOTE_1A).unwrap();
    assert_eq!(changed.quote, after);
    assert_eq!(after.offered_number_of_packs, 12.0);
    assert_eq!(after.manufacturer, "Other Labs");
    assert_eq!(after.manufacturer_id, None);
    assert_eq!(after.delivery_time, "3 weeks by air");
    assert_eq!(after.delivery_method, "AIR");
    assert_eq!(after.change_reason.as_deref(), Some(reason));
    // Every other detail is as it was.
    assert_eq!(after.price_per_pack, before.price_per_pack);
    assert_eq!(after.shelf_life, before.shelf_life);
    assert_eq!(after.supplier_comment, before.supplier_comment);

    // The change leaves how the quote was judged as it was.
    // covers: OMS-REG-PRCM-SRC-08.2
    assert_eq!(
        after.evaluation_outcome,
        TenderQuoteEvaluationOutcome::Acceptable
    );
    assert!(after.is_preferred);
    assert_eq!(after.rank, Some(1));

    // Logged once against the tender and once against the quote, each high risk.
    // covers: OMS-REG-PRCM-06.11
    // covers: OMS-REG-PRCM-06.12
    let tender_logs = fixture.logs(TENDER, ActivityLogType::TenderQuoteChanged);
    let quote_logs = fixture.logs(QUOTE_1A, ActivityLogType::TenderQuoteChanged);
    assert_eq!(tender_logs.len(), 1);
    assert_eq!(quote_logs.len(), 1);
    assert!(is_high_risk_tender_log(
        &ActivityLogType::TenderQuoteChanged
    ));
    for log in [&tender_logs[0], &quote_logs[0]] {
        assert_eq!(
            log.user_id.as_deref(),
            Some(mock_user_account_a().id.as_str())
        );
        assert_eq!(log.changed_from, tender_logs[0].changed_from);
        assert_eq!(log.changed_to, tender_logs[0].changed_to);
    }

    // Each changed value with its old and new value, and nothing that didn't change.
    // covers: OMS-REG-PRCM-06.9
    assert_eq!(
        parse(&tender_logs[0].changed_from),
        json!({
            "offered-number-of-packs": 10.0,
            "manufacturer": "Manufacturer",
            "delivery-time": "6 weeks",
            "delivery-method": "SEA",
            "change-reason": null,
        })
    );
    // The new values always name the supplier and the line, and hold the reason.
    // covers: OMS-REG-PRCM-06.10
    // covers: OMS-REG-PRCM-06.13
    assert_eq!(
        parse(&tender_logs[0].changed_to),
        json!({
            "supplier": "name_a",
            "line-number": 1,
            "item-code": "item_a_code",
            "item-name": "Item A",
            "change-reason": reason,
            "offered-number-of-packs": 12.0,
            "manufacturer": "Other Labs",
            "delivery-time": "3 weeks by air",
            "delivery-method": "AIR",
        })
    );

    // The same reason again is still in the new values, though it didn't change.
    fixture
        .update(UpdateTenderQuoteInput {
            supplier_comment: Some(NullableUpdate {
                value: Some("Price holds to March".to_string()),
            }),
            ..change(QUOTE_1A, reason)
        })
        .unwrap();
    let logs = fixture.logs(QUOTE_1A, ActivityLogType::TenderQuoteChanged);
    assert_eq!(logs.len(), 2);
    let latest = logs
        .iter()
        .map(|log| parse(&log.changed_to))
        .find(|to| to.get("supplier-comment").is_some())
        .unwrap();
    assert_eq!(latest["change-reason"], json!(reason));
    assert_eq!(latest["supplier"], json!("name_a"));

    // A change that leaves every detail as it was changes nothing and isn't logged.
    fixture
        .update(UpdateTenderQuoteInput {
            manufacturer: Some("Other Labs".to_string()),
            ..change(QUOTE_1A, "No change")
        })
        .unwrap();
    assert_eq!(
        fixture.quote(QUOTE_1A).unwrap().change_reason.as_deref(),
        Some(reason)
    );
    assert_eq!(
        fixture
            .logs(QUOTE_1A, ActivityLogType::TenderQuoteChanged)
            .len(),
        2
    );
}

#[actix_rt::test]
async fn a_change_needs_a_reason() {
    let fixture = setup("tender_quote_update_reason", TenderStatus::Evaluation).await;
    let before = fixture.quote(QUOTE_2A).unwrap();

    // covers: OMS-REG-PRCM-06.8
    for reason in ["", "   "] {
        assert_eq!(
            fixture.update(UpdateTenderQuoteInput {
                price_per_pack: Some(3.0),
                ..change(QUOTE_2A, reason)
            }),
            Err(UpdateTenderQuoteError::ReasonRequired),
            "{reason:?}"
        );
    }
    assert_eq!(fixture.quote(QUOTE_2A).unwrap(), before);
    assert!(
        fixture
            .logs(TENDER, ActivityLogType::TenderQuoteChanged)
            .is_empty()
    );
}

#[actix_rt::test]
async fn each_detail_is_checked_as_a_loaded_quote_is() {
    let fixture = setup("tender_quote_update_details", TenderStatus::Evaluation).await;
    let before = fixture.quote(QUOTE_2A).unwrap();
    use TenderQuoteDetailField::*;
    use UpdateTenderQuoteError::*;

    // covers: OMS-REG-PRCM-SRC-08.1
    assert_eq!(
        fixture.update(UpdateTenderQuoteInput {
            offered_pack_size: Some(0.0),
            ..change(QUOTE_2A, "Pack size")
        }),
        Err(NotMoreThanZero(OfferedPackSize))
    );

    for (input, error) in [
        (
            UpdateTenderQuoteInput {
                offered_number_of_packs: Some(-1.0),
                ..Default::default()
            },
            NotMoreThanZero(OfferedNumberOfPacks),
        ),
        (
            UpdateTenderQuoteInput {
                price_per_pack: Some(0.0),
                ..Default::default()
            },
            NotMoreThanZero(PricePerPack),
        ),
        (
            UpdateTenderQuoteInput {
                price_per_pack: Some(f64::NAN),
                ..Default::default()
            },
            NotMoreThanZero(PricePerPack),
        ),
        (
            UpdateTenderQuoteInput {
                shelf_life: Some("  ".to_string()),
                ..Default::default()
            },
            DetailRequired(ShelfLife),
        ),
        (
            UpdateTenderQuoteInput {
                manufacturer: Some(String::new()),
                ..Default::default()
            },
            DetailRequired(Manufacturer),
        ),
        (
            UpdateTenderQuoteInput {
                delivery_time: Some(" ".to_string()),
                ..Default::default()
            },
            DetailRequired(DeliveryTime),
        ),
        (
            UpdateTenderQuoteInput {
                delivery_method: Some(String::new()),
                ..Default::default()
            },
            DetailRequired(DeliveryMethod),
        ),
        (
            UpdateTenderQuoteInput {
                currency_id: Some("no_such_currency".to_string()),
                ..Default::default()
            },
            CurrencyDoesNotExist,
        ),
    ] {
        assert_eq!(
            fixture.update(UpdateTenderQuoteInput {
                id: QUOTE_2A.to_string(),
                reason: "Correction".to_string(),
                ..input
            }),
            Err(error)
        );
    }
    assert_eq!(fixture.quote(QUOTE_2A).unwrap(), before);
}

#[actix_rt::test]
async fn changing_the_manufacturer_links_it_again() {
    let fixture = setup("tender_quote_update_manufacturer", TenderStatus::Evaluation).await;
    let manufacturer = mock_name_store_b();

    // covers: OMS-REG-PRCM-SRC-08.21
    fixture
        .update(UpdateTenderQuoteInput {
            manufacturer: Some("  store   B ".to_string()),
            ..change(QUOTE_2A, "Supplier named the maker")
        })
        .unwrap();
    let after = fixture.quote(QUOTE_2A).unwrap();
    assert_eq!(after.manufacturer, "store   B");
    assert_eq!(after.manufacturer_id, Some(manufacturer.id));

    fixture
        .update(UpdateTenderQuoteInput {
            manufacturer: Some("A maker open mSupply hasn't got".to_string()),
            ..change(QUOTE_2A, "Supplier corrected the maker")
        })
        .unwrap();
    assert_eq!(fixture.quote(QUOTE_2A).unwrap().manufacturer_id, None);

    // covers: OMS-REG-PRCM-SRC-08.22
    fixture
        .update(UpdateTenderQuoteInput {
            delivery_method: Some("Courier".to_string()),
            ..change(QUOTE_2A, "Supplier changed how it ships")
        })
        .unwrap();
    assert_eq!(fixture.quote(QUOTE_2A).unwrap().delivery_method, "Courier");
}

#[actix_rt::test]
async fn quotes_are_changed_from_responses_received_until_finalised() {
    let fixture = setup("tender_quote_update_status", TenderStatus::Evaluation).await;
    let price = |price: f64| UpdateTenderQuoteInput {
        price_per_pack: Some(price),
        ..change(QUOTE_2A, "Corrected price")
    };

    for status in [
        TenderStatus::ResponsesReceived,
        TenderStatus::Evaluation,
        TenderStatus::NegotiationAndAward,
    ] {
        fixture.set_tender(tender_at_status(TENDER, 1, status));
        let price_per_pack = 3.0
            + fixture
                .logs(TENDER, ActivityLogType::TenderQuoteChanged)
                .len() as f64;
        fixture.update(price(price_per_pack)).unwrap();
        assert_eq!(
            fixture.quote(QUOTE_2A).unwrap().price_per_pack,
            price_per_pack,
            "{status:?}"
        );
    }

    // covers: OMS-REG-PRCM-SRC-08.14
    fixture.set_tender(tender_at_status(TENDER, 1, TenderStatus::Finalised));
    assert_eq!(
        fixture.update(price(9.0)),
        Err(UpdateTenderQuoteError::TenderIsFinalised)
    );
    for status in [
        TenderStatus::Planning,
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
    ] {
        fixture.set_tender(tender_at_status(TENDER, 1, status));
        assert_eq!(
            fixture.update(price(9.0)),
            Err(UpdateTenderQuoteError::QuotesNotReceived),
            "{status:?}"
        );
    }
    assert_ne!(fixture.quote(QUOTE_2A).unwrap().price_per_pack, 9.0);

    // Another store's quote, and one that doesn't exist.
    assert_eq!(
        fixture.update(UpdateTenderQuoteInput {
            price_per_pack: Some(9.0),
            ..change(OTHER_STORE_QUOTE, "Corrected price")
        }),
        Err(UpdateTenderQuoteError::TenderQuoteDoesNotExist)
    );
    assert_eq!(
        fixture.quote(OTHER_STORE_QUOTE).unwrap().price_per_pack,
        4.5
    );
    assert_eq!(
        fixture.update(change("no_such_quote", "Corrected price")),
        Err(UpdateTenderQuoteError::TenderQuoteDoesNotExist)
    );
}

#[actix_rt::test]
async fn a_cost_change_reranks_a_line_whose_ranks_follow_cost() {
    let fixture = setup("tender_quote_update_rerank", TenderStatus::Evaluation).await;
    let ranked = |a: i32, b: i32, c: i32| {
        vec![
            (QUOTE_1A.to_string(), Some(a), true),
            (QUOTE_1B.to_string(), Some(b), false),
            (QUOTE_1C.to_string(), Some(c), false),
        ]
    };
    assert_eq!(fixture.line_1_ranks(), ranked(1, 2, 3));

    // Quote A, preferred, stays first though it is now the dearest.
    // covers: OMS-REG-PRCM-EVL-05.26
    fixture
        .update(UpdateTenderQuoteInput {
            price_per_pack: Some(6.0),
            ..change(QUOTE_1A, "Supplier corrected the price")
        })
        .unwrap();
    assert_eq!(fixture.line_1_ranks(), ranked(1, 2, 3));

    // covers: OMS-REG-PRCM-EVL-05.12
    fixture
        .update(UpdateTenderQuoteInput {
            price_per_pack: Some(6.0),
            ..change(QUOTE_1B, "Supplier corrected the price")
        })
        .unwrap();
    // Quote B is now dearer than C.
    assert_eq!(fixture.line_1_ranks(), ranked(1, 3, 2));
    // The entry holds the rank the re-ranking moved.
    let to = parse(&fixture.logs(QUOTE_1B, ActivityLogType::TenderQuoteChanged)[0].changed_to);
    assert_eq!(to["price-per-pack"], json!(6.0));
    assert_eq!(to["rank"], json!(3));

    // A pack size that halves B's unit cost makes it cheaper than C again.
    fixture
        .update(UpdateTenderQuoteInput {
            offered_pack_size: Some(40.0),
            ..change(QUOTE_1B, "Pack size corrected")
        })
        .unwrap();
    assert_eq!(fixture.line_1_ranks(), ranked(1, 2, 3));

    // A currency change too: 6 EUR at 2.0 makes B the dearer.
    fixture
        .update(UpdateTenderQuoteInput {
            currency_id: Some(currency_b().id),
            ..change(QUOTE_1B, "Quoted in euros")
        })
        .unwrap();
    assert_eq!(fixture.line_1_ranks(), ranked(1, 3, 2));

    // A change to anything else leaves the ranks.
    fixture
        .update(UpdateTenderQuoteInput {
            offered_number_of_packs: Some(1.0),
            ..change(QUOTE_1C, "Fewer packs")
        })
        .unwrap();
    assert_eq!(fixture.line_1_ranks(), ranked(1, 3, 2));

    // A line ranked by hand keeps the evaluators' order.
    let line = TenderLineRowRepository::new(&fixture.connection)
        .find_one_by_id_any_store(LINE_1)
        .unwrap()
        .unwrap();
    TenderLineRowRepository::new(&fixture.connection)
        .upsert_one(&TenderLineRow {
            is_ranked_by_hand: true,
            ..line
        })
        .unwrap();
    fixture
        .update(UpdateTenderQuoteInput {
            price_per_pack: Some(0.5),
            ..change(QUOTE_1B, "Big discount")
        })
        .unwrap();
    assert_eq!(fixture.line_1_ranks(), ranked(1, 3, 2));
}

#[actix_rt::test]
async fn a_currency_the_tender_has_no_rate_for_gets_one() {
    let fixture = setup("tender_quote_update_new_rate", TenderStatus::Evaluation).await;
    // Postgres keeps timestamps to the microsecond, so the value read back equals this one.
    let confirmed_at = Utc::now().naive_utc().trunc_subsecs(6);
    fixture.set_tender(TenderRow {
        exchange_rates_confirmed_datetime: Some(confirmed_at),
        ..tender_at_status(TENDER, 1, TenderStatus::Evaluation)
    });
    let rates = || {
        let mut rates: Vec<(String, f64)> =
            TenderExchangeRateRowRepository::new(&fixture.connection)
                .find_many_by_tender_id(TENDER)
                .unwrap()
                .into_iter()
                .map(|rate| (rate.currency_id, rate.rate))
                .collect();
        rates.sort_by(|a, b| a.0.cmp(&b.0));
        rates
    };

    // A currency the tender has a rate for leaves its rates confirmed.
    fixture
        .update(UpdateTenderQuoteInput {
            currency_id: Some(currency_b().id),
            ..change(QUOTE_2A, "Quoted in euros")
        })
        .unwrap();
    assert_eq!(rates(), vec![(currency_b().id, 2.0)]);
    let tender = TenderRowRepository::new(&fixture.connection)
        .find_one_by_id_any_store(TENDER)
        .unwrap()
        .unwrap();
    assert_eq!(tender.exchange_rates_confirmed_datetime, Some(confirmed_at));

    // covers: OMS-REG-PRCM-EVL-01.21
    fixture
        .update(UpdateTenderQuoteInput {
            currency_id: Some(nzd().id),
            ..change(QUOTE_2A, "Quoted in New Zealand dollars")
        })
        .unwrap();
    assert_eq!(
        rates(),
        vec![(currency_b().id, 2.0), (nzd().id, nzd().rate)]
    );
    let tender = TenderRowRepository::new(&fixture.connection)
        .find_one_by_id_any_store(TENDER)
        .unwrap()
        .unwrap();
    assert_eq!(tender.exchange_rates_confirmed_datetime, None);
    assert_eq!(tender.status, TenderStatus::Evaluation);
}
