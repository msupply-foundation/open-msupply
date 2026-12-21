mod initialisation_status;
mod sync_info;

use actix_web::web::Data;
use async_graphql::*;
use futures::stream::{self, Stream, StreamExt};
use graphql_core::standard_graphql_error::validate_auth;
use service::{
    auth::{Resource, ResourceAccessRequest},
    subscription::ResolvedSubscription,
};
use tokio::sync::broadcast;

use crate::queries::initialisation_status::InitialisationStatusNode;

use initialisation_status::initialisation_status_stream;
use sync_info::{SyncInfoUpdatedNode, current_sync_info, sync_info_stream};

fn get_subscription_broadcast(
    ctx: &Context<'_>,
) -> Result<Data<broadcast::Sender<ResolvedSubscription>>> {
    ctx.data::<Data<broadcast::Sender<ResolvedSubscription>>>()
        .map_err(|_| Error::new("Subscription broadcast not found in context"))
        .cloned()
}

fn validate_sync_auth(ctx: &Context<'_>) -> async_graphql::Result<()> {
    validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::SyncInfo,
            store_id: None,
            require_central_standalone: false,
        },
    )?;
    Ok(())
}

// ── Operational subscriptions (authenticated) ──

#[derive(Default, Clone)]
pub struct SyncStatusSubscriptions;

#[Subscription]
impl SyncStatusSubscriptions {
    async fn sync_info_updated(
        &self,
        ctx: &Context<'_>,
    ) -> Result<impl Stream<Item = SyncInfoUpdatedNode> + use<>> {
        validate_sync_auth(ctx)?;
        // The first frame is the sync info as it stands, so a client needs no read of its own
        // when the channel opens, on connect or reconnect (#3299). Listening starts BEFORE that
        // read: a change made in between is then delivered after it, where reading first would
        // lose it. A frame the worker built just before the read can still arrive after it, so
        // the status can briefly step back; the next change's frame settles it.
        let receiver = get_subscription_broadcast(ctx)?.subscribe();
        let current = current_sync_info(ctx);
        Ok(stream::iter(current).chain(sync_info_stream(receiver)))
    }

    async fn initialisation_status_updated(
        &self,
        ctx: &Context<'_>,
    ) -> Result<impl Stream<Item = InitialisationStatusNode> + use<>> {
        validate_sync_auth(ctx)?;
        Ok(initialisation_status_stream(get_subscription_broadcast(
            ctx,
        )?))
    }
}

// ── Initialisation subscriptions (no auth) ──

#[derive(Default, Clone)]
pub struct InitialisationSubscriptions;

#[Subscription]
impl InitialisationSubscriptions {
    async fn sync_info_updated(
        &self,
        ctx: &Context<'_>,
    ) -> Result<impl Stream<Item = SyncInfoUpdatedNode> + use<>> {
        // No first frame here: before initialisation there is no session, and the startup
        // screens read the status themselves.
        Ok(sync_info_stream(
            get_subscription_broadcast(ctx)?.subscribe(),
        ))
    }

    async fn initialisation_status_updated(
        &self,
        ctx: &Context<'_>,
    ) -> Result<impl Stream<Item = InitialisationStatusNode> + use<>> {
        Ok(initialisation_status_stream(get_subscription_broadcast(
            ctx,
        )?))
    }
}

#[cfg(test)]
mod test {
    use std::sync::{Arc, RwLock};
    use std::time::Duration;

    use actix_web::web::Data;
    use async_graphql::{EmptyMutation, Object, Request, Schema, SubscriptionType};
    use futures::StreamExt;
    use repository::{
        StorageConnectionManager, SyncLogV5V6Row,
        mock::{MockData, MockDataInserts},
        test_db::setup_all_with_data,
    };
    use serde_json::{Value, json};
    use service::{
        auth_data::AuthData,
        service_provider::ServiceProvider,
        session_store::SessionStore,
        subscription::ResolvedSubscription,
        sync::sync_status::status::{FullSyncStatus, FullSyncStatusV5V6},
    };
    use tokio::sync::broadcast;

    use super::{InitialisationSubscriptions, SyncStatusSubscriptions};

    #[derive(Clone, Default)]
    struct Query;
    #[Object]
    impl Query {
        async fn ok(&self) -> bool {
            true
        }
    }

    const SUBSCRIPTION: &str = "subscription { syncInfoUpdated { numberOfRecordsInPushQueue isSyncPaused syncStatus { __typename ... on FullSyncStatusV5V6Node { summary { started } } } } }";

    fn earlier_run() -> SyncLogV5V6Row {
        SyncLogV5V6Row {
            id: "earlier_run".to_string(),
            started_datetime: "2026-01-01T00:00:00".parse().unwrap(),
            finished_datetime: Some("2026-01-01T00:00:05".parse().unwrap()),
            ..Default::default()
        }
    }

    async fn schema<S: SubscriptionType + 'static>(
        db_name: &str,
        subscriptions: S,
    ) -> (
        Schema<Query, EmptyMutation, S>,
        broadcast::Sender<ResolvedSubscription>,
        StorageConnectionManager,
    ) {
        schema_with_sync_logs(db_name, subscriptions, vec![earlier_run()]).await
    }

    async fn schema_with_sync_logs<S: SubscriptionType + 'static>(
        db_name: &str,
        subscriptions: S,
        sync_logs: Vec<SyncLogV5V6Row>,
    ) -> (
        Schema<Query, EmptyMutation, S>,
        broadcast::Sender<ResolvedSubscription>,
        StorageConnectionManager,
    ) {
        let (_, _, connection_manager, _) = setup_all_with_data(
            db_name,
            MockDataInserts::none(),
            MockData {
                sync_logs,
                ..Default::default()
            },
        )
        .await;
        let (sender, _) = broadcast::channel(16);
        let schema = Schema::build(Query, EmptyMutation, subscriptions)
            .data(Data::new(ServiceProvider::new(connection_manager.clone())))
            .data(Data::new(AuthData {
                session_store: Arc::new(RwLock::new(SessionStore::new())),
                cookie_suffix: "test".to_string(),
                no_ssl: true,
                debug_no_access_control: true,
            }))
            .data(Data::new(sender.clone()))
            .finish();
        (schema, sender, connection_manager)
    }

    fn frame(response: async_graphql::Response) -> Value {
        assert!(response.errors.is_empty(), "{:?}", response.errors);
        response.data.into_json().unwrap()["syncInfoUpdated"].clone()
    }

    fn later_run() -> ResolvedSubscription {
        let mut status = FullSyncStatusV5V6::default();
        status.summary.started = "2026-01-02T00:00:00".parse().unwrap();
        ResolvedSubscription::SyncInfo {
            status: FullSyncStatus::V5V6(status),
            last_successful: None,
            push_queue_count: 7,
            is_sync_paused: false,
            is_maintenance_mode: false,
            is_sync_api_paused: false,
        }
    }

    // #3299: the first frame is the status as it stands, so a client needs no read of its own
    // when the channel opens; changes after that follow as before.
    #[actix_rt::test]
    async fn sync_info_starts_with_the_current_status() {
        let (schema, sender, _) = schema("sync_info_first_frame", SyncStatusSubscriptions).await;
        let mut stream = schema.execute_stream(Request::new(SUBSCRIPTION));

        let first = tokio::time::timeout(Duration::from_secs(5), stream.next())
            .await
            .expect("a first frame without waiting for a change")
            .unwrap();
        let first = frame(first);
        assert_eq!(
            first["syncStatus"],
            json!({
                "__typename": "FullSyncStatusV5V6Node",
                "summary": { "started": "2026-01-01T00:00:00+00:00" }
            })
        );
        assert_eq!(first["isSyncPaused"], json!(false));

        sender.send(later_run()).unwrap();
        let next = frame(stream.next().await.unwrap());
        assert_eq!(
            next["syncStatus"]["summary"]["started"],
            json!("2026-01-02T00:00:00+00:00")
        );
        assert_eq!(next["numberOfRecordsInPushQueue"], json!(7));
    }

    // A site that has never synced (a standalone central server never does) still gets a first
    // frame, with no status: the front end counts it as the server's answer and stops its
    // once-a-minute read, which it would otherwise make for the whole session.
    #[actix_rt::test]
    async fn sync_info_starts_with_no_status_on_a_site_that_has_never_synced() {
        let (schema, _, _) = schema_with_sync_logs(
            "sync_info_first_frame_no_status",
            SyncStatusSubscriptions,
            vec![],
        )
        .await;
        let mut stream = schema.execute_stream(Request::new(SUBSCRIPTION));

        let first = tokio::time::timeout(Duration::from_secs(5), stream.next())
            .await
            .expect("a first frame even with no status")
            .unwrap();
        let first = frame(first);
        assert_eq!(first["syncStatus"], Value::Null);
        assert!(first["numberOfRecordsInPushQueue"].is_u64());
    }

    // A failed read for the first frame skips it, and the subscription carries on: changes
    // still arrive, and the client's fallback reads cover the start.
    #[actix_rt::test]
    async fn a_failed_first_read_skips_the_frame_and_changes_still_arrive() {
        let (schema, sender, connection_manager) =
            schema("sync_info_failed_first_read", SyncStatusSubscriptions).await;
        connection_manager
            .execute("DROP TABLE sync_log_v7")
            .unwrap();
        let mut stream = schema.execute_stream(Request::new(SUBSCRIPTION));
        let nothing = tokio::time::timeout(Duration::from_millis(200), stream.next()).await;
        assert!(nothing.is_err(), "no first frame when its read fails");

        sender.send(later_run()).unwrap();
        let next = frame(stream.next().await.unwrap());
        assert_eq!(next["numberOfRecordsInPushQueue"], json!(7));
    }

    // Before initialisation there is no session, and the startup screens read the status
    // themselves: that stream starts at the next change, as it always has.
    #[actix_rt::test]
    async fn initialisation_sync_info_has_no_first_frame() {
        let (schema, sender, _) =
            schema("sync_info_no_first_frame_init", InitialisationSubscriptions).await;
        let mut stream = schema.execute_stream(Request::new(SUBSCRIPTION));
        let nothing = tokio::time::timeout(Duration::from_millis(200), stream.next()).await;
        assert!(nothing.is_err(), "no frame before a change");

        sender.send(later_run()).unwrap();
        let next = frame(stream.next().await.unwrap());
        assert_eq!(next["numberOfRecordsInPushQueue"], json!(7));
    }
}
