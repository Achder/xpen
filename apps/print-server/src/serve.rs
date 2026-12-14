//! Embeddable server: bind, serve and stop the print server in-process.
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use plotter_core::{ConfigStore, SimulatedOpener, SystemOpener, TransportOpener};
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

use crate::{AppState, build_router};

pub struct ServeOptions {
    pub addr: SocketAddr,
    pub config_path: PathBuf,
    pub simulate: bool,
    /// If binding `addr` fails, retry on an OS-assigned port on the same IP.
    pub fallback_to_ephemeral: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum StartError {
    #[error("config: {0}")]
    Config(String),
    #[error("bind {addr}: {source}")]
    Bind { addr: SocketAddr, source: std::io::Error },
}

pub struct RunningServer {
    addr: SocketAddr,
    state: AppState,
    shutdown: oneshot::Sender<()>,
    task: JoinHandle<()>,
}

impl RunningServer {
    pub fn addr(&self) -> SocketAddr {
        self.addr
    }

    pub fn state(&self) -> &AppState {
        &self.state
    }

    /// True when any plotter has a job sending/drawing or queued.
    pub fn has_active_jobs(&self) -> bool {
        self.state.plotters.read().unwrap().values().any(|h| h.is_busy())
    }

    /// Graceful stop: ends WebSockets, stops accepting, then shuts the workers down (jobs cancelled, ports released).
    pub async fn stop(self) {
        let _ = self.state.closing.send(true);
        let _ = self.shutdown.send(());
        let _ = self.task.await;
        let state = self.state;
        let _ = tokio::task::spawn_blocking(move || state.shutdown()).await;
    }
}

/// Default config file location (platform config dir, `print-server.toml`).
pub fn default_config_path() -> PathBuf {
    directories::ProjectDirs::from("dev", "xpen", "xpen")
        .map(|d| d.config_dir().join("print-server.toml"))
        .unwrap_or_else(|| PathBuf::from("print-server.toml"))
}

pub async fn start(opts: ServeOptions) -> Result<RunningServer, StartError> {
    if let Some(dir) = opts.config_path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| StartError::Config(e.to_string()))?;
    }
    let store = ConfigStore::load_or_seed(opts.config_path.clone()).map_err(|e| StartError::Config(e.to_string()))?;

    let listener = match tokio::net::TcpListener::bind(opts.addr).await {
        Ok(l) => l,
        Err(_) if opts.fallback_to_ephemeral => {
            tokio::net::TcpListener::bind((opts.addr.ip(), 0))
                .await
                .map_err(|source| StartError::Bind {
                    addr: opts.addr,
                    source,
                })?
        }
        Err(source) => {
            return Err(StartError::Bind {
                addr: opts.addr,
                source,
            });
        }
    };
    let addr = listener.local_addr().map_err(|source| StartError::Bind {
        addr: opts.addr,
        source,
    })?;

    let opener: Arc<dyn TransportOpener> = if opts.simulate {
        Arc::new(SimulatedOpener::new())
    } else {
        Arc::new(SystemOpener::new())
    };
    let state = AppState::new(store, opener);
    let app = build_router(state.clone());

    let (shutdown, rx) = oneshot::channel::<()>();
    let task = tokio::spawn(async move {
        let result = axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = rx.await;
            })
            .await;
        if let Err(e) = result {
            tracing::error!(error = %e, "server error");
        }
    });
    Ok(RunningServer {
        addr,
        state,
        shutdown,
        task,
    })
}
