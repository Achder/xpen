use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use futures_util::StreamExt;
use plotter_core::{ConfigStore, SimulatedOpener};
use print_server::{AppState, build_router};
use serde_json::{Value, json};
use tokio_tungstenite::tungstenite::Message;
use tower::ServiceExt;

#[tokio::test]
async fn ws_streams_job_events() {
    let dir = tempfile::tempdir().unwrap();
    let store = ConfigStore::load_or_seed(dir.path().join("print-server.toml")).unwrap();
    let state = AppState::new(store, Arc::new(SimulatedOpener::new()));
    let router = build_router(state.clone());

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let served = router.clone();
    tokio::spawn(async move { axum::serve(listener, served).await.unwrap() });

    let (mut ws, _) = tokio_tungstenite::connect_async(format!("ws://{addr}/api/events"))
        .await
        .unwrap();

    let body = json!({"name": "t", "language": "hpgl", "payload": "IN;SP1;PU0,0;PD1000,1000;PU;SP0;"});
    let req = Request::builder()
        .method("POST")
        .uri("/api/plotters/spl450/jobs")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let resp = router.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::ACCEPTED);

    let mut states = Vec::new();
    let result = tokio::time::timeout(Duration::from_secs(5), async {
        while let Some(msg) = ws.next().await {
            let Message::Text(text) = msg.unwrap() else { continue };
            let v: Value = serde_json::from_str(&text).unwrap();
            if v["type"] == "jobUpdated" {
                let s = v["job"]["state"].as_str().unwrap().to_string();
                states.push(s.clone());
                if s == "done" {
                    return;
                }
            }
        }
    })
    .await;
    assert!(result.is_ok(), "no done frame; saw {states:?}");
    assert_eq!(states.last().unwrap(), "done");
    tokio::task::spawn_blocking(move || state.shutdown()).await.unwrap();
}
