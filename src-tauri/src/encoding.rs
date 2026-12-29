use base64::{engine::general_purpose::STANDARD, Engine as _};
use chardetng::EncodingDetector;
use encoding_rs::{Encoding, BIG5, GB18030, GBK, SHIFT_JIS, UTF_16BE, UTF_16LE, UTF_8, WINDOWS_1252};
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContentResult {
    pub path: String,
    pub content: String,
    pub encoding: String,
    pub line_ending: String,
    pub size_bytes: u64,
    pub mtime_ms: u64,
    pub is_binary: bool,
    #[serde(default)]
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStatInfo {
    pub exists: bool,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub mtime_ms: u64,
}

pub fn file_mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Crash-safe and ENOSPC-safe atomic file writer:
/// writes to a unique sibling temp file, calls `sync_all()`, and atomically renames into place
/// (with Windows-safe backup-swap fallback so the original file is never truncated or lost on failure).
pub fn atomic_write_bytes(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {}", e))?;
        }
    }

    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_path = parent.join(format!(
        ".{}.nptmp.{}.{}",
        file_name,
        std::process::id(),
        nanos
    ));

    let write_res: Result<(), String> = (|| {
        let mut f = File::create(&tmp_path).map_err(|e| format!("创建临时保存文件失败: {}", e))?;
        f.write_all(bytes).map_err(|e| format!("写入文件失败: {}", e))?;
        f.sync_all().map_err(|e| format!("刷盘同步失败: {}", e))?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    if let Err(first_err) = fs::rename(&tmp_path, path) {
        if path.exists() {
            let bak_path = parent.join(format!(
                ".{}.npbak.{}.{}",
                file_name,
                std::process::id(),
                nanos
            ));
            fs::rename(path, &bak_path).map_err(|e| {
                let _ = fs::remove_file(&tmp_path);
                format!("无法替换目标文件（可能正被占用或只读）: {} ({})", e, first_err)
            })?;
            if let Err(swap_err) = fs::rename(&tmp_path, path) {
                let _ = fs::rename(&bak_path, path);
                let _ = fs::remove_file(&tmp_path);
                return Err(format!("替换文件失败，已自动恢复原文件: {}", swap_err));
            }
            let _ = fs::remove_file(&bak_path);
        } else {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("保存文件失败: {}", first_err));
        }
    }

    Ok(())
}

fn detect_encoding_from_bytes(bytes: &[u8]) -> (&'static Encoding, String, usize) {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return (UTF_8, "UTF-8 BOM".to_string(), 3);
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        return (UTF_16LE, "UTF-16 LE".to_string(), 2);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        return (UTF_16BE, "UTF-16 BE".to_string(), 2);
    }

    // Fast path: valid UTF-8
    if std::str::from_utf8(bytes).is_ok() {
        return (UTF_8, "UTF-8".to_string(), 0);
    }

    let mut detector = EncodingDetector::new();
    let sample_len = bytes.len().min(65536);
    detector.feed(&bytes[..sample_len], bytes.len() <= sample_len);
    let enc = detector.guess(None, true);
    match enc.name() {
        // chardetng always reports GBK even for 4-byte GB18030 files.
        // Because GB18030 is a strict byte-identical superset of GBK/GB2312,
        // promoting detected GBK to GB18030 keeps pure GBK 100% lossless
        // while preventing silent corruption of 4-byte GB18030 characters!
        "GBK" | "gb18030" => (GB18030, "GB18030".to_string(), 0),
        "Big5" => (BIG5, "BIG5".to_string(), 0),
        "Shift_JIS" => (SHIFT_JIS, "Shift_JIS".to_string(), 0),
        "UTF-8" => (UTF_8, "UTF-8".to_string(), 0),
        other => (enc, other.to_uppercase(), 0),
    }
}

fn resolve_encoding(label: &str) -> (&'static Encoding, bool) {
    match label.to_uppercase().as_str() {
        "UTF-8 BOM" | "UTF8-BOM" => (UTF_8, true),
        "GB18030" => (GB18030, false),
        "GBK" | "GB2312" => (GBK, false),
        "BIG5" => (BIG5, false),
        "SHIFT_JIS" | "SJIS" => (SHIFT_JIS, false),
        "UTF-16 LE" | "UTF-16LE" => (UTF_16LE, true),
        "UTF-16 BE" | "UTF-16BE" => (UTF_16BE, true),
        "WINDOWS-1252" | "ISO-8859-1" => (WINDOWS_1252, false),
        _ => (UTF_8, false),
    }
}

fn collect_unmappable_samples(text: &str, enc: &'static Encoding) -> (usize, Vec<String>) {
    let mut total = 0usize;
    let mut samples: Vec<String> = Vec::new();
    let mut buf = [0u8; 4];
    for ch in text.chars() {
        let s = ch.encode_utf8(&mut buf);
        let (_, _, had_err) = enc.encode(s);
        if had_err {
            total += 1;
            let disp = ch.to_string();
            if samples.len() < 8 && !samples.contains(&disp) {
                samples.push(disp);
            }
        }
    }
    (total, samples)
}

fn is_likely_binary(bytes: &[u8]) -> bool {
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        return false; // UTF-16 has null bytes
    }
    let check_len = bytes.len().min(8192);
    bytes[..check_len].contains(&0u8)
}

fn detect_line_ending(text: &str) -> String {
    if text.contains("\r\n") {
        "CRLF".to_string()
    } else if text.contains('\r') {
        "CR".to_string()
    } else {
        "LF".to_string()
    }
}

fn apply_line_ending(text: &str, line_ending: &str) -> String {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    match line_ending.to_uppercase().as_str() {
        "CRLF" => normalized.replace('\n', "\r\n"),
        "CR" => normalized.replace('\n', "\r"),
        _ => normalized,
    }
}

#[tauri::command]
pub fn get_file_stat(path: String) -> Result<FileStatInfo, String> {
    let p = Path::new(&path);
    match fs::metadata(p) {
        Ok(meta) => Ok(FileStatInfo {
            exists: true,
            is_dir: meta.is_dir(),
            size_bytes: meta.len(),
            mtime_ms: file_mtime_ms(&meta),
        }),
        Err(_) => Ok(FileStatInfo {
            exists: false,
            is_dir: false,
            size_bytes: 0,
            mtime_ms: 0,
        }),
    }
}

const LARGE_FILE_AUTO_LIMIT_BYTES: u64 = 20 * 1024 * 1024;
const LARGE_FILE_PREVIEW_BYTES: u64 = 2 * 1024 * 1024;

#[tauri::command]
pub fn read_text_file(
    path: String,
    force_encoding: Option<String>,
    max_bytes: Option<u64>,
) -> Result<FileContentResult, String> {
    let p = Path::new(&path);
    let meta = fs::metadata(p).map_err(|e| format!("读取文件属性失败: {}", e))?;
    let mtime_ms = file_mtime_ms(&meta);
    let total_size_bytes = meta.len();

    // Large file protection: files > 20 MiB default to a fast 2 MiB read-only preview unless max_bytes == Some(0) (force full).
    let read_limit: Option<u64> = match max_bytes {
        Some(0) => None,
        Some(limit) if total_size_bytes > limit => Some(limit),
        Some(_) => None,
        None if total_size_bytes > LARGE_FILE_AUTO_LIMIT_BYTES => Some(LARGE_FILE_PREVIEW_BYTES),
        None => None,
    };

    let (bytes, truncated) = if let Some(limit) = read_limit {
        let f = File::open(p).map_err(|e| format!("读取文件失败: {}", e))?;
        let mut buf = Vec::with_capacity(limit.min(4 * 1024 * 1024) as usize);
        f.take(limit)
            .read_to_end(&mut buf)
            .map_err(|e| format!("读取大文件预览失败: {}", e))?;
        (buf, true)
    } else {
        (
            fs::read(p).map_err(|e| format!("读取文件失败: {}", e))?,
            false,
        )
    };
    let size_bytes = total_size_bytes;

    if is_likely_binary(&bytes) && force_encoding.is_none() {
        return Ok(FileContentResult {
            path,
            content: String::new(),
            encoding: "BINARY".to_string(),
            line_ending: "LF".to_string(),
            size_bytes,
            mtime_ms,
            is_binary: true,
            truncated: false,
        });
    }

    let (enc, label, bom_offset) = if let Some(forced) = force_encoding {
        let (e, has_bom) = resolve_encoding(&forced);
        let offset = if has_bom && forced.to_uppercase().contains("UTF-8") && bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
            3
        } else if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
            2
        } else {
            0
        };
        (e, forced, offset)
    } else {
        detect_encoding_from_bytes(&bytes)
    };

    let (cow, _, _) = enc.decode(&bytes[bom_offset..]);
    let raw_text = cow.into_owned();
    let line_ending = detect_line_ending(&raw_text);
    // Normalize internal editor buffer to LF; convert back on save
    let normalized = raw_text.replace("\r\n", "\n").replace('\r', "\n");

    Ok(FileContentResult {
        path,
        content: normalized,
        encoding: label,
        line_ending,
        size_bytes,
        mtime_ms,
        is_binary: false,
        truncated,
    })
}

#[tauri::command]
pub fn write_text_file(
    path: String,
    content: String,
    encoding: Option<String>,
    line_ending: Option<String>,
    allow_lossy: Option<bool>,
) -> Result<u64, String> {
    let enc_label = encoding.unwrap_or_else(|| "UTF-8".to_string());
    let le = line_ending.unwrap_or_else(|| "LF".to_string());
    let formatted = apply_line_ending(&content, &le);

    let (enc, write_bom) = resolve_encoding(&enc_label);
    let mut out_bytes: Vec<u8> = Vec::new();

    if enc == UTF_16LE {
        if write_bom {
            out_bytes.extend_from_slice(&[0xFF, 0xFE]);
        }
        for u in formatted.encode_utf16() {
            out_bytes.extend_from_slice(&u.to_le_bytes());
        }
    } else if enc == UTF_16BE {
        if write_bom {
            out_bytes.extend_from_slice(&[0xFE, 0xFF]);
        }
        for u in formatted.encode_utf16() {
            out_bytes.extend_from_slice(&u.to_be_bytes());
        }
    } else {
        if write_bom && enc == UTF_8 {
            out_bytes.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
        }
        let (encoded, _, had_errors) = enc.encode(&formatted);
        if had_errors && !allow_lossy.unwrap_or(false) {
            let (count, samples) = collect_unmappable_samples(&formatted, enc);
            return Err(format!(
                "LOSSY_ENCODING:目标编码 {} 无法无损表示文档中的 {} 个字符（如：{}），直接保存将导致字符丢失",
                enc_label,
                count,
                samples.join(" ")
            ));
        }
        out_bytes.extend_from_slice(&encoded);
    }

    atomic_write_bytes(Path::new(&path), &out_bytes)?;
    Ok(out_bytes.len() as u64)
}

#[tauri::command]
pub fn read_file_base64(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| format!("读取二进制文件失败: {}", e))?;
    Ok(STANDARD.encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_gbk_roundtrip_detection() {
        let sample = "银河麒麟 NotePadPro 中文编码测试";
        let (encoded, _, _) = GB18030.encode(sample);
        let (detected, label, _) = detect_encoding_from_bytes(&encoded);
        assert_eq!(label, "GB18030");
        let (decoded, _, _) = detected.decode(&encoded);
        assert_eq!(decoded, sample);
    }

    #[test]
    fn test_utf8_bom_detection() {
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice("Hello 世界".as_bytes());
        let (enc, label, offset) = detect_encoding_from_bytes(&bytes);
        assert_eq!(label, "UTF-8 BOM");
        assert_eq!(offset, 3);
        let (decoded, _, _) = enc.decode(&bytes[offset..]);
        assert_eq!(decoded, "Hello 世界");
    }

    #[test]
    fn test_lossy_gbk_encoding_blocked_and_original_preserved() {
        let tmp = std::env::temp_dir().join(format!(
            "np_test_lossy_gbk_{}.txt",
            std::process::id()
        ));
        let p = tmp.to_string_lossy().to_string();
        let orig = "BASE-03a 中文😀\n";
        fs::write(&tmp, orig.as_bytes()).unwrap();

        let err = write_text_file(
            p.clone(),
            orig.to_string(),
            Some("GBK".to_string()),
            Some("LF".to_string()),
            Some(false),
        )
        .unwrap_err();
        assert!(err.starts_with("LOSSY_ENCODING:"), "unexpected err: {}", err);
        assert!(err.contains("😀"));
        // Original file on disk must remain 100% untouched
        assert_eq!(fs::read_to_string(&tmp).unwrap(), orig);

        // Explicit allow_lossy=true succeeds when user explicitly confirms
        let written = write_text_file(
            p.clone(),
            orig.to_string(),
            Some("GBK".to_string()),
            Some("LF".to_string()),
            Some(true),
        )
        .unwrap();
        assert!(written > 0);
        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn test_gb18030_4byte_roundtrip_without_corruption() {
        let tmp = std::env::temp_dir().join(format!(
            "np_test_gb18030_4b_{}.txt",
            std::process::id()
        ));
        let p = tmp.to_string_lossy().to_string();
        let orig = "BASE-03c-GB18030\r\n中文😀测试\r\n";
        let (raw, _, had_err) = GB18030.encode(orig);
        assert!(!had_err);
        fs::write(&tmp, &*raw).unwrap();

        let loaded = read_text_file(p.clone(), None, None).unwrap();
        assert_eq!(loaded.encoding, "GB18030");
        assert_eq!(loaded.line_ending, "CRLF");
        let edited = format!("{}LOCAL-03c\n", loaded.content);
        write_text_file(
            p.clone(),
            edited.clone(),
            Some(loaded.encoding.clone()),
            Some(loaded.line_ending.clone()),
            Some(false),
        )
        .unwrap();

        let reloaded = read_text_file(p.clone(), None, None).unwrap();
        assert_eq!(reloaded.content, edited);
        assert_eq!(reloaded.line_ending, "CRLF");
        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn test_utf8_bom_utf16_crlf_preservation() {
        let base = std::env::temp_dir().join(format!(
            "np_test_enc_preserve_{}",
            std::process::id()
        ));
        let _ = fs::create_dir_all(&base);

        // UTF-8 BOM + CRLF
        let f_bom = base.join("bom.txt");
        let p_bom = f_bom.to_string_lossy().to_string();
        write_text_file(
            p_bom.clone(),
            "line1\n中文😀\n".to_string(),
            Some("UTF-8 BOM".to_string()),
            Some("CRLF".to_string()),
            Some(false),
        )
        .unwrap();
        let bytes_bom = fs::read(&f_bom).unwrap();
        assert!(bytes_bom.starts_with(&[0xEF, 0xBB, 0xBF]));
        let r_bom = read_text_file(p_bom, None, None).unwrap();
        assert_eq!(r_bom.encoding, "UTF-8 BOM");
        assert_eq!(r_bom.line_ending, "CRLF");

        // UTF-16 LE + CRLF
        let f_u16 = base.join("u16le.txt");
        let p_u16 = f_u16.to_string_lossy().to_string();
        write_text_file(
            p_u16.clone(),
            "line1\n中文😀\n".to_string(),
            Some("UTF-16 LE".to_string()),
            Some("CRLF".to_string()),
            Some(false),
        )
        .unwrap();
        let bytes_u16 = fs::read(&f_u16).unwrap();
        assert!(bytes_u16.starts_with(&[0xFF, 0xFE]));
        let r_u16 = read_text_file(p_u16, None, None).unwrap();
        assert_eq!(r_u16.encoding, "UTF-16 LE");
        assert_eq!(r_u16.line_ending, "CRLF");
        assert_eq!(r_u16.content, "line1\n中文😀\n");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_large_file_preview_truncation_limit() {
        let tmp = std::env::temp_dir().join(format!(
            "np_test_large_preview_{}.log",
            std::process::id()
        ));
        let p = tmp.to_string_lossy().to_string();
        let data = "0123456789abcdef\n".repeat(400); // ~6800 bytes
        fs::write(&tmp, data.as_bytes()).unwrap();

        let partial = read_text_file(p.clone(), None, Some(1024)).unwrap();
        assert!(partial.truncated);
        assert_eq!(partial.size_bytes, data.len() as u64);
        assert!(partial.content.len() <= 1024);

        let full = read_text_file(p, None, Some(0)).unwrap();
        assert!(!full.truncated);
        assert_eq!(full.content, data);
        let _ = fs::remove_file(&tmp);
    }
}
