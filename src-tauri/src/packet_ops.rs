use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::net::{Ipv4Addr, Ipv6Addr};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::State;

/// Cap maximum indexed packets per capture to keep memory lean even on multi-GB captures.
const MAX_INDEXED_PACKETS: usize = 300_000;

#[derive(Default)]
pub struct PacketCaptureState {
    sessions: Mutex<HashMap<String, Arc<PacketCaptureSession>>>,
}

#[derive(Debug, Clone)]
struct IndexedPacket {
    no: u32,
    file_offset: u64,
    cap_len: u32,
    wire_len: u32,
    link_type: u32,
    ts_sec: u64,
    ts_psec: u64, // 0..999_999_999_999
    has_expcap: bool,
    dev_id: Option<u8>,
    port_id: Option<u8>,
    expcap_flags: Option<u8>,
    expcap_dropped: Option<u16>,
    vlan_id: Option<u16>,
    src: String,
    dst: String,
    src_port: Option<u16>,
    dst_port: Option<u16>,
    protocol: String,
    info: String,
    tcp_flags: u8,
    ip_proto: u8,
    payload_offset_in_frame: usize,
    payload_len: usize,
}

struct PacketCaptureSession {
    path: PathBuf,
    format: String,
    has_expcap: bool,
    size_bytes: u64,
    open_ms: u64,
    truncated_packets: bool,
    packets: Vec<IndexedPacket>,
    proto_counts: HashMap<String, u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PacketOpenSummary {
    pub path: String,
    pub format: String,
    pub has_expcap: bool,
    pub size_bytes: u64,
    pub total_packets: usize,
    pub truncated_packets: bool,
    pub open_ms: u64,
    pub proto_counts: HashMap<String, u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PacketRowDto {
    pub no: u32,
    pub time_abs: String,
    pub delta_str: String,
    pub src: String,
    pub dst: String,
    pub src_port: Option<u16>,
    pub dst_port: Option<u16>,
    pub protocol: String,
    pub length: u32,
    pub info: String,
    pub dev_port: Option<String>,
    pub expcap_flags: Option<String>,
    pub vlan_id: Option<u16>,
    pub is_error: bool,
    pub is_tcp: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PacketQueryResult {
    pub total_matched: usize,
    pub offset: usize,
    pub rows: Vec<PacketRowDto>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DissectField {
    pub name: String,
    pub value: String,
    pub start_byte: usize,
    pub end_byte: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DissectLayer {
    pub name: String,
    pub summary: String,
    pub start_byte: usize,
    pub end_byte: usize,
    pub fields: Vec<DissectField>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PacketDetailDto {
    pub no: u32,
    pub time_abs: String,
    pub wire_len: u32,
    pub cap_len: u32,
    pub protocol: String,
    pub is_tcp: bool,
    pub layers: Vec<DissectLayer>,
    pub raw_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TcpStreamSegment {
    pub packet_no: u32,
    pub direction: String, // "client" | "server"
    pub time_abs: String,
    pub byte_len: usize,
    pub text: String,
    pub hex: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TcpStreamResult {
    pub client_endpoint: String,
    pub server_endpoint: String,
    pub total_packets: usize,
    pub total_bytes: usize,
    pub segments: Vec<TcpStreamSegment>,
}

fn read_u16_e(b: &[u8], le: bool) -> u16 {
    if le {
        u16::from_le_bytes([b[0], b[1]])
    } else {
        u16::from_be_bytes([b[0], b[1]])
    }
}

fn read_u32_e(b: &[u8], le: bool) -> u32 {
    if le {
        u32::from_le_bytes([b[0], b[1], b[2], b[3]])
    } else {
        u32::from_be_bytes([b[0], b[1], b[2], b[3]])
    }
}

fn read_u16_be(b: &[u8]) -> u16 {
    u16::from_be_bytes([b[0], b[1]])
}

fn read_u32_be(b: &[u8]) -> u32 {
    u32::from_be_bytes([b[0], b[1], b[2], b[3]])
}

fn format_mac(b: &[u8]) -> String {
    format!(
        "{:02x}:{:02x}:{:02x}:{:02x}:{:02x}:{:02x}",
        b[0], b[1], b[2], b[3], b[4], b[5]
    )
}

fn format_ts_abs(ts_sec: u64, ts_psec: u64, has_psec: bool) -> String {
    use chrono::{DateTime, Local};
    let ns = ((ts_psec / 1_000) % 1_000_000_000) as u32;
    let ps_rem = ts_psec % 1_000;
    if let Some(dt) = DateTime::from_timestamp(ts_sec as i64, ns) {
        let local: DateTime<Local> = dt.into();
        if has_psec {
            format!(
                "{}.{:09}{:03}",
                local.format("%H:%M:%S"),
                ns,
                ps_rem
            )
        } else {
            format!("{}.{:06}", local.format("%H:%M:%S"), ns / 1000)
        }
    } else {
        format!("{}.{:012}", ts_sec, ts_psec)
    }
}

fn format_delta_ps(delta_ps: i128) -> String {
    let sign = if delta_ps < 0 { "-" } else { "+" };
    let abs = delta_ps.unsigned_abs();
    if abs < 1_000 {
        format!("{}{}ps", sign, abs)
    } else if abs < 1_000_000 {
        format!("{}{:.2}ns", sign, abs as f64 / 1_000.0)
    } else if abs < 1_000_000_000 {
        format!("{}{:.2}µs", sign, abs as f64 / 1_000_000.0)
    } else if abs < 1_000_000_000_000 {
        format!("{}{:.3}ms", sign, abs as f64 / 1_000_000_000.0)
    } else {
        format!("{}{:.4}s", sign, abs as f64 / 1_000_000_000_000.0)
    }
}

fn decode_expcap_flags(flags: u8) -> String {
    let mut parts = Vec::new();
    if flags & 0x01 != 0 {
        parts.push("HASCRC");
    }
    if flags & 0x02 != 0 {
        parts.push("ABORT");
    }
    if flags & 0x04 != 0 {
        parts.push("CORRUPT");
    }
    if flags & 0x08 != 0 {
        parts.push("TRUNC");
    }
    if flags & 0x10 != 0 {
        parts.push("SWOVFL");
    }
    if flags & 0x20 != 0 {
        parts.push("HWOVFL");
    }
    if parts.is_empty() {
        "OK".to_string()
    } else {
        parts.join("|")
    }
}

struct ExpcapFooter {
    ts_secs: u64,
    ts_psecs: u64,
    flags: u8,
    dev_id: u8,
    port_id: u8,
    dropped: Option<u16>,
    new_fcs: Option<u32>,
}

/// Parse Exablaze 16-byte `expcap_pktftr_t` appended at the tail of captured frames:
///   [0..4]  u32 LE ts_secs
///   [4..9]  40-bit LE ts_psecs (< 1_000_000_000_000)
///   [9]     u8 flags
///   [10]    u8 dev_id
///   [11]    u8 port_id
///   [12..16] u32 LE new_fcs (if flags & 0x01) else u16 LE dropped + u16 reserved
fn parse_expcap_footer(raw: &[u8], pcap_ts_sec: u64, force_expcap: bool) -> Option<ExpcapFooter> {
    if raw.len() < 16 {
        return None;
    }
    let ftr = &raw[raw.len() - 16..];
    let ts_secs = u32::from_le_bytes([ftr[0], ftr[1], ftr[2], ftr[3]]) as u64;
    let ts_psecs = (ftr[4] as u64)
        | ((ftr[5] as u64) << 8)
        | ((ftr[6] as u64) << 16)
        | ((ftr[7] as u64) << 24)
        | ((ftr[8] as u64) << 32);
    let flags = ftr[9];
    let dev_id = ftr[10];
    let port_id = ftr[11];

    // Heuristic validation when not forced by `.expcap` extension:
    // ts_psecs must be < 1 second in picoseconds and ts_secs must closely match PCAP record header ts_sec
    if ts_psecs >= 1_000_000_000_000 {
        return None;
    }
    if !force_expcap {
        let diff = ts_secs.abs_diff(pcap_ts_sec);
        if diff > 2 || (flags & 0xC0) != 0 || dev_id > 64 || port_id > 64 {
            return None;
        }
    }

    let has_crc = (flags & 0x01) != 0;
    let (dropped, new_fcs) = if has_crc {
        (None, Some(u32::from_le_bytes([ftr[12], ftr[13], ftr[14], ftr[15]])))
    } else {
        (Some(u16::from_le_bytes([ftr[12], ftr[13]])), None)
    };

    Some(ExpcapFooter {
        ts_secs,
        ts_psecs,
        flags,
        dev_id,
        port_id,
        dropped,
        new_fcs,
    })
}

fn format_tcp_flags(flags: u8) -> String {
    let mut list = Vec::new();
    if flags & 0x02 != 0 { list.push("SYN"); }
    if flags & 0x10 != 0 { list.push("ACK"); }
    if flags & 0x08 != 0 { list.push("PSH"); }
    if flags & 0x01 != 0 { list.push("FIN"); }
    if flags & 0x04 != 0 { list.push("RST"); }
    if flags & 0x20 != 0 { list.push("URG"); }
    if list.is_empty() {
        "NONE".to_string()
    } else {
        list.join(", ")
    }
}

fn parse_dns_qname(dns: &[u8], mut off: usize) -> Option<(String, usize)> {
    let mut labels = Vec::new();
    let mut jumped = false;
    let mut end_off = off;
    let mut guard = 0;
    while off < dns.len() && guard < 64 {
        guard += 1;
        let len = dns[off];
        if len == 0 {
            if !jumped {
                end_off = off + 1;
            }
            break;
        }
        if (len & 0xC0) == 0xC0 {
            if off + 1 >= dns.len() {
                break;
            }
            let ptr = (((len & 0x3F) as usize) << 8) | (dns[off + 1] as usize);
            if !jumped {
                end_off = off + 2;
                jumped = true;
            }
            off = ptr;
            continue;
        }
        let l = len as usize;
        if off + 1 + l > dns.len() {
            break;
        }
        labels.push(String::from_utf8_lossy(&dns[off + 1..off + 1 + l]).to_string());
        off += 1 + l;
    }
    if labels.is_empty() {
        None
    } else {
        Some((labels.join("."), end_off))
    }
}

fn extract_tls_sni(payload: &[u8]) -> Option<String> {
    // TLS Handshake (0x16), ClientHello (0x01)
    if payload.len() < 45 || payload[0] != 0x16 || payload[5] != 0x01 {
        return None;
    }
    let mut pos = 5 + 4 + 2 + 32; // record(5) + hs_hdr(4) + ver(2) + random(32)
    if pos >= payload.len() { return None; }
    let sid_len = payload[pos] as usize;
    pos += 1 + sid_len;
    if pos + 2 > payload.len() { return None; }
    let cs_len = read_u16_be(&payload[pos..pos + 2]) as usize;
    pos += 2 + cs_len;
    if pos >= payload.len() { return None; }
    let comp_len = payload[pos] as usize;
    pos += 1 + comp_len;
    if pos + 2 > payload.len() { return None; }
    let ext_total = read_u16_be(&payload[pos..pos + 2]) as usize;
    pos += 2;
    let ext_end = (pos + ext_total).min(payload.len());
    while pos + 4 <= ext_end {
        let ext_type = read_u16_be(&payload[pos..pos + 2]);
        let ext_len = read_u16_be(&payload[pos + 2..pos + 4]) as usize;
        pos += 4;
        if pos + ext_len > ext_end {
            break;
        }
        if ext_type == 0x0000 && ext_len >= 5 {
            // Server Name Indication
            let name_len = read_u16_be(&payload[pos + 3..pos + 5]) as usize;
            if pos + 5 + name_len <= ext_end {
                return Some(String::from_utf8_lossy(&payload[pos + 5..pos + 5 + name_len]).to_string());
            }
        }
        pos += ext_len;
    }
    None
}

fn detect_http_summary(payload: &[u8]) -> Option<String> {
    if payload.len() < 4 {
        return None;
    }
    let prefixes: &[&[u8]] = &[
        b"GET ", b"POST ", b"PUT ", b"DELETE ", b"HEAD ", b"PATCH ", b"OPTIONS ", b"HTTP/1.", b"HTTP/2",
    ];
    if !prefixes.iter().any(|p| payload.starts_with(p)) {
        return None;
    }
    let line_end = payload
        .iter()
        .position(|&b| b == b'\r' || b == b'\n')
        .unwrap_or(payload.len().min(120));
    Some(String::from_utf8_lossy(&payload[..line_end.min(120)]).to_string())
}

struct DissectResult {
    src: String,
    dst: String,
    src_port: Option<u16>,
    dst_port: Option<u16>,
    protocol: String,
    info: String,
    tcp_flags: u8,
    ip_proto: u8,
    vlan_id: Option<u16>,
    payload_offset: usize,
    payload_len: usize,
    layers: Vec<DissectLayer>,
}

fn dissect_packet(raw: &[u8], link_type: u32, expcap: Option<&ExpcapFooter>, build_tree: bool) -> DissectResult {
    let wire_slice = if expcap.is_some() && raw.len() >= 16 {
        &raw[..raw.len() - 16]
    } else {
        raw
    };

    let mut layers = Vec::new();
    let mut src = String::new();
    let mut dst = String::new();
    let mut src_port = None;
    let mut dst_port = None;
    let mut protocol = "RAW".to_string();
    let mut info = format!("{} bytes", wire_slice.len());
    let mut tcp_flags = 0u8;
    let mut ip_proto = 0u8;
    let mut vlan_id = None;
    let mut payload_offset = 0usize;
    let mut payload_len = 0usize;

    // 1. Link layer
    let mut off = 0usize;
    let mut ether_type: Option<u16> = None;

    match link_type {
        1 => {
            // Ethernet II (DLT_EN10MB)
            if wire_slice.len() >= 14 {
                let dmac = format_mac(&wire_slice[0..6]);
                let smac = format_mac(&wire_slice[6..12]);
                let et = read_u16_be(&wire_slice[12..14]);
                src = smac.clone();
                dst = dmac.clone();
                ether_type = Some(et);
                if build_tree {
                    layers.push(DissectLayer {
                        name: "Ethernet II".into(),
                        summary: format!("Src: {}, Dst: {}, Type: 0x{:04x}", smac, dmac, et),
                        start_byte: 0,
                        end_byte: 14,
                        fields: vec![
                            DissectField { name: "Destination MAC".into(), value: dmac, start_byte: 0, end_byte: 6 },
                            DissectField { name: "Source MAC".into(), value: smac, start_byte: 6, end_byte: 12 },
                            DissectField { name: "EtherType".into(), value: format!("0x{:04x}", et), start_byte: 12, end_byte: 14 },
                        ],
                    });
                }
                off = 14;
            }
        }
        113 => {
            // Linux cooked SLL (16 bytes)
            if wire_slice.len() >= 16 {
                let et = read_u16_be(&wire_slice[14..16]);
                ether_type = Some(et);
                if build_tree {
                    layers.push(DissectLayer {
                        name: "Linux Cooked Capture (SLL)".into(),
                        summary: format!("Protocol: 0x{:04x}", et),
                        start_byte: 0,
                        end_byte: 16,
                        fields: vec![
                            DissectField { name: "Protocol".into(), value: format!("0x{:04x}", et), start_byte: 14, end_byte: 16 },
                        ],
                    });
                }
                off = 16;
            }
        }
        276 => {
            // Linux SLL2 (20 bytes)
            if wire_slice.len() >= 20 {
                let et = read_u16_be(&wire_slice[0..2]);
                ether_type = Some(et);
                if build_tree {
                    layers.push(DissectLayer {
                        name: "Linux Cooked Capture v2 (SLL2)".into(),
                        summary: format!("Protocol: 0x{:04x}", et),
                        start_byte: 0,
                        end_byte: 20,
                        fields: vec![
                            DissectField { name: "Protocol".into(), value: format!("0x{:04x}", et), start_byte: 0, end_byte: 2 },
                        ],
                    });
                }
                off = 20;
            }
        }
        0 => {
            // BSD Loopback (4 bytes)
            if wire_slice.len() >= 4 {
                let family = u32::from_le_bytes([wire_slice[0], wire_slice[1], wire_slice[2], wire_slice[3]]);
                ether_type = Some(if family == 2 { 0x0800 } else if family == 24 || family == 28 || family == 30 { 0x86DD } else { 0 });
                if build_tree {
                    layers.push(DissectLayer {
                        name: "Null / Loopback".into(),
                        summary: format!("Family: {}", family),
                        start_byte: 0,
                        end_byte: 4,
                        fields: vec![DissectField { name: "Address Family".into(), value: format!("{}", family), start_byte: 0, end_byte: 4 }],
                    });
                }
                off = 4;
            }
        }
        101 => {
            // Raw IP
            if !wire_slice.is_empty() {
                let ver = wire_slice[0] >> 4;
                ether_type = Some(if ver == 4 { 0x0800 } else if ver == 6 { 0x86DD } else { 0 });
                off = 0;
            }
        }
        _ => {}
    }

    // Handle 802.1Q / QinQ VLAN tags (common in trading/exchange captures!)
    while matches!(ether_type, Some(0x8100) | Some(0x88A8)) && off + 4 <= wire_slice.len() {
        let tci = read_u16_be(&wire_slice[off..off + 2]);
        let pri = (tci >> 13) & 0x07;
        let vid = tci & 0x0FFF;
        let next_et = read_u16_be(&wire_slice[off + 2..off + 4]);
        vlan_id = Some(vid);
        if build_tree {
            layers.push(DissectLayer {
                name: "802.1Q Virtual LAN".into(),
                summary: format!("VLAN ID: {}, Priority: {}, Type: 0x{:04x}", vid, pri, next_et),
                start_byte: off,
                end_byte: off + 4,
                fields: vec![
                    DissectField { name: "VLAN ID".into(), value: format!("{}", vid), start_byte: off, end_byte: off + 2 },
                    DissectField { name: "Priority (PCP)".into(), value: format!("{}", pri), start_byte: off, end_byte: off + 1 },
                    DissectField { name: "Next EtherType".into(), value: format!("0x{:04x}", next_et), start_byte: off + 2, end_byte: off + 4 },
                ],
            });
        }
        off += 4;
        ether_type = Some(next_et);
    }

    // 2. Network layer
    let mut l4_off: Option<usize> = None;
    let mut l4_end: usize = wire_slice.len();

    match ether_type {
        Some(0x0806) if off + 28 <= wire_slice.len() => {
            protocol = "ARP".into();
            let op = read_u16_be(&wire_slice[off + 6..off + 8]);
            let sha = format_mac(&wire_slice[off + 8..off + 14]);
            let spa = Ipv4Addr::new(wire_slice[off + 14], wire_slice[off + 15], wire_slice[off + 16], wire_slice[off + 17]).to_string();
            let tha = format_mac(&wire_slice[off + 18..off + 24]);
            let tpa = Ipv4Addr::new(wire_slice[off + 24], wire_slice[off + 25], wire_slice[off + 26], wire_slice[off + 27]).to_string();
            src = spa.clone();
            dst = tpa.clone();
            info = if op == 1 {
                format!("Who has {}? Tell {}", tpa, spa)
            } else if op == 2 {
                format!("{} is at {}", spa, sha)
            } else {
                format!("Opcode {}", op)
            };
            if build_tree {
                layers.push(DissectLayer {
                    name: "Address Resolution Protocol (ARP)".into(),
                    summary: info.clone(),
                    start_byte: off,
                    end_byte: off + 28,
                    fields: vec![
                        DissectField { name: "Opcode".into(), value: format!("{} ({})", op, if op == 1 { "Request" } else { "Reply" }), start_byte: off + 6, end_byte: off + 8 },
                        DissectField { name: "Sender MAC".into(), value: sha, start_byte: off + 8, end_byte: off + 14 },
                        DissectField { name: "Sender IP".into(), value: spa, start_byte: off + 14, end_byte: off + 18 },
                        DissectField { name: "Target MAC".into(), value: tha, start_byte: off + 18, end_byte: off + 24 },
                        DissectField { name: "Target IP".into(), value: tpa, start_byte: off + 24, end_byte: off + 28 },
                    ],
                });
            }
        }
        Some(0x0800) if off + 20 <= wire_slice.len() => {
            let ver = wire_slice[off] >> 4;
            let ihl = ((wire_slice[off] & 0x0F) as usize) * 4;
            if ver == 4 && ihl >= 20 && off + ihl <= wire_slice.len() {
                let total_len = read_u16_be(&wire_slice[off + 2..off + 4]) as usize;
                let ident = read_u16_be(&wire_slice[off + 4..off + 6]);
                let flags_frag = read_u16_be(&wire_slice[off + 6..off + 8]);
                let ttl = wire_slice[off + 8];
                ip_proto = wire_slice[off + 9];
                let csum = read_u16_be(&wire_slice[off + 10..off + 12]);
                let sip = Ipv4Addr::new(wire_slice[off + 12], wire_slice[off + 13], wire_slice[off + 14], wire_slice[off + 15]).to_string();
                let dip = Ipv4Addr::new(wire_slice[off + 16], wire_slice[off + 17], wire_slice[off + 18], wire_slice[off + 19]).to_string();
                src = sip.clone();
                dst = dip.clone();
                protocol = format!("IPv4({})", ip_proto);
                if total_len >= ihl && off + total_len <= wire_slice.len() {
                    l4_end = off + total_len;
                }
                if build_tree {
                    layers.push(DissectLayer {
                        name: "Internet Protocol Version 4 (IPv4)".into(),
                        summary: format!("Src: {}, Dst: {}, TTL: {}, Len: {}", sip, dip, ttl, total_len),
                        start_byte: off,
                        end_byte: off + ihl,
                        fields: vec![
                            DissectField { name: "Version / Header Len".into(), value: format!("4 / {} bytes", ihl), start_byte: off, end_byte: off + 1 },
                            DissectField { name: "Total Length".into(), value: format!("{}", total_len), start_byte: off + 2, end_byte: off + 4 },
                            DissectField { name: "Identification".into(), value: format!("0x{:04x} ({})", ident, ident), start_byte: off + 4, end_byte: off + 6 },
                            DissectField { name: "Flags / Frag Offset".into(), value: format!("0x{:04x} (DF={})", flags_frag, (flags_frag & 0x4000) != 0), start_byte: off + 6, end_byte: off + 8 },
                            DissectField { name: "Time to Live (TTL)".into(), value: format!("{}", ttl), start_byte: off + 8, end_byte: off + 9 },
                            DissectField { name: "Protocol".into(), value: format!("{}", ip_proto), start_byte: off + 9, end_byte: off + 10 },
                            DissectField { name: "Header Checksum".into(), value: format!("0x{:04x}", csum), start_byte: off + 10, end_byte: off + 12 },
                            DissectField { name: "Source IP".into(), value: sip, start_byte: off + 12, end_byte: off + 16 },
                            DissectField { name: "Destination IP".into(), value: dip, start_byte: off + 16, end_byte: off + 20 },
                        ],
                    });
                }
                l4_off = Some(off + ihl);
            }
        }
        Some(0x86DD) if off + 40 <= wire_slice.len() => {
            let plen = read_u16_be(&wire_slice[off + 4..off + 6]) as usize;
            ip_proto = wire_slice[off + 6];
            let hop = wire_slice[off + 7];
            let mut sb = [0u8; 16];
            let mut db = [0u8; 16];
            sb.copy_from_slice(&wire_slice[off + 8..off + 24]);
            db.copy_from_slice(&wire_slice[off + 24..off + 40]);
            let sip = Ipv6Addr::from(sb).to_string();
            let dip = Ipv6Addr::from(db).to_string();
            src = sip.clone();
            dst = dip.clone();
            protocol = format!("IPv6({})", ip_proto);
            if off + 40 + plen <= wire_slice.len() {
                l4_end = off + 40 + plen;
            }
            if build_tree {
                layers.push(DissectLayer {
                    name: "Internet Protocol Version 6 (IPv6)".into(),
                    summary: format!("Src: {}, Dst: {}, Hop: {}", sip, dip, hop),
                    start_byte: off,
                    end_byte: off + 40,
                    fields: vec![
                        DissectField { name: "Payload Length".into(), value: format!("{}", plen), start_byte: off + 4, end_byte: off + 6 },
                        DissectField { name: "Next Header".into(), value: format!("{}", ip_proto), start_byte: off + 6, end_byte: off + 7 },
                        DissectField { name: "Hop Limit".into(), value: format!("{}", hop), start_byte: off + 7, end_byte: off + 8 },
                        DissectField { name: "Source IPv6".into(), value: sip, start_byte: off + 8, end_byte: off + 24 },
                        DissectField { name: "Destination IPv6".into(), value: dip, start_byte: off + 24, end_byte: off + 40 },
                    ],
                });
            }
            l4_off = Some(off + 40);
        }
        _ => {}
    }

    // 3. Transport + Application layer
    if let Some(t_off) = l4_off {
        match ip_proto {
            1 if t_off + 8 <= l4_end => {
                protocol = "ICMP".into();
                let ty = wire_slice[t_off];
                let code = wire_slice[t_off + 1];
                let label = match ty {
                    0 => "Echo (ping) reply",
                    3 => "Destination unreachable",
                    8 => "Echo (ping) request",
                    11 => "Time-to-live exceeded",
                    _ => "ICMP message",
                };
                info = format!("{} (type={}, code={})", label, ty, code);
                if build_tree {
                    layers.push(DissectLayer {
                        name: "Internet Control Message Protocol (ICMP)".into(),
                        summary: info.clone(),
                        start_byte: t_off,
                        end_byte: l4_end,
                        fields: vec![
                            DissectField { name: "Type".into(), value: format!("{} ({})", ty, label), start_byte: t_off, end_byte: t_off + 1 },
                            DissectField { name: "Code".into(), value: format!("{}", code), start_byte: t_off + 1, end_byte: t_off + 2 },
                        ],
                    });
                }
            }
            58 if t_off + 4 <= l4_end => {
                protocol = "ICMPv6".into();
                let ty = wire_slice[t_off];
                let code = wire_slice[t_off + 1];
                info = format!("ICMPv6 type={}, code={}", ty, code);
            }
            6 if t_off + 20 <= l4_end => {
                let sp = read_u16_be(&wire_slice[t_off..t_off + 2]);
                let dp = read_u16_be(&wire_slice[t_off + 2..t_off + 4]);
                let seq = read_u32_be(&wire_slice[t_off + 4..t_off + 8]);
                let ack = read_u32_be(&wire_slice[t_off + 8..t_off + 12]);
                let data_off = ((wire_slice[t_off + 12] >> 4) as usize) * 4;
                tcp_flags = wire_slice[t_off + 13];
                let win = read_u16_be(&wire_slice[t_off + 14..t_off + 16]);
                let csum = read_u16_be(&wire_slice[t_off + 16..t_off + 18]);
                let hdr_len = data_off.max(20).min(l4_end - t_off);
                let p_off = t_off + hdr_len;
                let p_len = l4_end.saturating_sub(p_off);

                src_port = Some(sp);
                dst_port = Some(dp);
                payload_offset = p_off;
                payload_len = p_len;
                protocol = "TCP".into();
                let flag_str = format_tcp_flags(tcp_flags);
                info = format!(
                    "{} → {} [{}] Seq={} Ack={} Win={} Len={}",
                    sp, dp, flag_str, seq, ack, win, p_len
                );

                if build_tree {
                    layers.push(DissectLayer {
                        name: "Transmission Control Protocol (TCP)".into(),
                        summary: format!("Src Port: {}, Dst Port: {}, [{}], Len: {}", sp, dp, flag_str, p_len),
                        start_byte: t_off,
                        end_byte: p_off,
                        fields: vec![
                            DissectField { name: "Source Port".into(), value: format!("{}", sp), start_byte: t_off, end_byte: t_off + 2 },
                            DissectField { name: "Destination Port".into(), value: format!("{}", dp), start_byte: t_off + 2, end_byte: t_off + 4 },
                            DissectField { name: "Sequence Number".into(), value: format!("{}", seq), start_byte: t_off + 4, end_byte: t_off + 8 },
                            DissectField { name: "Acknowledgment Number".into(), value: format!("{}", ack), start_byte: t_off + 8, end_byte: t_off + 12 },
                            DissectField { name: "Header Length".into(), value: format!("{} bytes", hdr_len), start_byte: t_off + 12, end_byte: t_off + 13 },
                            DissectField { name: "Flags".into(), value: format!("0x{:02x} [{}]", tcp_flags, flag_str), start_byte: t_off + 13, end_byte: t_off + 14 },
                            DissectField { name: "Window Size".into(), value: format!("{}", win), start_byte: t_off + 14, end_byte: t_off + 16 },
                            DissectField { name: "Checksum".into(), value: format!("0x{:04x}", csum), start_byte: t_off + 16, end_byte: t_off + 18 },
                        ],
                    });
                }

                if p_len > 0 && p_off + p_len <= wire_slice.len() {
                    let payload = &wire_slice[p_off..p_off + p_len];
                    if let Some(http_line) = detect_http_summary(payload) {
                        protocol = "HTTP".into();
                        info = http_line.clone();
                        if build_tree {
                            let preview_text = String::from_utf8_lossy(&payload[..payload.len().min(1024)]);
                            let fields: Vec<DissectField> = preview_text
                                .lines()
                                .take(16)
                                .enumerate()
                                .map(|(i, l)| DissectField {
                                    name: if i == 0 { "Start Line".into() } else { format!("Header {}", i) },
                                    value: l.to_string(),
                                    start_byte: p_off,
                                    end_byte: p_off + p_len,
                                })
                                .collect();
                            layers.push(DissectLayer {
                                name: "Hypertext Transfer Protocol (HTTP)".into(),
                                summary: http_line,
                                start_byte: p_off,
                                end_byte: p_off + p_len,
                                fields,
                            });
                        }
                    } else if payload.len() >= 5 && matches!(payload[0], 0x14..=0x17) && payload[1] == 0x03 {
                        protocol = "TLS".into();
                        let rtype = match payload[0] {
                            0x14 => "ChangeCipherSpec",
                            0x15 => "Alert",
                            0x16 => "Handshake",
                            0x17 => "Application Data",
                            _ => "Record",
                        };
                        let sni = extract_tls_sni(payload);
                        info = if let Some(ref host) = sni {
                            format!("Client Hello (SNI: {})", host)
                        } else {
                            format!("TLSv1.{} {} ({} bytes)", payload[2].saturating_sub(1), rtype, p_len)
                        };
                        if build_tree {
                            let mut fields = vec![
                                DissectField { name: "Content Type".into(), value: format!("0x{:02x} ({})", payload[0], rtype), start_byte: p_off, end_byte: p_off + 1 },
                                DissectField { name: "Version".into(), value: format!("0x{:02x}{:02x}", payload[1], payload[2]), start_byte: p_off + 1, end_byte: p_off + 3 },
                                DissectField { name: "Record Length".into(), value: format!("{}", read_u16_be(&payload[3..5])), start_byte: p_off + 3, end_byte: p_off + 5 },
                            ];
                            if let Some(host) = sni {
                                fields.push(DissectField { name: "SNI Server Name".into(), value: host, start_byte: p_off, end_byte: p_off + p_len });
                            }
                            layers.push(DissectLayer {
                                name: "Transport Layer Security (TLS)".into(),
                                summary: info.clone(),
                                start_byte: p_off,
                                end_byte: p_off + p_len,
                                fields,
                            });
                        }
                    } else if build_tree {
                        let ascii_preview: String = payload
                            .iter()
                            .take(96)
                            .map(|&b| if b.is_ascii_graphic() || b == b' ' { b as char } else { '.' })
                            .collect();
                        layers.push(DissectLayer {
                            name: format!("TCP Payload ({} bytes)", p_len),
                            summary: ascii_preview.clone(),
                            start_byte: p_off,
                            end_byte: p_off + p_len,
                            fields: vec![DissectField {
                                name: "Data Preview".into(),
                                value: ascii_preview,
                                start_byte: p_off,
                                end_byte: p_off + p_len,
                            }],
                        });
                    }
                }
            }
            17 if t_off + 8 <= l4_end => {
                let sp = read_u16_be(&wire_slice[t_off..t_off + 2]);
                let dp = read_u16_be(&wire_slice[t_off + 2..t_off + 4]);
                let ulen = read_u16_be(&wire_slice[t_off + 4..t_off + 6]) as usize;
                let csum = read_u16_be(&wire_slice[t_off + 6..t_off + 8]);
                let p_off = t_off + 8;
                let p_len = l4_end.saturating_sub(p_off);
                src_port = Some(sp);
                dst_port = Some(dp);
                payload_offset = p_off;
                payload_len = p_len;
                protocol = "UDP".into();
                info = format!("{} → {} Len={}", sp, dp, p_len);

                if build_tree {
                    layers.push(DissectLayer {
                        name: "User Datagram Protocol (UDP)".into(),
                        summary: format!("Src Port: {}, Dst Port: {}, Len: {}", sp, dp, p_len),
                        start_byte: t_off,
                        end_byte: p_off,
                        fields: vec![
                            DissectField { name: "Source Port".into(), value: format!("{}", sp), start_byte: t_off, end_byte: t_off + 2 },
                            DissectField { name: "Destination Port".into(), value: format!("{}", dp), start_byte: t_off + 2, end_byte: t_off + 4 },
                            DissectField { name: "Length".into(), value: format!("{}", ulen), start_byte: t_off + 4, end_byte: t_off + 6 },
                            DissectField { name: "Checksum".into(), value: format!("0x{:04x}", csum), start_byte: t_off + 6, end_byte: t_off + 8 },
                        ],
                    });
                }

                if (sp == 53 || dp == 53) && p_len >= 12 && p_off + p_len <= wire_slice.len() {
                    let dns = &wire_slice[p_off..p_off + p_len];
                    let txid = read_u16_be(&dns[0..2]);
                    let flags = read_u16_be(&dns[2..4]);
                    let qd = read_u16_be(&dns[4..6]);
                    let an = read_u16_be(&dns[6..8]);
                    let is_resp = (flags & 0x8000) != 0;
                    let qname = parse_dns_qname(dns, 12).map(|(n, _)| n).unwrap_or_default();
                    protocol = "DNS".into();
                    info = format!(
                        "{} 0x{:04x} {} (Q={}, A={})",
                        if is_resp { "Response" } else { "Query" },
                        txid,
                        qname,
                        qd,
                        an
                    );
                    if build_tree {
                        layers.push(DissectLayer {
                            name: "Domain Name System (DNS)".into(),
                            summary: info.clone(),
                            start_byte: p_off,
                            end_byte: p_off + p_len,
                            fields: vec![
                                DissectField { name: "Transaction ID".into(), value: format!("0x{:04x}", txid), start_byte: p_off, end_byte: p_off + 2 },
                                DissectField { name: "Flags".into(), value: format!("0x{:04x} ({})", flags, if is_resp { "Response" } else { "Query" }), start_byte: p_off + 2, end_byte: p_off + 4 },
                                DissectField { name: "Questions / Answers".into(), value: format!("{} / {}", qd, an), start_byte: p_off + 4, end_byte: p_off + 8 },
                                DissectField { name: "Query Name".into(), value: qname, start_byte: p_off + 12, end_byte: (p_off + p_len).min(raw.len()) },
                            ],
                        });
                    }
                } else if p_len > 0 && build_tree && p_off + p_len <= wire_slice.len() {
                    let payload = &wire_slice[p_off..p_off + p_len];
                    let ascii_preview: String = payload
                        .iter()
                        .take(96)
                        .map(|&b| if b.is_ascii_graphic() || b == b' ' { b as char } else { '.' })
                        .collect();
                    layers.push(DissectLayer {
                        name: format!("UDP Payload ({} bytes)", p_len),
                        summary: ascii_preview.clone(),
                        start_byte: p_off,
                        end_byte: p_off + p_len,
                        fields: vec![DissectField {
                            name: "Data Preview".into(),
                            value: ascii_preview,
                            start_byte: p_off,
                            end_byte: p_off + p_len,
                        }],
                    });
                }
            }
            _ => {}
        }
    }

    // 4. Exablaze EXPCAP 16-byte Hardware Footer Layer
    if let Some(ftr) = expcap {
        if build_tree && raw.len() >= 16 {
            let f_off = raw.len() - 16;
            let mut fields = vec![
                DissectField {
                    name: "Hardware Timestamp (s)".into(),
                    value: format!("{}", ftr.ts_secs),
                    start_byte: f_off,
                    end_byte: f_off + 4,
                },
                DissectField {
                    name: "Hardware Picoseconds (40-bit)".into(),
                    value: format!("{:012} ps", ftr.ts_psecs),
                    start_byte: f_off + 4,
                    end_byte: f_off + 9,
                },
                DissectField {
                    name: "Flags".into(),
                    value: format!("0x{:02x} [{}]", ftr.flags, decode_expcap_flags(ftr.flags)),
                    start_byte: f_off + 9,
                    end_byte: f_off + 10,
                },
                DissectField {
                    name: "ExaNIC Device ID".into(),
                    value: format!("exanic{}", ftr.dev_id),
                    start_byte: f_off + 10,
                    end_byte: f_off + 11,
                },
                DissectField {
                    name: "Physical Port ID".into(),
                    value: format!("port {}", ftr.port_id),
                    start_byte: f_off + 11,
                    end_byte: f_off + 12,
                },
            ];
            if let Some(fcs) = ftr.new_fcs {
                fields.push(DissectField {
                    name: "New FCS (CRC32)".into(),
                    value: format!("0x{:08x}", fcs),
                    start_byte: f_off + 12,
                    end_byte: f_off + 16,
                });
            } else if let Some(drop_cnt) = ftr.dropped {
                fields.push(DissectField {
                    name: "Dropped Packets".into(),
                    value: format!("{}", drop_cnt),
                    start_byte: f_off + 12,
                    end_byte: f_off + 14,
                });
            }
            layers.push(DissectLayer {
                name: "Exablaze EXPCAP Hardware Footer (16 bytes)".into(),
                summary: format!(
                    "exanic{}:{} · {}.{:012}s · [{}]",
                    ftr.dev_id,
                    ftr.port_id,
                    ftr.ts_secs,
                    ftr.ts_psecs,
                    decode_expcap_flags(ftr.flags)
                ),
                start_byte: f_off,
                end_byte: raw.len(),
                fields,
            });
        }
    }

    DissectResult {
        src,
        dst,
        src_port,
        dst_port,
        protocol,
        info,
        tcp_flags,
        ip_proto,
        vlan_id,
        payload_offset,
        payload_len,
        layers,
    }
}

fn parse_capture_file(path: &Path) -> Result<PacketCaptureSession, String> {
    let started = Instant::now();
    let meta = fs::metadata(path).map_err(|e| format!("无法读取抓包文件属性: {}", e))?;
    let size_bytes = meta.len();
    if size_bytes < 24 {
        return Err("抓包文件过小或格式不完整（至少需要 24 字节头部）".to_string());
    }

    let file = File::open(path).map_err(|e| format!("无法打开抓包文件: {}", e))?;
    let mut reader = BufReader::with_capacity(512 * 1024, file);
    let mut magic = [0u8; 4];
    reader
        .read_exact(&mut magic)
        .map_err(|e| format!("读取文件魔数失败: {}", e))?;

    let is_expcap_ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("expcap"))
        .unwrap_or(false);

    let mut packets = Vec::new();
    let mut proto_counts: HashMap<String, u32> = HashMap::new();
    let mut truncated_packets = false;
    let mut any_expcap = false;
    let format_label: String;

    // 1) PCAPNG: Section Header Block magic 0x0A0D0D0A
    if magic == [0x0a, 0x0d, 0x0d, 0x0a] {
        format_label = "PCAPNG".to_string();
        reader.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
        let mut pos: u64 = 0;
        let mut le = true;
        let mut if_link_types: Vec<u32> = Vec::new();
        let mut if_ts_resols: Vec<u64> = Vec::new(); // picoseconds per tick

        while pos + 12 <= size_bytes {
            let mut hdr = [0u8; 8];
            if reader.read_exact(&mut hdr).is_err() {
                break;
            }
            let block_type = u32::from_le_bytes([hdr[0], hdr[1], hdr[2], hdr[3]]);
            if block_type == 0x0a0d0d0a {
                // Peek byte-order magic at +8
                let mut bom = [0u8; 4];
                if reader.read_exact(&mut bom).is_err() {
                    break;
                }
                le = bom == [0x4d, 0x3c, 0x2b, 0x1a];
                let block_len = read_u32_e(&hdr[4..8], le) as u64;
                if block_len < 28 || pos + block_len > size_bytes {
                    break;
                }
                if_link_types.clear();
                if_ts_resols.clear();
                pos += block_len;
                reader.seek(SeekFrom::Start(pos)).map_err(|e| e.to_string())?;
                continue;
            }

            let block_len = read_u32_e(&hdr[4..8], le) as u64;
            if block_len < 12 || pos + block_len > size_bytes {
                break;
            }
            let body_len = (block_len - 12) as usize;

            match block_type {
                0x0000_0001 => {
                    // Interface Description Block (IDB)
                    let mut body = vec![0u8; body_len];
                    if reader.read_exact(&mut body).is_err() {
                        break;
                    }
                    let link_type = if body.len() >= 2 { read_u16_e(&body[0..2], le) as u32 } else { 1 };
                    let mut ps_per_tick: u64 = 1_000_000; // default 10^-6 s (microseconds)
                    // Parse IDB options starting at byte 8 to detect if_tsresol (code 9)
                    let mut opt_off = 8usize;
                    while opt_off + 4 <= body.len() {
                        let code = read_u16_e(&body[opt_off..opt_off + 2], le);
                        let olen = read_u16_e(&body[opt_off + 2..opt_off + 4], le) as usize;
                        opt_off += 4;
                        if code == 0 {
                            break;
                        }
                        if opt_off + olen > body.len() {
                            break;
                        }
                        if code == 9 && olen >= 1 {
                            let v = body[opt_off];
                            if (v & 0x80) == 0 {
                                let exp = v as u32;
                                if exp <= 12 {
                                    ps_per_tick = 10u64.pow(12 - exp);
                                }
                            }
                        }
                        let padded = (olen + 3) & !3;
                        opt_off += padded;
                    }
                    if_link_types.push(link_type);
                    if_ts_resols.push(ps_per_tick);
                }
                0x0000_0006 => {
                    // Enhanced Packet Block (EPB)
                    if packets.len() >= MAX_INDEXED_PACKETS {
                        truncated_packets = true;
                        break;
                    }
                    let mut epb_hdr = [0u8; 20];
                    if body_len >= 20 && reader.read_exact(&mut epb_hdr).is_ok() {
                        let iface_id = read_u32_e(&epb_hdr[0..4], le) as usize;
                        let ts_hi = read_u32_e(&epb_hdr[4..8], le) as u64;
                        let ts_lo = read_u32_e(&epb_hdr[8..12], le) as u64;
                        let cap_len = read_u32_e(&epb_hdr[12..16], le);
                        let wire_len = read_u32_e(&epb_hdr[16..20], le);
                        let data_offset = pos + 8 + 20;
                        let link_type = if_link_types.get(iface_id).copied().unwrap_or(1);
                        let ps_per_tick = if_ts_resols.get(iface_id).copied().unwrap_or(1_000_000);
                        let ticks = ((ts_hi << 32) | ts_lo) as u128;
                        let total_ps = ticks * (ps_per_tick as u128);
                        let ts_sec = (total_ps / 1_000_000_000_000) as u64;
                        let ts_psec = (total_ps % 1_000_000_000_000) as u64;

                        let read_cap = (cap_len as usize).min(body_len - 20).min(65536);
                        let mut raw = vec![0u8; read_cap];
                        if reader.read_exact(&mut raw).is_ok() {
                            let d = dissect_packet(&raw, link_type, None, false);
                            *proto_counts.entry(d.protocol.clone()).or_insert(0) += 1;
                            packets.push(IndexedPacket {
                                no: (packets.len() + 1) as u32,
                                file_offset: data_offset,
                                cap_len: read_cap as u32,
                                wire_len,
                                link_type,
                                ts_sec,
                                ts_psec,
                                has_expcap: false,
                                dev_id: None,
                                port_id: None,
                                expcap_flags: None,
                                expcap_dropped: None,
                                vlan_id: d.vlan_id,
                                src: d.src,
                                dst: d.dst,
                                src_port: d.src_port,
                                dst_port: d.dst_port,
                                protocol: d.protocol,
                                info: d.info,
                                tcp_flags: d.tcp_flags,
                                ip_proto: d.ip_proto,
                                payload_offset_in_frame: d.payload_offset,
                                payload_len: d.payload_len,
                            });
                        }
                    }
                }
                _ => {}
            }

            pos += block_len;
            if reader.seek(SeekFrom::Start(pos)).is_err() {
                break;
            }
        }
    } else {
        // 2) Standard PCAP or Exablaze EXPCAP
        let (le, is_nano) = match magic {
            [0xd4, 0xc3, 0xb2, 0xa1] => (true, false),
            [0xa1, 0xb2, 0xc3, 0xd4] => (false, false),
            [0x4d, 0x3c, 0xb2, 0xa1] => (true, true),
            [0xa1, 0xb2, 0x3c, 0x4d] => (false, true),
            _ => {
                return Err(format!(
                    "不支持的抓包文件格式（魔数 0x{:02x}{:02x}{:02x}{:02x}，仅支持标准 PCAP / PCAPNG / Exablaze EXPCAP）",
                    magic[0], magic[1], magic[2], magic[3]
                ));
            }
        };

        let mut ghdr_rest = [0u8; 20];
        reader
            .read_exact(&mut ghdr_rest)
            .map_err(|e| format!("读取 PCAP 文件头失败: {}", e))?;
        let link_type = read_u32_e(&ghdr_rest[16..20], le);

        let mut pos: u64 = 24;
        while pos + 16 <= size_bytes {
            if packets.len() >= MAX_INDEXED_PACKETS {
                truncated_packets = true;
                break;
            }
            let mut phdr = [0u8; 16];
            if reader.read_exact(&mut phdr).is_err() {
                break;
            }
            let ts_sec_hdr = read_u32_e(&phdr[0..4], le) as u64;
            let ts_sub_hdr = read_u32_e(&phdr[4..8], le) as u64;
            let incl_len = read_u32_e(&phdr[8..12], le);
            let orig_len = read_u32_e(&phdr[12..16], le);
            let data_offset = pos + 16;
            if data_offset + (incl_len as u64) > size_bytes {
                break;
            }

            let read_len = (incl_len as usize).min(65536);
            let mut raw = vec![0u8; read_len];
            if reader.read_exact(&mut raw).is_err() {
                break;
            }
            if (incl_len as usize) > read_len {
                let _ = reader.seek(SeekFrom::Start(data_offset + incl_len as u64));
            }
            pos = data_offset + (incl_len as u64);

            let expcap_ftr = parse_expcap_footer(&raw, ts_sec_hdr, is_expcap_ext);
            if expcap_ftr.is_some() {
                any_expcap = true;
            }
            let (ts_sec, ts_psec) = if let Some(ref f) = expcap_ftr {
                (f.ts_secs, f.ts_psecs)
            } else if is_nano {
                (ts_sec_hdr, ts_sub_hdr * 1_000)
            } else {
                (ts_sec_hdr, ts_sub_hdr * 1_000_000)
            };

            let d = dissect_packet(&raw, link_type, expcap_ftr.as_ref(), false);
            *proto_counts.entry(d.protocol.clone()).or_insert(0) += 1;
            packets.push(IndexedPacket {
                no: (packets.len() + 1) as u32,
                file_offset: data_offset,
                cap_len: read_len as u32,
                wire_len: if expcap_ftr.is_some() {
                    orig_len.saturating_sub(16)
                } else {
                    orig_len
                },
                link_type,
                ts_sec,
                ts_psec,
                has_expcap: expcap_ftr.is_some(),
                dev_id: expcap_ftr.as_ref().map(|f| f.dev_id),
                port_id: expcap_ftr.as_ref().map(|f| f.port_id),
                expcap_flags: expcap_ftr.as_ref().map(|f| f.flags),
                expcap_dropped: expcap_ftr.as_ref().and_then(|f| f.dropped),
                vlan_id: d.vlan_id,
                src: d.src,
                dst: d.dst,
                src_port: d.src_port,
                dst_port: d.dst_port,
                protocol: d.protocol,
                info: d.info,
                tcp_flags: d.tcp_flags,
                ip_proto: d.ip_proto,
                payload_offset_in_frame: d.payload_offset,
                payload_len: d.payload_len,
            });
        }

        format_label = if any_expcap || is_expcap_ext {
            "EXPCAP (ps)".to_string()
        } else if is_nano {
            "PCAP (ns)".to_string()
        } else {
            "PCAP (µs)".to_string()
        };
    }

    Ok(PacketCaptureSession {
        path: path.to_path_buf(),
        format: format_label,
        has_expcap: any_expcap,
        size_bytes,
        open_ms: started.elapsed().as_millis() as u64,
        truncated_packets,
        packets,
        proto_counts,
    })
}

fn eval_single_term(pkt: &IndexedPacket, raw_term: &str) -> bool {
    let t = raw_term.trim();
    if t.is_empty() {
        return true;
    }
    if let Some(rest) = t.strip_prefix('!') {
        return !eval_single_term(pkt, rest);
    }
    let lower = t.to_lowercase();

    // Key == Value or Key = Value filters (Wireshark-style!)
    if let Some((lhs, rhs)) = lower.split_once("==").or_else(|| lower.split_once('=')) {
        let k = lhs.trim();
        let v = rhs.trim().trim_matches('"').trim_matches('\'');
        return match k {
            "ip" | "ip.addr" | "addr" => pkt.src.to_lowercase().contains(v) || pkt.dst.to_lowercase().contains(v),
            "ip.src" | "src" => pkt.src.to_lowercase().contains(v),
            "ip.dst" | "dst" => pkt.dst.to_lowercase().contains(v),
            "port" | "tcp.port" | "udp.port" => {
                if let Ok(p) = v.parse::<u16>() {
                    pkt.src_port == Some(p) || pkt.dst_port == Some(p)
                } else {
                    false
                }
            }
            "src.port" | "tcp.srcport" | "udp.srcport" => v.parse::<u16>().ok().map_or(false, |p| pkt.src_port == Some(p)),
            "dst.port" | "tcp.dstport" | "udp.dstport" => v.parse::<u16>().ok().map_or(false, |p| pkt.dst_port == Some(p)),
            "proto" | "protocol" => pkt.protocol.to_lowercase() == v,
            "vlan" | "vlan.id" => v.parse::<u16>().ok().map_or(false, |id| pkt.vlan_id == Some(id)),
            "dev" | "exanic" | "device" => v.parse::<u8>().ok().map_or(false, |d| pkt.dev_id == Some(d)),
            "port_id" | "exanic.port" => v.parse::<u8>().ok().map_or(false, |p| pkt.port_id == Some(p)),
            _ => false,
        };
    }

    // Quick flag/protocol tokens
    match lower.as_str() {
        "tcp" => pkt.ip_proto == 6,
        "udp" => pkt.ip_proto == 17,
        "http" => pkt.protocol.eq_ignore_ascii_case("HTTP"),
        "dns" => pkt.protocol.eq_ignore_ascii_case("DNS"),
        "tls" | "ssl" => pkt.protocol.eq_ignore_ascii_case("TLS"),
        "arp" => pkt.protocol.eq_ignore_ascii_case("ARP"),
        "icmp" => pkt.protocol.eq_ignore_ascii_case("ICMP") || pkt.protocol.eq_ignore_ascii_case("ICMPv6"),
        "vlan" => pkt.vlan_id.is_some(),
        "syn" => pkt.ip_proto == 6 && (pkt.tcp_flags & 0x02) != 0,
        "rst" => pkt.ip_proto == 6 && (pkt.tcp_flags & 0x04) != 0,
        "fin" => pkt.ip_proto == 6 && (pkt.tcp_flags & 0x01) != 0,
        "err" | "error" => {
            (pkt.ip_proto == 6 && (pkt.tcp_flags & 0x04) != 0)
                || pkt.expcap_flags.map_or(false, |f| (f & 0x3E) != 0)
                || pkt.expcap_dropped.map_or(false, |d| d > 0)
        }
        _ => {
            pkt.protocol.to_lowercase().contains(&lower)
                || pkt.src.to_lowercase().contains(&lower)
                || pkt.dst.to_lowercase().contains(&lower)
                || pkt.info.to_lowercase().contains(&lower)
                || pkt.src_port.map_or(false, |p| p.to_string() == lower)
                || pkt.dst_port.map_or(false, |p| p.to_string() == lower)
        }
    }
}

fn matches_filter_expr(pkt: &IndexedPacket, expr: &str) -> bool {
    let trimmed = expr.trim();
    if trimmed.is_empty() {
        return true;
    }
    // Split OR clauses (`||`), each clause splits AND terms (`&&`)
    trimmed.split("||").any(|or_part| {
        or_part
            .split("&&")
            .all(|and_part| eval_single_term(pkt, and_part))
    })
}

fn to_row_dto(pkt: &IndexedPacket, prev_ts_ps: Option<i128>, has_psec: bool) -> PacketRowDto {
    let cur_ps = (pkt.ts_sec as i128) * 1_000_000_000_000 + (pkt.ts_psec as i128);
    let delta_str = match prev_ts_ps {
        Some(prev) => format_delta_ps(cur_ps - prev),
        None => "0".to_string(),
    };
    let dev_port = match (pkt.dev_id, pkt.port_id) {
        (Some(d), Some(p)) => Some(format!("exanic{}:{}", d, p)),
        _ => None,
    };
    let expcap_flags = pkt.expcap_flags.map(|f| {
        let base = decode_expcap_flags(f);
        if let Some(dr) = pkt.expcap_dropped {
            if dr > 0 {
                return format!("{} (drop:{})", base, dr);
            }
        }
        base
    });
    let is_error = (pkt.ip_proto == 6 && (pkt.tcp_flags & 0x04) != 0)
        || pkt.expcap_flags.map_or(false, |f| (f & 0x3E) != 0)
        || pkt.expcap_dropped.map_or(false, |d| d > 0);

    PacketRowDto {
        no: pkt.no,
        time_abs: format_ts_abs(pkt.ts_sec, pkt.ts_psec, has_psec || pkt.has_expcap),
        delta_str,
        src: pkt.src.clone(),
        dst: pkt.dst.clone(),
        src_port: pkt.src_port,
        dst_port: pkt.dst_port,
        protocol: pkt.protocol.clone(),
        length: pkt.wire_len,
        info: pkt.info.clone(),
        dev_port,
        expcap_flags,
        vlan_id: pkt.vlan_id,
        is_error,
        is_tcp: pkt.ip_proto == 6,
    }
}

#[tauri::command]
pub fn packet_open(
    state: State<'_, PacketCaptureState>,
    path: String,
) -> Result<PacketOpenSummary, String> {
    let session = Arc::new(parse_capture_file(Path::new(&path))?);
    let summary = PacketOpenSummary {
        path: path.clone(),
        format: session.format.clone(),
        has_expcap: session.has_expcap,
        size_bytes: session.size_bytes,
        total_packets: session.packets.len(),
        truncated_packets: session.truncated_packets,
        open_ms: session.open_ms,
        proto_counts: session.proto_counts.clone(),
    };
    let mut guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
    guard.insert(path, session);
    Ok(summary)
}

#[tauri::command]
pub fn packet_query(
    state: State<'_, PacketCaptureState>,
    path: String,
    filter: Option<String>,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<PacketQueryResult, String> {
    let started = Instant::now();
    let session = {
        let guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
        guard.get(&path).cloned()
    }
    .ok_or_else(|| "抓包会话未打开".to_string())?;

    let expr = filter.unwrap_or_default();
    let off = offset.unwrap_or(0);
    let lim = limit.unwrap_or(300).clamp(1, 2000);
    let has_psec = session.has_expcap;

    let mut matched: Vec<&IndexedPacket> = Vec::new();
    for pkt in &session.packets {
        if matches_filter_expr(pkt, &expr) {
            matched.push(pkt);
        }
    }

    let total_matched = matched.len();
    let page_end = (off + lim).min(total_matched);
    let mut rows = Vec::with_capacity(page_end.saturating_sub(off));
    for idx in off..page_end {
        let pkt = matched[idx];
        let prev_ps = if idx > 0 {
            let p = matched[idx - 1];
            Some((p.ts_sec as i128) * 1_000_000_000_000 + (p.ts_psec as i128))
        } else {
            None
        };
        rows.push(to_row_dto(pkt, prev_ps, has_psec));
    }

    Ok(PacketQueryResult {
        total_matched,
        offset: off,
        rows,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

fn read_packet_raw_bytes(session: &PacketCaptureSession, pkt: &IndexedPacket) -> Result<Vec<u8>, String> {
    let mut file = File::open(&session.path).map_err(|e| format!("读取报文失败: {}", e))?;
    file.seek(SeekFrom::Start(pkt.file_offset))
        .map_err(|e| format!("定位报文偏移失败: {}", e))?;
    let mut buf = vec![0u8; pkt.cap_len as usize];
    file.read_exact(&mut buf)
        .map_err(|e| format!("读取报文数据失败: {}", e))?;
    Ok(buf)
}

#[tauri::command]
pub fn packet_detail(
    state: State<'_, PacketCaptureState>,
    path: String,
    packet_no: u32,
) -> Result<PacketDetailDto, String> {
    let session = {
        let guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
        guard.get(&path).cloned()
    }
    .ok_or_else(|| "抓包会话未打开".to_string())?;

    let pkt = session
        .packets
        .get(packet_no.saturating_sub(1) as usize)
        .ok_or_else(|| format!("未找到第 {} 号报文", packet_no))?;
    let raw = read_packet_raw_bytes(&session, pkt)?;
    let expcap = if pkt.has_expcap {
        parse_expcap_footer(&raw, pkt.ts_sec, true)
    } else {
        None
    };
    let d = dissect_packet(&raw, pkt.link_type, expcap.as_ref(), true);

    Ok(PacketDetailDto {
        no: pkt.no,
        time_abs: format_ts_abs(pkt.ts_sec, pkt.ts_psec, session.has_expcap || pkt.has_expcap),
        wire_len: pkt.wire_len,
        cap_len: pkt.cap_len,
        protocol: d.protocol,
        is_tcp: pkt.ip_proto == 6,
        layers: d.layers,
        raw_base64: STANDARD.encode(&raw),
    })
}

fn format_hex_dump(bytes: &[u8]) -> String {
    let mut out = String::new();
    for (row_idx, chunk) in bytes.chunks(16).enumerate() {
        let off = row_idx * 16;
        out.push_str(&format!("{:04x}  ", off));
        for i in 0..16 {
            if i < chunk.len() {
                out.push_str(&format!("{:02x} ", chunk[i]));
            } else {
                out.push_str("   ");
            }
            if i == 7 {
                out.push(' ');
            }
        }
        out.push(' ');
        for &b in chunk {
            out.push(if b.is_ascii_graphic() || b == b' ' { b as char } else { '.' });
        }
        out.push('\n');
    }
    out
}

#[tauri::command]
pub fn packet_follow_tcp(
    state: State<'_, PacketCaptureState>,
    path: String,
    packet_no: u32,
) -> Result<TcpStreamResult, String> {
    let session = {
        let guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
        guard.get(&path).cloned()
    }
    .ok_or_else(|| "抓包会话未打开".to_string())?;

    let target = session
        .packets
        .get(packet_no.saturating_sub(1) as usize)
        .ok_or_else(|| format!("未找到第 {} 号报文", packet_no))?;
    if target.ip_proto != 6 {
        return Err("所选报文不是 TCP 报文，无法追踪 TCP 流".to_string());
    }
    let sp = target.src_port.unwrap_or(0);
    let dp = target.dst_port.unwrap_or(0);
    let ep_a = (target.src.clone(), sp);
    let ep_b = (target.dst.clone(), dp);

    // Determine client as initiator (first SYN without ACK, else target's src)
    let mut client = ep_a.clone();
    let mut server = ep_b.clone();
    for p in &session.packets {
        if p.ip_proto != 6 {
            continue;
        }
        let p_a = (&p.src, p.src_port.unwrap_or(0));
        let p_b = (&p.dst, p.dst_port.unwrap_or(0));
        let same = (p_a.0 == &ep_a.0 && p_a.1 == ep_a.1 && p_b.0 == &ep_b.0 && p_b.1 == ep_b.1)
            || (p_a.0 == &ep_b.0 && p_a.1 == ep_b.1 && p_b.0 == &ep_a.0 && p_b.1 == ep_a.1);
        if same && (p.tcp_flags & 0x12) == 0x02 {
            client = (p.src.clone(), p.src_port.unwrap_or(0));
            server = (p.dst.clone(), p.dst_port.unwrap_or(0));
            break;
        }
    }

    let mut file = File::open(&session.path).map_err(|e| format!("读取抓包流失败: {}", e))?;
    let mut segments = Vec::new();
    let mut total_packets = 0usize;
    let mut total_bytes = 0usize;

    for p in &session.packets {
        if p.ip_proto != 6 {
            continue;
        }
        let is_c2s = p.src == client.0
            && p.src_port == Some(client.1)
            && p.dst == server.0
            && p.dst_port == Some(server.1);
        let is_s2c = p.src == server.0
            && p.src_port == Some(server.1)
            && p.dst == client.0
            && p.dst_port == Some(client.1);
        if !is_c2s && !is_s2c {
            continue;
        }
        total_packets += 1;
        if p.payload_len == 0 || segments.len() >= 1000 {
            continue;
        }
        file.seek(SeekFrom::Start(p.file_offset + p.payload_offset_in_frame as u64))
            .map_err(|e| e.to_string())?;
        let read_len = p.payload_len.min(65536);
        let mut buf = vec![0u8; read_len];
        if file.read_exact(&mut buf).is_err() {
            continue;
        }
        total_bytes += read_len;
        let text = String::from_utf8_lossy(&buf).to_string();
        let hex = format_hex_dump(&buf);
        segments.push(TcpStreamSegment {
            packet_no: p.no,
            direction: if is_c2s { "client".into() } else { "server".into() },
            time_abs: format_ts_abs(p.ts_sec, p.ts_psec, session.has_expcap || p.has_expcap),
            byte_len: read_len,
            text,
            hex,
        });
    }

    Ok(TcpStreamResult {
        client_endpoint: format!("{}:{}", client.0, client.1),
        server_endpoint: format!("{}:{}", server.0, server.1),
        total_packets,
        total_bytes,
        segments,
    })
}

#[tauri::command]
pub fn packet_close(state: State<'_, PacketCaptureState>, path: String) -> Result<(), String> {
    let mut guard = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
    guard.remove(&path);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn build_ipv4_tcp_eth_frame(
        src_ip: [u8; 4],
        dst_ip: [u8; 4],
        sport: u16,
        dport: u16,
        flags: u8,
        payload: &[u8],
    ) -> Vec<u8> {
        let mut frame = Vec::new();
        // Ethernet II (14 bytes)
        frame.extend_from_slice(&[0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
        frame.extend_from_slice(&[0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);
        frame.extend_from_slice(&0x0800u16.to_be_bytes());
        // IPv4 (20 bytes)
        let ip_total = (20 + 20 + payload.len()) as u16;
        frame.push(0x45);
        frame.push(0x00);
        frame.extend_from_slice(&ip_total.to_be_bytes());
        frame.extend_from_slice(&[0x00, 0x01, 0x40, 0x00, 64, 6, 0, 0]);
        frame.extend_from_slice(&src_ip);
        frame.extend_from_slice(&dst_ip);
        // TCP (20 bytes)
        frame.extend_from_slice(&sport.to_be_bytes());
        frame.extend_from_slice(&dport.to_be_bytes());
        frame.extend_from_slice(&1u32.to_be_bytes());
        frame.extend_from_slice(&1u32.to_be_bytes());
        frame.push(0x50); // 20 bytes header
        frame.push(flags);
        frame.extend_from_slice(&65535u16.to_be_bytes());
        frame.extend_from_slice(&[0, 0, 0, 0]);
        frame.extend_from_slice(payload);
        frame
    }

    #[test]
    fn test_expcap_parse_filter_dissect_and_follow_tcp() {
        let base = std::env::temp_dir().join(format!("np_test_expcap_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let path = base.join("trade_capture.expcap");

        let mut f = File::create(&path).unwrap();
        // Standard PCAP LE microsecond global header (24 bytes)
        f.write_all(&0xa1b2c3d4u32.to_le_bytes()).unwrap();
        f.write_all(&2u16.to_le_bytes()).unwrap();
        f.write_all(&4u16.to_le_bytes()).unwrap();
        f.write_all(&0i32.to_le_bytes()).unwrap();
        f.write_all(&0u32.to_le_bytes()).unwrap();
        f.write_all(&65535u32.to_le_bytes()).unwrap();
        f.write_all(&1u32.to_le_bytes()).unwrap(); // Ethernet

        let ts_sec = 1767056000u32;
        let frames: Vec<(Vec<u8>, u64, u8, u8)> = vec![
            (
                build_ipv4_tcp_eth_frame([10, 0, 0, 1], [10, 0, 0, 2], 54321, 18201, 0x18, b"GET /health HTTP/1.1\r\nHost: gw\r\n\r\n"),
                123_456_789_012u64,
                2,
                5,
            ),
            (
                build_ipv4_tcp_eth_frame([10, 0, 0, 2], [10, 0, 0, 1], 18201, 54321, 0x18, b"HTTP/1.1 200 OK\r\n\r\nOK"),
                123_456_890_500u64,
                2,
                6,
            ),
        ];

        for (mut wire, psec, dev, port) in frames {
            // Append 16-byte Exablaze expcap_pktftr_t
            let mut ftr = [0u8; 16];
            ftr[0..4].copy_from_slice(&ts_sec.to_le_bytes());
            ftr[4] = (psec & 0xff) as u8;
            ftr[5] = ((psec >> 8) & 0xff) as u8;
            ftr[6] = ((psec >> 16) & 0xff) as u8;
            ftr[7] = ((psec >> 24) & 0xff) as u8;
            ftr[8] = ((psec >> 32) & 0xff) as u8;
            ftr[9] = 0x00; // OK flags
            ftr[10] = dev;
            ftr[11] = port;
            wire.extend_from_slice(&ftr);

            let incl = wire.len() as u32;
            f.write_all(&ts_sec.to_le_bytes()).unwrap();
            f.write_all(&((psec / 1_000_000) as u32).to_le_bytes()).unwrap();
            f.write_all(&incl.to_le_bytes()).unwrap();
            f.write_all(&incl.to_le_bytes()).unwrap();
            f.write_all(&wire).unwrap();
        }
        drop(f);

        let session = parse_capture_file(&path).unwrap();
        assert_eq!(session.format, "EXPCAP (ps)");
        assert!(session.has_expcap);
        assert_eq!(session.packets.len(), 2);
        assert_eq!(session.packets[0].protocol, "HTTP");
        assert_eq!(session.packets[0].dev_id, Some(2));
        assert_eq!(session.packets[0].port_id, Some(5));
        assert_eq!(session.packets[0].ts_psec, 123_456_789_012);
        assert!(matches_filter_expr(&session.packets[0], "http && port == 18201 && dev == 2"));
        assert!(!matches_filter_expr(&session.packets[0], "port_id == 6"));
        assert!(matches_filter_expr(&session.packets[1], "port_id == 6"));

        let raw0 = read_packet_raw_bytes(&session, &session.packets[0]).unwrap();
        let ftr0 = parse_expcap_footer(&raw0, ts_sec as u64, true).unwrap();
        let dis0 = dissect_packet(&raw0, 1, Some(&ftr0), true);
        assert!(dis0.layers.iter().any(|l| l.name.contains("EXPCAP")));
        assert!(dis0.layers.iter().any(|l| l.name.contains("HTTP")));

        // Verify EXPCAP heuristic auto-detection even when renamed to `.pcap`
        let renamed = base.join("renamed_hw.pcap");
        fs::copy(&path, &renamed).unwrap();
        let session_renamed = parse_capture_file(&renamed).unwrap();
        assert!(session_renamed.has_expcap);
        assert_eq!(session_renamed.format, "EXPCAP (ps)");
        assert_eq!(session_renamed.packets[0].dev_id, Some(2));
        assert_eq!(session_renamed.packets[0].port_id, Some(5));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_pcapng_vlan_dns_and_tcp_filter() {
        let base = std::env::temp_dir().join(format!("np_test_pcapng_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let path = base.join("sample.pcapng");

        // Build Ethernet + 802.1Q VLAN 100 + IPv4 + UDP port 53 + DNS query for "api.example.com"
        let mut dns_payload = vec![
            0x12, 0x34, // txid
            0x01, 0x00, // standard query
            0x00, 0x01, // QDCOUNT=1
            0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        ];
        dns_payload.extend_from_slice(&[3, b'a', b'p', b'i', 7, b'e', b'x', b'a', b'm', b'p', b'l', b'e', 3, b'c', b'o', b'm', 0]);
        dns_payload.extend_from_slice(&[0x00, 0x01, 0x00, 0x01]);

        let mut frame = Vec::new();
        frame.extend_from_slice(&[0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
        frame.extend_from_slice(&[0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);
        frame.extend_from_slice(&0x8100u16.to_be_bytes()); // 802.1Q VLAN
        frame.extend_from_slice(&100u16.to_be_bytes());    // VLAN ID 100
        frame.extend_from_slice(&0x0800u16.to_be_bytes()); // IPv4
        let udp_len = (8 + dns_payload.len()) as u16;
        let ip_len = 20 + udp_len;
        frame.push(0x45);
        frame.push(0x00);
        frame.extend_from_slice(&ip_len.to_be_bytes());
        frame.extend_from_slice(&[0x00, 0x02, 0x00, 0x00, 64, 17, 0, 0]);
        frame.extend_from_slice(&[192, 168, 1, 10]);
        frame.extend_from_slice(&[8, 8, 8, 8]);
        frame.extend_from_slice(&55123u16.to_be_bytes());
        frame.extend_from_slice(&53u16.to_be_bytes());
        frame.extend_from_slice(&udp_len.to_be_bytes());
        frame.extend_from_slice(&[0, 0]);
        frame.extend_from_slice(&dns_payload);

        let mut f = File::create(&path).unwrap();
        // SHB (28 bytes)
        f.write_all(&0x0a0d0d0au32.to_le_bytes()).unwrap();
        f.write_all(&28u32.to_le_bytes()).unwrap();
        f.write_all(&0x1a2b3c4du32.to_le_bytes()).unwrap();
        f.write_all(&1u16.to_le_bytes()).unwrap();
        f.write_all(&0u16.to_le_bytes()).unwrap();
        f.write_all(&(-1i64).to_le_bytes()).unwrap();
        f.write_all(&28u32.to_le_bytes()).unwrap();
        // IDB (20 bytes, Ethernet)
        f.write_all(&1u32.to_le_bytes()).unwrap();
        f.write_all(&20u32.to_le_bytes()).unwrap();
        f.write_all(&1u16.to_le_bytes()).unwrap();
        f.write_all(&0u16.to_le_bytes()).unwrap();
        f.write_all(&65535u32.to_le_bytes()).unwrap();
        f.write_all(&20u32.to_le_bytes()).unwrap();
        // EPB
        let padded_len = (frame.len() + 3) & !3;
        let epb_len = (32 + padded_len) as u32;
        f.write_all(&6u32.to_le_bytes()).unwrap();
        f.write_all(&epb_len.to_le_bytes()).unwrap();
        f.write_all(&0u32.to_le_bytes()).unwrap(); // iface 0
        let ts_us: u64 = 1_767_056_000_123_456;
        f.write_all(&((ts_us >> 32) as u32).to_le_bytes()).unwrap();
        f.write_all(&((ts_us & 0xffff_ffff) as u32).to_le_bytes()).unwrap();
        f.write_all(&(frame.len() as u32).to_le_bytes()).unwrap();
        f.write_all(&(frame.len() as u32).to_le_bytes()).unwrap();
        f.write_all(&frame).unwrap();
        for _ in frame.len()..padded_len {
            f.write_all(&[0]).unwrap();
        }
        f.write_all(&epb_len.to_le_bytes()).unwrap();
        drop(f);

        let session = parse_capture_file(&path).unwrap();
        assert_eq!(session.format, "PCAPNG");
        assert_eq!(session.packets.len(), 1);
        let p = &session.packets[0];
        assert_eq!(p.protocol, "DNS");
        assert_eq!(p.vlan_id, Some(100));
        assert!(p.info.contains("api.example.com"));
        assert!(matches_filter_expr(p, "dns && vlan == 100 && port == 53"));
        assert!(!matches_filter_expr(p, "tcp"));

        let raw = read_packet_raw_bytes(&session, p).unwrap();
        let dis = dissect_packet(&raw, p.link_type, None, true);
        assert!(dis.layers.iter().any(|l| l.name.contains("802.1Q")));
        assert!(dis.layers.iter().any(|l| l.name.contains("DNS")));

        let _ = fs::remove_dir_all(&base);
    }
}
