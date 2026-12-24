use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{AppHandle, WebviewUrl, WebviewWindowBuilder};

static WINDOW_COUNTER: AtomicUsize = AtomicUsize::new(1);

#[tauri::command]
pub fn open_new_window(
    app: AppHandle,
    file_path: Option<String>,
    vault_path: Option<String>,
    title: Option<String>,
) -> Result<String, String> {
    let idx = WINDOW_COUNTER.fetch_add(1, Ordering::SeqCst);
    let label = format!("notepadpro-win-{}", idx);

    let mut params = Vec::new();
    if let Some(f) = file_path {
        params.push(format!("file={}", url_encode(&f)));
    }
    if let Some(v) = vault_path {
        params.push(format!("vault={}", url_encode(&v)));
    }

    let url_str = if params.is_empty() {
        "index.html".to_string()
    } else {
        format!("index.html?{}", params.join("&"))
    };

    let win_title = title.unwrap_or_else(|| format!("NotePadPro — 窗口 {}", idx + 1));

    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url_str.into()))
        .title(win_title)
        .inner_size(1160.0, 780.0)
        .min_inner_size(720.0, 480.0)
        .resizable(true)
        .build()
        .map_err(|e| format!("创建独立窗口失败: {}", e))?;

    Ok(label)
}

fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}
