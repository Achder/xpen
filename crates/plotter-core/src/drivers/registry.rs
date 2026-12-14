use std::collections::HashMap;

use super::{DriverFactory, hpgl_serial};

/// Maps a profile's `driver` id to its factory.
#[derive(Default)]
pub struct DriverRegistry {
    factories: HashMap<String, DriverFactory>,
}

impl DriverRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// Registry with all drivers shipped in this crate.
    pub fn with_builtin() -> Self {
        let mut r = Self::new();
        r.register("hpgl-serial", hpgl_serial::factory);
        r
    }

    pub fn register(&mut self, id: &str, factory: DriverFactory) {
        self.factories.insert(id.to_string(), factory);
    }

    pub fn get(&self, id: &str) -> Option<DriverFactory> {
        self.factories.get(id).copied()
    }
}
