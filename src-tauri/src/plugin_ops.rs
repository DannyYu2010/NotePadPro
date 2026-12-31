use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub name_en: Option<String>,
    pub version: String,
    pub description: String,
    #[serde(default)]
    pub description_en: Option<String>,
    #[serde(default)]
    pub author: String,
    #[serde(default = "default_entry")]
    pub entry: String,
    #[serde(default)]
    pub style: Option<String>,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
}

fn default_entry() -> String {
    "main.js".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PluginRecordMeta {
    enabled: bool,
    source: String, // "official" | "community" | "local"
    #[serde(default)]
    dev_source_path: Option<String>,
    installed_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPluginPayload {
    pub manifest: PluginManifest,
    pub enabled: bool,
    pub source: String,
    pub dev_source_path: Option<String>,
    pub installed_at: i64,
    pub code: String,
    pub css: Option<String>,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VcsExecResult {
    pub ok: bool,
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
    pub missing_cli: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VcsProbeResult {
    pub available: bool,
    pub resolved_path: Option<String>,
    pub version: Option<String>,
    pub os: String,
    pub searched_paths: Vec<String>,
    pub install_cmd: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirCompareItem {
    pub rel_path: String,
    pub status: String, // "same" | "modified" | "left_only" | "right_only"
    pub left_path: Option<String>,
    pub right_path: Option<String>,
    pub left_size: u64,
    pub right_size: u64,
}

/// Resolves a portable `plugins/` directory located beside the executable (Windows/Linux)
/// or beside the `.app` bundle (macOS) when extracted from a Portable ZIP archive.
fn resolve_portable_plugins_dir_from_exe(exe_path: &Path) -> Option<PathBuf> {
    let exe_dir = exe_path.parent()?;

    // 1. Direct sibling `plugins/` next to executable (Windows/Linux Portable ZIP: NotePadPro.exe + plugins/)
    let direct = exe_dir.join("plugins");
    if direct.is_dir() {
        return Some(direct);
    }

    // 2. macOS `.app` bundle layout: <portable_dir>/NotePadPro.app/Contents/MacOS/notepad-pro
    if exe_dir.file_name().and_then(|s| s.to_str()) == Some("MacOS") {
        if let Some(contents_dir) = exe_dir.parent() {
            if contents_dir.file_name().and_then(|s| s.to_str()) == Some("Contents") {
                if let Some(app_bundle_dir) = contents_dir.parent() {
                    if app_bundle_dir
                        .extension()
                        .and_then(|s| s.to_str())
                        .map(|e| e.eq_ignore_ascii_case("app"))
                        .unwrap_or(false)
                    {
                        if let Some(bundle_parent) = app_bundle_dir.parent() {
                            let beside_app = bundle_parent.join("plugins");
                            if beside_app.is_dir() {
                                return Some(beside_app);
                            }
                        }
                    }
                }
            }
        }
    }

    None
}

fn is_dir_writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".np-write-probe-{}", std::process::id()));
    match fs::File::create(&probe) {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// Seeds pre-packaged official plugins from a read-only system bundle directory
/// (e.g. `/opt/NotePadPro/bundled-plugins` in the Kylin V10 Full-Plugins `.deb`)
/// into the user's writable `app_data_dir/plugins` directory if missing.
fn seed_bundled_plugins_if_needed(bundled_dir: &Path, user_plugins_dir: &Path) {
    let Ok(entries) = fs::read_dir(bundled_dir) else {
        return;
    };
    let _ = fs::create_dir_all(user_plugins_dir);
    for entry in entries.flatten() {
        let src = entry.path();
        if !src.is_dir() || !src.join("manifest.json").is_file() {
            continue;
        }
        let name = entry.file_name();
        let dst = user_plugins_dir.join(&name);
        if !dst.join("manifest.json").is_file() {
            let _ = copy_dir_recursive(&src, &dst);
        }
    }
}

fn plugins_root_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let mut readonly_seed_dir: Option<PathBuf> = None;

    // 1. Explicit portable plugins directory (e.g. Kylin/Linux Portable tarball launcher)
    if let Ok(env_portable) = std::env::var("NOTEPADPRO_PORTABLE_PLUGINS") {
        let p = PathBuf::from(env_portable.trim());
        if p.is_dir() {
            if is_dir_writable(&p) {
                return Ok(p);
            }
            readonly_seed_dir = Some(p);
        }
    }

    // 2. Sibling `plugins/` directory beside the executable or `.app` bundle
    if readonly_seed_dir.is_none() {
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(portable_dir) = resolve_portable_plugins_dir_from_exe(&exe_path) {
                if is_dir_writable(&portable_dir) {
                    return Ok(portable_dir);
                }
                readonly_seed_dir = Some(portable_dir);
            }
        }
    }

    // 3. Explicit read-only bundled plugins directory (e.g. `/opt/NotePadPro/bundled-plugins`)
    if readonly_seed_dir.is_none() {
        if let Ok(env_bundled) = std::env::var("NOTEPADPRO_BUNDLED_PLUGINS") {
            let p = PathBuf::from(env_bundled.trim());
            if p.is_dir() {
                readonly_seed_dir = Some(p);
            }
        }
    }

    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {}", e))?;
    let dir = base.join("plugins");
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建插件目录: {}", e))?;

    if let Some(seed) = readonly_seed_dir {
        seed_bundled_plugins_if_needed(&seed, &dir);
    }

    Ok(dir)
}

fn sanitize_plugin_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err("插件 ID 长度不合法".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err("插件 ID 只能包含字母、数字、-、_ 和 .".to_string());
    }
    if trimmed.contains("..") {
        return Err("插件 ID 不允许包含 ..".to_string());
    }
    Ok(trimmed.to_string())
}

fn meta_path(plugin_dir: &Path) -> PathBuf {
    plugin_dir.join(".np-meta.json")
}

fn read_meta(plugin_dir: &Path) -> PluginRecordMeta {
    fs::read_to_string(meta_path(plugin_dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(PluginRecordMeta {
            enabled: true,
            source: "local".to_string(),
            dev_source_path: None,
            installed_at: chrono::Utc::now().timestamp_millis(),
        })
}

fn write_meta(plugin_dir: &Path, meta: &PluginRecordMeta) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(meta).map_err(|e| e.to_string())?;
    fs::write(meta_path(plugin_dir), raw).map_err(|e| format!("写入插件元数据失败: {}", e))
}

fn dir_size_bytes(path: &Path) -> u64 {
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                total += dir_size_bytes(&p);
            } else if let Ok(md) = entry.metadata() {
                total += md.len();
            }
        }
    }
    total
}

fn load_plugin_from_dir(plugin_dir: &Path) -> Result<InstalledPluginPayload, String> {
    let manifest_raw = fs::read_to_string(plugin_dir.join("manifest.json"))
        .map_err(|e| format!("缺少或无法读取 manifest.json: {}", e))?;
    let manifest: PluginManifest =
        serde_json::from_str(&manifest_raw).map_err(|e| format!("manifest.json 格式错误: {}", e))?;
    let _ = sanitize_plugin_id(&manifest.id)?;

    let entry_rel = manifest.entry.trim_start_matches('/').replace('\\', "/");
    if entry_rel.contains("..") {
        return Err("插件入口路径不合法".to_string());
    }
    let code = fs::read_to_string(plugin_dir.join(&entry_rel))
        .map_err(|e| format!("无法读取插件入口 {}: {}", entry_rel, e))?;

    let css = manifest.style.as_ref().and_then(|s| {
        let rel = s.trim_start_matches('/').replace('\\', "/");
        if rel.contains("..") {
            return None;
        }
        fs::read_to_string(plugin_dir.join(rel)).ok()
    });

    let meta = read_meta(plugin_dir);
    let size_bytes = dir_size_bytes(plugin_dir);

    Ok(InstalledPluginPayload {
        manifest,
        enabled: meta.enabled,
        source: meta.source,
        dev_source_path: meta.dev_source_path,
        installed_at: meta.installed_at,
        code,
        css,
        size_bytes,
    })
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("创建目录失败: {}", e))?;
    for entry in fs::read_dir(src).map_err(|e| format!("读取目录失败: {}", e))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str == ".git" || name_str == "node_modules" || name_str == ".DS_Store" {
            continue;
        }
        let src_path = entry.path();
        let dst_path = dst.join(&name);
        if src_path.is_dir() {
            copy_dir_recursive(&src_path, &dst_path)?;
        } else {
            fs::copy(&src_path, &dst_path).map_err(|e| format!("复制文件失败: {}", e))?;
        }
    }
    Ok(())
}

fn install_zip_bytes(
    app: &AppHandle,
    bytes: &[u8],
    source: &str,
) -> Result<InstalledPluginPayload, String> {
    let cursor = Cursor::new(bytes);
    let mut archive = ZipArchive::new(cursor).map_err(|e| format!("无效的插件压缩包: {}", e))?;

    // Find manifest.json (supports either root manifest.json or single top-level folder/manifest.json)
    let mut manifest_entry_name: Option<String> = None;
    let mut root_prefix = String::new();
    for i in 0..archive.len() {
        let f = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = f.name().replace('\\', "/");
        if name == "manifest.json" {
            manifest_entry_name = Some(name);
            root_prefix.clear();
            break;
        }
        if name.ends_with("/manifest.json") && name.matches('/').count() == 1 {
            if let Some(prefix) = name.strip_suffix("manifest.json") {
                manifest_entry_name = Some(name.clone());
                root_prefix = prefix.to_string();
            }
        }
    }

    let manifest_name = manifest_entry_name.ok_or_else(|| "插件包中未找到 manifest.json".to_string())?;
    let mut manifest_str = String::new();
    archive
        .by_name(&manifest_name)
        .map_err(|e| e.to_string())?
        .read_to_string(&mut manifest_str)
        .map_err(|e| format!("读取 manifest.json 失败: {}", e))?;

    let manifest: PluginManifest =
        serde_json::from_str(&manifest_str).map_err(|e| format!("manifest.json 格式错误: {}", e))?;
    let plugin_id = sanitize_plugin_id(&manifest.id)?;

    let target_dir = plugins_root_dir(app)?.join(&plugin_id);
    if target_dir.exists() {
        let _ = fs::remove_dir_all(&target_dir);
    }
    fs::create_dir_all(&target_dir).map_err(|e| format!("创建插件目录失败: {}", e))?;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let raw_name = entry.name().replace('\\', "/");
        if raw_name.contains("__MACOSX") || raw_name.ends_with(".DS_Store") {
            continue;
        }
        let rel = if !root_prefix.is_empty() {
            match raw_name.strip_prefix(&root_prefix) {
                Some(r) => r,
                None => continue,
            }
        } else {
            raw_name.as_str()
        };
        if rel.is_empty() || rel.starts_with('/') || rel.contains("..") {
            continue;
        }
        let out_path = target_dir.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| e.to_string())?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut buf = Vec::new();
            entry.read_to_end(&mut buf).map_err(|e| e.to_string())?;
            fs::write(&out_path, buf).map_err(|e| format!("解压插件文件失败: {}", e))?;
        }
    }

    let meta = PluginRecordMeta {
        enabled: true,
        source: source.to_string(),
        dev_source_path: None,
        installed_at: chrono::Utc::now().timestamp_millis(),
    };
    write_meta(&target_dir, &meta)?;
    load_plugin_from_dir(&target_dir)
}

#[tauri::command]
pub fn plugin_list_installed(app: AppHandle) -> Result<Vec<InstalledPluginPayload>, String> {
    let root = plugins_root_dir(&app)?;
    let mut out = Vec::new();
    for entry in fs::read_dir(&root).map_err(|e| e.to_string())?.flatten() {
        let p = entry.path();
        if p.is_dir() && p.join("manifest.json").exists() {
            if let Ok(payload) = load_plugin_from_dir(&p) {
                out.push(payload);
            }
        }
    }
    out.sort_by(|a, b| a.manifest.id.cmp(&b.manifest.id));
    Ok(out)
}

#[tauri::command]
pub fn plugin_install_files(
    app: AppHandle,
    manifest_json: String,
    code: String,
    css: Option<String>,
    source: String,
) -> Result<InstalledPluginPayload, String> {
    let manifest: PluginManifest =
        serde_json::from_str(&manifest_json).map_err(|e| format!("manifest.json 格式错误: {}", e))?;
    let plugin_id = sanitize_plugin_id(&manifest.id)?;
    let target_dir = plugins_root_dir(&app)?.join(&plugin_id);
    if target_dir.exists() {
        let _ = fs::remove_dir_all(&target_dir);
    }
    fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;

    fs::write(target_dir.join("manifest.json"), &manifest_json)
        .map_err(|e| format!("写入 manifest.json 失败: {}", e))?;
    let entry_rel = manifest.entry.trim_start_matches('/').replace('\\', "/");
    if entry_rel.contains("..") {
        return Err("插件入口路径不合法".to_string());
    }
    let entry_path = target_dir.join(&entry_rel);
    if let Some(parent) = entry_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&entry_path, &code).map_err(|e| format!("写入入口文件失败: {}", e))?;

    if let (Some(style_rel), Some(css_text)) = (&manifest.style, &css) {
        let clean_rel = style_rel.trim_start_matches('/').replace('\\', "/");
        if !clean_rel.contains("..") {
            let style_path = target_dir.join(clean_rel);
            if let Some(parent) = style_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            fs::write(&style_path, css_text).map_err(|e| format!("写入样式失败: {}", e))?;
        }
    }

    let meta = PluginRecordMeta {
        enabled: true,
        source,
        dev_source_path: None,
        installed_at: chrono::Utc::now().timestamp_millis(),
    };
    write_meta(&target_dir, &meta)?;
    load_plugin_from_dir(&target_dir)
}

#[tauri::command]
pub fn plugin_install_from_zip(
    app: AppHandle,
    zip_path: String,
    source: Option<String>,
) -> Result<InstalledPluginPayload, String> {
    let bytes = fs::read(&zip_path).map_err(|e| format!("读取插件压缩包失败: {}", e))?;
    install_zip_bytes(&app, &bytes, source.as_deref().unwrap_or("local"))
}

#[tauri::command]
pub fn plugin_install_from_zip_base64(
    app: AppHandle,
    zip_base64: String,
    source: Option<String>,
) -> Result<InstalledPluginPayload, String> {
    let bytes = STANDARD
        .decode(zip_base64.trim())
        .map_err(|e| format!("插件数据解码失败: {}", e))?;
    install_zip_bytes(&app, &bytes, source.as_deref().unwrap_or("community"))
}

#[tauri::command]
pub fn plugin_install_from_folder(
    app: AppHandle,
    folder_path: String,
) -> Result<InstalledPluginPayload, String> {
    let src = Path::new(&folder_path);
    let manifest_raw = fs::read_to_string(src.join("manifest.json"))
        .map_err(|_| "所选目录中未找到 manifest.json".to_string())?;
    let manifest: PluginManifest =
        serde_json::from_str(&manifest_raw).map_err(|e| format!("manifest.json 格式错误: {}", e))?;
    let plugin_id = sanitize_plugin_id(&manifest.id)?;

    let target_dir = plugins_root_dir(&app)?.join(&plugin_id);
    if target_dir.exists() {
        let _ = fs::remove_dir_all(&target_dir);
    }
    copy_dir_recursive(src, &target_dir)?;

    let meta = PluginRecordMeta {
        enabled: true,
        source: "local".to_string(),
        dev_source_path: Some(folder_path),
        installed_at: chrono::Utc::now().timestamp_millis(),
    };
    write_meta(&target_dir, &meta)?;
    load_plugin_from_dir(&target_dir)
}

#[tauri::command]
pub fn plugin_reload_local(
    app: AppHandle,
    plugin_id: String,
) -> Result<InstalledPluginPayload, String> {
    let clean_id = sanitize_plugin_id(&plugin_id)?;
    let target_dir = plugins_root_dir(&app)?.join(&clean_id);
    if !target_dir.exists() {
        return Err("插件不存在".to_string());
    }
    let meta = read_meta(&target_dir);
    if let Some(ref src_str) = meta.dev_source_path {
        let src = Path::new(src_str);
        if src.join("manifest.json").exists() {
            let _ = fs::remove_dir_all(&target_dir);
            copy_dir_recursive(src, &target_dir)?;
            write_meta(&target_dir, &meta)?;
        }
    }
    load_plugin_from_dir(&target_dir)
}

#[tauri::command]
pub fn plugin_set_enabled(
    app: AppHandle,
    plugin_id: String,
    enabled: bool,
) -> Result<(), String> {
    let clean_id = sanitize_plugin_id(&plugin_id)?;
    let target_dir = plugins_root_dir(&app)?.join(&clean_id);
    if !target_dir.exists() {
        return Err("插件未安装".to_string());
    }
    let mut meta = read_meta(&target_dir);
    meta.enabled = enabled;
    write_meta(&target_dir, &meta)
}

#[tauri::command]
pub fn plugin_uninstall(app: AppHandle, plugin_id: String) -> Result<(), String> {
    let clean_id = sanitize_plugin_id(&plugin_id)?;
    let target_dir = plugins_root_dir(&app)?.join(&clean_id);
    if target_dir.exists() {
        fs::remove_dir_all(&target_dir).map_err(|e| format!("卸载删除插件目录失败: {}", e))?;
    }
    Ok(())
}

// ==================== Controlled VCS Bridge (Git / SVN) ====================

fn decode_cli_bytes(bytes: &[u8]) -> String {
    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.to_string();
    }
    let (decoded, _, _) = encoding_rs::GBK.decode(bytes);
    decoded.into_owned()
}

fn validate_custom_vcs_bin(kind: &str, custom: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(custom.trim());
    let fname = p
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    let expected = if kind == "git" {
        fname == "git" || fname == "git.exe"
    } else {
        fname == "svn" || fname == "svn.exe"
    };
    if !expected {
        return Err(format!(
            "安全限制：自定义路径必须指向 {} 可执行文件",
            kind
        ));
    }
    if !p.is_file() {
        return Err(format!("指定路径不存在或不是文件: {}", p.display()));
    }
    Ok(p)
}

fn standard_vcs_candidates(kind: &str) -> Vec<PathBuf> {
    let mut out = Vec::new();
    #[cfg(target_os = "macos")]
    {
        for dir in [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/opt/local/bin",
            "/usr/bin",
            "/Applications/Xcode.app/Contents/Developer/usr/bin",
        ] {
            out.push(PathBuf::from(dir).join(kind));
        }
    }
    #[cfg(target_os = "linux")]
    {
        for dir in ["/usr/local/bin", "/usr/bin", "/snap/bin"] {
            out.push(PathBuf::from(dir).join(kind));
        }
    }
    #[cfg(target_os = "windows")]
    {
        if kind == "git" {
            for p in [
                r"C:\Program Files\Git\cmd\git.exe",
                r"C:\Program Files\Git\bin\git.exe",
                r"C:\Program Files (x86)\Git\cmd\git.exe",
            ] {
                out.push(PathBuf::from(p));
            }
        } else {
            for p in [
                r"C:\Program Files\TortoiseSVN\bin\svn.exe",
                r"C:\Program Files\SlikSvn\bin\svn.exe",
                r"C:\Program Files (x86)\Subversion\bin\svn.exe",
                r"C:\Program Files\Subversion\bin\svn.exe",
            ] {
                out.push(PathBuf::from(p));
            }
        }
    }
    if let Some(path_env) = std::env::var_os("PATH") {
        let exe_name = if cfg!(target_os = "windows") {
            format!("{}.exe", kind)
        } else {
            kind.to_string()
        };
        for dir in std::env::split_paths(&path_env) {
            let cand = dir.join(&exe_name);
            if !out.contains(&cand) {
                out.push(cand);
            }
        }
    }
    out
}

fn resolve_vcs_binary(kind: &str, custom_bin: Option<&str>) -> Result<(Option<PathBuf>, Vec<String>), String> {
    let candidates = standard_vcs_candidates(kind);
    let searched: Vec<String> = candidates
        .iter()
        .take(6)
        .map(|p| p.to_string_lossy().to_string())
        .collect();

    if let Some(raw) = custom_bin {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let validated = validate_custom_vcs_bin(kind, trimmed)?;
            return Ok((Some(validated), searched));
        }
    }

    for cand in candidates {
        if cand.is_file() {
            return Ok((Some(cand), searched));
        }
    }
    Ok((None, searched))
}

fn enriched_path_env() -> Option<String> {
    #[cfg(not(target_os = "windows"))]
    {
        let current = std::env::var("PATH").unwrap_or_default();
        let extra = "/opt/homebrew/bin:/usr/local/bin:/opt/local/bin:/usr/bin:/bin";
        if current.is_empty() {
            Some(extra.to_string())
        } else {
            Some(format!("{}:{}", extra, current))
        }
    }
    #[cfg(target_os = "windows")]
    {
        None
    }
}

fn install_hint_for(kind: &str) -> String {
    #[cfg(target_os = "macos")]
    {
        if kind == "git" {
            "xcode-select --install  或  brew install git".to_string()
        } else {
            "brew install svn".to_string()
        }
    }
    #[cfg(target_os = "windows")]
    {
        if kind == "git" {
            "winget install Git.Git".to_string()
        } else {
            "安装 TortoiseSVN（勾选 Command Line Client Tools）或 winget install TortoiseSVN.TortoiseSVN".to_string()
        }
    }
    #[cfg(target_os = "linux")]
    {
        if kind == "git" {
            "sudo apt install git".to_string()
        } else {
            "sudo apt install subversion".to_string()
        }
    }
}

fn validate_git_config_args(args: &[String]) -> Result<(), String> {
    let safe_prefixes = [
        "user.name",
        "user.email",
        "http.proxy",
        "https.proxy",
        "pull.rebase",
        "core.autocrlf",
        "init.defaultbranch",
        "remote.",
    ];
    let mut positional: Vec<&str> = Vec::new();
    let mut is_read_only = false;
    for a in args {
        if a == "--list" || a == "-l" || a == "--get" || a == "--get-all" || a == "--show-origin" {
            is_read_only = true;
            continue;
        }
        if a == "--local" || a == "--global" || a == "--unset" {
            continue;
        }
        if a.starts_with('-') {
            return Err(format!("安全策略已拦截受限 git config 参数: {}", a));
        }
        positional.push(a.as_str());
    }
    if let Some(key) = positional.first() {
        let low = key.to_lowercase();
        if !is_read_only && !safe_prefixes.iter().any(|p| low == *p || low.starts_with(p)) {
            return Err(format!("安全策略仅允许修改常用安全配置项，已拦截: {}", key));
        }
    }
    Ok(())
}

/// Probe whether local Git / SVN CLI is available (auto-scanning Homebrew/system/TortoiseSVN paths).
#[tauri::command]
pub fn plugin_vcs_probe(
    kind: String,
    custom_bin: Option<String>,
) -> Result<VcsProbeResult, String> {
    if kind != "git" && kind != "svn" {
        return Err("仅支持探测 git 或 svn".to_string());
    }
    let os = std::env::consts::OS.to_string();
    let install_cmd = install_hint_for(&kind);

    let (resolved, searched_paths) = match resolve_vcs_binary(&kind, custom_bin.as_deref()) {
        Ok(pair) => pair,
        Err(_) => (None, standard_vcs_candidates(&kind).into_iter().take(6).map(|p| p.to_string_lossy().to_string()).collect()),
    };

    let Some(bin_path) = resolved else {
        return Ok(VcsProbeResult {
            available: false,
            resolved_path: None,
            version: None,
            os,
            searched_paths,
            install_cmd,
        });
    };

    let mut cmd = Command::new(&bin_path);
    cmd.arg("--version");
    if let Some(p) = enriched_path_env() {
        cmd.env("PATH", p);
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }

    match cmd.output() {
        Ok(out) if out.status.success() => {
            let ver = decode_cli_bytes(&out.stdout)
                .lines()
                .next()
                .unwrap_or("")
                .trim()
                .to_string();
            Ok(VcsProbeResult {
                available: true,
                resolved_path: Some(bin_path.to_string_lossy().to_string()),
                version: if ver.is_empty() { None } else { Some(ver) },
                os,
                searched_paths,
                install_cmd,
            })
        }
        _ => Ok(VcsProbeResult {
            available: false,
            resolved_path: Some(bin_path.to_string_lossy().to_string()),
            version: None,
            os,
            searched_paths,
            install_cmd,
        }),
    }
}

/// Strictly allowlisted Git / SVN execution (NO shell invocation, zero command injection).
#[tauri::command]
pub fn plugin_vcs_exec(
    kind: String,
    cwd: String,
    subcommand: String,
    args: Vec<String>,
    custom_bin: Option<String>,
) -> Result<VcsExecResult, String> {
    let bin = match kind.as_str() {
        "git" => "git",
        "svn" => "svn",
        _ => return Err("仅支持 git 或 svn 受控命令".to_string()),
    };

    let allowed_git = [
        "status",
        "diff",
        "log",
        "branch",
        "add",
        "reset",
        "restore",
        "commit",
        "pull",
        "push",
        "show",
        "rev-parse",
        "config",
        "remote",
        "init",
        "clone",
        "checkout",
        "switch",
        "fetch",
        "stash",
    ];
    let allowed_svn = [
        "status",
        "diff",
        "log",
        "info",
        "add",
        "revert",
        "commit",
        "update",
        "cat",
        "checkout",
        "cleanup",
        "relocate",
        "switch",
        "upgrade",
    ];

    let sub = subcommand.trim();
    let ok_sub = if bin == "git" {
        allowed_git.contains(&sub)
    } else {
        allowed_svn.contains(&sub)
    };
    if !ok_sub {
        return Err(format!("安全策略已拦截未授权的 {} 子命令: {}", bin, sub));
    }

    // Block dangerous git flags like --upload-pack / -c core.sshCommand / --exec
    for a in &args {
        let low = a.to_lowercase();
        if low.starts_with("--upload-pack")
            || low.starts_with("--receive-pack")
            || low.starts_with("--exec")
            || low == "-c"
            || low.starts_with("--config")
        {
            return Err(format!("安全策略已拦截受限参数: {}", a));
        }
    }
    if bin == "git" && sub == "config" {
        validate_git_config_args(&args)?;
    }

    let work_dir = if cwd.trim().is_empty() && bin == "git" && sub == "config" {
        std::env::temp_dir()
    } else {
        let dir = PathBuf::from(&cwd);
        if !dir.is_dir() {
            return Err("请先选择一个有效的本地项目文件夹".to_string());
        }
        dir
    };

    let (resolved, _) = resolve_vcs_binary(bin, custom_bin.as_deref())?;
    let Some(bin_path) = resolved else {
        return Ok(VcsExecResult {
            ok: false,
            code: 127,
            stdout: String::new(),
            stderr: format!("未检测到本机 {} 命令行工具，请在配置中指定路径或先安装 {}", bin, bin),
            missing_cli: true,
        });
    };

    let mut cmd = Command::new(&bin_path);
    cmd.current_dir(&work_dir);
    if let Some(p) = enriched_path_env() {
        cmd.env("PATH", p);
    }
    if bin == "git" {
        cmd.env("GIT_TERMINAL_PROMPT", "0");
        cmd.arg("-c").arg("core.quotepath=false");
        cmd.arg(sub);
    } else {
        cmd.arg(sub);
        cmd.arg("--non-interactive");
    }
    cmd.args(&args);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }

    match cmd.output() {
        Ok(output) => Ok(VcsExecResult {
            ok: output.status.success(),
            code: output.status.code().unwrap_or(-1),
            stdout: decode_cli_bytes(&output.stdout),
            stderr: decode_cli_bytes(&output.stderr),
            missing_cli: false,
        }),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(VcsExecResult {
            ok: false,
            code: 127,
            stdout: String::new(),
            stderr: format!("未检测到本机 {} 命令行工具，请在配置中指定路径或先安装 {}", bin, bin),
            missing_cli: true,
        }),
        Err(err) => Err(format!("执行 {} 失败: {}", bin, err)),
    }
}

// ==================== Fast Directory Comparison (Beyond Compare Style) ====================

fn collect_relative_files(root: &Path, cur: &Path, out: &mut HashMap<String, (PathBuf, u64)>, cap: usize) {
    if out.len() >= cap {
        return;
    }
    let Ok(entries) = fs::read_dir(cur) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= cap {
            break;
        }
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if matches!(
            name_str.as_ref(),
            ".git" | ".svn" | "node_modules" | "target" | ".DS_Store" | "dist" | "__pycache__"
        ) {
            continue;
        }
        let p = entry.path();
        if p.is_dir() {
            collect_relative_files(root, &p, out, cap);
        } else if let Ok(md) = entry.metadata() {
            if let Ok(rel) = p.strip_prefix(root) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                out.insert(rel_str, (p, md.len()));
            }
        }
    }
}

fn files_identical(a: &Path, b: &Path, size: u64) -> bool {
    if size > 16 * 1024 * 1024 {
        // Avoid reading huge binaries into memory; fall back to size match
        return true;
    }
    match (fs::read(a), fs::read(b)) {
        (Ok(ba), Ok(bb)) => ba == bb,
        _ => false,
    }
}

#[tauri::command]
pub fn plugin_compare_dirs(left_dir: String, right_dir: String) -> Result<Vec<DirCompareItem>, String> {
    let left = Path::new(&left_dir);
    let right = Path::new(&right_dir);
    if !left.is_dir() || !right.is_dir() {
        return Err("请选择两个有效的本地目录进行对比".to_string());
    }

    let mut left_map = HashMap::new();
    let mut right_map = HashMap::new();
    collect_relative_files(left, left, &mut left_map, 2500);
    collect_relative_files(right, right, &mut right_map, 2500);

    let mut all_keys: HashSet<String> = left_map.keys().cloned().collect();
    all_keys.extend(right_map.keys().cloned());

    let mut items: Vec<DirCompareItem> = all_keys
        .into_iter()
        .map(|rel| match (left_map.get(&rel), right_map.get(&rel)) {
            (Some((lp, ls)), Some((rp, rs))) => {
                let same = ls == rs && files_identical(lp, rp, *ls);
                DirCompareItem {
                    rel_path: rel,
                    status: if same { "same" } else { "modified" }.to_string(),
                    left_path: Some(lp.to_string_lossy().to_string()),
                    right_path: Some(rp.to_string_lossy().to_string()),
                    left_size: *ls,
                    right_size: *rs,
                }
            }
            (Some((lp, ls)), None) => DirCompareItem {
                rel_path: rel,
                status: "left_only".to_string(),
                left_path: Some(lp.to_string_lossy().to_string()),
                right_path: None,
                left_size: *ls,
                right_size: 0,
            },
            (None, Some((rp, rs))) => DirCompareItem {
                rel_path: rel,
                status: "right_only".to_string(),
                left_path: None,
                right_path: Some(rp.to_string_lossy().to_string()),
                left_size: 0,
                right_size: *rs,
            },
            (None, None) => unreachable!(),
        })
        .collect();

    // Sort: modified first, then left_only/right_only, then same, alphabetically within each group
    let rank = |s: &str| match s {
        "modified" => 0,
        "left_only" => 1,
        "right_only" => 2,
        _ => 3,
    };
    items.sort_by(|a, b| rank(&a.status).cmp(&rank(&b.status)).then(a.rel_path.cmp(&b.rel_path)));
    Ok(items)
}

// ==================== Generic OOXML / ZIP Bridge for Office Plugins ====================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipEntryPayload {
    pub name: String,
    pub is_binary: bool,
    pub text: Option<String>,
    pub base64: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipWriteEntry {
    pub name: String,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub base64: Option<String>,
}

fn is_ooxml_text_entry(name: &str) -> bool {
    let low = name.to_lowercase();
    low.ends_with(".xml")
        || low.ends_with(".rels")
        || low.ends_with(".txt")
        || low.ends_with(".json")
        || low.ends_with(".csv")
}

#[tauri::command]
pub fn plugin_zip_read_entries(
    path: String,
    include_binary: Option<bool>,
) -> Result<Vec<ZipEntryPayload>, String> {
    let bytes = fs::read(&path).map_err(|e| format!("无法读取文件: {}", e))?;
    let mut archive = ZipArchive::new(Cursor::new(bytes))
        .map_err(|e| format!("无效的 Office 压缩格式: {}", e))?;
    let want_bin = include_binary.unwrap_or(false);
    let mut out = Vec::new();

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().replace('\\', "/");
        if is_ooxml_text_entry(&name) {
            let mut text = String::new();
            if entry.read_to_string(&mut text).is_ok() {
                out.push(ZipEntryPayload {
                    name,
                    is_binary: false,
                    text: Some(text),
                    base64: None,
                });
            }
        } else if want_bin && entry.size() <= 12 * 1024 * 1024 {
            let mut buf = Vec::new();
            if entry.read_to_end(&mut buf).is_ok() {
                out.push(ZipEntryPayload {
                    name,
                    is_binary: true,
                    text: None,
                    base64: Some(STANDARD.encode(buf)),
                });
            }
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn plugin_zip_write_entries(
    target_path: String,
    entries: Vec<ZipWriteEntry>,
    base_zip_path: Option<String>,
    delete_entries: Option<Vec<String>>,
) -> Result<u64, String> {
    let target = PathBuf::from(&target_path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {}", e))?;
        }
    }

    let mut replace_names: HashSet<String> = HashSet::new();
    for e in &entries {
        let clean = e.name.trim_start_matches('/').replace('\\', "/");
        if clean.is_empty() || clean.contains("..") {
            return Err(format!("非法 ZIP 条目路径: {}", e.name));
        }
        replace_names.insert(clean);
    }
    let delete_set: HashSet<String> = delete_entries
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim_start_matches('/').replace('\\', "/"))
        .collect();

    let tmp_path = target.with_extension(format!(
        "np_tmp_{}",
        chrono::Utc::now().timestamp_millis()
    ));

    let write_res: Result<(), String> = (|| {
        let out_file = fs::File::create(&tmp_path).map_err(|e| format!("创建临时文件失败: {}", e))?;
        let mut writer = ZipWriter::new(out_file);

        // Losslessly copy untouched entries from base archive if provided
        if let Some(ref base_str) = base_zip_path {
            if !base_str.trim().is_empty() && Path::new(base_str).is_file() {
                let base_bytes =
                    fs::read(base_str).map_err(|e| format!("读取源文件失败: {}", e))?;
                let mut src_archive = ZipArchive::new(Cursor::new(base_bytes))
                    .map_err(|e| format!("解析源压缩包失败: {}", e))?;
                for i in 0..src_archive.len() {
                    let entry = src_archive.by_index(i).map_err(|e| e.to_string())?;
                    let norm = entry.name().replace('\\', "/");
                    if replace_names.contains(&norm) || delete_set.contains(&norm) {
                        continue;
                    }
                    writer
                        .raw_copy_file(entry)
                        .map_err(|e| format!("拷贝原始条目失败: {}", e))?;
                }
            }
        }

        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for item in &entries {
            let clean = item.name.trim_start_matches('/').replace('\\', "/");
            writer
                .start_file(&clean, opts)
                .map_err(|e| format!("写入条目 {} 失败: {}", clean, e))?;
            if let Some(ref t) = item.text {
                writer
                    .write_all(t.as_bytes())
                    .map_err(|e| format!("写入文本 {} 失败: {}", clean, e))?;
            } else if let Some(ref b64) = item.base64 {
                let raw = STANDARD
                    .decode(b64.trim())
                    .map_err(|e| format!("解码二进制 {} 失败: {}", clean, e))?;
                writer
                    .write_all(&raw)
                    .map_err(|e| format!("写入二进制 {} 失败: {}", clean, e))?;
            }
        }

        let finished = writer.finish().map_err(|e| format!("封装文件失败: {}", e))?;
        finished.sync_all().map_err(|e| format!("刷盘同步失败: {}", e))?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    // Atomic replace with Windows-safe backup-swap rollback (never removes target before swap succeeds!)
    if let Err(first_err) = fs::rename(&tmp_path, &target) {
        if target.exists() {
            let bak_path = target.with_extension(format!(
                "np_bak_{}",
                chrono::Utc::now().timestamp_millis()
            ));
            fs::rename(&target, &bak_path).map_err(|e| {
                let _ = fs::remove_file(&tmp_path);
                format!("无法替换目标文件（可能正被占用）: {} ({})", e, first_err)
            })?;
            if let Err(swap_err) = fs::rename(&tmp_path, &target) {
                let _ = fs::rename(&bak_path, &target);
                let _ = fs::remove_file(&tmp_path);
                return Err(format!("保存目标文件失败，已自动恢复原文件: {}", swap_err));
            }
            let _ = fs::remove_file(&bak_path);
        } else {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("保存目标文件失败: {}", first_err));
        }
    }

    Ok(fs::metadata(&target).map(|m| m.len()).unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_plugin_zip_roundtrip() {
        let tmp = std::env::temp_dir().join("np_zip_bridge_test.xlsx");
        let path_str = tmp.to_string_lossy().to_string();
        let written = plugin_zip_write_entries(
            path_str.clone(),
            vec![ZipWriteEntry {
                name: "xl/workbook.xml".into(),
                text: Some("<workbook/>".into()),
                base64: None,
            }],
            None,
            None,
        )
        .expect("zip write");
        assert!(written > 0);
        let read_back = plugin_zip_read_entries(path_str, Some(false)).expect("zip read");
        assert_eq!(read_back.len(), 1);
        assert_eq!(read_back[0].name, "xl/workbook.xml");
        assert_eq!(read_back[0].text.as_deref(), Some("<workbook/>"));
        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn test_sanitize_plugin_id_and_vcs_allowlist() {
        assert!(sanitize_plugin_id("diff-studio").is_ok());
        assert!(sanitize_plugin_id("../evil").is_err());
        assert!(sanitize_plugin_id("bad/id").is_err());

        let tmp = std::env::temp_dir().to_string_lossy().to_string();
        assert!(plugin_vcs_exec("bash".into(), tmp.clone(), "status".into(), vec![], None).is_err());
        assert!(plugin_vcs_exec("git".into(), tmp.clone(), "gc".into(), vec![], None).is_err());
        assert!(plugin_vcs_exec(
            "git".into(),
            tmp.clone(),
            "status".into(),
            vec!["--exec=evil".into()],
            None
        )
        .is_err());
        assert!(plugin_vcs_exec(
            "git".into(),
            tmp,
            "config".into(),
            vec!["core.sshCommand".into(), "evil".into()],
            None
        )
        .is_err());
        assert!(validate_custom_vcs_bin("svn", "/bin/sh").is_err());
    }

    #[test]
    fn test_resolve_portable_plugins_dir_win_and_macos() {
        let base = std::env::temp_dir().join(format!(
            "np_portable_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        // 1. Windows/Linux direct sibling layout: <dir>/NotePadPro.exe + <dir>/plugins/
        let win_root = base.join("win_portable");
        let win_plugins = win_root.join("plugins");
        fs::create_dir_all(&win_plugins).unwrap();
        let fake_win_exe = win_root.join("NotePadPro.exe");
        assert_eq!(
            resolve_portable_plugins_dir_from_exe(&fake_win_exe),
            Some(win_plugins)
        );

        // 2. macOS .app bundle sibling layout: <dir>/NotePadPro.app/Contents/MacOS/notepad-pro + <dir>/plugins/
        let mac_root = base.join("mac_portable");
        let mac_plugins = mac_root.join("plugins");
        let mac_macos = mac_root.join("NotePadPro.app").join("Contents").join("MacOS");
        fs::create_dir_all(&mac_plugins).unwrap();
        fs::create_dir_all(&mac_macos).unwrap();
        let fake_mac_exe = mac_macos.join("notepad-pro");
        assert_eq!(
            resolve_portable_plugins_dir_from_exe(&fake_mac_exe),
            Some(mac_plugins)
        );

        // 3. Normal installed location without sibling `plugins/` returns None
        let normal_root = base.join("normal_install");
        fs::create_dir_all(&normal_root).unwrap();
        assert_eq!(
            resolve_portable_plugins_dir_from_exe(&normal_root.join("NotePadPro.exe")),
            None
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_seed_bundled_plugins_if_needed_preserves_existing_user_plugins() {
        let base = std::env::temp_dir().join(format!(
            "np_seed_plugins_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(2)
        ));
        let bundled = base.join("bundled");
        let user_dir = base.join("user_plugins");

        // Bundled has two valid plugins + one stray non-plugin folder
        let p1 = bundled.join("packet-studio");
        let p2 = bundled.join("crypto-codec");
        let stray = bundled.join("not-a-plugin");
        fs::create_dir_all(&p1).unwrap();
        fs::create_dir_all(&p2).unwrap();
        fs::create_dir_all(&stray).unwrap();
        fs::write(p1.join("manifest.json"), r#"{"id":"packet-studio","version":"1.0.0"}"#).unwrap();
        fs::write(p1.join("main.js"), "// bundled packet-studio").unwrap();
        fs::write(p2.join("manifest.json"), r#"{"id":"crypto-codec","version":"1.0.1"}"#).unwrap();
        fs::write(p2.join("main.js"), "// bundled crypto-codec").unwrap();
        fs::write(stray.join("readme.txt"), "ignore me").unwrap();

        // User already has a newer customized version of crypto-codec
        let user_p2 = user_dir.join("crypto-codec");
        fs::create_dir_all(&user_p2).unwrap();
        fs::write(
            user_p2.join("manifest.json"),
            r#"{"id":"crypto-codec","version":"9.9.9"}"#,
        )
        .unwrap();
        fs::write(user_p2.join("main.js"), "// user custom crypto-codec").unwrap();

        seed_bundled_plugins_if_needed(&bundled, &user_dir);

        // packet-studio was seeded
        assert!(user_dir.join("packet-studio").join("manifest.json").is_file());
        assert_eq!(
            fs::read_to_string(user_dir.join("packet-studio").join("main.js")).unwrap(),
            "// bundled packet-studio"
        );
        // crypto-codec was NOT overwritten
        assert_eq!(
            fs::read_to_string(user_dir.join("crypto-codec").join("main.js")).unwrap(),
            "// user custom crypto-codec"
        );
        // stray non-plugin folder was skipped
        assert!(!user_dir.join("not-a-plugin").exists());

        let _ = fs::remove_dir_all(&base);
    }
}
