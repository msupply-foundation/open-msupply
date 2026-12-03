use std::collections::{HashMap, HashSet};

use repository::{
    EqualFilter, Item, ItemFilter, ItemRepository, RepositoryError, StorageConnection,
    TenderLineFilter, TenderLineRepository, TenderLineRow, TenderLineRowRepository, TenderRow,
    TenderStatus,
};

use crate::tender::common::{TenderLookupError, find_store_tender};

/// Why a line named in a request can't be used by the request's store. Another store's line
/// doesn't exist, as far as the request can tell.
#[derive(Debug, PartialEq)]
pub(crate) enum LineLookupError {
    DoesNotExist,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for LineLookupError {
    fn from(error: RepositoryError) -> Self {
        LineLookupError::DatabaseError(error)
    }
}

/// The store's line with this id, and its tender.
pub(crate) fn find_store_line(
    connection: &StorageConnection,
    store_id: &str,
    id: &str,
) -> Result<(TenderLineRow, TenderRow), LineLookupError> {
    let line = TenderLineRowRepository::new(connection)
        .find_one_by_id(store_id, id)?
        .ok_or(LineLookupError::DoesNotExist)?;
    let tender =
        find_store_tender(connection, store_id, &line.tender_id).map_err(|error| match error {
            // The store's line always has the store's tender.
            TenderLookupError::DoesNotExist => LineLookupError::DoesNotExist,
            TenderLookupError::DatabaseError(error) => LineLookupError::DatabaseError(error),
        })?;
    Ok((line, tender))
}

/// The tender's lines in line-number order.
pub(crate) fn tender_lines(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<Vec<TenderLineRow>, RepositoryError> {
    TenderLineRepository::new(connection).query_by_filter(
        TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )
}

/// Which of the items are visible in the store, so can be on its tenders.
pub(crate) fn visible_items(
    connection: &StorageConnection,
    store_id: &str,
    item_ids: Vec<String>,
) -> Result<HashSet<String>, RepositoryError> {
    if item_ids.is_empty() {
        return Ok(HashSet::new());
    }
    Ok(ItemRepository::new(connection)
        .query_by_filter(
            ItemFilter::new()
                .id(EqualFilter::equal_any(item_ids))
                .is_visible(true),
            Some(store_id.to_string()),
        )?
        .into_iter()
        .map(|item| item.item_row.id)
        .collect())
}

/// The items, with their units, by id.
pub(crate) fn items_by_id(
    connection: &StorageConnection,
    item_ids: Vec<String>,
) -> Result<HashMap<String, Item>, RepositoryError> {
    let repository = ItemRepository::new(connection);
    let mut items = HashMap::with_capacity(item_ids.len());
    // A few hundred ids to a query, so a long list stays within the database's limit on a
    // statement's parameters.
    for chunk in item_ids.chunks(500) {
        let found = repository.query_by_filter(
            ItemFilter::new().id(EqualFilter::equal_any(chunk.to_vec())),
            None,
        )?;
        items.extend(
            found
                .into_iter()
                .map(|item| (item.item_row.id.clone(), item)),
        );
    }
    Ok(items)
}

/// The item details a line shows (spec/procurement/rules.md, "Freezing item details at
/// confirmation"): in Planning the item's current name and unit; from confirmation on what the
/// line kept when the tender was confirmed. The code is always the item's current one.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct ShownItemDetails {
    pub item_code: String,
    pub item_name: String,
    pub unit_name: Option<String>,
    /// Kept on the line at confirmation. The item record holds none yet (spec/procurement/
    /// data.md, `item`, ⚠️ VERIFY), so a line in Planning has none to show.
    pub product_specifications: Option<String>,
}

pub(crate) fn shown_item_details(
    tender_status: &TenderStatus,
    line: &TenderLineRow,
    item: Option<&Item>,
) -> ShownItemDetails {
    let item_code = item
        .map(|item| item.item_row.code.clone())
        .unwrap_or_default();
    let current_name = item
        .map(|item| item.item_row.name.clone())
        .unwrap_or_default();
    let current_unit = item.and_then(|item| item.unit_row.as_ref().map(|unit| unit.name.clone()));
    if *tender_status == TenderStatus::Planning {
        return ShownItemDetails {
            item_code,
            item_name: current_name,
            unit_name: current_unit,
            product_specifications: None,
        };
    }
    ShownItemDetails {
        item_code,
        item_name: line.item_name.clone().unwrap_or(current_name),
        unit_name: line.unit_name.clone().or(current_unit),
        product_specifications: line.product_specifications.clone(),
    }
}

/// The details one line shows, loading its item.
pub(crate) fn line_item_details(
    connection: &StorageConnection,
    tender: &TenderRow,
    line: &TenderLineRow,
) -> Result<ShownItemDetails, RepositoryError> {
    let items = items_by_id(connection, vec![line.item_id.clone()])?;
    Ok(shown_item_details(
        &tender.status,
        line,
        items.get(&line.item_id),
    ))
}

/// Lines change only in Planning, apart from the internal comment, which changes until the
/// tender is finalised (spec/procurement/items/rules.md, "Editing by status").
pub(crate) fn lines_editable(tender: &TenderRow) -> bool {
    tender.status == TenderStatus::Planning
}

/// An estimated price is zero or more (spec/procurement/items/rules.md, "Supply conditions,
/// internal comment and estimated price"). No price is allowed too, and NaN isn't a price.
pub(crate) fn estimated_price_allowed(price: Option<f64>) -> bool {
    price.is_none_or(|price| price >= 0.0)
}

/// Writes the lines' new numbers. The numbers are unique within a tender at every step, so
/// the lines that change are first moved out of the way to negative numbers, then given
/// their new ones.
pub(crate) fn renumber_lines(
    connection: &StorageConnection,
    changes: &[(TenderLineRow, i64)],
) -> Result<(), RepositoryError> {
    let repository = TenderLineRowRepository::new(connection);
    for (index, (line, _)) in changes.iter().enumerate() {
        repository.upsert_one(&TenderLineRow {
            line_number: -(index as i64) - 1,
            ..line.clone()
        })?;
    }
    for (line, line_number) in changes {
        repository.upsert_one(&TenderLineRow {
            line_number: *line_number,
            ..line.clone()
        })?;
    }
    Ok(())
}

/// Renumbers the tender's lines from 1 in their order, once some have been deleted. Each line
/// that moves goes to a lower number, and taking the lines lowest first that number is always
/// free by then, so the numbers stay unique at every step.
pub(crate) fn close_line_number_gaps(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<(), RepositoryError> {
    let repository = TenderLineRowRepository::new(connection);
    for (index, line) in tender_lines(connection, tender_id)?.iter().enumerate() {
        let line_number = index as i64 + 1;
        if line.line_number != line_number {
            repository.update_line_number(&line.id, line_number)?;
        }
    }
    Ok(())
}
