use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use service::tender_quote::SupplierTenderQuote;

use super::{quote_read_context, types::TenderQuoteNode};
use crate::types::TenderNodeStatus;

/// One of a supplier's quotes on the store's tenders, with its tender
pub struct SupplierTenderQuoteNode {
    listed: SupplierTenderQuote,
}

#[Object]
impl SupplierTenderQuoteNode {
    pub async fn tender_id(&self) -> &str {
        &self.listed.tender.id
    }

    pub async fn tender_number(&self) -> i64 {
        self.listed.tender.tender_number
    }

    pub async fn tender_description(&self) -> &Option<String> {
        &self.listed.tender.description
    }

    pub async fn tender_status(&self) -> TenderNodeStatus {
        self.listed.tender.status.into()
    }

    /// When the supplier responded to the tender
    pub async fn date_responded(&self) -> Option<NaiveDate> {
        self.listed.date_responded
    }

    /// The quote, with its line, item, offer and evaluation
    pub async fn quote(&self) -> TenderQuoteNode {
        TenderQuoteNode::from_domain(self.listed.quote.clone())
    }
}

#[derive(SimpleObject)]
pub struct SupplierTenderQuoteConnector {
    pub total_count: u32,
    pub nodes: Vec<SupplierTenderQuoteNode>,
}

pub fn get_supplier_tender_quotes(
    ctx: &Context<'_>,
    store_id: &str,
    supplier_id: &str,
) -> Result<SupplierTenderQuoteConnector> {
    let service_context = quote_read_context(ctx, store_id)?;
    let listed = ctx
        .service_provider()
        .tender_quote_service
        .get_supplier_tender_quotes(&service_context, store_id, supplier_id)
        .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(SupplierTenderQuoteConnector {
        total_count: listed.len() as u32,
        nodes: listed
            .into_iter()
            .map(|listed| SupplierTenderQuoteNode { listed })
            .collect(),
    })
}
