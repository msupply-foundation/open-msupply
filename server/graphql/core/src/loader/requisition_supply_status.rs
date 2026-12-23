use std::collections::HashMap;

use actix_web::web::Data;
use async_graphql::dataloader::*;
use repository::{
    EqualFilter, FloatFilter, InvoiceLineFilter, InvoiceLineRepository, RequisitionLine,
    RequisitionLineFilter, RequisitionLineRepository,
};
use service::service_provider::ServiceProvider;

use super::RequisitionAndItemId;

/// Units of an item already on a requisition's shipments: every linked invoice
/// line of that item, placeholders included, whatever the invoice's status
/// (`RequisitionLineSupplyStatus::quantity_in_invoices`).
///
/// Reads only the shipment lines of the items asked for, never the
/// requisition's own lines, so a page of lines costs a page's worth of reads
/// (issue 3019). A key with nothing issued has no entry.
pub struct RequisitionItemIssuedLoader {
    pub service_provider: Data<ServiceProvider>,
}

impl Loader<RequisitionAndItemId> for RequisitionItemIssuedLoader {
    type Value = f64;
    type Error = async_graphql::Error;

    async fn load(
        &self,
        keys: &[RequisitionAndItemId],
    ) -> Result<HashMap<RequisitionAndItemId, Self::Value>, Self::Error> {
        let service_context = self.service_provider.basic_context()?;

        let requisition_ids = util::dedup_iter(keys.iter().map(|key| key.requisition_id.clone()));
        let item_ids = util::dedup_iter(keys.iter().map(|key| key.item_id.clone()));

        let invoice_lines = InvoiceLineRepository::new(&service_context.connection)
            .query_by_filter(
                InvoiceLineFilter::new()
                    .requisition_id(EqualFilter::equal_any(requisition_ids))
                    .item_id(EqualFilter::equal_any(item_ids)),
            )?;

        let mut issued: HashMap<RequisitionAndItemId, f64> = HashMap::new();
        for line in invoice_lines {
            let Some(requisition_id) = &line.invoice_row.requisition_id else {
                continue;
            };
            *issued
                .entry(RequisitionAndItemId::new(requisition_id, &line.item_row.id))
                .or_default() +=
                line.invoice_line_row.pack_size * line.invoice_line_row.number_of_packs;
        }
        Ok(issued)
    }
}

/// The lines of each requisition with something left to supply
/// (`RequisitionLineNode.remainingQuantityToSupply` above zero), worked out by
/// the database so only those lines come back (issue 3019).
pub struct RequisitionLinesRemainingToSupplyLoader {
    pub service_provider: Data<ServiceProvider>,
}

impl Loader<String> for RequisitionLinesRemainingToSupplyLoader {
    type Value = Vec<RequisitionLine>;
    type Error = async_graphql::Error;

    async fn load(
        &self,
        requisition_ids: &[String],
    ) -> Result<HashMap<String, Self::Value>, Self::Error> {
        let service_context = self.service_provider.basic_context()?;

        let remaining = RequisitionLineRepository::new(&service_context.connection)
            .query_by_filter(
                RequisitionLineFilter::new()
                    .requisition_id(EqualFilter::equal_any(requisition_ids.to_owned()))
                    .remaining_quantity_to_supply(FloatFilter::greater_than(0.0)),
            )?;

        let mut result: HashMap<String, Vec<RequisitionLine>> = HashMap::new();
        for requisition_line in remaining {
            result
                .entry(requisition_line.requisition_line_row.requisition_id.clone())
                .or_default()
                .push(requisition_line);
        }
        Ok(result)
    }
}
