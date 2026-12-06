//! What the tender line window shows about an item's history in the store: what was last paid
//! for it, what it costs on average, how much is used and how often it ran out.
//!
//! A figure the store has no data for is None, never 0, so the window can leave it out.

use chrono::{Days, FixedOffset, NaiveDate, NaiveDateTime, NaiveTime, TimeZone};
use repository::{
    DaysOutOfStockFilter, DaysOutOfStockRepository, EqualFilter, StockMovementFilter,
    StockMovementRepository, StorageConnection,
};
use util::{date_with_months_offset, datetime_now};

use crate::{
    PluginOrRepositoryError,
    boajs::context::with_shared_connection,
    item_stats::{Estimates, consumption_by_item, get_item_stats},
    service_provider::ServiceContext,
    tender::{
        attention::day_in_time_zone,
        estimated_costs::DEFAULT_AVERAGE_PRICE_MONTHS,
        purchases::{
            average_price_per_unit, average_price_since, last_purchase, purchases_by_item,
        },
    },
};

#[cfg(test)]
mod test;

/// Twelve whole calendar months, and what the store did with the item in them.
#[derive(Clone, Debug, PartialEq)]
pub struct TenderItemPeriod {
    /// The first day of the first month.
    pub start: NaiveDate,
    /// The last day of the last month.
    pub end: NaiveDate,
    /// Units the store used in the period: its own issues, not consumption estimates. None
    /// when the store has no record of the item by the period's end (no stock movement and no
    /// use): 0 when it held the item and used none.
    pub used: Option<f64>,
    /// Whole days the item was out of stock in the period. None when the store had no stock
    /// movement of the item by the period's end, as it never held it: 0 when it held stock
    /// every day. Days before the store first held the item aren't counted.
    pub days_out_of_stock: Option<f64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TenderItemHistory {
    /// The pack size of the most recent purchase. None with no purchases.
    pub last_pack_size: Option<f64>,
    /// The price per unit of the most recent purchase, in the store's currency.
    pub last_purchase_price_per_unit: Option<f64>,
    /// Total cost over total units of the purchases received in the last 12 months.
    pub average_price_per_unit_12_months: Option<f64>,
    /// The item's average monthly consumption as its stats give it for the store, consumption
    /// estimates included. None when it is 0 and the store used none of the item in either
    /// period.
    pub average_monthly_consumption: Option<f64>,
    /// The 12 whole months to the end of last month, in the user's time zone.
    pub last_12_months: TenderItemPeriod,
    /// The 12 months before those.
    pub prior_12_months: TenderItemPeriod,
}

/// The item's history in the store, as of now. "Today", and so the months the periods cover,
/// is the day it is in the user's `time_zone`.
pub fn get_tender_item_history(
    ctx: &ServiceContext,
    store_id: &str,
    item_id: &str,
    time_zone: FixedOffset,
) -> Result<TenderItemHistory, PluginOrRepositoryError> {
    tender_item_history_at(
        &ctx.connection,
        store_id,
        item_id,
        datetime_now(),
        &time_zone,
    )
}

/// The item's history in the store, as of `now` (UTC), with today counted in `time_zone`.
pub(crate) fn tender_item_history_at(
    connection: &StorageConnection,
    store_id: &str,
    item_id: &str,
    now: NaiveDateTime,
    time_zone: &FixedOffset,
) -> Result<TenderItemHistory, PluginOrRepositoryError> {
    // Lend the connection to a consumption or AMC plugin, as item stats do.
    with_shared_connection(connection, || {
        let item_ids = vec![item_id.to_string()];
        let today = day_in_time_zone(&now, time_zone);

        // Purchases: as the Estimated Costs report reads them.
        let purchases = purchases_by_item(connection, store_id, item_ids.clone())?
            .remove(item_id)
            .unwrap_or_default();
        let last = last_purchase(&purchases);
        let since = average_price_since(now, DEFAULT_AVERAGE_PRICE_MONTHS);

        // The day the store first held the item, if it ever did.
        let first_movement = StockMovementRepository::new(connection).earliest_datetime(
            StockMovementFilter::new()
                .store_id(EqualFilter::equal_to(store_id.to_string()))
                .item_id(EqualFilter::equal_to(item_id.to_string())),
        )?;

        let last_12_start = date_with_months_offset(&today, -12);
        let prior_12_start = date_with_months_offset(&today, -24);
        let period = |start: NaiveDate| -> Result<TenderItemPeriod, PluginOrRepositoryError> {
            // The day before the first of the month twelve months on.
            let end = date_with_months_offset(&start, 12)
                .pred_opt()
                .unwrap_or(start);
            // Movements are stored in UTC: held by the end of `end` in the user's time zone.
            let after_end = start_of_day_in_utc(end + Days::new(1), time_zone);
            let held_by_end = first_movement.is_some_and(|first| first < after_end);

            // Real use only: a central consumption estimate isn't something the store used,
            // and the out-of-stock note compares real demand with this figure. The AMC below
            // keeps estimates, as item stats count them.
            let consumption = consumption_by_item(
                connection,
                store_id,
                &item_ids,
                start,
                end,
                Estimates::Excluded,
            )?;
            let used = match consumption.get(item_id) {
                Some(total) => Some(*total),
                None => held_by_end.then_some(0.0),
            };

            // No row means no full day out of stock in the period, or no stock ever.
            let days_out_of_stock = if held_by_end {
                let rows =
                    DaysOutOfStockRepository::new(connection).query(DaysOutOfStockFilter {
                        item_id: Some(EqualFilter::equal_to(item_id.to_string())),
                        store_id: Some(EqualFilter::equal_to(store_id.to_string())),
                        from: start,
                        to: end,
                    })?;
                // Folded from 0.0: an empty f64 `sum` is -0.0, which reads as "-0".
                Some(rows.iter().fold(0.0, |total, row| total + row.total_dos))
            } else {
                None
            };

            Ok(TenderItemPeriod {
                start,
                end,
                used,
                days_out_of_stock,
            })
        };
        let last_12_months = period(last_12_start)?;
        let prior_12_months = period(prior_12_start)?;

        let average_monthly_consumption =
            get_item_stats(connection, store_id, None, item_ids.clone(), Some(today))?
                .pop()
                .map(|stats| stats.average_monthly_consumption)
                // An AMC of 0 is shown only when there is consumption to average.
                .filter(|amc| {
                    *amc != 0.0 || last_12_months.used_any() || prior_12_months.used_any()
                });

        Ok(TenderItemHistory {
            last_pack_size: last.map(|purchase| purchase.pack_size),
            last_purchase_price_per_unit: last.map(|purchase| purchase.price_per_unit()),
            average_price_per_unit_12_months: average_price_per_unit(&purchases, since),
            average_monthly_consumption,
            last_12_months,
            prior_12_months,
        })
    })
}

/// When the day starts in the time zone, as a UTC datetime.
fn start_of_day_in_utc(day: NaiveDate, time_zone: &FixedOffset) -> NaiveDateTime {
    let midnight = day.and_time(NaiveTime::MIN);
    // A fixed offset has exactly one UTC time for each local time.
    time_zone
        .from_local_datetime(&midnight)
        .single()
        .map(|local| local.naive_utc())
        .unwrap_or(midnight)
}

impl TenderItemPeriod {
    /// Whether any consumption is recorded in the period.
    fn used_any(&self) -> bool {
        self.used.is_some_and(|used| used != 0.0)
    }
}
