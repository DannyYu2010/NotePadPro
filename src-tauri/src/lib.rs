mod code_intel;
mod encoding;
mod fs_ops;
mod office_ops;
mod plugin_ops;
mod review_ops;
mod scratchpad;
mod watcher;
mod whiteboard_sync;
mod window_ops;

use std::path::Path;
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use watcher::WatcherState;
use whiteboard_sync::WhiteboardSyncState;

#[derive(Default)]
struct PendingFilesState(Mutex<Vec<String>>);

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AppRuntimeInfo {
    version: String,
    os: String,
    arch: String,
}

#[tauri::command]
fn get_app_runtime_info() -> AppRuntimeInfo {
    AppRuntimeInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    }
}

#[tauri::command]
fn take_pending_files(state: State<'_, PendingFilesState>) -> Vec<String> {
    let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    std::mem::take(&mut *guard)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(WatcherState::default())
        .manage(PendingFilesState::default())
        .manage(WhiteboardSyncState::default())
        .setup(|app| {
            // On macOS, replace native PredefinedMenuItem::undo/redo (which swallows Cmd+Z
            // inside WKWebView whenever NSUndoManager is empty after JS/plugin edits) with
            // custom menu items that route cleanly to CodeMirror & active inputs.
            #[cfg(target_os = "macos")]
            {
                use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
                let app_menu = Submenu::with_items(
                    app,
                    "NotePadPro",
                    true,
                    &[
                        &PredefinedMenuItem::about(app, None, None)?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::services(app, None)?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::hide(app, None)?,
                        &PredefinedMenuItem::hide_others(app, None)?,
                        &PredefinedMenuItem::show_all(app, None)?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::quit(app, None)?,
                    ],
                )?;
                let undo_item = MenuItem::with_id(app, "edit-undo", "Undo", true, Some("CmdOrCtrl+Z"))?;
                let redo_item = MenuItem::with_id(app, "edit-redo", "Redo", true, Some("CmdOrCtrl+Shift+Z"))?;
                let edit_menu = Submenu::with_items(
                    app,
                    "Edit",
                    true,
                    &[
                        &undo_item,
                        &redo_item,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::cut(app, None)?,
                        &PredefinedMenuItem::copy(app, None)?,
                        &PredefinedMenuItem::paste(app, None)?,
                        &PredefinedMenuItem::select_all(app, None)?,
                    ],
                )?;
                let window_menu = Submenu::with_items(
                    app,
                    "Window",
                    true,
                    &[
                        &PredefinedMenuItem::minimize(app, None)?,
                        &PredefinedMenuItem::maximize(app, None)?,
                        &PredefinedMenuItem::close_window(app, None)?,
                    ],
                )?;
                let menu = Menu::with_items(app, &[&app_menu, &edit_menu, &window_menu])?;
                app.set_menu(menu)?;
            }

            // Capture files passed as CLI arguments (Windows / Linux / Kylin "Open With")
            let mut initial_files = Vec::new();
            for arg in std::env::args().skip(1) {
                if arg.starts_with('-') {
                    continue;
                }
                let p = Path::new(&arg);
                if p.exists() {
                    if let Ok(abs) = p.canonicalize() {
                        initial_files.push(abs.to_string_lossy().to_string());
                    } else {
                        initial_files.push(arg);
                    }
                }
            }
            if !initial_files.is_empty() {
                let state = app.state::<PendingFilesState>();
                let lock_res = state.0.lock();
                if let Ok(mut guard) = lock_res {
                    guard.extend(initial_files);
                }
            }
            Ok(())
        })
        .on_menu_event(|app, event| {
            match event.id().as_ref() {
                "edit-undo" => {
                    let _ = app.emit("menu-undo", ());
                }
                "edit-redo" => {
                    let _ = app.emit("menu-redo", ());
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_app_runtime_info,
            take_pending_files,
            encoding::get_file_stat,
            encoding::read_text_file,
            encoding::write_text_file,
            encoding::read_file_base64,
            fs_ops::get_path_kind,
            fs_ops::reveal_in_folder,
            fs_ops::save_binary_base64,
            fs_ops::read_dir_tree,
            fs_ops::create_file,
            fs_ops::create_folder,
            fs_ops::rename_entry,
            fs_ops::read_system_clipboard_text,
            fs_ops::delete_entry,
            fs_ops::move_entry,
            fs_ops::save_pasted_image,
            fs_ops::search_in_directory,
            code_intel::find_symbol_definitions,
            code_intel::find_symbol_references,
            code_intel::inspect_symbol_info,
            watcher::watch_directory,
            scratchpad::load_scratchpads,
            scratchpad::save_scratchpads,
            scratchpad::upsert_scratchpad_item,
            scratchpad::delete_scratchpad_items,
            scratchpad::save_unsaved_whiteboard,
            scratchpad::load_unsaved_whiteboard,
            scratchpad::delete_unsaved_whiteboard,
            scratchpad::promote_scratch_to_vault,
            office_ops::read_docx_document,
            office_ops::save_docx_edits,
            office_ops::read_pptx_presentation,
            office_ops::save_pptx_edits,
            plugin_ops::plugin_list_installed,
            plugin_ops::plugin_install_files,
            plugin_ops::plugin_install_from_zip,
            plugin_ops::plugin_install_from_zip_base64,
            plugin_ops::plugin_install_from_folder,
            plugin_ops::plugin_reload_local,
            plugin_ops::plugin_set_enabled,
            plugin_ops::plugin_uninstall,
            plugin_ops::plugin_vcs_probe,
            plugin_ops::plugin_vcs_exec,
            plugin_ops::plugin_compare_dirs,
            plugin_ops::plugin_zip_read_entries,
            plugin_ops::plugin_zip_write_entries,
            review_ops::review_load,
            review_ops::review_save,
            review_ops::review_delete,
            review_ops::review_list_summaries,
            review_ops::review_file_fingerprint,
            whiteboard_sync::start_whiteboard_sync,
            whiteboard_sync::refresh_whiteboard_sync_candidates,
            whiteboard_sync::open_system_hotspot,
            whiteboard_sync::close_system_hotspot,
            whiteboard_sync::push_whiteboard_sync_state,
            whiteboard_sync::stop_whiteboard_sync,
            window_ops::open_new_window,
        ])
        .build(tauri::generate_context!())
        .expect("error while building NotePadPro");

    app.run(|app_handle, event| {
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = event {
            let mut paths = Vec::new();
            for url in urls {
                if let Ok(path_buf) = url.to_file_path() {
                    paths.push(path_buf.to_string_lossy().to_string());
                }
            }
            if !paths.is_empty() {
                {
                    let state = app_handle.state::<PendingFilesState>();
                    let lock_res = state.0.lock();
                    if let Ok(mut guard) = lock_res {
                        guard.extend(paths);
                    }
                }
                if let Some(win) = app_handle.get_webview_window("main") {
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
                let _ = app_handle.emit("pending-files-updated", ());
            }
        }
        #[cfg(not(any(target_os = "macos", target_os = "ios")))]
        let _ = (app_handle, event);
    });
}
