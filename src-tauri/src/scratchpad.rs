use crate::encoding::atomic_write_bytes;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager};

static SCRATCH_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn scratch_lock() -> &'static Mutex<()> {
    SCRATCH_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScratchItem {
    pub id: String,
    pub title: String,
    pub content: String,
    pub language: String,
    pub updated_at: String,
    #[serde(default)]
    pub updated_at_ms: Option<i64>,
}

fn scratchpad_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {}", e))?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建应用数据目录失败: {}", e))?;
    Ok(dir.join("scratchpads.json"))
}

fn unsaved_boards_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {}", e))?
        .join("unsaved_boards");
    fs::create_dir_all(&dir).map_err(|e| format!("创建画板恢复目录失败: {}", e))?;
    Ok(dir)
}

fn sanitize_board_id(id: &str) -> String {
    let cleaned: String = id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "board".to_string()
    } else {
        cleaned.chars().take(96).collect()
    }
}

fn load_scratchpads_from_path(file: &Path) -> Result<Vec<ScratchItem>, String> {
    if !file.exists() {
        return Ok(Vec::new());
    }
    let data = fs::read_to_string(file).map_err(|e| format!("读取草稿箱失败: {}", e))?;
    match serde_json::from_str::<Vec<ScratchItem>>(&data) {
        Ok(items) => Ok(items),
        Err(parse_err) => {
            // Preserve the original corrupted file as a timestamped backup before reporting error!
            let ts = chrono::Utc::now().format("%Y%m%d_%H%M%S_%3f");
            let bak = file.with_file_name(format!("scratchpads.corrupt.{}.bak", ts));
            let _ = fs::copy(file, &bak);
            Err(format!(
                "CORRUPT_BACKUP:{}:解析草稿箱失败（原文件已自动备份）: {}",
                bak.to_string_lossy(),
                parse_err
            ))
        }
    }
}

fn write_scratchpads_to_path(file: &Path, items: &[ScratchItem]) -> Result<(), String> {
    let json =
        serde_json::to_string_pretty(items).map_err(|e| format!("序列化草稿失败: {}", e))?;
    atomic_write_bytes(file, json.as_bytes())
}

fn upsert_scratchpad_in_file(file: &Path, item: ScratchItem) -> Result<Vec<ScratchItem>, String> {
    let mut existing = match load_scratchpads_from_path(file) {
        Ok(list) => list,
        Err(e) if e.starts_with("CORRUPT_BACKUP:") => {
            // Backup was already created above; start fresh only with the backup safely preserved
            Vec::new()
        }
        Err(e) => return Err(e),
    };
    if let Some(slot) = existing.iter_mut().find(|s| s.id == item.id) {
        *slot = item;
    } else {
        existing.insert(0, item);
    }
    write_scratchpads_to_path(file, &existing)?;
    Ok(existing)
}

fn delete_scratchpads_in_file(file: &Path, ids: &[String]) -> Result<Vec<ScratchItem>, String> {
    let existing = load_scratchpads_from_path(file)?;
    let next: Vec<ScratchItem> = existing
        .into_iter()
        .filter(|s| !ids.iter().any(|id| id == &s.id))
        .collect();
    write_scratchpads_to_path(file, &next)?;
    Ok(next)
}

#[tauri::command]
pub fn load_scratchpads(app: AppHandle) -> Result<Vec<ScratchItem>, String> {
    let _guard = scratch_lock().lock().unwrap_or_else(|e| e.into_inner());
    let file = scratchpad_file(&app)?;
    load_scratchpads_from_path(&file)
}

#[tauri::command]
pub fn save_scratchpads(app: AppHandle, items: Vec<ScratchItem>) -> Result<(), String> {
    let _guard = scratch_lock().lock().unwrap_or_else(|e| e.into_inner());
    let file = scratchpad_file(&app)?;
    write_scratchpads_to_path(&file, &items)?;
    let _ = app.emit("scratchpads-updated", ());
    Ok(())
}

#[tauri::command]
pub fn upsert_scratchpad_item(app: AppHandle, item: ScratchItem) -> Result<Vec<ScratchItem>, String> {
    let _guard = scratch_lock().lock().unwrap_or_else(|e| e.into_inner());
    let file = scratchpad_file(&app)?;
    let updated = upsert_scratchpad_in_file(&file, item)?;
    let _ = app.emit("scratchpads-updated", ());
    Ok(updated)
}

#[tauri::command]
pub fn delete_scratchpad_items(
    app: AppHandle,
    ids: Vec<String>,
) -> Result<Vec<ScratchItem>, String> {
    let _guard = scratch_lock().lock().unwrap_or_else(|e| e.into_inner());
    let file = scratchpad_file(&app)?;
    let updated = delete_scratchpads_in_file(&file, &ids)?;
    let _ = app.emit("scratchpads-updated", ());
    Ok(updated)
}

#[tauri::command]
pub fn save_unsaved_whiteboard(app: AppHandle, id: String, content: String) -> Result<u64, String> {
    let dir = unsaved_boards_dir(&app)?;
    let target = dir.join(format!("{}.npdraw", sanitize_board_id(&id)));
    atomic_write_bytes(&target, content.as_bytes())?;
    Ok(content.len() as u64)
}

#[tauri::command]
pub fn load_unsaved_whiteboard(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let dir = unsaved_boards_dir(&app)?;
    let target = dir.join(format!("{}.npdraw", sanitize_board_id(&id)));
    if !target.exists() {
        return Ok(None);
    }
    let data = fs::read_to_string(&target).map_err(|e| format!("读取未命名画板快照失败: {}", e))?;
    Ok(Some(data))
}

#[tauri::command]
pub fn delete_unsaved_whiteboard(app: AppHandle, id: String) -> Result<(), String> {
    let dir = unsaved_boards_dir(&app)?;
    let target = dir.join(format!("{}.npdraw", sanitize_board_id(&id)));
    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    Ok(())
}

#[tauri::command]
pub fn promote_scratch_to_vault(
    title: String,
    content: String,
    target_dir: String,
) -> Result<String, String> {
    let safe_name: String = title
        .trim()
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    let base = if safe_name.is_empty() {
        "归档笔记".to_string()
    } else {
        safe_name
    };
    let file_name = if base.ends_with(".md") {
        base
    } else {
        format!("{}.md", base)
    };
    let mut target = PathBuf::from(&target_dir).join(&file_name);
    let mut counter = 1;
    while target.exists() {
        let stem = file_name.trim_end_matches(".md");
        target = PathBuf::from(&target_dir).join(format!("{}_{}.md", stem, counter));
        counter += 1;
    }
    atomic_write_bytes(&target, content.as_bytes())?;
    Ok(target.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_corrupt_scratchpad_auto_backup_before_error() {
        let base = std::env::temp_dir().join(format!(
            "np_test_scratch_corrupt_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let file = base.join("scratchpads.json");
        let broken = "[{\"id\":\"s1\",\"title\":\"old\",\"content\":\"IMPORTANT\"";
        fs::write(&file, broken).unwrap();

        let err = load_scratchpads_from_path(&file).unwrap_err();
        assert!(err.starts_with("CORRUPT_BACKUP:"));
        let parts: Vec<&str> = err.splitn(3, ':').collect();
        let bak_path = PathBuf::from(parts[1]);
        assert!(bak_path.exists());
        assert_eq!(fs::read_to_string(&bak_path).unwrap(), broken);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_multi_window_scratchpad_upsert_merges_without_overwrite() {
        let base = std::env::temp_dir().join(format!(
            "np_test_scratch_merge_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let file = base.join("scratchpads.json");

        // Window 1 creates Scratch A
        let a = ScratchItem {
            id: "win1_a".into(),
            title: "A".into(),
            content: "from-win1".into(),
            language: "txt".into(),
            updated_at: "10:00".into(),
            updated_at_ms: Some(1),
        };
        let list1 = upsert_scratchpad_in_file(&file, a).unwrap();
        assert_eq!(list1.len(), 1);

        // Window 2 creates Scratch B without knowing about A -> both must survive!
        let b = ScratchItem {
            id: "win2_b".into(),
            title: "B".into(),
            content: "from-win2".into(),
            language: "txt".into(),
            updated_at: "10:01".into(),
            updated_at_ms: Some(2),
        };
        let list2 = upsert_scratchpad_in_file(&file, b).unwrap();
        assert_eq!(list2.len(), 2);
        assert!(list2.iter().any(|s| s.id == "win1_a" && s.content == "from-win1"));
        assert!(list2.iter().any(|s| s.id == "win2_b" && s.content == "from-win2"));

        let _ = fs::remove_dir_all(&base);
    }
}
