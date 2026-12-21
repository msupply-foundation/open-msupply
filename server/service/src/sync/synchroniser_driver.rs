use std::{
    future::Future,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

use crate::service_provider::ServiceProvider;
use crate::sync::{CentralServerConfig, is_initialised, maintenance_mode::is_maintenance_mode};

use super::file_sync_driver::FileSyncTrigger;
use super::sync_pause::is_sync_paused;
use super::{settings::SyncSettings, synchroniser_runner::Synchroniser};
use tokio::{
    sync::mpsc::{self, Receiver, Sender},
    time::Duration,
};

pub struct SynchroniserDriver {
    receiver: Receiver<()>,
    file_sync_trigger: FileSyncTrigger,
    forced: Arc<AtomicBool>,
}

#[derive(Clone)]
pub struct SyncTrigger {
    sender: Sender<()>,
    /// Set by `trigger_forced`: the next run may go ahead despite the sync pause, as long as
    /// maintenance mode is still on when it starts. Consumed at the start of every run.
    forced: Arc<AtomicBool>,
}

/// Used to 'drive' synchronisation, it's tasks:
/// * Expose channel for manually triggering sync
/// * Trigger sync once every SyncSettings.interval_seconds, at this site's own slot in the
///   interval (only when initialised, see `wait_for_next_slot`)
impl SynchroniserDriver {
    pub fn init(file_sync_trigger: FileSyncTrigger) -> (SyncTrigger, SynchroniserDriver) {
        // We use a single-element channel so that we can only have one sync pending at a time.
        // We consume this at the *start* of sync, so we could schedule a sync while syncing.
        // Worst-case scenario, we produce an infinite stream of sync instructions and always go
        // straight from one sync to the next, but that's OK.
        let (sender, receiver) = mpsc::channel(1);
        let forced = Arc::new(AtomicBool::new(false));

        (
            SyncTrigger {
                sender,
                forced: forced.clone(),
            },
            SynchroniserDriver {
                receiver,
                file_sync_trigger,
                forced,
            },
        )
    }

    /// SynchroniserDriver entry point, this method is meant to be run within main `select!` macro
    /// should fail only when database is not accessible or when all receivers were dropped
    ///
    /// * `force_run` - should we trigger sync straight away regardless of initialisation stage ?
    ///
    /// Operations:
    /// * Try to sync if already initialise or if `force_run`
    /// * In loop
    ///    * If initialised await for manual trigger OR interval sec timeout
    ///    * If not initialised await only for manual trigger
    ///    * do sync if any of the above were triggered
    pub async fn run(mut self, service_provider: Arc<ServiceProvider>, force_run: bool) {
        // Standalone central has no upstream to sync with, park forever.
        if CentralServerConfig::is_standalone_central() {
            log::info!("Standalone central server. Sync driver disabled");
            std::future::pending::<()>().await;
            return;
        }

        if force_run || is_initialised(&service_provider) {
            self.sync_unless_paused(service_provider.clone()).await;
        }

        loop {
            // Need to check is_initialsed from database on every iteration, since it could have been updated
            if is_initialised(&service_provider) {
                tokio::select! {
                    // Wait for trigger
                    Some(_) = self.receiver.recv() => {},
                    // OR wait for this site's next slot in SyncSettings.interval_seconds
                    _ = async {
                        // Need to get interval_seconds from database on every iteration, since it could have been updated
                        let sync_settings = get_sync_settings(&service_provider);
                        let duration = wait_for_next_slot(
                            seconds_since_epoch(),
                            sync_settings.interval_seconds,
                            &slot_key(&service_provider, &sync_settings),
                        );
                        log::debug!("Next scheduled sync in {}s", duration.as_secs());
                        tokio::time::sleep(duration).await;
                     } => {},
                    else => break,
                };
            } else {
                // If not initialised just wait for manual trigger
                if self.receiver.recv().await.is_none() {
                    break;
                }
            }

            self.sync_unless_paused(service_provider.clone()).await;
        }
    }

    /// The admin pause (Admin > Sync settings) applies to every scheduled and manual run of an
    /// initialised site, including a central server's outbound sync to legacy central. A site
    /// still initialising is never paused: the flag only takes effect once the first sync has
    /// completed. The manual-sync mutation refuses while paused, so a trigger arriving here on
    /// a paused site is the scheduled interval or a race with the switch.
    ///
    /// The one exception is a forced run in maintenance mode (#840): a server admin starts it
    /// with manual sync, and it runs the full cycle so OMS central integrates its own buffer
    /// without the outer transaction. Maintenance mode is re-checked here, so a forced trigger
    /// left over from before the mode was turned off does not run.
    async fn sync_unless_paused(&self, service_provider: Arc<ServiceProvider>) {
        let forced = self.forced.swap(false, Ordering::SeqCst);
        if is_initialised(&service_provider) && is_sync_paused(&service_provider) {
            if !(forced && is_maintenance_mode_or_log(&service_provider)) {
                log::info!("Sync is paused, skipping scheduled sync");
                return;
            }
            log::info!("Maintenance mode: running a forced sync despite the sync pause");
        }
        self.sync(service_provider).await;
    }

    pub async fn sync(&self, service_provider: Arc<ServiceProvider>) {
        // Pause file sync while the main sync cycle runs; the tus chunk loop observes this at
        // chunk boundaries and yields, and the first unpause() after initialisation is what
        // lets the (paused-by-default) FileSyncDriver start uploading at all.
        self.file_sync_trigger.pause();

        // Error is already logged inside the sync flow, keeping result with `_` to avoid compilation warning.
        // We initialise a new instance on every tick since SyncSettings could have changed.
        let settings = get_sync_settings(&service_provider);
        match Synchroniser::new(settings, service_provider) {
            Ok(synchroniser) => {
                let _ = synchroniser.sync().await;
            }
            Err(error) => {
                log::error!("Failed to construct synchroniser: {error:#?}");
            }
        }

        self.file_sync_trigger.unpause();
    }
}

impl SyncTrigger {
    pub fn trigger(&self) {
        if let Err(error) = self.sender.try_send(()) {
            log::error!("Problem triggering sync {error:#?}")
        }
    }

    /// Trigger a run that goes ahead despite the sync pause, as long as maintenance mode is on
    /// when it starts (#840). Callers check maintenance mode first; the driver checks again.
    pub fn trigger_forced(&self) {
        self.forced.store(true, Ordering::SeqCst);
        self.trigger();
    }

    pub(crate) fn new_void() -> SyncTrigger {
        SyncTrigger {
            sender: mpsc::channel(1).0,
            forced: Arc::new(AtomicBool::new(false)),
        }
    }

    /// A trigger whose receiver the test holds, so it can assert whether a
    /// code path fired a sync (e.g. `ensure_site_is_v7`'s central kick).
    #[cfg(test)]
    pub(crate) fn new_test() -> (SyncTrigger, mpsc::Receiver<()>) {
        let (sender, receiver) = mpsc::channel(1);
        (
            SyncTrigger {
                sender,
                forced: Arc::new(AtomicBool::new(false)),
            },
            receiver,
        )
    }
}

fn is_maintenance_mode_or_log(service_provider: &ServiceProvider) -> bool {
    let result = service_provider
        .basic_context()
        .and_then(|ctx| is_maintenance_mode(&ctx.connection));
    match result {
        Ok(on) => on,
        Err(error) => {
            log::error!("Failed to read maintenance mode, not forcing sync: {error:#?}");
            false
        }
    }
}

fn get_sync_settings(service_provider: &ServiceProvider) -> SyncSettings {
    let ctx = service_provider.basic_context().unwrap();
    service_provider
        .settings
        .sync_settings(&ctx)
        .unwrap()
        .expect("Sync settings should be in database after initialisation was started")
}

/// How long to wait for this site's next scheduled sync.
///
/// Each site syncs at its own fixed point in the interval, its slot, set from `slot_key`. A
/// fixed wait after the last sync finished would keep sites in step once something lines them
/// up: when central stalls, every site waiting on it finishes in the same second, and they all
/// came back together every interval for hours afterwards (#3353). With slots they are back at
/// their own points after one sync, and syncs are spread evenly over the interval.
///
/// A slot less than half an interval away is skipped for the one after, so a long or manual
/// sync isn't followed straight away by another. The wait is always between half an interval
/// and one and a half.
fn wait_for_next_slot(now_seconds: u64, interval_seconds: u64, slot_key: &str) -> Duration {
    if interval_seconds == 0 {
        return Duration::ZERO;
    }
    let slot = slot_offset(slot_key, interval_seconds);
    // Seconds until `now` is next at the slot: `(slot - now) mod interval`
    let mut wait = (slot + interval_seconds - now_seconds % interval_seconds) % interval_seconds;
    if wait * 2 < interval_seconds {
        wait += interval_seconds;
    }
    Duration::from_secs(wait)
}

/// Where in the interval this site's slot is, in seconds from the start of the interval.
/// Taken from a hash that is the same on every build and restart, so a site keeps its slot.
fn slot_offset(slot_key: &str, interval_seconds: u64) -> u64 {
    let hash = util::hash::sha256(slot_key);
    let first_eight_bytes = u64::from_str_radix(&hash[..16], 16).unwrap_or_default();
    first_eight_bytes % interval_seconds
}

/// The machine and the site name, so each device of a multi-device site gets its own slot, and
/// sites still spread out where a machine id comes out the same (a cloned VM or image).
fn slot_key(service_provider: &ServiceProvider, sync_settings: &SyncSettings) -> String {
    let hardware_id = service_provider
        .app_data_service
        .get_hardware_id()
        .unwrap_or_default();
    format!("{hardware_id}:{}", sync_settings.username)
}

fn seconds_since_epoch() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or_default()
}

pub struct SiteIsInitialisedTrigger {
    sender: Sender<()>,
}

pub struct SiteIsInitialisedCallback {
    receiver: Receiver<()>,
}

/// Allows for trigger to be called when site has just been initialsed, to allow swapping of
/// graphql schema (see GraphqlSchema)
impl SiteIsInitialisedCallback {
    pub fn init() -> (SiteIsInitialisedTrigger, SiteIsInitialisedCallback) {
        // Could have used oneshot, but it's more difficult because sender is consumed when oneshot is fired
        // and sender lives within ServiceProvider (which is not mutable)
        let (sender, receiver) = mpsc::channel(1);

        (
            SiteIsInitialisedTrigger { sender },
            SiteIsInitialisedCallback { receiver },
        )
    }

    /// Callback to call on trigger
    pub fn on_trigger<T>(mut self, future: T)
    where
        T: Future + Send + 'static,
    {
        // NOTE: We do not await for tokio::spawn or return JoinHandle (this will just run in background)
        tokio::spawn(async move {
            if (self.receiver.recv().await).is_some() {
                future.await;
            } else {
                log::error!("Cannot receive site is initialised message, sender was dropped")
            };
        });
    }
}

impl SiteIsInitialisedTrigger {
    pub fn trigger(&self) {
        if let Err(error) = self.sender.try_send(()) {
            log::error!("Problem triggering site is initialised {error:#?}")
        }
    }

    pub(crate) fn new_void() -> SiteIsInitialisedTrigger {
        SiteIsInitialisedTrigger {
            sender: mpsc::channel(1).0,
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;

    const FIVE_MINUTES: u64 = 300;
    // A Unix time well after 1970 that isn't on a slot boundary
    const NOW: u64 = 1_766_000_123;

    fn next_sync_at(now: u64, slot_key: &str) -> u64 {
        now + wait_for_next_slot(now, FIVE_MINUTES, slot_key).as_secs()
    }

    // #3353: sites that finish together (when a stall on central ends) must not come back
    // together. With a fixed wait, all 1,000 would be back in the same second.
    #[test]
    fn sites_that_finish_together_spread_over_the_interval() {
        let mut per_fifteen_seconds = [0u32; (FIVE_MINUTES / 15) as usize];
        for site in 0..1000 {
            let at = next_sync_at(NOW, &format!("machine-{site}:site-{site}"));
            per_fifteen_seconds[((at % FIVE_MINUTES) / 15) as usize] += 1;
        }

        // An even spread is 50 in each 15 seconds
        let busiest = *per_fifteen_seconds.iter().max().unwrap();
        assert!(busiest <= 80, "{busiest} sites in one 15 seconds");
    }

    #[test]
    fn a_site_syncs_at_the_same_point_every_interval_however_long_its_syncs_take() {
        let key = "machine-1:site-a";
        let first = next_sync_at(NOW, key);
        let mut sync_started = first;
        for sync_took in [0, 1, 30, 120, 149] {
            let next = next_sync_at(sync_started + sync_took, key);
            assert_eq!(next - sync_started, FIVE_MINUTES, "sync took {sync_took}s");
            sync_started = next;
        }
        assert_eq!(sync_started % FIVE_MINUTES, first % FIVE_MINUTES);
    }

    #[test]
    fn a_slot_less_than_half_an_interval_away_is_skipped() {
        let key = "machine-1:site-a";
        let slot = slot_offset(key, FIVE_MINUTES);
        let interval_start = NOW - NOW % FIVE_MINUTES;

        // A sync that ends 10 seconds before the slot waits for the following one
        let wait = wait_for_next_slot(interval_start + slot - 10, FIVE_MINUTES, key);
        assert_eq!(wait.as_secs(), FIVE_MINUTES + 10);

        // Never sooner than half an interval, never later than one and a half
        for now in NOW..NOW + FIVE_MINUTES {
            let wait = wait_for_next_slot(now, FIVE_MINUTES, key).as_secs();
            assert!(
                (FIVE_MINUTES / 2..FIVE_MINUTES * 3 / 2).contains(&wait),
                "waited {wait}s"
            );
        }
    }

    // A site must keep its slot across restarts and upgrades, so the hash can't be one
    // seeded per process (std's `RandomState`)
    #[test]
    fn a_site_keeps_its_slot() {
        assert_eq!(slot_offset("machine-1:site-a", FIVE_MINUTES), 238);
    }

    #[test]
    fn a_zero_interval_does_not_wait() {
        assert_eq!(
            wait_for_next_slot(NOW, 0, "machine-1:site-a"),
            Duration::ZERO
        );
    }
}
