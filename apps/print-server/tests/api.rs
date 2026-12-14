use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use http_body_util::BodyExt;
use plotter_core::{ConfigStore, SimulatedOpener};
use print_server::{AppState, build_router};
use serde_json::{Value, json};
use tower::ServiceExt;

struct Harness {
    _dir: tempfile::TempDir,
    state: AppState,
    router: Router,
}

impl Harness {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let store = ConfigStore::load_or_seed(dir.path().join("print-server.toml")).unwrap();
        let state = AppState::new(store, Arc::new(SimulatedOpener::new()));
        let router = build_router(state.clone());
        Self {
            _dir: dir,
            state,
            router,
        }
    }

    async fn call(&self, method: &str, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
        let mut req = Request::builder().method(method).uri(uri);
        let body = match body {
            Some(v) => {
                req = req.header(header::CONTENT_TYPE, "application/json");
                Body::from(v.to_string())
            }
            None => Body::empty(),
        };
        let resp = self.router.clone().oneshot(req.body(body).unwrap()).await.unwrap();
        let status = resp.status();
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        let value = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap_or(Value::Null)
        };
        (status, value)
    }

    /// Polls `GET /jobs` until `pred` holds for the job with `id` (bounded at 10 s).
    async fn wait_job(&self, plotter: &str, id: &str, pred: impl Fn(&str) -> bool) -> Value {
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            let (_, jobs) = self.call("GET", &format!("/api/plotters/{plotter}/jobs"), None).await;
            if let Some(job) = jobs.as_array().unwrap().iter().find(|j| j["id"] == id)
                && pred(job["state"].as_str().unwrap())
            {
                return job.clone();
            }
            assert!(Instant::now() < deadline, "timed out waiting for job {id}: {jobs}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
}

fn hpgl_job(payload: &str) -> Value {
    json!({"name": "t", "language": "hpgl", "payload": payload})
}

#[tokio::test]
async fn health_ok() {
    let h = Harness::new();
    let (status, body) = h.call("GET", "/api/health", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["ok"], true);
    assert!(!body["version"].as_str().unwrap().is_empty());
    h.state.shutdown();
}

#[tokio::test]
async fn profiles_include_sekonic() {
    let h = Harness::new();
    let (status, body) = h.call("GET", "/api/profiles", None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.as_array().unwrap().iter().any(|p| p["id"] == "sekonic-spl450"));
    h.state.shutdown();
}

#[tokio::test]
async fn seeded_plotter_listed() {
    let h = Harness::new();
    let (status, body) = h.call("GET", "/api/plotters", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body[0]["id"], "spl450");
    let (status, body) = h.call("GET", "/api/plotters/spl450", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["name"], "SPL-450+");
    let (status, body) = h.call("GET", "/api/plotters/spl450/status", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["plotterId"], "spl450");
    h.state.shutdown();
}

#[tokio::test]
async fn submit_job_then_list() {
    let h = Harness::new();
    let (status, job) = h
        .call("POST", "/api/plotters/spl450/jobs", Some(hpgl_job("IN;PU0,0;")))
        .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    assert_eq!(job["state"], "queued");
    let id = job["id"].as_str().unwrap();
    let done = h.wait_job("spl450", id, |s| s == "done").await;
    assert_eq!(done["plotterId"], "spl450");
    h.state.shutdown();
}

#[tokio::test]
async fn rejects_empty_and_non_ascii_payload() {
    let h = Harness::new();
    for payload in ["", "IN;PU0,0;é"] {
        let (status, body) = h
            .call("POST", "/api/plotters/spl450/jobs", Some(hpgl_job(payload)))
            .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["code"], "invalid_job");
    }
    h.state.shutdown();
}

#[tokio::test]
async fn rejects_language_mismatch() {
    let h = Harness::new();
    let job = json!({"name": "t", "language": "gcode", "payload": "G28"});
    let (status, body) = h.call("POST", "/api/plotters/spl450/jobs", Some(job)).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "language_mismatch");
    h.state.shutdown();
}

#[tokio::test]
async fn control_probe_returns_identity() {
    let h = Harness::new();
    let (status, body) = h
        .call("POST", "/api/plotters/spl450/control", Some(json!({"type": "probe"})))
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["type"], "probed");
    assert_eq!(body["identity"], "7475A");
    assert_eq!(body["paperMode"], "a4");
    h.state.shutdown();
}

#[tokio::test]
async fn control_while_busy_returns_409() {
    let h = Harness::new();
    // ~4 KB at the simulator's 400 B/s keeps the job running for ~10 s; it is cancelled below.
    let payload = "PU100,100;PD200,200;".repeat(200);
    let (status, job) = h
        .call("POST", "/api/plotters/spl450/jobs", Some(hpgl_job(&payload)))
        .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let id = job["id"].as_str().unwrap().to_string();
    h.wait_job("spl450", &id, |s| s == "sending" || s == "drawing").await;

    let (status, body) = h
        .call("POST", "/api/plotters/spl450/control", Some(json!({"type": "probe"})))
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "busy");

    // A save that keeps the device (pen colours here) is allowed and does not touch the running job.
    let (_, mut instance) = h.call("GET", "/api/plotters/spl450", None).await;
    instance["pens"] = json!([{"slot": 1, "color": "#ff0000", "widthMm": 0.3}]);
    let (status, _) = h.call("PUT", "/api/plotters/spl450", Some(instance.clone())).await;
    assert_eq!(status, StatusCode::OK);
    let (_, saved) = h.call("GET", "/api/plotters/spl450", None).await;
    assert_eq!(saved["pens"][0]["color"], "#ff0000");
    h.wait_job("spl450", &id, |s| s == "sending" || s == "drawing").await;

    // A device change (which respawns the worker) and DELETE of a busy plotter are refused.
    instance["connection"] = json!({"kind": "serial", "port": "/dev/xpen-test-none", "baud": null});
    let (status, _) = h.call("PUT", "/api/plotters/spl450", Some(instance)).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = h.call("DELETE", "/api/plotters/spl450", None).await;
    assert_eq!(status, StatusCode::CONFLICT);

    let (status, _) = h.call("DELETE", &format!("/api/plotters/spl450/jobs/{id}"), None).await;
    assert_eq!(status, StatusCode::OK);
    h.wait_job("spl450", &id, |s| s == "cancelled").await;
    h.state.shutdown();
}

#[tokio::test]
async fn unknown_plotter_is_404() {
    let h = Harness::new();
    for (method, uri) in [
        ("GET", "/api/plotters/nope"),
        ("GET", "/api/plotters/nope/status"),
        ("GET", "/api/plotters/nope/jobs"),
        ("DELETE", "/api/plotters/nope"),
    ] {
        let (status, body) = h.call(method, uri, None).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{method} {uri}");
        assert_eq!(body["code"], "not_found");
    }
    h.state.shutdown();
}

#[tokio::test]
async fn create_plotter_with_unknown_profile_is_422() {
    let h = Harness::new();
    let instance = json!({"id": "x", "name": "X", "profile": "nope", "connection": {"kind": "simulated"},
        "defaultSpeed": null, "pens": [], "calibrations": []});
    let (status, body) = h.call("POST", "/api/plotters", Some(instance)).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "unknown_profile");
    h.state.shutdown();
}

#[tokio::test]
async fn plotter_crud_roundtrip() {
    let h = Harness::new();
    let mut instance = json!({"id": "sim2", "name": "Sim", "profile": "sekonic-spl450", "connection": {"kind": "simulated"},
        "defaultSpeed": null, "pens": [], "calibrations": []});
    let (status, _) = h.call("POST", "/api/plotters", Some(instance.clone())).await;
    assert_eq!(status, StatusCode::CREATED);
    let (status, body) = h.call("POST", "/api/plotters", Some(instance.clone())).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "conflict");

    instance["name"] = json!("Renamed");
    let (status, body) = h.call("PUT", "/api/plotters/sim2", Some(instance)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["name"], "Renamed");
    // The respawned worker answers.
    let (status, _) = h
        .call("POST", "/api/plotters/sim2/control", Some(json!({"type": "probe"})))
        .await;
    assert_eq!(status, StatusCode::OK);

    let (status, _) = h.call("DELETE", "/api/plotters/sim2", None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = h.call("GET", "/api/plotters/sim2", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    h.state.shutdown();
}

#[tokio::test]
async fn put_with_same_connection_keeps_probed_status() {
    let h = Harness::new();
    let (status, _) = h
        .call("POST", "/api/plotters/spl450/control", Some(json!({"type": "probe"})))
        .await;
    assert_eq!(status, StatusCode::OK);

    // Same connection and profile, only the name changes: the worker is kept, so the probed status survives.
    let (_, mut instance) = h.call("GET", "/api/plotters/spl450", None).await;
    instance["name"] = json!("Renamed");
    let (status, _) = h.call("PUT", "/api/plotters/spl450", Some(instance.clone())).await;
    assert_eq!(status, StatusCode::OK);
    let (_, st) = h.call("GET", "/api/plotters/spl450/status", None).await;
    assert_eq!(st["identity"], "7475A");
    assert!(st["limits"].is_object(), "limits kept: {st}");
    assert_eq!(st["paperMode"], "a4");

    // A different connection resets it: a new port may be a different device.
    instance["connection"] = json!({"kind": "serial", "port": "/dev/xpen-test-none", "baud": null});
    let (status, _) = h.call("PUT", "/api/plotters/spl450", Some(instance)).await;
    assert_eq!(status, StatusCode::OK);
    let (_, st) = h.call("GET", "/api/plotters/spl450/status", None).await;
    assert!(st["identity"].is_null(), "identity reset: {st}");
    assert!(st["limits"].is_null(), "limits reset: {st}");
    assert!(st["paperMode"].is_null(), "paperMode reset: {st}");
    assert!(st["position"].is_null(), "position reset: {st}");
    h.state.shutdown();
}

#[tokio::test]
async fn ports_endpoint_responds() {
    let h = Harness::new();
    let (status, body) = h.call("GET", "/api/ports", None).await;
    assert!(status == StatusCode::OK || status == StatusCode::INTERNAL_SERVER_ERROR);
    if status == StatusCode::OK {
        assert!(body.is_array());
    }
    h.state.shutdown();
}

#[tokio::test]
async fn accepts_job_larger_than_axum_default_body_limit() {
    let h = Harness::new();
    // ~3 MB of HPGL: above axum's 2 MB default.
    let payload = "PU100,100;".repeat(310_000);
    let (status, job) = h
        .call("POST", "/api/plotters/spl450/jobs", Some(hpgl_job(&payload)))
        .await;
    assert_eq!(status, StatusCode::ACCEPTED, "{job}");
    h.state.shutdown();
}

#[tokio::test]
async fn oversized_body_is_413_payload_too_large() {
    let h = Harness::new();
    let router = print_server::build_router_with_body_limit(h.state.clone(), 1024);
    let payload = "PU100,100;".repeat(500);
    let req = Request::builder()
        .method("POST")
        .uri("/api/plotters/spl450/jobs")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(hpgl_job(&payload).to_string()))
        .unwrap();
    let resp = router.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(body["code"], "payload_too_large");
    h.state.shutdown();
}

async fn status_with_origin(origin: &str) -> StatusCode {
    let h = Harness::new();
    let req = Request::builder()
        .uri("/api/plotters")
        .header(header::ORIGIN, origin)
        .body(Body::empty())
        .unwrap();
    h.router.clone().oneshot(req).await.unwrap().status()
}

#[tokio::test]
async fn foreign_origins_are_refused() {
    for origin in [
        "https://evil.example",
        "http://localhost.evil.example",
        "null",
        "http://192.168.1.5:1420",
    ] {
        assert_eq!(status_with_origin(origin).await, StatusCode::FORBIDDEN, "{origin}");
    }
}

#[tokio::test]
async fn app_and_local_origins_are_allowed() {
    for origin in [
        "tauri://localhost",
        "http://tauri.localhost",
        "http://localhost:1420",
        "http://127.0.0.1:7475",
        "http://[::1]:1420",
    ] {
        assert_eq!(status_with_origin(origin).await, StatusCode::OK, "{origin}");
    }
}
