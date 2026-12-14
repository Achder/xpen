use std::path::PathBuf;

use plotter_api::{Connection, PlotterInstance};
use serde::{Deserialize, Serialize};

use crate::error::PlotterError;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    #[serde(default)]
    pub plotters: Vec<PlotterInstance>,
}

impl Config {
    fn seeded() -> Self {
        Self {
            plotters: vec![PlotterInstance {
                id: "spl450".into(),
                name: "SPL-450+".into(),
                profile: "sekonic-spl450".into(),
                connection: Connection::Serial {
                    port: "/dev/cu.usbserial-A22JE3ZT".into(),
                    baud: None,
                },
                default_speed: None,
                pens: vec![],
                calibrations: vec![],
            }],
        }
    }
}

/// TOML-backed config with atomic saves.
pub struct ConfigStore {
    path: PathBuf,
    config: Config,
}

impl ConfigStore {
    /// Loads the config; a missing file is seeded with the default instance and saved.
    /// A file that exists but cannot be read or parsed is an error and is never overwritten.
    pub fn load_or_seed(path: PathBuf) -> Result<Self, PlotterError> {
        match std::fs::read_to_string(&path) {
            Ok(text) => {
                let config: Config =
                    toml::from_str(&text).map_err(|e| PlotterError::Config(format!("{}: {e}", path.display())))?;
                Ok(Self { path, config })
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let store = Self {
                    path,
                    config: Config::seeded(),
                };
                store.save()?;
                Ok(store)
            }
            Err(e) => Err(PlotterError::Config(format!("{}: {e}", path.display()))),
        }
    }

    pub fn config(&self) -> &Config {
        &self.config
    }

    /// Replaces the instance with the same id, or appends it.
    pub fn upsert(&mut self, p: PlotterInstance) -> Result<(), PlotterError> {
        match self.config.plotters.iter_mut().find(|x| x.id == p.id) {
            Some(slot) => *slot = p,
            None => self.config.plotters.push(p),
        }
        self.save()
    }

    pub fn remove(&mut self, id: &str) -> Result<(), PlotterError> {
        let idx = self
            .config
            .plotters
            .iter()
            .position(|x| x.id == id)
            .ok_or_else(|| PlotterError::NotFound(format!("plotter {id}")))?;
        self.config.plotters.remove(idx);
        self.save()
    }

    /// Writes `<path>.tmp` next to the config, then renames it into place.
    fn save(&self) -> Result<(), PlotterError> {
        let text = toml::to_string_pretty(&self.config)
            .map_err(|e| PlotterError::Config(format!("{}: {e}", self.path.display())))?;
        if let Some(dir) = self.path.parent().filter(|d| !d.as_os_str().is_empty()) {
            std::fs::create_dir_all(dir)?;
        }
        let mut tmp = self.path.clone().into_os_string();
        tmp.push(".tmp");
        let tmp = PathBuf::from(tmp);
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, &self.path)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use plotter_api::Connection;

    fn inst(id: &str) -> PlotterInstance {
        PlotterInstance {
            id: id.into(),
            name: id.into(),
            profile: "sekonic-spl450".into(),
            connection: Connection::Simulated,
            default_speed: None,
            pens: vec![],
            calibrations: vec![],
        }
    }

    #[test]
    fn config_without_optional_collections_loads() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("print-server.toml");
        std::fs::write(
            &path,
            "[[plotters]]\nid = \"a\"\nname = \"A\"\nprofile = \"sekonic-spl450\"\n[plotters.connection]\nkind = \"simulated\"\n",
        )
        .unwrap();
        let store = ConfigStore::load_or_seed(path.clone()).unwrap();
        assert_eq!(store.config().plotters.len(), 1);
        assert!(store.config().plotters[0].pens.is_empty());
        assert!(store.config().plotters[0].calibrations.is_empty());
        std::fs::write(&path, "").unwrap();
        let empty = ConfigStore::load_or_seed(path).unwrap();
        assert!(empty.config().plotters.is_empty());
    }

    #[test]
    fn missing_config_seeds_default() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested/print-server.toml");
        let store = ConfigStore::load_or_seed(path.clone()).unwrap();
        assert!(path.exists());
        let p = &store.config().plotters[0];
        assert_eq!(p.id, "spl450");
        assert_eq!(p.name, "SPL-450+");
        assert_eq!(p.profile, "sekonic-spl450");
        assert_eq!(
            p.connection,
            Connection::Serial {
                port: "/dev/cu.usbserial-A22JE3ZT".into(),
                baud: None
            }
        );
        // Reload gives the same thing.
        let again = ConfigStore::load_or_seed(path).unwrap();
        assert_eq!(again.config().plotters, store.config().plotters);
    }

    #[test]
    fn roundtrip_upsert_remove() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("c.toml");
        let mut store = ConfigStore::load_or_seed(path.clone()).unwrap();
        store.upsert(inst("b")).unwrap();
        let mut renamed = inst("b");
        renamed.name = "B2".into();
        store.upsert(renamed).unwrap();
        assert_eq!(store.config().plotters.len(), 2);
        let reloaded = ConfigStore::load_or_seed(path.clone()).unwrap();
        assert_eq!(reloaded.config().plotters[1].name, "B2");
        store.remove("b").unwrap();
        assert!(matches!(store.remove("b"), Err(PlotterError::NotFound(_))));
        let reloaded = ConfigStore::load_or_seed(path).unwrap();
        assert_eq!(reloaded.config().plotters.len(), 1);
    }

    #[test]
    fn corrupt_config_is_an_error_and_not_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("c.toml");
        std::fs::write(&path, "plotters = [[").unwrap();
        match ConfigStore::load_or_seed(path.clone()) {
            Err(PlotterError::Config(msg)) => assert!(msg.contains(&path.display().to_string()), "{msg}"),
            other => panic!("expected Config error, got {:?}", other.map(|_| ())),
        }
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "plotters = [[");
    }
}
