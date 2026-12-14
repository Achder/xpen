//! The print server, linked in and run in-process (R1).
use std::net::{Ipv4Addr, SocketAddr};
use std::path::PathBuf;

use print_server::{RunningServer, ServeOptions};
use serde::Serialize;
use tokio::sync::Mutex;

/// The default address; another free port is used if it is taken.
pub const EMBEDDED_ADDR: SocketAddr = SocketAddr::new(std::net::IpAddr::V4(Ipv4Addr::LOCALHOST), 7475);

/// Shared Tauri state: the embedded server, once started.
#[derive(Default)]
pub struct EmbeddedServer(pub Mutex<Option<RunningServer>>);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedInfo {
    pub url: String,
    pub simulate: bool,
}

pub fn embedded_url(addr: SocketAddr) -> String {
    format!("http://{addr}")
}

/// Options from the environment: `XPEN_CONFIG` overrides the config path, `XPEN_SIMULATE=1` simulates plotters.
pub fn options_from_env() -> ServeOptions {
    ServeOptions {
        addr: EMBEDDED_ADDR,
        config_path: std::env::var_os("XPEN_CONFIG")
            .map(PathBuf::from)
            .unwrap_or_else(print_server::default_config_path),
        simulate: std::env::var("XPEN_SIMULATE").is_ok_and(|v| v == "1"),
        fallback_to_ephemeral: true,
    }
}

/// Starts the server unless it is already running; either way returns the running server's info.
pub async fn ensure_started(slot: &EmbeddedServer, opts: ServeOptions) -> Result<EmbeddedInfo, String> {
    let simulate = opts.simulate;
    let mut guard = slot.0.lock().await;
    if let Some(server) = guard.as_ref() {
        return Ok(EmbeddedInfo {
            url: embedded_url(server.addr()),
            simulate,
        });
    }
    let server = print_server::start(opts)
        .await
        .map_err(|e| format!("Could not start the print server: {e}"))?;
    let info = EmbeddedInfo {
        url: embedded_url(server.addr()),
        simulate,
    };
    *guard = Some(server);
    Ok(info)
}

#[tauri::command]
pub async fn start_embedded_server(state: tauri::State<'_, EmbeddedServer>) -> Result<EmbeddedInfo, String> {
    ensure_started(&state, options_from_env()).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_url_formats_the_bound_address() {
        assert_eq!(embedded_url("127.0.0.1:7475".parse().unwrap()), "http://127.0.0.1:7475");
    }

    #[tokio::test]
    async fn ensure_started_is_idempotent() {
        let dir = tempfile::tempdir().unwrap();
        let opts = || ServeOptions {
            addr: "127.0.0.1:0".parse().unwrap(),
            config_path: dir.path().join("print-server.toml"),
            simulate: true,
            fallback_to_ephemeral: true,
        };
        let slot = EmbeddedServer::default();

        let first = ensure_started(&slot, opts()).await.unwrap();
        let second = ensure_started(&slot, opts()).await.unwrap();

        assert!(first.simulate);
        assert_ne!(first.url, "http://127.0.0.1:0");
        assert_eq!(first, second);
        slot.0.lock().await.take().unwrap().stop().await;
    }
}
