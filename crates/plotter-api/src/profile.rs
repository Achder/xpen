use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlotterProfile {
    pub id: String,
    pub name: String,
    pub driver: String,
    pub language: String,
    pub units_per_mm: f64,
    pub buffer_size: Option<u32>,
    pub pens: u8,
    pub limits: LimitsSource,
    pub serial: Option<SerialSettings>,
    pub speed: Option<SpeedSpec>,
    /// Measured motion timing, used only for plot-time estimates. Absent: constant speed, no pen timings.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub timing: Option<TimingSpec>,
    pub capabilities: Capabilities,
    pub paper_modes: Vec<PaperMode>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(tag = "source", rename_all = "lowercase")]
pub enum LimitsSource {
    Query,
    Static { rect: Limits },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Limits {
    pub xmin: i32,
    pub ymin: i32,
    pub xmax: i32,
    pub ymax: i32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SerialSettings {
    pub baud: u32,
    pub data_bits: u8,
    pub parity: Parity,
    pub stop_bits: u8,
    pub flow_control: FlowControl,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum Parity {
    None,
    Even,
    Odd,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum FlowControl {
    None,
    Software,
    Hardware,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SpeedSpec {
    pub command: String,
    pub min: f32,
    pub max: f32,
    pub unit: String,
    /// Pen-down speed used when the plotter instance sets none. Without it the plotter runs at its own (max)
    /// speed, which starves the pen on long straight strokes.
    #[serde(default)]
    pub default: Option<f32>,
}

/// How the plotter moves, measured on real jobs. Every move starts and ends at rest: it accelerates at
/// `acceleration_mm_per_s2` up to the plot speed, then brakes at the same rate.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct TimingSpec {
    pub acceleration_mm_per_s2: f64,
    /// Per pen-down after a pen-up.
    pub pen_lift_seconds: f64,
    /// Per pen-select command, including the final return of the pen.
    pub pen_select_seconds: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    pub pen_select: bool,
    pub speed: bool,
    pub force: bool,
    pub dots: bool,
    pub query_position: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PaperMode {
    pub id: String,
    pub name: String,
    pub limits: Limits,
}
