use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

pub struct WatcherState {
    watcher: Mutex<Option<RecommendedWatcher>>,
    watched_path: Mutex<Option<String>>,
}

impl Default for WatcherState {
    fn default() -> Self {
        Self {
            watcher: Mutex::new(None),
            watched_path: Mutex::new(None),
        }
    }
}

#[tauri::command]
pub fn watch_directory(
    app: AppHandle,
    state: State<'_, WatcherState>,
    path: String,
) -> Result<(), String> {
    let mut current_path = state.watched_path.lock().map_err(|e| e.to_string())?;
    if current_path.as_deref() == Some(path.as_str()) {
        return Ok(());
    }

    let app_handle = app.clone();
    let watched_root = path.clone();

    let mut watcher = RecommendedWatcher::new(
        move |res: Result<Event, notify::Error>| {
            if let Ok(event) = res {
                let ignored = event.paths.iter().all(|p| {
                    let s = p.to_string_lossy();
                    s.contains("/.git/") || s.contains("/.notepadpro/") || s.contains("/node_modules/")
                });
                if !ignored {
                    let _ = app_handle.emit("fs-changed", &watched_root);
                }
            }
        },
        Config::default(),
    )
    .map_err(|e| format!("初始化目录监听失败: {}", e))?;

    watcher
        .watch(Path::new(&path), RecursiveMode::Recursive)
        .map_err(|e| format!("监听目录失败: {}", e))?;

    let mut guard = state.watcher.lock().map_err(|e| e.to_string())?;
    *guard = Some(watcher);
    *current_path = Some(path);
    Ok(())
}
