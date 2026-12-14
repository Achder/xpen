use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use plotter_api::{PlotterInstance, PlotterProfile, ServerEvent};
use plotter_core::clock::SystemClock;
use plotter_core::drivers::DriverRegistry;
use plotter_core::profiles::{builtin_profiles, find_profile};
use plotter_core::worker::{PlotterHandle, WorkerDeps};
use plotter_core::{ConfigStore, TransportOpener};
use tokio::sync::{broadcast, watch};

use crate::error::ApiFailure;

/// Port is closed after this long without activity.
const IDLE_CLOSE: Duration = Duration::from_secs(5);

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Mutex<ConfigStore>>,
    pub profiles: Arc<Vec<PlotterProfile>>,
    pub plotters: Arc<RwLock<HashMap<String, Arc<PlotterHandle>>>>,
    pub events: broadcast::Sender<ServerEvent>,
    /// Flips to `true` when the server begins shutting down so long-lived connections (WebSockets) end.
    pub closing: watch::Sender<bool>,
    /// Shared opener/registry/clock/event sender cloned into every worker.
    pub deps_template: WorkerDeps,
}

impl AppState {
    /// Builds the state and spawns one worker per configured instance.
    pub fn new(store: ConfigStore, opener: Arc<dyn TransportOpener>) -> Self {
        let (events, _) = broadcast::channel(256);
        let deps_template = WorkerDeps {
            opener,
            registry: Arc::new(DriverRegistry::with_builtin()),
            clock: Arc::new(SystemClock::new()),
            events: events.clone(),
            idle_close: IDLE_CLOSE,
        };
        let state = Self {
            profiles: Arc::new(builtin_profiles()),
            plotters: Arc::default(),
            config: Arc::new(Mutex::new(store)),
            events,
            closing: watch::channel(false).0,
            deps_template,
        };
        let instances = state.config.lock().unwrap().config().plotters.clone();
        for instance in instances {
            // A configured instance with an unknown profile is skipped (it stays in the config).
            let id = instance.id.clone();
            if let Err(e) = state.spawn_worker(instance) {
                tracing::warn!(plotter = %id, error = %e.body.message, "skipping configured plotter");
            }
        }
        state
    }

    /// Spawns a worker for `instance` and registers it, replacing any existing handle with that id.
    pub fn spawn_worker(&self, instance: PlotterInstance) -> Result<Option<Arc<PlotterHandle>>, ApiFailure> {
        let profile = self.profile_for(&instance)?;
        let id = instance.id.clone();
        let handle = Arc::new(PlotterHandle::spawn(instance, profile, self.deps_template.clone()));
        Ok(self.plotters.write().unwrap().insert(id, handle))
    }

    pub fn profile_for(&self, instance: &PlotterInstance) -> Result<PlotterProfile, ApiFailure> {
        find_profile(&self.profiles, &instance.profile).cloned().ok_or_else(|| {
            ApiFailure::new(
                axum::http::StatusCode::UNPROCESSABLE_ENTITY,
                "unknown_profile",
                format!("unknown profile {}", instance.profile),
            )
        })
    }

    pub fn plotter(&self, id: &str) -> Result<Arc<PlotterHandle>, ApiFailure> {
        self.plotters
            .read()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| ApiFailure::not_found(format!("plotter {id}")))
    }

    /// Stops every worker (running jobs are aborted, ports closed, threads joined).
    pub fn shutdown(&self) {
        let handles: Vec<_> = self.plotters.write().unwrap().drain().map(|(_, h)| h).collect();
        for handle in handles {
            stop(handle);
        }
    }
}

/// Shuts a worker down if this is the last reference; otherwise the thread stops when it is dropped.
pub fn stop(handle: Arc<PlotterHandle>) {
    if let Ok(handle) = Arc::try_unwrap(handle) {
        handle.shutdown();
    }
}
