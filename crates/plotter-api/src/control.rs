use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Limits, Position};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum ControlRequest {
    Probe,
    MoveTo { x: i32, y: i32 },
    MoveBy { dx: i32, dy: i32 },
    Pen { down: bool },
    Home,
    Query { command: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum ControlResponse {
    Probed {
        identity: String,
        limits: Limits,
        paper_mode: Option<String>,
    },
    Moved {
        position: Position,
    },
    Ok,
    Reply {
        reply: String,
    },
}
