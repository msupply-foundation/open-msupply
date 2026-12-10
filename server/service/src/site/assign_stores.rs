use crate::{service_provider::ServiceContext, store::locks_out};
use repository::{RepositoryError, SiteRowRepository, StoreRowRepository};

#[derive(PartialEq, Debug)]
pub enum AssignStoresToSiteError {
    SiteDoesNotExist,
    StoreDoesNotExist(Vec<String>),
    /// Moving a store would leave the signed-in user with no store on this server to log in to.
    LocksOutSelf,
    DatabaseError(RepositoryError),
}

pub struct AssignStoresToSite {
    pub site_id: i32,
    pub store_ids: Vec<String>,
}

pub fn assign_stores_to_site(
    ctx: &ServiceContext,
    input: AssignStoresToSite,
) -> Result<Vec<String>, AssignStoresToSiteError> {
    ctx.connection
        .transaction_sync(|connection| {
            let site_repo = SiteRowRepository::new(connection);
            site_repo
                .find_one_by_id(input.site_id)?
                .ok_or(AssignStoresToSiteError::SiteDoesNotExist)?;

            let store_repo = StoreRowRepository::new(connection);

            let mut stores_to_update = Vec::with_capacity(input.store_ids.len());
            let mut missing = Vec::new();
            for store_id in &input.store_ids {
                match store_repo.find_one_by_id(store_id)? {
                    Some(store) => stores_to_update.push(store),
                    None => missing.push(store_id.clone()),
                }
            }

            if !missing.is_empty() {
                return Err(AssignStoresToSiteError::StoreDoesNotExist(missing));
            }

            // One at a time, so moving all of the user's stores at once is caught on the last.
            for saved in stores_to_update {
                let mut store = saved.clone();
                store.site_id = input.site_id;
                if locks_out(connection, &ctx.user_id, &saved, &store)? {
                    return Err(AssignStoresToSiteError::LocksOutSelf);
                }
                store_repo.upsert_one(&store)?;
            }

            Ok(input.store_ids)
        })
        .map_err(|e| e.to_inner_error())
}

impl From<RepositoryError> for AssignStoresToSiteError {
    fn from(error: RepositoryError) -> Self {
        AssignStoresToSiteError::DatabaseError(error)
    }
}

#[cfg(test)]
mod tests {
    use repository::{
        KeyType, KeyValueStoreRepository, StorageConnection, StoreRow, StoreRowRepository,
        UserAccountRow, UserAccountRowRepository, UserStoreJoinRow, UserStoreJoinRowRepository,
        mock::{MockDataInserts, mock_store_a, mock_store_b},
        test_db::setup_all,
    };

    use crate::{
        service_provider::ServiceProvider,
        site::upsert::{UpsertSite, upsert_site},
    };

    use super::*;

    fn new_site(id: i32) -> UpsertSite {
        UpsertSite {
            id,
            code: Some(format!("code{id}")),
            name: format!("Site {id}"),
            password: Some("password".to_string()),
        }
    }

    #[actix_rt::test]
    async fn assign_stores_to_site_errors() {
        let (_, _, connection_manager, _) =
            setup_all("assign_stores_to_site_errors", MockDataInserts::none()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider.basic_context().unwrap();

        assert_eq!(
            assign_stores_to_site(
                &context,
                AssignStoresToSite {
                    site_id: 999,
                    store_ids: vec!["store_a".to_string()],
                },
            ),
            Err(AssignStoresToSiteError::SiteDoesNotExist)
        );

        upsert_site(&context, new_site(2)).unwrap();
        assert_eq!(
            assign_stores_to_site(
                &context,
                AssignStoresToSite {
                    site_id: 2,
                    store_ids: vec!["missing".to_string()],
                },
            ),
            Err(AssignStoresToSiteError::StoreDoesNotExist(vec![
                "missing".to_string(),
            ]))
        );
    }

    #[actix_rt::test]
    async fn assign_stores_to_site_success() {
        let (_, _, connection_manager, _) = setup_all(
            "assign_stores_to_site_success",
            MockDataInserts::none().names().stores(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager.clone());
        let context = service_provider.basic_context().unwrap();

        upsert_site(&context, new_site(7)).unwrap();
        assign_stores_to_site(
            &context,
            AssignStoresToSite {
                site_id: 7,
                store_ids: vec![mock_store_a().id, mock_store_b().id],
            },
        )
        .unwrap();

        let connection = connection_manager.connection().unwrap();
        let store_repo = StoreRowRepository::new(&connection);
        assert_eq!(
            store_repo
                .find_one_by_id(&mock_store_a().id)
                .unwrap()
                .unwrap()
                .site_id,
            7
        );
        assert_eq!(
            store_repo
                .find_one_by_id(&mock_store_b().id)
                .unwrap()
                .unwrap()
                .site_id,
            7
        );
    }

    fn site_of(connection: &StorageConnection, store_id: &str) -> i32 {
        StoreRowRepository::new(connection)
            .find_one_by_id(store_id)
            .unwrap()
            .unwrap()
            .site_id
    }

    /// Sites 1 (this server's) and 2. On site 1, Anna has stores `first`, `second` and the
    /// disabled `off`; Bob has none.
    async fn last_store_setup(name: &str) -> (StorageConnection, ServiceProvider) {
        let (_, connection, connection_manager, _) =
            setup_all(name, MockDataInserts::none().names()).await;
        let service_provider = ServiceProvider::new(connection_manager);
        let system = service_provider.basic_context().unwrap();
        upsert_site(&system, new_site(1)).unwrap();
        upsert_site(&system, new_site(2)).unwrap();
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(1))
            .unwrap();
        for (id, is_disabled) in [("first", false), ("second", false), ("off", true)] {
            StoreRowRepository::new(&connection)
                .upsert_one(&StoreRow {
                    id: id.to_string(),
                    name_id: "name_store_a".to_string(),
                    site_id: 1,
                    is_disabled,
                    ..Default::default()
                })
                .unwrap();
        }
        for user in ["anna", "bob"] {
            UserAccountRowRepository::new(&connection)
                .upsert_one(&UserAccountRow {
                    id: user.to_string(),
                    username: user.to_string(),
                    ..Default::default()
                })
                .unwrap();
        }
        for store in ["first", "second", "off"] {
            UserStoreJoinRowRepository::new(&connection)
                .upsert_one(&UserStoreJoinRow {
                    id: format!("anna_{store}"),
                    user_id: "anna".to_string(),
                    store_id: store.to_string(),
                    is_default: false,
                })
                .unwrap();
        }
        (connection, service_provider)
    }

    fn as_user(service_provider: &ServiceProvider, user: &str) -> ServiceContext {
        service_provider
            .context(String::new(), user.to_string())
            .unwrap()
    }

    fn assign(
        ctx: &ServiceContext,
        site_id: i32,
        store_ids: &[&str],
    ) -> Result<Vec<String>, AssignStoresToSiteError> {
        assign_stores_to_site(
            ctx,
            AssignStoresToSite {
                site_id,
                store_ids: store_ids.iter().map(|id| id.to_string()).collect(),
            },
        )
    }

    #[actix_rt::test]
    async fn a_user_cannot_move_away_their_last_store_on_this_site() {
        let (connection, service_provider) = last_store_setup("assign_stores_last_store").await;
        let anna = as_user(&service_provider, "anna");

        // Moving both at once is refused, and moves neither. A disabled store doesn't count
        // as one she can log in to.
        assert_eq!(
            assign(&anna, 2, &["first", "second"]),
            Err(AssignStoresToSiteError::LocksOutSelf)
        );
        assert_eq!(
            (
                site_of(&connection, "first"),
                site_of(&connection, "second")
            ),
            (1, 1)
        );

        // One of two is fine; then the other is her last.
        assign(&anna, 2, &["first"]).unwrap();
        assert_eq!(
            assign(&anna, 2, &["second"]),
            Err(AssignStoresToSiteError::LocksOutSelf)
        );
        assert_eq!(site_of(&connection, "second"), 1);

        // Another user can move it.
        assign(&as_user(&service_provider, "bob"), 2, &["second"]).unwrap();
        assert_eq!(site_of(&connection, "second"), 2);
    }

    #[actix_rt::test]
    async fn moving_your_last_store_onto_this_site_is_allowed() {
        let (connection, service_provider) =
            last_store_setup("assign_stores_last_store_onto_this_site").await;
        let anna = as_user(&service_provider, "anna");
        assign(&anna, 2, &["first"]).unwrap();

        // A removal reassigns to this server's site; `second` is her last store and is
        // named too, already there.
        assign(&anna, 1, &["first", "second"]).unwrap();
        assert_eq!(
            (
                site_of(&connection, "first"),
                site_of(&connection, "second")
            ),
            (1, 1)
        );
    }

    #[actix_rt::test]
    async fn a_missing_store_is_reported_before_a_lock_out() {
        let (connection, service_provider) =
            last_store_setup("assign_stores_last_store_missing").await;
        let anna = as_user(&service_provider, "anna");
        assign(&anna, 2, &["first"]).unwrap();

        assert_eq!(
            assign(&anna, 2, &["second", "gone"]),
            Err(AssignStoresToSiteError::StoreDoesNotExist(vec![
                "gone".to_string()
            ]))
        );
        assert_eq!(site_of(&connection, "second"), 1);
    }
}
