use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use plotter_api::{PlotterInstance, PlotterStatus};

use crate::error::{ApiFailure, ApiJson};
use crate::state::{AppState, stop};

pub async fn list(State(state): State<AppState>) -> Json<Vec<PlotterInstance>> {
    Json(state.config.lock().unwrap().config().plotters.clone())
}

fn find(state: &AppState, id: &str) -> Option<PlotterInstance> {
    state
        .config
        .lock()
        .unwrap()
        .config()
        .plotters
        .iter()
        .find(|p| p.id == id)
        .cloned()
}

pub async fn get(State(state): State<AppState>, Path(id): Path<String>) -> Result<Json<PlotterInstance>, ApiFailure> {
    find(&state, &id)
        .map(Json)
        .ok_or_else(|| ApiFailure::not_found(format!("plotter {id}")))
}

pub async fn status(State(state): State<AppState>, Path(id): Path<String>) -> Result<Json<PlotterStatus>, ApiFailure> {
    Ok(Json(state.plotter(&id)?.status()))
}

/// 201 on success; unknown profile -> 422 `unknown_profile`; existing id -> 409 `conflict`.
pub async fn create(
    State(state): State<AppState>,
    ApiJson(instance): ApiJson<PlotterInstance>,
) -> Result<(StatusCode, Json<PlotterInstance>), ApiFailure> {
    if instance.id.trim().is_empty() {
        return Err(ApiFailure::new(
            StatusCode::BAD_REQUEST,
            "bad_request",
            "plotter id must not be empty",
        ));
    }
    state.profile_for(&instance)?;
    if find(&state, &instance.id).is_some() {
        return Err(ApiFailure::new(
            StatusCode::CONFLICT,
            "conflict",
            format!("plotter {} already exists", instance.id),
        ));
    }
    state.config.lock().unwrap().upsert(instance.clone())?;
    state.spawn_worker(instance.clone())?;
    Ok((StatusCode::CREATED, Json(instance)))
}

/// Replaces the instance. The worker only uses the connection and profile, so when both are unchanged
/// (same device) only the config is saved and the worker, its status and a running job are untouched.
/// Otherwise the worker is respawned unprobed, and that is refused with 409 while the plotter is busy.
pub async fn update(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(instance): ApiJson<PlotterInstance>,
) -> Result<Json<PlotterInstance>, ApiFailure> {
    if instance.id != id {
        return Err(ApiFailure::new(
            StatusCode::BAD_REQUEST,
            "bad_request",
            "body id does not match the path id",
        ));
    }
    let old = state.plotter(&id)?;
    state.profile_for(&instance)?;
    let same_device = find(&state, &id)
        .is_some_and(|prev| prev.connection == instance.connection && prev.profile == instance.profile);
    if same_device {
        state.config.lock().unwrap().upsert(instance.clone())?;
        return Ok(Json(instance));
    }
    if old.is_busy() {
        return Err(ApiFailure::busy());
    }
    state.config.lock().unwrap().upsert(instance.clone())?;
    drop(old);
    // Stop the old worker first so it releases the port before the new one can open it.
    let removed = state.plotters.write().unwrap().remove(&id);
    if let Some(old) = removed {
        let _ = tokio::task::spawn_blocking(move || stop(old)).await;
    }
    state.spawn_worker(instance.clone())?;
    Ok(Json(instance))
}

pub async fn remove(State(state): State<AppState>, Path(id): Path<String>) -> Result<StatusCode, ApiFailure> {
    let handle = state.plotter(&id)?;
    if handle.is_busy() {
        return Err(ApiFailure::busy());
    }
    state.config.lock().unwrap().remove(&id)?;
    drop(handle);
    let removed = state.plotters.write().unwrap().remove(&id);
    if let Some(old) = removed {
        let _ = tokio::task::spawn_blocking(move || stop(old)).await;
    }
    Ok(StatusCode::NO_CONTENT)
}
