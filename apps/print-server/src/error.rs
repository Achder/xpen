//! `PlotterError` -> HTTP mapping; every error body is an `ApiError`.
use axum::Json;
use axum::extract::FromRequest;
use axum::extract::rejection::JsonRejection;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use plotter_api::ApiError;
use plotter_core::PlotterError;

#[derive(Debug)]
pub struct ApiFailure {
    pub status: StatusCode,
    pub body: ApiError,
}

impl ApiFailure {
    pub fn new(status: StatusCode, code: &str, message: impl Into<String>) -> Self {
        Self {
            status,
            body: ApiError {
                code: code.to_string(),
                message: message.into(),
            },
        }
    }

    pub fn not_found(what: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, "not_found", what)
    }

    pub fn busy() -> Self {
        Self::new(StatusCode::CONFLICT, "busy", PlotterError::Busy.to_string())
    }
}

impl IntoResponse for ApiFailure {
    fn into_response(self) -> Response {
        (self.status, Json(self.body)).into_response()
    }
}

fn code(e: &PlotterError) -> &'static str {
    match e {
        PlotterError::Io(_) => "io",
        PlotterError::OpenFailed { .. } => "open_failed",
        PlotterError::Protocol(_) => "protocol",
        PlotterError::Timeout(_) => "timeout",
        PlotterError::BufferNotReady { .. } => "buffer_not_ready",
        PlotterError::ShortWrite => "short_write",
        PlotterError::Stalled => "stalled",
        PlotterError::DeviceError { .. } => "device_error",
        PlotterError::Cancelled => "cancelled",
        PlotterError::Busy => "busy",
        PlotterError::NotFound(_) => "not_found",
        PlotterError::InvalidJob(_) => "invalid_job",
        PlotterError::LanguageMismatch { .. } => "language_mismatch",
        PlotterError::Unsupported(_) => "unsupported",
        PlotterError::Config(_) => "config",
    }
}

fn status(e: &PlotterError) -> StatusCode {
    match e {
        PlotterError::NotFound(_) => StatusCode::NOT_FOUND,
        PlotterError::InvalidJob(_) => StatusCode::BAD_REQUEST,
        PlotterError::LanguageMismatch { .. } => StatusCode::UNPROCESSABLE_ENTITY,
        PlotterError::Busy => StatusCode::CONFLICT,
        PlotterError::OpenFailed { .. }
        | PlotterError::Timeout(_)
        | PlotterError::Protocol(_)
        | PlotterError::DeviceError { .. }
        | PlotterError::Stalled => StatusCode::BAD_GATEWAY,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

impl From<PlotterError> for ApiFailure {
    fn from(e: PlotterError) -> Self {
        Self::new(status(&e), code(&e), e.to_string())
    }
}

impl From<JsonRejection> for ApiFailure {
    fn from(r: JsonRejection) -> Self {
        let status = r.status();
        let code = if status == StatusCode::PAYLOAD_TOO_LARGE {
            "payload_too_large"
        } else {
            "bad_request"
        };
        Self::new(status, code, r.body_text())
    }
}

/// `Json` extractor whose rejections are `ApiError` bodies.
pub struct ApiJson<T>(pub T);

impl<S, T> FromRequest<S> for ApiJson<T>
where
    S: Send + Sync,
    T: serde::de::DeserializeOwned,
{
    type Rejection = ApiFailure;

    async fn from_request(req: axum::extract::Request, state: &S) -> Result<Self, Self::Rejection> {
        let Json(value) = Json::<T>::from_request(req, state).await?;
        Ok(Self(value))
    }
}
