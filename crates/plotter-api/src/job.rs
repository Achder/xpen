use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct NewJob {
    pub name: String,
    pub language: String,
    pub payload: String,
    pub stats: Option<JobStats>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct JobStats {
    pub pen_down_mm: f64,
    pub pen_up_mm: f64,
    pub segments: u32,
    pub estimated_seconds: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub plotter_id: String,
    pub name: String,
    pub language: String,
    pub bytes: u32,
    pub bytes_sent: u32,
    pub stats: Option<JobStats>,
    pub state: JobState,
    pub error: Option<String>,
    pub created_at: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum JobState {
    Queued,
    Sending,
    Drawing,
    Done,
    Failed,
    Cancelled,
}
