use clap::Parser;
use print_server::cli::{Cli, lan_warning};
use print_server::{ServeOptions, start};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let cli = Cli::parse();
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_new(&cli.log)?)
        .init();

    let config_path = cli.config_path();
    let server = start(ServeOptions {
        addr: (cli.bind, cli.port).into(),
        config_path: config_path.clone(),
        simulate: cli.simulate,
        fallback_to_ephemeral: false,
    })
    .await?;
    tracing::info!(addr = %server.addr(), config = %config_path.display(), simulate = cli.simulate, "print-server listening");
    if let Some(w) = lan_warning(cli.bind) {
        tracing::warn!("{w}");
    }

    shutdown_signal().await;
    tracing::info!("shutting down");
    server.stop().await;
    Ok(())
}

/// Resolves on Ctrl-C, or SIGTERM on unix (systemd).
async fn shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        match signal(SignalKind::terminate()) {
            Ok(mut term) => {
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {}
                    _ = term.recv() => {}
                }
            }
            Err(_) => {
                let _ = tokio::signal::ctrl_c().await;
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}
