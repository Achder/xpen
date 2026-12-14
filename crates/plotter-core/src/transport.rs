use std::io::{self, ErrorKind, Read, Write};
use std::time::{Duration, Instant};

use plotter_api::{FlowControl, Parity, SerialSettings};
use serialport::{DataBits, SerialPort, StopBits};

use crate::error::PlotterError;

/// Byte transport to a plotter (real serial port or simulator).
pub trait Transport: Send {
    fn write(&mut self, data: &[u8]) -> io::Result<usize>;
    /// Returns whatever arrived within one read timeout: possibly empty, possibly without `\r`.
    fn read_until_cr(&mut self) -> io::Result<Vec<u8>>;
}

/// Read timeout (also the serialport timeout setting).
const READ_TIMEOUT: Duration = Duration::from_millis(200);
/// Maximum time a single `write` may spend before failing.
const WRITE_TIMEOUT: Duration = Duration::from_secs(10);

pub struct SerialTransport {
    port: Box<dyn SerialPort>,
}

impl SerialTransport {
    pub fn open(port: &str, settings: &SerialSettings) -> Result<Self, PlotterError> {
        let open_failed = |e: serialport::Error| PlotterError::OpenFailed {
            port: port.to_string(),
            reason: e.to_string(),
        };
        let data_bits = match settings.data_bits {
            5 => DataBits::Five,
            6 => DataBits::Six,
            7 => DataBits::Seven,
            8 => DataBits::Eight,
            n => {
                return Err(PlotterError::OpenFailed {
                    port: port.to_string(),
                    reason: format!("unsupported data bits: {n}"),
                });
            }
        };
        let stop_bits = match settings.stop_bits {
            1 => StopBits::One,
            2 => StopBits::Two,
            n => {
                return Err(PlotterError::OpenFailed {
                    port: port.to_string(),
                    reason: format!("unsupported stop bits: {n}"),
                });
            }
        };
        let parity = match settings.parity {
            Parity::None => serialport::Parity::None,
            Parity::Even => serialport::Parity::Even,
            Parity::Odd => serialport::Parity::Odd,
        };
        let flow = match settings.flow_control {
            FlowControl::None => serialport::FlowControl::None,
            FlowControl::Software => serialport::FlowControl::Software,
            FlowControl::Hardware => serialport::FlowControl::Hardware,
        };
        let builder = serialport::new(port, settings.baud)
            .data_bits(data_bits)
            .stop_bits(stop_bits)
            .parity(parity)
            .flow_control(flow)
            .timeout(READ_TIMEOUT)
            .exclusive(true);

        // Exclusive access (TIOCEXCL + flock) is taken by the open itself. Calling
        // `set_exclusive(true)` again fails on macOS with EBUSY ("Device or resource busy").
        #[cfg(unix)]
        let port: Box<dyn SerialPort> = Box::new(serialport::TTYPort::open(&builder).map_err(open_failed)?);
        #[cfg(not(unix))]
        let port: Box<dyn SerialPort> = builder.open().map_err(open_failed)?;

        Ok(Self { port })
    }
}

impl Transport for SerialTransport {
    /// serialport has a single timeout (kept at the 0.2 s read timeout), so the 10 s write
    /// timeout is enforced here: writes that time out are retried until 10 s elapse, then fail.
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        let start = Instant::now();
        let mut written = 0;
        while written < data.len() {
            match self.port.write(&data[written..]) {
                Ok(0) => return Err(io::Error::new(ErrorKind::WriteZero, "serial write returned 0 bytes")),
                Ok(n) => written += n,
                Err(e) if matches!(e.kind(), ErrorKind::TimedOut | ErrorKind::Interrupted) => {}
                Err(e) => return Err(e),
            }
            if written < data.len() && start.elapsed() >= WRITE_TIMEOUT {
                return Err(io::Error::new(ErrorKind::TimedOut, "serial write timed out after 10 s"));
            }
        }
        self.port.flush()?;
        Ok(written)
    }

    fn read_until_cr(&mut self) -> io::Result<Vec<u8>> {
        let mut out = Vec::new();
        let mut byte = [0u8; 1];
        loop {
            match self.port.read(&mut byte) {
                Ok(0) => return Ok(out),
                Ok(_) => {
                    out.push(byte[0]);
                    if byte[0] == b'\r' {
                        return Ok(out);
                    }
                }
                Err(e) if e.kind() == ErrorKind::TimedOut => return Ok(out),
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(e) => return Err(e),
            }
        }
    }
}
