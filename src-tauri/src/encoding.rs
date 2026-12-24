use base64::{engine::general_purpose::STANDARD, Engine as _};
use chardetng::EncodingDetector;
use encoding_rs::{Encoding, BIG5, GB18030, GBK, SHIFT_JIS, UTF_16BE, UTF_16LE, UTF_8, WINDOWS_1252};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContentResult {
    pub path: String,
    pub content: String,
    pub encoding: String,
    pub line_ending: String,
    pub size_bytes: u64,
    pub is_binary: bool,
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
    let label = match enc.name() {
        "GBK" => "GBK".to_string(),
        "gb18030" => "GB18030".to_string(),
        "Big5" => "BIG5".to_string(),
        "Shift_JIS" => "Shift_JIS".to_string(),
        "UTF-8" => "UTF-8".to_string(),
        other => other.to_uppercase(),
    };
    (enc, label, 0)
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
pub fn read_text_file(path: String, force_encoding: Option<String>) -> Result<FileContentResult, String> {
    let p = Path::new(&path);
    let bytes = fs::read(p).map_err(|e| format!("读取文件失败: {}", e))?;
    let size_bytes = bytes.len() as u64;

    if is_likely_binary(&bytes) && force_encoding.is_none() {
        return Ok(FileContentResult {
            path,
            content: String::new(),
            encoding: "BINARY".to_string(),
            line_ending: "LF".to_string(),
            size_bytes,
            is_binary: true,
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
        is_binary: false,
    })
}

#[tauri::command]
pub fn write_text_file(
    path: String,
    content: String,
    encoding: Option<String>,
    line_ending: Option<String>,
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
        let (encoded, _, _) = enc.encode(&formatted);
        out_bytes.extend_from_slice(&encoded);
    }

    if let Some(parent) = Path::new(&path).parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {}", e))?;
    }

    fs::write(&path, &out_bytes).map_err(|e| format!("写入文件失败: {}", e))?;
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
        assert!(label == "GB18030" || label == "GBK");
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
}
