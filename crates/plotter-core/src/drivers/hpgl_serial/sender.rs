//! Continuous HPGL transfer driven by the plotter's reported free buffer space
//! (port of `sekonic_sender.py`).

use std::time::Duration;

use plotter_api::Position;

use super::protocol::{parse_position, query, write_exact};
use crate::clock::{CancelToken, Clock};
use crate::error::PlotterError;
use crate::transport::Transport;

pub const QUERY_TIMEOUT: Duration = Duration::from_secs(10);
const COMPLETION_TIMEOUT: Duration = Duration::from_secs(1800);
const POLL_SLEEP: Duration = Duration::from_millis(50);
const STALL_LIMIT: Duration = Duration::from_secs(300);
const HANDSHAKE: &[u8] = b"\x1b.I:\x1b.N:";
/// Small chunks and a large reserve: jobs are plotter-bound (260-650 B/s against about 960 B/s on the
/// line), so half the buffer still holds several seconds of drawing. The margin protects against a
/// plotter that reports more free space than it has: an overflow loses bytes silently (no flow
/// control), draws stray lines and swallows the next `ESC.B`. Seen on 2026-11-27 and 2026-12-02.
const MAX_CHUNK: usize = 256;
/// Interval for the `info` progress line, so a failure in the log shows the buffer state before it.
const LOG_EVERY: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq)]
pub struct Progress {
    pub bytes_sent: usize,
    pub bytes_total: usize,
    pub buffer_free: u32,
}

fn parse_u32(s: &str, what: &str) -> Result<u32, PlotterError> {
    s.parse()
        .map_err(|_| PlotterError::Protocol(format!("invalid {what} reply: {s:?}")))
}

/// Send `data` using ESC.B credit; returns once the last chunk has been written.
pub fn send(
    t: &mut dyn Transport,
    clock: &dyn Clock,
    data: &[u8],
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> Result<(), PlotterError> {
    let q = |t: &mut dyn Transport, cmd: &[u8]| query(t, clock, cmd, QUERY_TIMEOUT, Some(cancel));
    let capacity = parse_u32(&q(t, b"\x1b.L")?, "buffer capacity")?;
    let mut free = parse_u32(&q(t, b"\x1b.B")?, "buffer space")?;
    if free != capacity || capacity < 256 {
        return Err(PlotterError::BufferNotReady { free, capacity });
    }
    write_exact(t, HANDSHAKE)?;
    let error = q(t, b"\x1b.E")?;
    if error != "0" {
        return Err(PlotterError::Protocol(format!("handshake setup error: {error:?}")));
    }
    // Deviation from sekonic_sender.py: the HP-GL error register accumulates until read, so an earlier
    // raw query or failed job would otherwise fail this job in `wait_complete`. Read and discard it now.
    q(t, b"OE;")?;
    let reserve = capacity / 2;
    let mut progress_at = clock.now();
    let mut logged_at = progress_at;
    let mut last_free = free;
    let mut offset = 0;
    while offset < data.len() {
        if cancel.is_cancelled() {
            return Err(PlotterError::Cancelled);
        }
        let asked = clock.now();
        let reply = q(t, b"\x1b.B").inspect_err(|e| {
            if !matches!(e, PlotterError::Cancelled) {
                tracing::warn!(bytes_sent = offset, bytes_total = data.len(), last_free, error = %e, "buffer query failed");
            }
        })?;
        free = parse_u32(&reply, "buffer space")?;
        let now = clock.now();
        tracing::debug!(free, latency_ms = now.saturating_sub(asked).as_millis() as u64, "ESC.B");
        if now.saturating_sub(logged_at) >= LOG_EVERY {
            tracing::info!(bytes_sent = offset, bytes_total = data.len(), free, "sending");
            logged_at = now;
        }
        if free > capacity {
            return Err(PlotterError::Protocol(format!("invalid buffer-space reply: {free}")));
        }
        if free > last_free {
            progress_at = now;
        }
        last_free = free;
        let credit = free.saturating_sub(reserve) as usize;
        if credit > 0 {
            let count = MAX_CHUNK.min(credit).min(data.len() - offset);
            write_exact(t, &data[offset..offset + count])?;
            offset += count;
            progress_at = now;
            progress(Progress {
                bytes_sent: offset,
                bytes_total: data.len(),
                buffer_free: free,
            });
        } else {
            if now.saturating_sub(progress_at) > STALL_LIMIT {
                return Err(PlotterError::Stalled);
            }
            clock.sleep(POLL_SLEEP);
        }
    }
    Ok(())
}

/// Wait for the plotter to finish drawing (`OA;`), then verify both error registers are clear.
pub fn wait_complete(t: &mut dyn Transport, clock: &dyn Clock, cancel: &CancelToken) -> Result<Position, PlotterError> {
    let reply = query(t, clock, b"OA;", COMPLETION_TIMEOUT, Some(cancel))?;
    let position = parse_position(&reply)
        .map_err(|_| PlotterError::Protocol(format!("invalid completion response: {reply:?}")))?;
    let serial = query(t, clock, b"\x1b.E", QUERY_TIMEOUT, Some(cancel))?;
    let hpgl = query(t, clock, b"OE;", QUERY_TIMEOUT, Some(cancel))?;
    if serial != "0" || hpgl != "0" {
        return Err(PlotterError::DeviceError { serial, hpgl });
    }
    Ok(position)
}
