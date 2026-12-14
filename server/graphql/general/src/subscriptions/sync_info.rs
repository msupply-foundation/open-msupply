use async_graphql::{Context, Result, SimpleObject};
use futures::stream::{self, Stream};
use graphql_core::ContextExt;
use service::subscription::ResolvedSubscription;
use service::sync::{
    maintenance_mode::is_maintenance_mode, sync_api_pause::is_sync_api_paused,
    sync_status::status::FullSyncStatus,
};
use tokio::sync::broadcast;

use crate::queries::sync_status::{FullSyncStatusNode, FullSyncStatusV5V6Node, latest_sync_status};
use crate::sync_v7::sync_status::FullSyncStatusV7Node;

#[derive(SimpleObject)]
pub struct SyncInfoUpdatedNode {
    pub sync_status: Option<FullSyncStatusNode>,
    pub number_of_records_in_push_queue: u64,
    /// Admin pause (Admin > Sync settings): while true no scheduled or manual sync runs.
    pub is_sync_paused: bool,
    /// Central maintenance mode (#840): only server admins are signed in, and a manual sync is
    /// forced past the sync pause.
    pub is_maintenance_mode: bool,
    /// Central's sync API pause: while true central refuses remote sites' sync. Always false on
    /// a remote.
    pub is_sync_api_paused: bool,
}

/// The sync info as it stands, read the same way as the `syncStatusAndQueue` query: the first
/// frame of an operational `syncInfoUpdated` subscription, so a client needs no read of its own
/// when the channel opens (#3299). Auth is the subscription's, already checked. `None` if a
/// read fails: the stream then starts at the next change, and the client's fallback reads cover
/// it.
pub fn current_sync_info(ctx: &Context<'_>) -> Option<SyncInfoUpdatedNode> {
    let read = || -> Result<SyncInfoUpdatedNode> {
        // Before taking a connection for the rest: `latest_sync_status` takes its own, and
        // holding two at once lets a burst of reconnects (a restart) drain the pool, each
        // waiting for its second.
        let sync_status = latest_sync_status(ctx, false)?;
        let service_provider = ctx.service_provider();
        let service_ctx = service_provider.basic_context()?;
        Ok(SyncInfoUpdatedNode {
            sync_status,
            number_of_records_in_push_queue: service_provider
                .sync_status_service
                .number_of_records_in_push_queue(&service_ctx)?,
            is_sync_paused: service_provider.settings.is_sync_paused(&service_ctx)?,
            is_maintenance_mode: is_maintenance_mode(&service_ctx.connection)?,
            is_sync_api_paused: is_sync_api_paused(&service_ctx.connection)?,
        })
    };
    read()
        .inspect_err(|error| log::error!("Failed to read the current sync info: {error:?}"))
        .ok()
}

/// The sync info frames broadcast after `receiver` was subscribed.
pub fn sync_info_stream(
    receiver: broadcast::Receiver<ResolvedSubscription>,
) -> impl Stream<Item = SyncInfoUpdatedNode> {
    let rx = receiver;

    stream::unfold(rx, |mut rx| async move {
        loop {
            match rx.recv().await {
                Ok(ResolvedSubscription::SyncInfo {
                    status,
                    last_successful,
                    push_queue_count,
                    is_sync_paused,
                    is_maintenance_mode,
                    is_sync_api_paused,
                }) => {
                    let sync_status = match status {
                        FullSyncStatus::V5V6(s) => FullSyncStatusNode::V5V6(
                            FullSyncStatusV5V6Node::from_sync_status(s, last_successful),
                        ),
                        FullSyncStatus::V7(s) => FullSyncStatusNode::V7(
                            FullSyncStatusV7Node::from_sync_status(s, last_successful),
                        ),
                    };

                    let node = SyncInfoUpdatedNode {
                        sync_status: Some(sync_status),
                        number_of_records_in_push_queue: push_queue_count,
                        is_sync_paused,
                        is_maintenance_mode,
                        is_sync_api_paused,
                    };
                    return Some((node, rx));
                }
                Err(broadcast::error::RecvError::Closed) => return None,
                _ => continue,
            }
        }
    })
}
