//! Device drivers: the `PlotterDriver` trait and the registry that maps profile `driver` ids to factories.

use std::sync::Arc;

use plotter_api::{Limits, PlotterProfile, Position};

use crate::clock::{CancelToken, Clock};
use crate::error::PlotterError;
use crate::transport::Transport;

#[cfg(any(test, feature = "conformance"))]
pub mod conformance;
pub mod hpgl_serial;
pub mod registry;

pub use hpgl_serial::sender::Progress;
pub use registry::DriverRegistry;

/// Device-specific plotter behaviour. Every driver must pass `conformance::run_conformance`.
pub trait PlotterDriver: Send {
    fn identify(&mut self) -> Result<String, PlotterError>;
    fn limits(&mut self) -> Result<Limits, PlotterError>;
    fn send_job(
        &mut self,
        payload: &[u8],
        cancel: &CancelToken,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<(), PlotterError>;
    fn wait_done(&mut self, cancel: &CancelToken) -> Result<Position, PlotterError>;
    fn abort(&mut self) -> Result<(), PlotterError>;
    /// Move the pen (pen up) to `x`,`y` and return once the move has finished.
    fn move_to(&mut self, x: i32, y: i32) -> Result<(), PlotterError>;
    fn pen(&mut self, down: bool) -> Result<(), PlotterError>;
    fn position(&mut self) -> Result<Position, PlotterError>;
    fn raw_query(&mut self, command: &str) -> Result<String, PlotterError>;
}

/// Builds a driver over an opened transport for a given profile.
pub type DriverFactory = fn(Box<dyn Transport>, Arc<dyn Clock>, &PlotterProfile) -> Box<dyn PlotterDriver>;
