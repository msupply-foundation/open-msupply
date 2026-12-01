use std::collections::HashMap;

use repository::{
    EqualFilter, RepositoryError, StringFilter, TenderLineFilter, TenderLineRepository,
    TenderLineRow,
};

use crate::{
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
    tender_line::common::{ShownItemDetails, items_by_id, shown_item_details, tender_lines},
};

#[cfg(test)]
mod test;

/// Narrows a tender's lines (spec/procurement/items/rules.md, "Finding gaps and duplicates").
#[derive(PartialEq, Debug, Clone, Default)]
pub struct TenderLinesFilter {
    pub id: Option<EqualFilter<String>>,
    /// Part of the item's code or name, in any letter case.
    pub code_or_name: Option<String>,
    /// `true` for the lines with no total quantity, `false` for those with one.
    pub is_incomplete: Option<bool>,
    /// `true` for the lines whose item is on another line, `false` for the rest.
    pub is_duplicate: Option<bool>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TenderLineDetail {
    pub line: TenderLineRow,
    pub item: ShownItemDetails,
    /// The line has no total quantity, so the tender can't be confirmed.
    pub is_incomplete: bool,
    /// The numbers of the tender's other lines for the same item, in order: empty unless the
    /// line is a duplicate.
    pub duplicate_line_numbers: Vec<i64>,
}

#[derive(Debug, PartialEq)]
pub enum TenderLinesError {
    TenderDoesNotExist,
    NotThisStoreTender,
    DatabaseError(RepositoryError),
}

/// The tender's lines in line-number order, with what each shows and its marks.
pub fn get_tender_lines(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    filter: TenderLinesFilter,
) -> Result<Vec<TenderLineDetail>, TenderLinesError> {
    let connection = &ctx.connection;
    let tender = find_store_tender(connection, store_id, tender_id)?;

    // Duplicates are found among all the tender's lines, whichever are shown.
    let mut line_numbers_by_item: HashMap<String, Vec<i64>> = HashMap::new();
    for line in tender_lines(connection, &tender.id)? {
        line_numbers_by_item
            .entry(line.item_id)
            .or_default()
            .push(line.line_number);
    }

    let TenderLinesFilter {
        id,
        code_or_name,
        is_incomplete,
        is_duplicate,
    } = filter;
    let mut repository_filter = TenderLineFilter {
        id,
        ..TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone()))
    };
    if let Some(text) = code_or_name.filter(|text| !text.is_empty()) {
        repository_filter = repository_filter.item_code_or_name(StringFilter::like(&text));
    }
    if let Some(is_incomplete) = is_incomplete {
        repository_filter = repository_filter.total_quantity_is_null(is_incomplete);
    }
    let lines = TenderLineRepository::new(connection).query_by_filter(repository_filter)?;

    let items = items_by_id(
        connection,
        lines.iter().map(|line| line.item_id.clone()).collect(),
    )?;
    Ok(lines
        .into_iter()
        .map(|line| {
            let duplicate_line_numbers = line_numbers_by_item
                .get(&line.item_id)
                .map(|numbers| {
                    numbers
                        .iter()
                        .copied()
                        .filter(|number| *number != line.line_number)
                        .collect()
                })
                .unwrap_or_default();
            TenderLineDetail {
                item: shown_item_details(&tender.status, &line, items.get(&line.item_id)),
                is_incomplete: line.total_quantity.is_none(),
                duplicate_line_numbers,
                line,
            }
        })
        .filter(|detail| {
            is_duplicate
                .is_none_or(|is_duplicate| is_duplicate != detail.duplicate_line_numbers.is_empty())
        })
        .collect())
}

impl From<RepositoryError> for TenderLinesError {
    fn from(error: RepositoryError) -> Self {
        TenderLinesError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for TenderLinesError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => TenderLinesError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => TenderLinesError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => TenderLinesError::DatabaseError(error),
        }
    }
}
