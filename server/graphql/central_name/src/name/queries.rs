use crate::validate;
use async_graphql::*;
use chrono::NaiveDateTime;
use graphql_core::{
    ContextExt, pagination::PaginationInput, standard_graphql_error::StandardGraphqlError,
};
use repository::{NameRowSort, NameRowSortField, NameRowType};
use service::{
    auth::Resource,
    central_records::name::{self, CentralName, CentralNameFilter},
};

/// Every type a name may have here: a patient is never one.
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
pub enum CentralNameType {
    Facility,
    Build,
    Invad,
    Repack,
    /// A store's name, added and renamed with its store.
    Store,
    Others,
}

impl CentralNameType {
    pub fn from_row(r#type: &NameRowType) -> Self {
        match r#type {
            NameRowType::Facility => CentralNameType::Facility,
            NameRowType::Build => CentralNameType::Build,
            NameRowType::Invad => CentralNameType::Invad,
            NameRowType::Repack => CentralNameType::Repack,
            NameRowType::Store => CentralNameType::Store,
            // A patient is never listed or saved here.
            NameRowType::Patient | NameRowType::Others => CentralNameType::Others,
        }
    }

    pub fn to_row(self) -> NameRowType {
        match self {
            CentralNameType::Facility => NameRowType::Facility,
            CentralNameType::Build => NameRowType::Build,
            CentralNameType::Invad => NameRowType::Invad,
            CentralNameType::Repack => NameRowType::Repack,
            CentralNameType::Store => NameRowType::Store,
            CentralNameType::Others => NameRowType::Others,
        }
    }
}

pub struct CentralNameNode {
    pub name: CentralName,
}

#[Object]
impl CentralNameNode {
    pub async fn id(&self) -> &str {
        &self.name.name.id
    }

    pub async fn code(&self) -> &str {
        &self.name.name.code
    }

    pub async fn name(&self) -> &str {
        &self.name.name.name
    }

    pub async fn r#type(&self) -> CentralNameType {
        CentralNameType::from_row(&self.name.name.r#type)
    }

    pub async fn is_customer(&self) -> bool {
        self.name.name.is_customer
    }

    pub async fn is_supplier(&self) -> bool {
        self.name.name.is_supplier
    }

    pub async fn is_manufacturer(&self) -> bool {
        self.name.name.is_manufacturer
    }

    pub async fn is_donor(&self) -> bool {
        self.name.name.is_donor
    }

    pub async fn on_hold(&self) -> bool {
        self.name.name.on_hold
    }

    /// The store a store's requisitions to this name go to.
    pub async fn supplying_store_id(&self) -> &Option<String> {
        &self.name.name.supplying_store_id
    }

    pub async fn currency_id(&self) -> &Option<String> {
        &self.name.name.currency_id
    }

    pub async fn phone(&self) -> &Option<String> {
        &self.name.name.phone
    }

    pub async fn charge_code(&self) -> &Option<String> {
        &self.name.name.charge_code
    }

    pub async fn comment(&self) -> &Option<String> {
        &self.name.name.comment
    }

    pub async fn country(&self) -> &Option<String> {
        &self.name.name.country
    }

    pub async fn address1(&self) -> &Option<String> {
        &self.name.name.address1
    }

    pub async fn address2(&self) -> &Option<String> {
        &self.name.name.address2
    }

    pub async fn email(&self) -> &Option<String> {
        &self.name.name.email
    }

    pub async fn website(&self) -> &Option<String> {
        &self.name.name.website
    }

    /// JSON text.
    pub async fn custom_data(&self) -> &Option<String> {
        &self.name.name.custom_data_string
    }

    pub async fn hsh_code(&self) -> &Option<String> {
        &self.name.name.hsh_code
    }

    pub async fn hsh_name(&self) -> &Option<String> {
        &self.name.name.hsh_name
    }

    pub async fn margin(&self) -> Option<f64> {
        self.name.name.margin
    }

    pub async fn freight_factor(&self) -> Option<f64> {
        self.name.name.freight_factor
    }

    pub async fn created_datetime(&self) -> Option<NaiveDateTime> {
        self.name.name.created_datetime
    }

    /// Set on a deleted name.
    pub async fn deleted_datetime(&self) -> Option<NaiveDateTime> {
        self.name.name.deleted_datetime
    }

    /// Whether the name is a store's. Its code, name and type are then changed with the store.
    pub async fn is_store(&self) -> bool {
        self.name.store_id.is_some()
    }

    /// The store this is the name of.
    pub async fn store_id(&self) -> &Option<String> {
        &self.name.store_id
    }

    /// How many stores see the name.
    pub async fn store_count(&self) -> u32 {
        self.name.store_count
    }
}

#[derive(SimpleObject)]
pub struct CentralNameConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralNameNode>,
}

#[derive(InputObject, Default)]
pub struct CentralNameFilterInput {
    /// Code or name contains.
    pub search: Option<String>,
    pub is_customer: Option<bool>,
    pub is_supplier: Option<bool>,
    pub is_manufacturer: Option<bool>,
    pub is_donor: Option<bool>,
    /// Whether the name is a store's.
    pub is_store: Option<bool>,
    pub is_deleted: Option<bool>,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
pub enum CentralNameSortFieldInput {
    Code,
    Name,
}

#[derive(InputObject)]
pub struct CentralNameSortInput {
    pub key: CentralNameSortFieldInput,
    /// Ascending when left out.
    pub desc: Option<bool>,
}

pub fn names(
    ctx: &Context<'_>,
    store_id: &str,
    page: Option<PaginationInput>,
    filter: Option<CentralNameFilterInput>,
    sort: Option<CentralNameSortInput>,
) -> Result<CentralNameConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let CentralNameFilterInput {
        search,
        is_customer,
        is_supplier,
        is_manufacturer,
        is_donor,
        is_store,
        is_deleted,
    } = filter.unwrap_or_default();
    let filter = CentralNameFilter {
        search,
        is_customer,
        is_supplier,
        is_manufacturer,
        is_donor,
        is_store,
        is_deleted,
    };
    let sort = sort.map(|sort| NameRowSort {
        key: match sort.key {
            CentralNameSortFieldInput::Code => NameRowSortField::Code,
            CentralNameSortFieldInput::Name => NameRowSortField::Name,
        },
        desc: sort.desc,
    });
    let result = name::names(&service_context, page.map(Into::into), filter, sort)
        .map_err(StandardGraphqlError::from_list_error)?;
    Ok(CentralNameConnector {
        total_count: result.count,
        nodes: result
            .rows
            .into_iter()
            .map(|name| CentralNameNode { name })
            .collect(),
    })
}

pub fn name(ctx: &Context<'_>, store_id: &str, id: &str) -> Result<Option<CentralNameNode>> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    Ok(name::name(&service_context, id)
        .map_err(StandardGraphqlError::from_repository_error)?
        .map(|name| CentralNameNode { name }))
}
