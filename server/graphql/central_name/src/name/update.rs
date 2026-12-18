use super::{
    CentralNameCodeRequired, CentralNameCurrencyNotFound, CentralNameFreightFactorBelowMinimum,
    CentralNameInvalidCustomData, CentralNameIsStore, CentralNameNameRequired, CentralNameNode,
    CentralNameProtected, CentralNameStoreType, CentralNameSupplyingStoreNotFound, CentralNameType,
};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    simple_generic_errors::{RecordNotFound, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    NullableUpdate,
    auth::Resource,
    central_records::name::{SaveNameError, UpdateName, update_name as update},
    name::upsert::UpsertNameError,
};

/// A field left out keeps its saved value. A store's name takes its code, name and type from the
/// store; its other fields are changed here.
#[derive(InputObject)]
pub struct UpdateCentralNameInput {
    pub id: String,
    pub code: Option<String>,
    pub name: Option<String>,
    pub r#type: Option<CentralNameType>,
    pub is_customer: Option<bool>,
    pub is_supplier: Option<bool>,
    pub is_manufacturer: Option<bool>,
    pub is_donor: Option<bool>,
    pub on_hold: Option<bool>,
    pub supplying_store_id: Option<NullableUpdateInput<String>>,
    pub currency_id: Option<NullableUpdateInput<String>>,
    pub phone: Option<NullableUpdateInput<String>>,
    pub charge_code: Option<NullableUpdateInput<String>>,
    pub comment: Option<NullableUpdateInput<String>>,
    pub country: Option<NullableUpdateInput<String>>,
    pub address1: Option<NullableUpdateInput<String>>,
    pub address2: Option<NullableUpdateInput<String>>,
    pub email: Option<NullableUpdateInput<String>>,
    pub website: Option<NullableUpdateInput<String>>,
    /// JSON text.
    pub custom_data: Option<NullableUpdateInput<String>>,
    pub hsh_code: Option<NullableUpdateInput<String>>,
    pub hsh_name: Option<NullableUpdateInput<String>>,
    pub margin: Option<NullableUpdateInput<f64>>,
    /// 0.1 or more.
    pub freight_factor: Option<NullableUpdateInput<f64>>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralNameErrorInterface {
    /// Also a patient or a system name, which aren't edited here.
    NameDoesNotExist(RecordNotFound),
    CodeRequired(CentralNameCodeRequired),
    NameRequired(CentralNameNameRequired),
    /// Another live name of the same type has the code.
    DuplicateCode(UniqueValueViolation),
    Protected(CentralNameProtected),
    InvalidCustomData(CentralNameInvalidCustomData),
    FreightFactorBelowMinimum(CentralNameFreightFactorBelowMinimum),
    StoreType(CentralNameStoreType),
    NameIsStore(CentralNameIsStore),
    SupplyingStoreNotFound(CentralNameSupplyingStoreNotFound),
    CurrencyNotFound(CentralNameCurrencyNotFound),
}

#[derive(SimpleObject)]
pub struct UpdateCentralNameError {
    pub error: UpdateCentralNameErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralNameResponse {
    Error(UpdateCentralNameError),
    Response(CentralNameNode),
}

fn nullable<T: InputType + Clone>(
    input: Option<NullableUpdateInput<T>>,
) -> Option<NullableUpdate<T>> {
    input.map(|input| NullableUpdate { value: input.value })
}

pub fn update_name(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralNameInput,
) -> Result<UpdateCentralNameResponse> {
    validate(ctx, Resource::MutateCentralNames, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralNameInput {
        id,
        code,
        name,
        r#type,
        is_customer,
        is_supplier,
        is_manufacturer,
        is_donor,
        on_hold,
        supplying_store_id,
        currency_id,
        phone,
        charge_code,
        comment,
        country,
        address1,
        address2,
        email,
        website,
        custom_data,
        hsh_code,
        hsh_name,
        margin,
        freight_factor,
    } = input;
    let input = UpdateName {
        id,
        code,
        name,
        r#type: r#type.map(CentralNameType::to_row),
        is_customer,
        is_supplier,
        is_manufacturer,
        is_donor,
        on_hold,
        supplying_store_id: nullable(supplying_store_id),
        currency_id: nullable(currency_id),
        phone: nullable(phone),
        charge_code: nullable(charge_code),
        comment: nullable(comment),
        country: nullable(country),
        address1: nullable(address1),
        address2: nullable(address2),
        email: nullable(email),
        website: nullable(website),
        custom_data_string: nullable(custom_data),
        hsh_code: nullable(hsh_code),
        hsh_name: nullable(hsh_name),
        margin: nullable(margin),
        freight_factor: nullable(freight_factor),
    };
    match update(&service_context, input) {
        Ok(name) => Ok(UpdateCentralNameResponse::Response(CentralNameNode {
            name,
        })),
        Err(error) => Ok(UpdateCentralNameResponse::Error(UpdateCentralNameError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: SaveNameError) -> Result<UpdateCentralNameErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralNameErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveNameError::NameDoesNotExist => return Ok(Out::NameDoesNotExist(RecordNotFound)),
        SaveNameError::StoreType => return Ok(Out::StoreType(CentralNameStoreType)),
        SaveNameError::NameIsStore => return Ok(Out::NameIsStore(CentralNameIsStore)),
        SaveNameError::SupplyingStoreDoesNotExist => {
            return Ok(Out::SupplyingStoreNotFound(
                CentralNameSupplyingStoreNotFound,
            ));
        }
        SaveNameError::CurrencyDoesNotExist => {
            return Ok(Out::CurrencyNotFound(CentralNameCurrencyNotFound));
        }
        SaveNameError::Rule(rule) => {
            return Ok(match rule {
                UpsertNameError::CodeRequired => Out::CodeRequired(CentralNameCodeRequired),
                UpsertNameError::NameRequired => Out::NameRequired(CentralNameNameRequired),
                UpsertNameError::DuplicateCode { .. } => {
                    Out::DuplicateCode(UniqueValueViolation(UniqueValueKey::Code))
                }
                UpsertNameError::Protected => Out::Protected(CentralNameProtected),
                UpsertNameError::InvalidCustomData => {
                    Out::InvalidCustomData(CentralNameInvalidCustomData)
                }
                UpsertNameError::FreightFactorBelowMinimum => {
                    Out::FreightFactorBelowMinimum(CentralNameFreightFactorBelowMinimum)
                }
            });
        }
        // The input's type can't be a patient
        SaveNameError::PatientType => InternalError(formatted_error),
        // An update never adds a name
        SaveNameError::NameAlreadyExists => InternalError(formatted_error),
        SaveNameError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
