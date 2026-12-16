use chrono::{FixedOffset, NaiveDate, NaiveDateTime};
use repository::{
    ConsumptionEstimateRow, ConsumptionEstimateRowRepository, InvoiceLineRow, InvoiceLineType,
    InvoiceRow, InvoiceStatus, InvoiceType, ItemLinkRow, ItemLinkRowRepository, ItemRow,
    StorageConnection,
    mock::{MockData, MockDataInserts, mock_name_a, mock_store_a, mock_store_b},
    test_db::setup_all_with_data,
};

use super::{TenderItemHistory, TenderItemPeriod, tender_item_history_at};
use crate::item_stats::get_item_stats;

const BOUGHT: &str = "history_bought";
const USED: &str = "history_used";
const USED_LONG_AGO: &str = "history_used_long_ago";
const NEW: &str = "history_new";
const NONE: &str = "history_none";
/// Its purchase and issue are recorded under its own id, then it is merged into NEW.
const MERGED: &str = "history_merged";
/// First received at 20:00 UTC on 31 Oct 2025, the last day of the earlier period: still that
/// day in UTC, but already 1 November at UTC+12.
const LATE_ON_THE_LAST_DAY: &str = "history_late_on_the_last_day";

fn date(year: i32, month: u32, day: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(year, month, day).unwrap()
}

/// Midday UTC.
fn midday(year: i32, month: u32, day: u32) -> NaiveDateTime {
    date(year, month, day).and_hms_opt(12, 0, 0).unwrap()
}

/// The date the tests take as now: the later period is Nov 2025 – Oct 2026.
fn now() -> NaiveDateTime {
    midday(2026, 11, 18)
}

fn utc() -> FixedOffset {
    FixedOffset::east_opt(0).unwrap()
}

fn hours_east(hours: i32) -> FixedOffset {
    FixedOffset::east_opt(hours * 60 * 60).unwrap()
}

fn item(id: &str) -> ItemRow {
    ItemRow {
        id: id.to_string(),
        name: id.to_string(),
        code: id.to_string(),
        ..Default::default()
    }
}

/// An inbound shipment received from an outside supplier, with one stock line of the item.
fn received(
    id: &str,
    item_id: &str,
    at: NaiveDateTime,
    pack_size: f64,
    cost_price_per_pack: f64,
    number_of_packs: f64,
) -> (InvoiceRow, InvoiceLineRow) {
    (
        InvoiceRow {
            id: id.to_string(),
            store_id: mock_store_a().id,
            name_id: mock_name_a().id,
            r#type: InvoiceType::InboundShipment,
            status: InvoiceStatus::Verified,
            created_datetime: at,
            received_datetime: Some(at),
            verified_datetime: Some(at),
            currency_rate: 1.0,
            ..Default::default()
        },
        InvoiceLineRow {
            id: format!("{id}_line"),
            invoice_id: id.to_string(),
            item_id: item_id.to_string(),
            item_name: item_id.to_string(),
            item_code: item_id.to_string(),
            r#type: InvoiceLineType::StockIn,
            pack_size,
            cost_price_per_pack,
            number_of_packs,
            ..Default::default()
        },
    )
}

/// The same movement, in store B.
fn in_store_b((invoice, line): (InvoiceRow, InvoiceLineRow)) -> (InvoiceRow, InvoiceLineRow) {
    (
        InvoiceRow {
            store_id: mock_store_b().id,
            ..invoice
        },
        line,
    )
}

/// Units of the item issued on an outbound shipment: consumption.
fn issued(id: &str, item_id: &str, at: NaiveDateTime, units: f64) -> (InvoiceRow, InvoiceLineRow) {
    (
        InvoiceRow {
            id: id.to_string(),
            store_id: mock_store_a().id,
            name_id: mock_name_a().id,
            r#type: InvoiceType::OutboundShipment,
            status: InvoiceStatus::Shipped,
            created_datetime: at,
            picked_datetime: Some(at),
            shipped_datetime: Some(at),
            ..Default::default()
        },
        InvoiceLineRow {
            id: format!("{id}_line"),
            invoice_id: id.to_string(),
            item_id: item_id.to_string(),
            item_name: item_id.to_string(),
            item_code: item_id.to_string(),
            r#type: InvoiceLineType::StockOut,
            pack_size: 1.0,
            number_of_packs: units,
            ..Default::default()
        },
    )
}

fn movements() -> Vec<(InvoiceRow, InvoiceLineRow)> {
    vec![
        // Bought: purchases only, received and never issued.
        // More than 12 months ago, so it isn't in the average.
        received("bought_old", BOUGHT, midday(2025, 6, 1), 10.0, 50.0, 10.0),
        // Newer, but the receiving end of a transfer, known only by its linked invoice.
        {
            let (invoice, line) = received(
                "bought_linked_transfer",
                BOUGHT,
                midday(2026, 11, 11),
                3.0,
                999.0,
                1.0,
            );
            (
                InvoiceRow {
                    linked_invoice_id: Some("bought_old".to_string()),
                    ..invoice
                },
                line,
            )
        },
        received("bought_earlier", BOUGHT, midday(2026, 9, 1), 1.0, 4.0, 50.0),
        received(
            "bought_recent",
            BOUGHT,
            midday(2026, 10, 15),
            20.0,
            200.0,
            5.0,
        ),
        // Newer, but transferred from another store: not a purchase.
        {
            let (invoice, line) = received(
                "bought_transfer",
                BOUGHT,
                midday(2026, 11, 10),
                1.0,
                999.0,
                1.0,
            );
            (
                InvoiceRow {
                    name_store_id: Some(mock_store_b().id),
                    ..invoice
                },
                line,
            )
        },
        // Used: issued in both periods, and out of stock for a while in the later one.
        received("used_in", USED, midday(2024, 12, 1), 1.0, 1.0, 100.0),
        issued("used_prior", USED, midday(2025, 3, 1), 30.0),
        // The prior period's last day and the later period's first.
        issued("used_prior_last_day", USED, midday(2025, 10, 31), 10.0),
        issued("used_last_first_day", USED, midday(2025, 11, 1), 20.0),
        // Runs out on 10 Feb 2026 and is restocked on the 20th: out of stock 11–19 Feb.
        issued("used_out", USED, midday(2026, 2, 10), 40.0),
        received("used_restock", USED, midday(2026, 2, 20), 1.0, 1.0, 50.0),
        issued("used_last_day", USED, midday(2026, 10, 31), 10.0),
        // This month: in neither period.
        issued("used_this_month", USED, midday(2026, 11, 5), 5.0),
        // Used long ago: issued once in the prior period, out of stock ever since.
        received(
            "long_ago_in",
            USED_LONG_AGO,
            midday(2025, 1, 10),
            1.0,
            1.0,
            10.0,
        ),
        issued("long_ago_out", USED_LONG_AGO, midday(2025, 2, 10), 10.0),
        // New: first received in the later period, never issued.
        received("new_in", NEW, midday(2026, 3, 1), 1.0, 1.0, 10.0),
        // Merged into NEW later: bought and used under its own id.
        received("merged_in", MERGED, midday(2026, 10, 1), 5.0, 50.0, 2.0),
        issued("merged_out", MERGED, midday(2026, 10, 2), 3.0),
        // First held late on the earlier period's last day, in UTC.
        received(
            "late_on_the_last_day_in",
            LATE_ON_THE_LAST_DAY,
            date(2025, 10, 31).and_hms_opt(20, 0, 0).unwrap(),
            1.0,
            1.0,
            10.0,
        ),
        // Store B's purchases and use: none of them are store A's history.
        in_store_b(received(
            "store_b_bought",
            BOUGHT,
            midday(2026, 11, 12),
            7.0,
            700.0,
            1.0,
        )),
        in_store_b(received(
            "store_b_used_in",
            USED,
            midday(2024, 11, 1),
            1.0,
            1.0,
            1000.0,
        )),
        in_store_b(issued("store_b_used_out", USED, midday(2026, 1, 1), 500.0)),
        in_store_b(received(
            "store_b_none_in",
            NONE,
            midday(2025, 1, 1),
            1.0,
            1.0,
            10.0,
        )),
        in_store_b(issued("store_b_none_out", NONE, midday(2025, 2, 1), 5.0)),
    ]
}

async fn setup(db_name: &str) -> StorageConnection {
    let (invoices, invoice_lines) = movements().into_iter().unzip();
    let (_, connection, _, _) = setup_all_with_data(
        db_name,
        MockDataInserts::all(),
        MockData {
            items: [
                BOUGHT,
                USED,
                USED_LONG_AGO,
                NEW,
                NONE,
                MERGED,
                LATE_ON_THE_LAST_DAY,
            ]
            .into_iter()
            .map(item)
            .collect(),
            invoices,
            invoice_lines,
            ..Default::default()
        },
    )
    .await;

    // Days out of stock count local days and consumption UTC ones: run in UTC so both fall on
    // the dates above. (Postgres counts in the session's time zone, UTC in CI.)
    // SAFETY: nextest runs each test in its own process, and nothing else in this one reads or
    // writes the environment while it's being changed.
    unsafe { std::env::set_var("TZ", "UTC") };
    connection
}

/// The history as a user in UTC sees it.
fn history(connection: &StorageConnection, item_id: &str, now: NaiveDateTime) -> TenderItemHistory {
    history_in(connection, item_id, now, utc())
}

fn history_in(
    connection: &StorageConnection,
    item_id: &str,
    now: NaiveDateTime,
    time_zone: FixedOffset,
) -> TenderItemHistory {
    tender_item_history_at(connection, &mock_store_a().id, item_id, now, &time_zone).unwrap()
}

fn period(
    start: NaiveDate,
    end: NaiveDate,
    used: Option<f64>,
    days_out_of_stock: Option<f64>,
) -> TenderItemPeriod {
    TenderItemPeriod {
        start,
        end,
        used,
        days_out_of_stock,
    }
}

// covers: OMS-REG-PRCM-ITM-11.1
// covers: OMS-REG-PRCM-ITM-11.2
// covers: OMS-REG-PRCM-ITM-11.3
// covers: OMS-REG-PRCM-ITM-11.9
#[actix_rt::test]
async fn tender_item_history_from_purchases() {
    let connection = setup("tender_item_history_from_purchases").await;

    let bought = history(&connection, BOUGHT, now());
    // The most recent purchase gives the pack size and last price: 200 per pack of 20. The
    // newer transfers (one known by its name's store, one by its linked invoice) and store B's
    // purchase aren't purchases of this store.
    assert_eq!(bought.last_pack_size, Some(20.0));
    assert_eq!(bought.last_purchase_price_per_unit, Some(10.0));
    // Weighted by units, over the last 12 months only: (200 × 5 + 4 × 50) / (5 × 20 + 50 × 1),
    // where the plain mean of the two prices would be 7.
    assert_eq!(bought.average_price_per_unit_12_months, Some(8.0));

    // An item never bought here has no prices, though store B bought it.
    let none = history(&connection, NONE, now());
    assert_eq!(none.last_pack_size, None);
    assert_eq!(none.last_purchase_price_per_unit, None);
    assert_eq!(none.average_price_per_unit_12_months, None);

    // Bought more than 12 months ago only: a last price, but no average.
    let bought_later = history(&connection, BOUGHT, midday(2027, 11, 1));
    assert_eq!(bought_later.last_purchase_price_per_unit, Some(10.0));
    assert_eq!(bought_later.average_price_per_unit_12_months, None);
}

// covers: OMS-REG-PRCM-ITM-11.5
// covers: OMS-REG-PRCM-ITM-11.6
// covers: OMS-REG-PRCM-ITM-11.7
// covers: OMS-REG-PRCM-ITM-11.9
#[actix_rt::test]
async fn tender_item_history_usage_and_days_out_of_stock() {
    let connection = setup("tender_item_history_usage_and_days_out_of_stock").await;
    let last = |used, days| period(date(2025, 11, 1), date(2026, 10, 31), used, days);
    let prior = |used, days| period(date(2024, 11, 1), date(2025, 10, 31), used, days);

    // Issued 20 + 40 + 10 in the later period and 30 + 10 in the earlier; this month's 5
    // counts in neither, and nor does store B's 500. Out of stock 11–19 Feb 2026, and in stock every day of the earlier
    // period it was held.
    let used = history(&connection, USED, now());
    assert_eq!(used.last_12_months, last(Some(70.0), Some(9.0)));
    assert_eq!(used.prior_12_months, prior(Some(40.0), Some(0.0)));
    // The AMC is the item stats' own figure for the store.
    let stats = get_item_stats(
        &connection,
        &mock_store_a().id,
        None,
        vec![USED.to_string()],
        Some(now().date()),
    )
    .unwrap()
    .pop()
    .unwrap();
    assert!(stats.average_monthly_consumption > 0.0);
    assert_eq!(
        used.average_monthly_consumption,
        Some(stats.average_monthly_consumption)
    );

    // Out of stock from 11 Feb 2025: the 263 days to the end of that period and every day
    // of the later one. Nothing issued lately, so its AMC is 0, not "no data".
    let long_ago = history(&connection, USED_LONG_AGO, now());
    assert_eq!(long_ago.prior_12_months, prior(Some(10.0), Some(263.0)));
    assert_eq!(long_ago.last_12_months, last(Some(0.0), Some(365.0)));
    assert_eq!(long_ago.average_monthly_consumption, Some(0.0));

    // Held but never issued: zero use and no days out, where it was held.
    let bought = history(&connection, BOUGHT, now());
    assert_eq!(bought.last_12_months, last(Some(0.0), Some(0.0)));
    assert_eq!(bought.prior_12_months, prior(Some(0.0), Some(0.0)));
    assert_eq!(bought.average_monthly_consumption, None);
    // A plain zero, not -0.0, which equals 0.0 but is sent and shown as "-0".
    assert!(
        bought
            .last_12_months
            .days_out_of_stock
            .unwrap()
            .is_sign_positive(),
        "days out of stock is -0.0"
    );

    // First held in the later period: no record of it in the earlier one.
    let new = history(&connection, NEW, now());
    assert_eq!(new.last_12_months, last(Some(0.0), Some(0.0)));
    assert_eq!(new.prior_12_months, prior(None, None));
    assert_eq!(new.average_monthly_consumption, None);

    // Never held here: no data at all, though store B held and used it.
    let none = history(&connection, NONE, now());
    assert_eq!(none.last_12_months, last(None, None));
    assert_eq!(none.prior_12_months, prior(None, None));
    assert_eq!(none.average_monthly_consumption, None);
}

// covers: OMS-REG-PRCM-ITM-11.11
#[actix_rt::test]
async fn tender_item_history_periods() {
    let connection = setup("tender_item_history_periods").await;
    let periods = |now| {
        let history = history(&connection, NONE, now);
        (
            (history.last_12_months.start, history.last_12_months.end),
            (history.prior_12_months.start, history.prior_12_months.end),
        )
    };

    // Whole months to the end of last month, wherever in the month today is.
    let november = (
        (date(2025, 11, 1), date(2026, 10, 31)),
        (date(2024, 11, 1), date(2025, 10, 31)),
    );
    assert_eq!(periods(now()), november);
    assert_eq!(
        periods(date(2026, 11, 1).and_hms_opt(0, 0, 0).unwrap()),
        november
    );
    assert_eq!(
        periods(date(2026, 11, 30).and_hms_opt(23, 59, 59).unwrap()),
        november
    );
    // Across a year end, and ending in a leap February.
    assert_eq!(
        periods(midday(2027, 1, 5)),
        (
            (date(2026, 1, 1), date(2026, 12, 31)),
            (date(2025, 1, 1), date(2025, 12, 31)),
        )
    );
    assert_eq!(
        periods(midday(2028, 3, 10)),
        (
            (date(2027, 3, 1), date(2028, 2, 29)),
            (date(2026, 3, 1), date(2027, 2, 28)),
        )
    );

    // A month on, the later period gains November's issue and drops the one on 1 Nov 2025.
    let used = history(&connection, USED, midday(2026, 12, 2));
    assert_eq!(used.last_12_months.used, Some(40.0 + 10.0 + 5.0));
}

// covers: OMS-REG-PRCM-ITM-11.1
// covers: OMS-REG-PRCM-ITM-11.5
#[actix_rt::test]
async fn tender_item_history_merged_item() {
    let connection = setup("tender_item_history_merged_item").await;
    let link = ItemLinkRow {
        id: MERGED.to_string(),
        item_id: NEW.to_string(),
    };
    ItemLinkRowRepository::new(&connection)
        .upsert_one(&link)
        .unwrap();

    // The merged item's purchase and issue are the item's own: its purchase, 50 per pack of 5,
    // is the latest, the average is (1 × 10 + 50 × 2) / (10 × 1 + 2 × 5), and its 3 units
    // issued count as use.
    let new = history(&connection, NEW, now());
    assert_eq!(new.last_pack_size, Some(5.0));
    assert_eq!(new.last_purchase_price_per_unit, Some(10.0));
    assert_eq!(new.average_price_per_unit_12_months, Some(5.5));
    assert_eq!(new.last_12_months.used, Some(3.0));
}

// covers: OMS-REG-PRCM-ITM-11.11
#[actix_rt::test]
async fn tender_item_history_in_the_users_time_zone() {
    let connection = setup("tender_item_history_in_the_users_time_zone").await;
    let periods = |now, time_zone| {
        let history = history_in(&connection, NONE, now, time_zone);
        (history.last_12_months.start, history.prior_12_months.start)
    };
    let november = (date(2025, 11, 1), date(2024, 11, 1));
    let october = (date(2025, 10, 1), date(2024, 10, 1));

    // 8pm on 31 October at UTC-5 is already 1 November in UTC: the user's months are still
    // October's.
    let early_1_november_utc = date(2026, 11, 1).and_hms_opt(1, 0, 0).unwrap();
    assert_eq!(periods(early_1_november_utc, utc()), november);
    assert_eq!(periods(early_1_november_utc, hours_east(-5)), october);

    // At UTC+12, 1 November starts while it's still 31 October in UTC.
    let late_31_october_utc = date(2026, 10, 31).and_hms_opt(13, 0, 0).unwrap();
    assert_eq!(periods(late_31_october_utc, utc()), october);
    assert_eq!(periods(late_31_october_utc, hours_east(12)), november);

    // First held at 8pm UTC on the earlier period's last day: held by its end in UTC, but at
    // UTC+12 it arrived the day after, so the store has no record of it in that period.
    let held_late = |time_zone| {
        history_in(&connection, LATE_ON_THE_LAST_DAY, now(), time_zone)
            .prior_12_months
            .used
    };
    assert_eq!(held_late(utc()), Some(0.0));
    assert_eq!(held_late(hours_east(12)), None);
}

// covers: OMS-REG-PRCM-ITM-11.5
// covers: OMS-REG-PRCM-ITM-11.14
#[actix_rt::test]
async fn tender_item_history_leaves_estimates_out_of_use() {
    let connection = setup("tender_item_history_leaves_estimates_out_of_use").await;
    let estimate = |id: &str, item_id: &str, on: NaiveDate, quantity: f64| {
        ConsumptionEstimateRowRepository::new(&connection)
            .upsert_one(&ConsumptionEstimateRow {
                id: id.to_string(),
                store_id: mock_store_a().id,
                date: on,
                quantity,
                item_id: item_id.to_string(),
                ..Default::default()
            })
            .unwrap();
    };
    // NONE: never held or issued here, only estimated, in both periods and lately.
    estimate("estimate_prior", NONE, date(2025, 6, 15), 20.0);
    estimate("estimate_last", NONE, date(2026, 6, 15), 30.0);
    estimate("estimate_sep", NONE, date(2026, 9, 15), 30.0);
    estimate("estimate_oct", NONE, date(2026, 10, 15), 30.0);
    estimate("estimate_nov", NONE, date(2026, 11, 10), 30.0);
    // USED: an estimate on top of its real issues in the later period.
    estimate("estimate_used", USED, date(2026, 5, 15), 1000.0);

    // Estimates aren't use: the store has no record of using NONE, so no figures and no
    // change. The AMC still counts them, as item stats do.
    let none = history(&connection, NONE, now());
    assert_eq!(none.last_12_months.used, None);
    assert_eq!(none.prior_12_months.used, None);
    assert_eq!(none.last_12_months.days_out_of_stock, None);
    let stats = |item_id: &str| {
        get_item_stats(
            &connection,
            &mock_store_a().id,
            None,
            vec![item_id.to_string()],
            Some(now().date()),
        )
        .unwrap()
        .pop()
        .unwrap()
        .average_monthly_consumption
    };
    assert!(stats(NONE) > 0.0);
    assert_eq!(none.average_monthly_consumption, Some(stats(NONE)));

    // USED keeps its real 70 units, not 1,070, beside the days it was out of stock.
    let used = history(&connection, USED, now());
    assert_eq!(used.last_12_months.used, Some(70.0));
    assert_eq!(used.last_12_months.days_out_of_stock, Some(9.0));
}
