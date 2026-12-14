//! Low-level serial helpers: exact writes, replies, and reply parsing.

use std::time::Duration;

use plotter_api::{Limits, Position};

use crate::clock::{CancelToken, Clock};
use crate::error::PlotterError;
use crate::transport::Transport;

const XON: u8 = 0x11;
const XOFF: u8 = 0x13;
const MAX_REPLY: usize = 256;

/// Write all of `data`; a short write is an error (no retry, the stream may be partial).
pub fn write_exact(t: &mut dyn Transport, data: &[u8]) -> Result<(), PlotterError> {
    if t.write(data)? != data.len() {
        return Err(PlotterError::ShortWrite);
    }
    Ok(())
}

/// Send `command` and read until a reply ending in `\r`. XON/XOFF bytes in flight are dropped.
pub fn query(
    t: &mut dyn Transport,
    clock: &dyn Clock,
    command: &[u8],
    timeout: Duration,
    cancel: Option<&CancelToken>,
) -> Result<String, PlotterError> {
    write_exact(t, command)?;
    let mut result: Vec<u8> = Vec::new();
    let deadline = clock.now() + timeout;
    while clock.now() < deadline {
        if cancel.is_some_and(CancelToken::is_cancelled) {
            return Err(PlotterError::Cancelled);
        }
        let block = t.read_until_cr()?;
        result.extend(block.into_iter().filter(|b| *b != XON && *b != XOFF));
        if result.last() == Some(&b'\r') {
            return Ok(String::from_utf8_lossy(&result).trim().to_string());
        }
        if result.len() > MAX_REPLY {
            return Err(PlotterError::Protocol(format!(
                "unexpectedly long reply to {}",
                String::from_utf8_lossy(command).escape_default()
            )));
        }
    }
    Err(PlotterError::Timeout(format!(
        "no complete reply to {}: {}",
        String::from_utf8_lossy(command).escape_default(),
        String::from_utf8_lossy(&result).escape_default()
    )))
}

fn parse_int(s: &str, what: &str) -> Result<i32, PlotterError> {
    let digits = s.strip_prefix('-').unwrap_or(s);
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err(PlotterError::Protocol(format!("invalid {what}: {s:?}")));
    }
    s.parse()
        .map_err(|_| PlotterError::Protocol(format!("invalid {what}: {s:?}")))
}

/// Parse an `OA;` reply `x,y,pen` (`^-?\d+,-?\d+,[01]$`).
pub fn parse_position(reply: &str) -> Result<Position, PlotterError> {
    let bad = || PlotterError::Protocol(format!("invalid position response: {reply:?}"));
    let parts: Vec<&str> = reply.split(',').collect();
    if parts.len() != 3 || !matches!(parts[2], "0" | "1") {
        return Err(bad());
    }
    let x = parse_int(parts[0], "position").map_err(|_| bad())?;
    let y = parse_int(parts[1], "position").map_err(|_| bad())?;
    Ok(Position {
        x,
        y,
        pen_down: parts[2] == "1",
    })
}

/// Parse an `OH;` reply `xmin,ymin,xmax,ymax`.
pub fn parse_limits(reply: &str) -> Result<Limits, PlotterError> {
    let bad = || PlotterError::Protocol(format!("invalid limits response: {reply:?}"));
    let parts: Vec<&str> = reply.split(',').collect();
    if parts.len() != 4 {
        return Err(bad());
    }
    let mut v = [0i32; 4];
    for (slot, p) in v.iter_mut().zip(&parts) {
        *slot = parse_int(p.trim(), "limit").map_err(|_| bad())?;
    }
    let [xmin, ymin, xmax, ymax] = v;
    if xmin >= xmax || ymin >= ymax {
        return Err(bad());
    }
    Ok(Limits { xmin, ymin, xmax, ymax })
}
