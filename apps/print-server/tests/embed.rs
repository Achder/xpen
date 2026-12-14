use std::net::SocketAddr;
use std::time::Duration;

use plotter_api::NewJob;
use print_server::serve::{ServeOptions, StartError, start};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

fn opts(dir: &tempfile::TempDir, addr: SocketAddr, fallback: bool) -> ServeOptions {
    ServeOptions {
        addr,
        config_path: dir.path().join("cfg").join("print-server.toml"),
        simulate: true,
        fallback_to_ephemeral: fallback,
    }
}

fn loopback() -> SocketAddr {
    "127.0.0.1:0".parse().unwrap()
}

async fn get_health(addr: SocketAddr) -> String {
    let mut s = TcpStream::connect(addr).await.unwrap();
    s.write_all(b"GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
        .await
        .unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).await.unwrap();
    out
}

#[tokio::test]
async fn start_serves_health_and_stops() {
    let dir = tempfile::tempdir().unwrap();
    let server = start(opts(&dir, loopback(), false)).await.unwrap();
    let addr = server.addr();
    let resp = get_health(addr).await;
    assert!(resp.starts_with("HTTP/1.1 200"), "{resp}");
    assert!(resp.contains("\"ok\":true"), "{resp}");
    tokio::time::timeout(Duration::from_secs(5), server.stop())
        .await
        .unwrap();
    assert!(TcpStream::connect(addr).await.is_err());
}

#[tokio::test]
async fn falls_back_to_ephemeral_port_when_taken() {
    let dir = tempfile::tempdir().unwrap();
    let held = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let taken = held.local_addr().unwrap();
    match start(opts(&dir, taken, false)).await {
        Err(StartError::Bind { .. }) => {}
        other => panic!("expected bind error, got ok={}", other.is_ok()),
    }
    let server = start(opts(&dir, taken, true)).await.unwrap();
    assert_ne!(server.addr().port(), taken.port());
    assert!(get_health(server.addr()).await.starts_with("HTTP/1.1 200"));
    server.stop().await;
}

#[tokio::test]
async fn has_active_jobs_reflects_a_running_job() {
    let dir = tempfile::tempdir().unwrap();
    let server = start(opts(&dir, loopback(), false)).await.unwrap();
    assert!(!server.has_active_jobs());
    let id = server.state().config.lock().unwrap().config().plotters[0].id.clone();
    let payload = format!("IN;{}", "PU0,0;PD4000,4000;".repeat(500));
    server
        .state()
        .plotter(&id)
        .unwrap()
        .submit(NewJob {
            name: "t".into(),
            language: "hpgl".into(),
            payload,
            stats: None,
        })
        .unwrap();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
    while !server.has_active_jobs() {
        assert!(tokio::time::Instant::now() < deadline, "never became active");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    tokio::time::timeout(Duration::from_secs(10), server.stop())
        .await
        .unwrap();
}
