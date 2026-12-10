use repository::{
    EqualFilter, ItemRowRepository, RepositoryError, StorageConnection,
    ancillary_item::{
        AncillaryItemFilter, AncillaryItemRepository, AncillaryItemValidationError,
        validate_ancillary_item_link,
    },
    ancillary_item_row::{AncillaryItemRow, AncillaryItemRowRepository},
};

use super::supply_wastage_rates_of;
use crate::{service_provider::ServiceContext, sync::CentralServerConfig};

#[derive(PartialEq, Debug)]
pub enum UpsertAncillaryItemError {
    /// Ancillary item links can only be created or updated on the central server
    NotCentralServer,
    PrincipalItemDoesNotExist,
    AncillaryItemDoesNotExist,
    DuplicateAncillaryItem,
    CanNotLinkItemWithItself,
    /// Adding this link would create a cycle through existing ancillary item links
    CycleDetected,
    /// Adding this link would push a chain past the maximum allowed depth
    MaxDepthExceeded {
        max: u32,
        actual: u32,
    },
    /// Both `item_quantity` and `ancillary_quantity` must be > 0
    RatioMustBePositive,
    CreatedRecordNotFound,
    DatabaseError(RepositoryError),
}

#[derive(Default, Clone, Debug)]
pub struct UpsertAncillaryItem {
    pub id: String,
    pub item_id: String,
    pub ancillary_item_id: String,
    /// Left-hand side of the user-entered `x:y` ratio (principal count).
    pub item_quantity: f64,
    /// Right-hand side of the user-entered `x:y` ratio (ancillary count).
    pub ancillary_quantity: f64,
    pub exclude_principal_wastage: Option<bool>,
}

pub fn upsert_ancillary_item(
    ctx: &ServiceContext,
    input: UpsertAncillaryItem,
) -> Result<AncillaryItemRow, UpsertAncillaryItemError> {
    let row = ctx
        .connection
        .transaction_sync(|connection| {
            validate(connection, &input)?;
            let repo = AncillaryItemRowRepository::new(connection);
            let existing = repo.find_one_by_id(&input.id)?;
            let wastage_rate = supply_wastage_rate(connection, &input, existing.as_ref())?;
            let new_row = generate(input.clone(), existing, wastage_rate);

            repo.upsert_one(&new_row)?;

            repo.find_one_by_id(&new_row.id)?
                .ok_or(UpsertAncillaryItemError::CreatedRecordNotFound)
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(row)
}

impl From<RepositoryError> for UpsertAncillaryItemError {
    fn from(error: RepositoryError) -> Self {
        UpsertAncillaryItemError::DatabaseError(error)
    }
}

impl From<AncillaryItemValidationError> for UpsertAncillaryItemError {
    fn from(error: AncillaryItemValidationError) -> Self {
        match error {
            AncillaryItemValidationError::SelfLink => {
                UpsertAncillaryItemError::CanNotLinkItemWithItself
            }
            AncillaryItemValidationError::Cycle => UpsertAncillaryItemError::CycleDetected,
            AncillaryItemValidationError::DepthExceeded { max, actual } => {
                UpsertAncillaryItemError::MaxDepthExceeded { max, actual }
            }
            AncillaryItemValidationError::DatabaseError(e) => {
                UpsertAncillaryItemError::DatabaseError(e)
            }
        }
    }
}

fn generate(
    UpsertAncillaryItem {
        id,
        item_id,
        ancillary_item_id,
        item_quantity,
        ancillary_quantity,
        exclude_principal_wastage,
    }: UpsertAncillaryItem,
    existing: Option<AncillaryItemRow>,
    wastage_rate: f64,
) -> AncillaryItemRow {
    AncillaryItemRow {
        id,
        item_id,
        ancillary_item_id,
        item_quantity,
        ancillary_quantity,
        deleted_datetime: None,
        exclude_principal_wastage: exclude_principal_wastage
            .unwrap_or(existing.is_some_and(|row| row.exclude_principal_wastage)),
        wastage_rate,
    }
}

/// The ancillary's own wastage rate, which every link to it carries: kept from the link
/// being edited, else taken from the ancillary's other links, so a new link orders at the
/// rate already set for the supply.
fn supply_wastage_rate(
    connection: &StorageConnection,
    input: &UpsertAncillaryItem,
    existing: Option<&AncillaryItemRow>,
) -> Result<f64, RepositoryError> {
    if let Some(existing) = existing
        && existing.ancillary_item_id == input.ancillary_item_id
    {
        return Ok(existing.wastage_rate);
    }
    let other_links = AncillaryItemRepository::new(connection).query_by_filter(
        AncillaryItemFilter::new()
            .ancillary_item_id(EqualFilter::equal_to(input.ancillary_item_id.clone()))
            .id(EqualFilter::not_equal_to(input.id.clone())),
    )?;
    Ok(supply_wastage_rates_of(&other_links)
        .get(&input.ancillary_item_id)
        .copied()
        .unwrap_or(0.0))
}

fn validate(
    connection: &StorageConnection,
    input: &UpsertAncillaryItem,
) -> Result<(), UpsertAncillaryItemError> {
    if !CentralServerConfig::is_central_server() {
        return Err(UpsertAncillaryItemError::NotCentralServer);
    }

    if input.item_quantity <= 0.0 || input.ancillary_quantity <= 0.0 {
        return Err(UpsertAncillaryItemError::RatioMustBePositive);
    }

    let item_repo = ItemRowRepository::new(connection);
    if item_repo.find_one_by_id(&input.item_id)?.is_none() {
        return Err(UpsertAncillaryItemError::PrincipalItemDoesNotExist);
    }
    let ancillary_item = item_repo
        .find_one_by_id(&input.ancillary_item_id)?
        .ok_or(UpsertAncillaryItemError::AncillaryItemDoesNotExist)?;
    let existing_link = AncillaryItemRowRepository::new(connection).find_one_by_id(&input.id)?;

    // An inactive item is never ordered, so it takes no new link; a link already to it stays editable.
    let keeps_its_ancillary = existing_link
        .as_ref()
        .is_some_and(|link| link.ancillary_item_id == ancillary_item.id);
    if !ancillary_item.is_active && !keeps_its_ancillary {
        return Err(UpsertAncillaryItemError::AncillaryItemDoesNotExist);
    }

    // Self-link, cycle and depth checks (also reused at order time as a cheap precaution)
    let excluding_id = existing_link.is_some().then_some(input.id.as_str());
    validate_ancillary_item_link(
        connection,
        &input.item_id,
        &input.ancillary_item_id,
        excluding_id,
    )?;

    // No two undeleted rows for the same (principal, ancillary) pair — otherwise we wouldn't know
    // which ratio to apply at order time.
    let duplicate_count = AncillaryItemRepository::new(connection).count(Some(
        AncillaryItemFilter::new()
            .item_id(EqualFilter::equal_to(input.item_id.clone()))
            .ancillary_item_id(EqualFilter::equal_to(input.ancillary_item_id.clone()))
            .id(EqualFilter::not_equal_to(input.id.clone())),
    ))?;
    if duplicate_count > 0 {
        return Err(UpsertAncillaryItemError::DuplicateAncillaryItem);
    }

    Ok(())
}
