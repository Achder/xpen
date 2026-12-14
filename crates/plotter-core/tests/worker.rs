use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use plotter_api::{
    Connection, ControlRequest, ControlResponse, Job, JobState, NewJob, PlotterInstance, PlotterProfile, Position,
    ServerEvent,
};
use plotter_core::PlotterError;
use plotter_core::clock::SystemClock;
use plotter_core::drivers::DriverRegistry;
use plotter_core::opener::TransportOpener;
use plotter_core::profiles::{builtin_profiles, find_profile};
use plotter_core::sim::{SimOptions, SimulatedHpglPlotter};
use plotter_core::transport::Transport;
use plotter_core::worker::{PlotterHandle, WorkerDeps};
use tokio::sync::broadcast;

const FAST: f64 = 1e6;
const SLOW: f64 = 50.0;

/// Opener that builds a fresh simulator per `open`, with knobs for first-open failures.
struct TestOpener {
    opts: SimOptions,
    /// Options for the first open only (later opens use `opts`).
    first_opts: Option<SimOptions>,
    fail_first_open: bool,
    opens: AtomicUsize,
    sims: Mutex<Vec<SimulatedHpglPlotter>>,
}

impl TestOpener {
    fn new(drain_bytes_per_sec: f64) -> Self {
        Self {
            opts: SimOptions {
                drain_bytes_per_sec,
                ..SimOptions::default()
            },
            first_opts: None,
            fail_first_open: false,
            opens: AtomicUsize::new(0),
            sims: Mutex::new(Vec::new()),
        }
    }

    fn opens(&self) -> usize {
        self.opens.load(Ordering::SeqCst)
    }

    fn sims(&self) -> Vec<SimulatedHpglPlotter> {
        self.sims.lock().unwrap().clone()
    }
}

impl TransportOpener for TestOpener {
    fn open(&self, _instance: &PlotterInstance, _profile: &PlotterProfile) -> Result<Box<dyn Transport>, PlotterError> {
        let n = self.opens.fetch_add(1, Ordering::SeqCst);
        if n == 0 && self.fail_first_open {
            return Err(PlotterError::OpenFailed {
                port: "/dev/test".into(),
                reason: "port is busy".into(),
            });
        }
        let opts = match (&self.first_opts, n) {
            (Some(first), 0) => first.clone(),
            _ => self.opts.clone(),
        };
        let sim = SimulatedHpglPlotter::new(opts, Arc::new(SystemClock::new()));
        self.sims.lock().unwrap().push(sim.clone());
        Ok(Box::new(sim))
    }
}

struct Fixture {
    handle: PlotterHandle,
    opener: Arc<TestOpener>,
    events: broadcast::Receiver<ServerEvent>,
}

fn profile() -> PlotterProfile {
    let profiles = builtin_profiles();
    find_profile(&profiles, "sekonic-spl450").unwrap().clone()
}

fn instance() -> PlotterInstance {
    PlotterInstance {
        id: "p1".into(),
        name: "Test plotter".into(),
        profile: "sekonic-spl450".into(),
        connection: Connection::Simulated,
        default_speed: None,
        pens: vec![],
        calibrations: vec![],
    }
}

fn spawn_with_idle(opener: TestOpener, idle_close: Duration) -> Fixture {
    let opener = Arc::new(opener);
    let (tx, rx) = broadcast::channel(4096);
    let deps = WorkerDeps {
        opener: opener.clone(),
        registry: Arc::new(DriverRegistry::with_builtin()),
        clock: Arc::new(SystemClock::new()),
        events: tx,
        idle_close,
    };
    let handle = PlotterHandle::spawn(instance(), profile(), deps);
    Fixture {
        handle,
        opener,
        events: rx,
    }
}

fn spawn(opener: TestOpener) -> Fixture {
    spawn_with_idle(opener, Duration::from_secs(5))
}

fn new_job(name: &str, payload: &str) -> NewJob {
    NewJob {
        name: name.into(),
        language: "hpgl".into(),
        payload: payload.into(),
        stats: None,
    }
}

/// HPGL payload of roughly `len` bytes made of complete `PU` commands.
fn payload(len: usize) -> String {
    let mut s = String::from("IN;");
    let mut i = 0;
    while s.len() + 12 <= len {
        s.push_str(&format!("PU{},{};", i % 1000, i % 700));
        i += 1;
    }
    s
}

/// Polls `cond` every 10 ms for up to 5 s.
fn wait_until(what: &str, mut cond: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while Instant::now() < deadline {
        if cond() {
            return;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    panic!("timed out waiting for {what}");
}

fn job(handle: &PlotterHandle, id: &str) -> Job {
    handle.jobs().into_iter().find(|j| j.id == id).expect("job listed")
}

fn wait_state(handle: &PlotterHandle, id: &str, pred: impl Fn(&JobState) -> bool) -> Job {
    wait_until(&format!("job {id} state"), || pred(&job(handle, id).state));
    job(handle, id)
}

fn is_running(s: &JobState) -> bool {
    matches!(s, JobState::Sending | JobState::Drawing)
}

fn drain_events(rx: &mut broadcast::Receiver<ServerEvent>) -> Vec<ServerEvent> {
    let mut out = Vec::new();
    while let Ok(e) = rx.try_recv() {
        out.push(e);
    }
    out
}

#[test]
fn job_runs_to_done_and_emits_events() {
    let mut f = spawn(TestOpener::new(FAST));
    let data = payload(3000);
    let queued = f.handle.submit(new_job("a", &data)).unwrap();
    assert_eq!(queued.state, JobState::Queued);
    assert_eq!(queued.bytes as usize, data.len());
    assert_eq!(queued.plotter_id, "p1");
    assert!(!queued.created_at.is_empty());

    let done = wait_state(&f.handle, &queued.id, |s| *s == JobState::Done);
    assert_eq!(done.bytes_sent, done.bytes);
    assert!(done.started_at.is_some() && done.finished_at.is_some());
    assert!(done.error.is_none());

    let events = drain_events(&mut f.events);
    let states: Vec<JobState> = events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::JobUpdated { job } if job.id == queued.id => Some(job.state.clone()),
            _ => None,
        })
        .collect();
    assert_eq!(
        states,
        vec![JobState::Queued, JobState::Sending, JobState::Drawing, JobState::Done]
    );
    assert!(events.iter().any(|e| matches!(
        e,
        ServerEvent::Progress { plotter_id, job_id, bytes_sent, bytes_total, .. }
            if plotter_id == "p1" && *job_id == queued.id && bytes_sent == bytes_total && *bytes_total as usize == data.len()
    )));
    assert!(events.iter().any(|e| matches!(e, ServerEvent::StatusChanged { .. })));
    assert_eq!(f.opener.sims()[0].received(), data.as_bytes());
    assert!(!f.handle.is_busy());
    f.handle.shutdown();
}

#[test]
fn rejects_wrong_language() {
    let f = spawn(TestOpener::new(FAST));
    let mut j = new_job("a", "IN;");
    j.language = "gcode".into();
    match f.handle.submit(j) {
        Err(PlotterError::LanguageMismatch { expected, got }) => {
            assert_eq!(expected, "hpgl");
            assert_eq!(got, "gcode");
        }
        other => panic!("expected LanguageMismatch, got {other:?}"),
    }
    assert!(f.handle.jobs().is_empty());
    f.handle.shutdown();
}

#[test]
fn rejects_empty_or_non_ascii_payload() {
    let f = spawn(TestOpener::new(FAST));
    assert!(matches!(
        f.handle.submit(new_job("a", "")),
        Err(PlotterError::InvalidJob(_))
    ));
    assert!(matches!(
        f.handle.submit(new_job("a", "PU0,0;é")),
        Err(PlotterError::InvalidJob(_))
    ));
    assert!(matches!(
        f.handle.submit(new_job("a", "PU0,0;\x1b.K")),
        Err(PlotterError::InvalidJob(_))
    ));
    // Tab, LF and CR are allowed.
    let ok = f.handle.submit(new_job("a", "IN;\tPU0,0;\r\n")).unwrap();
    wait_state(&f.handle, &ok.id, |s| *s == JobState::Done);
    assert_eq!(f.opener.opens(), 1);
    f.handle.shutdown();
}

#[test]
fn cancel_queued_job_never_touches_device() {
    let f = spawn(TestOpener::new(200.0));
    let a_data = payload(100);
    let a = f.handle.submit(new_job("a", &a_data)).unwrap();
    let b = f.handle.submit(new_job("b", &payload(200))).unwrap();
    wait_state(&f.handle, &a.id, is_running);

    let cancelled = f.handle.cancel(&b.id).unwrap();
    assert_eq!(cancelled.state, JobState::Cancelled);
    assert_eq!(job(&f.handle, &b.id).state, JobState::Cancelled);

    wait_state(&f.handle, &a.id, |s| *s == JobState::Done);
    assert_eq!(f.opener.sims()[0].received(), a_data.as_bytes());
    assert_eq!(f.opener.opens(), 1);
    // Cancelling a finished job returns it unchanged.
    assert_eq!(f.handle.cancel(&b.id).unwrap().state, JobState::Cancelled);
    assert_eq!(f.handle.cancel(&a.id).unwrap().state, JobState::Done);
    f.handle.shutdown();
}

#[test]
fn cancel_unknown_job_is_not_found() {
    let f = spawn(TestOpener::new(FAST));
    assert!(matches!(f.handle.cancel("nope"), Err(PlotterError::NotFound(_))));
    f.handle.shutdown();
}

#[test]
fn cancel_running_job_aborts() {
    let f = spawn(TestOpener::new(SLOW));
    let j = f.handle.submit(new_job("big", &payload(6000))).unwrap();
    wait_state(&f.handle, &j.id, |s| *s == JobState::Sending);
    assert!(f.handle.is_busy());
    assert_eq!(f.handle.status().active_job.as_deref(), Some(j.id.as_str()));

    f.handle.cancel(&j.id).unwrap();
    let cancelled = wait_state(&f.handle, &j.id, |s| *s == JobState::Cancelled);
    assert!(cancelled.finished_at.is_some());

    let writes = f.opener.sims()[0].writes();
    let esc_k = writes
        .iter()
        .position(|w| w.as_slice() == b"\x1b.K")
        .expect("ESC.K written");
    let pu = writes
        .iter()
        .rposition(|w| w.as_slice() == b"PU;")
        .expect("PU; written");
    assert!(esc_k < pu, "ESC.K must precede PU;");
    assert!(!f.handle.is_busy());
    assert!(f.handle.status().active_job.is_none());
    f.handle.shutdown();
}

/// A job that fails mid-way (here: the plotter reports an HP-GL error) must still send `ESC.K`, so the
/// plotter discards the moves left in its buffer instead of drawing them after the server has gone.
#[test]
fn failed_job_aborts_buffered_moves() {
    let mut opener = TestOpener::new(FAST);
    opener.opts.job_error = 2;
    let f = spawn(opener);
    let j = f.handle.submit(new_job("err", &payload(3000))).unwrap();

    let failed = wait_state(&f.handle, &j.id, |s| *s == JobState::Failed);
    assert!(!failed.error.as_deref().unwrap_or("").is_empty());
    let writes = f.opener.sims()[0].writes();
    let esc_k = writes
        .iter()
        .rposition(|w| w.as_slice() == b"\x1b.K")
        .expect("ESC.K written after the failure");
    let pu = writes
        .iter()
        .rposition(|w| w.as_slice() == b"PU;")
        .expect("PU; written");
    assert!(esc_k < pu, "ESC.K must precede PU;");
    f.handle.shutdown();
}

#[test]
fn job_fails_on_disconnect_and_next_job_reopens() {
    let mut opener = TestOpener::new(FAST);
    opener.first_opts = Some(SimOptions {
        drain_bytes_per_sec: FAST,
        fail_writes_after: Some(2000),
        ..SimOptions::default()
    });
    let f = spawn(opener);
    let j1 = f.handle.submit(new_job("one", &payload(3000))).unwrap();
    let j2 = f.handle.submit(new_job("two", &payload(200))).unwrap();

    let failed = wait_state(&f.handle, &j1.id, |s| *s == JobState::Failed);
    assert!(!failed.error.as_deref().unwrap_or("").is_empty());
    wait_state(&f.handle, &j2.id, |s| *s == JobState::Done);
    assert_eq!(f.opener.opens(), 2);
    assert!(f.handle.status().last_error.is_some());
    f.handle.shutdown();
}

#[test]
fn open_failure_fails_job_and_queue_continues() {
    let mut opener = TestOpener::new(FAST);
    opener.fail_first_open = true;
    let f = spawn(opener);
    let j1 = f.handle.submit(new_job("one", &payload(100))).unwrap();
    let j2 = f.handle.submit(new_job("two", &payload(100))).unwrap();

    let failed = wait_state(&f.handle, &j1.id, |s| *s == JobState::Failed);
    assert!(
        failed.error.as_deref().unwrap_or("").contains("could not open"),
        "error: {:?}",
        failed.error
    );
    wait_state(&f.handle, &j2.id, |s| *s == JobState::Done);
    assert_eq!(f.opener.opens(), 2);
    f.handle.shutdown();
}

#[tokio::test]
async fn control_while_busy_is_rejected() {
    let f = spawn(TestOpener::new(SLOW));
    let j = f.handle.submit(new_job("slow", &payload(300))).unwrap();
    wait_state(&f.handle, &j.id, is_running);
    let r = f.handle.control(ControlRequest::MoveTo { x: 10, y: 10 }).await;
    assert!(matches!(r, Err(PlotterError::Busy)), "got {r:?}");
    // The running job is untouched.
    assert!(is_running(&job(&f.handle, &j.id).state));
    f.handle.shutdown();
}

#[tokio::test]
async fn probe_caches_identity_and_paper_mode() {
    let f = spawn(TestOpener::new(FAST));
    assert!(!f.handle.status().port_open);
    let r = f.handle.control(ControlRequest::Probe).await.unwrap();
    match r {
        ControlResponse::Probed {
            identity,
            limits,
            paper_mode,
        } => {
            assert_eq!(identity, "7475A");
            assert_eq!((limits.xmax, limits.ymax), (11080, 7720));
            assert_eq!(paper_mode.as_deref(), Some("a4"));
        }
        other => panic!("unexpected {other:?}"),
    }
    let status = f.handle.status();
    assert_eq!(status.plotter_id, "p1");
    assert_eq!(status.identity.as_deref(), Some("7475A"));
    assert_eq!(status.paper_mode.as_deref(), Some("a4"));
    assert!(status.limits.is_some());
    assert!(status.port_open);
    f.handle.shutdown();
}

#[tokio::test]
async fn move_controls_track_position() {
    let f = spawn(TestOpener::new(FAST));
    let moved = |p: Result<ControlResponse, PlotterError>| match p.unwrap() {
        ControlResponse::Moved { position } => position,
        other => panic!("unexpected {other:?}"),
    };
    let p = moved(f.handle.control(ControlRequest::MoveTo { x: 100, y: 200 }).await);
    assert_eq!(
        p,
        Position {
            x: 100,
            y: 200,
            pen_down: false
        }
    );
    let p = moved(f.handle.control(ControlRequest::MoveBy { dx: 10, dy: -20 }).await);
    assert_eq!((p.x, p.y), (110, 180));
    assert_eq!(f.handle.status().position, Some(p));

    assert_eq!(
        f.handle.control(ControlRequest::Pen { down: true }).await.unwrap(),
        ControlResponse::Ok
    );
    assert!(f.opener.sims()[0].position().pen_down);

    let p = moved(f.handle.control(ControlRequest::Home).await);
    assert_eq!(
        p,
        Position {
            x: 0,
            y: 0,
            pen_down: false
        }
    );

    let r = f
        .handle
        .control(ControlRequest::Query { command: "OI;".into() })
        .await
        .unwrap();
    assert_eq!(r, ControlResponse::Reply { reply: "7475A".into() });
    assert_eq!(f.opener.opens(), 1);
    f.handle.shutdown();
}

#[test]
fn port_closes_after_idle() {
    let f = spawn_with_idle(TestOpener::new(FAST), Duration::from_millis(300));
    let j = f.handle.submit(new_job("a", &payload(100))).unwrap();
    wait_state(&f.handle, &j.id, |s| *s == JobState::Done);
    assert!(f.handle.status().port_open);
    wait_until("port to close", || !f.handle.status().port_open);
    // The next job reopens the port.
    let j2 = f.handle.submit(new_job("b", &payload(100))).unwrap();
    wait_state(&f.handle, &j2.id, |s| *s == JobState::Done);
    assert_eq!(f.opener.opens(), 2);
    f.handle.shutdown();
}

#[test]
fn jobs_are_listed_newest_first() {
    let f = spawn(TestOpener::new(FAST));
    let a = f.handle.submit(new_job("a", "IN;")).unwrap();
    let b = f.handle.submit(new_job("b", "IN;")).unwrap();
    let ids: Vec<String> = f.handle.jobs().into_iter().map(|j| j.id).collect();
    assert_eq!(ids, vec![b.id.clone(), a.id.clone()]);
    wait_state(&f.handle, &b.id, |s| *s == JobState::Done);
    f.handle.shutdown();
}

#[test]
fn shutdown_cancels_running_job() {
    let Fixture {
        handle,
        opener,
        mut events,
    } = spawn(TestOpener::new(SLOW));
    let j = handle.submit(new_job("big", &payload(6000))).unwrap();
    let queued = handle.submit(new_job("next", &payload(100))).unwrap();
    wait_state(&handle, &j.id, |s| *s == JobState::Sending);
    let start = Instant::now();
    handle.shutdown();
    assert!(start.elapsed() < Duration::from_secs(3));
    let writes = opener.sims()[0].writes();
    assert!(writes.iter().any(|w| w.as_slice() == b"\x1b.K"));
    assert_eq!(opener.opens(), 1, "the queued job must not start after shutdown");
    let finals: Vec<(String, JobState)> = drain_events(&mut events)
        .into_iter()
        .filter_map(|e| match e {
            ServerEvent::JobUpdated { job } if job.state == JobState::Cancelled => Some((job.id, job.state)),
            _ => None,
        })
        .collect();
    assert!(finals.iter().any(|(id, _)| *id == j.id));
    assert!(finals.iter().any(|(id, _)| *id == queued.id));
}

#[test]
fn handle_and_control_future_are_send_for_axum() {
    fn assert_send_sync<T: Send + Sync>(_: &T) {}
    fn assert_send<T: Send>(_: T) {}
    let f = spawn(TestOpener::new(FAST));
    assert_send_sync(&f.handle);
    // Not polled: only the future's type is checked.
    assert_send(f.handle.control(ControlRequest::Probe));
    f.handle.shutdown();
}
