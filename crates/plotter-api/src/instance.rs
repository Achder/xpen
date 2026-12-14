use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlotterInstance {
    pub id: String,
    pub name: String,
    pub profile: String,
    pub connection: Connection,
    pub default_speed: Option<f32>,
    #[serde(default)]
    pub pens: Vec<PenSlot>,
    #[serde(default)]
    pub calibrations: Vec<Calibration>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Connection {
    Serial { port: String, baud: Option<u32> },
    Simulated,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PenSlot {
    pub slot: u8,
    pub color: String,
    pub width_mm: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Calibration {
    pub paper_mode: String,
    pub matrix: [f64; 6],
    pub created_at: String,
}
