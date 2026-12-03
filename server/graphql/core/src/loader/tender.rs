use std::collections::HashMap;

use async_graphql::dataloader::*;
use repository::StorageConnectionManager;
use service::tender::tenders_ever_confirmed;

/// Whether each tender has ever been confirmed, for the tenders list's delete guard.
pub struct TenderEverConfirmedLoader {
    pub connection_manager: StorageConnectionManager,
}

impl Loader<String> for TenderEverConfirmedLoader {
    type Value = bool;
    type Error = async_graphql::Error;

    async fn load(&self, tender_ids: &[String]) -> Result<HashMap<String, bool>, Self::Error> {
        let connection = self.connection_manager.connection()?;
        let confirmed = tenders_ever_confirmed(&connection, tender_ids.to_vec())?;
        Ok(tender_ids
            .iter()
            .map(|id| (id.clone(), confirmed.contains(id)))
            .collect())
    }
}
