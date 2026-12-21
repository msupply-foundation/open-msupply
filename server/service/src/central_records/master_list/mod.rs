//! Master lists, the items on them (`line`) and the names they're given to (`name_join`).
//!
//! A master list is never deleted, as remote sites can't apply a master list delete: it's made
//! inactive. A list can be a program's, which this module never makes or unmakes: a save keeps a
//! program list's program named after it and deleted while it's inactive, as the import does, and
//! leaves its program fields as they are.

pub mod line;
pub mod name_join;

use crate::{
    NullableUpdate,
    master_list::{
        program::{
            MasterListProgram, find_master_list_program, master_list_programs,
            upsert_master_list_program_unchecked,
        },
        upsert::{UpsertMasterListError, master_list_errors, upsert_master_list_unchecked},
    },
    nullable_update,
    service_provider::ServiceContext,
};
use repository::{
    EqualFilter, MasterListLineFilter, MasterListLineRepository, MasterListNameJoinFilter,
    MasterListNameJoinRepository, MasterListRow, MasterListRowRepository, RepositoryError,
    StorageConnection,
};
use std::collections::HashMap;
use util::constants::MISSING_PROGRAM;

/// A master list as the admin screens show it.
#[derive(Debug, Clone, PartialEq)]
pub struct CentralMasterList {
    pub master_list: MasterListRow,
    /// Whether the list is a program's, which programs' own screens edit.
    pub is_program: bool,
    /// How many items are on it.
    pub line_count: u32,
    /// How many names it's given to.
    pub name_count: u32,
}

pub struct InsertMasterList {
    pub id: String,
    pub name: String,
    pub code: Option<String>,
    pub description: Option<String>,
    pub is_default_price_list: bool,
    pub discount_percentage: Option<f64>,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateMasterList {
    pub id: String,
    pub name: Option<String>,
    /// Blank for none.
    pub code: Option<String>,
    pub description: Option<String>,
    /// A master list is never deleted, as remote sites can't apply the delete: it's made inactive.
    pub is_active: Option<bool>,
    pub is_default_price_list: Option<bool>,
    pub discount_percentage: Option<NullableUpdate<f64>>,
}

#[derive(Debug, PartialEq)]
pub enum SaveMasterListError {
    MasterListAlreadyExists,
    MasterListDoesNotExist,
    /// The first rule the list breaks, in the order `master_list_errors` checks them.
    Rule(UpsertMasterListError),
    /// Another list is already the default price list, and only one can be, as an item's default
    /// price is read from it. Inactive lists count, as the import counts them.
    DefaultPriceListTaken {
        other_id: String,
    },
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveMasterListError {
    fn from(error: RepositoryError) -> Self {
        SaveMasterListError::DatabaseError(error)
    }
}

#[derive(Default)]
pub struct MasterListsFilter {
    /// Part of the name or code, in any letter case.
    pub text: Option<String>,
    pub is_active: Option<bool>,
}

/// Every master list, inactive ones too, by name in any letter case. Not the placeholder the
/// server keeps for programs without a list, which nobody edits. Lists are few, so they're read
/// whole and filtered here.
pub fn master_lists(
    ctx: &ServiceContext,
    filter: MasterListsFilter,
) -> Result<Vec<CentralMasterList>, RepositoryError> {
    let connection = &ctx.connection;
    let programs = master_list_programs(connection)?;
    let line_counts: HashMap<String, i64> = MasterListLineRepository::new(connection)
        .count_by_master_list()?
        .into_iter()
        .collect();
    let name_counts: HashMap<String, i64> = MasterListNameJoinRepository::new(connection)
        .count_by_master_list()?
        .into_iter()
        .collect();
    let text = filter
        .text
        .as_deref()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_lowercase);

    let mut master_lists: Vec<CentralMasterList> = MasterListRowRepository::new(connection)
        .find_all()?
        .into_iter()
        .filter(|master_list| master_list.id != MISSING_PROGRAM)
        .filter(|master_list| {
            filter
                .is_active
                .is_none_or(|is_active| master_list.is_active == is_active)
        })
        .filter(|master_list| {
            text.as_ref().is_none_or(|text| {
                master_list.name.to_lowercase().contains(text)
                    || master_list.code.to_lowercase().contains(text)
            })
        })
        .map(|master_list| CentralMasterList {
            is_program: MasterListProgram::of(&master_list, programs.get(&master_list.id))
                .is_program,
            line_count: count(line_counts.get(&master_list.id)),
            name_count: count(name_counts.get(&master_list.id)),
            master_list,
        })
        .collect();
    master_lists.sort_by(|a, b| {
        let key = |list: &CentralMasterList| {
            (
                list.master_list.name.to_lowercase(),
                list.master_list.id.clone(),
            )
        };
        key(a).cmp(&key(b))
    });
    Ok(master_lists)
}

/// The master list, if there is one, but not the placeholder.
pub fn master_list(
    ctx: &ServiceContext,
    id: &str,
) -> Result<Option<CentralMasterList>, RepositoryError> {
    let Some(master_list) = MasterListRowRepository::new(&ctx.connection)
        .find_one_by_id(id)?
        .filter(|master_list| master_list.id != MISSING_PROGRAM)
    else {
        return Ok(None);
    };
    describe(&ctx.connection, master_list).map(Some)
}

pub fn insert_master_list(
    ctx: &ServiceContext,
    input: InsertMasterList,
) -> Result<CentralMasterList, SaveMasterListError> {
    ctx.connection
        .transaction_sync(|connection| {
            if MasterListRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveMasterListError::MasterListAlreadyExists);
            }
            let InsertMasterList {
                id,
                name,
                code,
                description,
                is_default_price_list,
                discount_percentage,
            } = input;
            let master_list = MasterListRow {
                id,
                name,
                code: code.unwrap_or_default(),
                description: description.unwrap_or_default(),
                is_active: true,
                is_default_price_list,
                discount_percentage,
            };
            save(connection, None, master_list)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_master_list(
    ctx: &ServiceContext,
    input: UpdateMasterList,
) -> Result<CentralMasterList, SaveMasterListError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = MasterListRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveMasterListError::MasterListDoesNotExist);
            };
            let UpdateMasterList {
                id: _,
                name,
                code,
                description,
                is_active,
                is_default_price_list,
                discount_percentage,
            } = input;
            let master_list = MasterListRow {
                id: saved.id.clone(),
                name: name.unwrap_or_else(|| saved.name.clone()),
                code: code.unwrap_or_else(|| saved.code.clone()),
                description: description.unwrap_or_else(|| saved.description.clone()),
                is_active: is_active.unwrap_or(saved.is_active),
                is_default_price_list: is_default_price_list.unwrap_or(saved.is_default_price_list),
                discount_percentage: nullable_update(
                    &discount_percentage,
                    saved.discount_percentage,
                ),
            };
            save(connection, Some(&saved), master_list)
        })
        .map_err(|error| error.to_inner_error())
}

fn save(
    connection: &StorageConnection,
    saved: Option<&MasterListRow>,
    master_list: MasterListRow,
) -> Result<CentralMasterList, SaveMasterListError> {
    if let Some(error) = master_list_errors(connection, &master_list)?
        .into_iter()
        .next()
    {
        return Err(SaveMasterListError::Rule(error));
    }
    // Only when this save makes the list the default, so lists that already break the rule stay
    // editable, as in the import.
    let was_default = saved.is_some_and(|saved| saved.is_default_price_list);
    if master_list.is_default_price_list
        && !was_default
        && let Some(other) = MasterListRowRepository::new(connection)
            .find_all()?
            .into_iter()
            .filter(|other| other.is_default_price_list && other.id != master_list.id)
            .min_by(|a, b| a.id.cmp(&b.id))
    {
        return Err(SaveMasterListError::DefaultPriceListTaken { other_id: other.id });
    }

    // A program list's program, read before the save, as `MasterListProgram::of` reads the list
    // as it was.
    let program = match saved {
        Some(saved) => {
            let program = find_master_list_program(connection, &saved.id)?;
            Some(MasterListProgram::of(saved, program.as_ref())).filter(|cells| cells.is_program)
        }
        None => None,
    };
    upsert_master_list_unchecked(connection, &master_list)?;
    // After the list. Its program fields are unchanged; its program follows its name and whether
    // it's active.
    if let Some(program) = program {
        upsert_master_list_program_unchecked(connection, &master_list, &program)?;
    }
    Ok(describe(connection, master_list)?)
}

fn describe(
    connection: &StorageConnection,
    master_list: MasterListRow,
) -> Result<CentralMasterList, RepositoryError> {
    let program = find_master_list_program(connection, &master_list.id)?;
    let line_count = MasterListLineRepository::new(connection).count(Some(
        MasterListLineFilter::new().master_list_id(EqualFilter::equal_to(master_list.id.clone())),
    ))?;
    let name_count =
        MasterListNameJoinRepository::new(connection).count(MasterListNameJoinFilter {
            master_list_id: Some(EqualFilter::equal_to(master_list.id.clone())),
            ..Default::default()
        })?;
    Ok(CentralMasterList {
        is_program: MasterListProgram::of(&master_list, program.as_ref()).is_program,
        line_count: count(Some(&line_count)),
        name_count: count(Some(&name_count)),
        master_list,
    })
}

fn count(count: Option<&i64>) -> u32 {
    count.map_or(0, |count| crate::i64_to_u32(*count))
}

/// The master list a line or join belongs to, if it's there.
fn find_master_list(
    connection: &StorageConnection,
    id: &str,
) -> Result<Option<MasterListRow>, RepositoryError> {
    MasterListRowRepository::new(connection).find_one_by_id(id)
}

#[cfg(test)]
mod tests;
