use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::{Component, Path};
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

/// Cross-platform check for noisy directories/files that should never trigger UI refreshes
/// (works on both POSIX `/` and Windows `\` paths).
fn should_ignore_event_path(path: &Path) -> bool {
    for comp in path.components() {
        if let Component::Normal(os_name) = comp {
            if let Some(name) = os_name.to_str() {
                if matches!(
                    name,
                    ".git" | ".notepadpro" | "node_modules" | ".DS_Store" | "Thumbs.db"
                ) {
                    return true;
                }
            }
        }
    }
    // Fallback for any raw string segments when testing Windows-style paths on non-Windows hosts
    let raw = path.to_string_lossy();
    raw.split(['/', '\\']).any(|seg| {
        matches!(
            seg,
            ".git" | ".notepadpro" | "node_modules" | ".DS_Store" | "Thumbs.db"
        )
    })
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
                let ignored = !event.paths.is_empty()
                    && event.paths.iter().all(|p| should_ignore_event_path(p));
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ignore_noisy_paths_unix_and_windows() {
        assert!(should_ignore_event_path(Path::new("/repo/.git/index.lock")));
        assert!(should_ignore_event_path(Path::new(r"C:\repo\.git\HEAD")));
        assert!(should_ignore_event_path(Path::new(
            r"D:\work\proj\node_modules\pkg\index.js"
        )));
        assert!(should_ignore_event_path(Path::new(
            r"C:\vault\.notepadpro\meta.json"
        )));
        assert!(!should_ignore_event_path(Path::new(
            r"C:\work\proj\src\main.rs"
        )));
        assert!(!should_ignore_event_path(Path::new("/work/notes/readme.md")));
    }
}
