use crate::PluginOrRepositoryError;
use crate::item_stats::get_item_stats;
use crate::location::query::{get_available_volume_by_location_type, restricted_location_type_id};
use crate::pricing::item_price::{ItemPriceLookup, get_pricing_for_items};
use crate::requisition::common::get_indicative_price_pref;
use crate::requisition::request_requisition::{ForecastInputs, order_demand};
use crate::service_provider::ServiceContext;
use chrono::{NaiveDate, Utc};
use repository::{
    EqualFilter, ItemRow, ItemRowRepository, LineForecast, RequisitionLineFilter,
    RequisitionLineRepository, RequisitionLineRow, RequisitionRow,
};
use std::collections::{HashMap, HashSet};
use util::uuid::uuid;

pub struct GenerateSuggestedQuantity {
    /// The line's monthly demand, whatever its forecast method
    pub forecast_monthly_consumption: f64,
    pub available_stock_on_hand: f64,
    pub min_months_of_stock: f64,
    pub max_months_of_stock: f64,
}

pub fn generate_suggested_quantity(
    GenerateSuggestedQuantity {
        forecast_monthly_consumption,
        available_stock_on_hand,
        min_months_of_stock,
        max_months_of_stock,
    }: GenerateSuggestedQuantity,
) -> f64 {
    // No demand, or a negative one (an AMC that isn't floored), means nothing to order
    if forecast_monthly_consumption <= 0.0 {
        return 0.0;
    }
    let months_of_stock = available_stock_on_hand / forecast_monthly_consumption;

    let default_min_months_of_stock = if min_months_of_stock == 0.0 {
        max_months_of_stock
    } else {
        min_months_of_stock
    };

    if max_months_of_stock == 0.0 || (months_of_stock > default_min_months_of_stock) {
        return 0.0;
    }

    // Suggested quantity should always round up - we order in units and otherwise we could under-order by a fraction
    ((max_months_of_stock - months_of_stock) * forecast_monthly_consumption).ceil()
}

pub fn generate_requisition_lines(
    ctx: &ServiceContext,
    store_id: &str,
    requisition_row: &RequisitionRow,
    item_ids: Vec<String>,
    period_end: Option<NaiveDate>,
) -> Result<Vec<RequisitionLineRow>, PluginOrRepositoryError> {
    // An internal order brings stock in, so it takes no new line for an inactive item.
    let item_ids: Vec<String> = ItemRowRepository::new(&ctx.connection)
        .find_many_by_id(&item_ids)?
        .into_iter()
        .filter(|item| item.is_active)
        .map(|item| item.id)
        .collect();
    let item_stats_rows = get_item_stats(&ctx.connection, store_id, None, item_ids, period_end)?;
    let populate_price_per_unit = get_indicative_price_pref(&ctx.connection, store_id)?;
    let item_ids = item_stats_rows
        .iter()
        .map(|i| i.item_id.to_string())
        .collect::<Vec<String>>();

    // Item names (denormalised onto the requisition line) and location type
    // restrictions come from the item table rather than from stock data —
    // stockless items have no stock_on_hand row, which previously left
    // item_name empty (#11843).
    let item_by_id: HashMap<String, ItemRow> = ItemRowRepository::new(&ctx.connection)
        .find_many_by_id(&item_ids)?
        .into_iter()
        .map(|item| (item.id.clone(), item))
        .collect();
    let price_list = if populate_price_per_unit {
        Some(get_pricing_for_items(
            &ctx.connection,
            ItemPriceLookup {
                item_ids: item_ids.clone(),
                customer_name_id: None,
            },
        )?)
    } else {
        None
    };
    let location_type_ids: Vec<String> = item_by_id
        .values()
        .filter_map(restricted_location_type_id)
        .map(str::to_string)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let available_volume_by_type =
        get_available_volume_by_location_type(&ctx.connection, store_id, &location_type_ids)?;

    // Each new line takes its default forecast, against the lines already on the order
    let existing_lines: Vec<RequisitionLineRow> = RequisitionLineRepository::new(&ctx.connection)
        .query_by_filter(
            RequisitionLineFilter::new()
                .requisition_id(EqualFilter::equal_to(requisition_row.id.to_string())),
        )?
        .into_iter()
        .map(|line| line.requisition_line_row)
        .collect();
    let mut order = order_demand(&existing_lines);
    let forecast_inputs = ForecastInputs::load(&ctx.connection, store_id, &item_ids)?;
    let mut forecasts = forecast_inputs.default_forecasts(
        &item_stats_rows
            .iter()
            .map(|stats| (stats.item_id.clone(), stats.average_monthly_consumption))
            .collect::<Vec<_>>(),
        &mut order,
    );

    let lines = item_stats_rows
        .into_iter()
        .map(
            |item_stats| -> Result<RequisitionLineRow, PluginOrRepositoryError> {
                let average_monthly_consumption = item_stats.average_monthly_consumption;
                let available_stock_on_hand = item_stats.available_stock_on_hand;
                let forecast = forecasts
                    .remove(&item_stats.item_id)
                    .unwrap_or_else(|| LineForecast::amc(average_monthly_consumption));

                let suggested_quantity = generate_suggested_quantity(GenerateSuggestedQuantity {
                    forecast_monthly_consumption: forecast.monthly_consumption,
                    available_stock_on_hand,
                    min_months_of_stock: requisition_row.min_months_of_stock,
                    max_months_of_stock: requisition_row.max_months_of_stock,
                });
                let item = item_by_id.get(&item_stats.item_id);
                // The line records its item's location type only where the
                // store has locations of that type to report volume for: the
                // supplier's response line reads a location type without a
                // volume as no capacity left
                let (location_type_id, available_volume) = item
                    .and_then(restricted_location_type_id)
                    .and_then(|id| Some((id.to_string(), *available_volume_by_type.get(id)?)))
                    .unzip();

                Ok(RequisitionLineRow {
                    id: uuid(),
                    requisition_id: requisition_row.id.clone(),
                    campaign_id: None,
                    item_name: item.map(|item| item.name.clone()).unwrap_or_default(),
                    item_id: item_stats.item_id.clone(),
                    suggested_quantity,
                    available_stock_on_hand,
                    average_monthly_consumption,
                    snapshot_datetime: Some(Utc::now().naive_utc()),
                    price_per_unit: if let Some(price_list) = &price_list {
                        price_list
                            .get(&item_stats.item_id)
                            .cloned()
                            .unwrap_or_default()
                            .calculated_price_per_unit
                    } else {
                        None
                    },
                    available_volume,
                    location_type_id,
                    forecast_data: forecast.data_json(),
                    forecast_method: forecast.method,
                    forecast_monthly_consumption: forecast.monthly_consumption,
                    // Default
                    comment: None,
                    supply_quantity: 0.0,
                    requested_quantity: 0.0,
                    approved_quantity: 0.0,
                    approval_comment: None,
                    initial_stock_on_hand_units: 0.0,
                    incoming_units: 0.0,
                    outgoing_units: 0.0,
                    loss_in_units: 0.0,
                    addition_in_units: 0.0,
                    expiring_units: 0.0,
                    days_out_of_stock: 0.0,
                    option_id: None,
                })
            },
        )
        .collect::<Result<Vec<_>, _>>()?;

    Ok(lines)
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn suggested_quantity_with_no_or_negative_demand_is_zero() {
        let input = |forecast_monthly_consumption| GenerateSuggestedQuantity {
            forecast_monthly_consumption,
            available_stock_on_hand: 100.0,
            min_months_of_stock: 0.0,
            max_months_of_stock: 3.0,
        };

        assert_eq!(generate_suggested_quantity(input(0.0)), 0.0);
        // Not -130: a negative demand orders nothing
        assert_eq!(generate_suggested_quantity(input(-10.0)), 0.0);
        // A positive demand still orders up to the maximum: 3 * 50 - 100
        assert_eq!(generate_suggested_quantity(input(50.0)), 50.0);
    }
}
