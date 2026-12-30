mod code_intel;
mod encoding;
mod fs_ops;
mod huge_file;
mod mysql_ops;
mod office_ops;
mod packet_ops;
mod plugin_ops;
mod review_ops;
mod scratchpad;
mod watcher;
mod whiteboard_sync;
mod window_ops;

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use huge_file::HugeFileState;
use mysql_ops::MysqlState;
use packet_ops::PacketCaptureState;
use watcher::WatcherState;
use whiteboard_sync::WhiteboardSyncState;

#[derive(Default)]
struct PendingFilesState(Mutex<Vec<String>>);

/// Strip Windows extended-length verbatim path prefixes (`\\?\C:\...` -> `C:\...`,
/// `\\?\UNC\server\share` -> `\\server\share`) returned by `Path::canonicalize()`,
/// while preserving `\\?\` when a path approaches Windows MAX_PATH (260 chars).
fn strip_windows_verbatim_prefix(raw: &str) -> String {
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        let unc = format!(r"\\{}", rest);
        if unc.len() < 255 {
            return unc;
        }
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        if rest.len() < 255 {
            return rest.to_string();
        }
    }
    raw.to_string()
}

fn normalize_existing_path(raw: &str, cwd: Option<&Path>) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with('-') {
        return None;
    }
    let candidate = Path::new(trimmed);
    let resolved: PathBuf = if candidate.is_absolute() {
        candidate.to_path_buf()
    } else if let Some(base) = cwd.filter(|d| !d.as_os_str().is_empty()) {
        base.join(candidate)
    } else {
        candidate.to_path_buf()
    };

    if !resolved.exists() {
        return None;
    }

    let final_path = resolved.canonicalize().unwrap_or(resolved);
    Some(strip_windows_verbatim_prefix(&final_path.to_string_lossy()))
}

fn collect_cli_paths<'a, I>(args: I, cwd: Option<&Path>) -> Vec<String>
where
    I: IntoIterator<Item = &'a str>,
{
    let mut out = Vec::new();
    for arg in args {
        if let Some(normalized) = normalize_existing_path(arg, cwd) {
            if !out.contains(&normalized) {
                out.push(normalized);
            }
        }
    }
    out
}

fn focus_primary_window(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> {
    let win = app
        .get_webview_window("main")
        .or_else(|| app.webview_windows().values().next().cloned());
    if let Some(ref w) = win {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    win
}

fn enqueue_pending_files(app: &tauri::AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    if let Some(state) = app.try_state::<PendingFilesState>() {
        if let Ok(mut guard) = state.0.lock() {
            for p in paths {
                if !guard.contains(&p) {
                    guard.push(p);
                }
            }
        }
    }
    if let Some(win) = focus_primary_window(app) {
        let _ = app.emit_to(win.label(), "pending-files-updated", ());
    } else {
        let _ = app.emit("pending-files-updated", ());
    }
}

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
    let mut builder = tauri::Builder::default()
        .manage(PendingFilesState::default())
        .manage(WatcherState::default())
        .manage(HugeFileState::default())
        .manage(MysqlState::default())
        .manage(PacketCaptureState::default())
        .manage(WhiteboardSyncState::default());

    // Register single-instance FIRST on desktop (Windows / Linux / macOS) so any second
    // process spawned by OS file double-clicks forwards its file paths to the primary
    // instance and exits immediately BEFORE creating a second WebView2/WebKit process.
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let cwd_path = if cwd.is_empty() {
                None
            } else {
                Some(Path::new(&cwd))
            };
            let paths = collect_cli_paths(argv.iter().skip(1).map(|s| s.as_str()), cwd_path);
            if !paths.is_empty() {
                enqueue_pending_files(app, paths);
            } else {
                focus_primary_window(app);
            }
        }));
    }

    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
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
            let raw_args: Vec<String> = std::env::args().skip(1).collect();
            let cwd = std::env::current_dir().ok();
            let initial_files = collect_cli_paths(
                raw_args.iter().map(|s| s.as_str()),
                cwd.as_deref(),
            );
            if !initial_files.is_empty() {
                if let Some(state) = app.try_state::<PendingFilesState>() {
                    if let Ok(mut guard) = state.0.lock() {
                        for p in initial_files {
                            if !guard.contains(&p) {
                                guard.push(p);
                            }
                        }
                    }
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
            huge_file::huge_file_open,
            huge_file::huge_file_status,
            huge_file::huge_file_read_lines,
            huge_file::huge_file_read_at_byte,
            huge_file::huge_file_search,
            huge_file::huge_file_close,
            packet_ops::packet_open,
            packet_ops::packet_query,
            packet_ops::packet_detail,
            packet_ops::packet_follow_tcp,
            packet_ops::packet_close,
            mysql_ops::mysql_test_connection,
            mysql_ops::mysql_connect,
            mysql_ops::mysql_disconnect,
            mysql_ops::mysql_list_databases,
            mysql_ops::mysql_list_tables,
            mysql_ops::mysql_table_schema,
            mysql_ops::mysql_browse_table,
            mysql_ops::mysql_table_exact_count,
            mysql_ops::mysql_read_full_cell,
            mysql_ops::mysql_insert_row,
            mysql_ops::mysql_update_row,
            mysql_ops::mysql_delete_rows,
            mysql_ops::mysql_execute_sql,
            mysql_ops::mysql_cancel_query,
            mysql_ops::mysql_preview_sql_file,
            mysql_ops::mysql_exec_sql_file,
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
                    let s = strip_windows_verbatim_prefix(&path_buf.to_string_lossy());
                    if !paths.contains(&s) {
                        paths.push(s);
                    }
                }
            }
            if !paths.is_empty() {
                enqueue_pending_files(app_handle, paths);
            }
        }
        #[cfg(not(any(target_os = "macos", target_os = "ios")))]
        let _ = (app_handle, event);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn test_strip_windows_verbatim_prefix() {
        assert_eq!(
            strip_windows_verbatim_prefix(r"\\?\C:\Users\Alice\notes.md"),
            r"C:\Users\Alice\notes.md"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r"\\?\UNC\fileserver\docs\spec.txt"),
            r"\\fileserver\docs\spec.txt"
        );
        assert_eq!(
            strip_windows_verbatim_prefix("/Users/alice/notes.md"),
            "/Users/alice/notes.md"
        );
    }

    #[test]
    fn test_collect_cli_paths_resolves_relative_and_deduplicates() {
        let base = std::env::temp_dir().join(format!(
            "np_test_cli_paths_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let file_a = base.join("hello world.md");
        fs::write(&file_a, "# hi").unwrap();

        let abs_a = file_a.canonicalize().unwrap().to_string_lossy().to_string();
        let args = [
            "--flag",
            "hello world.md",
            abs_a.as_str(),
            "does_not_exist.txt",
        ];
        let collected = collect_cli_paths(args, Some(&base));
        assert_eq!(collected.len(), 1);
        assert_eq!(collected[0], strip_windows_verbatim_prefix(&abs_a));

        let _ = fs::remove_dir_all(&base);
    }
}
