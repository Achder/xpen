//! xpen print server: REST API over per-plotter workers.
pub mod cli;
pub mod error;
pub mod routes;
pub mod serve;
pub mod state;

pub use serve::{RunningServer, ServeOptions, StartError, default_config_path, start};
pub use state::AppState;

pub fn build_router(state: AppState) -> axum::Router {
    routes::router(state, routes::MAX_BODY)
}

/// Like `build_router` with a custom request-body limit (used by tests).
pub fn build_router_with_body_limit(state: AppState, limit: usize) -> axum::Router {
    routes::router(state, limit)
}
