pub mod embedded;
mod quit;

use embedded::EmbeddedServer;
use quit::QuitGuard;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(EmbeddedServer::default())
        .manage(QuitGuard::default())
        .menu(quit::menu)
        .on_menu_event(quit::on_menu_event)
        .on_window_event(quit::on_window_event)
        .invoke_handler(tauri::generate_handler![embedded::start_embedded_server])
        .build(tauri::generate_context!())
        .expect("error while building the xpen app")
        .run(|app, event| quit::on_run_event(app, &event));
}
