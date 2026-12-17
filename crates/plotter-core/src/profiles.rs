use plotter_api::{Limits, PaperMode, PlotterProfile};

const BUILTIN_SOURCES: &[&str] = &[include_str!("../profiles/sekonic-spl450.toml")];

/// All plotter model profiles embedded in the binary.
pub fn builtin_profiles() -> Vec<PlotterProfile> {
    BUILTIN_SOURCES
        .iter()
        .map(|src| toml::from_str(src).expect("embedded plotter profile must be valid TOML"))
        .collect()
}

pub fn find_profile<'a>(profiles: &'a [PlotterProfile], id: &str) -> Option<&'a PlotterProfile> {
    profiles.iter().find(|p| p.id == id)
}

/// Returns the paper mode whose limits exactly match the reported hard-clip limits.
pub fn detect_paper_mode<'a>(profile: &'a PlotterProfile, limits: &Limits) -> Option<&'a PaperMode> {
    profile.paper_modes.iter().find(|m| &m.limits == limits)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_contains_sekonic() {
        let profiles = builtin_profiles();
        let p = find_profile(&profiles, "sekonic-spl450").expect("sekonic profile");
        assert_eq!(p.units_per_mm, 40.0);
        assert_eq!(p.paper_modes.len(), 2);
    }

    #[test]
    fn sekonic_has_measured_timing() {
        let profiles = builtin_profiles();
        let t = find_profile(&profiles, "sekonic-spl450")
            .unwrap()
            .timing
            .clone()
            .expect("timing");
        assert_eq!(t.acceleration_mm_per_s2, 1600.0);
        assert_eq!(t.pen_lift_seconds, 0.1);
        assert_eq!(t.pen_select_seconds, 1.0);
    }

    #[test]
    fn detects_a4_from_oh() {
        let profiles = builtin_profiles();
        let p = find_profile(&profiles, "sekonic-spl450").unwrap();
        let limits = Limits {
            xmin: 0,
            ymin: 0,
            xmax: 11080,
            ymax: 7720,
        };
        assert_eq!(detect_paper_mode(p, &limits).map(|m| m.id.as_str()), Some("a4"));
    }

    #[test]
    fn unknown_limits_detect_none() {
        let profiles = builtin_profiles();
        let p = find_profile(&profiles, "sekonic-spl450").unwrap();
        let limits = Limits {
            xmin: 0,
            ymin: 0,
            xmax: 1,
            ymax: 1,
        };
        assert!(detect_paper_mode(p, &limits).is_none());
    }
}
