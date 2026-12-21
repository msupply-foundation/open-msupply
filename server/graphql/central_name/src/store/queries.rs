use crate::validate;
use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use repository::StoreMode;
use service::{
    auth::Resource,
    central_records::store::{self, CentralStore},
};

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
pub enum CentralStoreMode {
    Store,
    Dispensary,
}

impl CentralStoreMode {
    pub fn from_row(mode: &StoreMode) -> Self {
        match mode {
            StoreMode::Store => CentralStoreMode::Store,
            StoreMode::Dispensary => CentralStoreMode::Dispensary,
        }
    }

    pub fn to_row(self) -> StoreMode {
        match self {
            CentralStoreMode::Store => StoreMode::Store,
            CentralStoreMode::Dispensary => StoreMode::Dispensary,
        }
    }
}

pub struct CentralStoreNode {
    pub store: CentralStore,
}

#[Object]
impl CentralStoreNode {
    pub async fn id(&self) -> &str {
        &self.store.store.id
    }

    /// The store's code, which its name has too.
    pub async fn code(&self) -> &str {
        &self.store.store.code
    }

    /// The store's name row's name.
    pub async fn name(&self) -> &str {
        &self.store.name.name
    }

    /// The store's name row, which `name { name(id) }` shows and edits.
    pub async fn name_id(&self) -> &str {
        &self.store.store.name_id
    }

    pub async fn site_id(&self) -> i32 {
        self.store.store.site_id
    }

    /// `null` for a site not on this server.
    pub async fn site_name(&self) -> &Option<String> {
        &self.store.site_name
    }

    pub async fn store_mode(&self) -> CentralStoreMode {
        CentralStoreMode::from_row(&self.store.store.store_mode)
    }

    pub async fn is_disabled(&self) -> bool {
        self.store.store.is_disabled
    }

    pub async fn created_date(&self) -> Option<NaiveDate> {
        self.store.store.created_date
    }

    /// The store this store's requisitions go to, as its name gives it.
    pub async fn supplying_store_id(&self) -> &Option<String> {
        &self.store.name.supplying_store_id
    }

    /// `null` when the supplying store isn't on this server.
    pub async fn supplying_store_code(&self) -> Option<&str> {
        self.store
            .supplying_store
            .as_ref()
            .map(|store| store.store_row.code.as_str())
    }

    pub async fn supplying_store_name(&self) -> Option<&str> {
        self.store
            .supplying_store
            .as_ref()
            .map(|store| store.name_row.name.as_str())
    }
}

#[derive(SimpleObject)]
pub struct CentralStoreConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralStoreNode>,
}

pub fn stores(ctx: &Context<'_>, store_id: &str) -> Result<CentralStoreConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let stores =
        store::stores(&service_context).map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralStoreConnector {
        total_count: stores.len() as u32,
        nodes: stores
            .into_iter()
            .map(|store| CentralStoreNode { store })
            .collect(),
    })
}

pub fn store(ctx: &Context<'_>, store_id: &str, id: &str) -> Result<Option<CentralStoreNode>> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    Ok(store::store(&service_context, id)
        .map_err(StandardGraphqlError::from_repository_error)?
        .map(|store| CentralStoreNode { store }))
}
