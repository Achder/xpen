//! Shared serde DTOs for the xpen print server; TypeScript bindings are generated via ts-rs.
mod control;
mod error;
mod event;
mod instance;
mod job;
mod profile;
mod status;

pub use control::*;
pub use error::*;
pub use event::*;
pub use instance::*;
pub use job::*;
pub use profile::*;
pub use status::*;
