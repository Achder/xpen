mod control;
mod events;
mod jobs;
mod plotters;
mod system;

use axum::Router;
use axum::extract::{DefaultBodyLimit, Request};
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;

use crate::state::AppState;

/// Largest accepted request body: HPGL jobs for big drawings run to tens of MB.
pub const MAX_BODY: usize = 64 * 1024 * 1024;

pub fn router(state: AppState, limit: usize) -> Router {
    Router::new()
        .route("/api/health", get(system::health))
        .route("/api/ports", get(system::ports))
        .route("/api/profiles", get(system::profiles))
        .route("/api/plotters", get(plotters::list).post(plotters::create))
        .route(
            "/api/plotters/{id}",
            get(plotters::get).put(plotters::update).delete(plotters::remove),
        )
        .route("/api/plotters/{id}/status", get(plotters::status))
        .route("/api/plotters/{id}/jobs", get(jobs::list).post(jobs::submit))
        .route("/api/plotters/{id}/jobs/{job_id}", delete(jobs::cancel))
        .route("/api/plotters/{id}/control", post(control::control))
        .route("/api/events", get(events::ws))
        .layer(DefaultBodyLimit::max(limit))
        .layer(middleware::from_fn(reject_foreign_origin))
        .layer(CorsLayer::permissive().allow_origin(AllowOrigin::predicate(|origin, _| allowed_origin(origin))))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

/// Origins that may call the API from a browser or webview: the Tauri app
/// (`tauri://localhost` on macOS and Linux, `http(s)://tauri.localhost` on Windows) and pages served
/// from this machine (the Vite dev server, `http://localhost:1420`). Other web pages must not drive
/// the plotter, so their requests are refused.
pub fn allowed_origin(origin: &HeaderValue) -> bool {
    let Ok(origin) = origin.to_str() else { return false };
    if matches!(
        origin,
        "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost"
    ) {
        return true;
    }
    let Some(rest) = origin.strip_prefix("http://") else {
        return false;
    };
    let host = match rest.rsplit_once(':') {
        Some((host, port)) if !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()) => host,
        _ => rest,
    };
    matches!(host, "localhost" | "127.0.0.1" | "[::1]")
}

/// CORS only hides responses; a foreign page can still send simple requests and open WebSockets.
/// Refuse every request whose `Origin` is not allowed. Requests without `Origin` (curl, the app's
/// own Rust side) pass.
async fn reject_foreign_origin(req: Request, next: Next) -> Response {
    match req.headers().get(header::ORIGIN) {
        Some(origin) if !allowed_origin(origin) => (StatusCode::FORBIDDEN, "origin not allowed").into_response(),
        _ => next.run(req).await,
    }
}
