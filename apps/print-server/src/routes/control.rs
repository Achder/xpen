use axum::Json;
use axum::extract::{Path, State};
use plotter_api::{ControlRequest, ControlResponse};

use crate::error::{ApiFailure, ApiJson};
use crate::state::AppState;

pub async fn control(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(req): ApiJson<ControlRequest>,
) -> Result<Json<ControlResponse>, ApiFailure> {
    let handle = state.plotter(&id)?;
    Ok(Json(handle.control(req).await?))
}
