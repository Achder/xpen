//! Quit guard: ask before quitting while a plot is running, and stop the embedded server on exit.
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Manager, RunEvent, Runtime, Window, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::embedded::EmbeddedServer;

const MAIN_WINDOW: &str = "main";
const STOP_TIMEOUT: Duration = Duration::from_secs(10);

/// Menu item id for the guarded "Quit" entry that replaces the macOS predefined one.
pub const QUIT_MENU_ID: &str = "xpen-quit";

#[derive(Default)]
pub struct QuitGuard {
    /// The user chose "Quit and cancel"; let the next exit through.
    confirmed: AtomicBool,
    /// A confirmation dialog is open; don't stack another.
    asking: AtomicBool,
}

impl QuitGuard {
    fn should_block(&self, active_jobs: bool) -> bool {
        active_jobs && !self.confirmed.load(Ordering::SeqCst)
    }

    /// True if the caller should open the dialog (none is open yet).
    fn begin_ask(&self) -> bool {
        !self.asking.swap(true, Ordering::SeqCst)
    }

    fn finish_ask(&self, quit: bool) {
        if quit {
            self.confirmed.store(true, Ordering::SeqCst);
        }
        self.asking.store(false, Ordering::SeqCst);
    }
}

fn has_active_jobs<R: Runtime>(app: &AppHandle<R>) -> bool {
    // The lock is only held while the server starts or stops; neither has running jobs.
    app.state::<EmbeddedServer>()
        .0
        .try_lock()
        .is_ok_and(|server| server.as_ref().is_some_and(|s| s.has_active_jobs()))
}

/// Returns true when the quit/close must be prevented (a confirmation is shown instead).
fn intercept<R: Runtime>(app: &AppHandle<R>) -> bool {
    let guard = app.state::<QuitGuard>();
    if !guard.should_block(has_active_jobs(app)) {
        return false;
    }
    if guard.begin_ask() {
        let handle = app.clone();
        app.dialog()
            .message("Quitting stops the print server and cancels the job. The plotter may stop mid-drawing.")
            .title("A plot is still running")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "Quit and cancel".into(),
                "Keep running".into(),
            ))
            .show(move |quit| {
                handle.state::<QuitGuard>().finish_ask(quit);
                if quit {
                    handle.exit(0);
                }
            });
    }
    true
}

pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event
        && window.label() == MAIN_WINDOW
        && intercept(window.app_handle())
    {
        api.prevent_close();
    }
}

pub fn on_run_event<R: Runtime>(app: &AppHandle<R>, event: &RunEvent) {
    match event {
        RunEvent::ExitRequested { api, .. } => {
            if intercept(app) {
                api.prevent_exit();
            }
        }
        RunEvent::Exit => {
            let state = app.state::<EmbeddedServer>();
            tauri::async_runtime::block_on(async {
                if let Some(server) = state.0.lock().await.take() {
                    let _ = tokio::time::timeout(STOP_TIMEOUT, server.stop()).await;
                }
            });
        }
        _ => {}
    }
}

/// The default menu, with the macOS app-menu "Quit" (which terminates without an
/// `ExitRequested` event) replaced by an item that routes through [`on_run_event`].
pub fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    let menu = tauri::menu::Menu::default(app)?;
    #[cfg(target_os = "macos")]
    {
        use tauri::menu::{MenuItem, MenuItemKind};
        if let Some(MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next()
            && let Some(MenuItemKind::Predefined(quit)) = app_menu.items()?.pop()
        {
            app_menu.remove(&quit)?;
            let label = format!("Quit {}", app.package_info().name);
            app_menu.append(&MenuItem::with_id(app, QUIT_MENU_ID, label, true, Some("CmdOrCtrl+Q"))?)?;
        }
    }
    Ok(menu)
}

pub fn on_menu_event<R: Runtime>(app: &AppHandle<R>, event: tauri::menu::MenuEvent) {
    if event.id() == QUIT_MENU_ID {
        app.exit(0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_only_with_active_jobs_until_confirmed() {
        let guard = QuitGuard::default();
        assert!(!guard.should_block(false));
        assert!(guard.should_block(true));

        assert!(guard.begin_ask());
        assert!(!guard.begin_ask(), "a second request must not open another dialog");
        guard.finish_ask(false);
        assert!(guard.should_block(true), "Keep running leaves the guard armed");

        assert!(guard.begin_ask());
        guard.finish_ask(true);
        assert!(!guard.should_block(true), "Quit and cancel lets the next exit through");
    }
}
