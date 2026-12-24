use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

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

#[tauri::command]
pub fn load_scratchpads(app: AppHandle) -> Result<Vec<ScratchItem>, String> {
    let file = scratchpad_file(&app)?;
    if !file.exists() {
        return Ok(Vec::new());
    }
    let data = fs::read_to_string(&file).map_err(|e| format!("读取草稿箱失败: {}", e))?;
    serde_json::from_str(&data).map_err(|e| format!("解析草稿箱失败: {}", e))
}

#[tauri::command]
pub fn save_scratchpads(app: AppHandle, items: Vec<ScratchItem>) -> Result<(), String> {
    let file = scratchpad_file(&app)?;
    let tmp = file.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(&items).map_err(|e| format!("序列化草稿失败: {}", e))?;
    fs::write(&tmp, json).map_err(|e| format!("写入临时草稿失败: {}", e))?;
    fs::rename(&tmp, &file).map_err(|e| format!("原子落盘草稿失败: {}", e))?;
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
    fs::write(&target, content).map_err(|e| format!("归档到文档库失败: {}", e))?;
    Ok(target.to_string_lossy().to_string())
}
