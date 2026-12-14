//! Simulated Sekonic SPL-450+ (HP 7475A emulation) speaking the ESC-dot buffer-credit protocol.

use std::collections::VecDeque;
use std::io;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use plotter_api::{Limits, Position};

use crate::clock::Clock;
use crate::transport::Transport;

const ESC: u8 = 0x1b;
const RECORD_WRITES: usize = 10_000;
const RECORD_BYTES: usize = 1024 * 1024;
const IDLE_POLL: Duration = Duration::from_millis(200);

#[derive(Debug, Clone)]
pub struct SimOptions {
    pub capacity: u32,
    pub drain_bytes_per_sec: f64,
    pub limits: Limits,
    pub identity: String,
    /// When set, every `ESC.B` query except the first reports this free space and the buffer stops draining.
    pub paused_free: Option<u32>,
    pub prefilled: u32,
    pub hpgl_error: u8,
    /// HP-GL error code latched when plot data arrives (simulates a mid-job error).
    pub job_error: u8,
    /// Writes fail with `BrokenPipe` once this many data bytes have been received.
    pub fail_writes_after: Option<usize>,
}

impl Default for SimOptions {
    fn default() -> Self {
        Self {
            capacity: 5120,
            drain_bytes_per_sec: 400.0,
            limits: Limits {
                xmin: 0,
                ymin: 0,
                xmax: 11080,
                ymax: 7720,
            },
            identity: "7475A".to_string(),
            paused_free: None,
            prefilled: 0,
            hpgl_error: 0,
            job_error: 0,
            fail_writes_after: None,
        }
    }
}

struct SimState {
    opts: SimOptions,
    clock: Arc<dyn Clock>,
    buffered: f64,
    last_update: Duration,
    free_queries: usize,
    /// The most recent `RECORD_BYTES` of plot data (older bytes are dropped: the sim may run for days).
    received: VecDeque<u8>,
    /// Total plot-data bytes ever received (the cap on `received` does not affect it).
    received_total: usize,
    /// The most recent `RECORD_WRITES` writes.
    writes: VecDeque<Vec<u8>>,
    /// HP-GL error register: read and cleared by `OE;`.
    error_register: u8,
    overrun: bool,
    pos: Position,
    /// Replies waiting to be read, oldest first (like bytes in the serial line).
    replies: VecDeque<Vec<u8>>,
    oa_pending: bool,
    /// Unterminated tail of the data stream (a command split across writes).
    tail: Vec<u8>,
}

impl SimState {
    fn drain(&mut self) {
        let now = self.clock.now();
        let dt = now.saturating_sub(self.last_update).as_secs_f64();
        self.last_update = now;
        if self.opts.paused_free.is_none() {
            self.buffered = (self.buffered - dt * self.opts.drain_bytes_per_sec).max(0.0);
        }
    }

    fn free(&self) -> u32 {
        let buffered = (self.buffered.ceil() as u32).min(self.opts.capacity);
        self.opts.capacity - buffered
    }

    fn write(&mut self, data: &[u8]) -> io::Result<()> {
        if let Some(n) = self.opts.fail_writes_after
            && self.received_total >= n
        {
            return Err(io::Error::new(io::ErrorKind::BrokenPipe, "simulated write failure"));
        }
        self.drain();
        if self.writes.len() == RECORD_WRITES {
            self.writes.pop_front();
        }
        self.writes.push_back(data.to_vec());

        if data.first() == Some(&ESC) {
            self.escape(data);
            return Ok(());
        }
        match data {
            b"OI;" => self.replies.push_back(format!("{}\r", self.opts.identity).into_bytes()),
            b"OH;" => {
                let l = &self.opts.limits;
                self.replies
                    .push_back(format!("{},{},{},{}\r", l.xmin, l.ymin, l.xmax, l.ymax).into_bytes());
            }
            b"OE;" => {
                // Like real HP-GL, reading the error register clears it.
                let error = std::mem::take(&mut self.error_register);
                self.replies.push_back(format!("{error}\r").into_bytes());
            }
            b"OA;" => self.oa_pending = true,
            _ => self.plot_data(data),
        }
        Ok(())
    }

    fn escape(&mut self, data: &[u8]) {
        if data.get(1) != Some(&b'.') {
            return;
        }
        match data.get(2) {
            Some(b'L') => self.replies.push_back(format!("{}\r", self.opts.capacity).into_bytes()),
            Some(b'B') => {
                self.free_queries += 1;
                let free = match self.opts.paused_free {
                    Some(p) if self.free_queries > 1 => p,
                    _ => self.free(),
                };
                self.replies.push_back(format!("{free}\r").into_bytes());
            }
            Some(b'E') => self.replies.push_back(b"0\r".to_vec()),
            Some(b'K') => self.buffered = 0.0,
            _ => {}
        }
    }

    fn plot_data(&mut self, data: &[u8]) {
        if data.len() as u32 > self.free() {
            self.overrun = true;
        }
        self.buffered = (self.buffered + data.len() as f64).min(self.opts.capacity as f64);
        if self.opts.job_error != 0 {
            self.error_register = self.opts.job_error;
        }
        self.received_total += data.len();
        self.received.extend(data);
        let excess = self.received.len().saturating_sub(RECORD_BYTES);
        self.received.drain(..excess);
        self.tail.extend_from_slice(data);
        if let Some(end) = self.tail.iter().rposition(|&b| b == b';') {
            let complete: Vec<u8> = self.tail.drain(..=end).collect();
            track_position(&mut self.pos, &complete);
        }
    }

    fn read(&mut self) -> Vec<u8> {
        self.drain();
        if let Some(r) = self.replies.pop_front() {
            return r;
        }
        if self.oa_pending && self.buffered <= 0.0 {
            self.oa_pending = false;
            let p = &self.pos;
            return format!("{},{},{}\r", p.x, p.y, u8::from(p.pen_down)).into_bytes();
        }
        self.clock.sleep(IDLE_POLL);
        Vec::new()
    }
}

/// Updates the tracked position and pen state from the HPGL commands in `data`.
fn track_position(pos: &mut Position, data: &[u8]) {
    for cmd in String::from_utf8_lossy(data).split(';') {
        let cmd = cmd.trim();
        if cmd.len() < 2 || !cmd.is_char_boundary(2) {
            continue;
        }
        let (op, args) = cmd.split_at(2);
        match op {
            "IN" => pos.pen_down = false,
            "PU" | "PD" | "PA" => {
                match op {
                    "PU" => pos.pen_down = false,
                    "PD" => pos.pen_down = true,
                    _ => {}
                }
                let nums: Vec<i32> = args.split(',').filter_map(|s| s.trim().parse().ok()).collect();
                if nums.len() >= 2 {
                    let n = nums.len() - nums.len() % 2;
                    pos.x = nums[n - 2];
                    pos.y = nums[n - 1];
                }
            }
            _ => {}
        }
    }
}

/// Simulated HPGL plotter. Clones share state, so a test can keep a handle for inspection.
#[derive(Clone)]
pub struct SimulatedHpglPlotter {
    inner: Arc<Mutex<SimState>>,
}

impl SimulatedHpglPlotter {
    pub fn new(opts: SimOptions, clock: Arc<dyn Clock>) -> Self {
        let state = SimState {
            error_register: opts.hpgl_error,
            buffered: f64::from(opts.prefilled.min(opts.capacity)),
            last_update: clock.now(),
            opts,
            clock,
            free_queries: 0,
            received: VecDeque::new(),
            received_total: 0,
            writes: VecDeque::new(),
            overrun: false,
            pos: Position {
                x: 0,
                y: 0,
                pen_down: false,
            },
            replies: VecDeque::new(),
            oa_pending: false,
            tail: Vec::new(),
        };
        Self {
            inner: Arc::new(Mutex::new(state)),
        }
    }

    /// The most recent plot data received (at most 1 MiB).
    pub fn received(&self) -> Vec<u8> {
        self.inner.lock().unwrap().received.iter().copied().collect()
    }

    /// The most recent writes (at most 10 000).
    pub fn writes(&self) -> Vec<Vec<u8>> {
        self.inner.lock().unwrap().writes.iter().cloned().collect()
    }

    pub fn overrun(&self) -> bool {
        self.inner.lock().unwrap().overrun
    }

    pub fn position(&self) -> Position {
        self.inner.lock().unwrap().pos.clone()
    }
}

impl Transport for SimulatedHpglPlotter {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        self.inner.lock().unwrap().write(data)?;
        Ok(data.len())
    }

    fn read_until_cr(&mut self) -> io::Result<Vec<u8>> {
        Ok(self.inner.lock().unwrap().read())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::FakeClock;

    fn sim(opts: SimOptions) -> (SimulatedHpglPlotter, FakeClock) {
        let clock = FakeClock::new();
        (SimulatedHpglPlotter::new(opts, Arc::new(clock.clone())), clock)
    }

    fn query(p: &mut SimulatedHpglPlotter, q: &[u8]) -> String {
        p.write(q).unwrap();
        String::from_utf8(p.read_until_cr().unwrap()).unwrap()
    }

    #[test]
    fn reports_capacity_and_free() {
        let (mut p, _) = sim(SimOptions::default());
        assert_eq!(query(&mut p, b"\x1b.L"), "5120\r");
        assert_eq!(query(&mut p, b"\x1b.B"), "5120\r");
        assert_eq!(query(&mut p, b"OI;"), "7475A\r");
        assert_eq!(query(&mut p, b"OH;"), "0,0,11080,7720\r");
        assert_eq!(query(&mut p, b"OE;"), "0\r");
        assert_eq!(query(&mut p, b"\x1b.E"), "0\r");
    }

    #[test]
    fn drains_over_time() {
        let (mut p, clock) = sim(SimOptions::default());
        p.write(&[b'x'; 1000]).unwrap();
        clock.advance(Duration::from_secs(1));
        assert_eq!(query(&mut p, b"\x1b.B"), format!("{}\r", 5120 - 600));
    }

    #[test]
    fn oa_waits_for_drain() {
        let (mut p, clock) = sim(SimOptions::default());
        p.write(&b"PU0,0;".repeat(67)).unwrap();
        p.write(b"PU100,200;").unwrap();
        p.write(b"OA;").unwrap();
        let t0 = clock.now();
        assert!(p.read_until_cr().unwrap().is_empty());
        assert_eq!(clock.now() - t0, Duration::from_millis(200));
        clock.advance(Duration::from_secs(2));
        assert_eq!(String::from_utf8(p.read_until_cr().unwrap()).unwrap(), "100,200,0\r");
    }

    #[test]
    fn tracks_last_pu_pd_position() {
        let (mut p, _) = sim(SimOptions::default());
        p.write(b"PU100,200;PD300,400;").unwrap();
        assert_eq!(
            p.position(),
            Position {
                x: 300,
                y: 400,
                pen_down: true
            }
        );
        p.write(b"PD10,20,30,40;").unwrap();
        assert_eq!((p.position().x, p.position().y), (30, 40));
        p.write(b"PU;").unwrap();
        assert_eq!(
            p.position(),
            Position {
                x: 30,
                y: 40,
                pen_down: false
            }
        );
    }

    #[test]
    fn tracks_position_across_split_writes() {
        let (mut p, _) = sim(SimOptions::default());
        p.write(b"PU100,200;PD3").unwrap();
        p.write(b"00,400;").unwrap();
        assert_eq!(
            p.position(),
            Position {
                x: 300,
                y: 400,
                pen_down: true
            }
        );
    }

    #[test]
    fn flags_overrun() {
        let (mut p, _) = sim(SimOptions::default());
        p.write(&[b'x'; 5000]).unwrap();
        assert!(!p.overrun());
        p.write(&[b'x'; 200]).unwrap();
        assert!(p.overrun());
    }

    #[test]
    fn paused_free_skips_first_query_and_stops_drain() {
        let (mut p, clock) = sim(SimOptions {
            paused_free: Some(7),
            prefilled: 1000,
            ..SimOptions::default()
        });
        assert_eq!(query(&mut p, b"\x1b.B"), "4120\r");
        clock.advance(Duration::from_secs(10));
        assert_eq!(query(&mut p, b"\x1b.B"), "7\r");
    }

    #[test]
    fn fails_writes_after_limit() {
        let (mut p, _) = sim(SimOptions {
            fail_writes_after: Some(10),
            ..SimOptions::default()
        });
        p.write(&[b'x'; 10]).unwrap();
        let e = p.write(b"PU;").unwrap_err();
        assert_eq!(e.kind(), io::ErrorKind::BrokenPipe);
    }

    #[test]
    fn replies_are_queued_in_order() {
        let (mut p, _) = sim(SimOptions::default());
        p.write(b"OI;").unwrap();
        p.write(b"OH;").unwrap();
        assert_eq!(String::from_utf8(p.read_until_cr().unwrap()).unwrap(), "7475A\r");
        assert_eq!(
            String::from_utf8(p.read_until_cr().unwrap()).unwrap(),
            "0,0,11080,7720\r"
        );
        assert!(p.read_until_cr().unwrap().is_empty());
    }

    #[test]
    fn oe_returns_error_then_clears_it() {
        let (mut p, _) = sim(SimOptions {
            hpgl_error: 3,
            ..SimOptions::default()
        });
        assert_eq!(query(&mut p, b"OE;"), "3\r");
        assert_eq!(query(&mut p, b"OE;"), "0\r");
    }

    #[test]
    fn recording_is_bounded() {
        let (mut p, _) = sim(SimOptions::default());
        for _ in 0..(RECORD_WRITES + 500) {
            p.write(b"\x1b.B").unwrap();
        }
        assert_eq!(p.writes().len(), RECORD_WRITES);
        let (mut p, _) = sim(SimOptions {
            capacity: u32::MAX,
            ..SimOptions::default()
        });
        let chunk = vec![b'a'; 100_000];
        for _ in 0..30 {
            p.write(&chunk).unwrap();
        }
        p.write(b"PU1,2;").unwrap();
        let received = p.received();
        assert_eq!(received.len(), RECORD_BYTES);
        assert!(received.ends_with(b"PU1,2;"));
    }

    #[test]
    fn esc_k_empties_buffer_and_idle_read_sleeps() {
        let (mut p, clock) = sim(SimOptions::default());
        p.write(&[b'x'; 1000]).unwrap();
        p.write(b"\x1b.K").unwrap();
        assert_eq!(query(&mut p, b"\x1b.B"), "5120\r");
        assert!(p.read_until_cr().unwrap().is_empty());
        assert_eq!(clock.now(), Duration::from_millis(200));
        assert_eq!(p.writes().len(), 3);
    }
}
