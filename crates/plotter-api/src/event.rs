use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{Job, PlotterStatus};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum ServerEvent {
    JobUpdated {
        job: Job,
    },
    Progress {
        plotter_id: String,
        job_id: String,
        bytes_sent: u32,
        bytes_total: u32,
        buffer_free: u32,
    },
    StatusChanged {
        status: PlotterStatus,
    },
}
