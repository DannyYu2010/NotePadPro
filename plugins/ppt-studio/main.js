// PPT Studio v1.2.0 — High-Fidelity OOXML (.pptx) Renderer & L2 Visual Slide Editor

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escXml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getByLocal(parent, localName) {
  const out = [];
  const all = parent.getElementsByTagName("*");
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) out.push(all[i]);
  }
  return out;
}

function directChildren(el, localName) {
  const out = [];
  if (!el) return out;
  for (let i = 0; i < el.children.length; i++) {
    if (el.children[i].localName === localName) out.push(el.children[i]);
  }
  return out;
}

function firstDirect(el, localName) {
  if (!el) return null;
  for (let i = 0; i < el.children.length; i++) {
    if (el.children[i].localName === localName) return el.children[i];
  }
  return null;
}

function mimeForPath(name) {
  const low = name.toLowerCase();
  if (low.endsWith(".jpg") || low.endsWith(".jpeg")) return "image/jpeg";
  if (low.endsWith(".gif")) return "image/gif";
  if (low.endsWith(".webp")) return "image/webp";
  return "image/png";
}

// ==================== Theme Color & Tint/Shade/LumMod Resolver ====================

function applyColorTransforms(hex6, colorEl) {
  if (!hex6 || !/^[0-9a-fA-F]{6}$/.test(hex6)) return null;
  let r = parseInt(hex6.slice(0, 2), 16);
  let g = parseInt(hex6.slice(2, 4), 16);
  let b = parseInt(hex6.slice(4, 6), 16);

  const lumMod = parseInt(firstDirect(colorEl, "lumMod")?.getAttribute("val") || "0", 10);
  const lumOff = parseInt(firstDirect(colorEl, "lumOff")?.getAttribute("val") || "0", 10);
  const tint = parseInt(firstDirect(colorEl, "tint")?.getAttribute("val") || "0", 10);
  const shade = parseInt(firstDirect(colorEl, "shade")?.getAttribute("val") || "0", 10);

  if (lumMod > 0) {
    const f = lumMod / 100000;
    r *= f;
    g *= f;
    b *= f;
  }
  if (lumOff !== 0) {
    const off = (lumOff / 100000) * 255;
    r += off;
    g += off;
    b += off;
  }
  if (tint > 0) {
    const f = tint / 100000;
    r = r * f + 255 * (1 - f);
    g = g * f + 255 * (1 - f);
    b = b * f + 255 * (1 - f);
  }
  if (shade > 0) {
    const f = shade / 100000;
    r *= f;
    g *= f;
    b *= f;
  }

  const hex = [r, g, b]
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `#${hex}`;
}

function parseThemeColors(textByName) {
  const map = {
    dk1: "0F172A",
    lt1: "FFFFFF",
    dk2: "334155",
    lt2: "F1F5F9",
    tx1: "0F172A",
    bg1: "FFFFFF",
    tx2: "334155",
    bg2: "F1F5F9",
    accent1: "2563EB",
    accent2: "EA580C",
    accent3: "10B981",
    accent4: "8B5CF6",
    accent5: "F59E0B",
    accent6: "06B6D4",
  };
  for (const [k, xml] of textByName.entries()) {
    if (!/^ppt\/theme\/theme\d*\.xml$/i.test(k)) continue;
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const scheme = getByLocal(doc, "clrScheme")[0];
    if (!scheme) continue;
    for (let i = 0; i < scheme.children.length; i++) {
      const slot = scheme.children[i];
      const name = slot.localName;
      const srgb = firstDirect(slot, "srgbClr")?.getAttribute("val");
      const sys = firstDirect(slot, "sysClr")?.getAttribute("lastClr");
      const val = srgb || sys;
      if (val && /^[0-9a-fA-F]{6}$/.test(val)) {
        map[name] = val.toUpperCase();
      }
    }
    map.tx1 = map.dk1;
    map.bg1 = map.lt1;
    map.tx2 = map.dk2;
    map.bg2 = map.lt2;
    break;
  }
  return map;
}

function resolveFillColor(containerEl, themeColors) {
  if (!containerEl) return null;
  if (firstDirect(containerEl, "noFill")) return "transparent";
  const sf = firstDirect(containerEl, "solidFill");
  if (sf) {
    const srgb = firstDirect(sf, "srgbClr");
    if (srgb) return applyColorTransforms(srgb.getAttribute("val"), srgb);
    const sch = firstDirect(sf, "schemeClr");
    if (sch) {
      const slot = sch.getAttribute("val");
      const base = themeColors[slot];
      if (base) return applyColorTransforms(base, sch);
    }
  }
  // Gradient fill: pick first stop color cleanly
  const grad = firstDirect(containerEl, "gradFill");
  if (grad) {
    const stops = getByLocal(grad, "gs");
    if (stops.length > 0) {
      const srgb = firstDirect(stops[0], "srgbClr");
      if (srgb) return applyColorTransforms(srgb.getAttribute("val"), srgb);
      const sch = firstDirect(stops[0], "schemeClr");
      if (sch && themeColors[sch.getAttribute("val")]) {
        return applyColorTransforms(themeColors[sch.getAttribute("val")], sch);
      }
    }
  }
  return null;
}

function makeDefaultDeck(isZh) {
  return {
    slideWidthPt: 960,
    slideHeightPt: 540,
    slides: [
      {
        bg: "#0F1E3A",
        notes: "",
        elements: [
          {
            id: "el_1",
            kind: "text",
            x: 8,
            y: 28,
            w: 84,
            h: 20,
            bg: "transparent",
            borderColor: null,
            borderWidthPt: 0,
            prst: "rect",
            vAlign: "center",
            padPx: [6, 10, 6, 10],
            paragraphs: [
              {
                align: "center",
                spaceAfterPt: 8,
                runs: [
                  {
                    text: isZh ? "双击此处编辑演示文稿标题" : "Double-click to edit title",
                    fontSizePt: 34,
                    bold: true,
                    italic: false,
                    underline: false,
                    color: "#FFFFFF",
                  },
                ],
              },
              {
                align: "center",
                spaceAfterPt: 0,
                runs: [
                  {
                    text: isZh
                      ? "支持多色富文本、自由拖拽缩放与全屏放映"
                      : "Rich text, drag/resize, and fullscreen slideshow",
                    fontSizePt: 18,
                    bold: false,
                    italic: false,
                    underline: false,
                    color: "#38BDF8",
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

// ==================== High-Fidelity OOXML (.pptx) Reader ====================

function parseParagraphsFromTxBody(txBody, themeColors, defaultColor = "#0F172A") {
  const paras = [];
  const lstStyle = firstDirect(txBody, "lstStyle");
  const lvl1DefRPr = lstStyle ? getByLocal(lstStyle, "defRPr")[0] : null;
  const defSz = parseInt(lvl1DefRPr?.getAttribute("sz") || "0", 10) / 100 || 16;

  for (const pEl of directChildren(txBody, "p")) {
    const pPr = firstDirect(pEl, "pPr");
    const algn = pPr?.getAttribute("algn");
    const align = algn === "ctr" ? "center" : algn === "r" ? "right" : algn === "just" ? "justify" : "left";

    let spaceAfterPt = 0;
    const spcAft = pPr ? firstDirect(pPr, "spcAft") : null;
    const spcPts = spcAft ? firstDirect(spcAft, "spcPts") : null;
    if (spcPts) spaceAfterPt = parseInt(spcPts.getAttribute("val") || "0", 10) / 100;

    let bullet = "";
    if (pPr && !firstDirect(pPr, "buNone")) {
      const buChar = firstDirect(pPr, "buChar")?.getAttribute("char");
      if (buChar) bullet = `${buChar} `;
    }

    const runs = [];
    for (let i = 0; i < pEl.children.length; i++) {
      const ch = pEl.children[i];
      if (ch.localName === "br") {
        runs.push({ text: "\n", fontSizePt: defSz, bold: false, italic: false, underline: false, color: defaultColor });
        continue;
      }
      if (ch.localName !== "r" && ch.localName !== "fld") continue;
      const tEl = firstDirect(ch, "t");
      const text = tEl?.textContent || "";
      if (!text) continue;

      const rPr = firstDirect(ch, "rPr");
      const szRaw = parseInt(rPr?.getAttribute("sz") || "0", 10);
      const fontSizePt = szRaw > 0 ? szRaw / 100 : defSz;
      const bold = rPr?.getAttribute("b") === "1" || rPr?.getAttribute("b") === "true";
      const italic = rPr?.getAttribute("i") === "1" || rPr?.getAttribute("i") === "true";
      const uAttr = rPr?.getAttribute("u");
      const underline = Boolean(uAttr && uAttr !== "none");
      const color = resolveFillColor(rPr, themeColors) || defaultColor;
      runs.push({ text, fontSizePt, bold, italic, underline, color });
    }

    if (runs.length > 0 && bullet) {
      runs[0] = { ...runs[0], text: bullet + runs[0].text };
    }
    paras.push({ align, spaceAfterPt, runs });
  }
  return paras;
}

function parsePptxEntries(entries, isZh) {
  const textByName = new Map();
  const binByName = new Map();
  for (const e of entries) {
    if (e.isBinary && e.base64) binByName.set(e.name, e.base64);
    else if (e.text) textByName.set(e.name, e.text);
  }

  const presXml = textByName.get("ppt/presentation.xml");
  if (!presXml) return makeDefaultDeck(isZh);

  const themeColors = parseThemeColors(textByName);
  const presDoc = new DOMParser().parseFromString(presXml, "application/xml");
  const sldSz = getByLocal(presDoc, "sldSz")[0];
  const slideW = parseInt(sldSz?.getAttribute("cx") || "12192000", 10) || 12192000;
  const slideH = parseInt(sldSz?.getAttribute("cy") || "6858000", 10) || 6858000;
  const slideWidthPt = Math.round(slideW / 12700) || 960;
  const slideHeightPt = Math.round(slideH / 12700) || 540;

  const presRels = new Map();
  const presRelsXml = textByName.get("ppt/_rels/presentation.xml.rels");
  if (presRelsXml) {
    const rDoc = new DOMParser().parseFromString(presRelsXml, "application/xml");
    for (const rel of getByLocal(rDoc, "Relationship")) {
      const id = rel.getAttribute("Id");
      let t = (rel.getAttribute("Target") || "").replace(/^\/+/, "");
      if (!t.startsWith("ppt/")) t = `ppt/${t}`;
      if (id) presRels.set(id, t);
    }
  }

  const slides = [];
  let elSeq = 1;

  for (const sNode of getByLocal(presDoc, "sldId")) {
    const rId =
      sNode.getAttribute("r:id") ||
      sNode.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const slidePath = (rId && presRels.get(rId)) || "";
    const slideXml = textByName.get(slidePath);
    if (!slideXml) continue;

    // Per-slide relationships (images, notes, slideLayout)
    const relFile = slidePath.replace("ppt/slides/", "ppt/slides/_rels/") + ".rels";
    const sRelMap = new Map();
    let notesPath = null;
    let layoutPath = null;
    if (textByName.has(relFile)) {
      const srDoc = new DOMParser().parseFromString(textByName.get(relFile), "application/xml");
      for (const rel of getByLocal(srDoc, "Relationship")) {
        const id = rel.getAttribute("Id");
        const type = rel.getAttribute("Type") || "";
        let target = rel.getAttribute("Target") || "";
        if (target.startsWith("../")) target = "ppt/" + target.slice(3);
        else if (!target.startsWith("ppt/")) target = "ppt/slides/" + target;
        if (id) sRelMap.set(id, target);
        if (type.includes("notesSlide")) notesPath = target;
        if (type.includes("slideLayout")) layoutPath = target;
      }
    }

    const sDoc = new DOMParser().parseFromString(slideXml, "application/xml");
    let bg = "#FFFFFF";
    const bgEl = getByLocal(sDoc, "bg")[0];
    const bgPr = bgEl ? firstDirect(bgEl, "bgPr") : null;
    const resolvedBg = resolveFillColor(bgPr, themeColors);
    if (resolvedBg && resolvedBg !== "transparent") {
      bg = resolvedBg;
    } else if (layoutPath && textByName.has(layoutPath)) {
      const lDoc = new DOMParser().parseFromString(textByName.get(layoutPath), "application/xml");
      const lBgPr = getByLocal(lDoc, "bgPr")[0];
      const lBg = resolveFillColor(lBgPr, themeColors);
      if (lBg && lBg !== "transparent") bg = lBg;
    }

    const isDarkBg = (() => {
      const hex = bg.replace("#", "");
      if (hex.length !== 6) return false;
      const lum =
        0.299 * parseInt(hex.slice(0, 2), 16) +
        0.587 * parseInt(hex.slice(2, 4), 16) +
        0.114 * parseInt(hex.slice(4, 6), 16);
      return lum < 120;
    })();

    const elements = [];

    // Recursive shape-tree walker (supports sp, pic, cxnSp, graphicFrame tables, AND nested grpSp!)
    const walkTree = (parentNode, tx) => {
      for (let i = 0; i < parentNode.children.length; i++) {
        const ch = parentNode.children[i];
        const tag = ch.localName;

        // Group shape: map child coordinate space into slide space
        if (tag === "grpSp") {
          const grpSpPr = firstDirect(ch, "grpSpPr");
          const xfrm = grpSpPr ? firstDirect(grpSpPr, "xfrm") : null;
          const off = xfrm ? firstDirect(xfrm, "off") : null;
          const ext = xfrm ? firstDirect(xfrm, "ext") : null;
          const chOff = xfrm ? firstDirect(xfrm, "chOff") : null;
          const chExt = xfrm ? firstDirect(xfrm, "chExt") : null;
          let nextTx = tx;
          if (off && ext && chOff && chExt) {
            const gx = parseInt(off.getAttribute("x") || "0", 10);
            const gy = parseInt(off.getAttribute("y") || "0", 10);
            const gw = parseInt(ext.getAttribute("cx") || "1", 10) || 1;
            const gh = parseInt(ext.getAttribute("cy") || "1", 10) || 1;
            const cx0 = parseInt(chOff.getAttribute("x") || "0", 10);
            const cy0 = parseInt(chOff.getAttribute("y") || "0", 10);
            const cw = parseInt(chExt.getAttribute("cx") || String(gw), 10) || gw;
            const chh = parseInt(chExt.getAttribute("cy") || String(gh), 10) || gh;
            const sx = (gw / cw) * tx.sx;
            const sy = (gh / chh) * tx.sy;
            const ox = tx.ox + gx * tx.sx - cx0 * sx;
            const oy = tx.oy + gy * tx.sy - cy0 * sy;
            nextTx = { ox, oy, sx, sy };
          }
          walkTree(ch, nextTx);
          continue;
        }

        const getBoxPct = (xfrmEl) => {
          if (!xfrmEl) return null;
          const off = firstDirect(xfrmEl, "off");
          const ext = firstDirect(xfrmEl, "ext");
          if (!off || !ext) return null;
          const rawX = parseInt(off.getAttribute("x") || "0", 10);
          const rawY = parseInt(off.getAttribute("y") || "0", 10);
          const rawW = parseInt(ext.getAttribute("cx") || "0", 10);
          const rawH = parseInt(ext.getAttribute("cy") || "0", 10);
          const xEmu = tx.ox + rawX * tx.sx;
          const yEmu = tx.oy + rawY * tx.sy;
          const wEmu = rawW * tx.sx;
          const hEmu = rawH * tx.sy;
          return {
            x: (xEmu / slideW) * 100,
            y: (yEmu / slideH) * 100,
            w: (wEmu / slideW) * 100,
            h: (hEmu / slideH) * 100,
            flipH: xfrmEl.getAttribute("flipH") === "1",
            flipV: xfrmEl.getAttribute("flipV") === "1",
          };
        };

        // Pictures
        if (tag === "pic") {
          const spPr = firstDirect(ch, "spPr");
          const box = getBoxPct(firstDirect(spPr, "xfrm"));
          const blip = getByLocal(ch, "blip")[0];
          const embed =
            blip?.getAttribute("r:embed") ||
            blip?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "embed");
          const mediaPath = embed ? sRelMap.get(embed) : null;
          const b64 = mediaPath ? binByName.get(mediaPath) : null;
          if (box && b64) {
            elements.push({
              id: `el_${elSeq++}`,
              kind: "image",
              x: box.x,
              y: box.y,
              w: Math.max(1, box.w),
              h: Math.max(1, box.h),
              imageDataUrl: `data:${mimeForPath(mediaPath)};base64,${b64}`,
            });
          }
          continue;
        }

        // Connector Lines / Arrows (cxnSp)
        if (tag === "cxnSp") {
          const spPr = firstDirect(ch, "spPr");
          const box = getBoxPct(firstDirect(spPr, "xfrm"));
          const ln = firstDirect(spPr, "ln");
          const strokeColor = resolveFillColor(ln, themeColors) || (isDarkBg ? "#94A3B8" : "#64748B");
          const strokeW = Math.max(1, Math.round((parseInt(ln?.getAttribute("w") || "19050", 10) / 12700) * 10) / 10);
          const hasEndArrow = Boolean(ln && firstDirect(ln, "tailEnd") && firstDirect(ln, "tailEnd").getAttribute("type") !== "none");
          if (box && strokeColor !== "transparent") {
            elements.push({
              id: `el_${elSeq++}`,
              kind: "line",
              x: box.x,
              y: box.y,
              w: Math.max(0.25, box.w),
              h: Math.max(0.25, box.h),
              flipH: box.flipH,
              flipV: box.flipV,
              borderColor: strokeColor,
              borderWidthPt: strokeW,
              hasArrow: hasEndArrow,
            });
          }
          continue;
        }

        // Tables (graphicFrame -> tbl)
        if (tag === "graphicFrame") {
          const box = getBoxPct(firstDirect(ch, "xfrm"));
          const tbl = getByLocal(ch, "tbl")[0];
          if (box && tbl) {
            const rows = [];
            for (const tr of directChildren(tbl, "tr")) {
              const cells = [];
              for (const tc of directChildren(tr, "tc")) {
                const hMerge = tc.getAttribute("hMerge") === "1";
                const vMerge = tc.getAttribute("vMerge") === "1";
                if (hMerge || vMerge) continue;
                const gridSpan = parseInt(tc.getAttribute("gridSpan") || "1", 10);
                const rowSpan = parseInt(tc.getAttribute("rowSpan") || "1", 10);
                const tcPr = firstDirect(tc, "tcPr");
                const cellBg = resolveFillColor(tcPr, themeColors);
                const txBody = firstDirect(tc, "txBody");
                const cellIsDark =
                  cellBg && cellBg !== "transparent" && cellBg.length === 7
                    ? 0.299 * parseInt(cellBg.slice(1, 3), 16) +
                        0.587 * parseInt(cellBg.slice(3, 5), 16) +
                        0.114 * parseInt(cellBg.slice(5, 7), 16) <
                      130
                    : false;
                const paragraphs = txBody
                  ? parseParagraphsFromTxBody(txBody, themeColors, cellIsDark ? "#FFFFFF" : "#0F172A")
                  : [];
                cells.push({
                  colSpan: gridSpan,
                  rowSpan,
                  bg: cellBg && cellBg !== "transparent" ? cellBg : null,
                  paragraphs,
                });
              }
              if (cells.length) rows.push(cells);
            }
            if (rows.length) {
              elements.push({
                id: `el_${elSeq++}`,
                kind: "table",
                x: box.x,
                y: box.y,
                w: Math.max(8, box.w),
                h: Math.max(6, box.h),
                rows,
              });
            }
          }
          continue;
        }

        // Standard Shape / TextBox (sp)
        if (tag === "sp") {
          const spPr = firstDirect(ch, "spPr");
          const box = getBoxPct(firstDirect(spPr, "xfrm"));
          if (!box) continue;

          const prstGeom = firstDirect(spPr, "prstGeom");
          const prst = prstGeom?.getAttribute("prst") || "rect";
          const gd = prstGeom ? getByLocal(prstGeom, "gd")[0] : null;
          let radiusRatio = prst === "roundRect" ? 0.14 : prst === "ellipse" ? 0.5 : 0;
          const fmla = gd?.getAttribute("fmla") || "";
          const adjMatch = /^val\s+(\d+)$/.exec(fmla);
          if (adjMatch && prst === "roundRect") {
            radiusRatio = Math.min(0.5, Number(adjMatch[1]) / 100000);
          }

          let fillBg = resolveFillColor(spPr, themeColors);
          if (!fillBg) {
            const styleEl = firstDirect(ch, "style");
            const fillRef = styleEl ? firstDirect(styleEl, "fillRef") : null;
            const idxVal = parseInt(fillRef?.getAttribute("idx") || "0", 10);
            if (fillRef && idxVal > 0) {
              const srgb = firstDirect(fillRef, "srgbClr");
              const sch = firstDirect(fillRef, "schemeClr");
              if (srgb) fillBg = applyColorTransforms(srgb.getAttribute("val"), srgb);
              else if (sch && themeColors[sch.getAttribute("val")]) {
                fillBg = applyColorTransforms(themeColors[sch.getAttribute("val")], sch);
              }
            }
          }
          if (!fillBg) fillBg = "transparent";

          const ln = firstDirect(spPr, "ln");
          const borderColor = ln ? resolveFillColor(ln, themeColors) : null;
          const borderWidthPt =
            borderColor && borderColor !== "transparent"
              ? Math.max(0.75, Math.round((parseInt(ln?.getAttribute("w") || "12700", 10) / 12700) * 10) / 10)
              : 0;

          const txBody = firstDirect(ch, "txBody");
          const bodyPr = txBody ? firstDirect(txBody, "bodyPr") : null;
          const anchor = bodyPr?.getAttribute("anchor");
          const vAlign = anchor === "ctr" ? "center" : anchor === "b" ? "flex-end" : "flex-start";

          const ins = (attr, fallbackEmu) => {
            const raw = bodyPr?.getAttribute(attr);
            const emu = raw !== null && raw !== undefined ? parseInt(raw, 10) : fallbackEmu;
            return Math.max(0, Math.round((emu / 12700) * 10) / 10);
          };
          const padPt = [ins("tIns", 45720), ins("rIns", 91440), ins("bIns", 45720), ins("lIns", 91440)];

          const shapeIsDark =
            fillBg !== "transparent" && fillBg.length === 7
              ? 0.299 * parseInt(fillBg.slice(1, 3), 16) +
                  0.587 * parseInt(fillBg.slice(3, 5), 16) +
                  0.114 * parseInt(fillBg.slice(5, 7), 16) <
                130
              : isDarkBg;

          const paragraphs = txBody
            ? parseParagraphsFromTxBody(txBody, themeColors, shapeIsDark ? "#FFFFFF" : "#0F172A")
            : [];
          const hasText = paragraphs.some((p) => p.runs.some((r) => r.text.trim().length > 0));

          if (!hasText && fillBg === "transparent" && (!borderColor || borderColor === "transparent")) {
            continue;
          }

          elements.push({
            id: `el_${elSeq++}`,
            kind: fillBg !== "transparent" || borderWidthPt > 0 ? "shape" : "text",
            x: box.x,
            y: box.y,
            w: Math.max(0.3, box.w),
            h: Math.max(0.3, box.h),
            bg: fillBg,
            borderColor: borderColor && borderColor !== "transparent" ? borderColor : null,
            borderWidthPt,
            prst,
            radiusRatio,
            vAlign,
            padPt,
            paragraphs,
          });
        }
      }
    };

    const spTree = getByLocal(sDoc, "spTree")[0];
    if (spTree) {
      walkTree(spTree, { ox: 0, oy: 0, sx: 1, sy: 1 });
    }

    let notes = "";
    if (notesPath && textByName.has(notesPath)) {
      const nDoc = new DOMParser().parseFromString(textByName.get(notesPath), "application/xml");
      notes = getByLocal(nDoc, "t")
        .map((t) => t.textContent || "")
        .join(" ")
        .trim();
    }

    slides.push({ bg, notes, elements });
  }

  return slides.length > 0
    ? { slideWidthPt, slideHeightPt, slides }
    : makeDefaultDeck(isZh);
}

// ==================== Standards-Compliant OOXML (.pptx) Writer ====================

function buildPptxEntries(deck) {
  const SLIDE_W = Math.round((deck.slideWidthPt || 960) * 12700);
  const SLIDE_H = Math.round((deck.slideHeightPt || 540) * 12700);
  const entries = [];
  const ctOverrides = [];
  const presRels = [];
  const sldIdLst = [];
  let imgCounter = 1;

  deck.slides.forEach((slide, idx) => {
    const num = idx + 1;
    const sRelId = `rIdSld${num}`;
    ctOverrides.push(
      `<Override PartName="/ppt/slides/slide${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    );
    presRels.push(
      `<Relationship Id="${sRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${num}.xml"/>`
    );
    sldIdLst.push(`<p:sldId id="${255 + num}" r:id="${sRelId}"/>`);

    const slideRelItems = [
      '<Relationship Id="rIdLayout" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>',
    ];

    if (slide.notes && slide.notes.trim()) {
      ctOverrides.push(
        `<Override PartName="/ppt/notesSlides/notesSlide${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`
      );
      slideRelItems.push(
        `<Relationship Id="rIdNotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${num}.xml"/>`
      );
      entries.push({
        name: `ppt/notesSlides/notesSlide${num}.xml`,
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
          '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' +
          `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${escXml(slide.notes)}</a:t></a:r></a:p></p:txBody></p:sp>` +
          "</p:spTree></p:cSld></p:notes>",
      });
    }

    const serializeParas = (paragraphs) =>
      (paragraphs || [])
        .map((p) => {
          const algn = p.align === "center" ? "ctr" : p.align === "right" ? "r" : p.align === "justify" ? "just" : "l";
          const runsXml = (p.runs || [])
            .map((r) => {
              const fg = (r.color || "#0F172A").replace("#", "").toUpperCase();
              const sz = Math.round((r.fontSizePt || 16) * 100);
              return `<a:r><a:rPr lang="zh-CN" sz="${sz}"${r.bold ? ' b="1"' : ""}${r.italic ? ' i="1"' : ""}${
                r.underline ? ' u="sng"' : ""
              }><a:solidFill><a:srgbClr val="${fg}"/></a:solidFill></a:rPr><a:t>${escXml(r.text)}</a:t></a:r>`;
            })
            .join("");
          return `<a:p><a:pPr algn="${algn}"/>${runsXml}</a:p>`;
        })
        .join("") || "<a:p/>";

    const shapesXml = [];
    slide.elements.forEach((el, eIdx) => {
      const id = eIdx + 2;
      const x = Math.round((el.x / 100) * SLIDE_W);
      const y = Math.round((el.y / 100) * SLIDE_H);
      const cx = Math.round((el.w / 100) * SLIDE_W);
      const cy = Math.round((el.h / 100) * SLIDE_H);

      if (el.kind === "image" && el.imageDataUrl) {
        const m = /^data:image\/([a-zA-Z0-9+.-]+);base64,([\s\S]+)$/.exec(el.imageDataUrl);
        if (m) {
          const ext = m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
          const imgName = `image${imgCounter++}.${ext}`;
          const rId = `rIdImg${id}`;
          entries.push({ name: `ppt/media/${imgName}`, base64: m[2] });
          slideRelItems.push(
            `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${imgName}"/>`
          );
          shapesXml.push(
            `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>` +
              `<p:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
              `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
          );
        }
        return;
      }

      if (el.kind === "line") {
        const lc = (el.borderColor || "#64748B").replace("#", "").toUpperCase();
        const lw = Math.round((el.borderWidthPt || 1.5) * 12700);
        shapesXml.push(
          `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="Line ${id}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>` +
            `<p:spPr><a:xfrm${el.flipH ? ' flipH="1"' : ""}${el.flipV ? ' flipV="1"' : ""}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
            `<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="${lw}"><a:solidFill><a:srgbClr val="${lc}"/></a:solidFill>${
              el.hasArrow ? '<a:tailEnd type="triangle"/>' : ""
            }</a:ln></p:spPr></p:cxnSp>`
        );
        return;
      }

      if (el.kind === "table" && el.rows?.length) {
        const colCount = Math.max(1, ...el.rows.map((r) => r.reduce((s, c) => s + (c.colSpan || 1), 0)));
        const colW = Math.round(cx / colCount);
        const rowH = Math.round(cy / el.rows.length);
        const gridXml = `<a:tblGrid>${Array.from({ length: colCount }, () => `<a:gridCol w="${colW}"/>`).join("")}</a:tblGrid>`;
        const trsXml = el.rows
          .map(
            (r) =>
              `<a:tr h="${rowH}">${r
                .map((c) => {
                  const bgXml = c.bg
                    ? `<a:solidFill><a:srgbClr val="${c.bg.replace("#", "").toUpperCase()}"/></a:solidFill>`
                    : "";
                  return `<a:tc${c.colSpan > 1 ? ` gridSpan="${c.colSpan}"` : ""}${
                    c.rowSpan > 1 ? ` rowSpan="${c.rowSpan}"` : ""
                  }><a:txBody><a:bodyPr/><a:lstStyle/>${serializeParas(c.paragraphs)}</a:txBody><a:tcPr>${bgXml}</a:tcPr></a:tc>`;
                })
                .join("")}</a:tr>`
          )
          .join("");
        shapesXml.push(
          `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
            `<p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></p:xfrm>` +
            `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/>${gridXml}${trsXml}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
        );
        return;
      }

      const bgHex = el.bg && el.bg !== "transparent" ? el.bg.replace("#", "").toUpperCase() : null;
      const fillXml = bgHex ? `<a:solidFill><a:srgbClr val="${bgHex}"/></a:solidFill>` : "<a:noFill/>";
      const lnXml =
        el.borderColor && el.borderWidthPt > 0
          ? `<a:ln w="${Math.round(el.borderWidthPt * 12700)}"><a:solidFill><a:srgbClr val="${el.borderColor
              .replace("#", "")
              .toUpperCase()}"/></a:solidFill></a:ln>`
          : "<a:ln><a:noFill/></a:ln>";
      const prst = el.prst || (el.kind === "shape" ? "roundRect" : "rect");
      const anchor = el.vAlign === "center" ? "ctr" : el.vAlign === "flex-end" ? "b" : "t";

      shapesXml.push(
        `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr${
          el.kind === "text" ? ' txBox="1"' : ""
        }/><p:nvPr/></p:nvSpPr>` +
          `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${fillXml}${lnXml}</p:spPr>` +
          `<p:txBody><a:bodyPr wrap="square" anchor="${anchor}" lIns="72000" tIns="45000" rIns="72000" bIns="45000"/><a:lstStyle/>${serializeParas(
            el.paragraphs
          )}</p:txBody></p:sp>`
      );
    });

    const slideBgHex = (slide.bg || "#FFFFFF").replace("#", "").toUpperCase();
    entries.push({
      name: `ppt/slides/slide${num}.xml`,
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
        `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${slideBgHex}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
        `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapesXml.join("")}</p:spTree></p:cSld></p:sld>`,
    });

    entries.push({
      name: `ppt/slides/_rels/slide${num}.xml.rels`,
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slideRelItems.join("")}</Relationships>`,
    });
  });

  entries.push(
    {
      name: "[Content_Types].xml",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="png" ContentType="image/png"/>' +
        '<Default Extension="jpg" ContentType="image/jpeg"/>' +
        '<Default Extension="gif" ContentType="image/gif"/>' +
        '<Default Extension="webp" ContentType="image/webp"/>' +
        '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
        '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
        '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
        '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
        ctOverrides.join("") +
        "</Types>",
    },
    {
      name: "_rels/.rels",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
        "</Relationships>",
    },
    {
      name: "ppt/presentation.xml",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
        '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst>' +
        `<p:sldIdLst>${sldIdLst.join("")}</p:sldIdLst>` +
        `<p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    },
    {
      name: "ppt/_rels/presentation.xml.rels",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rIdMaster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' +
        presRels.join("") +
        "</Relationships>",
    },
    {
      name: "ppt/slideMasters/slideMaster1.xml",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
        '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>' +
        '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
        '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>',
    },
    {
      name: "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>' +
        "</Relationships>",
    },
    {
      name: "ppt/slideLayouts/slideLayout1.xml",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">' +
        '<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sldLayout>',
    },
    {
      name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>' +
        "</Relationships>",
    },
    {
      name: "ppt/theme/theme1.xml",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="NotePadPro">' +
        '<a:themeElements><a:clrScheme name="Default">' +
        '<a:dk1><a:srgbClr val="0F172A"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>' +
        '<a:dk2><a:srgbClr val="334155"/></a:dk2><a:lt2><a:srgbClr val="F1F5F9"/></a:lt2>' +
        '<a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="EA580C"/></a:accent2>' +
        '<a:accent3><a:srgbClr val="10B981"/></a:accent3><a:accent4><a:srgbClr val="8B5CF6"/></a:accent4>' +
        '<a:accent5><a:srgbClr val="F59E0B"/></a:accent5><a:accent6><a:srgbClr val="06B6D4"/></a:accent6>' +
        '<a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>' +
        '</a:clrScheme><a:fontScheme name="Default"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>' +
        '<a:fmtScheme name="Default"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>' +
        "</a:themeElements></a:theme>",
    }
  );
  return entries;
}

// ==================== Main PPT Studio UI (WPS-Style Ribbon + Pixel-Accurate Canvas) ====================

function mountPptWorkspace(ctx, container, initialFilePath, hooks = {}) {
  const state = {
    filePath: initialFilePath || null,
    deck: makeDefaultDeck(ctx.isZh),
    slideIdx: 0,
    sideMode: "slides", // "slides" | "outline"
    ribbonTab: "home", // "home" | "insert" | "design"
    selectedElId: null,
    editingElId: null,
    zoom: 1, // 1.0 = auto-fit stage width
    showNotes: false,
    dirty: false,
    undoStack: [],
    redoStack: [],
    presenting: false,
    laserOn: false,
    loading: Boolean(initialFilePath),
  };

  const curSlide = () => state.deck.slides[state.slideIdx] || state.deck.slides[0];
  const selectedEl = () => curSlide()?.elements.find((e) => e.id === state.selectedElId) || null;
  const firstRunOf = (el) => el?.paragraphs?.[0]?.runs?.[0] || null;

  const markDirty = (v = true) => {
    state.dirty = v;
    hooks.setDirty?.(v);
  };

  const pushUndo = () => {
    state.undoStack.push(JSON.stringify(state.deck));
    if (state.undoStack.length > 35) state.undoStack.shift();
    state.redoStack = [];
    markDirty(true);
  };

  const doUndo = () => {
    if (!state.undoStack.length) return;
    state.redoStack.push(JSON.stringify(state.deck));
    state.deck = JSON.parse(state.undoStack.pop());
    state.slideIdx = Math.min(state.slideIdx, state.deck.slides.length - 1);
    markDirty(true);
    render();
  };

  const doRedo = () => {
    if (!state.redoStack.length) return;
    state.undoStack.push(JSON.stringify(state.deck));
    state.deck = JSON.parse(state.redoStack.pop());
    state.slideIdx = Math.min(state.slideIdx, state.deck.slides.length - 1);
    markDirty(true);
    render();
  };

  const saveDeck = async (saveAs = false) => {
    let target = saveAs ? null : state.filePath;
    if (!target) {
      target = await ctx.workspace.saveFile(
        ctx.isZh ? "保存 PPT 演示文稿" : "Save Presentation",
        "新建演示文稿.pptx",
        ["pptx"]
      );
      if (!target) return;
      if (!target.toLowerCase().endsWith(".pptx")) target += ".pptx";
    }
    try {
      const entries = buildPptxEntries(state.deck);
      await ctx.office.writeZip({ targetPath: target, entries });
      state.filePath = target;
      hooks.updateFilePath?.(target);
      markDirty(false);
      ctx.ui.notify(ctx.isZh ? `已保存 ${target.split(/[\\/]/).pop()}` : "Saved");
      render();
    } catch (err) {
      ctx.ui.notify(ctx.isZh ? `保存 PPT 失败: ${err}` : `Save failed: ${err}`);
    }
  };

  // Exact PowerPoint/WPS pt-to-px scaling!
  const renderParagraphsHtml = (paragraphs, ptScale) =>
    (paragraphs || [])
      .map((p) => {
        const mb = p.spaceAfterPt ? `margin-bottom:${(p.spaceAfterPt * ptScale).toFixed(1)}px;` : "";
        const runsHtml = (p.runs || [])
          .map((r) => {
            if (r.text === "\n") return "<br/>";
            const fs = Math.max(2, (r.fontSizePt || 16) * ptScale);
            return `<span style="font-size:${fs.toFixed(1)}px;font-weight:${r.bold ? 700 : 400};font-style:${
              r.italic ? "italic" : "normal"
            };text-decoration:${r.underline ? "underline" : "none"};color:${escHtml(r.color || "#0F172A")};line-height:1.28">${escHtml(
              r.text
            )}</span>`;
          })
          .join("");
        return `<p class="np-ppt-p" style="text-align:${p.align || "left"};${mb}">${runsHtml || "&nbsp;"}</p>`;
      })
      .join("");

  const renderSlideElementsHtml = (slide, renderW, renderH, interactive) => {
    const ptScale = renderW / (state.deck.slideWidthPt || 960);
    return slide.elements
      .map((el) => {
        const isSel = interactive && el.id === state.selectedElId;
        const isEd = interactive && el.id === state.editingElId;
        const boxWpx = (el.w / 100) * renderW;
        const boxHpx = (el.h / 100) * renderH;
        const radiusPx =
          el.prst === "ellipse"
            ? "50%"
            : el.prst === "roundRect"
            ? `${Math.round(Math.min(boxWpx, boxHpx) * (el.radiusRatio || 0.14))}px`
            : "0px";

        const borderCss =
          el.kind !== "line" && el.borderColor && el.borderWidthPt > 0
            ? `border:${Math.max(1, el.borderWidthPt * ptScale).toFixed(1)}px solid ${escHtml(el.borderColor)};`
            : "";
        const bgCss =
          el.bg && el.bg !== "transparent" ? `background:${escHtml(el.bg)};` : "";
        const baseStyle = `left:${el.x.toFixed(3)}%;top:${el.y.toFixed(3)}%;width:${el.w.toFixed(3)}%;height:${el.h.toFixed(3)}%;${bgCss}${borderCss}border-radius:${radiusPx};`;

        if (el.kind === "image") {
          return `<div class="np-ppt-el ${interactive ? "interactive" : ""} ${isSel ? "selected" : ""}" data-el-id="${el.id}" style="${baseStyle}">
            <img src="${el.imageDataUrl}" style="width:100%;height:100%;object-fit:contain;pointer-events:none;display:block" />
            ${isSel ? `<div class="np-ppt-resize" data-resize-el="${el.id}"></div>` : ""}
          </div>`;
        }

        if (el.kind === "line") {
          const x1 = el.flipH ? "100%" : "0%";
          const x2 = el.flipH ? "0%" : "100%";
          const y1 = el.flipV ? "100%" : "0%";
          const y2 = el.flipV ? "0%" : "100%";
          const sw = Math.max(1, (el.borderWidthPt || 1.5) * ptScale);
          return `<div class="np-ppt-el ${interactive ? "interactive" : ""} ${isSel ? "selected" : ""}" data-el-id="${el.id}" style="left:${el.x.toFixed(3)}%;top:${el.y.toFixed(3)}%;width:${el.w.toFixed(3)}%;height:${el.h.toFixed(3)}%;pointer-events:${interactive ? "auto" : "none"}">
            <svg width="100%" height="100%" style="overflow:visible;display:block">
              <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${escHtml(el.borderColor || "#64748B")}" stroke-width="${sw.toFixed(1)}" />
            </svg>
          </div>`;
        }

        if (el.kind === "table") {
          const rowsHtml = (el.rows || [])
            .map(
              (row) =>
                `<tr>${row
                  .map(
                    (c) =>
                      `<td${c.colSpan > 1 ? ` colspan="${c.colSpan}"` : ""}${
                        c.rowSpan > 1 ? ` rowspan="${c.rowSpan}"` : ""
                      } style="padding:${Math.max(1, 3 * ptScale).toFixed(1)}px ${Math.max(2, 5 * ptScale).toFixed(1)}px;${
                        c.bg ? `background:${escHtml(c.bg)};` : ""
                      }">${renderParagraphsHtml(c.paragraphs, ptScale)}</td>`
                  )
                  .join("")}</tr>`
            )
            .join("");
          return `<div class="np-ppt-el ${interactive ? "interactive" : ""} ${isSel ? "selected" : ""}" data-el-id="${el.id}" style="left:${el.x.toFixed(3)}%;top:${el.y.toFixed(3)}%;width:${el.w.toFixed(3)}%;height:${el.h.toFixed(3)}%;">
            <table class="np-ppt-tbl"><tbody>${rowsHtml}</tbody></table>
            ${isSel ? `<div class="np-ppt-resize" data-resize-el="${el.id}"></div>` : ""}
          </div>`;
        }

        const pad = (el.padPt || [3.6, 7.2, 3.6, 7.2]).map((v) => `${(v * ptScale).toFixed(1)}px`).join(" ");
        return `<div class="np-ppt-el ${interactive ? "interactive" : ""} ${isSel ? "selected" : ""}" data-el-id="${el.id}" style="${baseStyle}">
          <div class="np-ppt-el-box" data-el-text="${el.id}" contenteditable="${isEd ? "true" : "false"}" style="justify-content:${
          el.vAlign || "flex-start"
        };padding:${pad}">${renderParagraphsHtml(el.paragraphs, ptScale)}</div>
          ${isSel ? `<div class="np-ppt-resize" data-resize-el="${el.id}"></div>` : ""}
        </div>`;
      })
      .join("");
  };

  const getSlideTitle = (sl, idx) => {
    for (const el of sl.elements) {
      if (!el.paragraphs) continue;
      for (const p of el.paragraphs) {
        const txt = (p.runs || []).map((r) => r.text).join("").trim();
        if (txt.length >= 2) return txt;
      }
    }
    return ctx.isZh ? `幻灯片 ${idx + 1}` : `Slide ${idx + 1}`;
  };

  const computeStageSize = () => {
    const aspect = (state.deck.slideWidthPt || 960) / (state.deck.slideHeightPt || 540);
    const wrapEl = container.querySelector("#np-ppt-stage-wrap");
    const availW = wrapEl ? Math.max(480, wrapEl.clientWidth - 48) : Math.max(680, window.innerWidth - 520);
    const availH = wrapEl ? Math.max(300, wrapEl.clientHeight - 40) : Math.max(420, window.innerHeight - 250);
    let fitW = availW;
    let fitH = fitW / aspect;
    if (fitH > availH) {
      fitH = availH;
      fitW = fitH * aspect;
    }
    return {
      w: Math.round(fitW * state.zoom),
      h: Math.round(fitH * state.zoom),
      aspect,
    };
  };

  const render = () => {
    const slide = curSlide();
    const sel = selectedEl();
    const selRun = firstRunOf(sel);
    const stageSize = computeStageSize();

    const thumbListPrev = container.querySelector(".np-ppt-thumb-list");
    const prevThumbScroll = thumbListPrev ? thumbListPrev.scrollTop : 0;

    let presentOverlay = "";
    if (state.presenting) {
      const vw = Math.min(window.innerWidth - 36, (window.innerHeight - 76) * stageSize.aspect);
      const vh = vw / stageSize.aspect;
      presentOverlay = `
        <div class="np-ppt-present" id="np-ppt-present">
          <div class="np-ppt-slide" style="width:${Math.round(vw)}px;height:${Math.round(vh)}px;background:${escHtml(slide.bg)}">
            ${renderSlideElementsHtml(slide, vw, vh, false)}
          </div>
          <div class="np-ppt-present-hud">
            <button data-pres="prev">← ${ctx.isZh ? "上一页" : "Prev"}</button>
            <span>${state.slideIdx + 1} / ${state.deck.slides.length}</span>
            <button data-pres="next">${ctx.isZh ? "下一页" : "Next"} →</button>
            <button data-pres="laser">${state.laserOn ? "🔴 激光笔: 开" : "激光笔"}</button>
            <button data-pres="exit">${ctx.isZh ? "退出放映 (Esc)" : "Exit"}</button>
          </div>
          ${state.laserOn ? `<div class="np-ppt-laser" id="np-ppt-laser" style="left:-50px;top:-50px"></div>` : ""}
        </div>
      `;
    }

    const themePresets = [
      { name: "深海蓝", bg: "#0F1E3A" },
      { name: "纯白商务", bg: "#FFFFFF" },
      { name: "暖纸米白", bg: "#FAF8F5" },
      { name: "极夜黑", bg: "#111827" },
      { name: "浅灰极简", bg: "#F1F5F9" },
    ];

    container.innerHTML = `
      <div class="np-ppt-root">
        <div class="np-ppt-ribbon">
          <div class="np-ppt-tabs-row">
            <div class="np-ppt-tabs">
              <button class="np-ppt-tab ${state.ribbonTab === "home" ? "active" : ""}" data-rtab="home">${ctx.isZh ? "开始" : "Home"}</button>
              <button class="np-ppt-tab ${state.ribbonTab === "insert" ? "active" : ""}" data-rtab="insert">${ctx.isZh ? "插入" : "Insert"}</button>
              <button class="np-ppt-tab ${state.ribbonTab === "design" ? "active" : ""}" data-rtab="design">${ctx.isZh ? "设计" : "Design"}</button>
            </div>
            <div style="display:flex;align-items:center;gap:6px;padding-bottom:4px">
              <button class="np-ppt-btn active" data-act="present">▶ ${ctx.isZh ? "放映 (F5)" : "Present"}</button>
              <button class="np-ppt-btn" data-act="save-as">${ctx.isZh ? "另存为" : "Save As"}</button>
            </div>
          </div>

          <!-- 开始 -->
          <div class="np-ppt-bar" style="display:${state.ribbonTab === "home" ? "flex" : "none"}">
            <button class="np-ppt-btn" data-act="add-slide">+ ${ctx.isZh ? "新建幻灯片" : "New Slide"}</button>
            <button class="np-ppt-btn" data-act="dup-slide">${ctx.isZh ? "复制页" : "Duplicate"}</button>
            <span class="np-ppt-sep"></span>
            <button class="np-ppt-btn" data-act="undo" ${state.undoStack.length ? "" : "disabled"} title="撤销">↶</button>
            <button class="np-ppt-btn" data-act="redo" ${state.redoStack.length ? "" : "disabled"} title="重做">↷</button>
            <span class="np-ppt-sep"></span>
            <select class="np-ppt-select" id="np-ppt-fsize" ${sel && sel.paragraphs ? "" : "disabled"}>
              ${[10, 12, 14, 16, 18, 22, 26, 32, 36, 44]
                .map(
                  (sz) =>
                    `<option value="${sz}" ${Math.round(selRun?.fontSizePt || 18) === sz ? "selected" : ""}>${sz}pt</option>`
                )
                .join("")}
            </select>
            <button class="np-ppt-btn ${selRun?.bold ? "active" : ""}" data-act="el-bold" ${sel && sel.paragraphs ? "" : "disabled"}><strong>B</strong></button>
            <button class="np-ppt-btn ${selRun?.italic ? "active" : ""}" data-act="el-italic" ${sel && sel.paragraphs ? "" : "disabled"}><em>I</em></button>
            <button class="np-ppt-btn ${selRun?.underline ? "active" : ""}" data-act="el-under" ${sel && sel.paragraphs ? "" : "disabled"}><u>U</u></button>
            <button class="np-ppt-btn" data-el-align="left" ${sel && sel.paragraphs ? "" : "disabled"}>⬱</button>
            <button class="np-ppt-btn" data-el-align="center" ${sel && sel.paragraphs ? "" : "disabled"}>≡</button>
            <button class="np-ppt-btn" data-el-align="right" ${sel && sel.paragraphs ? "" : "disabled"}>⇶</button>
            <input type="color" class="np-ppt-color" id="np-ppt-el-fg" value="${selRun?.color || "#0f172a"}" ${sel && sel.paragraphs ? "" : "disabled"} title="${ctx.isZh ? "文字颜色" : "Text Color"}" />
            <input type="color" class="np-ppt-color" id="np-ppt-el-bg" value="${sel?.bg && sel.bg !== "transparent" ? sel.bg : "#eff6ff"}" ${sel && sel.kind !== "image" && sel.kind !== "line" ? "" : "disabled"} title="${ctx.isZh ? "形状填充色" : "Shape Fill"}" />
            ${sel ? `<span class="np-ppt-sep"></span><button class="np-ppt-btn" data-act="del-el" style="color:var(--danger)">${ctx.isZh ? "删除元素" : "Delete"}</button>` : ""}
          </div>

          <!-- 插入 -->
          <div class="np-ppt-bar" style="display:${state.ribbonTab === "insert" ? "flex" : "none"}">
            <button class="np-ppt-btn" data-act="add-text">T ${ctx.isZh ? "文本框" : "Text Box"}</button>
            <button class="np-ppt-btn" data-act="add-shape">▢ ${ctx.isZh ? "圆角卡片" : "Rounded Card"}</button>
            <button class="np-ppt-btn" data-act="add-image">🖼 ${ctx.isZh ? "插入图片" : "Image"}</button>
            <button class="np-ppt-btn" data-act="add-table">▦ ${ctx.isZh ? "插入表格" : "Table"}</button>
            <button class="np-ppt-btn" data-act="add-line">— ${ctx.isZh ? "分割线" : "Line"}</button>
          </div>

          <!-- 设计 -->
          <div class="np-ppt-bar" style="display:${state.ribbonTab === "design" ? "flex" : "none"}">
            <label style="display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--text-secondary)">
              ${ctx.isZh ? "当前页背景" : "Slide Background"}
              <input type="color" class="np-ppt-color" id="np-ppt-slide-bg" value="${slide.bg || "#ffffff"}" />
            </label>
            <span class="np-ppt-sep"></span>
            ${themePresets
              .map(
                (tp) =>
                  `<button class="np-ppt-btn" data-preset-bg="${tp.bg}" style="display:inline-flex;align-items:center;gap:4px">
                    <span style="width:10px;height:10px;border-radius:2px;background:${tp.bg};border:1px solid var(--border-strong);display:inline-block"></span>
                    ${tp.name}
                  </button>`
              )
              .join("")}
          </div>
        </div>

        <div class="np-ppt-main">
          <aside class="np-ppt-thumbs">
            <div class="np-ppt-side-tabs">
              <button class="np-ppt-side-tab ${state.sideMode === "outline" ? "active" : ""}" data-side="outline">${ctx.isZh ? "大纲" : "Outline"}</button>
              <button class="np-ppt-side-tab ${state.sideMode === "slides" ? "active" : ""}" data-side="slides">${ctx.isZh ? "幻灯片" : "Slides"}</button>
            </div>
            <div class="np-ppt-thumb-list">
              ${
                state.sideMode === "outline"
                  ? state.deck.slides
                      .map(
                        (sl, i) =>
                          `<div class="np-ppt-outline-row ${i === state.slideIdx ? "active" : ""}" data-slide-idx="${i}">
                            <span style="font-family:monospace;opacity:0.6;flex-shrink:0">${i + 1}</span>
                            <span style="overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">${escHtml(
                              getSlideTitle(sl, i)
                            )}</span>
                          </div>`
                      )
                      .join("")
                  : state.deck.slides
                      .map(
                        (sl, i) => `
                        <div class="np-ppt-thumb-item ${i === state.slideIdx ? "active" : ""}" data-slide-idx="${i}">
                          <span class="np-ppt-thumb-idx">${i + 1}</span>
                          <div class="np-ppt-thumb" style="background:${escHtml(sl.bg)}">
                            ${renderSlideElementsHtml(sl, 174, 98, false)}
                          </div>
                        </div>`
                      )
                      .join("")
              }
            </div>
            <div class="np-ppt-thumb-acts">
              <button class="np-ppt-btn" data-act="add-slide" title="${ctx.isZh ? "新建页" : "Add Slide"}">+页</button>
              <button class="np-ppt-btn" data-act="move-up" ${state.slideIdx === 0 ? "disabled" : ""} title="${ctx.isZh ? "上移" : "Move Up"}">↑</button>
              <button class="np-ppt-btn" data-act="move-down" ${state.slideIdx >= state.deck.slides.length - 1 ? "disabled" : ""} title="${ctx.isZh ? "下移" : "Move Down"}">↓</button>
              <button class="np-ppt-btn" data-act="del-slide" ${state.deck.slides.length <= 1 ? "disabled" : ""} title="${ctx.isZh ? "删除" : "Delete"}">✕</button>
            </div>
          </aside>

          <div class="np-ppt-stage-col">
            <div class="np-ppt-stage-wrap" id="np-ppt-stage-wrap">
              ${
                state.loading
                  ? `<div style="color:var(--text-muted)">${ctx.isZh ? "正在高保真解析 PPT 演示文稿..." : "Loading presentation..."}</div>`
                  : `<div class="np-ppt-slide" id="np-ppt-slide" style="width:${stageSize.w}px;height:${stageSize.h}px;background:${escHtml(slide.bg)}">
                      ${renderSlideElementsHtml(slide, stageSize.w, stageSize.h, true)}
                    </div>`
              }
            </div>
            ${
              state.showNotes
                ? `<div class="np-ppt-notes">
                    <textarea id="np-ppt-notes" placeholder="${ctx.isZh ? "点击此处输入当前页演讲者备注..." : "Speaker notes..."}">${escHtml(slide.notes || "")}</textarea>
                  </div>`
                : ""
            }
          </div>
        </div>

        <div class="np-ppt-footer">
          <div style="display:flex;align-items:center;gap:12px">
            <span>${ctx.isZh ? `幻灯片 ${state.slideIdx + 1} / ${state.deck.slides.length}` : `Slide ${state.slideIdx + 1} / ${state.deck.slides.length}`}</span>
            <button class="np-ppt-btn ${state.showNotes ? "active" : ""}" data-act="toggle-notes">${ctx.isZh ? "备注" : "Notes"}</button>
          </div>
          <div style="display:flex;align-items:center;gap:5px">
            <button class="np-ppt-btn" data-act="zoom-fit">${ctx.isZh ? "适应窗口" : "Fit"}</button>
            <button class="np-ppt-btn" data-act="zoom-out">−</button>
            <span style="font-family:monospace;min-width:40px;text-align:center">${Math.round(state.zoom * 100)}%</span>
            <button class="np-ppt-btn" data-act="zoom-in">+</button>
          </div>
        </div>
        ${presentOverlay}
      </div>
    `;

    const thumbListNow = container.querySelector(".np-ppt-thumb-list");
    if (thumbListNow) thumbListNow.scrollTop = prevThumbScroll;

    // Ctrl / Cmd + Wheel zoom on stage!
    const stageWrap = container.querySelector("#np-ppt-stage-wrap");
    stageWrap?.addEventListener(
      "wheel",
      (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        state.zoom = Math.max(0.4, Math.min(2.2, Math.round((state.zoom + delta) * 10) / 10));
        render();
      },
      { passive: false }
    );

    // Ribbon & sidebar tabs
    container.querySelectorAll("[data-rtab]").forEach((b) =>
      b.addEventListener("click", () => {
        state.ribbonTab = b.getAttribute("data-rtab");
        render();
      })
    );
    container.querySelectorAll("[data-side]").forEach((b) =>
      b.addEventListener("click", () => {
        state.sideMode = b.getAttribute("data-side");
        render();
      })
    );

    // Actions
    container.querySelector('[data-act="save-as"]')?.addEventListener("click", () => saveDeck(true));
    container.querySelector('[data-act="present"]')?.addEventListener("click", () => {
      state.presenting = true;
      state.editingElId = null;
      render();
    });
    container.querySelector('[data-act="undo"]')?.addEventListener("click", doUndo);
    container.querySelector('[data-act="redo"]')?.addEventListener("click", doRedo);
    container.querySelector('[data-act="toggle-notes"]')?.addEventListener("click", () => {
      state.showNotes = !state.showNotes;
      render();
    });
    container.querySelector('[data-act="zoom-fit"]')?.addEventListener("click", () => {
      state.zoom = 1;
      render();
    });
    container.querySelector('[data-act="zoom-in"]')?.addEventListener("click", () => {
      state.zoom = Math.min(2.2, Math.round((state.zoom + 0.1) * 10) / 10);
      render();
    });
    container.querySelector('[data-act="zoom-out"]')?.addEventListener("click", () => {
      state.zoom = Math.max(0.4, Math.round((state.zoom - 0.1) * 10) / 10);
      render();
    });

    // Insert elements
    container.querySelector('[data-act="add-text"]')?.addEventListener("click", () => {
      pushUndo();
      const id = `el_${Date.now()}`;
      slide.elements.push({
        id,
        kind: "text",
        x: 15,
        y: 22,
        w: 48,
        h: 14,
        bg: "transparent",
        borderColor: null,
        borderWidthPt: 0,
        prst: "rect",
        vAlign: "flex-start",
        paragraphs: [
          {
            align: "left",
            runs: [{ text: ctx.isZh ? "双击编辑文本" : "Double-click to edit", fontSizePt: 20, bold: false, italic: false, underline: false, color: "#0F172A" }],
          },
        ],
      });
      state.selectedElId = id;
      render();
    });
    container.querySelector('[data-act="add-shape"]')?.addEventListener("click", () => {
      pushUndo();
      const id = `el_${Date.now()}`;
      slide.elements.push({
        id,
        kind: "shape",
        x: 20,
        y: 28,
        w: 36,
        h: 22,
        bg: "#1D4ED8",
        borderColor: "#60A5FA",
        borderWidthPt: 1,
        prst: "roundRect",
        radiusRatio: 0.14,
        vAlign: "center",
        paragraphs: [
          {
            align: "center",
            runs: [{ text: ctx.isZh ? "重点卡片内容" : "Card Title", fontSizePt: 18, bold: true, italic: false, underline: false, color: "#FFFFFF" }],
          },
        ],
      });
      state.selectedElId = id;
      render();
    });
    container.querySelector('[data-act="add-line"]')?.addEventListener("click", () => {
      pushUndo();
      const id = `el_${Date.now()}`;
      slide.elements.push({
        id,
        kind: "line",
        x: 12,
        y: 48,
        w: 36,
        h: 0.4,
        borderColor: "#F97316",
        borderWidthPt: 2.5,
      });
      state.selectedElId = id;
      render();
    });
    container.querySelector('[data-act="add-table"]')?.addEventListener("click", () => {
      pushUndo();
      const id = `el_${Date.now()}`;
      const mkCell = (t, bg, bold, color) => ({
        colSpan: 1,
        rowSpan: 1,
        bg,
        paragraphs: [{ align: "left", runs: [{ text: t, fontSizePt: 13, bold, italic: false, underline: false, color }] }],
      });
      slide.elements.push({
        id,
        kind: "table",
        x: 12,
        y: 26,
        w: 76,
        h: 36,
        rows: [
          [mkCell("维度", "#1E3A8A", true, "#FFFFFF"), mkCell("方案说明", "#1E3A8A", true, "#FFFFFF"), mkCell("备注", "#1E3A8A", true, "#FFFFFF")],
          [mkCell("项目 1", "#F8FAFC", false, "#0F172A"), mkCell("核心能力描述", "#F8FAFC", false, "#0F172A"), mkCell("已就绪", "#F8FAFC", false, "#059669")],
          [mkCell("项目 2", "#FFFFFF", false, "#0F172A"), mkCell("扩展能力描述", "#FFFFFF", false, "#0F172A"), mkCell("规划中", "#FFFFFF", false, "#64748B")],
        ],
      });
      state.selectedElId = id;
      render();
    });
    container.querySelector('[data-act="add-image"]')?.addEventListener("click", async () => {
      const p = await ctx.workspace.pickFile(ctx.isZh ? "插入图片到幻灯片" : "Insert Image", [
        "png", "jpg", "jpeg", "gif", "webp",
      ]);
      if (!p) return;
      try {
        const b64 = await ctx.workspace.readFileBase64(p);
        pushUndo();
        const id = `el_${Date.now()}`;
        slide.elements.push({
          id,
          kind: "image",
          x: 24,
          y: 20,
          w: 44,
          h: 48,
          imageDataUrl: `data:${mimeForPath(p)};base64,${b64}`,
        });
        state.selectedElId = id;
        render();
      } catch (err) {
        ctx.ui.notify(String(err));
      }
    });

    // Slide background & theme presets
    container.querySelector("#np-ppt-slide-bg")?.addEventListener("change", (e) => {
      pushUndo();
      slide.bg = e.target.value;
      render();
    });
    container.querySelectorAll("[data-preset-bg]").forEach((btn) =>
      btn.addEventListener("click", () => {
        pushUndo();
        slide.bg = btn.getAttribute("data-preset-bg");
        render();
      })
    );

    // Selected element style controls (applies across runs cleanly)
    if (sel) {
      const mutateRuns = (fn) => {
        if (!sel.paragraphs) return;
        pushUndo();
        sel.paragraphs.forEach((p) => p.runs.forEach(fn));
        render();
      };
      container.querySelector("#np-ppt-fsize")?.addEventListener("change", (e) => {
        const sz = Number(e.target.value);
        mutateRuns((r) => (r.fontSizePt = sz));
      });
      container.querySelector('[data-act="el-bold"]')?.addEventListener("click", () => {
        const next = !selRun?.bold;
        mutateRuns((r) => (r.bold = next));
      });
      container.querySelector('[data-act="el-italic"]')?.addEventListener("click", () => {
        const next = !selRun?.italic;
        mutateRuns((r) => (r.italic = next));
      });
      container.querySelector('[data-act="el-under"]')?.addEventListener("click", () => {
        const next = !selRun?.underline;
        mutateRuns((r) => (r.underline = next));
      });
      container.querySelectorAll("[data-el-align]").forEach((btn) =>
        btn.addEventListener("click", () => {
          if (!sel.paragraphs) return;
          pushUndo();
          const a = btn.getAttribute("data-el-align");
          sel.paragraphs.forEach((p) => (p.align = a));
          render();
        })
      );
      container.querySelector("#np-ppt-el-fg")?.addEventListener("change", (e) => {
        const c = e.target.value;
        mutateRuns((r) => (r.color = c));
      });
      container.querySelector("#np-ppt-el-bg")?.addEventListener("change", (e) => {
        pushUndo();
        sel.bg = e.target.value;
        render();
      });
      container.querySelector('[data-act="del-el"]')?.addEventListener("click", () => {
        pushUndo();
        slide.elements = slide.elements.filter((x) => x.id !== sel.id);
        state.selectedElId = null;
        state.editingElId = null;
        render();
      });
    }

    // Slide management
    container.querySelectorAll("[data-slide-idx]").forEach((el) =>
      el.addEventListener("click", () => {
        state.slideIdx = Number(el.getAttribute("data-slide-idx"));
        state.selectedElId = null;
        state.editingElId = null;
        render();
      })
    );
    container.querySelectorAll('[data-act="add-slide"]').forEach((b) =>
      b.addEventListener("click", () => {
        pushUndo();
        state.deck.slides.splice(state.slideIdx + 1, 0, {
          bg: "#FFFFFF",
          notes: "",
          elements: [
            {
              id: `el_${Date.now()}`,
              kind: "text",
              x: 8,
              y: 10,
              w: 84,
              h: 14,
              bg: "transparent",
              borderColor: null,
              borderWidthPt: 0,
              prst: "rect",
              vAlign: "flex-start",
              paragraphs: [
                {
                  align: "left",
                  runs: [{ text: ctx.isZh ? "新建幻灯片标题" : "Slide Title", fontSizePt: 28, bold: true, italic: false, underline: false, color: "#0F172A" }],
                },
              ],
            },
          ],
        });
        state.slideIdx += 1;
        state.selectedElId = null;
        render();
      })
    );
    container.querySelector('[data-act="dup-slide"]')?.addEventListener("click", () => {
      pushUndo();
      const copy = JSON.parse(JSON.stringify(slide));
      copy.elements.forEach((e, i) => (e.id = `el_${Date.now()}_${i}`));
      state.deck.slides.splice(state.slideIdx + 1, 0, copy);
      state.slideIdx += 1;
      render();
    });
    container.querySelector('[data-act="move-up"]')?.addEventListener("click", () => {
      if (state.slideIdx <= 0) return;
      pushUndo();
      const [s] = state.deck.slides.splice(state.slideIdx, 1);
      state.deck.slides.splice(state.slideIdx - 1, 0, s);
      state.slideIdx -= 1;
      render();
    });
    container.querySelector('[data-act="move-down"]')?.addEventListener("click", () => {
      if (state.slideIdx >= state.deck.slides.length - 1) return;
      pushUndo();
      const [s] = state.deck.slides.splice(state.slideIdx, 1);
      state.deck.slides.splice(state.slideIdx + 1, 0, s);
      state.slideIdx += 1;
      render();
    });
    container.querySelector('[data-act="del-slide"]')?.addEventListener("click", () => {
      if (state.deck.slides.length <= 1) return;
      pushUndo();
      state.deck.slides.splice(state.slideIdx, 1);
      state.slideIdx = Math.max(0, Math.min(state.slideIdx, state.deck.slides.length - 1));
      state.selectedElId = null;
      render();
    });

    container.querySelector("#np-ppt-notes")?.addEventListener("input", (e) => {
      slide.notes = e.target.value;
      markDirty(true);
    });

    // Canvas element select, drag-move, drag-resize & double-click inline text edit
    const slideDom = container.querySelector("#np-ppt-slide");
    slideDom?.addEventListener("mousedown", (e) => {
      if (e.target === slideDom) {
        state.selectedElId = null;
        state.editingElId = null;
        render();
      }
    });

    slideDom?.querySelectorAll(".np-ppt-el").forEach((domEl) => {
      const id = domEl.getAttribute("data-el-id");
      const item = slide.elements.find((x) => x.id === id);
      if (!item) return;

      domEl.addEventListener("dblclick", (e) => {
        if (!item.paragraphs) return;
        e.stopPropagation();
        state.selectedElId = id;
        state.editingElId = id;
        render();
        container.querySelector(`[data-el-text="${id}"]`)?.focus();
      });

      domEl.addEventListener("mousedown", (e) => {
        if (e.target.closest("[data-resize-el]")) return;
        if (state.editingElId === id) return;
        e.stopPropagation();
        if (state.selectedElId !== id) {
          state.selectedElId = id;
          state.editingElId = null;
          render();
          return;
        }
        const rect = slideDom.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const origX = item.x;
        const origY = item.y;
        let moved = false;
        const onMove = (ev) => {
          const dxPct = ((ev.clientX - startX) / rect.width) * 100;
          const dyPct = ((ev.clientY - startY) / rect.height) * 100;
          if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 3) {
            pushUndo();
            moved = true;
          }
          if (!moved) return;
          item.x = Math.max(-5, Math.min(98, origX + dxPct));
          item.y = Math.max(-5, Math.min(98, origY + dyPct));
          domEl.style.left = `${item.x}%`;
          domEl.style.top = `${item.y}%`;
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          if (moved) render();
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      });
    });

    slideDom?.querySelectorAll("[data-resize-el]").forEach((handle) => {
      const id = handle.getAttribute("data-resize-el");
      const item = slide.elements.find((x) => x.id === id);
      if (!item) return;
      handle.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = slideDom.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const origW = item.w;
        const origH = item.h;
        pushUndo();
        const domEl = slideDom.querySelector(`[data-el-id="${id}"]`);
        const onMove = (ev) => {
          item.w = Math.max(4, Math.min(100 - item.x, origW + ((ev.clientX - startX) / rect.width) * 100));
          item.h = Math.max(3, Math.min(100 - item.y, origH + ((ev.clientY - startY) / rect.height) * 100));
          if (domEl) {
            domEl.style.width = `${item.w}%`;
            domEl.style.height = `${item.h}%`;
          }
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          render();
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      });
    });

    // Save edited rich text back into paragraphs while preserving per-paragraph style!
    if (state.editingElId) {
      const edEl = container.querySelector(`[data-el-text="${state.editingElId}"]`);
      const item = slide.elements.find((x) => x.id === state.editingElId);
      edEl?.addEventListener("blur", () => {
        if (item && edEl) {
          const lines = edEl.innerText.split("\n");
          const prevParas = item.paragraphs || [];
          const fallbackRun = prevParas[0]?.runs?.[0] || {
            fontSizePt: 16,
            bold: false,
            italic: false,
            underline: false,
            color: "#0F172A",
          };
          item.paragraphs = lines.map((ln, idx) => {
            const oldP = prevParas[idx];
            const oldRun = oldP?.runs?.[0] || fallbackRun;
            // Preserve multi-run split if line text wasn't modified
            const oldCombined = oldP ? oldP.runs.map((r) => r.text).join("") : null;
            if (oldP && oldCombined === ln) return oldP;
            return {
              align: oldP?.align || prevParas[0]?.align || "left",
              spaceAfterPt: oldP?.spaceAfterPt || 0,
              runs: [{ ...oldRun, text: ln }],
            };
          });
          markDirty(true);
        }
        state.editingElId = null;
        render();
      });
    }

    // Presentation HUD bindings
    if (state.presenting) {
      container.querySelector('[data-pres="prev"]')?.addEventListener("click", () => {
        state.slideIdx = Math.max(0, state.slideIdx - 1);
        render();
      });
      container.querySelector('[data-pres="next"]')?.addEventListener("click", () => {
        state.slideIdx = Math.min(state.deck.slides.length - 1, state.slideIdx + 1);
        render();
      });
      container.querySelector('[data-pres="laser"]')?.addEventListener("click", () => {
        state.laserOn = !state.laserOn;
        render();
      });
      container.querySelector('[data-pres="exit"]')?.addEventListener("click", () => {
        state.presenting = false;
        state.laserOn = false;
        render();
      });
      const presEl = container.querySelector("#np-ppt-present");
      presEl?.addEventListener("mousemove", (e) => {
        const laser = container.querySelector("#np-ppt-laser");
        if (laser) {
          laser.style.left = `${e.clientX}px`;
          laser.style.top = `${e.clientY}px`;
        }
      });
    }
  };

  const onWindowKey = (e) => {
    if (container.offsetParent === null) return;
    if (state.presenting) {
      if (e.key === "Escape") {
        e.preventDefault();
        state.presenting = false;
        state.laserOn = false;
        render();
      } else if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") {
        e.preventDefault();
        if (state.slideIdx < state.deck.slides.length - 1) {
          state.slideIdx++;
          render();
        }
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        if (state.slideIdx > 0) {
          state.slideIdx--;
          render();
        }
      }
      return;
    }
    if (e.key === "F5") {
      e.preventDefault();
      state.presenting = true;
      render();
    }
  };

  const onHostSave = (ev) => {
    if (ev.detail?.path && ev.detail.path === state.filePath) {
      saveDeck(false);
    }
  };
  const onResize = () => {
    if (!state.editingElId) render();
  };

  window.addEventListener("keydown", onWindowKey);
  window.addEventListener("np-office-save", onHostSave);
  window.addEventListener("resize", onResize);

  if (initialFilePath) {
    render();
    ctx.office
      .readZip(initialFilePath, true)
      .then((entries) => {
        state.deck = parsePptxEntries(entries, ctx.isZh);
        state.slideIdx = 0;
        state.loading = false;
        markDirty(false);
        render();
      })
      .catch((err) => {
        state.loading = false;
        ctx.ui.notify(ctx.isZh ? `打开 PPT 失败: ${err}` : String(err));
        render();
      });
  } else {
    render();
  }

  return () => {
    window.removeEventListener("keydown", onWindowKey);
    window.removeEventListener("np-office-save", onHostSave);
    window.removeEventListener("resize", onResize);
  };
}

export function activate(ctx) {
  ctx.ui.registerToolbarAction({
    id: "new-ppt",
    label: ctx.isZh ? "PPT 演示工作室（新建演示文稿）" : "PPT Studio (New Deck)",
    icon: "ppt",
    onClick: () => ctx.ui.openPanel("ppt-studio-blank"),
  });

  ctx.ui.registerPanel({
    id: "ppt-studio-blank",
    title: ctx.isZh ? "PPT 演示文稿" : "Presentation",
    render(container) {
      return mountPptWorkspace(ctx, container, null);
    },
  });

  ctx.ui.registerFileHandler({
    id: "pptx-handler",
    extensions: ["pptx"],
    render(container, fileCtx) {
      return mountPptWorkspace(ctx, container, fileCtx.filePath, {
        setDirty: fileCtx.setDirty,
        updateFilePath: fileCtx.updateFilePath,
      });
    },
  });

  ctx.ui.registerContextMenuAction({
    id: "open-in-ppt",
    label: ctx.isZh ? "在 PPT 演示工作室中打开" : "Open in PPT Studio",
    icon: "ppt",
    scopes: ["sidebar-file", "tab"],
    extensions: ["pptx"],
    onClick: (target) => {
      if (target.path) ctx.editor.openFile(target.path);
    },
  });
}

export function deactivate() {}
