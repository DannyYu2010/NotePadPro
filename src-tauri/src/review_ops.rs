use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewSummary {
    pub target_key: String,
    pub target_name: String,
    pub stroke_count: usize,
    pub comment_count: usize,
    pub unresolved_count: usize,
    pub updated_at: u64,
}

fn fnv1a_64_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in input.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:016x}", hash)
}

fn reviews_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {}", e))?
        .join("reviews");
    fs::create_dir_all(&dir).map_err(|e| format!("创建审阅目录失败: {}", e))?;
    Ok(dir)
}

fn review_file_path_in_dir(dir: &Path, target_key: &str) -> PathBuf {
    dir.join(format!("{}.npreview.json", fnv1a_64_hex(target_key)))
}

fn save_review_to_dir(dir: &Path, target_key: &str, payload_json: &str) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("创建审阅目录失败: {}", e))?;
    let file = review_file_path_in_dir(dir, target_key);

    // Validate JSON and clean up file automatically if empty (zero strokes & zero comments)
    let val: serde_json::Value =
        serde_json::from_str(payload_json).map_err(|e| format!("审阅数据格式错误: {}", e))?;
    let strokes_len = val
        .get("strokes")
        .and_then(|v| v.as_array())
        .map(|a| a.len())
        .unwrap_or(0);
    let comments_len = val
        .get("comments")
        .and_then(|v| v.as_array())
        .map(|a| a.len())
        .unwrap_or(0);

    if strokes_len == 0 && comments_len == 0 {
        if file.exists() {
            let _ = fs::remove_file(&file);
        }
        return Ok(());
    }

    let tmp = file.with_extension("json.tmp");
    fs::write(&tmp, payload_json).map_err(|e| format!("写入审阅临时文件失败: {}", e))?;
    fs::rename(&tmp, &file).map_err(|e| format!("保存审阅记录失败: {}", e))?;
    Ok(())
}

fn load_review_from_dir(dir: &Path, target_key: &str) -> Result<Option<String>, String> {
    let file = review_file_path_in_dir(dir, target_key);
    if !file.exists() {
        return Ok(None);
    }
    let text = fs::read_to_string(&file).map_err(|e| format!("读取审阅记录失败: {}", e))?;
    Ok(Some(text))
}

fn delete_review_in_dir(dir: &Path, target_key: &str) -> Result<(), String> {
    let file = review_file_path_in_dir(dir, target_key);
    if file.exists() {
        fs::remove_file(&file).map_err(|e| format!("删除审阅记录失败: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn review_load(app: AppHandle, target_key: String) -> Result<Option<String>, String> {
    let dir = reviews_dir(&app)?;
    load_review_from_dir(&dir, &target_key)
}

#[tauri::command]
pub fn review_save(app: AppHandle, target_key: String, payload_json: String) -> Result<(), String> {
    let dir = reviews_dir(&app)?;
    save_review_to_dir(&dir, &target_key, &payload_json)
}

#[tauri::command]
pub fn review_delete(app: AppHandle, target_key: String) -> Result<(), String> {
    let dir = reviews_dir(&app)?;
    delete_review_in_dir(&dir, &target_key)
}

#[tauri::command]
pub fn review_list_summaries(app: AppHandle) -> Result<Vec<ReviewSummary>, String> {
    let dir = reviews_dir(&app)?;
    let mut list = Vec::new();
    let entries = match fs::read_dir(&dir) {
        Ok(e) => e,
        Err(_) => return Ok(list),
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("");
        if !name.ends_with(".npreview.json") {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&p) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
            continue;
        };
        let target_key = val
            .get("targetKey")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if target_key.is_empty() {
            continue;
        }
        let target_name = val
            .get("targetName")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let stroke_count = val
            .get("strokes")
            .and_then(|v| v.as_array())
            .map(|a| a.len())
            .unwrap_or(0);
        let comments = val.get("comments").and_then(|v| v.as_array());
        let comment_count = comments.map(|a| a.len()).unwrap_or(0);
        let unresolved_count = comments
            .map(|a| {
                a.iter()
                    .filter(|c| !c.get("resolved").and_then(|r| r.as_bool()).unwrap_or(false))
                    .count()
            })
            .unwrap_or(0);
        let updated_at = val.get("updatedAt").and_then(|v| v.as_u64()).unwrap_or(0);
        if stroke_count > 0 || comment_count > 0 {
            list.push(ReviewSummary {
                target_key,
                target_name,
                stroke_count,
                comment_count,
                unresolved_count,
                updated_at,
            });
        }
    }
    list.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(list)
}

#[tauri::command]
pub fn review_file_fingerprint(path: String) -> Result<String, String> {
    let meta = fs::metadata(&path).map_err(|e| format!("读取文件信息失败: {}", e))?;
    let len = meta.len();
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    Ok(format!("{}:{}", len, mtime_ms))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_review_save_load_and_auto_cleanup_when_empty() {
        let dir = std::env::temp_dir().join(format!(
            "notepadpro_review_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);

        let key = "/workspace/demo/msg_frame_header.h";
        let payload = r##"{
            "version": 1,
            "targetKey": "/workspace/demo/msg_frame_header.h",
            "targetName": "msg_frame_header.h",
            "updatedAt": 1735200000000,
            "strokes": [{"id":"s1","pageKey":"doc","brush":"pen","color":"#ef4444","size":3,"opacity":1,"points":[{"x":10,"y":20,"p":0.7}]}],
            "comments": [{"id":"c1","pageKey":"doc","anchorType":"line","lineStart":90,"lineEnd":90,"tag":"question","text":"Check bounds","resolved":false,"createdAt":1,"updatedAt":1}]
        }"##;
        save_review_to_dir(&dir, key, payload).unwrap();
        let loaded = load_review_from_dir(&dir, key).unwrap();
        assert!(loaded.is_some());
        assert!(loaded.unwrap().contains("Check bounds"));

        // Saving empty strokes + comments auto-deletes the review file
        let empty = r#"{"version":1,"targetKey":"/workspace/demo/msg_frame_header.h","targetName":"msg_frame_header.h","updatedAt":1735200001000,"strokes":[],"comments":[]}"#;
        save_review_to_dir(&dir, key, empty).unwrap();
        assert!(load_review_from_dir(&dir, key).unwrap().is_none());

        let _ = fs::remove_dir_all(&dir);
    }
}
