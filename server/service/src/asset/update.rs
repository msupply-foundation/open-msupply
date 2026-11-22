use super::{
    location::set_asset_location,
    query::get_asset,
    validate::{
        check_asset_belongs_to_store, check_asset_exists, check_asset_number_exists,
        check_asset_store_is_allowed, check_locations_are_assigned,
        check_locations_belong_to_store,
    },
};
use crate::{
    NullableUpdate, SingleRecordError, activity_log::activity_log_entry,
    service_provider::ServiceContext,
};
use chrono::{NaiveDate, Utc};
use repository::{
    ActivityLogType, EqualFilter, RepositoryError, StorageConnection, StringFilter,
    assets::{
        asset::{AssetFilter, AssetRepository},
        asset_row::{AssetRow, AssetRowRepository},
    },
};

#[derive(PartialEq, Debug)]
pub enum UpdateAssetError {
    AssetDoesNotExist,
    AssetDoesNotBelongToCurrentStore,
    SerialNumberAlreadyExists,
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
    LocationsAlreadyAssigned,
    LocationDoesNotBelongToStore,
    AssetNumberAlreadyExists,
}

#[derive(Debug, Default, Clone)]
pub struct UpdateAsset {
    pub id: String,
    pub store_id: Option<NullableUpdate<String>>,
    pub notes: Option<String>,
    pub asset_number: Option<String>,
    pub serial_number: Option<NullableUpdate<String>>,
    pub catalogue_item_id: Option<NullableUpdate<String>>,
    pub installation_date: Option<NullableUpdate<NaiveDate>>,
    pub replacement_date: Option<NullableUpdate<NaiveDate>>,
    pub location_ids: Option<Vec<String>>,
    pub properties: Option<String>,
    pub donor_name_id: Option<NullableUpdate<String>>,
    pub warranty_start: Option<NullableUpdate<NaiveDate>>,
    pub warranty_end: Option<NullableUpdate<NaiveDate>>,
    pub needs_replacement: Option<bool>,
}

pub fn update_asset(
    ctx: &ServiceContext,
    input: UpdateAsset,
) -> Result<AssetRow, UpdateAssetError> {
    let asset = ctx
        .connection
        .transaction_sync(|connection| {
            let asset_row = validate(connection, &ctx.store_id, &input)?;
            let updated_asset_row = generate(&ctx.store_id, input.clone(), asset_row.clone());
            let original_store_id = if updated_asset_row.store_id != asset_row.store_id {
                asset_row.store_id.clone()
            } else {
                None
            };
            AssetRowRepository::new(connection)
                .upsert_one(&updated_asset_row, original_store_id.clone())?;

            activity_log_entry(
                ctx,
                ActivityLogType::AssetUpdated,
                Some(updated_asset_row.id.clone()),
                Some(serde_json::to_string(&asset_row).unwrap_or_default()),
                Some(serde_json::to_string(&updated_asset_row).unwrap_or_default()),
            )?;

            if input.location_ids.clone().is_some() {
                set_asset_location(connection, &asset_row.id, input.location_ids.unwrap())
                    .map_err(UpdateAssetError::DatabaseError)?;
            }

            get_asset(ctx, updated_asset_row.id).map_err(UpdateAssetError::from)
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(asset)
}

pub fn validate(
    connection: &StorageConnection,
    store_id: &str,
    input: &UpdateAsset,
) -> Result<AssetRow, UpdateAssetError> {
    let asset_row = match check_asset_exists(&input.id, connection)? {
        Some(asset_row) => asset_row,
        None => return Err(UpdateAssetError::AssetDoesNotExist),
    };

    // The same rule as deleting equipment: the user's own store's, equipment with no
    // store, or any store's on the central server. Moving it applies the rule to the
    // store it moves to as well.
    if !check_asset_belongs_to_store(&asset_row, store_id) {
        return Err(UpdateAssetError::AssetDoesNotBelongToCurrentStore);
    }
    if let Some(NullableUpdate {
        value: new_store_id,
    }) = &input.store_id
        && !check_asset_store_is_allowed(new_store_id.as_deref(), store_id)
    {
        return Err(UpdateAssetError::AssetDoesNotBelongToCurrentStore);
    }

    // Check the serial number is unique only if it's being changed
    // This allows updates to assets with duplicate serial numbers (from CSV import/sync)
    // while preventing new duplicates from being created
    if let Some(serial_number_update) = &input.serial_number
        && let Some(new_serial_number) = &serial_number_update.value
    {
        // Only validate if the serial number is actually changing
        if asset_row.serial_number.as_ref() != Some(new_serial_number)
            && AssetRepository::new(connection)
                .query_one(
                    AssetFilter::new()
                        .id(EqualFilter::not_equal_to(asset_row.id.to_string()))
                        .serial_number(StringFilter::equal_to(new_serial_number)),
                )?
                .is_some()
        {
            return Err(UpdateAssetError::SerialNumberAlreadyExists);
        }
    }

    // Check asset number is unique (on this site)
    if let Some(asset_number) = &input.asset_number
        && !check_asset_number_exists(connection, asset_number, Some(input.id.clone()))?.is_empty()
    {
        return Err(UpdateAssetError::AssetNumberAlreadyExists);
    }

    if let Some(location_ids) = &input.location_ids {
        // Check locations aren't assigned to other assets already
        match check_locations_are_assigned(location_ids.to_vec(), &input.id, connection) {
            Ok(locations) => {
                if !locations.is_empty() {
                    return Err(UpdateAssetError::LocationsAlreadyAssigned);
                };
            }
            Err(repository_error) => return Err(UpdateAssetError::DatabaseError(repository_error)),
        }

        // Check the asset belongs to the current store
        let store_id = match asset_row.store_id {
            Some(ref store_id) => store_id,
            None => return Err(UpdateAssetError::LocationDoesNotBelongToStore),
        };

        match check_locations_belong_to_store(location_ids.to_vec(), store_id, connection) {
            Ok(_) => (),
            Err(error) => return Err(error),
        }
    };

    Ok(asset_row)
}

pub fn generate(
    _ctx_store_id: &str,
    UpdateAsset {
        id: _,
        store_id,
        notes,
        asset_number,
        serial_number,
        catalogue_item_id,
        installation_date,
        replacement_date,
        location_ids: _,
        properties,
        donor_name_id,
        warranty_start,
        warranty_end,
        needs_replacement,
    }: UpdateAsset,
    mut asset_row: AssetRow,
) -> AssetRow {
    asset_row.deleted_datetime = None;
    asset_row.notes = notes;
    asset_row.asset_number = asset_number;

    if let Some(store_id) = store_id {
        asset_row.store_id = store_id.value;
    }

    if let Some(serial_number) = serial_number {
        asset_row.serial_number = serial_number.value;
    }

    if let Some(catalogue_item_id) = catalogue_item_id {
        asset_row.catalogue_item_id = catalogue_item_id.value;
    }

    if let Some(installation_date) = installation_date {
        asset_row.installation_date = installation_date.value;
    }

    if let Some(replacement_date) = replacement_date {
        asset_row.replacement_date = replacement_date.value;
    }

    if let Some(donor_name_id) = donor_name_id {
        asset_row.donor_name_id = donor_name_id.value;
    }

    if let Some(warranty_start) = warranty_start {
        asset_row.warranty_start = warranty_start.value;
    }

    if let Some(warranty_end) = warranty_end {
        asset_row.warranty_end = warranty_end.value;
    }

    asset_row.properties = properties;
    asset_row.needs_replacement = needs_replacement;

    // Set the modified date time
    asset_row.modified_datetime = Utc::now().naive_utc();

    asset_row
}

impl From<RepositoryError> for UpdateAssetError {
    fn from(error: RepositoryError) -> Self {
        UpdateAssetError::DatabaseError(error)
    }
}

impl From<SingleRecordError> for UpdateAssetError {
    fn from(error: SingleRecordError) -> Self {
        use UpdateAssetError::*;
        match error {
            SingleRecordError::DatabaseError(error) => DatabaseError(error),
            SingleRecordError::NotFound(_) => UpdatedRecordNotFound,
        }
    }
}
