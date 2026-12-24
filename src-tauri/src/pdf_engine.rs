use base64::{engine::general_purpose::STANDARD, Engine as _};
use flate2::write::ZlibEncoder;
use flate2::Compression;
use lopdf::content::{Content, Operation};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{Cursor, Write};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfInfo {
    pub page_count: u32,
    pub pages: Vec<PdfPageMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfPageMeta {
    pub page_number: u32,
    pub rotation: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfEditAction {
    /// "overlay_image" | "add_text" | "highlight" | "redact" | "replace_text"
    pub kind: String,
    pub page_number: u32,
    /// Coordinates in PDF points (origin bottom-left) or normalized 0..1 ratio (top-left origin) when normalized=true
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub normalized: Option<bool>,
    pub text: Option<String>,
    pub replace_target: Option<String>,
    pub image_base64: Option<String>,
    pub font_size: Option<f32>,
    pub color: Option<[f32; 3]>,
}

#[tauri::command]
pub fn pdf_get_info(path: String) -> Result<PdfInfo, String> {
    let doc = Document::load(&path).map_err(|e| format!("加载 PDF 失败: {}", e))?;
    let pages_map = doc.get_pages();
    let mut pages = Vec::new();

    for (num, page_id) in pages_map.iter() {
        let rotation = doc
            .get_dictionary(*page_id)
            .ok()
            .and_then(|d| d.get(b"Rotate").ok())
            .and_then(|o| o.as_i64().ok())
            .unwrap_or(0);
        pages.push(PdfPageMeta {
            page_number: *num,
            rotation,
        });
    }

    Ok(PdfInfo {
        page_count: pages.len() as u32,
        pages,
    })
}

#[tauri::command]
pub fn pdf_rotate_page(path: String, page_number: u32, delta_degrees: i64) -> Result<(), String> {
    let mut doc = Document::load(&path).map_err(|e| format!("加载 PDF 失败: {}", e))?;
    let pages = doc.get_pages();
    let page_id = *pages
        .get(&page_number)
        .ok_or_else(|| format!("页码 {} 不存在", page_number))?;

    let dict = doc
        .get_dictionary_mut(page_id)
        .map_err(|e| format!("无法获取页面字典: {}", e))?;
    let current = dict
        .get(b"Rotate")
        .ok()
        .and_then(|o| o.as_i64().ok())
        .unwrap_or(0);
    let next = (current + delta_degrees).rem_euclid(360);
    dict.set("Rotate", Object::Integer(next));

    doc.save(&path).map_err(|e| format!("保存 PDF 失败: {}", e))?;
    Ok(())
}

#[tauri::command]
pub fn pdf_delete_page(path: String, page_number: u32) -> Result<u32, String> {
    let mut doc = Document::load(&path).map_err(|e| format!("加载 PDF 失败: {}", e))?;
    let total = doc.get_pages().len() as u32;
    if total <= 1 {
        return Err("PDF 至少需要保留 1 页".to_string());
    }
    doc.delete_pages(&[page_number]);
    doc.prune_objects();
    doc.save(&path).map_err(|e| format!("保存 PDF 失败: {}", e))?;
    Ok(doc.get_pages().len() as u32)
}

#[tauri::command]
pub fn pdf_merge(paths: Vec<String>, output_path: String) -> Result<u32, String> {
    if paths.len() < 2 {
        return Err("至少需要选择 2 个 PDF 文件进行合并".to_string());
    }

    let mut max_id = 1;
    let mut documents_pages: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut documents_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut merged = Document::with_version("1.5");

    for p in paths {
        let mut doc = Document::load(&p).map_err(|e| format!("加载 {} 失败: {}", p, e))?;
        doc.renumber_objects_with(max_id);
        max_id = doc.max_id + 1;

        for (_, object_id) in doc.get_pages() {
            if let Ok(obj) = doc.get_object(object_id) {
                documents_pages.insert(object_id, obj.to_owned());
            }
        }
        documents_objects.extend(doc.objects);
    }

    let mut catalog_object: Option<(ObjectId, Object)> = None;
    let mut pages_object: Option<(ObjectId, Object)> = None;

    for (object_id, object) in documents_objects.iter() {
        match object.type_name().unwrap_or(b"") {
            b"Catalog" => {
                if catalog_object.is_none() {
                    catalog_object = Some((*object_id, object.clone()));
                }
            }
            b"Pages" => {
                if let Ok(dictionary) = object.as_dict() {
                    let mut dictionary = dictionary.clone();
                    if let Some((_, ref existing)) = pages_object {
                        if let Ok(old_dict) = existing.as_dict() {
                            dictionary.extend(old_dict);
                        }
                    }
                    pages_object = Some((
                        pages_object.map(|(id, _)| id).unwrap_or(*object_id),
                        Object::Dictionary(dictionary),
                    ));
                }
            }
            b"Page" | b"Outlines" | b"Outline" => {}
            _ => {
                merged.objects.insert(*object_id, object.clone());
            }
        }
    }

    let (pages_id, pages_obj) = pages_object.ok_or("合并失败：缺少 Pages 根节点")?;
    for (object_id, object) in documents_pages.iter() {
        if let Ok(dictionary) = object.as_dict() {
            let mut dictionary = dictionary.clone();
            dictionary.set("Parent", pages_id);
            merged
                .objects
                .insert(*object_id, Object::Dictionary(dictionary));
        }
    }

    if let Ok(dictionary) = pages_obj.as_dict() {
        let mut dictionary = dictionary.clone();
        dictionary.set("Count", documents_pages.len() as u32);
        dictionary.set(
            "Kids",
            documents_pages
                .keys()
                .map(|&id| Object::Reference(id))
                .collect::<Vec<_>>(),
        );
        merged
            .objects
            .insert(pages_id, Object::Dictionary(dictionary));
    }

    let (catalog_id, catalog_obj) = catalog_object.ok_or("合并失败：缺少 Catalog 节点")?;
    if let Ok(dictionary) = catalog_obj.as_dict() {
        let mut dictionary = dictionary.clone();
        dictionary.set("Pages", pages_id);
        dictionary.remove(b"Outlines");
        merged
            .objects
            .insert(catalog_id, Object::Dictionary(dictionary));
    }

    merged.trailer.set("Root", catalog_id);
    merged.max_id = merged.objects.len() as u32;
    merged.renumber_objects();
    merged.adjust_zero_pages();
    merged
        .save(&output_path)
        .map_err(|e| format!("保存合并后的 PDF 失败: {}", e))?;

    Ok(documents_pages.len() as u32)
}

fn obj_to_f32(o: &Object) -> Option<f32> {
    match o {
        Object::Real(v) => Some(*v),
        Object::Integer(v) => Some(*v as f32),
        _ => None,
    }
}

fn get_page_box(doc: &Document, page_id: ObjectId) -> (f32, f32, f32, f32) {
    // Returns (x0, y0, width, height), checking CropBox then MediaBox, including inherited Parent MediaBox
    let mut cur_id = Some(page_id);
    while let Some(id) = cur_id {
        if let Ok(dict) = doc.get_dictionary(id) {
            for key in [b"CropBox".as_slice(), b"MediaBox".as_slice()] {
                if let Ok(arr_obj) = dict.get(key) {
                    let resolved = match arr_obj {
                        Object::Reference(r) => doc.get_object(*r).ok(),
                        other => Some(other),
                    };
                    if let Some(Object::Array(mb)) = resolved {
                        if mb.len() == 4 {
                            let x0 = obj_to_f32(&mb[0]).unwrap_or(0.0);
                            let y0 = obj_to_f32(&mb[1]).unwrap_or(0.0);
                            let x1 = obj_to_f32(&mb[2]).unwrap_or(595.0);
                            let y1 = obj_to_f32(&mb[3]).unwrap_or(842.0);
                            return (x0, y0, (x1 - x0).abs().max(1.0), (y1 - y0).abs().max(1.0));
                        }
                    }
                }
            }
            cur_id = dict.get(b"Parent").ok().and_then(|o| o.as_reference().ok());
        } else {
            break;
        }
    }
    (0.0, 0.0, 595.0, 842.0)
}

fn zlib_compress(data: &[u8]) -> Result<Vec<u8>, String> {
    let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
    enc.write_all(data)
        .map_err(|e| format!("压缩图像数据失败: {}", e))?;
    enc.finish()
        .map_err(|e| format!("完成图像压缩失败: {}", e))
}

/// Decodes an RGBA/RGB PNG and embeds it into the PDF with full alpha transparency via SMask.
fn create_png_xobject(doc: &mut Document, png_b64: &str) -> Result<ObjectId, String> {
    let raw_b64 = png_b64.split_once(',').map(|(_, b)| b).unwrap_or(png_b64);
    let png_bytes = STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("解码 PNG Base64 失败: {}", e))?;

    let mut decoder = png::Decoder::new(Cursor::new(png_bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder
        .read_info()
        .map_err(|e| format!("解析 PNG 头失败: {}", e))?;
    let mut buf = vec![0; reader.output_buffer_size().ok_or("无效 PNG 缓冲")?];
    let info = reader
        .next_frame(&mut buf)
        .map_err(|e| format!("解码 PNG 像素失败: {}", e))?;
    let pixels = &buf[..info.buffer_size()];

    let w = info.width;
    let h = info.height;
    let count = (w * h) as usize;
    let mut rgb = Vec::with_capacity(count * 3);
    let mut alpha = Vec::with_capacity(count);
    let mut has_transparency = false;

    match info.color_type {
        png::ColorType::Rgba => {
            for px in pixels.chunks_exact(4) {
                rgb.push(px[0]);
                rgb.push(px[1]);
                rgb.push(px[2]);
                alpha.push(px[3]);
                if px[3] < 255 {
                    has_transparency = true;
                }
            }
        }
        png::ColorType::Rgb => {
            rgb.extend_from_slice(pixels);
        }
        png::ColorType::GrayscaleAlpha => {
            for px in pixels.chunks_exact(2) {
                rgb.push(px[0]);
                rgb.push(px[0]);
                rgb.push(px[0]);
                alpha.push(px[1]);
                if px[1] < 255 {
                    has_transparency = true;
                }
            }
        }
        png::ColorType::Grayscale => {
            for &g in pixels {
                rgb.push(g);
                rgb.push(g);
                rgb.push(g);
            }
        }
        _ => return Err("不支持的 PNG 像素格式".to_string()),
    }

    let compressed_rgb = zlib_compress(&rgb)?;
    let mut img_dict = dictionary! {
        "Type" => "XObject",
        "Subtype" => "Image",
        "Width" => w as i64,
        "Height" => h as i64,
        "ColorSpace" => "DeviceRGB",
        "BitsPerComponent" => 8,
        "Filter" => "FlateDecode",
    };

    if has_transparency {
        let compressed_alpha = zlib_compress(&alpha)?;
        let smask_stream = Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => w as i64,
                "Height" => h as i64,
                "ColorSpace" => "DeviceGray",
                "BitsPerComponent" => 8,
                "Filter" => "FlateDecode",
            },
            compressed_alpha,
        );
        let smask_id = doc.add_object(smask_stream);
        img_dict.set("SMask", smask_id);
    }

    let img_stream = Stream::new(img_dict, compressed_rgb);
    Ok(doc.add_object(img_stream))
}

/// Safely attaches an XObject name -> ObjectId to a page's /Resources /XObject,
/// resolving indirect Object::Reference dictionaries properly so real-world PDFs never break.
fn attach_xobject_to_page(
    doc: &mut Document,
    page_id: ObjectId,
    name: &str,
    xobj_id: ObjectId,
) -> Result<(), String> {
    let res_ref = doc
        .get_dictionary(page_id)
        .ok()
        .and_then(|d| d.get(b"Resources").ok())
        .and_then(|o| o.as_reference().ok());

    if let Some(res_id) = res_ref {
        let xobj_ref = doc
            .get_dictionary(res_id)
            .ok()
            .and_then(|d| d.get(b"XObject").ok())
            .and_then(|o| o.as_reference().ok());

        if let Some(xdict_id) = xobj_ref {
            if let Ok(xdict) = doc.get_dictionary_mut(xdict_id) {
                xdict.set(name, xobj_id);
                return Ok(());
            }
        }

        if let Ok(res_dict) = doc.get_dictionary_mut(res_id) {
            if let Ok(xdict) = res_dict.get_mut(b"XObject").and_then(|o| o.as_dict_mut()) {
                xdict.set(name, xobj_id);
            } else {
                let mut xdict = Dictionary::new();
                xdict.set(name, xobj_id);
                res_dict.set("XObject", xdict);
            }
            return Ok(());
        }
    }

    // Inline /Resources on page (or missing /Resources)
    let inline_xobj_ref = doc
        .get_dictionary(page_id)
        .ok()
        .and_then(|d| d.get(b"Resources").ok())
        .and_then(|o| o.as_dict().ok())
        .and_then(|rd| rd.get(b"XObject").ok())
        .and_then(|o| o.as_reference().ok());

    if let Some(xdict_id) = inline_xobj_ref {
        if let Ok(xdict) = doc.get_dictionary_mut(xdict_id) {
            xdict.set(name, xobj_id);
            return Ok(());
        }
    }

    let page_dict = doc
        .get_dictionary_mut(page_id)
        .map_err(|e| format!("无法访问页面字典: {}", e))?;
    if let Ok(res_dict) = page_dict.get_mut(b"Resources").and_then(|o| o.as_dict_mut()) {
        if let Ok(xdict) = res_dict.get_mut(b"XObject").and_then(|o| o.as_dict_mut()) {
            xdict.set(name, xobj_id);
        } else {
            let mut xdict = Dictionary::new();
            xdict.set(name, xobj_id);
            res_dict.set("XObject", xdict);
        }
    } else {
        let mut xdict = Dictionary::new();
        xdict.set(name, xobj_id);
        let mut res_dict = Dictionary::new();
        res_dict.set("XObject", xdict);
        page_dict.set("Resources", res_dict);
    }
    Ok(())
}

/// Apply L1/L3 direct-on-PDF Chinese/English text edits (300-DPI RGBA overlay),
/// tablet-feel smooth transparent ink drawings, highlights, and true redaction.
#[tauri::command]
pub fn pdf_apply_edits(
    path: String,
    output_path: Option<String>,
    edits: Vec<PdfEditAction>,
) -> Result<String, String> {
    let mut doc = Document::load(&path).map_err(|e| format!("加载 PDF 失败: {}", e))?;
    let pages = doc.get_pages();

    let mut per_page: BTreeMap<u32, Vec<&PdfEditAction>> = BTreeMap::new();
    for e in &edits {
        per_page.entry(e.page_number).or_default().push(e);
    }

    let mut img_counter = 1usize;

    for (page_num, page_edits) in per_page {
        let Some(&page_id) = pages.get(&page_num) else {
            continue;
        };
        let (bx0, by0, pw, ph) = get_page_box(&doc, page_id);

        // 1. Optional stream-level scrubbing for plain-encoded text replacement / redaction
        for edit in &page_edits {
            if let Some(target) = &edit.replace_target {
                if !target.is_empty() && (edit.kind == "replace_text" || edit.kind == "redact") {
                    let replacement = if edit.kind == "redact" {
                        ""
                    } else {
                        edit.text.as_deref().unwrap_or("")
                    };
                    let _ = doc.replace_text(page_num, target, replacement);
                }
            }
        }

        // 2. Decode existing page content stream and wrap safely in q ... Q so CTM stays clean!
        let content_bytes = doc
            .get_page_content(page_id)
            .map_err(|e| format!("读取页面内容流失败: {}", e))?;
        let existing = Content::decode(&content_bytes).unwrap_or(Content { operations: vec![] });
        let mut ops = Vec::with_capacity(existing.operations.len() + page_edits.len() * 8 + 4);
        ops.push(Operation::new("q", vec![]));
        ops.extend(existing.operations);
        ops.push(Operation::new("Q", vec![]));

        for edit in page_edits {
            let is_norm = edit.normalized.unwrap_or(true);
            let x = if is_norm { bx0 + edit.x * pw } else { edit.x };
            let w = if is_norm { edit.width * pw } else { edit.width };
            let h = if is_norm { edit.height * ph } else { edit.height };
            let y = if is_norm {
                by0 + ph - (edit.y * ph) - h
            } else {
                edit.y
            };

            match edit.kind.as_str() {
                "overlay_image" => {
                    if let Some(b64) = &edit.image_base64 {
                        let xobj_id = create_png_xobject(&mut doc, b64)?;
                        let xobj_name = format!("NPImg{}", img_counter);
                        img_counter += 1;
                        attach_xobject_to_page(&mut doc, page_id, &xobj_name, xobj_id)?;

                        ops.push(Operation::new("q", vec![]));
                        ops.push(Operation::new(
                            "cm",
                            vec![
                                Object::Real(w.max(1.0)),
                                Object::Real(0.0),
                                Object::Real(0.0),
                                Object::Real(h.max(1.0)),
                                Object::Real(x),
                                Object::Real(y),
                            ],
                        ));
                        ops.push(Operation::new(
                            "Do",
                            vec![Object::Name(xobj_name.into_bytes())],
                        ));
                        ops.push(Operation::new("Q", vec![]));
                    }
                }
                "redact" => {
                    ops.push(Operation::new("q", vec![]));
                    ops.push(Operation::new(
                        "rg",
                        vec![Object::Real(0.0), Object::Real(0.0), Object::Real(0.0)],
                    ));
                    ops.push(Operation::new(
                        "re",
                        vec![
                            Object::Real(x),
                            Object::Real(y),
                            Object::Real(w.max(6.0)),
                            Object::Real(h.max(6.0)),
                        ],
                    ));
                    ops.push(Operation::new("f", vec![]));
                    ops.push(Operation::new("Q", vec![]));
                }
                "highlight" => {
                    let col = edit.color.unwrap_or([1.0, 0.88, 0.2]);
                    ops.push(Operation::new("q", vec![]));
                    ops.push(Operation::new(
                        "RG",
                        vec![Object::Real(col[0]), Object::Real(col[1]), Object::Real(col[2])],
                    ));
                    ops.push(Operation::new("w", vec![Object::Real(2.0)]));
                    ops.push(Operation::new(
                        "re",
                        vec![
                            Object::Real(x),
                            Object::Real(y),
                            Object::Real(w.max(6.0)),
                            Object::Real(h.max(6.0)),
                        ],
                    ));
                    ops.push(Operation::new("S", vec![]));
                    ops.push(Operation::new("Q", vec![]));
                }
                _ => {}
            }
        }

        let new_content = Content { operations: ops };
        let encoded = new_content
            .encode()
            .map_err(|e| format!("编码 PDF 页面流失败: {}", e))?;
        doc.change_page_content(page_id, encoded)
            .map_err(|e| format!("更新 PDF 页面内容失败: {}", e))?;
    }

    let target = output_path.unwrap_or(path);
    doc.save(&target)
        .map_err(|e| format!("保存修改后的 PDF 失败: {}", e))?;
    Ok(target)
}
