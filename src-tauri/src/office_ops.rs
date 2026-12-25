use base64::{engine::general_purpose::STANDARD, Engine as _};
use quick_xml::events::{BytesEnd, BytesStart, BytesText, Event};
use quick_xml::{Reader, Writer};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::File;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const MAX_IMAGE_BYTES: u64 = 12 * 1024 * 1024; // 12 MB safety cap per embedded image

// ==================== Shared Data Types ====================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocxRun {
    pub text: String,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strike: bool,
    pub is_code: bool,
    pub color: Option<String>,
    pub highlight: Option<String>,
    pub font_size_pt: Option<f32>,
    pub link: Option<String>,
    pub is_break: bool,
    pub image_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocxParagraph {
    pub para_idx: usize,
    pub id: Option<String>,
    pub heading_level: Option<u8>, // 1..=6
    pub align: Option<String>,     // left | center | right | justify
    pub list_kind: Option<String>, // bullet | number
    pub list_level: u8,
    pub shading: Option<String>,
    pub is_quote: bool,
    pub page_break_before: bool,
    pub runs: Vec<DocxRun>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocxTableCell {
    pub col_span: usize,
    pub row_span: usize,
    pub hidden: bool,
    pub bg_color: Option<String>,
    pub paragraphs: Vec<DocxParagraph>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocxTable {
    pub rows: Vec<Vec<DocxTableCell>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DocxBlock {
    Paragraph(DocxParagraph),
    Table(DocxTable),
    PageBreak,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfficeOutlineItem {
    pub id: String,
    pub label: String,
    pub level: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocxDocument {
    pub title: String,
    pub blocks: Vec<DocxBlock>,
    pub outline: Vec<OfficeOutlineItem>,
    pub word_count: usize,
    pub paragraph_count: usize,
}

// ==================== PPTX Data Types ====================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxRun {
    pub text: String,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub color: Option<String>,
    pub font_size_pt: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxParagraph {
    pub para_idx: usize,
    pub align: Option<String>,
    pub bullet: bool,
    pub level: u8,
    pub runs: Vec<PptxRun>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxTableCell {
    pub col_span: usize,
    pub row_span: usize,
    pub hidden: bool,
    pub bg_color: Option<String>,
    pub paragraphs: Vec<PptxParagraph>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxElement {
    pub kind: String, // text | shape | image | table
    pub x_pct: f64,
    pub y_pct: f64,
    pub w_pct: f64,
    pub h_pct: f64,
    pub rotation_deg: f64,
    pub fill_color: Option<String>,
    pub border_color: Option<String>,
    pub rounded: bool,
    pub placeholder: Option<String>,
    pub paragraphs: Vec<PptxParagraph>,
    pub image_data_url: Option<String>,
    pub table_rows: Option<Vec<Vec<PptxTableCell>>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxSlide {
    pub index: usize,
    pub slide_path: String,
    pub rel_id: String,
    pub notes_path: Option<String>,
    pub title: String,
    pub bg_color: Option<String>,
    pub bg_image_url: Option<String>,
    pub elements: Vec<PptxElement>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxPresentation {
    pub title: String,
    pub width_pt: f64,
    pub height_pt: f64,
    pub aspect_ratio: f64,
    pub slides: Vec<PptxSlide>,
}

// ==================== XML & ZIP Helpers ====================

fn local_name(raw: &[u8]) -> &[u8] {
    match raw.iter().rposition(|&b| b == b':') {
        Some(pos) => &raw[pos + 1..],
        None => raw,
    }
}

fn attr_val(e: &BytesStart<'_>, key_local: &[u8]) -> Option<String> {
    for a in e.attributes().flatten() {
        if local_name(a.key.as_ref()) == key_local {
            if let Ok(v) = a.unescape_value() {
                return Some(v.into_owned());
            }
        }
    }
    None
}

/// Prefer a namespaced `r:id` (or `*:id`) attribute so `<p:sldId id="256" r:id="rId1"/>`
/// resolves `"rId1"` instead of the numeric slide ID `"256"`.
fn attr_rel_id(e: &BytesStart<'_>) -> Option<String> {
    let mut fallback: Option<String> = None;
    for a in e.attributes().flatten() {
        let raw = a.key.as_ref();
        if raw == b"r:id" || (raw.contains(&b':') && local_name(raw) == b"id") {
            if let Ok(v) = a.unescape_value() {
                return Some(v.into_owned());
            }
        } else if raw == b"id" && fallback.is_none() {
            if let Ok(v) = a.unescape_value() {
                fallback = Some(v.into_owned());
            }
        }
    }
    fallback
}

fn bool_attr_enabled(e: &BytesStart<'_>) -> bool {
    match attr_val(e, b"val") {
        None => true,
        Some(v) => !matches!(v.to_lowercase().as_str(), "0" | "false" | "off" | "none"),
    }
}

fn sanitize_hex_color(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_start_matches('#');
    if trimmed.eq_ignore_ascii_case("auto") || trimmed.eq_ignore_ascii_case("none") {
        return None;
    }
    if trimmed.len() == 6 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        return Some(format!("#{}", trimmed.to_uppercase()));
    }
    None
}

fn map_word_highlight(name: &str) -> Option<String> {
    let hex = match name.to_lowercase().as_str() {
        "yellow" => "#FEF08A",
        "green" => "#BBF7D0",
        "cyan" => "#BAE6FD",
        "magenta" => "#F5D0FE",
        "blue" => "#BFDBFE",
        "red" => "#FECACA",
        "darkblue" => "#93C5FD",
        "darkcyan" => "#A5F3FC",
        "darkgreen" => "#86EFAC",
        "darkmagenta" => "#E9D5FF",
        "darkred" => "#FCA5A5",
        "darkyellow" => "#FDE047",
        "darkgray" => "#CBD5E1",
        "lightgray" => "#E2E8F0",
        "black" => "#334155",
        _ => return None,
    };
    Some(hex.to_string())
}

fn normalize_zip_path(base_dir: &str, target: &str) -> String {
    let cleaned_target = target.replace('\\', "/");
    if let Some(stripped) = cleaned_target.strip_prefix('/') {
        return stripped.to_string();
    }
    let mut parts: Vec<&str> = base_dir
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    for seg in cleaned_target.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            s => parts.push(s),
        }
    }
    parts.join("/")
}

fn find_zip_entry_name(archive: &ZipArchive<File>, target: &str) -> Option<String> {
    let lower = target.to_lowercase();
    for i in 0..archive.len() {
        if let Some(name) = archive.name_for_index(i) {
            if name == target || name.to_lowercase() == lower {
                return Some(name.to_string());
            }
        }
    }
    None
}

fn read_zip_string(archive: &mut ZipArchive<File>, path: &str) -> Option<String> {
    let actual = find_zip_entry_name(archive, path)?;
    let mut file = archive.by_name(&actual).ok()?;
    let mut out = String::new();
    file.read_to_string(&mut out).ok()?;
    Some(out)
}

fn read_zip_image_data_url(archive: &mut ZipArchive<File>, path: &str) -> Option<String> {
    let actual = find_zip_entry_name(archive, path)?;
    let ext = Path::new(&actual)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        _ => return None, // skip unsupported emf/wmf gracefully
    };
    let mut file = archive.by_name(&actual).ok()?;
    if file.size() > MAX_IMAGE_BYTES {
        return None;
    }
    let mut buf = Vec::with_capacity(file.size() as usize);
    file.read_to_end(&mut buf).ok()?;
    Some(format!("data:{};base64,{}", mime, STANDARD.encode(buf)))
}

fn parse_rels(xml: &str) -> HashMap<String, (String, bool)> {
    let mut map = HashMap::new();
    let mut reader = Reader::from_str(xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) => {
                if local_name(e.name().as_ref()) == b"Relationship" {
                    if let (Some(id), Some(target)) = (attr_val(&e, b"Id"), attr_val(&e, b"Target"))
                    {
                        let is_external = attr_val(&e, b"TargetMode")
                            .map(|m| m.eq_ignore_ascii_case("External"))
                            .unwrap_or(false);
                        map.insert(id, (target, is_external));
                    }
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    map
}

// ==================== DOCX Parser ====================

#[derive(Debug, Default, Clone)]
struct StyleInfo {
    heading_level: Option<u8>,
    bold: bool,
    color: Option<String>,
    font_size_pt: Option<f32>,
    align: Option<String>,
}

fn detect_heading_from_name(s: &str) -> Option<u8> {
    let low = s.trim().to_lowercase();
    if low == "title" || low == "标题" {
        return Some(1);
    }
    if low == "subtitle" || low == "副标题" {
        return Some(2);
    }
    for prefix in ["heading ", "heading", "标题 ", "标题"] {
        if let Some(rest) = low.strip_prefix(prefix) {
            if let Ok(n) = rest.trim().parse::<u8>() {
                if (1..=6).contains(&n) {
                    return Some(n);
                }
            }
        }
    }
    // WPS / Chinese Word often uses styleId "1".."6" directly
    if let Ok(n) = low.parse::<u8>() {
        if (1..=6).contains(&n) {
            return Some(n);
        }
    }
    None
}

fn parse_docx_styles(xml: &str) -> HashMap<String, StyleInfo> {
    let mut styles = HashMap::new();
    let mut reader = Reader::from_str(xml);
    let mut buf = Vec::new();
    let mut cur_id: Option<String> = None;
    let mut cur = StyleInfo::default();
    let mut in_rpr = false;
    let mut in_ppr = false;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => match local_name(e.name().as_ref()) {
                b"style" => {
                    cur_id = attr_val(&e, b"styleId");
                    cur = StyleInfo::default();
                    if let Some(ref sid) = cur_id {
                        cur.heading_level = detect_heading_from_name(sid);
                    }
                }
                b"rPr" => in_rpr = true,
                b"pPr" => in_ppr = true,
                _ => {}
            },
            Ok(Event::Empty(e)) => {
                if cur_id.is_some() {
                    match local_name(e.name().as_ref()) {
                        b"name" => {
                            if cur.heading_level.is_none() {
                                if let Some(v) = attr_val(&e, b"val") {
                                    cur.heading_level = detect_heading_from_name(&v);
                                }
                            }
                        }
                        b"outlineLvl" if in_ppr => {
                            if let Some(v) = attr_val(&e, b"val").and_then(|s| s.parse::<u8>().ok())
                            {
                                if v < 6 {
                                    cur.heading_level = Some(v + 1);
                                }
                            }
                        }
                        b"jc" if in_ppr => {
                            if let Some(v) = attr_val(&e, b"val") {
                                cur.align = map_word_align(&v);
                            }
                        }
                        b"b" if in_rpr => {
                            cur.bold = bool_attr_enabled(&e);
                        }
                        b"color" if in_rpr => {
                            if let Some(v) = attr_val(&e, b"val") {
                                cur.color = sanitize_hex_color(&v);
                            }
                        }
                        b"sz" if in_rpr => {
                            if let Some(v) = attr_val(&e, b"val").and_then(|s| s.parse::<f32>().ok())
                            {
                                cur.font_size_pt = Some(v / 2.0);
                            }
                        }
                        _ => {}
                    }
                }
            }
            Ok(Event::End(e)) => match local_name(e.name().as_ref()) {
                b"style" => {
                    if let Some(id) = cur_id.take() {
                        styles.insert(id, cur.clone());
                    }
                }
                b"rPr" => in_rpr = false,
                b"pPr" => in_ppr = false,
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    styles
}

fn parse_docx_numbering(xml: &str) -> HashMap<String, String> {
    // Returns numId -> "bullet" | "number"
    let mut abstract_kind: HashMap<String, String> = HashMap::new();
    let mut num_to_abstract: HashMap<String, String> = HashMap::new();
    let mut reader = Reader::from_str(xml);
    let mut buf = Vec::new();
    let mut cur_abs: Option<String> = None;
    let mut cur_num: Option<String> = None;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => match local_name(e.name().as_ref()) {
                b"abstractNum" => cur_abs = attr_val(&e, b"abstractNumId"),
                b"num" => cur_num = attr_val(&e, b"numId"),
                _ => {}
            },
            Ok(Event::Empty(e)) => match local_name(e.name().as_ref()) {
                b"numFmt" => {
                    if let (Some(ref abs), Some(val)) = (&cur_abs, attr_val(&e, b"val")) {
                        if !abstract_kind.contains_key(abs) {
                            let kind = if val.eq_ignore_ascii_case("bullet") {
                                "bullet"
                            } else {
                                "number"
                            };
                            abstract_kind.insert(abs.clone(), kind.to_string());
                        }
                    }
                }
                b"abstractNumId" => {
                    if let (Some(ref num_id), Some(val)) = (&cur_num, attr_val(&e, b"val")) {
                        num_to_abstract.insert(num_id.clone(), val);
                    }
                }
                _ => {}
            },
            Ok(Event::End(e)) => match local_name(e.name().as_ref()) {
                b"abstractNum" => cur_abs = None,
                b"num" => cur_num = None,
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    let mut out = HashMap::new();
    for (num_id, abs_id) in num_to_abstract {
        let kind = abstract_kind
            .get(&abs_id)
            .cloned()
            .unwrap_or_else(|| "bullet".to_string());
        out.insert(num_id, kind);
    }
    out
}

fn map_word_align(raw: &str) -> Option<String> {
    match raw.to_lowercase().as_str() {
        "center" => Some("center".to_string()),
        "right" | "end" => Some("right".to_string()),
        "both" | "distribute" => Some("justify".to_string()),
        "left" | "start" => Some("left".to_string()),
        _ => None,
    }
}

struct DocxParseCtx<'a> {
    archive: &'a mut ZipArchive<File>,
    rels: HashMap<String, (String, bool)>,
    styles: HashMap<String, StyleInfo>,
    numbering: HashMap<String, String>,
    image_cache: HashMap<String, Option<String>>,
    outline: Vec<OfficeOutlineItem>,
    heading_seq: usize,
    para_seq: usize,
}

impl<'a> DocxParseCtx<'a> {
    fn resolve_image(&mut self, rid: &str) -> Option<String> {
        if let Some(cached) = self.image_cache.get(rid) {
            return cached.clone();
        }
        let result = self.rels.get(rid).and_then(|(target, is_ext)| {
            if *is_ext {
                return None;
            }
            let zip_path = normalize_zip_path("word", target);
            read_zip_image_data_url(self.archive, &zip_path)
        });
        self.image_cache.insert(rid.to_string(), result.clone());
        result
    }
}

fn merge_runs(runs: Vec<DocxRun>) -> Vec<DocxRun> {
    let mut out: Vec<DocxRun> = Vec::with_capacity(runs.len());
    for r in runs {
        if r.image_data_url.is_none() && !r.is_break && r.text.is_empty() {
            continue;
        }
        if let Some(last) = out.last_mut() {
            let can_merge = !r.is_break
                && !last.is_break
                && r.image_data_url.is_none()
                && last.image_data_url.is_none()
                && last.bold == r.bold
                && last.italic == r.italic
                && last.underline == r.underline
                && last.strike == r.strike
                && last.is_code == r.is_code
                && last.color == r.color
                && last.highlight == r.highlight
                && last.font_size_pt == r.font_size_pt
                && last.link == r.link;
            if can_merge {
                last.text.push_str(&r.text);
                continue;
            }
        }
        out.push(r);
    }
    out
}

fn parse_docx_paragraph(
    reader: &mut Reader<&[u8]>,
    ctx: &mut DocxParseCtx<'_>,
    register_outline: bool,
) -> DocxParagraph {
    let para_idx = ctx.para_seq;
    ctx.para_seq += 1;

    let mut buf = Vec::new();
    let mut para = DocxParagraph {
        para_idx,
        id: None,
        heading_level: None,
        align: None,
        list_kind: None,
        list_level: 0,
        shading: None,
        is_quote: false,
        page_break_before: false,
        runs: Vec::new(),
    };

    let mut p_depth = 0usize;
    let mut in_ppr = false;
    let mut in_numpr = false;
    let mut in_pbdr = false;
    let mut in_r = false;
    let mut in_rpr = false;
    let mut in_t = false;
    let mut in_instr_or_del = 0usize;
    let mut active_link: Option<String> = None;

    let mut style_defaults = StyleInfo::default();
    let mut cur_run = DocxRun {
        text: String::new(),
        bold: false,
        italic: false,
        underline: false,
        strike: false,
        is_code: false,
        color: None,
        highlight: None,
        font_size_pt: None,
        link: None,
        is_break: false,
        image_data_url: None,
    };

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let name = local_name(e.name().as_ref()).to_vec();
                if name.as_slice() == b"p" {
                    p_depth += 1;
                    buf.clear();
                    continue;
                }
                if matches!(
                    name.as_slice(),
                    b"del" | b"instrText" | b"fldSimple" | b"fallback" | b"Fallback" | b"txbxContent"
                ) {
                    in_instr_or_del += 1;
                    buf.clear();
                    continue;
                }
                if in_instr_or_del > 0 || p_depth > 0 {
                    buf.clear();
                    continue;
                }
                match name.as_slice() {
                    b"pPr" => in_ppr = true,
                    b"numPr" if in_ppr => in_numpr = true,
                    b"pBdr" if in_ppr => in_pbdr = true,
                    b"hyperlink" => {
                        if let Some(rid) = attr_val(&e, b"id") {
                            if let Some((target, is_ext)) = ctx.rels.get(&rid) {
                                if *is_ext {
                                    active_link = Some(target.clone());
                                }
                            }
                        }
                    }
                    b"r" => {
                        in_r = true;
                        cur_run = DocxRun {
                            text: String::new(),
                            bold: style_defaults.bold,
                            italic: false,
                            underline: false,
                            strike: false,
                            is_code: false,
                            color: style_defaults.color.clone(),
                            highlight: None,
                            font_size_pt: style_defaults.font_size_pt,
                            link: active_link.clone(),
                            is_break: false,
                            image_data_url: None,
                        };
                    }
                    b"rPr" if in_r => in_rpr = true,
                    b"t" if in_r => in_t = true,
                    b"blip" if in_r => {
                        if let Some(rid) = attr_val(&e, b"embed") {
                            if let Some(data_url) = ctx.resolve_image(&rid) {
                                para.runs.push(DocxRun {
                                    text: String::new(),
                                    bold: false,
                                    italic: false,
                                    underline: false,
                                    strike: false,
                                    is_code: false,
                                    color: None,
                                    highlight: None,
                                    font_size_pt: None,
                                    link: None,
                                    is_break: false,
                                    image_data_url: Some(data_url),
                                });
                            }
                        }
                    }
                    b"imagedata" if in_r => {
                        if let Some(rid) = attr_val(&e, b"id") {
                            if let Some(data_url) = ctx.resolve_image(&rid) {
                                para.runs.push(DocxRun {
                                    text: String::new(),
                                    bold: false,
                                    italic: false,
                                    underline: false,
                                    strike: false,
                                    is_code: false,
                                    color: None,
                                    highlight: None,
                                    font_size_pt: None,
                                    link: None,
                                    is_break: false,
                                    image_data_url: Some(data_url),
                                });
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Empty(e)) => {
                if in_instr_or_del > 0 || p_depth > 0 {
                    buf.clear();
                    continue;
                }
                let name = local_name(e.name().as_ref()).to_vec();
                match name.as_slice() {
                    b"pStyle" if in_ppr => {
                        if let Some(sid) = attr_val(&e, b"val") {
                            if let Some(st) = ctx.styles.get(&sid).cloned() {
                                if para.heading_level.is_none() {
                                    para.heading_level = st.heading_level;
                                }
                                if para.align.is_none() {
                                    para.align = st.align.clone();
                                }
                                style_defaults = st;
                            } else if para.heading_level.is_none() {
                                para.heading_level = detect_heading_from_name(&sid);
                            }
                        }
                    }
                    b"outlineLvl" if in_ppr => {
                        if let Some(v) = attr_val(&e, b"val").and_then(|s| s.parse::<u8>().ok()) {
                            if v < 6 {
                                para.heading_level = Some(v + 1);
                            }
                        }
                    }
                    b"jc" if in_ppr => {
                        if let Some(v) = attr_val(&e, b"val") {
                            para.align = map_word_align(&v);
                        }
                    }
                    b"ilvl" if in_numpr => {
                        if let Some(v) = attr_val(&e, b"val").and_then(|s| s.parse::<u8>().ok()) {
                            para.list_level = v.min(5);
                        }
                    }
                    b"numId" if in_numpr => {
                        if let Some(nid) = attr_val(&e, b"val") {
                            if nid != "0" {
                                para.list_kind = Some(
                                    ctx.numbering
                                        .get(&nid)
                                        .cloned()
                                        .unwrap_or_else(|| "bullet".to_string()),
                                );
                            }
                        }
                    }
                    b"shd" if in_ppr => {
                        if let Some(fill) = attr_val(&e, b"fill") {
                            para.shading = sanitize_hex_color(&fill);
                        }
                    }
                    b"left" if in_pbdr => {
                        if attr_val(&e, b"val").as_deref() != Some("none") {
                            para.is_quote = true;
                        }
                    }
                    b"pageBreakBefore" if in_ppr => {
                        if bool_attr_enabled(&e) {
                            para.page_break_before = true;
                        }
                    }
                    b"b" if in_rpr => cur_run.bold = bool_attr_enabled(&e),
                    b"i" if in_rpr => cur_run.italic = bool_attr_enabled(&e),
                    b"u" if in_rpr => cur_run.underline = bool_attr_enabled(&e),
                    b"strike" | b"dstrike" if in_rpr => cur_run.strike = bool_attr_enabled(&e),
                    b"color" if in_rpr => {
                        if let Some(v) = attr_val(&e, b"val") {
                            cur_run.color = sanitize_hex_color(&v);
                        }
                    }
                    b"highlight" if in_rpr => {
                        if let Some(v) = attr_val(&e, b"val") {
                            cur_run.highlight = map_word_highlight(&v);
                        }
                    }
                    b"shd" if in_rpr => {
                        if cur_run.highlight.is_none() {
                            if let Some(fill) = attr_val(&e, b"fill") {
                                cur_run.highlight = sanitize_hex_color(&fill);
                            }
                        }
                    }
                    b"sz" if in_rpr => {
                        if let Some(v) = attr_val(&e, b"val").and_then(|s| s.parse::<f32>().ok()) {
                            cur_run.font_size_pt = Some(v / 2.0);
                        }
                    }
                    b"rFonts" if in_rpr => {
                        if let Some(f) = attr_val(&e, b"ascii").or_else(|| attr_val(&e, b"hAnsi")) {
                            let low = f.to_lowercase();
                            if low.contains("mono")
                                || low.contains("consolas")
                                || low.contains("courier")
                                || low.contains("menlo")
                                || low.contains("fira code")
                            {
                                cur_run.is_code = true;
                            }
                        }
                    }
                    b"tab" if in_r => cur_run.text.push_str("    "),
                    b"br" | b"cr" if in_r => {
                        if !cur_run.text.is_empty() {
                            para.runs.push(cur_run.clone());
                            cur_run.text.clear();
                        }
                        para.runs.push(DocxRun {
                            text: String::new(),
                            bold: false,
                            italic: false,
                            underline: false,
                            strike: false,
                            is_code: false,
                            color: None,
                            highlight: None,
                            font_size_pt: None,
                            link: None,
                            is_break: true,
                            image_data_url: None,
                        });
                    }
                    b"blip" if in_r => {
                        if let Some(rid) = attr_val(&e, b"embed") {
                            if let Some(data_url) = ctx.resolve_image(&rid) {
                                para.runs.push(DocxRun {
                                    text: String::new(),
                                    bold: false,
                                    italic: false,
                                    underline: false,
                                    strike: false,
                                    is_code: false,
                                    color: None,
                                    highlight: None,
                                    font_size_pt: None,
                                    link: None,
                                    is_break: false,
                                    image_data_url: Some(data_url),
                                });
                            }
                        }
                    }
                    b"imagedata" if in_r => {
                        if let Some(rid) = attr_val(&e, b"id") {
                            if let Some(data_url) = ctx.resolve_image(&rid) {
                                para.runs.push(DocxRun {
                                    text: String::new(),
                                    bold: false,
                                    italic: false,
                                    underline: false,
                                    strike: false,
                                    is_code: false,
                                    color: None,
                                    highlight: None,
                                    font_size_pt: None,
                                    link: None,
                                    is_break: false,
                                    image_data_url: Some(data_url),
                                });
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Text(e)) => {
                if in_t && in_instr_or_del == 0 && p_depth == 0 {
                    if let Ok(txt) = e.unescape() {
                        cur_run.text.push_str(&txt);
                    }
                }
            }
            Ok(Event::End(e)) => {
                let name = local_name(e.name().as_ref()).to_vec();
                if name.as_slice() == b"p" {
                    if p_depth == 0 {
                        break;
                    } else {
                        p_depth -= 1;
                        buf.clear();
                        continue;
                    }
                }
                if matches!(
                    name.as_slice(),
                    b"del" | b"instrText" | b"fldSimple" | b"fallback" | b"Fallback" | b"txbxContent"
                ) {
                    in_instr_or_del = in_instr_or_del.saturating_sub(1);
                    buf.clear();
                    continue;
                }
                if in_instr_or_del > 0 || p_depth > 0 {
                    buf.clear();
                    continue;
                }
                match name.as_slice() {
                    b"pPr" => in_ppr = false,
                    b"numPr" => in_numpr = false,
                    b"pBdr" => in_pbdr = false,
                    b"hyperlink" => active_link = None,
                    b"rPr" => in_rpr = false,
                    b"t" => in_t = false,
                    b"r" => {
                        in_r = false;
                        if !cur_run.text.is_empty() {
                            para.runs.push(cur_run.clone());
                            cur_run.text.clear();
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    para.runs = merge_runs(para.runs);

    if register_outline {
        if let Some(lvl) = para.heading_level {
            let full_text: String = para
                .runs
                .iter()
                .map(|r| r.text.as_str())
                .collect::<Vec<_>>()
                .join("")
                .trim()
                .to_string();
            if !full_text.is_empty() {
                ctx.heading_seq += 1;
                let hid = format!("docx-h-{}", ctx.heading_seq);
                para.id = Some(hid.clone());
                ctx.outline.push(OfficeOutlineItem {
                    id: hid,
                    label: full_text,
                    level: lvl,
                });
            }
        }
    }

    para
}

fn parse_docx_table(reader: &mut Reader<&[u8]>, ctx: &mut DocxParseCtx<'_>) -> DocxTable {
    #[derive(Clone)]
    struct RawCell {
        col_span: usize,
        v_merge: Option<String>, // "restart" | "continue"
        bg_color: Option<String>,
        paragraphs: Vec<DocxParagraph>,
    }

    let mut raw_rows: Vec<Vec<RawCell>> = Vec::new();
    let mut cur_row: Vec<RawCell> = Vec::new();
    let mut cur_cell: Option<RawCell> = None;
    let mut in_tcpr = false;
    let mut nested_tbl_depth = 0usize;
    let mut buf = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => match local_name(e.name().as_ref()) {
                b"tbl" => nested_tbl_depth += 1,
                b"tr" if nested_tbl_depth == 0 => cur_row = Vec::new(),
                b"tc" if nested_tbl_depth == 0 => {
                    cur_cell = Some(RawCell {
                        col_span: 1,
                        v_merge: None,
                        bg_color: None,
                        paragraphs: Vec::new(),
                    });
                }
                b"tcPr" if nested_tbl_depth == 0 => in_tcpr = true,
                b"p" if nested_tbl_depth == 0 => {
                    let p = parse_docx_paragraph(reader, ctx, false);
                    if let Some(ref mut cell) = cur_cell {
                        cell.paragraphs.push(p);
                    }
                }
                _ => {}
            },
            Ok(Event::Empty(e)) if nested_tbl_depth == 0 && in_tcpr => {
                if let Some(ref mut cell) = cur_cell {
                    match local_name(e.name().as_ref()) {
                        b"gridSpan" => {
                            if let Some(v) =
                                attr_val(&e, b"val").and_then(|s| s.parse::<usize>().ok())
                            {
                                cell.col_span = v.max(1);
                            }
                        }
                        b"vMerge" => {
                            let val = attr_val(&e, b"val").unwrap_or_else(|| "continue".to_string());
                            cell.v_merge = Some(val);
                        }
                        b"shd" => {
                            if let Some(fill) = attr_val(&e, b"fill") {
                                cell.bg_color = sanitize_hex_color(&fill);
                            }
                        }
                        _ => {}
                    }
                }
            }
            Ok(Event::End(e)) => match local_name(e.name().as_ref()) {
                b"tbl" => {
                    if nested_tbl_depth == 0 {
                        break;
                    } else {
                        nested_tbl_depth -= 1;
                    }
                }
                b"tcPr" if nested_tbl_depth == 0 => in_tcpr = false,
                b"tc" if nested_tbl_depth == 0 => {
                    if let Some(c) = cur_cell.take() {
                        cur_row.push(c);
                    }
                }
                b"tr" if nested_tbl_depth == 0 => {
                    if !cur_row.is_empty() {
                        raw_rows.push(std::mem::take(&mut cur_row));
                    }
                }
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    // Resolve vMerge rowSpans cleanly across rows
    let mut rows: Vec<Vec<DocxTableCell>> = raw_rows
        .iter()
        .map(|row| {
            row.iter()
                .map(|c| DocxTableCell {
                    col_span: c.col_span,
                    row_span: 1,
                    hidden: false,
                    bg_color: c.bg_color.clone(),
                    paragraphs: c.paragraphs.clone(),
                })
                .collect()
        })
        .collect();

    // Track active vMerge anchor per visual column index
    let mut col_anchor: HashMap<usize, (usize, usize)> = HashMap::new();
    for (r_idx, raw_row) in raw_rows.iter().enumerate() {
        let mut col_cursor = 0usize;
        for (c_idx, raw_cell) in raw_row.iter().enumerate() {
            let span = raw_cell.col_span.max(1);
            match raw_cell.v_merge.as_deref() {
                Some("restart") => {
                    for k in col_cursor..col_cursor + span {
                        col_anchor.insert(k, (r_idx, c_idx));
                    }
                }
                Some(_) => {
                    if let Some(&(anchor_r, anchor_c)) = col_anchor.get(&col_cursor) {
                        rows[anchor_r][anchor_c].row_span += 1;
                        rows[r_idx][c_idx].hidden = true;
                    }
                }
                None => {
                    for k in col_cursor..col_cursor + span {
                        col_anchor.remove(&k);
                    }
                }
            }
            col_cursor += span;
        }
    }

    DocxTable { rows }
}

#[tauri::command]
pub fn read_docx_document(path: String) -> Result<DocxDocument, String> {
    let file = File::open(&path).map_err(|e| format!("无法打开 Word 文件: {}", e))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|_| "该文件不是有效的 .docx 格式（老旧二进制 .doc 请使用系统程序打开）".to_string())?;

    let doc_xml = read_zip_string(&mut archive, "word/document.xml")
        .ok_or_else(|| "Word 文档缺少 word/document.xml 正文内容".to_string())?;
    let rels = read_zip_string(&mut archive, "word/_rels/document.xml.rels")
        .map(|s| parse_rels(&s))
        .unwrap_or_default();
    let styles = read_zip_string(&mut archive, "word/styles.xml")
        .map(|s| parse_docx_styles(&s))
        .unwrap_or_default();
    let numbering = read_zip_string(&mut archive, "word/numbering.xml")
        .map(|s| parse_docx_numbering(&s))
        .unwrap_or_default();

    let mut ctx = DocxParseCtx {
        archive: &mut archive,
        rels,
        styles,
        numbering,
        image_cache: HashMap::new(),
        outline: Vec::new(),
        heading_seq: 0,
        para_seq: 0,
    };

    let mut blocks: Vec<DocxBlock> = Vec::new();
    let mut reader = Reader::from_str(&doc_xml);
    let mut buf = Vec::new();
    let mut in_body = false;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => match local_name(e.name().as_ref()) {
                b"body" => in_body = true,
                b"p" if in_body => {
                    let p = parse_docx_paragraph(&mut reader, &mut ctx, true);
                    if p.page_break_before && !blocks.is_empty() {
                        blocks.push(DocxBlock::PageBreak);
                    }
                    blocks.push(DocxBlock::Paragraph(p));
                }
                b"tbl" if in_body => {
                    let tbl = parse_docx_table(&mut reader, &mut ctx);
                    if !tbl.rows.is_empty() {
                        blocks.push(DocxBlock::Table(tbl));
                    }
                }
                _ => {}
            },
            Ok(Event::End(e)) => {
                if local_name(e.name().as_ref()) == b"body" {
                    break;
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    let mut word_count = 0usize;
    let mut paragraph_count = 0usize;
    for blk in &blocks {
        match blk {
            DocxBlock::Paragraph(p) => {
                let text_len: usize = p.runs.iter().map(|r| r.text.trim().chars().count()).sum();
                if text_len > 0 {
                    paragraph_count += 1;
                    word_count += text_len;
                }
            }
            DocxBlock::Table(t) => {
                for row in &t.rows {
                    for cell in row {
                        if cell.hidden {
                            continue;
                        }
                        for p in &cell.paragraphs {
                            word_count += p.runs.iter().map(|r| r.text.trim().chars().count()).sum::<usize>();
                        }
                    }
                }
            }
            DocxBlock::PageBreak => {}
        }
    }

    let title = Path::new(&path)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "Word 文档".to_string());

    Ok(DocxDocument {
        title,
        blocks,
        outline: ctx.outline,
        word_count,
        paragraph_count,
    })
}

// ==================== PPTX Parser ====================

fn parse_pptx_theme_colors(xml: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut reader = Reader::from_str(xml);
    let mut buf = Vec::new();
    let mut in_scheme = false;
    let mut cur_slot: Option<String> = None;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let ln = String::from_utf8_lossy(local_name(e.name().as_ref())).to_string();
                if ln == "clrScheme" {
                    in_scheme = true;
                } else if in_scheme && cur_slot.is_none() {
                    cur_slot = Some(ln);
                }
            }
            Ok(Event::Empty(e)) if in_scheme => {
                if let Some(ref slot) = cur_slot {
                    match local_name(e.name().as_ref()) {
                        b"srgbClr" => {
                            if let Some(hex) = attr_val(&e, b"val").and_then(|v| sanitize_hex_color(&v)) {
                                map.insert(slot.clone(), hex);
                            }
                        }
                        b"sysClr" => {
                            if let Some(hex) = attr_val(&e, b"lastClr").and_then(|v| sanitize_hex_color(&v)) {
                                map.insert(slot.clone(), hex);
                            }
                        }
                        _ => {}
                    }
                }
            }
            Ok(Event::End(e)) => {
                let ln = String::from_utf8_lossy(local_name(e.name().as_ref())).to_string();
                if ln == "clrScheme" {
                    break;
                } else if cur_slot.as_deref() == Some(ln.as_str()) {
                    cur_slot = None;
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    // Standard OOXML aliases
    if let Some(v) = map.get("dk1").cloned() {
        map.entry("tx1".to_string()).or_insert(v);
    }
    if let Some(v) = map.get("lt1").cloned() {
        map.entry("bg1".to_string()).or_insert(v);
    }
    if let Some(v) = map.get("dk2").cloned() {
        map.entry("tx2".to_string()).or_insert(v);
    }
    if let Some(v) = map.get("lt2").cloned() {
        map.entry("bg2".to_string()).or_insert(v);
    }
    map
}

fn resolve_pptx_color(
    e: &BytesStart<'_>,
    theme: &HashMap<String, String>,
) -> Option<String> {
    match local_name(e.name().as_ref()) {
        b"srgbClr" => attr_val(e, b"val").and_then(|v| sanitize_hex_color(&v)),
        b"schemeClr" => {
            let key = attr_val(e, b"val")?;
            theme.get(&key).cloned().or_else(|| match key.as_str() {
                "tx1" | "dk1" => Some("#1E293B".to_string()),
                "bg1" | "lt1" => Some("#FFFFFF".to_string()),
                "accent1" => Some("#2563EB".to_string()),
                "accent2" => Some("#EA580C".to_string()),
                _ => None,
            })
        }
        _ => None,
    }
}

fn map_pptx_align(raw: &str) -> Option<String> {
    match raw {
        "ctr" => Some("center".to_string()),
        "r" => Some("right".to_string()),
        "just" | "dist" => Some("justify".to_string()),
        "l" => Some("left".to_string()),
        _ => None,
    }
}

#[derive(Debug, Clone, Copy)]
struct RectEmu {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[derive(Debug, Clone, Copy)]
struct GroupTransform {
    off_x: f64,
    off_y: f64,
    ext_w: f64,
    ext_h: f64,
    ch_off_x: f64,
    ch_off_y: f64,
    ch_ext_w: f64,
    ch_ext_h: f64,
}

impl GroupTransform {
    fn map_rect(&self, r: RectEmu) -> RectEmu {
        if self.ch_ext_w <= 0.0 || self.ch_ext_h <= 0.0 || self.ext_w <= 0.0 || self.ext_h <= 0.0 {
            return r;
        }
        let sx = self.ext_w / self.ch_ext_w;
        let sy = self.ext_h / self.ch_ext_h;
        RectEmu {
            x: self.off_x + (r.x - self.ch_off_x) * sx,
            y: self.off_y + (r.y - self.ch_off_y) * sy,
            w: r.w * sx,
            h: r.h * sy,
        }
    }
}

fn apply_group_stack(mut r: RectEmu, stack: &[GroupTransform]) -> RectEmu {
    for gt in stack.iter().rev() {
        r = gt.map_rect(r);
    }
    r
}

fn parse_pptx_txbody(
    reader: &mut Reader<&[u8]>,
    end_tag: &[u8],
    theme: &HashMap<String, String>,
    placeholder: Option<&str>,
    para_seq: &mut usize,
) -> Vec<PptxParagraph> {
    let mut paragraphs = Vec::new();
    let mut cur_p: Option<PptxParagraph> = None;
    let mut cur_r: Option<PptxRun> = None;
    let mut in_ppr = false;
    let mut in_rpr = false;
    let mut in_solid_fill = false;
    let mut in_t = false;
    let mut buf = Vec::new();

    let default_pt = match placeholder {
        Some("title") | Some("ctrTitle") => Some(32.0),
        Some("subTitle") => Some(20.0),
        _ => None,
    };

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let name = local_name(e.name().as_ref()).to_vec();
                match name.as_slice() {
                    b"p" => {
                        let pid = *para_seq;
                        *para_seq += 1;
                        cur_p = Some(PptxParagraph {
                            para_idx: pid,
                            align: None,
                            bullet: false,
                            level: 0,
                            runs: Vec::new(),
                        });
                    }
                    b"pPr" if cur_p.is_some() => {
                        in_ppr = true;
                        if let Some(ref mut p) = cur_p {
                            if let Some(al) = attr_val(&e, b"algn") {
                                p.align = map_pptx_align(&al);
                            }
                            if let Some(lvl) = attr_val(&e, b"lvl").and_then(|s| s.parse::<u8>().ok()) {
                                p.level = lvl.min(4);
                            }
                        }
                    }
                    b"r" if cur_p.is_some() => {
                        cur_r = Some(PptxRun {
                            text: String::new(),
                            bold: matches!(placeholder, Some("title") | Some("ctrTitle")),
                            italic: false,
                            underline: false,
                            color: None,
                            font_size_pt: default_pt,
                        });
                    }
                    b"rPr" if cur_r.is_some() => {
                        in_rpr = true;
                        if let Some(ref mut r) = cur_r {
                            if let Some(b) = attr_val(&e, b"b") {
                                r.bold = b == "1" || b.eq_ignore_ascii_case("true");
                            }
                            if let Some(i) = attr_val(&e, b"i") {
                                r.italic = i == "1" || i.eq_ignore_ascii_case("true");
                            }
                            if let Some(u) = attr_val(&e, b"u") {
                                r.underline = u != "none";
                            }
                            if let Some(sz) = attr_val(&e, b"sz").and_then(|s| s.parse::<f32>().ok()) {
                                r.font_size_pt = Some(sz / 100.0);
                            }
                        }
                    }
                    b"solidFill" if in_rpr => in_solid_fill = true,
                    b"srgbClr" | b"schemeClr" if in_rpr && in_solid_fill => {
                        if let Some(ref mut r) = cur_r {
                            if let Some(c) = resolve_pptx_color(&e, theme) {
                                r.color = Some(c);
                            }
                        }
                    }
                    b"t" if cur_r.is_some() => in_t = true,
                    _ => {}
                }
            }
            Ok(Event::Empty(e)) => {
                let name = local_name(e.name().as_ref()).to_vec();
                match name.as_slice() {
                    b"pPr" if cur_p.is_some() => {
                        if let Some(ref mut p) = cur_p {
                            if let Some(al) = attr_val(&e, b"algn") {
                                p.align = map_pptx_align(&al);
                            }
                            if let Some(lvl) = attr_val(&e, b"lvl").and_then(|s| s.parse::<u8>().ok()) {
                                p.level = lvl.min(4);
                            }
                        }
                    }
                    b"buChar" | b"buAutoNum" if in_ppr => {
                        if let Some(ref mut p) = cur_p {
                            p.bullet = true;
                        }
                    }
                    b"buNone" if in_ppr => {
                        if let Some(ref mut p) = cur_p {
                            p.bullet = false;
                        }
                    }
                    b"rPr" if cur_r.is_some() => {
                        if let Some(ref mut r) = cur_r {
                            if let Some(b) = attr_val(&e, b"b") {
                                r.bold = b == "1" || b.eq_ignore_ascii_case("true");
                            }
                            if let Some(i) = attr_val(&e, b"i") {
                                r.italic = i == "1" || i.eq_ignore_ascii_case("true");
                            }
                            if let Some(u) = attr_val(&e, b"u") {
                                r.underline = u != "none";
                            }
                            if let Some(sz) = attr_val(&e, b"sz").and_then(|s| s.parse::<f32>().ok()) {
                                r.font_size_pt = Some(sz / 100.0);
                            }
                        }
                    }
                    b"srgbClr" | b"schemeClr" if in_rpr && in_solid_fill => {
                        if let Some(ref mut r) = cur_r {
                            if let Some(c) = resolve_pptx_color(&e, theme) {
                                r.color = Some(c);
                            }
                        }
                    }
                    b"br" if cur_p.is_some() => {
                        if let Some(ref mut p) = cur_p {
                            p.runs.push(PptxRun {
                                text: "\n".to_string(),
                                bold: false,
                                italic: false,
                                underline: false,
                                color: None,
                                font_size_pt: default_pt,
                            });
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Text(e)) => {
                if in_t {
                    if let (Some(ref mut r), Ok(txt)) = (&mut cur_r, e.unescape()) {
                        r.text.push_str(&txt);
                    }
                }
            }
            Ok(Event::End(e)) => {
                let name = local_name(e.name().as_ref()).to_vec();
                if name.as_slice() == end_tag {
                    break;
                }
                match name.as_slice() {
                    b"pPr" => in_ppr = false,
                    b"solidFill" => in_solid_fill = false,
                    b"rPr" => in_rpr = false,
                    b"t" => in_t = false,
                    b"r" => {
                        if let (Some(ref mut p), Some(r)) = (&mut cur_p, cur_r.take()) {
                            if !r.text.is_empty() {
                                p.runs.push(r);
                            }
                        }
                    }
                    b"p" => {
                        if let Some(p) = cur_p.take() {
                            if !p.runs.is_empty() {
                                paragraphs.push(p);
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    paragraphs
}

fn parse_pptx_table(
    reader: &mut Reader<&[u8]>,
    theme: &HashMap<String, String>,
    para_seq: &mut usize,
) -> Vec<Vec<PptxTableCell>> {
    let mut rows = Vec::new();
    let mut cur_row: Vec<PptxTableCell> = Vec::new();
    let mut cur_cell: Option<PptxTableCell> = None;
    let mut in_tcpr = false;
    let mut in_solid_fill = false;
    let mut buf = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => match local_name(e.name().as_ref()) {
                b"tr" => cur_row = Vec::new(),
                b"tc" => {
                    let col_span = attr_val(&e, b"gridSpan")
                        .and_then(|s| s.parse::<usize>().ok())
                        .unwrap_or(1)
                        .max(1);
                    let row_span = attr_val(&e, b"rowSpan")
                        .and_then(|s| s.parse::<usize>().ok())
                        .unwrap_or(1)
                        .max(1);
                    let h_merge = attr_val(&e, b"hMerge").as_deref() == Some("1");
                    let v_merge = attr_val(&e, b"vMerge").as_deref() == Some("1");
                    cur_cell = Some(PptxTableCell {
                        col_span,
                        row_span,
                        hidden: h_merge || v_merge,
                        bg_color: None,
                        paragraphs: Vec::new(),
                    });
                }
                b"txBody" if cur_cell.is_some() => {
                    let ps = parse_pptx_txbody(reader, b"txBody", theme, None, para_seq);
                    if let Some(ref mut cell) = cur_cell {
                        cell.paragraphs = ps;
                    }
                }
                b"tcPr" if cur_cell.is_some() => in_tcpr = true,
                b"solidFill" if in_tcpr => in_solid_fill = true,
                b"srgbClr" | b"schemeClr" if in_tcpr && in_solid_fill => {
                    if let Some(ref mut cell) = cur_cell {
                        if let Some(c) = resolve_pptx_color(&e, theme) {
                            cell.bg_color = Some(c);
                        }
                    }
                }
                _ => {}
            },
            Ok(Event::Empty(e)) if in_tcpr && in_solid_fill => {
                if matches!(local_name(e.name().as_ref()), b"srgbClr" | b"schemeClr") {
                    if let Some(ref mut cell) = cur_cell {
                        if let Some(c) = resolve_pptx_color(&e, theme) {
                            cell.bg_color = Some(c);
                        }
                    }
                }
            }
            Ok(Event::End(e)) => match local_name(e.name().as_ref()) {
                b"tbl" => break,
                b"solidFill" => in_solid_fill = false,
                b"tcPr" => in_tcpr = false,
                b"tc" => {
                    if let Some(c) = cur_cell.take() {
                        cur_row.push(c);
                    }
                }
                b"tr" => {
                    if !cur_row.is_empty() {
                        rows.push(std::mem::take(&mut cur_row));
                    }
                }
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    rows
}

fn parse_pptx_slide_notes(xml: &str) -> Option<String> {
    let mut reader = Reader::from_str(xml);
    let mut buf = Vec::new();
    let mut in_body_sp = false;
    let mut in_t = false;
    let mut lines: Vec<String> = Vec::new();
    let mut cur_line = String::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => match local_name(e.name().as_ref()) {
                b"t" if in_body_sp => in_t = true,
                _ => {}
            },
            Ok(Event::Empty(e)) => {
                if local_name(e.name().as_ref()) == b"ph" {
                    if attr_val(&e, b"type").as_deref() == Some("body") {
                        in_body_sp = true;
                    }
                }
            }
            Ok(Event::Text(e)) if in_t => {
                if let Ok(txt) = e.unescape() {
                    cur_line.push_str(&txt);
                }
            }
            Ok(Event::End(e)) => match local_name(e.name().as_ref()) {
                b"t" => in_t = false,
                b"p" if in_body_sp => {
                    let trimmed = cur_line.trim().to_string();
                    if !trimmed.is_empty() {
                        lines.push(trimmed);
                    }
                    cur_line.clear();
                }
                b"sp" => in_body_sp = false,
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    if lines.is_empty() {
        None
    } else {
        Some(lines.join("\n"))
    }
}

fn parse_pptx_slide(
    index: usize,
    slide_path: &str,
    rel_id: &str,
    xml: &str,
    slide_dir: &str,
    rels: &HashMap<String, (String, bool)>,
    theme: &HashMap<String, String>,
    slide_w: f64,
    slide_h: f64,
    archive: &mut ZipArchive<File>,
) -> PptxSlide {
    let mut reader = Reader::from_str(xml);
    let mut buf = Vec::new();
    let mut bg_color: Option<String> = None;
    let mut bg_image_url: Option<String> = None;
    let mut elements: Vec<PptxElement> = Vec::new();
    let mut group_stack: Vec<GroupTransform> = Vec::new();
    let mut para_seq: usize = 0;

    // State for bg
    let mut in_bg = false;
    let mut in_bg_solid = false;

    // State for active shape / pic / graphicFrame
    enum ActiveItem {
        None,
        Shape {
            rect: RectEmu,
            rot: f64,
            fill: Option<String>,
            border: Option<String>,
            rounded: bool,
            placeholder: Option<String>,
            paragraphs: Vec<PptxParagraph>,
        },
        Pic {
            rect: RectEmu,
            rot: f64,
            rid: Option<String>,
        },
        Frame {
            rect: RectEmu,
            rows: Option<Vec<Vec<PptxTableCell>>>,
        },
    }

    let mut active = ActiveItem::None;
    let mut in_sppr = false;
    let mut in_ln = false;
    let mut in_solid_fill = false;
    let mut in_grp_sppr = false;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let name = local_name(e.name().as_ref()).to_vec();
                match name.as_slice() {
                    b"bg" => in_bg = true,
                    b"solidFill" if in_bg => in_bg_solid = true,
                    b"srgbClr" | b"schemeClr" if in_bg && in_bg_solid => {
                        if let Some(c) = resolve_pptx_color(&e, theme) {
                            bg_color = Some(c);
                        }
                    }
                    b"blip" if in_bg => {
                        if let Some(rid) = attr_val(&e, b"embed") {
                            if let Some((target, false)) = rels.get(&rid) {
                                let zp = normalize_zip_path(slide_dir, target);
                                bg_image_url = read_zip_image_data_url(archive, &zp);
                            }
                        }
                    }
                    b"grpSp" => {
                        group_stack.push(GroupTransform {
                            off_x: 0.0,
                            off_y: 0.0,
                            ext_w: 0.0,
                            ext_h: 0.0,
                            ch_off_x: 0.0,
                            ch_off_y: 0.0,
                            ch_ext_w: 0.0,
                            ch_ext_h: 0.0,
                        });
                    }
                    b"grpSpPr" => in_grp_sppr = true,
                    b"sp" => {
                        active = ActiveItem::Shape {
                            rect: RectEmu { x: 0.0, y: 0.0, w: 0.0, h: 0.0 },
                            rot: 0.0,
                            fill: None,
                            border: None,
                            rounded: false,
                            placeholder: None,
                            paragraphs: Vec::new(),
                        };
                    }
                    b"pic" => {
                        active = ActiveItem::Pic {
                            rect: RectEmu { x: 0.0, y: 0.0, w: 0.0, h: 0.0 },
                            rot: 0.0,
                            rid: None,
                        };
                    }
                    b"graphicFrame" => {
                        active = ActiveItem::Frame {
                            rect: RectEmu { x: 0.0, y: 0.0, w: 0.0, h: 0.0 },
                            rows: None,
                        };
                    }
                    b"spPr" => in_sppr = true,
                    b"ln" if in_sppr => in_ln = true,
                    b"solidFill" if in_sppr => in_solid_fill = true,
                    b"xfrm" => {
                        if let Some(rot) = attr_val(&e, b"rot").and_then(|s| s.parse::<f64>().ok()) {
                            let deg = rot / 60000.0;
                            match &mut active {
                                ActiveItem::Shape { rot: r, .. } => *r = deg,
                                ActiveItem::Pic { rot: r, .. } => *r = deg,
                                _ => {}
                            }
                        }
                    }
                    b"prstGeom" if in_sppr => {
                        if let ActiveItem::Shape { rounded, .. } = &mut active {
                            if let Some(prst) = attr_val(&e, b"prst") {
                                if prst.contains("round") || prst == "ellipse" {
                                    *rounded = true;
                                }
                            }
                        }
                    }
                    b"srgbClr" | b"schemeClr" if in_sppr && in_solid_fill => {
                        if let ActiveItem::Shape { fill, border, .. } = &mut active {
                            if let Some(c) = resolve_pptx_color(&e, theme) {
                                if in_ln {
                                    *border = Some(c);
                                } else {
                                    *fill = Some(c);
                                }
                            }
                        }
                    }
                    b"blip" => {
                        if let ActiveItem::Pic { rid, .. } = &mut active {
                            if let Some(r) = attr_val(&e, b"embed") {
                                *rid = Some(r);
                            }
                        }
                    }
                    b"txBody" => {
                        if let ActiveItem::Shape {
                            paragraphs,
                            placeholder,
                            ..
                        } = &mut active
                        {
                            *paragraphs = parse_pptx_txbody(
                                &mut reader,
                                b"txBody",
                                theme,
                                placeholder.as_deref(),
                                &mut para_seq,
                            );
                        }
                    }
                    b"tbl" => {
                        if let ActiveItem::Frame { rows, .. } = &mut active {
                            *rows = Some(parse_pptx_table(&mut reader, theme, &mut para_seq));
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Empty(e)) => {
                let name = local_name(e.name().as_ref()).to_vec();
                if in_bg && in_bg_solid && matches!(name.as_slice(), b"srgbClr" | b"schemeClr") {
                    if let Some(c) = resolve_pptx_color(&e, theme) {
                        bg_color = Some(c);
                    }
                } else if in_bg && name.as_slice() == b"blip" {
                    if let Some(rid) = attr_val(&e, b"embed") {
                        if let Some((target, false)) = rels.get(&rid) {
                            let zp = normalize_zip_path(slide_dir, target);
                            bg_image_url = read_zip_image_data_url(archive, &zp);
                        }
                    }
                } else if in_grp_sppr {
                    if let Some(last) = group_stack.last_mut() {
                        match name.as_slice() {
                            b"off" => {
                                last.off_x = attr_val(&e, b"x").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                                last.off_y = attr_val(&e, b"y").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                            }
                            b"ext" => {
                                last.ext_w = attr_val(&e, b"cx").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                                last.ext_h = attr_val(&e, b"cy").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                            }
                            b"chOff" => {
                                last.ch_off_x = attr_val(&e, b"x").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                                last.ch_off_y = attr_val(&e, b"y").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                            }
                            b"chExt" => {
                                last.ch_ext_w = attr_val(&e, b"cx").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                                last.ch_ext_h = attr_val(&e, b"cy").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                            }
                            _ => {}
                        }
                    }
                } else {
                    match name.as_slice() {
                        b"ph" => {
                            if let ActiveItem::Shape { placeholder, .. } = &mut active {
                                *placeholder = Some(
                                    attr_val(&e, b"type").unwrap_or_else(|| "body".to_string()),
                                );
                            }
                        }
                        b"off" => {
                            let x = attr_val(&e, b"x").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                            let y = attr_val(&e, b"y").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                            match &mut active {
                                ActiveItem::Shape { rect, .. }
                                | ActiveItem::Pic { rect, .. }
                                | ActiveItem::Frame { rect, .. } => {
                                    rect.x = x;
                                    rect.y = y;
                                }
                                ActiveItem::None => {}
                            }
                        }
                        b"ext" => {
                            let w = attr_val(&e, b"cx").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                            let h = attr_val(&e, b"cy").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                            match &mut active {
                                ActiveItem::Shape { rect, .. }
                                | ActiveItem::Pic { rect, .. }
                                | ActiveItem::Frame { rect, .. } => {
                                    rect.w = w;
                                    rect.h = h;
                                }
                                ActiveItem::None => {}
                            }
                        }
                        b"prstGeom" if in_sppr => {
                            if let ActiveItem::Shape { rounded, .. } = &mut active {
                                if let Some(prst) = attr_val(&e, b"prst") {
                                    if prst.contains("round") || prst == "ellipse" {
                                        *rounded = true;
                                    }
                                }
                            }
                        }
                        b"srgbClr" | b"schemeClr" if in_sppr && in_solid_fill => {
                            if let ActiveItem::Shape { fill, border, .. } = &mut active {
                                if let Some(c) = resolve_pptx_color(&e, theme) {
                                    if in_ln {
                                        *border = Some(c);
                                    } else {
                                        *fill = Some(c);
                                    }
                                }
                            }
                        }
                        b"blip" => {
                            if let ActiveItem::Pic { rid, .. } = &mut active {
                                if let Some(r) = attr_val(&e, b"embed") {
                                    *rid = Some(r);
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
            Ok(Event::End(e)) => {
                let name = local_name(e.name().as_ref()).to_vec();
                match name.as_slice() {
                    b"bg" => {
                        in_bg = false;
                        in_bg_solid = false;
                    }
                    b"solidFill" => {
                        in_bg_solid = false;
                        in_solid_fill = false;
                    }
                    b"ln" => in_ln = false,
                    b"spPr" => in_sppr = false,
                    b"grpSpPr" => in_grp_sppr = false,
                    b"grpSp" => {
                        group_stack.pop();
                    }
                    b"sp" => {
                        if let ActiveItem::Shape {
                            mut rect,
                            rot,
                            fill,
                            border,
                            rounded,
                            placeholder,
                            paragraphs,
                        } = std::mem::replace(&mut active, ActiveItem::None)
                        {
                            // Smart fallback box for layout-inherited title/body placeholders without explicit xfrm
                            if rect.w <= 0.0 || rect.h <= 0.0 {
                                if !paragraphs.is_empty() {
                                    rect = match placeholder.as_deref() {
                                        Some("ctrTitle") => RectEmu {
                                            x: slide_w * 0.08,
                                            y: slide_h * 0.28,
                                            w: slide_w * 0.84,
                                            h: slide_h * 0.22,
                                        },
                                        Some("title") => RectEmu {
                                            x: slide_w * 0.06,
                                            y: slide_h * 0.05,
                                            w: slide_w * 0.88,
                                            h: slide_h * 0.14,
                                        },
                                        Some("subTitle") => RectEmu {
                                            x: slide_w * 0.12,
                                            y: slide_h * 0.54,
                                            w: slide_w * 0.76,
                                            h: slide_h * 0.18,
                                        },
                                        _ => RectEmu {
                                            x: slide_w * 0.06,
                                            y: slide_h * 0.22,
                                            w: slide_w * 0.88,
                                            h: slide_h * 0.68,
                                        },
                                    };
                                }
                            } else {
                                rect = apply_group_stack(rect, &group_stack);
                            }

                            let has_visual = !paragraphs.is_empty() || fill.is_some() || border.is_some();
                            if has_visual && rect.w > 0.0 && rect.h > 0.0 {
                                let kind = if paragraphs.is_empty() { "shape" } else { "text" };
                                elements.push(PptxElement {
                                    kind: kind.to_string(),
                                    x_pct: (rect.x / slide_w) * 100.0,
                                    y_pct: (rect.y / slide_h) * 100.0,
                                    w_pct: (rect.w / slide_w) * 100.0,
                                    h_pct: (rect.h / slide_h) * 100.0,
                                    rotation_deg: rot,
                                    fill_color: fill,
                                    border_color: border,
                                    rounded,
                                    placeholder,
                                    paragraphs,
                                    image_data_url: None,
                                    table_rows: None,
                                });
                            }
                        }
                    }
                    b"pic" => {
                        if let ActiveItem::Pic { rect, rot, rid } =
                            std::mem::replace(&mut active, ActiveItem::None)
                        {
                            let r = apply_group_stack(rect, &group_stack);
                            if r.w > 0.0 && r.h > 0.0 {
                                if let Some(id) = rid {
                                    if let Some((target, false)) = rels.get(&id) {
                                        let zp = normalize_zip_path(slide_dir, target);
                                        if let Some(url) = read_zip_image_data_url(archive, &zp) {
                                            elements.push(PptxElement {
                                                kind: "image".to_string(),
                                                x_pct: (r.x / slide_w) * 100.0,
                                                y_pct: (r.y / slide_h) * 100.0,
                                                w_pct: (r.w / slide_w) * 100.0,
                                                h_pct: (r.h / slide_h) * 100.0,
                                                rotation_deg: rot,
                                                fill_color: None,
                                                border_color: None,
                                                rounded: false,
                                                placeholder: None,
                                                paragraphs: Vec::new(),
                                                image_data_url: Some(url),
                                                table_rows: None,
                                            });
                                        }
                                    }
                                }
                            }
                        }
                    }
                    b"graphicFrame" => {
                        if let ActiveItem::Frame { rect, rows } =
                            std::mem::replace(&mut active, ActiveItem::None)
                        {
                            if let Some(tbl_rows) = rows {
                                if !tbl_rows.is_empty() {
                                    let r = apply_group_stack(rect, &group_stack);
                                    if r.w > 0.0 && r.h > 0.0 {
                                        elements.push(PptxElement {
                                            kind: "table".to_string(),
                                            x_pct: (r.x / slide_w) * 100.0,
                                            y_pct: (r.y / slide_h) * 100.0,
                                            w_pct: (r.w / slide_w) * 100.0,
                                            h_pct: (r.h / slide_h) * 100.0,
                                            rotation_deg: 0.0,
                                            fill_color: None,
                                            border_color: None,
                                            rounded: false,
                                            placeholder: None,
                                            paragraphs: Vec::new(),
                                            image_data_url: None,
                                            table_rows: Some(tbl_rows),
                                        });
                                    }
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    // Derive slide title from title placeholder or first non-empty text box
    let title = elements
        .iter()
        .find(|el| matches!(el.placeholder.as_deref(), Some("title") | Some("ctrTitle")))
        .or_else(|| elements.iter().find(|el| !el.paragraphs.is_empty()))
        .map(|el| {
            el.paragraphs
                .first()
                .map(|p| {
                    p.runs
                        .iter()
                        .map(|r| r.text.as_str())
                        .collect::<Vec<_>>()
                        .join("")
                        .trim()
                        .to_string()
                })
                .unwrap_or_default()
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("第 {} 页", index));

    // Look for speaker notes via slide .rels
    let mut notes: Option<String> = None;
    let mut notes_path: Option<String> = None;
    for (target, is_ext) in rels.values() {
        if !*is_ext && target.to_lowercase().contains("notesslide") {
            let zp = normalize_zip_path(slide_dir, target);
            if let Some(actual_zp) = find_zip_entry_name(archive, &zp) {
                notes_path = Some(actual_zp.clone());
                if let Some(nxml) = read_zip_string(archive, &actual_zp) {
                    notes = parse_pptx_slide_notes(&nxml);
                }
                break;
            }
        }
    }

    PptxSlide {
        index,
        slide_path: slide_path.to_string(),
        rel_id: rel_id.to_string(),
        notes_path,
        title,
        bg_color,
        bg_image_url,
        elements,
        notes,
    }
}

#[tauri::command]
pub fn read_pptx_presentation(path: String) -> Result<PptxPresentation, String> {
    let file = File::open(&path).map_err(|e| format!("无法打开 PPT 文件: {}", e))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|_| "该文件不是有效的 .pptx 格式（老旧二进制 .ppt 请使用系统程序打开）".to_string())?;

    let pres_xml = read_zip_string(&mut archive, "ppt/presentation.xml")
        .ok_or_else(|| "PPT 文件缺少 ppt/presentation.xml 核心结构".to_string())?;
    let pres_rels = read_zip_string(&mut archive, "ppt/_rels/presentation.xml.rels")
        .map(|s| parse_rels(&s))
        .unwrap_or_default();
    let theme = read_zip_string(&mut archive, "ppt/theme/theme1.xml")
        .map(|s| parse_pptx_theme_colors(&s))
        .unwrap_or_default();

    // Parse slide size & ordered slide rIds from presentation.xml
    let mut slide_w = 12_192_000.0_f64; // 16:9 default (960pt x 540pt)
    let mut slide_h = 6_858_000.0_f64;
    let mut slide_rids: Vec<String> = Vec::new();
    let mut reader = Reader::from_str(&pres_xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) => match local_name(e.name().as_ref()) {
                b"sldSz" => {
                    if let (Some(cx), Some(cy)) = (
                        attr_val(&e, b"cx").and_then(|s| s.parse::<f64>().ok()),
                        attr_val(&e, b"cy").and_then(|s| s.parse::<f64>().ok()),
                    ) {
                        if cx > 0.0 && cy > 0.0 {
                            slide_w = cx;
                            slide_h = cy;
                        }
                    }
                }
                b"sldId" => {
                    if let Some(rid) = attr_rel_id(&e) {
                        slide_rids.push(rid);
                    }
                }
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    let mut slide_entries: Vec<(String, String)> = Vec::new();
    for rid in slide_rids {
        if let Some((target, false)) = pres_rels.get(&rid) {
            let normalized = normalize_zip_path("ppt", target);
            let actual = find_zip_entry_name(&archive, &normalized).unwrap_or(normalized);
            slide_entries.push((rid, actual));
        }
    }

    // Fallback: enumerate ppt/slides/slide*.xml naturally
    if slide_entries.is_empty() {
        let mut discovered: Vec<(usize, String)> = Vec::new();
        for i in 0..archive.len() {
            if let Some(name) = archive.name_for_index(i) {
                let low = name.to_lowercase();
                if low.starts_with("ppt/slides/slide") && low.ends_with(".xml") {
                    let num = low
                        .trim_start_matches("ppt/slides/slide")
                        .trim_end_matches(".xml")
                        .parse::<usize>()
                        .unwrap_or(9999);
                    discovered.push((num, name.to_string()));
                }
            }
        }
        discovered.sort_by_key(|(n, _)| *n);
        slide_entries = discovered
            .into_iter()
            .map(|(_, p)| (String::new(), p))
            .collect();
    }

    let mut slides = Vec::with_capacity(slide_entries.len());
    for (idx, (rid, spath)) in slide_entries.iter().enumerate() {
        let Some(sxml) = read_zip_string(&mut archive, spath) else {
            continue;
        };
        let parent_dir = Path::new(spath)
            .parent()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|| "ppt/slides".to_string());
        let file_name = Path::new(spath)
            .file_name()
            .map(|f| f.to_string_lossy().to_string())
            .unwrap_or_default();
        let rels_path = format!("{}/_rels/{}.rels", parent_dir, file_name);
        let rels = read_zip_string(&mut archive, &rels_path)
            .map(|s| parse_rels(&s))
            .unwrap_or_default();

        slides.push(parse_pptx_slide(
            idx + 1,
            spath,
            rid,
            &sxml,
            &parent_dir,
            &rels,
            &theme,
            slide_w,
            slide_h,
            &mut archive,
        ));
    }

    let width_pt = slide_w / 12700.0;
    let height_pt = slide_h / 12700.0;
    let title = Path::new(&path)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "演示文稿".to_string());

    Ok(PptxPresentation {
        title,
        width_pt,
        height_pt,
        aspect_ratio: slide_w / slide_h,
        slides,
    })
}

// ==================== L1 Lossless Editing (DOCX & PPTX) ====================

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocxParagraphEdit {
    pub para_idx: usize,
    pub new_text: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxTextEdit {
    pub slide_path: String,
    pub para_idx: usize,
    pub new_text: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxNotesEdit {
    pub notes_path: String,
    pub new_notes: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PptxSaveRequest {
    pub ordered_rel_ids: Option<Vec<String>>,
    pub text_edits: Vec<PptxTextEdit>,
    pub notes_edits: Vec<PptxNotesEdit>,
}

fn ensure_xml_space_preserve<'a>(e: &BytesStart<'a>) -> BytesStart<'static> {
    let tag_name = String::from_utf8_lossy(e.name().as_ref()).into_owned();
    let mut owned = BytesStart::new(tag_name);
    let mut has_space = false;
    for attr in e.attributes().flatten() {
        let k = String::from_utf8_lossy(attr.key.as_ref()).into_owned();
        if k == "xml:space" {
            has_space = true;
            owned.push_attribute(("xml:space", "preserve"));
        } else if let Ok(v) = attr.unescape_value() {
            owned.push_attribute((k.as_str(), v.as_ref()));
        }
    }
    if !has_space {
        owned.push_attribute(("xml:space", "preserve"));
    }
    owned
}

/// Losslessly patch targeted `<w:p>` paragraphs inside `word/document.xml`.
/// Every untouched paragraph, style, font (`<w:rPr>`), image, drawing, table border,
/// header/footer, and XML namespace is preserved verbatim.
fn patch_docx_document_xml(
    xml: &str,
    edits: &HashMap<usize, String>,
) -> Result<Vec<u8>, String> {
    let mut reader = Reader::from_str(xml);
    let mut writer = Writer::new(Cursor::new(Vec::with_capacity(xml.len() + 256)));
    let mut buf = Vec::new();

    let mut in_body = false;
    let mut tbl_depth = 0usize;
    let mut para_seq = 0usize;

    // Active paragraph tracking (p_depth == 0 means top-level/cell paragraph itself)
    let mut in_para = false;
    let mut p_depth = 0usize;
    let mut active_edit: Option<String> = None;
    let mut ignored_depth = 0usize;
    let mut in_t = false;
    let mut wrote_text = false;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if !in_body {
                    if ln.as_slice() == b"body" {
                        in_body = true;
                    }
                    writer
                        .write_event(Event::Start(e.into_owned()))
                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                    buf.clear();
                    continue;
                }

                if ln.as_slice() == b"tbl" {
                    tbl_depth += 1;
                    writer
                        .write_event(Event::Start(e.into_owned()))
                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                    buf.clear();
                    continue;
                }

                if !in_para && ln.as_slice() == b"p" && tbl_depth <= 1 {
                    let cur_idx = para_seq;
                    para_seq += 1;
                    in_para = true;
                    p_depth = 0;
                    ignored_depth = 0;
                    in_t = false;
                    wrote_text = false;
                    active_edit = edits.get(&cur_idx).cloned();
                    writer
                        .write_event(Event::Start(e.into_owned()))
                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                    buf.clear();
                    continue;
                }

                if in_para {
                    if ln.as_slice() == b"p" {
                        p_depth += 1;
                        writer
                            .write_event(Event::Start(e.into_owned()))
                            .map_err(|err| format!("写入 XML 失败: {}", err))?;
                        buf.clear();
                        continue;
                    }
                    if matches!(
                        ln.as_slice(),
                        b"del" | b"instrText" | b"fldSimple" | b"fallback" | b"Fallback" | b"txbxContent"
                    ) {
                        ignored_depth += 1;
                        writer
                            .write_event(Event::Start(e.into_owned()))
                            .map_err(|err| format!("写入 XML 失败: {}", err))?;
                        buf.clear();
                        continue;
                    }

                    if p_depth == 0 && ignored_depth == 0 && ln.as_slice() == b"t" {
                        if let Some(ref replacement) = active_edit {
                            in_t = true;
                            if !wrote_text {
                                let t_tag = ensure_xml_space_preserve(&e);
                                let t_name = String::from_utf8_lossy(e.name().as_ref()).into_owned();
                                let normalized = replacement.replace("\r\n", "\n");
                                let lines: Vec<&str> = normalized.split('\n').collect();
                                writer
                                    .write_event(Event::Start(t_tag.clone()))
                                    .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                if let Some(first) = lines.first() {
                                    writer
                                        .write_event(Event::Text(BytesText::new(first)))
                                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                }
                                for line in lines.iter().skip(1) {
                                    writer
                                        .write_event(Event::End(BytesEnd::new(&t_name)))
                                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                    writer
                                        .write_event(Event::Empty(BytesStart::new("w:br")))
                                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                    writer
                                        .write_event(Event::Start(t_tag.clone()))
                                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                    writer
                                        .write_event(Event::Text(BytesText::new(line)))
                                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                }
                                wrote_text = true;
                            } else {
                                writer
                                    .write_event(Event::Start(e.into_owned()))
                                    .map_err(|err| format!("写入 XML 失败: {}", err))?;
                            }
                            buf.clear();
                            continue;
                        }
                    }
                }

                writer
                    .write_event(Event::Start(e.into_owned()))
                    .map_err(|err| format!("写入 XML 失败: {}", err))?;
            }
            Ok(Event::Empty(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if in_para && p_depth == 0 && ignored_depth == 0 && ln.as_slice() == b"t" {
                    if let Some(ref replacement) = active_edit {
                        if !wrote_text && !replacement.is_empty() {
                            let t_tag = ensure_xml_space_preserve(&e);
                            let t_name = String::from_utf8_lossy(e.name().as_ref()).into_owned();
                            writer
                                .write_event(Event::Start(t_tag))
                                .map_err(|err| format!("写入 XML 失败: {}", err))?;
                            writer
                                .write_event(Event::Text(BytesText::new(replacement)))
                                .map_err(|err| format!("写入 XML 失败: {}", err))?;
                            writer
                                .write_event(Event::End(BytesEnd::new(&t_name)))
                                .map_err(|err| format!("写入 XML 失败: {}", err))?;
                            wrote_text = true;
                            buf.clear();
                            continue;
                        }
                    }
                }
                writer
                    .write_event(Event::Empty(e.into_owned()))
                    .map_err(|err| format!("写入 XML 失败: {}", err))?;
            }
            Ok(Event::Text(e)) => {
                if in_para && p_depth == 0 && ignored_depth == 0 && in_t && active_edit.is_some() {
                    // Skip original text nodes; replacement was already written into first <w:t>
                } else {
                    writer
                        .write_event(Event::Text(e.into_owned()))
                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                }
            }
            Ok(Event::End(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if in_para {
                    if ln.as_slice() == b"p" {
                        if p_depth == 0 {
                            if let Some(ref replacement) = active_edit {
                                if !wrote_text && !replacement.is_empty() {
                                    writer
                                        .write_event(Event::Start(BytesStart::new("w:r")))
                                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                    let mut t_start = BytesStart::new("w:t");
                                    t_start.push_attribute(("xml:space", "preserve"));
                                    writer
                                        .write_event(Event::Start(t_start))
                                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                    writer
                                        .write_event(Event::Text(BytesText::new(replacement)))
                                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                    writer
                                        .write_event(Event::End(BytesEnd::new("w:t")))
                                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                    writer
                                        .write_event(Event::End(BytesEnd::new("w:r")))
                                        .map_err(|err| format!("写入 XML 失败: {}", err))?;
                                }
                            }
                            in_para = false;
                            active_edit = None;
                            in_t = false;
                            wrote_text = false;
                        } else {
                            p_depth -= 1;
                        }
                    } else if matches!(
                        ln.as_slice(),
                        b"del" | b"instrText" | b"fldSimple" | b"fallback" | b"Fallback" | b"txbxContent"
                    ) {
                        ignored_depth = ignored_depth.saturating_sub(1);
                    } else if ln.as_slice() == b"t" && p_depth == 0 && ignored_depth == 0 {
                        in_t = false;
                    }
                } else if ln.as_slice() == b"tbl" {
                    tbl_depth = tbl_depth.saturating_sub(1);
                } else if ln.as_slice() == b"body" {
                    in_body = false;
                }

                writer
                    .write_event(Event::End(e.into_owned()))
                    .map_err(|err| format!("写入 XML 失败: {}", err))?;
            }
            Ok(Event::Eof) => break,
            Ok(ev) => {
                writer
                    .write_event(ev.into_owned())
                    .map_err(|err| format!("写入 XML 失败: {}", err))?;
            }
            Err(err) => return Err(format!("解析 Word XML 失败: {}", err)),
        }
        buf.clear();
    }

    Ok(writer.into_inner().into_inner())
}

/// Losslessly patch targeted `<a:p>` paragraphs inside a single `ppt/slides/slideN.xml`.
fn patch_pptx_slide_xml(
    xml: &str,
    edits: &HashMap<usize, String>,
) -> Result<Vec<u8>, String> {
    let mut reader = Reader::from_str(xml);
    let mut writer = Writer::new(Cursor::new(Vec::with_capacity(xml.len() + 256)));
    let mut buf = Vec::new();

    let mut txbody_depth = 0usize;
    let mut para_seq = 0usize;

    let mut in_para = false;
    let mut active_edit: Option<String> = None;
    let mut in_t = false;
    let mut wrote_text = false;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if ln.as_slice() == b"txBody" {
                    txbody_depth += 1;
                    writer
                        .write_event(Event::Start(e.into_owned()))
                        .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                    buf.clear();
                    continue;
                }

                if txbody_depth > 0 && !in_para && ln.as_slice() == b"p" {
                    let cur_idx = para_seq;
                    para_seq += 1;
                    in_para = true;
                    in_t = false;
                    wrote_text = false;
                    active_edit = edits.get(&cur_idx).cloned();
                    writer
                        .write_event(Event::Start(e.into_owned()))
                        .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                    buf.clear();
                    continue;
                }

                if in_para && ln.as_slice() == b"t" {
                    if let Some(ref replacement) = active_edit {
                        in_t = true;
                        let t_name = String::from_utf8_lossy(e.name().as_ref()).into_owned();
                        writer
                            .write_event(Event::Start(e.into_owned()))
                            .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                        if !wrote_text {
                            let normalized = replacement.replace("\r\n", "\n");
                            let lines: Vec<&str> = normalized.split('\n').collect();
                            if let Some(first) = lines.first() {
                                writer
                                    .write_event(Event::Text(BytesText::new(first)))
                                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                            }
                            for line in lines.iter().skip(1) {
                                writer
                                    .write_event(Event::End(BytesEnd::new(&t_name)))
                                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                                writer
                                    .write_event(Event::End(BytesEnd::new("a:r")))
                                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                                writer
                                    .write_event(Event::Empty(BytesStart::new("a:br")))
                                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                                writer
                                    .write_event(Event::Start(BytesStart::new("a:r")))
                                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                                writer
                                    .write_event(Event::Start(BytesStart::new(&t_name)))
                                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                                writer
                                    .write_event(Event::Text(BytesText::new(line)))
                                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                            }
                            wrote_text = true;
                        }
                        buf.clear();
                        continue;
                    }
                }

                writer
                    .write_event(Event::Start(e.into_owned()))
                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
            }
            Ok(Event::Empty(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if in_para && ln.as_slice() == b"t" {
                    if let Some(ref replacement) = active_edit {
                        if !wrote_text && !replacement.is_empty() {
                            let t_name = String::from_utf8_lossy(e.name().as_ref()).into_owned();
                            writer
                                .write_event(Event::Start(BytesStart::new(&t_name)))
                                .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                            writer
                                .write_event(Event::Text(BytesText::new(replacement)))
                                .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                            writer
                                .write_event(Event::End(BytesEnd::new(&t_name)))
                                .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                            wrote_text = true;
                            buf.clear();
                            continue;
                        }
                    }
                }
                writer
                    .write_event(Event::Empty(e.into_owned()))
                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
            }
            Ok(Event::Text(e)) => {
                if in_para && in_t && active_edit.is_some() {
                    // Already wrote replacement text into the first <a:t>
                } else {
                    writer
                        .write_event(Event::Text(e.into_owned()))
                        .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                }
            }
            Ok(Event::End(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if in_para && ln.as_slice() == b"t" {
                    in_t = false;
                } else if in_para && ln.as_slice() == b"p" {
                    if let Some(ref replacement) = active_edit {
                        if !wrote_text && !replacement.is_empty() {
                            writer
                                .write_event(Event::Start(BytesStart::new("a:r")))
                                .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                            writer
                                .write_event(Event::Start(BytesStart::new("a:t")))
                                .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                            writer
                                .write_event(Event::Text(BytesText::new(replacement)))
                                .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                            writer
                                .write_event(Event::End(BytesEnd::new("a:t")))
                                .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                            writer
                                .write_event(Event::End(BytesEnd::new("a:r")))
                                .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
                        }
                    }
                    in_para = false;
                    active_edit = None;
                    in_t = false;
                    wrote_text = false;
                } else if ln.as_slice() == b"txBody" {
                    txbody_depth = txbody_depth.saturating_sub(1);
                }
                writer
                    .write_event(Event::End(e.into_owned()))
                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
            }
            Ok(Event::Eof) => break,
            Ok(ev) => {
                writer
                    .write_event(ev.into_owned())
                    .map_err(|err| format!("写入 PPT XML 失败: {}", err))?;
            }
            Err(err) => return Err(format!("解析 PPT XML 失败: {}", err)),
        }
        buf.clear();
    }

    Ok(writer.into_inner().into_inner())
}

/// Losslessly patch speaker notes text inside `ppt/notesSlides/notesSlideN.xml`.
fn patch_pptx_notes_xml(xml: &str, new_notes: &str) -> Result<Vec<u8>, String> {
    let mut reader = Reader::from_str(xml);
    let mut writer = Writer::new(Cursor::new(Vec::with_capacity(xml.len() + 256)));
    let mut buf = Vec::new();

    let mut in_body_sp = false;
    let mut in_txbody = false;
    let mut skip_p_depth = 0usize;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if in_body_sp && in_txbody {
                    if ln.as_slice() == b"p" {
                        skip_p_depth += 1;
                        buf.clear();
                        continue;
                    }
                    if skip_p_depth > 0 {
                        buf.clear();
                        continue;
                    }
                }
                if in_body_sp && ln.as_slice() == b"txBody" {
                    in_txbody = true;
                }
                writer
                    .write_event(Event::Start(e.into_owned()))
                    .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
            }
            Ok(Event::Empty(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if ln.as_slice() == b"ph" && attr_val(&e, b"type").as_deref() == Some("body") {
                    in_body_sp = true;
                }
                if in_body_sp && in_txbody && skip_p_depth > 0 {
                    buf.clear();
                    continue;
                }
                writer
                    .write_event(Event::Empty(e.into_owned()))
                    .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
            }
            Ok(Event::Text(e)) => {
                if !(in_body_sp && in_txbody && skip_p_depth > 0) {
                    writer
                        .write_event(Event::Text(e.into_owned()))
                        .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
                }
            }
            Ok(Event::End(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if in_body_sp && in_txbody {
                    if ln.as_slice() == b"p" {
                        skip_p_depth = skip_p_depth.saturating_sub(1);
                        buf.clear();
                        continue;
                    }
                    if skip_p_depth > 0 {
                        buf.clear();
                        continue;
                    }
                    if ln.as_slice() == b"txBody" {
                        // Emit clean paragraphs for the updated notes right before </p:txBody>
                        let normalized = new_notes.replace("\r\n", "\n");
                        let lines: Vec<&str> = normalized.split('\n').collect();
                        for line in lines {
                            writer
                                .write_event(Event::Start(BytesStart::new("a:p")))
                                .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
                            if !line.is_empty() {
                                writer
                                    .write_event(Event::Start(BytesStart::new("a:r")))
                                    .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
                                writer
                                    .write_event(Event::Start(BytesStart::new("a:t")))
                                    .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
                                writer
                                    .write_event(Event::Text(BytesText::new(line)))
                                    .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
                                writer
                                    .write_event(Event::End(BytesEnd::new("a:t")))
                                    .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
                                writer
                                    .write_event(Event::End(BytesEnd::new("a:r")))
                                    .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
                            } else {
                                writer
                                    .write_event(Event::Empty(BytesStart::new("a:endParaRPr")))
                                    .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
                            }
                            writer
                                .write_event(Event::End(BytesEnd::new("a:p")))
                                .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
                        }
                        in_txbody = false;
                    }
                }
                if ln.as_slice() == b"sp" {
                    in_body_sp = false;
                }
                writer
                    .write_event(Event::End(e.into_owned()))
                    .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
            }
            Ok(Event::Eof) => break,
            Ok(ev) => {
                if !(in_body_sp && in_txbody && skip_p_depth > 0) {
                    writer
                        .write_event(ev.into_owned())
                        .map_err(|err| format!("写入备注 XML 失败: {}", err))?;
                }
            }
            Err(err) => return Err(format!("解析备注 XML 失败: {}", err)),
        }
        buf.clear();
    }

    Ok(writer.into_inner().into_inner())
}

/// Losslessly reorder or delete slides in `ppt/presentation.xml` by rewriting `<p:sldIdLst>`.
fn patch_pptx_presentation_xml(
    xml: &str,
    ordered_rel_ids: &[String],
) -> Result<Vec<u8>, String> {
    let mut reader = Reader::from_str(xml);
    let mut writer = Writer::new(Cursor::new(Vec::with_capacity(xml.len() + 128)));
    let mut buf = Vec::new();

    let mut in_list = false;
    let mut captured: HashMap<String, Vec<Event<'static>>> = HashMap::new();
    let mut cur_rid: Option<String> = None;
    let mut cur_events: Vec<Event<'static>> = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if ln.as_slice() == b"sldIdLst" {
                    in_list = true;
                    writer
                        .write_event(Event::Start(e.into_owned()))
                        .map_err(|err| format!("写入 presentation.xml 失败: {}", err))?;
                } else if in_list && ln.as_slice() == b"sldId" {
                    cur_rid = attr_rel_id(&e);
                    cur_events = vec![Event::Start(e.into_owned())];
                } else if in_list && cur_rid.is_some() {
                    cur_events.push(Event::Start(e.into_owned()));
                } else {
                    writer
                        .write_event(Event::Start(e.into_owned()))
                        .map_err(|err| format!("写入 presentation.xml 失败: {}", err))?;
                }
            }
            Ok(Event::Empty(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if in_list && ln.as_slice() == b"sldId" {
                    if let Some(rid) = attr_rel_id(&e) {
                        captured.insert(rid, vec![Event::Empty(e.into_owned())]);
                    }
                } else if in_list && cur_rid.is_some() {
                    cur_events.push(Event::Empty(e.into_owned()));
                } else {
                    writer
                        .write_event(Event::Empty(e.into_owned()))
                        .map_err(|err| format!("写入 presentation.xml 失败: {}", err))?;
                }
            }
            Ok(Event::End(e)) => {
                let ln = local_name(e.name().as_ref()).to_vec();
                if in_list && ln.as_slice() == b"sldId" {
                    if let Some(rid) = cur_rid.take() {
                        cur_events.push(Event::End(e.into_owned()));
                        captured.insert(rid, std::mem::take(&mut cur_events));
                    }
                } else if in_list && ln.as_slice() == b"sldIdLst" {
                    for rid in ordered_rel_ids {
                        if let Some(events) = captured.get(rid) {
                            for ev in events {
                                writer
                                    .write_event(ev.clone())
                                    .map_err(|err| format!("写入 presentation.xml 失败: {}", err))?;
                            }
                        }
                    }
                    in_list = false;
                    writer
                        .write_event(Event::End(e.into_owned()))
                        .map_err(|err| format!("写入 presentation.xml 失败: {}", err))?;
                } else if in_list && cur_rid.is_some() {
                    cur_events.push(Event::End(e.into_owned()));
                } else {
                    writer
                        .write_event(Event::End(e.into_owned()))
                        .map_err(|err| format!("写入 presentation.xml 失败: {}", err))?;
                }
            }
            Ok(Event::Eof) => break,
            Ok(ev) => {
                if in_list {
                    if cur_rid.is_some() {
                        cur_events.push(ev.into_owned());
                    }
                } else {
                    writer
                        .write_event(ev.into_owned())
                        .map_err(|err| format!("写入 presentation.xml 失败: {}", err))?;
                }
            }
            Err(err) => return Err(format!("解析 presentation.xml 失败: {}", err)),
        }
        buf.clear();
    }

    Ok(writer.into_inner().into_inner())
}

/// Losslessly rewrite an OOXML ZIP archive: unmodified entries are copied byte-for-byte
/// via `raw_copy_file`, and only patched XML entries are replaced, then atomically swapped.
fn write_patched_ooxml_atomically(
    source_path: &str,
    target_path: &str,
    patched_entries: &HashMap<String, Vec<u8>>,
) -> Result<(), String> {
    let target = Path::new(target_path);
    let parent = target.parent().unwrap_or_else(|| Path::new("."));
    let file_name = target
        .file_name()
        .map(|f| f.to_string_lossy().to_string())
        .unwrap_or_else(|| "office_output".to_string());
    let tmp_path: PathBuf = parent.join(format!(
        ".{}.nptmp.{}",
        file_name,
        std::process::id()
    ));

    let patched_lower: HashMap<String, &Vec<u8>> = patched_entries
        .iter()
        .map(|(k, v)| (k.to_lowercase(), v))
        .collect();

    {
        let src_file = File::open(source_path).map_err(|e| format!("无法打开原文件: {}", e))?;
        let mut archive =
            ZipArchive::new(src_file).map_err(|e| format!("无法解析原 Office 压缩包: {}", e))?;

        let tmp_file = File::create(&tmp_path).map_err(|e| format!("无法创建临时保存文件: {}", e))?;
        let mut writer = ZipWriter::new(tmp_file);
        let deflate_opts =
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        for i in 0..archive.len() {
            let entry = archive
                .by_index(i)
                .map_err(|e| format!("读取压缩包条目失败: {}", e))?;
            let name = entry.name().to_string();
            let low = name.to_lowercase();
            if let Some(new_bytes) = patched_lower.get(&low) {
                drop(entry);
                writer
                    .start_file(&name, deflate_opts)
                    .map_err(|e| format!("写入条目 {} 失败: {}", name, e))?;
                writer
                    .write_all(new_bytes)
                    .map_err(|e| format!("写入内容 {} 失败: {}", name, e))?;
            } else {
                writer
                    .raw_copy_file(entry)
                    .map_err(|e| format!("无损复制条目 {} 失败: {}", name, e))?;
            }
        }

        writer
            .finish()
            .map_err(|e| format!("完成压缩包写入失败: {}", e))?;
    }

    // Atomic replace (with Windows-safe backup fallback if target already exists)
    if let Err(first_err) = std::fs::rename(&tmp_path, target) {
        if target.exists() {
            let bak_path = parent.join(format!(".{}.npbak.{}", file_name, std::process::id()));
            std::fs::rename(target, &bak_path).map_err(|e| {
                let _ = std::fs::remove_file(&tmp_path);
                format!("无法替换目标文件（可能正被其他程序占用）: {} ({})", e, first_err)
            })?;
            if let Err(swap_err) = std::fs::rename(&tmp_path, target) {
                let _ = std::fs::rename(&bak_path, target);
                let _ = std::fs::remove_file(&tmp_path);
                return Err(format!("保存文件失败，已自动恢复原文件: {}", swap_err));
            }
            let _ = std::fs::remove_file(&bak_path);
        } else {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!("保存文件失败: {}", first_err));
        }
    }

    Ok(())
}

#[tauri::command]
pub fn save_docx_edits(
    source_path: String,
    target_path: String,
    edits: Vec<DocxParagraphEdit>,
) -> Result<(), String> {
    if edits.is_empty() && source_path == target_path {
        return Ok(());
    }

    let edit_map: HashMap<usize, String> = edits
        .into_iter()
        .map(|e| (e.para_idx, e.new_text))
        .collect();

    let mut patched: HashMap<String, Vec<u8>> = HashMap::new();
    if !edit_map.is_empty() {
        let src_file = File::open(&source_path).map_err(|e| format!("无法打开 Word 文件: {}", e))?;
        let mut archive = ZipArchive::new(src_file)
            .map_err(|_| "该文件不是有效的 .docx 格式".to_string())?;
        let doc_entry_name = find_zip_entry_name(&archive, "word/document.xml")
            .ok_or_else(|| "Word 文档缺少 word/document.xml".to_string())?;
        let doc_xml = read_zip_string(&mut archive, &doc_entry_name)
            .ok_or_else(|| "无法读取 word/document.xml".to_string())?;
        let new_xml = patch_docx_document_xml(&doc_xml, &edit_map)?;
        patched.insert(doc_entry_name, new_xml);
    }

    write_patched_ooxml_atomically(&source_path, &target_path, &patched)
}

#[tauri::command]
pub fn save_pptx_edits(
    source_path: String,
    target_path: String,
    request: PptxSaveRequest,
) -> Result<(), String> {
    let mut patched: HashMap<String, Vec<u8>> = HashMap::new();

    {
        let src_file = File::open(&source_path).map_err(|e| format!("无法打开 PPT 文件: {}", e))?;
        let mut archive = ZipArchive::new(src_file)
            .map_err(|_| "该文件不是有效的 .pptx 格式".to_string())?;

        // 1. Group text edits by slide_path
        let mut by_slide: HashMap<String, HashMap<usize, String>> = HashMap::new();
        for te in request.text_edits {
            by_slide
                .entry(te.slide_path)
                .or_default()
                .insert(te.para_idx, te.new_text);
        }
        for (slide_path, para_edits) in by_slide {
            if let Some(actual_name) = find_zip_entry_name(&archive, &slide_path) {
                if let Some(sxml) = read_zip_string(&mut archive, &actual_name) {
                    let new_xml = patch_pptx_slide_xml(&sxml, &para_edits)?;
                    patched.insert(actual_name, new_xml);
                }
            }
        }

        // 2. Patch speaker notes slides
        for ne in request.notes_edits {
            if let Some(actual_name) = find_zip_entry_name(&archive, &ne.notes_path) {
                if let Some(nxml) = read_zip_string(&mut archive, &actual_name) {
                    let new_xml = patch_pptx_notes_xml(&nxml, &ne.new_notes)?;
                    patched.insert(actual_name, new_xml);
                }
            }
        }

        // 3. Reorder or delete slides in ppt/presentation.xml
        if let Some(ordered_ids) = request.ordered_rel_ids {
            if ordered_ids.is_empty() {
                return Err("至少需要保留一页幻灯片".to_string());
            }
            if let Some(pres_name) = find_zip_entry_name(&archive, "ppt/presentation.xml") {
                if let Some(pxml) = read_zip_string(&mut archive, &pres_name) {
                    let new_xml = patch_pptx_presentation_xml(&pxml, &ordered_ids)?;
                    patched.insert(pres_name, new_xml);
                }
            }
        }
    }

    write_patched_ooxml_atomically(&source_path, &target_path, &patched)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    #[test]
    fn test_read_minimal_docx_and_pptx() {
        let tmp_dir = std::env::temp_dir();

        // 1. Synthetic DOCX read + lossless L1 edit round-trip test
        let docx_path = tmp_dir.join("notepadpro_unit_test.docx");
        {
            let f = File::create(&docx_path).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = SimpleFileOptions::default();
            zw.start_file("word/document.xml", opts).unwrap();
            zw.write_all(
                br#"<?xml version="1.0" encoding="UTF-8"?>
                <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
                  <w:body>
                    <w:p>
                      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
                      <w:r><w:t>Hello Word</w:t></w:r>
                    </w:p>
                    <w:p>
                      <w:r><w:rPr><w:b/></w:rPr><w:t>Bold </w:t></w:r>
                      <w:r><w:t>body</w:t></w:r>
                    </w:p>
                  </w:body>
                </w:document>"#,
            )
            .unwrap();
            zw.start_file("word/media/dummy.bin", opts).unwrap();
            zw.write_all(b"UNTOUCHED_BINARY_ASSET").unwrap();
            zw.finish().unwrap();
        }
        let doc = read_docx_document(docx_path.to_string_lossy().to_string()).unwrap();
        assert_eq!(doc.outline.len(), 1);
        assert_eq!(doc.outline[0].label, "Hello Word");
        assert_eq!(doc.blocks.len(), 2);

        // Lossless L1 edit of paragraph 0 & paragraph 1
        save_docx_edits(
            docx_path.to_string_lossy().to_string(),
            docx_path.to_string_lossy().to_string(),
            vec![
                DocxParagraphEdit {
                    para_idx: 0,
                    new_text: "Updated Heading".to_string(),
                },
                DocxParagraphEdit {
                    para_idx: 1,
                    new_text: "Updated bold text".to_string(),
                },
            ],
        )
        .unwrap();

        let doc2 = read_docx_document(docx_path.to_string_lossy().to_string()).unwrap();
        assert_eq!(doc2.outline[0].label, "Updated Heading");
        if let DocxBlock::Paragraph(ref p1) = doc2.blocks[1] {
            let txt: String = p1.runs.iter().map(|r| r.text.as_str()).collect();
            assert_eq!(txt, "Updated bold text");
            assert!(p1.runs[0].bold, "original <w:b/> formatting must be preserved");
        } else {
            panic!("expected paragraph block");
        }
        // Verify untouched binary ZIP entry survived byte-for-byte
        {
            let f = File::open(&docx_path).unwrap();
            let mut za = ZipArchive::new(f).unwrap();
            let mut s = String::new();
            za.by_name("word/media/dummy.bin")
                .unwrap()
                .read_to_string(&mut s)
                .unwrap();
            assert_eq!(s, "UNTOUCHED_BINARY_ASSET");
        }
        let _ = std::fs::remove_file(&docx_path);

        // 2. Synthetic PPTX read + lossless L1 text/notes/reorder/delete round-trip test
        let pptx_path = tmp_dir.join("notepadpro_unit_test.pptx");
        {
            let f = File::create(&pptx_path).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = SimpleFileOptions::default();
            zw.start_file("ppt/presentation.xml", opts).unwrap();
            zw.write_all(
                br#"<?xml version="1.0" encoding="UTF-8"?>
                <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
                                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
                  <p:sldIdLst>
                    <p:sldId id="256" r:id="rId1"/>
                    <p:sldId id="257" r:id="rId2"/>
                  </p:sldIdLst>
                  <p:sldSz cx="12192000" cy="6858000"/>
                </p:presentation>"#,
            )
            .unwrap();
            zw.start_file("ppt/_rels/presentation.xml.rels", opts).unwrap();
            zw.write_all(
                br#"<?xml version="1.0" encoding="UTF-8"?>
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                  <Relationship Id="rId1" Target="slides/slide1.xml"/>
                  <Relationship Id="rId2" Target="slides/slide2.xml"/>
                </Relationships>"#,
            )
            .unwrap();
            zw.start_file("ppt/slides/slide1.xml", opts).unwrap();
            zw.write_all(
                br#"<?xml version="1.0" encoding="UTF-8"?>
                <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
                       xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
                  <p:cSld><p:spTree>
                    <p:sp>
                      <p:nvSpPr><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr>
                      <p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="9144000" cy="1828800"/></a:xfrm></p:spPr>
                      <p:txBody><a:p><a:r><a:t>Slide One Title</a:t></a:r></a:p></p:txBody>
                    </p:sp>
                  </p:spTree></p:cSld>
                </p:sld>"#,
            )
            .unwrap();
            zw.start_file("ppt/slides/_rels/slide1.xml.rels", opts).unwrap();
            zw.write_all(
                br#"<?xml version="1.0" encoding="UTF-8"?>
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                  <Relationship Id="rId9" Target="../notesSlides/notesSlide1.xml"/>
                </Relationships>"#,
            )
            .unwrap();
            zw.start_file("ppt/notesSlides/notesSlide1.xml", opts).unwrap();
            zw.write_all(
                br#"<?xml version="1.0" encoding="UTF-8"?>
                <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
                         xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
                  <p:cSld><p:spTree>
                    <p:sp>
                      <p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr>
                      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Old speaker note</a:t></a:r></a:p></p:txBody>
                    </p:sp>
                  </p:spTree></p:cSld>
                </p:notes>"#,
            )
            .unwrap();
            zw.start_file("ppt/slides/slide2.xml", opts).unwrap();
            zw.write_all(
                br#"<?xml version="1.0" encoding="UTF-8"?>
                <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
                       xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
                  <p:cSld><p:spTree>
                    <p:sp>
                      <p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
                      <p:spPr><a:xfrm><a:off x="914400" y="457200"/><a:ext cx="9144000" cy="1143000"/></a:xfrm></p:spPr>
                      <p:txBody><a:p><a:r><a:t>Slide Two Title</a:t></a:r></a:p></p:txBody>
                    </p:sp>
                  </p:spTree></p:cSld>
                </p:sld>"#,
            )
            .unwrap();
            zw.finish().unwrap();
        }
        let pres = read_pptx_presentation(pptx_path.to_string_lossy().to_string()).unwrap();
        assert_eq!(pres.slides.len(), 2);
        assert_eq!(pres.slides[0].title, "Slide One Title");
        assert_eq!(pres.slides[0].rel_id, "rId1");
        assert_eq!(pres.slides[0].notes.as_deref(), Some("Old speaker note"));

        // Edit slide 1 title + notes, and swap slide order [rId2, rId1]
        save_pptx_edits(
            pptx_path.to_string_lossy().to_string(),
            pptx_path.to_string_lossy().to_string(),
            PptxSaveRequest {
                ordered_rel_ids: Some(vec!["rId2".to_string(), "rId1".to_string()]),
                text_edits: vec![PptxTextEdit {
                    slide_path: pres.slides[0].slide_path.clone(),
                    para_idx: pres.slides[0].elements[0].paragraphs[0].para_idx,
                    new_text: "Edited Slide One".to_string(),
                }],
                notes_edits: vec![PptxNotesEdit {
                    notes_path: pres.slides[0].notes_path.clone().unwrap(),
                    new_notes: "Line 1 note\nLine 2 note".to_string(),
                }],
            },
        )
        .unwrap();

        let pres2 = read_pptx_presentation(pptx_path.to_string_lossy().to_string()).unwrap();
        assert_eq!(pres2.slides.len(), 2);
        assert_eq!(pres2.slides[0].title, "Slide Two Title");
        assert_eq!(pres2.slides[1].title, "Edited Slide One");
        assert_eq!(pres2.slides[1].notes.as_deref(), Some("Line 1 note\nLine 2 note"));
        let _ = std::fs::remove_file(&pptx_path);
    }
}
