use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use plotter_api::{Health, PlotterProfile, SerialPortInfo};
use serialport::SerialPortType;

use crate::error::ApiFailure;
use crate::state::AppState;

pub async fn health() -> Json<Health> {
    Json(Health {
        ok: true,
        version: env!("CARGO_PKG_VERSION").to_string(),
    })
}

pub async fn profiles(State(state): State<AppState>) -> Json<Vec<PlotterProfile>> {
    Json(state.profiles.as_ref().clone())
}

pub async fn ports() -> Result<Json<Vec<SerialPortInfo>>, ApiFailure> {
    let internal = |m: String| ApiFailure::new(StatusCode::INTERNAL_SERVER_ERROR, "ports_unavailable", m);
    let ports = tokio::task::spawn_blocking(serialport::available_ports)
        .await
        .map_err(|e| internal(e.to_string()))?
        .map_err(|e| internal(e.to_string()))?;
    Ok(Json(ports.into_iter().map(describe).collect()))
}

fn describe(p: serialport::SerialPortInfo) -> SerialPortInfo {
    let (kind, description) = match p.port_type {
        SerialPortType::UsbPort(usb) => {
            let description = match (usb.manufacturer, usb.product) {
                (Some(m), Some(p)) => Some(format!("{m} {p}")),
                (m, p) => m.or(p),
            };
            ("usb", description)
        }
        SerialPortType::BluetoothPort => ("bluetooth", None),
        SerialPortType::PciPort => ("pci", None),
        SerialPortType::Unknown => ("unknown", None),
    };
    SerialPortInfo {
        name: p.port_name,
        kind: kind.to_string(),
        description,
    }
}
