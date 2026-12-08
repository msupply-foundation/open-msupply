//! What a store has paid for its items (spec/procurement/plan/rules.md, "Estimated Costs
//! report"): the stock it received from outside suppliers. Shared by the Estimated Costs
//! report and the tender line window's item history, so both read purchases the same way.

use std::collections::HashMap;

use chrono::{Months, NaiveDateTime};
use repository::{
    EqualFilter, InvoiceLine, InvoiceLineFilter, InvoiceLineRepository, InvoiceLineType,
    InvoiceStatus, InvoiceType, RepositoryError, StorageConnection,
};

/// A received purchase of an item: one stock line of an inbound shipment.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Purchase {
    pub(crate) received_datetime: NaiveDateTime,
    pub(crate) pack_size: f64,
    pub(crate) cost_price_per_pack: f64,
    pub(crate) number_of_packs: f64,
}

impl Purchase {
    pub(crate) fn price_per_unit(&self) -> f64 {
        self.cost_price_per_pack / self.pack_size
    }
}

/// The purchase received most recently.
pub(crate) fn last_purchase(purchases: &[Purchase]) -> Option<&Purchase> {
    purchases
        .iter()
        .max_by_key(|purchase| purchase.received_datetime)
}

/// When an average price's period starts: `months` before `now`. Shared so the Estimated Costs
/// report and the tender line window count the same purchases.
pub(crate) fn average_price_since(now: NaiveDateTime, months: u32) -> NaiveDateTime {
    now.checked_sub_months(Months::new(months))
        .unwrap_or(NaiveDateTime::MIN)
}

/// The total cost of the purchases received since `since`, over the total units they brought
/// in, so each purchase counts by how much was bought.
pub(crate) fn average_price_per_unit(purchases: &[Purchase], since: NaiveDateTime) -> Option<f64> {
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
pub(crate) fn purchases_by_item(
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
