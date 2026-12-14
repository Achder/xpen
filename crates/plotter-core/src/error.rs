#[derive(Debug, thiserror::Error)]
pub enum PlotterError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("could not open port {port}: {reason}")]
    OpenFailed { port: String, reason: String },
    #[error("protocol error: {0}")]
    Protocol(String),
    #[error("timed out: {0}")]
    Timeout(String),
    #[error("plotter buffer not ready ({free} of {capacity} bytes free)")]
    BufferNotReady { free: u32, capacity: u32 },
    #[error("short write to plotter")]
    ShortWrite,
    #[error("plotter stalled: no progress")]
    Stalled,
    #[error("plotter reported an error (serial {serial}, hpgl {hpgl})")]
    DeviceError { serial: String, hpgl: String },
    #[error("job cancelled")]
    Cancelled,
    #[error("plotter is busy")]
    Busy,
    #[error("not found: {0}")]
    NotFound(String),
    #[error("invalid job: {0}")]
    InvalidJob(String),
    #[error("language mismatch: expected {expected}, got {got}")]
    LanguageMismatch { expected: String, got: String },
    #[error("unsupported: {0}")]
    Unsupported(String),
    #[error("configuration error: {0}")]
    Config(String),
}
