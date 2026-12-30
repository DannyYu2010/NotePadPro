use chardetng::EncodingDetector;
use encoding_rs::{Encoding, BIG5, GB18030, GBK, SHIFT_JIS, UTF_16BE, UTF_16LE, UTF_8, WINDOWS_1252};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Instant, UNIX_EPOCH};
use tauri::State;

/// Record one byte offset checkpoint every 4,096 lines (~32 KB RAM per 1 GB of typical logs).
const CHECKPOINT_STRIDE: u64 = 4096;
/// Cap any single rendered line in the huge-file viewer to 8 KiB so minified multi-MB lines never freeze the DOM.
const MAX_SINGLE_LINE_BYTES: usize = 8192;

#[derive(Default)]
pub struct HugeFileState {
    sessions: Mutex<HashMap<String, Arc<HugeFileSession>>>,
}

struct HugeFileSession {
    path: PathBuf,
    size_bytes: u64,
    mtime_ms: u64,
    encoding: String,
    bom_offset: usize,
    checkpoints: RwLock<Vec<u64>>,
    indexed_bytes: AtomicU64,
    total_lines: AtomicU64,
    index_done: AtomicBool,
    index_ms: AtomicU64,
    cancelled: AtomicBool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HugeFileOpenInfo {
    pub path: String,
    pub size_bytes: u64,
    pub mtime_ms: u64,
    pub encoding: String,
    pub is_binary: bool,
    pub open_ms: u64,
    pub indexed_bytes: u64,
    pub total_lines: u64,
    pub index_done: bool,
    pub index_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HugeFileStatus {
    pub size_bytes: u64,
    pub indexed_bytes: u64,
    pub total_lines: u64,
    pub index_done: bool,
    pub index_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HugeFileLinesChunk {
    pub start_line: u64,
    pub byte_offset: u64,
    pub lines: Vec<String>,
    pub total_lines: u64,
    pub index_done: bool,
    pub approximate_line: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HugeFileSearchHit {
    pub line_number: u64,
    pub byte_offset: u64,
    pub preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HugeFileSearchResult {
    pub hits: Vec<HugeFileSearchHit>,
    pub next_byte_offset: u64,
    pub reached_eof: bool,
    pub elapsed_ms: u64,
    pub truncated_hits: bool,
}

fn file_mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn is_likely_binary_sample(bytes: &[u8]) -> bool {
    if bytes.is_empty() {
        return false;
    }
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        return false;
    }
    let sample = &bytes[..bytes.len().min(8192)];
    let mut nul_count = 0usize;
    let mut ctrl_count = 0usize;
    for &b in sample {
        if b == 0 {
            nul_count += 1;
        } else if b < 0x09 || (b > 0x0D && b < 0x20 && b != 0x1B) {
            ctrl_count += 1;
        }
    }
    nul_count > 2 || (ctrl_count as f64 / sample.len() as f64) > 0.30
}

fn detect_encoding_sample(bytes: &[u8]) -> (&'static Encoding, String, usize) {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return (UTF_8, "UTF-8 BOM".to_string(), 3);
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        return (UTF_16LE, "UTF-16 LE".to_string(), 2);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        return (UTF_16BE, "UTF-16 BE".to_string(), 2);
    }
    // Check UTF-8 on sample minus trailing incomplete multibyte sequence
    let check_len = bytes.len().saturating_sub(4);
    if check_len > 0 && std::str::from_utf8(&bytes[..check_len]).is_ok() {
        return (UTF_8, "UTF-8".to_string(), 0);
    }
    let mut detector = EncodingDetector::new();
    detector.feed(bytes, false);
    let enc = detector.guess(None, true);
    let label = if enc == GBK {
        "GBK"
    } else if enc == GB18030 {
        "GB18030"
    } else if enc == BIG5 {
        "Big5"
    } else if enc == SHIFT_JIS {
        "Shift_JIS"
    } else if enc == WINDOWS_1252 {
        "Windows-1252"
    } else if enc == UTF_8 {
        "UTF-8"
    } else {
        enc.name()
    };
    (enc, label.to_string(), 0)
}

fn resolve_encoding_label(label: &str) -> &'static Encoding {
    match label.to_uppercase().replace(['_', ' '], "-").as_str() {
        "UTF-8" | "UTF8" | "UTF-8-BOM" => UTF_8,
        "GBK" => GBK,
        "GB18030" | "GB2312" => GB18030,
        "BIG5" => BIG5,
        "SHIFT-JIS" | "SJIS" => SHIFT_JIS,
        "UTF-16LE" | "UTF-16-LE" => UTF_16LE,
        "UTF-16BE" | "UTF-16-BE" => UTF_16BE,
        "WINDOWS-1252" | "ISO-8859-1" | "LATIN1" => WINDOWS_1252,
        _ => UTF_8,
    }
}

fn decode_line_bytes(raw: &[u8], enc: &'static Encoding) -> String {
    let trimmed = if raw.ends_with(b"\r\n") {
        &raw[..raw.len() - 2]
    } else if raw.ends_with(b"\n") || raw.ends_with(b"\r") {
        &raw[..raw.len() - 1]
    } else {
        raw
    };
    if trimmed.len() > MAX_SINGLE_LINE_BYTES {
        let (cow, _, _) = enc.decode(&trimmed[..MAX_SINGLE_LINE_BYTES]);
        format!("{} … [行过长，已截断至 8 KB 预览]", cow)
    } else {
        let (cow, _, _) = enc.decode(trimmed);
        cow.into_owned()
    }
}

fn build_index_background(session: Arc<HugeFileSession>) {
    let started = Instant::now();
    let Ok(mut file) = File::open(&session.path) else {
        session.index_done.store(true, Ordering::Release);
        return;
    };
    if session.bom_offset > 0 {
        let _ = file.seek(SeekFrom::Start(session.bom_offset as u64));
    }

    let mut buf = vec![0u8; 1024 * 1024]; // 1 MiB sequential read buffer
    let mut offset: u64 = session.bom_offset as u64;
    let mut lines_seen: u64 = 0;
    let mut local_checkpoints: Vec<u64> = Vec::with_capacity(256);

    loop {
        if session.cancelled.load(Ordering::Relaxed) {
            return;
        }
        let n = match file.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(_) => break,
        };
        let slice = &buf[..n];
        for (i, &b) in slice.iter().enumerate() {
            if b == b'\n' {
                lines_seen += 1;
                if lines_seen % CHECKPOINT_STRIDE == 0 {
                    local_checkpoints.push(offset + (i as u64) + 1);
                }
            }
        }
        offset += n as u64;
        if !local_checkpoints.is_empty() {
            if let Ok(mut guard) = session.checkpoints.write() {
                guard.extend_from_slice(&local_checkpoints);
            }
            local_checkpoints.clear();
        }
        session.indexed_bytes.store(offset, Ordering::Relaxed);
        // At least 1 line if non-empty
        session.total_lines.store(lines_seen + 1, Ordering::Relaxed);
    }

    let final_lines = if session.size_bytes <= session.bom_offset as u64 {
        0
    } else {
        lines_seen + 1
    };
    session.total_lines.store(final_lines, Ordering::Release);
    session.indexed_bytes.store(session.size_bytes, Ordering::Release);
    session
        .index_ms
        .store(started.elapsed().as_millis() as u64, Ordering::Release);
    session.index_done.store(true, Ordering::Release);
}

fn open_or_get_session(
    state: &HugeFileState,
    path: &str,
    force_encoding: Option<String>,
) -> Result<(Arc<HugeFileSession>, bool, u64), String> {
    let started = Instant::now();
    let p = Path::new(path);
    let meta = fs::metadata(p).map_err(|e| format!("读取大文件属性失败: {}", e))?;
    let size_bytes = meta.len();
    let mtime_ms = file_mtime_ms(&meta);

    // Reuse existing session if unchanged on disk and encoding matches
    {
        let guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(existing) = guard.get(path) {
            let enc_ok = force_encoding
                .as_deref()
                .map(|fe| fe.eq_ignore_ascii_case(&existing.encoding))
                .unwrap_or(true);
            if existing.size_bytes == size_bytes && existing.mtime_ms == mtime_ms && enc_ok {
                return Ok((existing.clone(), false, started.elapsed().as_millis() as u64));
            }
        }
    }

    // Read only first 64 KiB for instant open + encoding detection
    let mut f = File::open(p).map_err(|e| format!("打开大文件失败: {}", e))?;
    let mut sample = vec![0u8; 65536.min(size_bytes as usize)];
    let read_n = f
        .read(&mut sample)
        .map_err(|e| format!("读取大文件头部失败: {}", e))?;
    sample.truncate(read_n);

    if force_encoding.is_none() && is_likely_binary_sample(&sample) {
        let dummy = Arc::new(HugeFileSession {
            path: p.to_path_buf(),
            size_bytes,
            mtime_ms,
            encoding: "BINARY".to_string(),
            bom_offset: 0,
            checkpoints: RwLock::new(vec![0]),
            indexed_bytes: AtomicU64::new(size_bytes),
            total_lines: AtomicU64::new(0),
            index_done: AtomicBool::new(true),
            index_ms: AtomicU64::new(0),
            cancelled: AtomicBool::new(false),
        });
        return Ok((dummy, true, started.elapsed().as_millis() as u64));
    }

    let (_, detected_label, detected_bom) = detect_encoding_sample(&sample);
    let (encoding, bom_offset) = if let Some(forced) = force_encoding {
        let offset = if forced.to_uppercase().contains("UTF-8") && sample.starts_with(&[0xEF, 0xBB, 0xBF]) {
            3
        } else if sample.starts_with(&[0xFF, 0xFE]) || sample.starts_with(&[0xFE, 0xFF]) {
            2
        } else {
            0
        };
        (forced, offset)
    } else {
        (detected_label, detected_bom)
    };

    let session = Arc::new(HugeFileSession {
        path: p.to_path_buf(),
        size_bytes,
        mtime_ms,
        encoding,
        bom_offset,
        checkpoints: RwLock::new(vec![bom_offset as u64]),
        indexed_bytes: AtomicU64::new(0),
        total_lines: AtomicU64::new(1),
        index_done: AtomicBool::new(false),
        index_ms: AtomicU64::new(0),
        cancelled: AtomicBool::new(false),
    });

    {
        let mut guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(old) = guard.insert(path.to_string(), session.clone()) {
            old.cancelled.store(true, Ordering::Relaxed);
        }
    }

    let bg = session.clone();
    std::thread::spawn(move || build_index_background(bg));

    Ok((session, false, started.elapsed().as_millis() as u64))
}

#[tauri::command]
pub fn huge_file_open(
    state: State<'_, HugeFileState>,
    path: String,
    force_encoding: Option<String>,
) -> Result<HugeFileOpenInfo, String> {
    let (session, is_binary, open_ms) = open_or_get_session(&state, &path, force_encoding)?;
    Ok(HugeFileOpenInfo {
        path,
        size_bytes: session.size_bytes,
        mtime_ms: session.mtime_ms,
        encoding: session.encoding.clone(),
        is_binary,
        open_ms,
        indexed_bytes: session.indexed_bytes.load(Ordering::Relaxed),
        total_lines: session.total_lines.load(Ordering::Relaxed),
        index_done: session.index_done.load(Ordering::Acquire),
        index_ms: session.index_ms.load(Ordering::Relaxed),
    })
}

#[tauri::command]
pub fn huge_file_status(
    state: State<'_, HugeFileState>,
    path: String,
) -> Result<HugeFileStatus, String> {
    let session = {
        let guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
        guard.get(&path).cloned()
    }
    .ok_or_else(|| "大文件会话未打开".to_string())?;

    Ok(HugeFileStatus {
        size_bytes: session.size_bytes,
        indexed_bytes: session.indexed_bytes.load(Ordering::Relaxed),
        total_lines: session.total_lines.load(Ordering::Relaxed),
        index_done: session.index_done.load(Ordering::Acquire),
        index_ms: session.index_ms.load(Ordering::Relaxed),
    })
}

fn read_lines_from_session(
    session: &HugeFileSession,
    start_line: u64,
    line_count: usize,
    encoding_override: Option<&str>,
) -> Result<HugeFileLinesChunk, String> {
    let count = line_count.clamp(1, 2000);
    let enc = resolve_encoding_label(encoding_override.unwrap_or(&session.encoding));

    let cp_idx = (start_line / CHECKPOINT_STRIDE) as usize;
    let (cp_line, cp_offset) = {
        let cps = session.checkpoints.read().unwrap_or_else(|e| e.into_inner());
        if cp_idx < cps.len() {
            ((cp_idx as u64) * CHECKPOINT_STRIDE, cps[cp_idx])
        } else if let Some(&last_off) = cps.last() {
            (((cps.len() - 1) as u64) * CHECKPOINT_STRIDE, last_off)
        } else {
            (0, session.bom_offset as u64)
        }
    };

    let mut file = File::open(&session.path).map_err(|e| format!("读取大文件失败: {}", e))?;
    file.seek(SeekFrom::Start(cp_offset))
        .map_err(|e| format!("定位大文件偏移失败: {}", e))?;
    let mut reader = BufReader::with_capacity(128 * 1024, file);

    let mut cur_line = cp_line;
    let mut cur_offset = cp_offset;
    let mut raw_buf = Vec::with_capacity(512);

    while cur_line < start_line {
        raw_buf.clear();
        let n = reader
            .read_until(b'\n', &mut raw_buf)
            .map_err(|e| format!("跳过大文件行失败: {}", e))?;
        if n == 0 {
            break;
        }
        cur_offset += n as u64;
        cur_line += 1;
    }

    let chunk_byte_offset = cur_offset;
    let mut lines = Vec::with_capacity(count);
    for _ in 0..count {
        raw_buf.clear();
        let n = reader
            .read_until(b'\n', &mut raw_buf)
            .map_err(|e| format!("读取大文件行失败: {}", e))?;
        if n == 0 {
            break;
        }
        lines.push(decode_line_bytes(&raw_buf, enc));
    }

    Ok(HugeFileLinesChunk {
        start_line: cur_line,
        byte_offset: chunk_byte_offset,
        lines,
        total_lines: session.total_lines.load(Ordering::Relaxed),
        index_done: session.index_done.load(Ordering::Acquire),
        approximate_line: false,
    })
}

#[tauri::command]
pub fn huge_file_read_lines(
    state: State<'_, HugeFileState>,
    path: String,
    start_line: u64,
    line_count: usize,
    encoding: Option<String>,
) -> Result<HugeFileLinesChunk, String> {
    let session = {
        let guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
        guard.get(&path).cloned()
    };
    let session = match session {
        Some(s) => s,
        None => open_or_get_session(&state, &path, encoding.clone())?.0,
    };
    read_lines_from_session(&session, start_line, line_count, encoding.as_deref())
}

fn read_at_byte_from_session(
    session: &HugeFileSession,
    byte_offset: u64,
    line_count: usize,
    encoding_override: Option<&str>,
) -> Result<HugeFileLinesChunk, String> {
    let count = line_count.clamp(1, 2000);
    let enc = resolve_encoding_label(encoding_override.unwrap_or(&session.encoding));
    let target = byte_offset.min(session.size_bytes).max(session.bom_offset as u64);

    // Try to resolve exact line number from checkpoints if indexed up to `target`
    let (resolved_line, resolved_offset, approx) = {
        let cps = session.checkpoints.read().unwrap_or_else(|e| e.into_inner());
        let last_off = cps.last().copied().unwrap_or(0);
        if target <= last_off || session.index_done.load(Ordering::Acquire) {
            let idx = match cps.binary_search(&target) {
                Ok(i) => i,
                Err(0) => 0,
                Err(i) => i - 1,
            };
            let base_line = (idx as u64) * CHECKPOINT_STRIDE;
            let base_off = cps[idx];
            // Scan from base_off up to target to get exact line number
            let mut f = File::open(&session.path).map_err(|e| format!("读取大文件失败: {}", e))?;
            f.seek(SeekFrom::Start(base_off))
                .map_err(|e| format!("定位大文件失败: {}", e))?;
            let mut reader = BufReader::with_capacity(64 * 1024, f);
            let mut cur_off = base_off;
            let mut cur_line = base_line;
            let mut tmp = Vec::with_capacity(512);
            while cur_off < target {
                tmp.clear();
                let n = reader.read_until(b'\n', &mut tmp).unwrap_or(0);
                if n == 0 {
                    break;
                }
                if cur_off + (n as u64) > target {
                    break;
                }
                cur_off += n as u64;
                cur_line += 1;
            }
            (cur_line, cur_off, false)
        } else {
            // Instant byte seek even before background index reaches this offset!
            let mut f = File::open(&session.path).map_err(|e| format!("读取大文件失败: {}", e))?;
            f.seek(SeekFrom::Start(target))
                .map_err(|e| format!("定位大文件失败: {}", e))?;
            let mut reader = BufReader::with_capacity(64 * 1024, f);
            let mut aligned = target;
            if target > session.bom_offset as u64 {
                let mut skip = Vec::new();
                let n = reader.read_until(b'\n', &mut skip).unwrap_or(0);
                if aligned + (n as u64) < session.size_bytes {
                    aligned += n as u64;
                }
            }
            let est_lines = session.total_lines.load(Ordering::Relaxed).max(1);
            let indexed = session.indexed_bytes.load(Ordering::Relaxed).max(1);
            let approx_line = ((aligned as f64 / indexed as f64) * (est_lines as f64)) as u64;
            (approx_line, aligned, true)
        }
    };

    let mut file = File::open(&session.path).map_err(|e| format!("读取大文件失败: {}", e))?;
    file.seek(SeekFrom::Start(resolved_offset))
        .map_err(|e| format!("定位大文件偏移失败: {}", e))?;
    let mut reader = BufReader::with_capacity(128 * 1024, file);
    let mut raw_buf = Vec::with_capacity(512);
    let mut lines = Vec::with_capacity(count);
    for _ in 0..count {
        raw_buf.clear();
        let n = reader
            .read_until(b'\n', &mut raw_buf)
            .map_err(|e| format!("读取大文件行失败: {}", e))?;
        if n == 0 {
            break;
        }
        lines.push(decode_line_bytes(&raw_buf, enc));
    }

    Ok(HugeFileLinesChunk {
        start_line: resolved_line,
        byte_offset: resolved_offset,
        lines,
        total_lines: session.total_lines.load(Ordering::Relaxed),
        index_done: session.index_done.load(Ordering::Acquire),
        approximate_line: approx,
    })
}

#[tauri::command]
pub fn huge_file_read_at_byte(
    state: State<'_, HugeFileState>,
    path: String,
    byte_offset: u64,
    line_count: usize,
    encoding: Option<String>,
) -> Result<HugeFileLinesChunk, String> {
    let session = {
        let guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
        guard.get(&path).cloned()
    };
    let session = match session {
        Some(s) => s,
        None => open_or_get_session(&state, &path, encoding.clone())?.0,
    };
    read_at_byte_from_session(&session, byte_offset, line_count, encoding.as_deref())
}

fn search_in_session(
    session: &HugeFileSession,
    query: &str,
    start_byte: u64,
    case_sensitive: bool,
    max_hits: usize,
    encoding_override: Option<&str>,
) -> Result<HugeFileSearchResult, String> {
    let started = Instant::now();
    let trimmed = query;
    if trimmed.is_empty() {
        return Ok(HugeFileSearchResult {
            hits: Vec::new(),
            next_byte_offset: start_byte,
            reached_eof: true,
            elapsed_ms: 0,
            truncated_hits: false,
        });
    }

    let limit = max_hits.clamp(1, 500);
    let enc = resolve_encoding_label(encoding_override.unwrap_or(&session.encoding));
    let needle = if case_sensitive {
        trimmed.to_string()
    } else {
        trimmed.to_lowercase()
    };

    let start_pos = start_byte.max(session.bom_offset as u64).min(session.size_bytes);
    // Find nearest checkpoint at or before start_pos to track accurate 1-based line numbers
    let (mut cur_line, mut seek_pos) = {
        let cps = session.checkpoints.read().unwrap_or_else(|e| e.into_inner());
        let idx = match cps.binary_search(&start_pos) {
            Ok(i) => i,
            Err(0) => 0,
            Err(i) => i - 1,
        };
        ((idx as u64) * CHECKPOINT_STRIDE, cps.get(idx).copied().unwrap_or(session.bom_offset as u64))
    };

    let mut file = File::open(&session.path).map_err(|e| format!("搜索大文件失败: {}", e))?;
    file.seek(SeekFrom::Start(seek_pos))
        .map_err(|e| format!("定位大文件失败: {}", e))?;
    let mut reader = BufReader::with_capacity(512 * 1024, file);
    let mut raw_buf = Vec::with_capacity(1024);

    let mut hits = Vec::new();
    let mut reached_eof = false;
    let mut truncated_hits = false;

    loop {
        raw_buf.clear();
        let n = reader
            .read_until(b'\n', &mut raw_buf)
            .map_err(|e| format!("读取搜索行失败: {}", e))?;
        if n == 0 {
            reached_eof = true;
            break;
        }
        let line_byte = seek_pos;
        seek_pos += n as u64;
        cur_line += 1;

        if line_byte < start_pos {
            continue;
        }

        let decoded = decode_line_bytes(&raw_buf, enc);
        let matched = if case_sensitive {
            decoded.contains(&needle)
        } else {
            decoded.to_lowercase().contains(&needle)
        };

        if matched {
            let preview: String = decoded.chars().take(240).collect();
            hits.push(HugeFileSearchHit {
                line_number: cur_line,
                byte_offset: line_byte,
                preview,
            });
            if hits.len() >= limit {
                truncated_hits = true;
                break;
            }
        }
    }

    Ok(HugeFileSearchResult {
        hits,
        next_byte_offset: seek_pos,
        reached_eof,
        elapsed_ms: started.elapsed().as_millis() as u64,
        truncated_hits,
    })
}

#[tauri::command]
pub fn huge_file_search(
    state: State<'_, HugeFileState>,
    path: String,
    query: String,
    start_byte: Option<u64>,
    case_sensitive: Option<bool>,
    max_hits: Option<usize>,
    encoding: Option<String>,
) -> Result<HugeFileSearchResult, String> {
    let session = {
        let guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
        guard.get(&path).cloned()
    };
    let session = match session {
        Some(s) => s,
        None => open_or_get_session(&state, &path, encoding.clone())?.0,
    };
    search_in_session(
        &session,
        &query,
        start_byte.unwrap_or(0),
        case_sensitive.unwrap_or(false),
        max_hits.unwrap_or(200),
        encoding.as_deref(),
    )
}

#[tauri::command]
pub fn huge_file_close(state: State<'_, HugeFileState>, path: String) -> Result<(), String> {
    let mut guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(session) = guard.remove(&path) {
        session.cancelled.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn test_huge_file_sparse_index_random_seek_and_search() {
        let base = std::env::temp_dir().join(format!("np_test_huge_file_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let file_path = base.join("big.log");

        // Write 10,000 lines (> 2 checkpoints at 4,096 stride)
        {
            let mut f = File::create(&file_path).unwrap();
            for i in 1..=10_000u64 {
                if i == 8888 {
                    writeln!(f, "2026-12-30 ERROR CRITICAL_MARKER_8888 payload=0xFF").unwrap();
                } else {
                    writeln!(f, "2026-12-30 INFO line number {}", i).unwrap();
                }
            }
        }

        let state = HugeFileState::default();
        let path_str = file_path.to_string_lossy().to_string();
        let (session, is_bin, _) = open_or_get_session(&state, &path_str, None).unwrap();
        assert!(!is_bin);

        // Wait for background indexing to finish
        for _ in 0..100 {
            if session.index_done.load(Ordering::Acquire) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        assert!(session.index_done.load(Ordering::Acquire));
        assert!(session.total_lines.load(Ordering::Relaxed) >= 10_000);

        // Random jump to line 8887 (0-indexed -> 1-indexed line 8888)
        let chunk = read_lines_from_session(&session, 8887, 3, None).unwrap();
        assert_eq!(chunk.start_line, 8887);
        assert!(chunk.lines[0].contains("CRITICAL_MARKER_8888"));

        // Streaming search finds line 8888 cleanly
        let search = search_in_session(&session, "critical_marker_8888", 0, false, 50, None).unwrap();
        assert_eq!(search.hits.len(), 1);
        assert_eq!(search.hits[0].line_number, 8888);

        // Byte-seek to tail reads cleanly
        let tail_chunk =
            read_at_byte_from_session(&session, session.size_bytes.saturating_sub(256), 20, None)
                .unwrap();
        assert!(!tail_chunk.lines.is_empty());

        // Case-sensitive mismatch vs exact match
        let cs_miss = search_in_session(&session, "critical_marker_8888", 0, true, 50, None).unwrap();
        assert_eq!(cs_miss.hits.len(), 0);
        let cs_hit = search_in_session(&session, "CRITICAL_MARKER_8888", 0, true, 50, None).unwrap();
        assert_eq!(cs_hit.hits.len(), 1);

        let _ = fs::remove_dir_all(&base);
    }
}
