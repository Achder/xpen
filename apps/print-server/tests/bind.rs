use print_server::serve::{ServeOptions, start};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

#[tokio::test]
async fn serves_on_all_interfaces() {
    let dir = tempfile::tempdir().unwrap();
    let server = start(ServeOptions {
        addr: "0.0.0.0:0".parse().unwrap(),
        config_path: dir.path().join("print-server.toml"),
        simulate: true,
        fallback_to_ephemeral: false,
    })
    .await
    .unwrap();

    let mut s = TcpStream::connect(("127.0.0.1", server.addr().port())).await.unwrap();
    s.write_all(b"GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
        .await
        .unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).await.unwrap();
    assert!(out.starts_with("HTTP/1.1 200"), "{out}");
    assert!(out.contains("\"ok\":true"), "{out}");
    server.stop().await;
}
