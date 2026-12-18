use super::{CentralItemNode, item_node};
use crate::{
    errors::{CentralLocationTypeDoesNotExist, CentralUnitDoesNotExist, central_error},
    validate,
};
use async_graphql::*;
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    simple_generic_errors::{
        RecordAlreadyExist, RecordNotFound, UniqueValueKey, UniqueValueViolation,
    },
    standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::{ItemNodeType, VenCategoryType};
use repository::{OpenStockIn, VENCategory};
use service::{
    NullableUpdate,
    auth::Resource,
    central_records::item::{
        InsertItem, SaveItemError, UpdateItem, insert_item as insert, update_item as update,
    },
    item::upsert::UpsertItemError,
};

#[derive(InputObject)]
pub struct InsertCentralItemInput {
    pub id: String,
    pub code: String,
    pub name: String,
    pub unit_id: Option<String>,
    /// Can't change once the item is added.
    pub r#type: ItemNodeType,
    pub default_pack_size: f64,
    /// Left out, not assigned.
    pub ven_category: Option<VenCategoryType>,
    pub strength: Option<String>,
    pub is_vaccine: Option<bool>,
    /// Only a vaccine has doses.
    pub vaccine_doses: Option<i32>,
    pub volume_per_pack: Option<f64>,
    pub restricted_location_type_id: Option<String>,
    pub universal_code: Option<String>,
}

/// A field left out keeps its saved value. There's no `type`: it's set when the item is added.
#[derive(InputObject)]
pub struct UpdateCentralItemInput {
    pub id: String,
    pub code: Option<String>,
    pub name: Option<String>,
    pub unit_id: Option<NullableUpdateInput<String>>,
    pub default_pack_size: Option<f64>,
    pub ven_category: Option<VenCategoryType>,
    pub strength: Option<NullableUpdateInput<String>>,
    pub is_vaccine: Option<bool>,
    pub vaccine_doses: Option<i32>,
    pub volume_per_pack: Option<f64>,
    pub restricted_location_type_id: Option<NullableUpdateInput<String>>,
    pub universal_code: Option<NullableUpdateInput<String>>,
    /// An item is never deleted, as stock and history refer to it: it's made inactive.
    pub is_active: Option<bool>,
}

central_error!(CentralItemCodeRequired, "An item needs a code");
central_error!(CentralItemNameRequired, "An item needs a name");
central_error!(
    CentralItemDefaultPackSizeBelowOne,
    "The default pack size must be 1 or more"
);
central_error!(
    CentralItemNegativeVaccineDoses,
    "Vaccine doses can't be negative"
);
central_error!(
    CentralItemDosesOnNonVaccine,
    "Only a vaccine has doses: set them to 0, or make the item a vaccine"
);
central_error!(
    CentralItemNegativeVolumePerPack,
    "The volume per pack can't be negative"
);

/// The item is on an open document that brings it in, so it must stay active until that's
/// finished or the item is taken off it.
#[derive(SimpleObject)]
pub struct CentralItemHasOpenStockIn {
    pub description: String,
    /// The code of the store the document is in.
    pub store_code: String,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum CentralItemErrorInterface {
    /// Insert only.
    ItemAlreadyExists(RecordAlreadyExist),
    /// Update only.
    ItemDoesNotExist(RecordNotFound),
    UnitDoesNotExist(CentralUnitDoesNotExist),
    LocationTypeDoesNotExist(CentralLocationTypeDoesNotExist),
    CodeRequired(CentralItemCodeRequired),
    NameRequired(CentralItemNameRequired),
    /// Another item has the code.
    DuplicateCode(UniqueValueViolation),
    DefaultPackSizeBelowOne(CentralItemDefaultPackSizeBelowOne),
    NegativeVaccineDoses(CentralItemNegativeVaccineDoses),
    DosesOnNonVaccine(CentralItemDosesOnNonVaccine),
    NegativeVolumePerPack(CentralItemNegativeVolumePerPack),
    /// Making the item inactive only.
    HasOpenStockIn(CentralItemHasOpenStockIn),
}

/// Shared by `insertItem` and `updateItem`: each gives only the members its comment names.
#[derive(SimpleObject)]
pub struct CentralItemError {
    pub error: CentralItemErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralItemResponse {
    Error(CentralItemError),
    Response(CentralItemNode),
}

#[derive(Union)]
pub enum UpdateCentralItemResponse {
    Error(CentralItemError),
    Response(CentralItemNode),
}

pub fn insert_item(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralItemInput,
) -> Result<InsertCentralItemResponse> {
    validate(ctx, Resource::MutateCentralItems, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralItemInput {
        id,
        code,
        name,
        unit_id,
        r#type,
        default_pack_size,
        ven_category,
        strength,
        is_vaccine,
        vaccine_doses,
        volume_per_pack,
        restricted_location_type_id,
        universal_code,
    } = input;
    let input = InsertItem {
        id,
        code,
        name,
        unit_id,
        r#type: r#type.into(),
        default_pack_size,
        ven_category: ven_category
            .map(Into::into)
            .unwrap_or(VENCategory::NotAssigned),
        strength,
        is_vaccine: is_vaccine.unwrap_or(false),
        vaccine_doses: vaccine_doses.unwrap_or(0),
        volume_per_pack: volume_per_pack.unwrap_or(0.0),
        restricted_location_type_id,
        universal_code,
    };
    match insert(&service_context, input) {
        Ok(item) => Ok(InsertCentralItemResponse::Response(saved_node(
            &service_context,
            &item.id,
        )?)),
        Err(error) => Ok(InsertCentralItemResponse::Error(CentralItemError {
            error: map_error(error)?,
        })),
    }
}

pub fn update_item(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralItemInput,
) -> Result<UpdateCentralItemResponse> {
    validate(ctx, Resource::MutateCentralItems, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let nullable = |input: Option<NullableUpdateInput<String>>| {
        input.map(|input| NullableUpdate { value: input.value })
    };
    let UpdateCentralItemInput {
        id,
        code,
        name,
        unit_id,
        default_pack_size,
        ven_category,
        strength,
        is_vaccine,
        vaccine_doses,
        volume_per_pack,
        restricted_location_type_id,
        universal_code,
        is_active,
    } = input;
    let input = UpdateItem {
        id,
        code,
        name,
        unit_id: nullable(unit_id),
        default_pack_size,
        ven_category: ven_category.map(Into::into),
        strength: nullable(strength),
        is_vaccine,
        vaccine_doses,
        volume_per_pack,
        restricted_location_type_id: nullable(restricted_location_type_id),
        universal_code: nullable(universal_code),
        is_active,
    };
    match update(&service_context, input) {
        Ok(item) => Ok(UpdateCentralItemResponse::Response(saved_node(
            &service_context,
            &item.id,
        )?)),
        Err(error) => Ok(UpdateCentralItemResponse::Error(CentralItemError {
            error: map_error(error)?,
        })),
    }
}

/// The saved item, read back with its unit, categories, warnings and directions.
fn saved_node(
    service_context: &service::service_provider::ServiceContext,
    id: &str,
) -> Result<CentralItemNode> {
    item_node(service_context, id)?.ok_or_else(|| {
        StandardGraphqlError::InternalError(format!("Saved item {id} not found")).extend()
    })
}

fn map_error(error: SaveItemError) -> Result<CentralItemErrorInterface> {
    use CentralItemErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    Ok(match error {
        SaveItemError::ItemAlreadyExists => Out::ItemAlreadyExists(RecordAlreadyExist),
        SaveItemError::ItemDoesNotExist => Out::ItemDoesNotExist(RecordNotFound),
        SaveItemError::UnitDoesNotExist => Out::UnitDoesNotExist(CentralUnitDoesNotExist),
        SaveItemError::LocationTypeDoesNotExist => {
            Out::LocationTypeDoesNotExist(CentralLocationTypeDoesNotExist)
        }
        SaveItemError::Rule(rule) => match rule {
            UpsertItemError::CodeRequired => Out::CodeRequired(CentralItemCodeRequired),
            UpsertItemError::NameRequired => Out::NameRequired(CentralItemNameRequired),
            UpsertItemError::DuplicateCode { .. } => {
                Out::DuplicateCode(UniqueValueViolation(UniqueValueKey::Code))
            }
            UpsertItemError::DefaultPackSizeBelowOne => {
                Out::DefaultPackSizeBelowOne(CentralItemDefaultPackSizeBelowOne)
            }
            UpsertItemError::NegativeVaccineDoses => {
                Out::NegativeVaccineDoses(CentralItemNegativeVaccineDoses)
            }
            UpsertItemError::DosesOnNonVaccine => {
                Out::DosesOnNonVaccine(CentralItemDosesOnNonVaccine)
            }
            UpsertItemError::NegativeVolumePerPack => {
                Out::NegativeVolumePerPack(CentralItemNegativeVolumePerPack)
            }
            UpsertItemError::HasOpenStockIn(open_stock_in) => {
                Out::HasOpenStockIn(open_stock_in_error(open_stock_in))
            }
        },
        SaveItemError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    })
}

fn open_stock_in_error(open_stock_in: OpenStockIn) -> CentralItemHasOpenStockIn {
    let (store_code, document, finished) = match open_stock_in {
        OpenStockIn::InboundShipment { store_code, number } => {
            (store_code, format!("inbound shipment {number}"), "verified")
        }
        OpenStockIn::PurchaseOrder { store_code, number } => (
            store_code,
            format!("purchase order {number}"),
            "finalised or cancelled",
        ),
        OpenStockIn::InternalOrder { store_code, number } => {
            (store_code, format!("internal order {number}"), "sent")
        }
    };
    CentralItemHasOpenStockIn {
        description: format!(
            "The item is on {document} in store {store_code}, so it must stay active until that's {finished} or the item is taken off it"
        ),
        store_code,
    }
}
