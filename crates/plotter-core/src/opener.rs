use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use plotter_api::{Connection, PlotterInstance, PlotterProfile};

use crate::clock::SystemClock;
use crate::error::PlotterError;
use crate::sim::{SimOptions, SimulatedHpglPlotter};
use crate::transport::{SerialTransport, Transport};

/// Turns an instance's connection setting into a live transport.
pub trait TransportOpener: Send + Sync {
    fn open(&self, instance: &PlotterInstance, profile: &PlotterProfile) -> Result<Box<dyn Transport>, PlotterError>;
}

fn new_sim() -> SimulatedHpglPlotter {
    let opts = SimOptions {
        drain_bytes_per_sec: 400.0,
        ..SimOptions::default()
    };
    SimulatedHpglPlotter::new(opts, Arc::new(SystemClock::new()))
}

/// Returns a clone of the persistent sim for `id`, creating it on first use.
fn shared_sim(sims: &Mutex<HashMap<String, SimulatedHpglPlotter>>, id: &str) -> SimulatedHpglPlotter {
    sims.lock()
        .unwrap()
        .entry(id.to_string())
        .or_insert_with(new_sim)
        .clone()
}

/// Real serial ports for `Serial` connections; persistent simulators for `Simulated` ones.
#[derive(Default)]
pub struct SystemOpener {
    sims: Mutex<HashMap<String, SimulatedHpglPlotter>>,
}

impl SystemOpener {
    pub fn new() -> Self {
        Self::default()
    }
}

impl TransportOpener for SystemOpener {
    fn open(&self, instance: &PlotterInstance, profile: &PlotterProfile) -> Result<Box<dyn Transport>, PlotterError> {
        match &instance.connection {
            Connection::Simulated => Ok(Box::new(shared_sim(&self.sims, &instance.id))),
            Connection::Serial { port, baud } => {
                let mut settings = profile
                    .serial
                    .clone()
                    .ok_or_else(|| PlotterError::Config(format!("profile {} has no serial settings", profile.id)))?;
                if let Some(b) = baud {
                    settings.baud = *b;
                }
                Ok(Box::new(SerialTransport::open(port, &settings)?))
            }
        }
    }
}

/// `--simulate`: every instance, whatever its connection, gets a persistent simulator.
#[derive(Default)]
pub struct SimulatedOpener {
    sims: Mutex<HashMap<String, SimulatedHpglPlotter>>,
}

impl SimulatedOpener {
    pub fn new() -> Self {
        Self::default()
    }

    /// Handle to the simulator for an instance id, if it has been opened (for tests/inspection).
    pub fn sim(&self, id: &str) -> Option<SimulatedHpglPlotter> {
        self.sims.lock().unwrap().get(id).cloned()
    }
}

impl TransportOpener for SimulatedOpener {
    fn open(&self, instance: &PlotterInstance, _profile: &PlotterProfile) -> Result<Box<dyn Transport>, PlotterError> {
        Ok(Box::new(shared_sim(&self.sims, &instance.id)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::{builtin_profiles, find_profile};
    use plotter_api::{Connection, PlotterInstance};

    fn inst(id: &str, connection: Connection) -> PlotterInstance {
        PlotterInstance {
            id: id.into(),
            name: id.into(),
            profile: "sekonic-spl450".into(),
            connection,
            default_speed: None,
            pens: vec![],
            calibrations: vec![],
        }
    }

    #[test]
    fn simulated_opener_reuses_sim_per_instance() {
        let profiles = builtin_profiles();
        let profile = find_profile(&profiles, "sekonic-spl450").unwrap();
        let opener = SimulatedOpener::new();
        let a = inst(
            "a",
            Connection::Serial {
                port: "/dev/nope".into(),
                baud: None,
            },
        );
        let mut t1 = opener.open(&a, profile).unwrap();
        t1.write(b"IN;PU100,200;").unwrap();
        drop(t1);
        let _t2 = opener.open(&a, profile).unwrap();
        let sim = opener.sim("a").unwrap();
        assert_eq!(sim.received(), b"IN;PU100,200;".to_vec());
        assert_eq!((sim.position().x, sim.position().y), (100, 200));
        // A different instance gets its own sim.
        let _ = opener.open(&inst("b", Connection::Simulated), profile).unwrap();
        assert!(opener.sim("b").unwrap().received().is_empty());
        assert!(opener.sim("zzz").is_none());
    }

    #[test]
    fn system_opener_shares_sim_and_validates_serial() {
        let profiles = builtin_profiles();
        let profile = find_profile(&profiles, "sekonic-spl450").unwrap();
        let opener = SystemOpener::new();
        let s = inst("s", Connection::Simulated);
        let mut t = opener.open(&s, profile).unwrap();
        t.write(b"PU5,6;").unwrap();
        drop(t);
        let mut t = opener.open(&s, profile).unwrap();
        t.write(b"PU7,8;").unwrap();
        let mut no_serial = profile.clone();
        no_serial.serial = None;
        let ser = inst(
            "x",
            Connection::Serial {
                port: "/dev/does-not-exist".into(),
                baud: Some(19200),
            },
        );
        assert!(matches!(opener.open(&ser, &no_serial), Err(PlotterError::Config(_))));
        assert!(matches!(
            opener.open(&ser, profile),
            Err(PlotterError::OpenFailed { .. })
        ));
    }
}
