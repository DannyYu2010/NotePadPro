use crate::encoding::atomic_write_bytes;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::process::Command;
use chrono::Local;
use ignore::WalkBuilder;
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeNode {
    pub name: String,
    pub display_name: String,
    pub path: String,
    pub is_dir: bool,
    pub ext: String,
    pub children: Option<Vec<TreeNode>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub relative_path: String,
    pub file_name: String,
    pub line_number: usize,
    pub line_text: String,
    pub match_start: usize,
    pub match_end: usize,
}

fn should_hide_in_vault(name: &str, is_dir: bool) -> bool {
    if name.starts_with('.') {
        return true; // hides .git, .DS_Store, .notepadpro, .assets
    }
    if is_dir {
        matches!(
            name,
            "node_modules" | "target" | ".assets" | "_assets" | "assets" | "__pycache__"
        )
    } else {
        matches!(name, "Thumbs.db" | "desktop.ini")
    }
}

fn should_hide_in_code(name: &str, is_dir: bool) -> bool {
    if is_dir {
        matches!(
            name,
            ".git" | "node_modules" | "target" | "dist" | ".next" | "__pycache__" | ".venv"
        )
    } else {
        matches!(name, ".DS_Store" | "Thumbs.db")
    }
}

fn natural_cmp(a: &str, b: &str) -> Ordering {
    a.to_lowercase().cmp(&b.to_lowercase())
}

fn build_tree_recursive(dir: &Path, mode: &str, depth: usize) -> Result<Vec<TreeNode>, String> {
    if depth > 12 {
        return Ok(Vec::new());
    }

    let entries = fs::read_dir(dir).map_err(|e| format!("无法读取目录 {}: {}", dir.display(), e))?;
    let mut nodes: Vec<TreeNode> = Vec::new();

    for entry_res in entries {
        let entry = match entry_res {
            Ok(e) => e,
            Err(_) => continue,
        };
        let path = entry.path();
        let file_name = entry.file_name().to_string_lossy().to_string();
        let is_dir = path.is_dir();

        if mode == "vault" && should_hide_in_vault(&file_name, is_dir) {
            continue;
        }
        if mode != "vault" && should_hide_in_code(&file_name, is_dir) {
            continue;
        }

        let ext = if is_dir {
            String::new()
        } else {
            path.extension()
                .map(|e| e.to_string_lossy().to_lowercase())
                .unwrap_or_default()
        };

        // In Vault mode, hide .md and .npdraw extensions for crisp reading experience
        let display_name = if mode == "vault" && !is_dir && (ext == "md" || ext == "npdraw") {
            path.file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| file_name.clone())
        } else {
            file_name.clone()
        };

        let children = if is_dir {
            Some(build_tree_recursive(&path, mode, depth + 1)?)
        } else {
            None
        };

        nodes.push(TreeNode {
            name: file_name,
            display_name,
            path: path.to_string_lossy().to_string(),
            is_dir,
            ext,
            children,
        });
    }

    nodes.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        _ => natural_cmp(&a.display_name, &b.display_name),
    });

    Ok(nodes)
}

#[tauri::command]
pub fn get_path_kind(path: String) -> String {
    let p = Path::new(&path);
    if !p.exists() {
        "missing".to_string()
    } else if p.is_dir() {
        "dir".to_string()
    } else {
        "file".to_string()
    }
}

#[tauri::command]
pub fn reveal_in_folder(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("路径不存在: {}", path));
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("无法在访达中显示: {}", e))?;
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", path))
            .spawn()
            .map_err(|e| format!("无法在资源管理器中显示: {}", e))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = if p.is_dir() {
            p
        } else {
            p.parent().unwrap_or(p)
        };
        std::process::Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("无法打开目录: {}", e))?;
    }

    Ok(())
}

#[tauri::command]
pub fn save_binary_base64(path: String, data_base64: String) -> Result<u64, String> {
    let raw_b64 = data_base64
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&data_base64);
    let bytes = STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("Base64 解码失败: {}", e))?;

    if bytes.is_empty() {
        return Err("拒绝写入空文件，已保护原文件不受损坏".to_string());
    }

    let target = Path::new(&path);
    if target
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("pdf"))
        .unwrap_or(false)
    {
        if bytes.len() < 100 || !bytes.starts_with(b"%PDF-") {
            return Err("生成的 PDF 数据校验失败，已中止保存并保护原文件".to_string());
        }
    }

    atomic_write_bytes(target, &bytes)?;

    Ok(bytes.len() as u64)
}

#[tauri::command]
pub fn read_dir_tree(root_path: String, mode: String) -> Result<Vec<TreeNode>, String> {
    let root = Path::new(&root_path);
    if !root.exists() || !root.is_dir() {
        return Err(format!("目录不存在或不可访问: {}", root_path));
    }
    build_tree_recursive(root, &mode, 0)
}

#[tauri::command]
pub fn create_file(parent_dir: String, name: String, initial_content: Option<String>) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.contains('/') || trimmed.contains('\\') {
        return Err("文件名不合法".to_string());
    }
    let target = PathBuf::from(&parent_dir).join(trimmed);
    if target.exists() {
        return Err(format!("文件已存在: {}", trimmed));
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {}", e))?;
    }
    let content = initial_content.unwrap_or_default();
    atomic_write_bytes(&target, content.as_bytes())?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub fn create_folder(parent_dir: String, name: String) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.contains('/') || trimmed.contains('\\') {
        return Err("文件夹名不合法".to_string());
    }
    let target = PathBuf::from(&parent_dir).join(trimmed);
    if target.exists() {
        return Err(format!("文件夹已存在: {}", trimmed));
    }
    fs::create_dir_all(&target).map_err(|e| format!("创建文件夹失败: {}", e))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub fn rename_entry(old_path: String, new_name: String) -> Result<String, String> {
    let trimmed = new_name.trim();
    if trimmed.is_empty() || trimmed.contains('/') || trimmed.contains('\\') {
        return Err("名称不合法".to_string());
    }
    let old = Path::new(&old_path);
    let parent = old.parent().ok_or("无法获取上级目录")?;
    let new_path = parent.join(trimmed);
    if new_path.exists() {
        return Err(format!("目标已存在: {}", trimmed));
    }
    fs::rename(old, &new_path).map_err(|e| format!("重命名失败: {}", e))?;
    Ok(new_path.to_string_lossy().to_string())
}

fn move_to_system_trash(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        if Path::new("/usr/bin/trash").exists() {
            let status = Command::new("/usr/bin/trash")
                .arg(path)
                .status()
                .map_err(|e| format!("TRASH_UNAVAILABLE:调用系统废纸篓失败: {}", e))?;
            if status.success() {
                return Ok(());
            }
        }
        // Fallback: AppleScript Finder delete (supports external volumes)
        let escaped = path
            .to_string_lossy()
            .replace('\\', "\\\\")
            .replace('"', "\\\"");
        let status = Command::new("osascript")
            .args([
                "-e",
                &format!("tell application \"Finder\" to delete POSIX file \"{}\"", escaped),
            ])
            .status()
            .map_err(|e| format!("TRASH_UNAVAILABLE:无法移入废纸篓: {}", e))?;
        if status.success() {
            return Ok(());
        }
        return Err("TRASH_UNAVAILABLE:当前路径无法移入 macOS 废纸篓".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let is_dir = path.is_dir();
        let ps_path = path.to_string_lossy().replace('\'', "''");
        let script = if is_dir {
            format!(
                "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory('{}','OnlyErrorDialogs','SendToRecycleBin')",
                ps_path
            )
        } else {
            format!(
                "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('{}','OnlyErrorDialogs','SendToRecycleBin')",
                ps_path
            )
        };
        let status = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("TRASH_UNAVAILABLE:调用系统回收站失败: {}", e))?;
        if status.success() {
            return Ok(());
        }
        return Err("TRASH_UNAVAILABLE:无法移入 Windows 回收站".to_string());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(status) = Command::new("gio").args(["trash", &path.to_string_lossy()]).status() {
            if status.success() {
                return Ok(());
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            let trash_root = std::env::var("XDG_DATA_HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|_| PathBuf::from(home).join(".local/share"))
                .join("Trash");
            let files_dir = trash_root.join("files");
            let info_dir = trash_root.join("info");
            if fs::create_dir_all(&files_dir).is_ok() && fs::create_dir_all(&info_dir).is_ok() {
                let base_name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| "item".to_string());
                let ts = chrono::Utc::now().timestamp_millis();
                let mut dest_name = base_name.clone();
                if files_dir.join(&dest_name).exists() {
                    dest_name = format!("{}.{}", base_name, ts);
                }
                let dest = files_dir.join(&dest_name);
                if fs::rename(path, &dest).is_ok() {
                    let del_date = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S");
                    let info = format!(
                        "[Trash Info]\nPath={}\nDeletionDate={}\n",
                        path.to_string_lossy(),
                        del_date
                    );
                    let _ = fs::write(info_dir.join(format!("{}.trashinfo", dest_name)), info);
                    return Ok(());
                }
            }
        }
        return Err("TRASH_UNAVAILABLE:当前环境不支持移入回收站".to_string());
    }
}

#[tauri::command]
pub fn read_system_clipboard_text() -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        #[link(name = "user32")]
        extern "system" {
            fn OpenClipboard(hwnd_new_owner: *mut std::ffi::c_void) -> i32;
            fn CloseClipboard() -> i32;
            fn GetClipboardData(format: u32) -> *mut std::ffi::c_void;
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn GlobalLock(hmem: *mut std::ffi::c_void) -> *const u16;
            fn GlobalUnlock(hmem: *mut std::ffi::c_void) -> i32;
            fn GlobalSize(hmem: *mut std::ffi::c_void) -> usize;
        }
        const CF_UNICODETEXT: u32 = 13;

        unsafe {
            let mut opened = false;
            for _ in 0..5 {
                if OpenClipboard(std::ptr::null_mut()) != 0 {
                    opened = true;
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            if !opened {
                return Err("无法打开系统剪贴板".to_string());
            }

            let mut text = String::new();
            let handle = GetClipboardData(CF_UNICODETEXT);
            if !handle.is_null() {
                let max_u16 = GlobalSize(handle) / 2;
                let ptr = GlobalLock(handle);
                if !ptr.is_null() && max_u16 > 0 {
                    let slice = std::slice::from_raw_parts(ptr, max_u16);
                    let len = slice.iter().position(|&c| c == 0).unwrap_or(max_u16);
                    text = String::from_utf16_lossy(&slice[..len]);
                    GlobalUnlock(handle);
                }
            }
            CloseClipboard();
            return Ok(text);
        }
    }

    #[cfg(target_os = "macos")]
    {
        let out = Command::new("/usr/bin/pbpaste")
            .env("LANG", "en_US.UTF-8")
            .env("LC_ALL", "en_US.UTF-8")
            .output()
            .map_err(|e| format!("读取系统剪贴板失败: {}", e))?;
        if out.status.success() {
            return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
        }
        return Ok(String::new());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for (bin, args) in [
            ("wl-paste", &["-n"][..]),
            ("xclip", &["-o", "-selection", "clipboard"][..]),
            ("xsel", &["-ob"][..]),
        ] {
            if let Ok(out) = Command::new(bin).args(args).output() {
                if out.status.success() {
                    return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
                }
            }
        }
        return Ok(String::new());
    }
}

#[tauri::command]
pub fn delete_entry(path: String, permanent: Option<bool>) -> Result<String, String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Ok("missing".to_string());
    }
    if !permanent.unwrap_or(false) {
        move_to_system_trash(p)?;
        return Ok("trashed".to_string());
    }
    if p.is_dir() {
        fs::remove_dir_all(p).map_err(|e| format!("永久删除目录失败: {}", e))?;
    } else {
        fs::remove_file(p).map_err(|e| format!("永久删除文件失败: {}", e))?;
    }
    Ok("deleted".to_string())
}

/// Move a file or folder to another directory.
/// When moving a `.md` file across folders, automatically migrate referenced `.assets/` images so links never break!
#[tauri::command]
pub fn move_entry(src_path: String, target_dir: String) -> Result<String, String> {
    let src = Path::new(&src_path);
    let dest_dir = Path::new(&target_dir);
    if !src.exists() {
        return Err("源文件不存在".to_string());
    }
    if !dest_dir.is_dir() {
        return Err("目标路径不是目录".to_string());
    }
    let file_name = src.file_name().ok_or("无效路径")?;
    let dest_path = dest_dir.join(file_name);
    if dest_path == src {
        return Ok(src_path);
    }
    if dest_path.exists() {
        return Err("目标目录中已存在同名文件或文件夹".to_string());
    }
    if src.is_dir() && dest_dir.starts_with(src) {
        return Err("不能将目录移动到其自身子目录中".to_string());
    }

    // If moving a Markdown file across directories, copy referenced .assets/ images alongside it
    if src.is_file() && src.extension().and_then(|e| e.to_str()) == Some("md") {
        if let (Some(old_parent), Ok(md_text)) = (src.parent(), fs::read_to_string(src)) {
            if old_parent != dest_dir {
                if let Ok(re) = RegexBuilder::new(r"!\[[^\]]*\]\((\.assets/[^)\s]+)\)").build() {
                    let dest_assets = dest_dir.join(".assets");
                    for caps in re.captures_iter(&md_text) {
                        if let Some(rel_match) = caps.get(1) {
                            let rel = rel_match.as_str();
                            let old_img = old_parent.join(rel);
                            if old_img.is_file() {
                                if let Some(img_name) = old_img.file_name() {
                                    let _ = fs::create_dir_all(&dest_assets);
                                    let new_img = dest_assets.join(img_name);
                                    let _ = fs::copy(&old_img, &new_img);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    fs::rename(src, &dest_path).map_err(|e| format!("移动失败: {}", e))?;
    Ok(dest_path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn save_pasted_image(note_path: String, image_base64: String, ext: Option<String>) -> Result<String, String> {
    let note = Path::new(&note_path);
    let parent = note.parent().ok_or("无法确定笔记所在目录")?;
    let assets_dir = parent.join(".assets");
    fs::create_dir_all(&assets_dir).map_err(|e| format!("创建 .assets 目录失败: {}", e))?;

    let clean_ext = ext.unwrap_or_else(|| "png".to_string()).replace('.', "");
    let filename = format!("img_{}.{}", Local::now().format("%Y%m%d_%H%M%S_%3f"), clean_ext);
    let target = assets_dir.join(&filename);

    let raw_b64 = image_base64
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&image_base64);
    let bytes = STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("图片 Base64 解码失败: {}", e))?;

    fs::write(&target, bytes).map_err(|e| format!("保存图片失败: {}", e))?;
    Ok(format!(".assets/{}", filename))
}

fn matches_file_filter(file_name: &str, filter: &str) -> bool {
    let trimmed = filter.trim();
    if trimmed.is_empty() {
        return true;
    }
    let lower_name = file_name.to_lowercase();
    for raw_part in trimmed.split(|c| c == ',' || c == ';' || c == ' ') {
        let part = raw_part.trim().to_lowercase();
        if part.is_empty() {
            continue;
        }
        if let Some(ext_suffix) = part.strip_prefix("*.") {
            if lower_name.ends_with(&format!(".{}", ext_suffix)) {
                return true;
            }
        } else if lower_name.contains(&part) {
            return true;
        }
    }
    false
}

#[tauri::command]
pub fn search_in_directory(
    root_path: String,
    query: String,
    case_sensitive: Option<bool>,
    whole_word: Option<bool>,
    use_regex: Option<bool>,
    fuzzy: Option<bool>,
    file_filter: Option<String>,
    max_results: Option<usize>,
) -> Result<Vec<SearchHit>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }

    let limit = max_results.unwrap_or(400);
    let case_sens = case_sensitive.unwrap_or(false);
    let is_whole = whole_word.unwrap_or(false);
    let is_regex = use_regex.unwrap_or(false);
    let is_fuzzy = fuzzy.unwrap_or(false);
    let filter_str = file_filter.unwrap_or_default();

    let mut pattern = if is_regex {
        q.to_string()
    } else if is_fuzzy {
        // Fuzzy subsequence match within a tight span (e.g. "rmrt" -> "remote_restart")
        let chars: Vec<String> = q
            .chars()
            .filter(|c| !c.is_whitespace())
            .map(|c| regex::escape(&c.to_string()))
            .collect();
        if chars.is_empty() {
            return Ok(Vec::new());
        }
        chars.join(r"[^\n]{0,12}?")
    } else {
        regex::escape(q)
    };

    if is_whole && !is_fuzzy {
        pattern = format!(r"\b(?:{})\b", pattern);
    }

    let re = RegexBuilder::new(&pattern)
        .case_insensitive(!case_sens)
        .build()
        .map_err(|e| format!("正则表达式无效: {}", e))?;

    let root = Path::new(&root_path);
    let mut hits: Vec<SearchHit> = Vec::new();

    let walker = WalkBuilder::new(root)
        .hidden(true)
        .git_ignore(true)
        .max_depth(Some(14))
        .build();

    for entry_res in walker {
        if hits.len() >= limit {
            break;
        }
        let entry = match entry_res {
            Ok(e) => e,
            Err(_) => continue,
        };
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let path_str = path.to_string_lossy();
        if path_str.contains("/.idea/")
            || path_str.contains("/node_modules/")
            || path_str.contains("/target/")
            || path_str.contains("/.git/")
        {
            continue;
        }

        let file_name = path
            .file_name()
            .map(|f| f.to_string_lossy().to_string())
            .unwrap_or_default();

        if !matches_file_filter(&file_name, &filter_str) {
            continue;
        }

        if let Ok(meta) = fs::metadata(path) {
            if meta.len() > 6 * 1024 * 1024 {
                continue;
            }
        }
        let ext = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if matches!(
            ext.as_str(),
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "ico" | "icns" | "pdf" | "zip" | "exe" | "dylib" | "so" | "woff2" | "o" | "a" | "pyc" | "db" | "sqlite"
        ) {
            continue;
        }

        let content = match fs::read_to_string(path) {
            Ok(c) => c,
            Err(_) => continue,
        };

        let rel = path
            .strip_prefix(root)
            .unwrap_or(path)
            .to_string_lossy()
            .to_string();

        for (idx, line) in content.lines().enumerate() {
            if let Some(m) = re.find(line) {
                // Convert byte offsets to char offsets so JS string slicing never corrupts Chinese!
                let char_start = line[..m.start()].chars().count();
                let char_end = line[..m.end()].chars().count();
                let snippet: String = line.chars().take(220).collect();
                hits.push(SearchHit {
                    path: path.to_string_lossy().to_string(),
                    relative_path: rel.clone(),
                    file_name: file_name.clone(),
                    line_number: idx + 1,
                    line_text: snippet,
                    match_start: char_start,
                    match_end: char_end,
                });
                if hits.len() >= limit {
                    break;
                }
            }
        }
    }

    Ok(hits)
}
