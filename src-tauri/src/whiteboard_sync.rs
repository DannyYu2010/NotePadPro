use qrcode::render::svg;
use qrcode::QrCode;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream, UdpSocket};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

const MOBILE_PAD_HTML: &str = include_str!("mobile_pad.html");

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhiteboardSyncCandidate {
    pub label: String,
    pub iface: String,
    pub ip: String,
    pub url: String,
    pub qr_svg: String,
    pub recommended: bool,
    pub is_hotspot: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhiteboardSyncInfo {
    pub url: String,
    pub ip: String,
    pub port: u16,
    pub token: String,
    pub qr_svg: String,
    pub candidates: Vec<WhiteboardSyncCandidate>,
    pub supports_auto_hotspot: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotspotActionResult {
    pub started: bool,
    pub opened_settings: bool,
    pub ssid: Option<String>,
    pub password: Option<String>,
    pub wifi_qr_svg: Option<String>,
    pub message: String,
}

struct SyncSession {
    stop_flag: Arc<AtomicBool>,
    port: u16,
    token: String,
    board_json: Arc<Mutex<String>>,
    clients: Arc<Mutex<Vec<TcpStream>>>,
}

#[derive(Default)]
pub struct WhiteboardSyncState(Mutex<Option<SyncSession>>);

#[derive(Debug, Clone)]
struct DetectedAdapter {
    iface: String,
    label: String,
    ip: Ipv4Addr,
    score: i32,
    is_hotspot: bool,
}

/// Returns true if an IPv4 address belongs to a virtual proxy TUN (e.g. Clash/Mihomo 198.18.0.0/15),
/// loopback, link-local, or non-unicast range that phones on LAN cannot reach.
fn is_unreachable_or_virtual_ip(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    if ip.is_loopback()
        || ip.is_link_local()
        || ip.is_unspecified()
        || ip.is_multicast()
        || ip.is_broadcast()
    {
        return true;
    }
    // RFC 2544 benchmarking range 198.18.0.0/15 — used as Fake-IP by Clash / Mihomo / Surge TUN
    if o[0] == 198 && (o[1] == 18 || o[1] == 19) {
        return true;
    }
    false
}

fn is_rfc1918_private(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    o[0] == 10
        || (o[0] == 172 && (16..=31).contains(&o[1]))
        || (o[0] == 192 && o[1] == 168)
}

fn is_cgnat_or_vpn_range(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    // 100.64.0.0/10 (Tailscale / CGNAT)
    o[0] == 100 && (64..=127).contains(&o[1])
}

/// macOS Internet Sharing creates `bridge100`..`bridge199` (typically 192.168.2.1).
fn is_macos_hotspot_bridge(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if let Some(num_str) = lower.strip_prefix("bridge") {
        if let Ok(num) = num_str.parse::<u32>() {
            return num >= 100;
        }
    }
    false
}

fn is_windows_hotspot_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.contains("wi-fi direct")
        || lower.contains("local area connection*")
        || lower.contains("本地连接*")
}

fn is_hotspot_adapter(iface: &str, label: &str, ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    // macOS Internet Sharing (`bridge100`, 192.168.2.1)
    if is_macos_hotspot_bridge(iface) {
        return true;
    }
    // Windows Mobile Hotspot (`192.168.137.1`)
    if o[0] == 192 && o[1] == 168 && o[2] == 137 && o[3] == 1 {
        return true;
    }
    if is_windows_hotspot_name(iface) || is_windows_hotspot_name(label) {
        return true;
    }
    // Linux / Kylin OS NetworkManager hotspot (`10.42.0.1`)
    if o[0] == 10 && o[1] == 42 && o[3] == 1 {
        return true;
    }
    false
}

fn is_virtual_interface_name(name: &str) -> bool {
    // Explicitly allow OS-shared hotspot interfaces!
    if is_macos_hotspot_bridge(name) || is_windows_hotspot_name(name) {
        return false;
    }
    let lower = name.to_ascii_lowercase();
    let blocked_prefixes = [
        "lo", "utun", "tun", "tap", "ppp", "wg", "tailscale", "zt", "docker", "br-", "veth",
        "virbr", "vmnet", "vboxnet", "awdl", "llw", "anpi", "bridge", "gif", "stf", "feth",
        "ipsec", "clash", "mihomo", "surge", "sing", "meta",
    ];
    if blocked_prefixes.iter().any(|p| lower.starts_with(p)) {
        return true;
    }
    let blocked_contains = [
        "virtual", "vmware", "virtualbox", "hyper-v", "vethernet", "loopback", "tailscale",
        "zerotier", "wireguard", "wintun", "clash", "mihomo", "surge", "vpn", "tap-windows",
    ];
    blocked_contains.iter().any(|k| lower.contains(k))
}

fn score_adapter(iface: &str, label: &str, ip: Ipv4Addr, is_hotspot: bool) -> i32 {
    let lower_if = iface.to_ascii_lowercase();
    let lower_lbl = label.to_ascii_lowercase();
    let mut score = 0;

    if is_rfc1918_private(ip) {
        score += 100;
    } else if is_cgnat_or_vpn_range(ip) {
        score -= 40;
    } else {
        score += 20;
    }

    if is_hotspot {
        // Keep Hotspot selectable, but do NOT hijack default Wi-Fi / LAN QR code unless the user clicks "Start Hotspot"!
        score += 15;
    } else if lower_lbl.contains("wi-fi")
        || lower_lbl.contains("wifi")
        || lower_lbl.contains("wlan")
        || lower_lbl.contains("wireless")
        || lower_lbl.contains("无线")
        || lower_if.starts_with("wlan")
        || lower_if.starts_with("wlp")
        || (cfg!(target_os = "macos") && lower_if == "en0")
    {
        score += 60;
    } else if lower_if.starts_with("en")
        || lower_if.starts_with("eth")
        || lower_if.starts_with("eno")
        || lower_lbl.contains("ethernet")
        || lower_lbl.contains("有线")
    {
        score += 35;
    }

    if ip.octets()[0] == 192 && ip.octets()[1] == 168 {
        score += 10;
    }

    score
}

#[cfg(target_os = "macos")]
fn read_macos_port_names() -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(out) = Command::new("networksetup")
        .arg("-listallhardwareports")
        .output()
    else {
        return map;
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let mut cur_port: Option<String> = None;
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("Hardware Port:") {
            cur_port = Some(rest.trim().to_string());
        } else if let Some(rest) = trimmed.strip_prefix("Device:") {
            if let Some(port_name) = cur_port.take() {
                map.insert(rest.trim().to_string(), port_name);
            }
        }
    }
    map
}

#[cfg(target_os = "macos")]
fn collect_os_lan_adapters() -> Vec<DetectedAdapter> {
    let port_names = read_macos_port_names();
    let mut adapters = Vec::new();
    let Ok(out) = Command::new("ifconfig").output() else {
        return adapters;
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let mut cur_iface = String::new();
    let mut cur_up = false;

    for line in text.lines() {
        if !line.starts_with('\t') && !line.starts_with(' ') {
            if let Some((name, rest)) = line.split_once(':') {
                cur_iface = name.trim().to_string();
                cur_up =
                    rest.contains("UP") && rest.contains("RUNNING") && !rest.contains("LOOPBACK");
            }
        } else if cur_up && !cur_iface.is_empty() && !is_virtual_interface_name(&cur_iface) {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("inet ") {
                if let Some(ip_str) = rest.split_whitespace().next() {
                    if let Ok(ip) = ip_str.parse::<Ipv4Addr>() {
                        if !is_unreachable_or_virtual_ip(ip) {
                            let hw = port_names
                                .get(&cur_iface)
                                .cloned()
                                .unwrap_or_else(|| cur_iface.clone());
                            let hotspot = is_hotspot_adapter(&cur_iface, &hw, ip);
                            let label = if hotspot {
                                format!("共享热点 ({})", cur_iface)
                            } else if hw.eq_ignore_ascii_case("Wi-Fi") {
                                format!("Wi-Fi ({})", cur_iface)
                            } else {
                                format!("{} ({})", hw, cur_iface)
                            };
                            let score = score_adapter(&cur_iface, &label, ip, hotspot);
                            adapters.push(DetectedAdapter {
                                iface: cur_iface.clone(),
                                label,
                                ip,
                                score,
                                is_hotspot: hotspot,
                            });
                        }
                    }
                }
            }
        }
    }
    adapters
}

#[cfg(target_os = "linux")]
fn collect_os_lan_adapters() -> Vec<DetectedAdapter> {
    let mut adapters = Vec::new();
    if let Ok(out) = Command::new("ip")
        .args(["-4", "-o", "addr", "show", "up"])
        .output()
    {
        let text = String::from_utf8_lossy(&out.stdout);
        for line in text.lines() {
            let cols: Vec<&str> = line.split_whitespace().collect();
            if cols.len() >= 4 {
                let iface = cols[1].trim_end_matches(':');
                if is_virtual_interface_name(iface) {
                    continue;
                }
                if let Some(inet_idx) = cols.iter().position(|&c| c == "inet") {
                    if let Some(cidr) = cols.get(inet_idx + 1) {
                        let ip_str = cidr.split('/').next().unwrap_or("");
                        if let Ok(ip) = ip_str.parse::<Ipv4Addr>() {
                            if !is_unreachable_or_virtual_ip(ip) {
                                let hotspot = is_hotspot_adapter(iface, iface, ip);
                                let label = if hotspot {
                                    format!("共享热点 ({})", iface)
                                } else if iface.starts_with("wl") {
                                    format!("Wi-Fi ({})", iface)
                                } else {
                                    format!("有线网卡 ({})", iface)
                                };
                                let score = score_adapter(iface, &label, ip, hotspot);
                                adapters.push(DetectedAdapter {
                                    iface: iface.to_string(),
                                    label,
                                    ip,
                                    score,
                                    is_hotspot: hotspot,
                                });
                            }
                        }
                    }
                }
            }
        }
    }
    adapters
}

fn clean_windows_adapter_label(raw: &str, hotspot: bool) -> String {
    if hotspot {
        return "共享热点".to_string();
    }
    let trimmed = raw.trim();
    for prefix in [
        "无线局域网适配器 ",
        "以太网适配器 ",
        "未知适配器 ",
        "Wireless LAN adapter ",
        "Ethernet adapter ",
        "Unknown adapter ",
    ] {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            return rest.trim().to_string();
        }
    }
    trimmed.to_string()
}

/// Parses `ipconfig` output (English or Chinese GBK-decoded) and extracts ONLY actual host IPv4 addresses,
/// strictly ignoring Subnet Mask (`子网掩码`) and Default Gateway (`默认网关`) lines!
fn parse_windows_ipconfig(text: &str) -> Vec<DetectedAdapter> {
    let mut adapters = Vec::new();
    let mut cur_name = String::new();
    for line in text.lines() {
        if !line.starts_with(' ') && !line.starts_with('\t') && line.trim_end().ends_with(':') {
            cur_name = line.trim().trim_end_matches(':').to_string();
            continue;
        }
        if cur_name.is_empty() || is_virtual_interface_name(&cur_name) {
            continue;
        }
        let Some((raw_key, raw_val)) = line.split_once(':') else {
            continue;
        };
        let key_lower = raw_key.to_ascii_lowercase();
        // Only match actual host IPv4 Address lines ("IPv4 地址", "IPv4 Address", "IP Address")
        // Never match "子网掩码" / "Subnet Mask" / "默认网关" / "Default Gateway"!
        let is_ipv4_line = key_lower.contains("ipv4")
            || (key_lower.contains("ip address") && !key_lower.contains("ipv6"))
            || (key_lower.contains("ip 地址") && !key_lower.contains("ipv6"));
        if !is_ipv4_line {
            continue;
        }
        let candidate = raw_val
            .trim()
            .split('(')
            .next()
            .unwrap_or("")
            .trim();
        if let Ok(ip) = candidate.parse::<Ipv4Addr>() {
            if ip.octets()[0] == 255 || is_unreachable_or_virtual_ip(ip) {
                continue;
            }
            let hotspot = is_hotspot_adapter(&cur_name, &cur_name, ip);
            let label = clean_windows_adapter_label(&cur_name, hotspot);
            let score = score_adapter(&cur_name, &label, ip, hotspot);
            adapters.push(DetectedAdapter {
                iface: cur_name.clone(),
                label,
                ip,
                score,
                is_hotspot: hotspot,
            });
        }
    }
    adapters
}

#[cfg(target_os = "windows")]
fn decode_windows_console_output(bytes: &[u8]) -> String {
    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.to_string();
    }
    let (cow, _, _) = encoding_rs::GBK.decode(bytes);
    cow.into_owned()
}

#[cfg(target_os = "windows")]
fn collect_os_lan_adapters() -> Vec<DetectedAdapter> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let Ok(out) = Command::new("ipconfig")
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return Vec::new();
    };
    let text = decode_windows_console_output(&out.stdout);
    parse_windows_ipconfig(&text)
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
fn collect_os_lan_adapters() -> Vec<DetectedAdapter> {
    Vec::new()
}

fn detect_lan_adapters() -> Vec<DetectedAdapter> {
    let mut adapters = collect_os_lan_adapters();
    let mut seen_ips: HashSet<Ipv4Addr> = adapters.iter().map(|a| a.ip).collect();

    for probe in [
        "192.168.0.1:80",
        "192.168.1.1:80",
        "192.168.2.1:80",
        "192.168.137.1:80",
        "10.0.0.1:80",
        "172.16.0.1:80",
        "8.8.8.8:80",
    ] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(probe).is_ok() {
                if let Ok(addr) = sock.local_addr() {
                    if let std::net::IpAddr::V4(ip) = addr.ip() {
                        if !is_unreachable_or_virtual_ip(ip) && !seen_ips.contains(&ip) {
                            seen_ips.insert(ip);
                            let hotspot = is_hotspot_adapter("lan", "局域网", ip);
                            let score = score_adapter("lan", "局域网", ip, hotspot) - 25;
                            adapters.push(DetectedAdapter {
                                iface: "lan".to_string(),
                                label: if hotspot {
                                    "共享热点".to_string()
                                } else {
                                    format!("局域网 ({})", ip)
                                },
                                ip,
                                score,
                                is_hotspot: hotspot,
                            });
                        }
                    }
                }
            }
        }
    }

    let mut best_by_ip: HashMap<Ipv4Addr, DetectedAdapter> = HashMap::new();
    for a in adapters {
        best_by_ip
            .entry(a.ip)
            .and_modify(|e| {
                if a.score > e.score {
                    *e = a.clone();
                }
            })
            .or_insert(a);
    }

    let mut sorted: Vec<DetectedAdapter> = best_by_ip.into_values().collect();
    sorted.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.iface.cmp(&b.iface)));

    if sorted.is_empty() {
        sorted.push(DetectedAdapter {
            iface: "lo".to_string(),
            label: "本机回环".to_string(),
            ip: Ipv4Addr::LOCALHOST,
            score: -100,
            is_hotspot: false,
        });
    }
    sorted
}

fn render_qr_svg(content: &str) -> Result<String, String> {
    let code = QrCode::new(content.as_bytes()).map_err(|e| format!("生成二维码失败: {}", e))?;
    Ok(code
        .render::<svg::Color<'_>>()
        .min_dimensions(184, 184)
        .quiet_zone(true)
        .dark_color(svg::Color("#0f172a"))
        .light_color(svg::Color("#ffffff"))
        .build())
}

fn build_candidates(port: u16, token: &str) -> Result<Vec<WhiteboardSyncCandidate>, String> {
    let adapters = detect_lan_adapters();
    let mut candidates = Vec::with_capacity(adapters.len());
    for (idx, ad) in adapters.into_iter().enumerate() {
        let ip_str = ad.ip.to_string();
        let url = format!("http://{}:{}/?t={}", ip_str, port, token);
        let qr_svg = render_qr_svg(&url)?;
        candidates.push(WhiteboardSyncCandidate {
            label: ad.label,
            iface: ad.iface,
            ip: ip_str,
            url,
            qr_svg,
            recommended: idx == 0,
            is_hotspot: ad.is_hotspot,
        });
    }
    Ok(candidates)
}

fn generate_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(123456789);
    let pid = std::process::id() as u128;
    let mixed = nanos ^ (pid.wrapping_mul(0x9E37_79B9_7F4A_7C15));
    format!("{:016x}", (mixed & 0xFFFF_FFFF_FFFF_FFFF) as u64)
}

fn extract_query_token(path_and_query: &str) -> Option<String> {
    let (_, query) = path_and_query.split_once('?')?;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == "t" {
                return Some(v.to_string());
            }
        }
    }
    None
}

fn write_http_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    head_only: bool,
) {
    let header = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",
        status,
        content_type,
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    if !head_only && !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn broadcast_state_to_clients(
    clients: &Arc<Mutex<Vec<TcpStream>>>,
    board_json: &str,
    app: &AppHandle,
) {
    let payload = format!("data: {}\n\n", board_json.replace('\n', " "));
    let bytes = payload.as_bytes();
    let count = {
        let mut guard = clients.lock().unwrap_or_else(|e| e.into_inner());
        guard.retain_mut(|stream| stream.write_all(bytes).is_ok() && stream.flush().is_ok());
        guard.len()
    };
    let _ = app.emit("wb-sync-clients", count);
}

fn handle_http_client(
    mut stream: TcpStream,
    token: String,
    board_json: Arc<Mutex<String>>,
    clients: Arc<Mutex<Vec<TcpStream>>>,
    stop_flag: Arc<AtomicBool>,
    app: AppHandle,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_nodelay(true);

    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    });

    let mut request_line = String::new();
    if reader.read_line(&mut request_line).is_err() || request_line.is_empty() {
        return;
    }
    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return;
    }
    let method = parts[0];
    let raw_target = parts[1];
    let path_only = raw_target.split('?').next().unwrap_or(raw_target);

    let mut content_length: usize = 0;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() || line.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") {
                content_length = v.trim().parse().unwrap_or(0);
            }
        }
    }

    if path_only == "/favicon.ico" {
        write_http_response(&mut stream, "204 No Content", "image/x-icon", b"", true);
        return;
    }

    if method == "OPTIONS" {
        let hdr = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nConnection: close\r\n\r\n";
        let _ = stream.write_all(hdr.as_bytes());
        let _ = stream.flush();
        return;
    }

    let provided = extract_query_token(raw_target);
    if provided.as_deref() != Some(token.as_str()) {
        write_http_response(
            &mut stream,
            "403 Forbidden",
            "text/plain; charset=utf-8",
            b"Invalid or expired NotePadPro sync token. Please rescan QR code.",
            method == "HEAD",
        );
        return;
    }

    match (method, path_only) {
        ("GET", "/") | ("GET", "/index.html") => {
            write_http_response(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                MOBILE_PAD_HTML.as_bytes(),
                false,
            );
        }
        ("HEAD", "/") | ("HEAD", "/index.html") => {
            write_http_response(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                MOBILE_PAD_HTML.as_bytes(),
                true,
            );
        }
        ("GET", "/api/state") => {
            let snapshot = {
                let g = board_json.lock().unwrap_or_else(|e| e.into_inner());
                g.clone()
            };
            write_http_response(
                &mut stream,
                "200 OK",
                "application/json; charset=utf-8",
                snapshot.as_bytes(),
                false,
            );
        }
        ("GET", "/api/stream") => {
            let _ = stream.set_read_timeout(None);
            let _ = stream.set_write_timeout(Some(Duration::from_secs(4)));
            let hdr = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache, no-transform\r\nX-Accel-Buffering: no\r\nAccess-Control-Allow-Origin: *\r\nConnection: keep-alive\r\n\r\n";
            if stream.write_all(hdr.as_bytes()).is_err() {
                return;
            }
            let initial = {
                let g = board_json.lock().unwrap_or_else(|e| e.into_inner());
                g.clone()
            };
            let init_msg = format!("data: {}\n\n", initial.replace('\n', " "));
            if stream.write_all(init_msg.as_bytes()).is_err() || stream.flush().is_err() {
                return;
            }

            let count = {
                let mut g = clients.lock().unwrap_or_else(|e| e.into_inner());
                g.push(stream);
                g.len()
            };
            let _ = app.emit("wb-sync-clients", count);
            let _ = stop_flag;
        }
        ("POST", "/api/event") => {
            if content_length > 8 * 1024 * 1024 {
                write_http_response(
                    &mut stream,
                    "413 Payload Too Large",
                    "text/plain",
                    b"too large",
                    false,
                );
                return;
            }
            let mut body = vec![0u8; content_length];
            if content_length > 0 && reader.read_exact(&mut body).is_err() {
                write_http_response(
                    &mut stream,
                    "400 Bad Request",
                    "text/plain",
                    b"bad body",
                    false,
                );
                return;
            }
            if let Ok(json_str) = String::from_utf8(body) {
                let _ = app.emit("wb-sync-event", json_str);
            }
            write_http_response(
                &mut stream,
                "200 OK",
                "application/json",
                b"{\"ok\":true}",
                false,
            );
        }
        _ => {
            write_http_response(
                &mut stream,
                "404 Not Found",
                "text/plain",
                b"not found",
                method == "HEAD",
            );
        }
    }
}

fn stop_session_inner(guard: &mut Option<SyncSession>, app: &AppHandle) {
    if let Some(sess) = guard.take() {
        sess.stop_flag.store(true, Ordering::SeqCst);
        if let Ok(mut clients) = sess.clients.lock() {
            clients.clear();
        }
        let _ = app.emit("wb-sync-clients", 0usize);
    }
}

#[tauri::command]
pub fn start_whiteboard_sync(
    app: AppHandle,
    state: State<'_, WhiteboardSyncState>,
    initial_board_json: String,
) -> Result<WhiteboardSyncInfo, String> {
    let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    stop_session_inner(&mut guard, &app);

    let listener = TcpListener::bind("0.0.0.0:0")
        .map_err(|e| format!("启动局域网画板服务失败: {}", e))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("配置网络监听失败: {}", e))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("获取监听端口失败: {}", e))?
        .port();

    let token = generate_token();
    let candidates = build_candidates(port, &token)?;
    let primary = candidates[0].clone();

    let stop_flag = Arc::new(AtomicBool::new(false));
    let board_json = Arc::new(Mutex::new(initial_board_json));
    let clients: Arc<Mutex<Vec<TcpStream>>> = Arc::new(Mutex::new(Vec::new()));

    let t_stop = Arc::clone(&stop_flag);
    let t_token = token.clone();
    let t_board = Arc::clone(&board_json);
    let t_clients = Arc::clone(&clients);
    let t_app = app.clone();

    thread::spawn(move || {
        let mut tick = 0u64;
        while !t_stop.load(Ordering::SeqCst) {
            match listener.accept() {
                Ok((stream, _)) => {
                    let c_token = t_token.clone();
                    let c_board = Arc::clone(&t_board);
                    let c_clients = Arc::clone(&t_clients);
                    let c_stop = Arc::clone(&t_stop);
                    let c_app = t_app.clone();
                    thread::spawn(move || {
                        handle_http_client(stream, c_token, c_board, c_clients, c_stop, c_app);
                    });
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(25));
                    tick += 1;
                    if tick % 200 == 0 {
                        let count = {
                            let mut g = t_clients.lock().unwrap_or_else(|e| e.into_inner());
                            let before = g.len();
                            g.retain_mut(|s| {
                                s.write_all(b": ping\n\n").is_ok() && s.flush().is_ok()
                            });
                            if g.len() != before {
                                Some(g.len())
                            } else {
                                None
                            }
                        };
                        if let Some(c) = count {
                            let _ = t_app.emit("wb-sync-clients", c);
                        }
                    }
                }
                Err(_) => break,
            }
        }
    });

    *guard = Some(SyncSession {
        stop_flag,
        port,
        token: token.clone(),
        board_json,
        clients,
    });

    Ok(WhiteboardSyncInfo {
        url: primary.url,
        ip: primary.ip,
        port,
        token,
        qr_svg: primary.qr_svg,
        candidates,
        supports_auto_hotspot: cfg!(target_os = "windows"),
    })
}

#[tauri::command]
pub fn refresh_whiteboard_sync_candidates(
    state: State<'_, WhiteboardSyncState>,
) -> Result<Vec<WhiteboardSyncCandidate>, String> {
    let (port, token) = {
        let guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
        let Some(sess) = guard.as_ref() else {
            return Ok(Vec::new());
        };
        (sess.port, sess.token.clone())
    };
    build_candidates(port, &token)
}

#[tauri::command]
pub fn open_system_hotspot() -> Result<HotspotActionResult, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        // Official Windows 10/11 WinRT API with proper AsTask() awaiting + automatic 2.4 GHz band fallback
        // (Fixes "我们无法设置移动热点" caused by 5 GHz DFS channel conflict on Intel/Realtek laptops!)
        let ps_script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
})[0]
function Await-Op($op, $resType) {
  $t = $asTaskGeneric.MakeGenericMethod($resType).Invoke($null, @($op))
  $null = $t.Wait(10000)
  return $t.Result
}
function Await-Action($act) {
  $t = $asTaskAction.Invoke($null, @($act))
  $null = $t.Wait(8000)
}

$null = [Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime]
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime]
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime]

$profile = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
if ($null -eq $profile) {
  $profiles = [Windows.Networking.Connectivity.NetworkInformation]::GetConnectionProfiles()
  foreach ($p in $profiles) {
    if ($p.GetNetworkConnectivityLevel().ToString() -ne 'None') { $profile = $p; break }
  }
}
if ($null -eq $profile) {
  Write-Output "ERR=NO_PROFILE"
  exit 0
}

$cap = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::GetTetheringCapabilityFromConnectionProfile($profile).ToString()
Write-Output ("CAP=" + $cap)
$mgr = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($profile)
$cfg = $mgr.GetCurrentAccessPointConfiguration()
$opStatus = "AlreadyOn"
$opErr = ""

if ($mgr.TetheringOperationalState.ToString() -ne 'On') {
  $res = Await-Op ($mgr.StartTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])
  $opStatus = $res.Status.ToString()
  $opErr = $res.AdditionalErrorMessage
  # If default band failed (very common on 5GHz DFS corporate Wi-Fi), force 2.4GHz band and retry once!
  if ($mgr.TetheringOperationalState.ToString() -ne 'On') {
    try {
      $cfg.Band = [Windows.Networking.NetworkOperators.TetheringWiFiBand]::TwoPointFourGigahertz
      Await-Action ($mgr.ConfigureAccessPointAsync($cfg))
      $res2 = Await-Op ($mgr.StartTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])
      $opStatus = $res2.Status.ToString()
      $opErr = $res2.AdditionalErrorMessage
    } catch {}
  }
}

Write-Output ("SSID=" + $cfg.Ssid)
Write-Output ("PASS=" + $cfg.Passphrase)
Write-Output ("STATE=" + $mgr.TetheringOperationalState.ToString())
Write-Output ("STATUS=" + $opStatus)
Write-Output ("ERRMSG=" + $opErr)
"#;
        let mut diag_reason = String::new();
        if let Ok(out) = Command::new("powershell")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                ps_script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            let text = decode_windows_console_output(&out.stdout);
            let mut ssid = None;
            let mut pass = None;
            let mut state_on = false;
            let mut cap = String::new();
            let mut op_status = String::new();
            let mut op_err = String::new();
            for ln in text.lines() {
                if let Some(v) = ln.strip_prefix("SSID=") {
                    if !v.trim().is_empty() {
                        ssid = Some(v.trim().to_string());
                    }
                } else if let Some(v) = ln.strip_prefix("PASS=") {
                    pass = Some(v.trim().to_string());
                } else if let Some(v) = ln.strip_prefix("STATE=") {
                    if v.trim().eq_ignore_ascii_case("On") {
                        state_on = true;
                    }
                } else if let Some(v) = ln.strip_prefix("CAP=") {
                    cap = v.trim().to_string();
                } else if let Some(v) = ln.strip_prefix("STATUS=") {
                    op_status = v.trim().to_string();
                } else if let Some(v) = ln.strip_prefix("ERRMSG=") {
                    op_err = v.trim().to_string();
                }
            }
            if state_on {
                let esc_wifi = |raw: &str| {
                    raw.replace('\\', "\\\\")
                        .replace(';', "\\;")
                        .replace(',', "\\,")
                        .replace('"', "\\\"")
                        .replace(':', "\\:")
                };
                let wifi_qr_svg = ssid.as_ref().and_then(|s| {
                    let p = pass.as_deref().unwrap_or("");
                    let payload = format!("WIFI:T:WPA;S:{};P:{};;", esc_wifi(s), esc_wifi(p));
                    render_qr_svg(&payload).ok()
                });
                return Ok(HotspotActionResult {
                    started: true,
                    opened_settings: false,
                    ssid,
                    password: pass,
                    wifi_qr_svg,
                    message: "Windows 移动热点已开启".to_string(),
                });
            }
            if cap.contains("GroupPolicy") {
                diag_reason = "系统组策略禁止开启移动热点".to_string();
            } else if cap.contains("Hardware") {
                diag_reason = "当前无线网卡驱动不支持并发移动热点（请检查设备管理器中 Microsoft Wi-Fi Direct Virtual Adapter 是否被禁用）".to_string();
            } else if !op_err.is_empty() {
                diag_reason = format!("Windows 拒绝开启热点（{} / {}）", op_status, op_err);
            } else if !op_status.is_empty() && op_status != "Success" {
                diag_reason = format!("Windows 移动热点启动失败（{}），若连的是公司 5GHz/企业 Wi-Fi 请改用同一 Wi-Fi 扫码", op_status);
            }
        }
        // Fallback: open Windows Mobile Hotspot settings page
        let _ = Command::new("cmd")
            .args(["/C", "start", "", "ms-settings:network-mobilehotspot"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
        return Ok(HotspotActionResult {
            started: false,
            opened_settings: true,
            ssid: None,
            password: None,
            wifi_qr_svg: None,
            message: if diag_reason.is_empty() {
                "系统未能自动开启热点，已打开移动热点设置".to_string()
            } else {
                diag_reason
            },
        });
    }

    #[cfg(target_os = "macos")]
    {
        let default_ssid = Command::new("scutil")
            .args(["--get", "ComputerName"])
            .output()
            .ok()
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .filter(|s| !s.is_empty());

        let status = Command::new("open")
            .arg("x-apple.systempreferences:com.apple.Sharing-Settings.extension")
            .status();
        if !status.map(|s| s.success()).unwrap_or(false) {
            let _ = Command::new("open")
                .arg("x-apple.systempreferences:com.apple.preferences.sharing")
                .spawn();
        }
        return Ok(HotspotActionResult {
            started: false,
            opened_settings: true,
            ssid: default_ssid,
            password: None,
            wifi_qr_svg: None,
            message: "请在系统「共享」中打开「互联网共享」，再切到「热点码」扫码加入".to_string(),
        });
    }

    #[cfg(target_os = "linux")]
    {
        let launched = Command::new("ukui-control-center").args(["-m", "wlanconnect"]).spawn().is_ok()
            || Command::new("gnome-control-center").arg("wifi").spawn().is_ok()
            || Command::new("nm-connection-editor").spawn().is_ok();
        Ok(HotspotActionResult {
            started: false,
            opened_settings: launched,
            ssid: None,
            password: None,
            wifi_qr_svg: None,
            message: if launched {
                "已打开系统 Wi-Fi 热点设置，开启后将自动识别".to_string()
            } else {
                "请在系统网络设置中开启 Wi-Fi 热点，开启后会自动识别".to_string()
            },
        })
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    {
        Ok(HotspotActionResult {
            started: false,
            opened_settings: false,
            ssid: None,
            password: None,
            wifi_qr_svg: None,
            message: "请在系统设置中开启热点".to_string(),
        })
    }
}

#[tauri::command]
pub fn close_system_hotspot() -> Result<HotspotActionResult, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let ps_script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await-Op($op, $resType) {
  $t = $asTaskGeneric.MakeGenericMethod($resType).Invoke($null, @($op))
  $null = $t.Wait(10000)
  return $t.Result
}
$null = [Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime]
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime]
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime]

$profile = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
if ($null -eq $profile) {
  $profiles = [Windows.Networking.Connectivity.NetworkInformation]::GetConnectionProfiles()
  foreach ($p in $profiles) {
    if ($p.GetNetworkConnectivityLevel().ToString() -ne 'None') { $profile = $p; break }
  }
}
if ($null -eq $profile) {
  Write-Output "STATE=Off"
  exit 0
}
$mgr = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($profile)
if ($mgr.TetheringOperationalState.ToString() -ne 'Off') {
  $null = Await-Op ($mgr.StopTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])
}
Write-Output ("STATE=" + $mgr.TetheringOperationalState.ToString())
"#;
        if let Ok(out) = Command::new("powershell")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                ps_script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            let text = decode_windows_console_output(&out.stdout);
            if text.lines().any(|l| l.trim().eq_ignore_ascii_case("STATE=Off")) {
                return Ok(HotspotActionResult {
                    started: false,
                    opened_settings: false,
                    ssid: None,
                    password: None,
                    wifi_qr_svg: None,
                    message: "已关闭 Windows 移动热点".to_string(),
                });
            }
        }
        let _ = Command::new("cmd")
            .args(["/C", "start", "", "ms-settings:network-mobilehotspot"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
        return Ok(HotspotActionResult {
            started: false,
            opened_settings: true,
            ssid: None,
            password: None,
            wifi_qr_svg: None,
            message: "已打开系统移动热点设置，请手动关闭热点".to_string(),
        });
    }

    #[cfg(not(target_os = "windows"))]
    {
        Ok(HotspotActionResult {
            started: false,
            opened_settings: false,
            ssid: None,
            password: None,
            wifi_qr_svg: None,
            message: "请在系统设置中关闭热点".to_string(),
        })
    }
}

#[tauri::command]
pub fn push_whiteboard_sync_state(
    app: AppHandle,
    state: State<'_, WhiteboardSyncState>,
    board_json: String,
) -> Result<(), String> {
    let guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(sess) = guard.as_ref() {
        {
            let mut b = sess.board_json.lock().unwrap_or_else(|e| e.into_inner());
            *b = board_json.clone();
        }
        broadcast_state_to_clients(&sess.clients, &board_json, &app);
    }
    Ok(())
}

#[tauri::command]
pub fn stop_whiteboard_sync(
    app: AppHandle,
    state: State<'_, WhiteboardSyncState>,
) -> Result<(), String> {
    let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    stop_session_inner(&mut guard, &app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_filters_proxy_tun_and_supports_os_hotspots() {
        // Fake-IP from Clash/Mihomo/Surge TUN must be rejected
        assert!(is_unreachable_or_virtual_ip(Ipv4Addr::new(198, 18, 0, 1)));
        assert!(is_unreachable_or_virtual_ip(Ipv4Addr::new(198, 19, 255, 1)));
        assert!(is_unreachable_or_virtual_ip(Ipv4Addr::new(127, 0, 0, 1)));
        assert!(is_unreachable_or_virtual_ip(Ipv4Addr::new(169, 254, 10, 5)));
        assert!(!is_unreachable_or_virtual_ip(Ipv4Addr::new(192, 168, 0, 137)));

        // Virtual/VPN adapters rejected, Thunderbolt bridge0 rejected
        assert!(is_virtual_interface_name("utun4"));
        assert!(is_virtual_interface_name("bridge0"));
        assert!(is_virtual_interface_name("awdl0"));
        assert!(is_virtual_interface_name("docker0"));

        // OS-shared hotspots MUST be allowed & prioritized!
        assert!(!is_virtual_interface_name("bridge100"));
        assert!(is_hotspot_adapter("bridge100", "bridge100", Ipv4Addr::new(192, 168, 2, 1)));
        assert!(!is_virtual_interface_name("Local Area Connection* 10"));
        assert!(is_hotspot_adapter(
            "Local Area Connection* 10",
            "Local Area Connection* 10",
            Ipv4Addr::new(192, 168, 137, 1)
        ));
        assert!(is_hotspot_adapter("wlan0", "wlan0", Ipv4Addr::new(10, 42, 0, 1)));

        let hotspot_score = score_adapter("bridge100", "共享热点 (bridge100)", Ipv4Addr::new(192, 168, 2, 1), true);
        let wifi_score = score_adapter("en0", "Wi-Fi (en0)", Ipv4Addr::new(192, 168, 0, 137), false);
        let eth_score = score_adapter("en8", "AX88179A (en8)", Ipv4Addr::new(192, 168, 1, 99), false);
        // Normal Wi-Fi/Ethernet should stay default so hotspot never hijacks same-LAN scanning!
        assert!(wifi_score > eth_score && eth_score > hotspot_score);

        // Live machine check: never returns 198.18.0.1
        let detected = detect_lan_adapters();
        assert!(!detected.is_empty());
        assert!(!detected.iter().any(|a| a.ip == Ipv4Addr::new(198, 18, 0, 1)));
    }

    #[test]
    fn test_windows_ipconfig_excludes_subnet_mask_and_gateway() {
        let sample = "\
Windows IP 配置

无线局域网适配器 WLAN:

   连接特定的 DNS 后缀 . . . . . . . :
   本地链接 IPv6 地址. . . . . . . . : fe80::1234:5678%12
   IPv4 地址 . . . . . . . . . . . . : 10.176.66.181(首选)
   子网掩码  . . . . . . . . . . . . : 255.255.252.0
   默认网关. . . . . . . . . . . . . : 10.176.64.1

无线局域网适配器 本地连接* 10:

   连接特定的 DNS 后缀 . . . . . . . :
   IPv4 地址 . . . . . . . . . . . . : 192.168.137.1
   子网掩码  . . . . . . . . . . . . : 255.255.255.0
   默认网关. . . . . . . . . . . . . :
";
        let parsed = parse_windows_ipconfig(sample);
        assert_eq!(parsed.len(), 2);
        let ips: Vec<Ipv4Addr> = parsed.iter().map(|a| a.ip).collect();
        assert!(ips.contains(&Ipv4Addr::new(10, 176, 66, 181)));
        assert!(ips.contains(&Ipv4Addr::new(192, 168, 137, 1)));
        // Must NEVER include subnet mask or default gateway!
        assert!(!ips.contains(&Ipv4Addr::new(255, 255, 252, 0)));
        assert!(!ips.contains(&Ipv4Addr::new(10, 176, 64, 1)));
        assert_eq!(parsed[0].label, "WLAN");
        assert_eq!(parsed[1].label, "共享热点");
        assert!(parsed[1].is_hotspot);
    }
}
