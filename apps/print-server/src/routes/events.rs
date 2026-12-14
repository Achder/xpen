use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::response::Response;
use tokio::sync::broadcast::error::RecvError;

use crate::state::AppState;

/// `GET /api/events`: streams every `ServerEvent` as a JSON text frame.
pub async fn ws(State(state): State<AppState>, upgrade: WebSocketUpgrade) -> Response {
    let events = state.events.subscribe();
    let closing = state.closing.subscribe();
    upgrade.on_upgrade(move |socket| stream(socket, events, closing))
}

async fn stream(
    mut socket: WebSocket,
    mut events: tokio::sync::broadcast::Receiver<plotter_api::ServerEvent>,
    mut closing: tokio::sync::watch::Receiver<bool>,
) {
    loop {
        tokio::select! {
            event = events.recv() => match event {
                Ok(event) => {
                    let Ok(text) = serde_json::to_string(&event) else { continue };
                    if socket.send(Message::text(text)).await.is_err() {
                        break;
                    }
                }
                // Missed events: close so the client reconnects and refetches state via REST.
                Err(RecvError::Lagged(missed)) => {
                    tracing::warn!(missed, "websocket client lagged; closing so it can resync");
                    let _ = socket.send(Message::Close(None)).await;
                    break;
                }
                Err(RecvError::Closed) => break,
            },
            incoming = socket.recv() => match incoming {
                None | Some(Err(_)) | Some(Ok(Message::Close(_))) => break,
                Some(Ok(_)) => {}
            },
            _ = async { let _ = closing.wait_for(|c| *c).await; } => {
                let _ = socket.send(Message::Close(None)).await;
                break;
            }
        }
    }
}
