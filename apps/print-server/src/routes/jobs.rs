use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use plotter_api::{Job, NewJob};

use crate::error::{ApiFailure, ApiJson};
use crate::state::AppState;

pub async fn list(State(state): State<AppState>, Path(id): Path<String>) -> Result<Json<Vec<Job>>, ApiFailure> {
    Ok(Json(state.plotter(&id)?.jobs()))
}

pub async fn submit(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(job): ApiJson<NewJob>,
) -> Result<(StatusCode, Json<Job>), ApiFailure> {
    let job = state.plotter(&id)?.submit(job)?;
    Ok((StatusCode::ACCEPTED, Json(job)))
}

pub async fn cancel(
    State(state): State<AppState>,
    Path((id, job_id)): Path<(String, String)>,
) -> Result<Json<Job>, ApiFailure> {
    Ok(Json(state.plotter(&id)?.cancel(&job_id)?))
}
