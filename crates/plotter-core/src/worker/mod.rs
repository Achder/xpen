//! Per-plotter worker: one thread per configured instance that exclusively owns the driver (and so the
//! port), runs the FIFO job queue, executes jog/probe controls and publishes `ServerEvent`s.
//!
//! The HTTP layer talks to it through `PlotterHandle`. Job bookkeeping and the cached status live in
//! shared state, so `jobs()`, `status()`, `is_busy()` and `cancel()` never wait for the thread.

pub mod jobs;

use std::sync::mpsc::{self, RecvTimeoutError, TryRecvError};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::JoinHandle;
use std::time::Duration;

use plotter_api::{
    ControlRequest, ControlResponse, Job, JobState, NewJob, PlotterInstance, PlotterProfile, PlotterStatus, Position,
    ServerEvent,
};
use tokio::sync::{broadcast, oneshot};

use crate::clock::{CancelToken, Clock};
use crate::drivers::{DriverRegistry, PlotterDriver, Progress};
use crate::error::PlotterError;
use crate::opener::TransportOpener;
use crate::profiles::detect_paper_mode;
use jobs::JobBook;

/// How long the thread waits for a command before re-checking the queue and the idle timer.
const POLL: Duration = Duration::from_millis(50);
/// Minimum spacing of `Progress` events (the 100 % event is always sent).
const PROGRESS_INTERVAL: Duration = Duration::from_millis(250);

/// Everything a worker needs from the outside world.
#[derive(Clone)]
pub struct WorkerDeps {
    pub opener: Arc<dyn TransportOpener>,
    pub registry: Arc<DriverRegistry>,
    pub clock: Arc<dyn Clock>,
    pub events: broadcast::Sender<ServerEvent>,
    /// Close the port after this long without job or control activity (5 s in the server).
    pub idle_close: Duration,
}

type ControlReply = oneshot::Sender<Result<ControlResponse, PlotterError>>;

enum Command {
    Control(ControlRequest, ControlReply),
    /// A job was submitted or the worker should stop; re-check shared state now.
    Wake,
}

struct State {
    book: JobBook,
    /// Cancel token of the running job.
    running_cancel: Option<CancelToken>,
    /// Cached status; `active_job` and `queued` are filled in from `book` on read.
    status: PlotterStatus,
    /// Controls accepted but not yet answered.
    controls_pending: usize,
    stopping: bool,
}

impl State {
    fn snapshot(&self) -> PlotterStatus {
        PlotterStatus {
            active_job: self.book.running().map(|j| j.id.clone()),
            queued: u32::try_from(self.book.queued_count()).unwrap_or(u32::MAX),
            ..self.status.clone()
        }
    }
}

struct Shared {
    events: broadcast::Sender<ServerEvent>,
    state: Mutex<State>,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    // Events are sent while the state lock is held so their order matches the order of state changes.
    fn emit(&self, event: ServerEvent) {
        // No subscribers is fine.
        let _ = self.events.send(event);
    }

    fn emit_job(&self, job: &Job) {
        self.emit(ServerEvent::JobUpdated { job: job.clone() });
    }

    fn emit_status(&self, st: &State) {
        self.emit(ServerEvent::StatusChanged { status: st.snapshot() });
    }

    fn update_status(&self, f: impl FnOnce(&mut PlotterStatus)) {
        let mut st = self.lock();
        f(&mut st.status);
        self.emit_status(&st);
    }
}

fn worker_stopped() -> PlotterError {
    PlotterError::Io(std::io::Error::other("plotter worker has stopped"))
}

/// Handle to one plotter's worker thread.
pub struct PlotterHandle {
    id: String,
    language: String,
    shared: Arc<Shared>,
    cmd_tx: mpsc::Sender<Command>,
    thread: Option<JoinHandle<()>>,
}

impl PlotterHandle {
    pub fn spawn(instance: PlotterInstance, profile: PlotterProfile, deps: WorkerDeps) -> Self {
        let id = instance.id.clone();
        let language = profile.language.clone();
        let shared = Arc::new(Shared {
            events: deps.events.clone(),
            state: Mutex::new(State {
                book: JobBook::new(),
                running_cancel: None,
                status: PlotterStatus {
                    plotter_id: id.clone(),
                    port_open: false,
                    identity: None,
                    limits: None,
                    paper_mode: None,
                    position: None,
                    active_job: None,
                    queued: 0,
                    last_error: None,
                },
                controls_pending: 0,
                stopping: false,
            }),
        });
        let (cmd_tx, rx) = mpsc::channel();
        let worker = Worker {
            last_activity: deps.clock.now(),
            instance,
            profile,
            deps,
            shared: shared.clone(),
            rx,
            driver: None,
        };
        let thread = std::thread::Builder::new()
            .name(format!("plotter-{id}"))
            .spawn(move || worker.run())
            .expect("failed to spawn plotter worker thread");
        Self {
            id,
            language,
            shared,
            cmd_tx,
            thread: Some(thread),
        }
    }

    pub fn id(&self) -> &str {
        &self.id
    }

    /// Validates and queues a job; returns it in state `Queued`.
    pub fn submit(&self, job: NewJob) -> Result<Job, PlotterError> {
        jobs::validate(&job, &self.language)?;
        let job = {
            let mut st = self.shared.lock();
            let job = st.book.push(&self.id, job);
            self.shared.emit_job(&job);
            job
        };
        let _ = self.cmd_tx.send(Command::Wake);
        Ok(job)
    }

    /// Newest first: all queued/running jobs plus the newest finished ones.
    pub fn jobs(&self) -> Vec<Job> {
        self.shared.lock().book.list()
    }

    /// A queued job is cancelled at once; a running job is signalled and becomes `Cancelled` once the
    /// worker has aborted the plotter. A finished job is returned unchanged.
    pub fn cancel(&self, job_id: &str) -> Result<Job, PlotterError> {
        let mut st = self.shared.lock();
        let job = st
            .book
            .get(job_id)
            .cloned()
            .ok_or_else(|| PlotterError::NotFound(format!("job {job_id}")))?;
        match job.state {
            JobState::Queued => {
                let job = st
                    .book
                    .transition(job_id, JobState::Cancelled, None)
                    .expect("queued job can be cancelled");
                self.shared.emit_job(&job);
                Ok(job)
            }
            JobState::Sending | JobState::Drawing => {
                if let Some(token) = &st.running_cancel {
                    token.cancel();
                }
                Ok(job)
            }
            JobState::Done | JobState::Failed | JobState::Cancelled => Ok(job),
        }
    }

    /// Runs a jog/probe/query command on the worker thread. `Busy` while a job is running.
    pub async fn control(&self, req: ControlRequest) -> Result<ControlResponse, PlotterError> {
        let (tx, rx) = oneshot::channel();
        {
            // Sent under the lock: the worker drains commands under the same lock before starting a
            // job, so an accepted control always runs before any job that starts after this check.
            let mut st = self.shared.lock();
            if st.book.running().is_some() {
                return Err(PlotterError::Busy);
            }
            self.cmd_tx
                .send(Command::Control(req, tx))
                .map_err(|_| worker_stopped())?;
            st.controls_pending += 1;
        }
        rx.await.map_err(|_| worker_stopped())?
    }

    pub fn status(&self) -> PlotterStatus {
        self.shared.lock().snapshot()
    }

    /// True while a job is running or queued, or a control is executing.
    pub fn is_busy(&self) -> bool {
        let st = self.shared.lock();
        st.book.running().is_some() || st.book.queued_count() > 0 || st.controls_pending > 0
    }

    /// Stops the worker: a running job is cancelled (the plotter is aborted), queued jobs are cancelled,
    /// the port is closed and the thread joined.
    pub fn shutdown(mut self) {
        self.signal_stop();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }

    fn signal_stop(&self) {
        {
            let mut st = self.shared.lock();
            st.stopping = true;
            if let Some(token) = &st.running_cancel {
                token.cancel();
            }
        }
        let _ = self.cmd_tx.send(Command::Wake);
    }
}

impl Drop for PlotterHandle {
    /// Dropping without `shutdown` stops the worker the same way but does not wait for it.
    fn drop(&mut self) {
        self.signal_stop();
    }
}

enum Next {
    Command(Command),
    /// Id, payload and cancel token of a job that has just moved to `Sending`.
    Job(String, Vec<u8>, CancelToken),
    Idle,
    Stop,
}

/// State owned by the worker thread.
struct Worker {
    instance: PlotterInstance,
    profile: PlotterProfile,
    deps: WorkerDeps,
    shared: Arc<Shared>,
    rx: mpsc::Receiver<Command>,
    /// Present while the port is open.
    driver: Option<Box<dyn PlotterDriver>>,
    last_activity: Duration,
}

impl Worker {
    fn run(mut self) {
        'outer: loop {
            match self.rx.recv_timeout(POLL) {
                Ok(cmd) => self.handle(cmd),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
            loop {
                match self.next() {
                    Next::Command(cmd) => self.handle(cmd),
                    Next::Job(id, payload, token) => self.run_job(id, payload, token),
                    Next::Idle => break,
                    Next::Stop => break 'outer,
                }
            }
            self.close_if_idle();
        }
        self.stop();
    }

    /// Pending commands first (so accepted controls never wait behind a job), then the next queued job.
    fn next(&mut self) -> Next {
        let mut st = self.shared.lock();
        if st.stopping {
            return Next::Stop;
        }
        match self.rx.try_recv() {
            Ok(cmd) => return Next::Command(cmd),
            Err(TryRecvError::Disconnected) => return Next::Stop,
            Err(TryRecvError::Empty) => {}
        }
        match st.book.start_next() {
            Some((job, payload)) => {
                let token = CancelToken::new();
                st.running_cancel = Some(token.clone());
                self.shared.emit_job(&job);
                self.shared.emit_status(&st);
                Next::Job(job.id, payload, token)
            }
            None => Next::Idle,
        }
    }

    fn handle(&mut self, cmd: Command) {
        match cmd {
            Command::Wake => {}
            Command::Control(req, reply) => {
                self.touch();
                let result = self.control(req);
                self.touch();
                {
                    let mut st = self.shared.lock();
                    st.controls_pending = st.controls_pending.saturating_sub(1);
                }
                // The caller may have gone away; nothing to do then.
                let _ = reply.send(result);
            }
        }
    }

    fn touch(&mut self) {
        self.last_activity = self.deps.clock.now();
    }

    fn close_if_idle(&mut self) {
        if self.driver.is_some() && self.deps.clock.now().saturating_sub(self.last_activity) >= self.deps.idle_close {
            self.driver = None;
            tracing::info!(plotter = %self.instance.id, "port closed (idle)");
            self.shared.update_status(|s| s.port_open = false);
        }
    }

    /// The open driver, or a freshly opened one. The caller puts it back into `self.driver` when the
    /// device is still usable, or drops it (closing the port) after an error.
    fn take_driver(&mut self) -> Result<Box<dyn PlotterDriver>, PlotterError> {
        if let Some(driver) = self.driver.take() {
            return Ok(driver);
        }
        let factory = self
            .deps
            .registry
            .get(&self.profile.driver)
            .ok_or_else(|| PlotterError::Config(format!("no driver registered for {:?}", self.profile.driver)))?;
        let transport = self.deps.opener.open(&self.instance, &self.profile)?;
        let driver = factory(transport, self.deps.clock.clone(), &self.profile);
        tracing::info!(plotter = %self.instance.id, "port opened");
        self.shared.update_status(|s| s.port_open = true);
        Ok(driver)
    }

    /// Records a device error; the driver has already been dropped, so the port is closed.
    fn device_error(&self, err: &PlotterError) {
        let message = err.to_string();
        tracing::warn!(plotter = %self.instance.id, error = %message, "device error; port closed");
        self.shared.update_status(|s| {
            s.port_open = false;
            s.last_error = Some(message);
        });
    }

    fn set_state(&self, id: &str, state: JobState) {
        if state == JobState::Drawing {
            tracing::info!(plotter = %self.instance.id, job = %id, "job drawing");
        }
        let st = &mut *self.shared.lock();
        if let Some(job) = st.book.transition(id, state, None) {
            self.shared.emit_job(&job);
        }
    }

    fn finish(&self, id: &str, state: JobState, error: Option<String>) {
        let st = &mut *self.shared.lock();
        st.running_cancel = None;
        if let Some(job) = st.book.transition(id, state, error) {
            self.shared.emit_job(&job);
        }
        self.shared.emit_status(st);
    }

    fn run_job(&mut self, id: String, payload: Vec<u8>, token: CancelToken) {
        self.touch();
        tracing::info!(plotter = %self.instance.id, job = %id, bytes = payload.len(), "job started");
        let mut driver = match self.take_driver() {
            Ok(driver) => driver,
            Err(e) => {
                tracing::info!(plotter = %self.instance.id, job = %id, error = %e, "job failed");
                self.device_error(&e);
                self.finish(&id, JobState::Failed, Some(e.to_string()));
                return;
            }
        };

        let shared = self.shared.clone();
        let clock = self.deps.clock.clone();
        let plotter_id = self.instance.id.clone();
        let mut last_emit: Option<Duration> = None;
        let mut on_progress = |p: Progress| {
            let bytes_sent = u32::try_from(p.bytes_sent).unwrap_or(u32::MAX);
            let bytes_total = u32::try_from(p.bytes_total).unwrap_or(u32::MAX);
            let now = clock.now();
            let due = last_emit.is_none_or(|t| now.saturating_sub(t) >= PROGRESS_INTERVAL);
            let mut st = shared.lock();
            st.book.set_bytes_sent(&id, bytes_sent);
            if due || p.bytes_sent >= p.bytes_total {
                last_emit = Some(now);
                shared.emit(ServerEvent::Progress {
                    plotter_id: plotter_id.clone(),
                    job_id: id.clone(),
                    bytes_sent,
                    bytes_total,
                    buffer_free: p.buffer_free,
                });
            }
        };
        let result = driver.send_job(&payload, &token, &mut on_progress).and_then(|()| {
            self.set_state(&id, JobState::Drawing);
            driver.wait_done(&token)
        });

        match result {
            Ok(position) => {
                self.driver = Some(driver);
                self.shared.update_status(|s| s.position = Some(position));
                tracing::info!(plotter = %self.instance.id, job = %id, "job done");
                self.finish(&id, JobState::Done, None);
            }
            Err(PlotterError::Cancelled) => {
                match driver.abort() {
                    Ok(()) => self.driver = Some(driver),
                    Err(e) => {
                        drop(driver);
                        tracing::warn!(plotter = %self.instance.id, job = %id, error = %e, "abort failed");
                        self.device_error(&e);
                    }
                }
                tracing::info!(plotter = %self.instance.id, job = %id, "job cancelled");
                self.finish(&id, JobState::Cancelled, None);
            }
            Err(e) => {
                // Best effort: the plotter may still hold up to a buffer's worth of moves and would keep
                // drawing them blind after the port closes. If the line is dead this fails too; log and go on.
                if let Err(abort_err) = driver.abort() {
                    tracing::warn!(plotter = %self.instance.id, job = %id, error = %abort_err, "abort after failure failed");
                }
                drop(driver);
                tracing::info!(plotter = %self.instance.id, job = %id, error = %e, "job failed");
                self.device_error(&e);
                self.finish(&id, JobState::Failed, Some(e.to_string()));
            }
        }
        self.touch();
    }

    fn control(&mut self, req: ControlRequest) -> Result<ControlResponse, PlotterError> {
        let mut driver = match self.take_driver() {
            Ok(driver) => driver,
            Err(e) => {
                self.device_error(&e);
                return Err(e);
            }
        };
        let result = self.exec_control(&mut *driver, req);
        match &result {
            Ok(_) => self.driver = Some(driver),
            Err(e) => {
                drop(driver);
                self.device_error(e);
            }
        }
        result
    }

    fn exec_control(
        &self,
        driver: &mut dyn PlotterDriver,
        req: ControlRequest,
    ) -> Result<ControlResponse, PlotterError> {
        match req {
            ControlRequest::Probe => {
                let identity = driver.identify()?;
                let limits = driver.limits()?;
                let paper_mode = detect_paper_mode(&self.profile, &limits).map(|m| m.id.clone());
                self.shared.update_status(|s| {
                    s.identity = Some(identity.clone());
                    s.limits = Some(limits.clone());
                    s.paper_mode = paper_mode.clone();
                });
                Ok(ControlResponse::Probed {
                    identity,
                    limits,
                    paper_mode,
                })
            }
            ControlRequest::MoveTo { x, y } => {
                driver.move_to(x, y)?;
                self.moved(driver)
            }
            ControlRequest::MoveBy { dx, dy } => {
                let p = driver.position()?;
                driver.move_to(p.x.saturating_add(dx), p.y.saturating_add(dy))?;
                self.moved(driver)
            }
            ControlRequest::Pen { down } => {
                driver.pen(down)?;
                self.shared.update_status(|s| {
                    if let Some(p) = &mut s.position {
                        p.pen_down = down;
                    }
                });
                Ok(ControlResponse::Ok)
            }
            ControlRequest::Home => {
                let cached = self.shared.lock().status.limits.clone();
                let limits = match cached {
                    Some(limits) => limits,
                    None => {
                        let limits = driver.limits()?;
                        self.shared.update_status(|s| s.limits = Some(limits.clone()));
                        limits
                    }
                };
                // `move_to` is a pen-up move.
                driver.move_to(limits.xmin, limits.ymin)?;
                self.moved(driver)
            }
            ControlRequest::Query { command } => Ok(ControlResponse::Reply {
                reply: driver.raw_query(&command)?,
            }),
        }
    }

    fn moved(&self, driver: &mut dyn PlotterDriver) -> Result<ControlResponse, PlotterError> {
        let position: Position = driver.position()?;
        self.shared.update_status(|s| s.position = Some(position.clone()));
        Ok(ControlResponse::Moved { position })
    }

    /// Closes the port and cancels everything still queued.
    fn stop(&mut self) {
        let was_open = self.driver.take().is_some();
        if was_open {
            tracing::info!(plotter = %self.instance.id, "port closed (worker stopped)");
        }
        let st = &mut *self.shared.lock();
        st.running_cancel = None;
        for id in st.book.queued_ids() {
            if let Some(job) = st.book.transition(&id, JobState::Cancelled, None) {
                self.shared.emit_job(&job);
            }
        }
        if was_open || st.status.port_open {
            st.status.port_open = false;
            self.shared.emit_status(st);
        }
    }
}
