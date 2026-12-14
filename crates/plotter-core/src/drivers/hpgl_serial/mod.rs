//! Serial HPGL driver for Sekonic-class plotters (ESC-dot buffer-credit protocol).

pub mod protocol;
pub mod sender;

use std::sync::Arc;

use plotter_api::{Limits, PlotterProfile, Position};

use super::{PlotterDriver, Progress};
use crate::clock::{CancelToken, Clock};
use crate::error::PlotterError;
use crate::transport::Transport;
use protocol::{parse_limits, parse_position, query, write_exact};
use sender::QUERY_TIMEOUT;

/// Upper bound on reads when draining stale replies in `abort`.
const MAX_DRAIN_READS: usize = 20;

pub struct HpglSerialDriver {
    transport: Box<dyn Transport>,
    clock: Arc<dyn Clock>,
}

impl HpglSerialDriver {
    pub fn new(transport: Box<dyn Transport>, clock: Arc<dyn Clock>) -> Self {
        Self { transport, clock }
    }

    fn query(&mut self, command: &[u8]) -> Result<String, PlotterError> {
        query(&mut *self.transport, &*self.clock, command, QUERY_TIMEOUT, None)
    }
}

/// `DriverFactory` registered under `"hpgl-serial"`.
pub fn factory(
    transport: Box<dyn Transport>,
    clock: Arc<dyn Clock>,
    _profile: &PlotterProfile,
) -> Box<dyn PlotterDriver> {
    Box::new(HpglSerialDriver::new(transport, clock))
}

impl PlotterDriver for HpglSerialDriver {
    fn identify(&mut self) -> Result<String, PlotterError> {
        self.query(b"OI;")
    }

    fn limits(&mut self) -> Result<Limits, PlotterError> {
        parse_limits(&self.query(b"OH;")?)
    }

    fn send_job(
        &mut self,
        payload: &[u8],
        cancel: &CancelToken,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<(), PlotterError> {
        sender::send(&mut *self.transport, &*self.clock, payload, cancel, progress)
    }

    fn wait_done(&mut self, cancel: &CancelToken) -> Result<Position, PlotterError> {
        sender::wait_complete(&mut *self.transport, &*self.clock, cancel)
    }

    /// Writes `ESC.K` (abort) then `PU;`, then drains pending input: a cancelled `query` may have left
    /// a reply on the line, and it must not be misread as the answer to the next query. Draining stops
    /// at the first empty read, or after `MAX_DRAIN_READS` reads.
    fn abort(&mut self) -> Result<(), PlotterError> {
        write_exact(&mut *self.transport, b"\x1b.K")?;
        write_exact(&mut *self.transport, b"PU;")?;
        for _ in 0..MAX_DRAIN_READS {
            if self.transport.read_until_cr()?.is_empty() {
                break;
            }
        }
        Ok(())
    }

    fn move_to(&mut self, x: i32, y: i32) -> Result<(), PlotterError> {
        write_exact(&mut *self.transport, format!("PU{x},{y};").as_bytes())?;
        // The reply to OA; only arrives once the move has finished.
        self.query(b"OA;").map(|_| ())
    }

    fn pen(&mut self, down: bool) -> Result<(), PlotterError> {
        write_exact(&mut *self.transport, if down { b"PD;" } else { b"PU;" })
    }

    fn position(&mut self) -> Result<Position, PlotterError> {
        parse_position(&self.query(b"OA;")?)
    }

    fn raw_query(&mut self, command: &str) -> Result<String, PlotterError> {
        self.query(command.as_bytes())
    }
}
