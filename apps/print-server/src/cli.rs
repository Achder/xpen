use std::net::IpAddr;
use std::path::PathBuf;

use clap::Parser;

#[derive(Debug, Parser)]
#[command(name = "print-server", version, about = "xpen print server for pen plotters")]
pub struct Cli {
    /// Address to bind (use 0.0.0.0 to expose on the LAN; there is no authentication).
    #[arg(long, default_value = "127.0.0.1")]
    pub bind: IpAddr,
    /// TCP port.
    #[arg(long, default_value_t = 7475)]
    pub port: u16,
    /// Config file path (default: the platform config dir, `print-server.toml`).
    #[arg(long)]
    pub config: Option<PathBuf>,
    /// Use simulated plotters instead of real serial ports.
    #[arg(long)]
    pub simulate: bool,
    /// Log filter (tracing `EnvFilter` syntax).
    #[arg(long, default_value = "info")]
    pub log: String,
}

impl Cli {
    pub fn config_path(&self) -> PathBuf {
        self.config.clone().unwrap_or_else(crate::serve::default_config_path)
    }
}

/// Warning to log when the server is reachable from other machines.
pub fn lan_warning(bind: IpAddr) -> Option<&'static str> {
    if bind.is_loopback() {
        None
    } else {
        Some(
            "listening on a non-loopback address: the print server has no authentication, so anyone on this network can use the plotter — only do this on a trusted LAN",
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loopback_binds_have_no_warning() {
        assert_eq!(lan_warning("127.0.0.1".parse().unwrap()), None);
        assert_eq!(lan_warning("::1".parse().unwrap()), None);
    }

    #[test]
    fn non_loopback_binds_warn_about_missing_auth() {
        let w = lan_warning("0.0.0.0".parse().unwrap()).unwrap();
        assert!(w.contains("no authentication"));
        assert!(lan_warning("192.168.1.20".parse().unwrap()).is_some());
    }

    #[test]
    fn bind_flag_accepts_all_interfaces() {
        let cli = Cli::try_parse_from(["print-server", "--bind", "0.0.0.0"]).unwrap();
        assert_eq!(cli.bind.to_string(), "0.0.0.0");
    }
}
