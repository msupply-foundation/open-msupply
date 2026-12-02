use chrono::{Duration, NaiveDate};
use repository::{
    ActivityLogType, TenderRowRepository, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRowRepository,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::{Value, json};

use crate::{
    NullableUpdate,
    service_provider::ServiceProvider,
    tender::test_util::{tender_at_status, tender_logs, tender_row, tender_supplier_row},
    tender_supplier::{
        UpdateTenderSupplierError as Error, UpdateTenderSupplierInput,
        test_util::{SUPPLIER_A, SUPPLIER_B, seed_supplier_names},
    },
};

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 11, 11).unwrap()
}

fn days(n: i64) -> NaiveDate {
    today() + Duration::days(n)
}

fn set<T>(value: T) -> Option<NullableUpdate<T>> {
    Some(NullableUpdate { value: Some(value) })
}

fn clear<T>() -> Option<NullableUpdate<T>> {
    Some(NullableUpdate { value: None })
}

fn dates(
    id: &str,
    date_sent: Option<NullableUpdate<NaiveDate>>,
    date_responded: Option<NullableUpdate<NaiveDate>>,
    valid_until_date: Option<NullableUpdate<NaiveDate>>,
) -> UpdateTenderSupplierInput {
    UpdateTenderSupplierInput {
        id: id.to_string(),
        date_sent,
        date_responded,
        valid_until_date,
        ..Default::default()
    }
}

#[actix_rt::test]
async fn update_response_details() {
    let (_, connection, connection_manager, _) =
        setup_all("update_tender_supplier_details", MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    let tenders = TenderRowRepository::new(&connection);
    let suppliers = TenderSupplierRowRepository::new(&connection);
    tenders
        .upsert_one(&tender_row("planning", 1, TenderStatus::Planning))
        .unwrap();
    tenders
        .upsert_one(&tender_at_status(
            "award",
            2,
            TenderStatus::NegotiationAndAward,
        ))
        .unwrap();
    tenders
        .upsert_one(&tender_at_status("finalised", 3, TenderStatus::Finalised))
        .unwrap();
    for (id, tender_id) in [
        ("planning_a", "planning"),
        ("award_a", "award"),
        ("finalised_a", "finalised"),
    ] {
        suppliers
            .upsert_one(&tender_supplier_row(
                id,
                tender_id,
                SUPPLIER_A,
                TenderSupplierAddedBy::User,
                None,
            ))
            .unwrap();
    }
    suppliers
        .upsert_one(&tender_supplier_row(
            "award_b",
            "award",
            SUPPLIER_B,
            TenderSupplierAddedBy::User,
            Some(days(-10)),
        ))
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-03.1
    // covers: OMS-REG-PRCM-SRC-03.16
    let updated = service
        .update_tender_supplier(
            &context,
            &store_id,
            UpdateTenderSupplierInput {
                id: "award_a".to_string(),
                date_sent: set(days(-5)),
                date_responded: set(days(-2)),
                supplier_reference: set("Q-1029".to_string()),
                valid_until_date: set(days(60)),
                supplier_comment: set("Prices hold for 60 days".to_string()),
                notes: set("Called on Monday".to_string()),
            },
            today(),
        )
        .unwrap();
    let kept = suppliers
        .find_one_by_id_any_store("award_a")
        .unwrap()
        .unwrap();
    assert_eq!(updated, kept);
    assert_eq!(kept.date_sent, Some(days(-5)));
    assert_eq!(kept.date_responded, Some(days(-2)));
    assert_eq!(kept.supplier_reference.as_deref(), Some("Q-1029"));
    assert_eq!(kept.valid_until_date, Some(days(60)));
    assert_eq!(
        kept.supplier_comment.as_deref(),
        Some("Prices hold for 60 days")
    );
    assert_eq!(kept.notes.as_deref(), Some("Called on Monday"));

    // covers: OMS-REG-PRCM-SRC-03.7
    // Only what changed, with its old and new value, and always the supplier.
    service
        .update_tender_supplier(
            &context,
            &store_id,
            UpdateTenderSupplierInput {
                id: "award_a".to_string(),
                supplier_reference: set("Q-1030".to_string()),
                notes: clear(),
                ..Default::default()
            },
            today(),
        )
        .unwrap();
    let logs = tender_logs(&connection, "award", ActivityLogType::TenderSupplierUpdated);
    assert_eq!(logs.len(), 2);
    let value =
        |text: &Option<String>| serde_json::from_str::<Value>(text.as_ref().unwrap()).unwrap();
    assert_eq!(
        value(&logs[1].changed_from),
        json!({ "supplier-reference": "Q-1029", "notes": "Called on Monday" })
    );
    assert_eq!(
        value(&logs[1].changed_to),
        json!({ "supplier": "Name SUPA", "supplier-reference": "Q-1030", "notes": null })
    );
    // An unchanged save logs nothing.
    service
        .update_tender_supplier(
            &context,
            &store_id,
            UpdateTenderSupplierInput {
                id: "award_a".to_string(),
                supplier_reference: set("Q-1030".to_string()),
                ..Default::default()
            },
            today(),
        )
        .unwrap();
    assert_eq!(
        tender_logs(&connection, "award", ActivityLogType::TenderSupplierUpdated).len(),
        2
    );

    // covers: OMS-REG-PRCM-SRC-03.15
    service
        .update_tender_supplier(
            &context,
            &store_id,
            UpdateTenderSupplierInput {
                id: "planning_a".to_string(),
                supplier_reference: set("PLAN-1".to_string()),
                valid_until_date: set(days(30)),
                ..Default::default()
            },
            today(),
        )
        .unwrap();
    let planning = suppliers
        .find_one_by_id_any_store("planning_a")
        .unwrap()
        .unwrap();
    assert_eq!(planning.supplier_reference.as_deref(), Some("PLAN-1"));
    assert_eq!(planning.valid_until_date, Some(days(30)));

    // covers: OMS-REG-PRCM-SRC-03.2
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("award_b", set(days(1)), None, None),
            today()
        ),
        Err(Error::DateSentInFuture)
    );
    // Today itself is allowed.
    service
        .update_tender_supplier(
            &context,
            &store_id,
            dates("planning_a", set(today()), None, None),
            today(),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-03.3
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("award_b", None, set(days(1)), None),
            today()
        ),
        Err(Error::DateRespondedInFuture)
    );

    // covers: OMS-REG-PRCM-SRC-03.4
    // award_b was sent 10 days ago.
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("award_b", None, set(days(-11)), None),
            today()
        ),
        Err(Error::DateRespondedBeforeDateSent)
    );
    // Moving the date sent after the date responded is the same.
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("award_a", set(days(-1)), None, None),
            today()
        ),
        Err(Error::DateRespondedBeforeDateSent)
    );
    // Responding the day it was sent is allowed.
    service
        .update_tender_supplier(
            &context,
            &store_id,
            dates("award_b", None, set(days(-10)), None),
            today(),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-03.5
    // award_b responded 10 days ago.
    for valid_until in [days(-10), days(-11)] {
        assert_eq!(
            service.update_tender_supplier(
                &context,
                &store_id,
                dates("award_b", None, None, set(valid_until)),
                today()
            ),
            Err(Error::ValidUntilDateNotAfterResponse)
        );
    }
    service
        .update_tender_supplier(
            &context,
            &store_id,
            dates("award_b", None, None, set(days(-9))),
            today(),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-03.6
    // With no date responded, the valid-until date is checked against the date sent.
    service
        .update_tender_supplier(
            &context,
            &store_id,
            dates("award_b", set(days(-5)), clear(), clear()),
            today(),
        )
        .unwrap();
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("award_b", None, None, set(days(-5))),
            today()
        ),
        Err(Error::ValidUntilDateNotAfterResponse)
    );
    service
        .update_tender_supplier(
            &context,
            &store_id,
            dates("award_b", None, None, set(days(-4))),
            today(),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-03.8
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            UpdateTenderSupplierInput {
                id: "finalised_a".to_string(),
                notes: set("Too late".to_string()),
                ..Default::default()
            },
            today(),
        ),
        Err(Error::TenderIsFinalised)
    );
    assert_eq!(
        suppliers
            .find_one_by_id_any_store("finalised_a")
            .unwrap()
            .unwrap()
            .notes,
        None
    );

    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("missing", None, None, None),
            today()
        ),
        Err(Error::TenderSupplierDoesNotExist)
    );
    assert_eq!(
        service.update_tender_supplier(
            &context,
            "store_b",
            dates("award_a", None, None, None),
            today()
        ),
        Err(Error::TenderSupplierDoesNotExist)
    );
}

/// Only the dates a save changes are checked; an untouched saved date never blocks a save.
#[actix_rt::test]
async fn update_checks_only_changed_dates() {
    let (_, connection, connection_manager, _) = setup_all(
        "update_tender_supplier_changed_dates",
        MockDataInserts::all(),
    )
    .await;
    seed_supplier_names(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    let suppliers = TenderSupplierRowRepository::new(&connection);
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_at_status(
            "award",
            1,
            TenderStatus::NegotiationAndAward,
        ))
        .unwrap();
    // Saved before the date rules were kept: it responded before it was sent, and its validity
    // ended before it responded.
    let mut out_of_order = tender_supplier_row(
        "out_of_order",
        "award",
        SUPPLIER_A,
        TenderSupplierAddedBy::User,
        Some(days(-2)),
    );
    out_of_order.date_responded = Some(days(-5));
    out_of_order.valid_until_date = Some(days(-6));
    suppliers.upsert_one(&out_of_order).unwrap();
    // A validity that ended a month ago, a date sent that was entered on a day that is now later
    // than today (a user in another timezone), and a date responded before that date sent.
    let mut expired = tender_supplier_row(
        "expired",
        "award",
        SUPPLIER_B,
        TenderSupplierAddedBy::User,
        Some(days(1)),
    );
    expired.date_responded = Some(days(-40));
    expired.valid_until_date = Some(days(-30));
    suppliers.upsert_one(&expired).unwrap();
    let notes = |id: &str, notes: &str| UpdateTenderSupplierInput {
        id: id.to_string(),
        notes: set(notes.to_string()),
        ..Default::default()
    };

    // covers: OMS-REG-PRCM-SRC-03.4
    // covers: OMS-REG-PRCM-SRC-03.5
    // A notes-only save leaves the saved dates as they are, out of order or not.
    let updated = service
        .update_tender_supplier(
            &context,
            &store_id,
            notes("out_of_order", "Called"),
            today(),
        )
        .unwrap();
    assert_eq!(updated.notes.as_deref(), Some("Called"));
    assert_eq!(updated.date_sent, Some(days(-2)));
    assert_eq!(updated.date_responded, Some(days(-5)));
    assert_eq!(updated.valid_until_date, Some(days(-6)));
    // Changing one date of the out-of-order pair is checked against the other, as saved.
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("out_of_order", None, set(days(-3)), None),
            today()
        ),
        Err(Error::DateRespondedBeforeDateSent)
    );
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("out_of_order", set(days(-4)), None, None),
            today()
        ),
        Err(Error::DateRespondedBeforeDateSent)
    );
    // Changing the date responded also checks the saved valid-until date against it.
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("out_of_order", None, set(days(-2)), None),
            today()
        ),
        Err(Error::ValidUntilDateNotAfterResponse)
    );
    // Putting the pair in order saves, with the valid-until date that goes with it.
    service
        .update_tender_supplier(
            &context,
            &store_id,
            dates("out_of_order", None, set(days(-2)), set(days(30))),
            today(),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-03.5
    // A valid-until date in the past, untouched, doesn't block a save.
    service
        .update_tender_supplier(&context, &store_id, notes("expired", "Expired"), today())
        .unwrap();
    // Nor does a date sent that is now later than today, left as it was.
    service
        .update_tender_supplier(
            &context,
            &store_id,
            dates("expired", None, None, set(days(10))),
            today(),
        )
        .unwrap();
    // A valid-until date changed to one no later than the date responded is still refused.
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("expired", None, None, set(days(-40))),
            today()
        ),
        Err(Error::ValidUntilDateNotAfterResponse)
    );

    // covers: OMS-REG-PRCM-SRC-03.2
    // covers: OMS-REG-PRCM-SRC-03.3
    // A date changed to one later than today is still refused.
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("expired", set(days(2)), None, None),
            today()
        ),
        Err(Error::DateSentInFuture)
    );
    assert_eq!(
        service.update_tender_supplier(
            &context,
            &store_id,
            dates("out_of_order", None, set(days(1)), None),
            today()
        ),
        Err(Error::DateRespondedInFuture)
    );
    let kept = suppliers
        .find_one_by_id_any_store("expired")
        .unwrap()
        .unwrap();
    assert_eq!(kept.date_sent, Some(days(1)));
    assert_eq!(kept.date_responded, Some(days(-40)));
    assert_eq!(kept.valid_until_date, Some(days(10)));
    assert_eq!(kept.notes.as_deref(), Some("Expired"));
}
