//! The Estimated Costs report's figures (spec/procurement/plan/rules.md, "Estimated Costs
//! report"): each tender line's price per unit, from what the store has paid before or the
//! line's estimated price, and the cost it predicts for the line's quantity.

use std::collections::HashMap;

use chrono::{Months, NaiveDateTime, Utc};
use repository::{
    EqualFilter, InvoiceLine, InvoiceLineFilter, InvoiceLineRepository, InvoiceLineType,
    InvoiceStatus, InvoiceType, RepositoryError, StorageConnection, TenderLineFilter,
    TenderLineRepository, TenderLineRow,
};

use crate::{
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

#[cfg(test)]
mod test;

/// The number of months the average price covers when none is given.
pub const DEFAULT_AVERAGE_PRICE_MONTHS: u32 = 12;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TenderEstimatedCostBasis {
    /// The item's price on the stock most recently received from a supplier.
    LastPurchase,
    /// The item's average price on the stock received from suppliers in the period.
    AveragePrice,
    /// The estimated price per unit entered on the line.
    EstimatedPrice,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TenderEstimatedCostsInput {
    pub tender_id: String,
    pub basis: TenderEstimatedCostBasis,
    /// The period of an average price, in months up to now. 12 when not given.
    pub months: Option<u32>,
}

/// A purchase the price came from.
#[derive(Clone, Debug, PartialEq)]
pub struct TenderLinePurchase {
    pub received_datetime: NaiveDateTime,
    pub pack_size: f64,
    pub cost_price_per_pack: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TenderLineEstimatedCost {
    pub tender_line: TenderLineRow,
    /// None when the item has no price on the basis: the report reads "No data available".
    pub price_per_unit: Option<f64>,
    /// The purchase the price came from, for the last purchase basis.
    pub last_purchase: Option<TenderLinePurchase>,
    /// The price per unit × the line's pack size. None for a line with no pack size.
    pub predicted_price_per_pack: Option<f64>,
    /// The predicted price per pack × the line's number of packs or, for a line with a total
    /// quantity and no pack size, the price per unit × the total. None when the line has no
    /// price, or no quantity to price.
    pub predicted_cost: Option<f64>,
}

/// One entry per tender line, in line order.
#[derive(Clone, Debug, PartialEq)]
pub struct TenderEstimatedCosts {
    pub lines: Vec<TenderLineEstimatedCost>,
    pub lines_without_price: u32,
    /// The period the average price covers.
    pub months: u32,
    /// The sum of the lines' predicted costs.
    pub total_cost: f64,
    /// Whether any line holds an estimated price, so the estimated price basis can be offered.
    pub has_estimated_prices: bool,
}

#[derive(Debug, PartialEq)]
pub enum TenderEstimatedCostsError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// The period must be at least one month.
    InvalidMonths,
    DatabaseError(RepositoryError),
}

pub fn tender_estimated_costs(
    ctx: &ServiceContext,
    store_id: &str,
    input: TenderEstimatedCostsInput,
) -> Result<TenderEstimatedCosts, TenderEstimatedCostsError> {
    let connection = &ctx.connection;
    find_store_tender(connection, store_id, &input.tender_id)?;
    let months = input.months.unwrap_or(DEFAULT_AVERAGE_PRICE_MONTHS);
    if months == 0 {
        return Err(TenderEstimatedCostsError::InvalidMonths);
    }

    let tender_lines = TenderLineRepository::new(connection).query_by_filter(
        TenderLineFilter::new().tender_id(EqualFilter::equal_to(input.tender_id.clone())),
    )?;
    let item_ids: Vec<String> = tender_lines
        .iter()
        .map(|line| line.item_id.clone())
        .collect();
    let purchases = purchases_by_item(connection, store_id, item_ids)?;
    let since = Utc::now()
        .naive_utc()
        .checked_sub_months(Months::new(months))
        .unwrap_or(NaiveDateTime::MIN);

    let lines: Vec<TenderLineEstimatedCost> = tender_lines
        .into_iter()
        .map(|tender_line| {
            let item_purchases = purchases
                .get(&tender_line.item_id)
                .map(Vec::as_slice)
                .unwrap_or_default();
            let (price_per_unit, last_purchase) = match input.basis {
                TenderEstimatedCostBasis::LastPurchase => {
                    let last = item_purchases
                        .iter()
                        .max_by_key(|purchase| purchase.received_datetime);
                    (
                        last.map(|purchase| purchase.cost_price_per_pack / purchase.pack_size),
                        last.map(|purchase| TenderLinePurchase {
                            received_datetime: purchase.received_datetime,
                            pack_size: purchase.pack_size,
                            cost_price_per_pack: purchase.cost_price_per_pack,
                        }),
                    )
                }
                TenderEstimatedCostBasis::AveragePrice => {
                    (average_price_per_unit(item_purchases, since), None)
                }
                TenderEstimatedCostBasis::EstimatedPrice => {
                    (tender_line.estimated_price_per_unit, None)
                }
            };
            let (predicted_price_per_pack, predicted_cost) =
                predicted_cost(&tender_line, price_per_unit);
            TenderLineEstimatedCost {
                tender_line,
                price_per_unit,
                last_purchase,
                predicted_price_per_pack,
                predicted_cost,
            }
        })
        .collect();

    let lines_without_price = lines
        .iter()
        .filter(|line| line.price_per_unit.is_none())
        .count() as u32;
    let total_cost = lines.iter().filter_map(|line| line.predicted_cost).sum();
    let has_estimated_prices = lines
        .iter()
        .any(|line| line.tender_line.estimated_price_per_unit.is_some());
    Ok(TenderEstimatedCosts {
        lines,
        lines_without_price,
        months,
        total_cost,
        has_estimated_prices,
    })
}

/// The line's predicted price per pack and predicted cost at the price per unit.
fn predicted_cost(line: &TenderLineRow, price_per_unit: Option<f64>) -> (Option<f64>, Option<f64>) {
    let Some(price_per_unit) = price_per_unit else {
        return (None, None);
    };
    match line.pack_size {
        Some(pack_size) => {
            let price_per_pack = price_per_unit * pack_size;
            (
                Some(price_per_pack),
                line.number_of_packs
                    .map(|number_of_packs| price_per_pack * number_of_packs as f64),
            )
        }
        None => (
            None,
            line.total_quantity.map(|total| price_per_unit * total),
        ),
    }
}

/// A received purchase of an item: one stock line of an inbound shipment.
#[derive(Clone)]
struct Purchase {
    received_datetime: NaiveDateTime,
    pack_size: f64,
    cost_price_per_pack: f64,
    number_of_packs: f64,
}

/// The total cost of the purchases received since `since`, over the total units they brought
/// in, so each purchase counts by how much was bought.
fn average_price_per_unit(purchases: &[Purchase], since: NaiveDateTime) -> Option<f64> {
    let (cost, units) = purchases
        .iter()
        .filter(|purchase| purchase.received_datetime >= since)
        .fold((0.0, 0.0), |(cost, units), purchase| {
            (
                cost + purchase.cost_price_per_pack * purchase.number_of_packs,
                units + purchase.number_of_packs * purchase.pack_size,
            )
        });
    (units > 0.0).then(|| cost / units)
}

/// Stock the store received from an outside supplier on an inbound shipment that has been
/// received or verified, by item. A transfer from another store isn't a purchase.
fn purchases_by_item(
    connection: &StorageConnection,
    store_id: &str,
    item_ids: Vec<String>,
) -> Result<HashMap<String, Vec<Purchase>>, RepositoryError> {
    let lines = InvoiceLineRepository::new(connection).query_by_filter(
        InvoiceLineFilter::new()
            .store_id(EqualFilter::equal_to(store_id.to_string()))
            .item_id(EqualFilter::equal_any(item_ids))
            .r#type(InvoiceLineType::StockIn.equal_to())
            .invoice_type(InvoiceType::InboundShipment.equal_to())
            .invoice_status(EqualFilter::equal_any(vec![
                InvoiceStatus::Received,
                InvoiceStatus::Verified,
            ])),
    )?;

    let mut purchases: HashMap<String, Vec<Purchase>> = HashMap::new();
    for InvoiceLine {
        invoice_line_row: line,
        invoice_row: invoice,
        item_row: item,
        ..
    } in lines
    {
        let is_transfer = invoice.linked_invoice_id.is_some() || invoice.name_store_id.is_some();
        let Some(received_datetime) = invoice.received_datetime.or(invoice.verified_datetime)
        else {
            continue;
        };
        if is_transfer || line.pack_size <= 0.0 {
            continue;
        }
        purchases.entry(item.id).or_default().push(Purchase {
            received_datetime,
            pack_size: line.pack_size,
            cost_price_per_pack: line.cost_price_per_pack,
            number_of_packs: line.number_of_packs,
        });
    }
    Ok(purchases)
}

impl From<RepositoryError> for TenderEstimatedCostsError {
    fn from(error: RepositoryError) -> Self {
        TenderEstimatedCostsError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for TenderEstimatedCostsError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => TenderEstimatedCostsError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => TenderEstimatedCostsError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                TenderEstimatedCostsError::DatabaseError(error)
            }
        }
    }
}
