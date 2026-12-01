//! The supplier's Quotes tab: what one supplier has offered on the store's tenders
//! (spec/procurement/sourcing/rules.md, "The supplier's Quotes tab"). Seeing it needs "view
//! tenders" and "view suppliers' quotes", which the API layer checks before it calls the
//! service.

use std::collections::HashMap;

use chrono::NaiveDate;
use repository::{
    EqualFilter, RepositoryError, TenderFilter, TenderQuoteFilter, TenderQuoteRepository,
    TenderRepository, TenderRow, TenderSupplierFilter, TenderSupplierRepository,
};

use super::{TenderQuoteDetail, query::quote_details};
use crate::{service_provider::ServiceContext, sync::CentralServerConfig};

#[cfg(test)]
mod test;

/// One of the supplier's quotes, with its tender and the supplier's date responded on it.
#[derive(Clone, Debug, PartialEq)]
pub struct SupplierTenderQuote {
    pub tender: TenderRow,
    pub date_responded: Option<NaiveDate>,
    pub quote: TenderQuoteDetail,
}

/// Every quote of the supplier on the store's tenders, at every status: the newest tender's
/// first, each tender's in line-number order. Tenders are run on the central server, so
/// anywhere else there are none.
pub fn get_supplier_tender_quotes(
    ctx: &ServiceContext,
    store_id: &str,
    supplier_name_id: &str,
) -> Result<Vec<SupplierTenderQuote>, RepositoryError> {
    if !CentralServerConfig::is_central_server() {
        return Ok(Vec::new());
    }
    let connection = &ctx.connection;
    let invitations = TenderSupplierRepository::new(connection).query_by_filter(
        TenderSupplierFilter::new().name_id(EqualFilter::equal_to(supplier_name_id.to_string())),
    )?;
    if invitations.is_empty() {
        return Ok(Vec::new());
    }
    let tenders: HashMap<String, TenderRow> = TenderRepository::new(connection)
        .query_by_filter(
            TenderFilter::new()
                .id(EqualFilter::equal_any(
                    invitations
                        .iter()
                        .map(|invitation| invitation.tender_id.clone())
                        .collect(),
                ))
                .store_id(EqualFilter::equal_to(store_id.to_string())),
        )?
        .into_iter()
        .map(|tender| (tender.id.clone(), tender))
        .collect();
    let invitations: HashMap<String, (String, Option<NaiveDate>)> = invitations
        .into_iter()
        .filter(|invitation| tenders.contains_key(&invitation.tender_id))
        .map(|invitation| {
            (
                invitation.id,
                (invitation.tender_id, invitation.date_responded),
            )
        })
        .collect();
    if invitations.is_empty() {
        return Ok(Vec::new());
    }

    let quotes = TenderQuoteRepository::new(connection).query_by_filter(
        TenderQuoteFilter::new().tender_supplier_id(EqualFilter::equal_any(
            invitations.keys().cloned().collect(),
        )),
    )?;
    let mut listed: Vec<SupplierTenderQuote> = quote_details(connection, quotes)?
        .into_iter()
        .filter_map(|quote| {
            let (tender_id, date_responded) = invitations.get(&quote.quote.tender_supplier_id)?;
            Some(SupplierTenderQuote {
                tender: tenders.get(tender_id)?.clone(),
                date_responded: *date_responded,
                quote,
            })
        })
        .collect();
    listed.sort_by(|a, b| {
        b.tender
            .created_datetime
            .cmp(&a.tender.created_datetime)
            .then_with(|| b.tender.tender_number.cmp(&a.tender.tender_number))
            .then_with(|| a.quote.line_number.cmp(&b.quote.line_number))
            .then_with(|| a.quote.quote.id.cmp(&b.quote.quote.id))
    });
    Ok(listed)
}
