use super::{CentralNameNode, CentralNameType};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    auth::Resource,
    central_records::name::{InsertName, SaveNameError, insert_name as insert},
    name::upsert::UpsertNameError,
};

#[derive(InputObject)]
pub struct InsertCentralNameInput {
    pub id: String,
    pub code: String,
    pub name: String,
    /// Not `STORE`: a store's name is added with its store.
    pub r#type: CentralNameType,
    #[graphql(default)]
    pub is_customer: bool,
    #[graphql(default)]
    pub is_supplier: bool,
    #[graphql(default)]
    pub is_manufacturer: bool,
    #[graphql(default)]
    pub is_donor: bool,
    #[graphql(default)]
    pub on_hold: bool,
    pub supplying_store_id: Option<String>,
    pub currency_id: Option<String>,
    pub phone: Option<String>,
    pub charge_code: Option<String>,
    pub comment: Option<String>,
    pub country: Option<String>,
    pub address1: Option<String>,
    pub address2: Option<String>,
    pub email: Option<String>,
    pub website: Option<String>,
    /// JSON text.
    pub custom_data: Option<String>,
    pub hsh_code: Option<String>,
    pub hsh_name: Option<String>,
    pub margin: Option<f64>,
    /// 0.1 or more.
    pub freight_factor: Option<f64>,
}

central_error!(CentralNameCodeRequired, "A name needs a code");
central_error!(CentralNameNameRequired, "A name needs a name");
central_error!(
    CentralNameProtected,
    "This is a system name, which the server needs, so it can't be changed"
);
central_error!(
    CentralNameInvalidCustomData,
    "Custom data must be JSON, or left out"
);
central_error!(
    CentralNameFreightFactorBelowMinimum,
    "The freight factor must be 0.1 or more"
);
central_error!(
    CentralNameStoreType,
    "A name of type STORE is added with its store"
);
central_error!(
    CentralNameIsStore,
    "This is a store's name: its code, name and type are changed with the store"
);
central_error!(
    CentralNameSupplyingStoreNotFound,
    "The supplying store isn't on this server"
);
central_error!(
    CentralNameCurrencyNotFound,
    "The currency isn't on this server"
);

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralNameErrorInterface {
    NameAlreadyExists(RecordAlreadyExist),
    CodeRequired(CentralNameCodeRequired),
    NameRequired(CentralNameNameRequired),
    /// Another live name of the same type has the code.
    DuplicateCode(UniqueValueViolation),
    Protected(CentralNameProtected),
    InvalidCustomData(CentralNameInvalidCustomData),
    FreightFactorBelowMinimum(CentralNameFreightFactorBelowMinimum),
    StoreType(CentralNameStoreType),
    SupplyingStoreNotFound(CentralNameSupplyingStoreNotFound),
    CurrencyNotFound(CentralNameCurrencyNotFound),
}

#[derive(SimpleObject)]
pub struct InsertCentralNameError {
    pub error: InsertCentralNameErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralNameResponse {
    Error(InsertCentralNameError),
    Response(CentralNameNode),
}

pub fn insert_name(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralNameInput,
) -> Result<InsertCentralNameResponse> {
    validate(ctx, Resource::MutateCentralNames, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralNameInput {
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
    let input = InsertName {
        id,
        code,
        name,
        r#type: r#type.to_row(),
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
        custom_data_string: custom_data,
        hsh_code,
        hsh_name,
        margin,
        freight_factor,
    };
    match insert(&service_context, input) {
        Ok(name) => Ok(InsertCentralNameResponse::Response(CentralNameNode {
            name,
        })),
        Err(error) => Ok(InsertCentralNameResponse::Error(InsertCentralNameError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: SaveNameError) -> Result<InsertCentralNameErrorInterface> {
    use InsertCentralNameErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveNameError::NameAlreadyExists => return Ok(Out::NameAlreadyExists(RecordAlreadyExist)),
        SaveNameError::StoreType => return Ok(Out::StoreType(CentralNameStoreType)),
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
        // An insert never looks for a saved name
        SaveNameError::NameDoesNotExist | SaveNameError::NameIsStore => {
            InternalError(formatted_error)
        }
        SaveNameError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
