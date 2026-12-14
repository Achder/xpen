//! Job bookkeeping: validation, the FIFO queue, state transitions and the bounded history.

use plotter_api::{Job, JobState, NewJob};

use crate::error::PlotterError;

/// Finished jobs (done, failed, cancelled) kept in the history.
pub const MAX_FINISHED: usize = 100;

/// Checks a submitted job against the profile language and the printable-ASCII payload rule.
pub fn validate(job: &NewJob, profile_language: &str) -> Result<(), PlotterError> {
    if job.language != profile_language {
        return Err(PlotterError::LanguageMismatch {
            expected: profile_language.to_string(),
            got: job.language.clone(),
        });
    }
    if job.payload.is_empty() {
        return Err(PlotterError::InvalidJob("payload is empty".into()));
    }
    if let Some((i, b)) = job
        .payload
        .bytes()
        .enumerate()
        .find(|(_, b)| !matches!(b, 9 | 10 | 13 | 32..=126))
    {
        return Err(PlotterError::InvalidJob(format!(
            "payload contains a disallowed byte 0x{b:02x} at offset {i} (only printable ASCII, tab, LF and CR)"
        )));
    }
    Ok(())
}

pub fn now() -> String {
    jiff::Timestamp::now().to_string()
}

pub fn is_finished(state: &JobState) -> bool {
    matches!(state, JobState::Done | JobState::Failed | JobState::Cancelled)
}

fn is_running(state: &JobState) -> bool {
    matches!(state, JobState::Sending | JobState::Drawing)
}

struct Entry {
    job: Job,
    /// Released once the job starts (the worker owns it then) or is cancelled while queued.
    payload: Vec<u8>,
}

/// Jobs of one plotter, oldest first. Queued jobs run in submission order.
#[derive(Default)]
pub struct JobBook {
    entries: Vec<Entry>,
}

impl JobBook {
    pub fn new() -> Self {
        Self::default()
    }

    /// Validated `NewJob` → `Queued` job, appended to the queue. Returns the stored job.
    pub fn push(&mut self, plotter_id: &str, new: NewJob) -> Job {
        let job = Job {
            id: uuid::Uuid::now_v7().to_string(),
            plotter_id: plotter_id.to_string(),
            name: new.name,
            language: new.language,
            bytes: u32::try_from(new.payload.len()).unwrap_or(u32::MAX),
            bytes_sent: 0,
            stats: new.stats,
            state: JobState::Queued,
            error: None,
            created_at: now(),
            started_at: None,
            finished_at: None,
        };
        self.entries.push(Entry {
            job: job.clone(),
            payload: new.payload.into_bytes(),
        });
        job
    }

    /// Newest first.
    pub fn list(&self) -> Vec<Job> {
        self.entries.iter().rev().map(|e| e.job.clone()).collect()
    }

    pub fn get(&self, id: &str) -> Option<&Job> {
        self.entries.iter().find(|e| e.job.id == id).map(|e| &e.job)
    }

    fn get_mut(&mut self, id: &str) -> Option<&mut Job> {
        self.entries.iter_mut().find(|e| e.job.id == id).map(|e| &mut e.job)
    }

    /// The job currently `Sending` or `Drawing`, if any.
    pub fn running(&self) -> Option<&Job> {
        self.entries.iter().map(|e| &e.job).find(|j| is_running(&j.state))
    }

    pub fn queued_count(&self) -> usize {
        self.entries.iter().filter(|e| e.job.state == JobState::Queued).count()
    }

    /// Moves the oldest queued job to `Sending` and hands out its payload.
    pub fn start_next(&mut self) -> Option<(Job, Vec<u8>)> {
        let entry = self.entries.iter_mut().find(|e| e.job.state == JobState::Queued)?;
        entry.job.state = JobState::Sending;
        entry.job.started_at = Some(now());
        Some((entry.job.clone(), std::mem::take(&mut entry.payload)))
    }

    pub fn set_bytes_sent(&mut self, id: &str, bytes_sent: u32) {
        if let Some(job) = self.get_mut(id) {
            job.bytes_sent = bytes_sent;
        }
    }

    /// Moves a job to `state` (setting `finished_at`/`error` for terminal states) and prunes the history.
    /// Returns the updated job, or `None` if it is unknown or already finished.
    pub fn transition(&mut self, id: &str, state: JobState, error: Option<String>) -> Option<Job> {
        let entry = self.entries.iter_mut().find(|e| e.job.id == id)?;
        if is_finished(&entry.job.state) {
            return None;
        }
        if state == JobState::Done {
            entry.job.bytes_sent = entry.job.bytes;
        }
        if is_finished(&state) {
            entry.job.finished_at = Some(now());
            entry.job.error = error;
            entry.payload = Vec::new();
        }
        entry.job.state = state;
        let job = entry.job.clone();
        self.prune();
        Some(job)
    }

    /// Ids of all queued jobs, oldest first.
    pub fn queued_ids(&self) -> Vec<String> {
        self.entries
            .iter()
            .filter(|e| e.job.state == JobState::Queued)
            .map(|e| e.job.id.clone())
            .collect()
    }

    /// Drops the oldest finished jobs beyond `MAX_FINISHED`; queued and running jobs are always kept.
    fn prune(&mut self) {
        let mut excess = self
            .entries
            .iter()
            .filter(|e| is_finished(&e.job.state))
            .count()
            .saturating_sub(MAX_FINISHED);
        if excess == 0 {
            return;
        }
        self.entries.retain(|e| {
            if excess > 0 && is_finished(&e.job.state) {
                excess -= 1;
                false
            } else {
                true
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nj(payload: &str) -> NewJob {
        NewJob {
            name: "n".into(),
            language: "hpgl".into(),
            payload: payload.into(),
            stats: None,
        }
    }

    #[test]
    fn validate_rules() {
        assert!(validate(&nj("IN;\t\r\nPU0,0;~ "), "hpgl").is_ok());
        assert!(matches!(validate(&nj(""), "hpgl"), Err(PlotterError::InvalidJob(_))));
        assert!(matches!(
            validate(&nj("a\x7f"), "hpgl"),
            Err(PlotterError::InvalidJob(_))
        ));
        assert!(matches!(
            validate(&nj("a\x00"), "hpgl"),
            Err(PlotterError::InvalidJob(_))
        ));
        assert!(matches!(validate(&nj("ü"), "hpgl"), Err(PlotterError::InvalidJob(_))));
        assert!(matches!(
            validate(&nj("IN;"), "gcode"),
            Err(PlotterError::LanguageMismatch { .. })
        ));
    }

    #[test]
    fn fifo_and_transitions() {
        let mut b = JobBook::new();
        let a = b.push("p", nj("IN;"));
        let c = b.push("p", nj("PU1,1;"));
        assert_eq!(a.bytes, 3);
        assert_eq!(b.queued_count(), 2);
        assert_eq!(b.list()[0].id, c.id);
        let (started, payload) = b.start_next().unwrap();
        assert_eq!(started.id, a.id);
        assert_eq!(started.state, JobState::Sending);
        assert!(started.started_at.is_some());
        assert_eq!(payload, b"IN;");
        assert_eq!(b.running().unwrap().id, a.id);
        b.set_bytes_sent(&a.id, 2);
        assert_eq!(b.get(&a.id).unwrap().bytes_sent, 2);
        let done = b.transition(&a.id, JobState::Done, None).unwrap();
        assert_eq!(done.bytes_sent, 3);
        assert!(done.finished_at.is_some());
        assert!(b.transition(&a.id, JobState::Failed, Some("x".into())).is_none());
        assert!(b.running().is_none());
        assert_eq!(b.queued_ids(), vec![c.id.clone()]);
        let failed = b.transition(&c.id, JobState::Failed, Some("boom".into())).unwrap();
        assert_eq!(failed.error.as_deref(), Some("boom"));
        assert!(b.start_next().is_none());
    }

    #[test]
    fn history_keeps_newest_finished_and_all_unfinished() {
        let mut b = JobBook::new();
        let queued = b.push("p", nj("IN;"));
        let mut finished = Vec::new();
        for _ in 0..MAX_FINISHED + 5 {
            let j = b.push("p", nj("IN;"));
            b.transition(&j.id, JobState::Cancelled, None).unwrap();
            finished.push(j.id);
        }
        let list = b.list();
        assert_eq!(list.len(), MAX_FINISHED + 1);
        assert!(b.get(&queued.id).is_some());
        assert!(b.get(&finished[4]).is_none());
        assert!(b.get(&finished[5]).is_some());
        assert_eq!(list[0].id, *finished.last().unwrap());
    }
}
