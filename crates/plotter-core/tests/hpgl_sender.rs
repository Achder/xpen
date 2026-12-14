use std::collections::VecDeque;
use std::io;
use std::sync::Arc;
use std::time::Duration;

use plotter_core::clock::{CancelToken, Clock, FakeClock};
use plotter_core::drivers::hpgl_serial::protocol::{parse_limits, parse_position, query, write_exact};
use plotter_core::drivers::hpgl_serial::sender::{send, wait_complete};
use plotter_core::error::PlotterError;
use plotter_core::sim::{SimOptions, SimulatedHpglPlotter};
use plotter_core::transport::Transport;

fn sim(opts: SimOptions) -> (SimulatedHpglPlotter, FakeClock) {
    let clock = FakeClock::new();
    (SimulatedHpglPlotter::new(opts, Arc::new(clock.clone())), clock)
}

fn run(p: &mut SimulatedHpglPlotter, clock: &FakeClock, payload: &[u8]) -> Result<(), PlotterError> {
    let cancel = CancelToken::new();
    send(p, clock, payload, &cancel, &mut |_| {})?;
    wait_complete(p, clock, &cancel).map(|_| ())
}

#[test]
fn protocol_order_for_small_job() {
    let (mut p, clock) = sim(SimOptions::default());
    let payload = b"IN;SP1;PU1000,1000;PD3000,1000;PU;SP0;";
    run(&mut p, &clock, payload).unwrap();
    let expected: Vec<Vec<u8>> = vec![
        b"\x1b.L".to_vec(),
        b"\x1b.B".to_vec(),
        b"\x1b.I:\x1b.N:".to_vec(),
        b"\x1b.E".to_vec(),
        b"OE;".to_vec(),
        b"\x1b.B".to_vec(),
        payload.to_vec(),
        b"OA;".to_vec(),
        b"\x1b.E".to_vec(),
        b"OE;".to_vec(),
    ];
    assert_eq!(p.writes(), expected);
}

#[test]
fn large_job_waits_for_capacity_without_losing_bytes() {
    let (mut p, clock) = sim(SimOptions::default());
    let payload = b"PU1000,1000;".repeat(5000);
    run(&mut p, &clock, &payload).unwrap();
    assert_eq!(p.received(), payload);
    assert!(!p.overrun());
}

struct ShortWriter(SimulatedHpglPlotter);
impl Transport for ShortWriter {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        self.0.write(data).map(|n| n - 1)
    }
    fn read_until_cr(&mut self) -> io::Result<Vec<u8>> {
        self.0.read_until_cr()
    }
}

#[test]
fn short_write_fails_without_retry() {
    let (p, clock) = sim(SimOptions::default());
    let mut t = ShortWriter(p.clone());
    let r = send(&mut t, &clock, b"PU0,0;", &CancelToken::new(), &mut |_| {});
    assert!(matches!(r, Err(PlotterError::ShortWrite)), "{r:?}");
    assert_eq!(p.writes().len(), 1);
}

#[test]
fn stalled_device_stops() {
    let (mut p, clock) = sim(SimOptions {
        paused_free: Some(512),
        ..SimOptions::default()
    });
    let r = run(&mut p, &clock, b"PU1000,1000;");
    assert!(matches!(r, Err(PlotterError::Stalled)), "{r:?}");
    assert!(p.received().is_empty());
    assert!(clock.now() >= Duration::from_secs(300));
}

#[test]
fn buffer_not_ready_is_rejected() {
    let (mut p, clock) = sim(SimOptions {
        prefilled: 1000,
        ..SimOptions::default()
    });
    let r = run(&mut p, &clock, b"PU1000,1000;");
    assert!(
        matches!(
            r,
            Err(PlotterError::BufferNotReady {
                free: 4120,
                capacity: 5120
            })
        ),
        "{r:?}"
    );
}

#[test]
fn hpgl_error_is_reported() {
    let (mut p, clock) = sim(SimOptions {
        job_error: 2,
        ..SimOptions::default()
    });
    let r = run(&mut p, &clock, b"PU1000,1000;");
    match r {
        Err(PlotterError::DeviceError { serial, hpgl }) => {
            assert_eq!(serial, "0");
            assert_eq!(hpgl, "2");
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn stale_hpgl_error_does_not_fail_next_job() {
    let (mut p, clock) = sim(SimOptions {
        hpgl_error: 3,
        ..SimOptions::default()
    });
    run(&mut p, &clock, b"PU1000,1000;").expect("stale error register must be cleared before the job");
}

#[test]
fn abort_drains_stale_reply() {
    use plotter_core::drivers::PlotterDriver;
    use plotter_core::drivers::hpgl_serial::HpglSerialDriver;
    let (p, clock) = sim(SimOptions::default());
    let mut sim_handle = p.clone();
    // A query that was abandoned (e.g. cancelled): its reply is still on the line.
    sim_handle.write(b"OH;").unwrap();
    let mut d = HpglSerialDriver::new(Box::new(p), Arc::new(clock));
    d.abort().unwrap();
    assert_eq!(d.identify().unwrap(), "7475A");
}

struct Scripted(VecDeque<Vec<u8>>, FakeClock);
impl Transport for Scripted {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        Ok(data.len())
    }
    fn read_until_cr(&mut self) -> io::Result<Vec<u8>> {
        Ok(self.0.pop_front().unwrap_or_else(|| {
            // like a real read timeout: time passes when nothing arrives
            self.1.advance(Duration::from_millis(200));
            Vec::new()
        }))
    }
}

#[test]
fn query_strips_xon_xoff_and_rejects_long_reply() {
    let clock = FakeClock::new();
    let mut t = Scripted(
        VecDeque::from(vec![b"\x11".to_vec(), b"12\x13".to_vec(), b"34\r".to_vec()]),
        clock.clone(),
    );
    assert_eq!(
        query(&mut t, &clock, b"X", Duration::from_secs(10), None).unwrap(),
        "1234"
    );

    let mut t = Scripted(VecDeque::from(vec![vec![b'a'; 300]]), clock.clone());
    let r = query(&mut t, &clock, b"X", Duration::from_secs(10), None);
    assert!(matches!(r, Err(PlotterError::Protocol(_))), "{r:?}");

    let mut t = Scripted(VecDeque::new(), clock.clone());
    let before = clock.now();
    let r = query(&mut t, &clock, b"X", Duration::from_millis(100), None);
    assert!(matches!(r, Err(PlotterError::Timeout(_))), "{r:?}");
    assert!(clock.now() >= before + Duration::from_millis(100));
}

#[test]
fn query_cancelled() {
    let clock = FakeClock::new();
    let cancel = CancelToken::new();
    cancel.cancel();
    let mut t = Scripted(VecDeque::new(), clock.clone());
    let r = query(&mut t, &clock, b"X", Duration::from_secs(10), Some(&cancel));
    assert!(matches!(r, Err(PlotterError::Cancelled)), "{r:?}");
}

#[test]
fn write_exact_and_parsers() {
    struct Half;
    impl Transport for Half {
        fn write(&mut self, d: &[u8]) -> io::Result<usize> {
            Ok(d.len() / 2)
        }
        fn read_until_cr(&mut self) -> io::Result<Vec<u8>> {
            Ok(vec![])
        }
    }
    assert!(matches!(write_exact(&mut Half, b"abcd"), Err(PlotterError::ShortWrite)));

    let p = parse_position("-10,200,1").unwrap();
    assert_eq!((p.x, p.y, p.pen_down), (-10, 200, true));
    assert!(parse_position("1,2,3").is_err());
    assert!(parse_position("1,2").is_err());
    assert!(parse_position("a,2,0").is_err());
    let l = parse_limits("0,0,11080,7720").unwrap();
    assert_eq!((l.xmin, l.ymin, l.xmax, l.ymax), (0, 0, 11080, 7720));
    assert!(parse_limits("10,0,5,7720").is_err());
    assert!(parse_limits("0,0,5").is_err());
}

#[test]
fn cancel_stops_feeding() {
    let (mut p, clock) = sim(SimOptions::default());
    let payload = b"PU1000,1000;".repeat(5000);
    let cancel = CancelToken::new();
    let c2 = cancel.clone();
    let r = send(&mut p, &clock, &payload, &cancel, &mut |_| c2.cancel());
    assert!(matches!(r, Err(PlotterError::Cancelled)), "{r:?}");
    assert!(!p.received().is_empty());
    assert!(p.received().len() < payload.len());
}

#[test]
fn progress_reports_every_chunk() {
    let (mut p, clock) = sim(SimOptions::default());
    let payload = b"PU1000,1000;".repeat(500);
    let mut seen = Vec::new();
    send(&mut p, &clock, &payload, &CancelToken::new(), &mut |pr| seen.push(pr)).unwrap();
    assert_eq!(seen.last().unwrap().bytes_sent, payload.len());
    assert!(seen.iter().all(|s| s.bytes_total == payload.len()));
    let _ = clock.now();
}
