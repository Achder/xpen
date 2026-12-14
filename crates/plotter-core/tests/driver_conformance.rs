use std::sync::Arc;

use plotter_core::clock::FakeClock;
use plotter_core::drivers::conformance::run_conformance;
use plotter_core::drivers::{DriverRegistry, PlotterDriver};
use plotter_core::profiles::{builtin_profiles, find_profile};
use plotter_core::sim::{SimOptions, SimulatedHpglPlotter};

fn make_sekonic() -> Box<dyn PlotterDriver> {
    let profiles = builtin_profiles();
    let profile = find_profile(&profiles, "sekonic-spl450").expect("sekonic profile");
    let factory = DriverRegistry::with_builtin()
        .get(&profile.driver)
        .expect("driver registered");
    let clock = Arc::new(FakeClock::new());
    let sim = SimulatedHpglPlotter::new(SimOptions::default(), clock.clone());
    factory(Box::new(sim), clock, profile)
}

#[test]
fn hpgl_serial_passes_conformance() {
    run_conformance(&make_sekonic);
}

#[test]
fn registry_has_hpgl_serial() {
    let reg = DriverRegistry::with_builtin();
    assert!(reg.get("hpgl-serial").is_some());
    assert!(reg.get("nope").is_none());
    assert!(DriverRegistry::new().get("hpgl-serial").is_none());
}
