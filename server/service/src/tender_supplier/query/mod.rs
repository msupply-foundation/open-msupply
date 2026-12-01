use std::collections::{HashMap, HashSet};

use repository::{
    EqualFilter, Name, NameCondition, NameFilter, NameRepository, NameSort, NameSortField,
    PaginationOption, RepositoryError, StringFilter, TenderQuoteEvaluationOutcome,
    TenderQuoteFilter, TenderQuoteRepository, TenderSupplierAddedBy, TenderSupplierFilter,
    TenderSupplierRepository, TenderSupplierRow,
};

use super::suppliers_locked;
use crate::{
    ListError, ListResult, get_pagination_or_default, i64_to_u32,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

#[cfg(test)]
mod test;

/// How an invited supplier responded, worked out from its quotes
/// (spec/procurement/sourcing/rules.md, "What the list counts"). The counts hold no prices.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct TenderSupplierCounts {
    /// The tender lines with at least one quote from the supplier.
    pub lines_bid: u32,
    pub quotes: u32,
    /// The tender lines whose preferred quote is one of the supplier's.
    pub preferred: u32,
    /// The supplier's quotes marked acceptable, preferred ones included.
    pub acceptable: u32,
    pub disqualified: u32,
}

/// An invited supplier with the supplier's record and how it responded.
#[derive(Debug, Clone, PartialEq)]
pub struct TenderSupplierWithDetails {
    pub tender_supplier: TenderSupplierRow,
    pub name: Name,
    pub counts: TenderSupplierCounts,
    /// Whether removing it would be accepted: added by a user, with no quotes, on a tender not
    /// yet finalised.
    pub can_be_removed: bool,
}

#[derive(Debug, PartialEq)]
pub enum GetTenderSuppliersError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// An invited supplier's name can't be read, because it was deleted. The name id.
    SupplierNameNotFound(String),
    DatabaseError(RepositoryError),
}

/// The tender's invited suppliers, in supplier name order.
pub fn get_tender_suppliers(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
) -> Result<Vec<TenderSupplierWithDetails>, GetTenderSuppliersError> {
    let connection = &ctx.connection;
    let tender = find_store_tender(connection, store_id, tender_id)?;
    let suppliers = TenderSupplierRepository::new(connection).query_by_filter(
        TenderSupplierFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
    )?;

    let name_ids: Vec<String> = suppliers
        .iter()
        .map(|supplier| supplier.supplier_name_id.clone())
        .collect();
    // Include names no longer visible in the store, so a supplier invited before stays listed. A
    // deleted name is never returned: that is an error below, not a silently shorter list.
    let mut names: HashMap<String, Name> = NameRepository::new(connection)
        .query_by_filter(
            store_id,
            NameFilter::new()
                .id(EqualFilter::equal_any(name_ids))
                .include_disabled(true),
        )?
        .into_iter()
        .map(|name| (name.name_row.id.clone(), name))
        .collect();

    let quotes = TenderQuoteRepository::new(connection).query_by_filter(
        TenderQuoteFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
    )?;
    let mut counts: HashMap<&str, (TenderSupplierCounts, HashSet<&str>, HashSet<&str>)> =
        HashMap::new();
    for quote in &quotes {
        let (count, lines_bid, preferred_lines) =
            counts.entry(quote.tender_supplier_id.as_str()).or_default();
        count.quotes += 1;
        lines_bid.insert(&quote.tender_line_id);
        if quote.is_preferred {
            preferred_lines.insert(&quote.tender_line_id);
        }
        match quote.evaluation_outcome {
            TenderQuoteEvaluationOutcome::Acceptable => count.acceptable += 1,
            TenderQuoteEvaluationOutcome::Disqualified => count.disqualified += 1,
            // A preferred quote is acceptable, even if its outcome wasn't recorded as such.
            TenderQuoteEvaluationOutcome::NotEvaluated if quote.is_preferred => {
                count.acceptable += 1
            }
            TenderQuoteEvaluationOutcome::NotEvaluated => {}
        }
    }

    let locked = suppliers_locked(&tender);
    suppliers
        .into_iter()
        .map(|supplier| {
            let name = names.remove(&supplier.supplier_name_id).ok_or_else(|| {
                GetTenderSuppliersError::SupplierNameNotFound(supplier.supplier_name_id.clone())
            })?;
            let counts = counts
                .get(supplier.id.as_str())
                .map(|(count, lines_bid, preferred_lines)| TenderSupplierCounts {
                    lines_bid: lines_bid.len() as u32,
                    preferred: preferred_lines.len() as u32,
                    ..*count
                })
                .unwrap_or_default();
            let can_be_removed =
                !locked && supplier.added_by == TenderSupplierAddedBy::User && counts.quotes == 0;
            Ok(TenderSupplierWithDetails {
                tender_supplier: supplier,
                name,
                counts,
                can_be_removed,
            })
        })
        .collect()
}

/// Narrows the suppliers that can be invited, as the supplier list narrows suppliers.
#[derive(Debug, Clone, Default)]
pub struct InvitableSupplierFilter {
    pub code_or_name: Option<StringFilter>,
    /// The supplier custom-field filters, validated by the caller.
    pub dynamic_filter: Option<NameCondition::Inner>,
}

#[derive(Debug, PartialEq)]
pub enum GetInvitableSuppliersError {
    TenderDoesNotExist,
    NotThisStoreTender,
    ListError(ListError),
    DatabaseError(RepositoryError),
}

/// The store's suppliers that can be invited to the tender and aren't yet, in name order: not
/// stores, not on hold, and not already invited (spec/procurement/sourcing/rules.md, "Inviting
/// suppliers"). The names filter has no on-hold filter, so suppliers on hold are left out here,
/// before the page is taken.
pub fn get_invitable_suppliers(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    pagination: Option<PaginationOption>,
    filter: InvitableSupplierFilter,
) -> Result<ListResult<Name>, GetInvitableSuppliersError> {
    let pagination = get_pagination_or_default(pagination)?;
    let connection = &ctx.connection;
    let tender = find_store_tender(connection, store_id, tender_id)?;
    let invited: Vec<String> = TenderSupplierRepository::new(connection)
        .query_by_filter(
            TenderSupplierFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
        )?
        .into_iter()
        .map(|supplier| supplier.supplier_name_id)
        .collect();

    let InvitableSupplierFilter {
        code_or_name,
        dynamic_filter,
    } = filter;
    let name_filter = NameFilter {
        id: Some(EqualFilter::not_equal_all(invited)),
        is_supplier: Some(true),
        is_visible: Some(true),
        is_store: Some(false),
        is_system_name: Some(false),
        code_or_name,
        dynamic_filter,
        ..Default::default()
    };
    let suppliers: Vec<Name> = NameRepository::new(connection)
        .query(
            store_id,
            repository::Pagination::all(),
            Some(name_filter),
            Some(NameSort {
                key: NameSortField::Name,
                desc: Some(false),
            }),
        )?
        .into_iter()
        .filter(|name| !name.name_row.on_hold)
        .collect();

    let count = suppliers.len();
    let rows = suppliers
        .into_iter()
        .skip(pagination.offset as usize)
        .take(pagination.limit as usize)
        .collect();
    Ok(ListResult {
        rows,
        count: i64_to_u32(count as i64),
    })
}

impl From<RepositoryError> for GetTenderSuppliersError {
    fn from(error: RepositoryError) -> Self {
        GetTenderSuppliersError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for GetTenderSuppliersError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => GetTenderSuppliersError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => GetTenderSuppliersError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                GetTenderSuppliersError::DatabaseError(error)
            }
        }
    }
}

impl From<RepositoryError> for GetInvitableSuppliersError {
    fn from(error: RepositoryError) -> Self {
        GetInvitableSuppliersError::DatabaseError(error)
    }
}

impl From<ListError> for GetInvitableSuppliersError {
    fn from(error: ListError) -> Self {
        GetInvitableSuppliersError::ListError(error)
    }
}

impl From<TenderLookupError> for GetInvitableSuppliersError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => GetInvitableSuppliersError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => GetInvitableSuppliersError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                GetInvitableSuppliersError::DatabaseError(error)
            }
        }
    }
}
