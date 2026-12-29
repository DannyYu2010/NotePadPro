// Word Studio v1.2.0 — High-Fidelity Lightweight OOXML Engine
// Supports styles.xml cascade, theme1.xml colors, cell/paragraph shading (<w:shd>), borders (<w:pBdr>/<w:tcBorders>),
// table column widths (<w:tblGrid>), vMerge/gridSpan, first-page-different headers (<w:titlePg/>),
// real DOM-height pagination with cross-page table splitting + repeating headers, and lossless XML text patch save.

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
  if (!parent) return out;
  const all = parent.getElementsByTagName("*");
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) out.push(all[i]);
  }
  return out;
}

function directChildrenByLocal(el, localName) {
  const out = [];
  if (!el) return out;
  for (let i = 0; i < el.children.length; i++) {
    if (el.children[i].localName === localName) out.push(el.children[i]);
  }
  return out;
}

function wAttr(el, name) {
  if (!el) return null;
  const v = el.getAttribute(`w:${name}`);
  if (v !== null) return v;
  return el.getAttribute(name);
}

function rAttr(el, name) {
  if (!el) return null;
  return (
    el.getAttribute(`r:${name}`) ||
    el.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", name) ||
    el.getAttribute(name)
  );
}

function mimeForPath(name) {
  const low = (name || "").toLowerCase();
  if (low.endsWith(".jpg") || low.endsWith(".jpeg")) return "image/jpeg";
  if (low.endsWith(".gif")) return "image/gif";
  if (low.endsWith(".webp")) return "image/webp";
  if (low.endsWith(".svg")) return "image/svg+xml";
  return "image/png";
}

function rgbToHex(color) {
  if (!color) return null;
  const s = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.slice(1).toUpperCase();
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s);
  if (!m) return null;
  return [m[1], m[2], m[3]]
    .map((v) => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function twipsToPt(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n / 20) * 10) / 10;
}

function twipsToPx(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n / 15) * 10) / 10;
}

function applyHexTintShade(hex6, tintHex, shadeHex) {
  if (!/^[0-9a-fA-F]{6}$/.test(hex6)) return null;
  let r = parseInt(hex6.slice(0, 2), 16);
  let g = parseInt(hex6.slice(2, 4), 16);
  let b = parseInt(hex6.slice(4, 6), 16);
  if (tintHex && /^[0-9a-fA-F]{2}$/.test(tintHex)) {
    const t = parseInt(tintHex, 16) / 255;
    r = Math.round(r * t + 255 * (1 - t));
    g = Math.round(g * t + 255 * (1 - t));
    b = Math.round(b * t + 255 * (1 - t));
  }
  if (shadeHex && /^[0-9a-fA-F]{2}$/.test(shadeHex)) {
    const s = parseInt(shadeHex, 16) / 255;
    r = Math.round(r * s);
    g = Math.round(g * s);
    b = Math.round(b * s);
  }
  return `#${[r, g, b].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, "0")).join("")}`;
}

function isDarkHexColor(hex) {
  if (!hex) return false;
  const clean = hex.replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 138;
}

function resolveOoxmlColor(val, themeColor, themeTint, themeShade, themeColors) {
  if (val && /^[0-9a-fA-F]{6}$/.test(val)) {
    return `#${val.toUpperCase()}`;
  }
  if (themeColor && themeColors && themeColors[themeColor]) {
    return applyHexTintShade(themeColors[themeColor], themeTint, themeShade) || `#${themeColors[themeColor]}`;
  }
  return null;
}

function parseThemeColors(themeXml) {
  const map = {
    dk1: "000000",
    lt1: "FFFFFF",
    dk2: "1F497D",
    lt2: "EEECE1",
    accent1: "1E3A8A",
    accent2: "C0504D",
    accent3: "9BBB59",
    accent4: "8064A2",
    accent5: "4BACC6",
    accent6: "F79646",
    hlink: "2563EB",
    folHlink: "7C3AED",
    text1: "000000",
    background1: "FFFFFF",
    text2: "1F497D",
    background2: "EEECE1",
  };
  if (!themeXml) return map;
  const tDoc = new DOMParser().parseFromString(themeXml, "application/xml");
  const clrScheme = getByLocal(tDoc, "clrScheme")[0];
  if (!clrScheme) return map;
  for (let i = 0; i < clrScheme.children.length; i++) {
    const ch = clrScheme.children[i];
    const key = ch.localName;
    const srgb = directChildrenByLocal(ch, "srgbClr")[0];
    const sys = directChildrenByLocal(ch, "sysClr")[0];
    const hex = srgb?.getAttribute("val") || sys?.getAttribute("lastClr");
    if (hex && /^[0-9a-fA-F]{6}$/.test(hex)) {
      map[key] = hex.toUpperCase();
    }
  }
  map.text1 = map.dk1;
  map.background1 = map.lt1;
  map.text2 = map.dk2;
  map.background2 = map.lt2;
  return map;
}

function parseBorderSpec(el, themeColors, defaultAutoColor = "#cbd5e1") {
  if (!el) return null;
  const val = (wAttr(el, "val") || "").toLowerCase();
  if (!val || val === "none" || val === "nil") {
    return { none: true, css: "none" };
  }
  const szRaw = Number(wAttr(el, "sz") || "4");
  const px = Math.max(0.75, Math.min(8, Math.round((szRaw / 6) * 10) / 10));
  const style =
    val.includes("dash") ? "dashed" : val.includes("dot") ? "dotted" : val === "double" ? "double" : "solid";
  const color =
    resolveOoxmlColor(
      wAttr(el, "color"),
      wAttr(el, "themeColor"),
      wAttr(el, "themeTint"),
      wAttr(el, "themeShade"),
      themeColors
    ) || defaultAutoColor;
  const spacePt = Number(wAttr(el, "space") || "0");
  return { none: false, css: `${px}px ${style} ${color}`, spacePt, px, color };
}

function parseBordersGroup(bdrContainer, themeColors, defaultAutoColor = "#cbd5e1") {
  if (!bdrContainer) return null;
  const out = {};
  for (const side of ["top", "bottom", "left", "right", "insideH", "insideV"]) {
    const el = directChildrenByLocal(bdrContainer, side)[0];
    if (el) {
      out[side] = parseBorderSpec(el, themeColors, defaultAutoColor);
    }
  }
  return Object.keys(out).length ? out : null;
}

function parseShading(shdEl, themeColors) {
  if (!shdEl) return null;
  const val = (wAttr(shdEl, "val") || "").toLowerCase();
  if (val === "nil") return null;
  const fill = wAttr(shdEl, "fill");
  if (fill && fill.toLowerCase() === "none") return null;
  const resolved = resolveOoxmlColor(
    fill && fill.toLowerCase() !== "auto" ? fill : null,
    wAttr(shdEl, "themeFill"),
    wAttr(shdEl, "themeFillTint"),
    wAttr(shdEl, "themeFillShade"),
    themeColors
  );
  return resolved;
}

function parseCellMargins(marEl) {
  if (!marEl) return null;
  const out = {};
  for (const side of ["top", "bottom", "left", "right"]) {
    const el = directChildrenByLocal(marEl, side)[0];
    if (el) {
      const w = wAttr(el, "w");
      if (w !== null) out[side] = twipsToPt(w);
    }
  }
  return Object.keys(out).length ? out : null;
}

function parseRunProps(rPrEl, themeColors) {
  const r = {};
  if (!rPrEl) return r;
  const rStyleEl = directChildrenByLocal(rPrEl, "rStyle")[0];
  if (rStyleEl) r.rStyle = wAttr(rStyleEl, "val");

  const bEl = directChildrenByLocal(rPrEl, "b")[0];
  if (bEl) {
    const bv = wAttr(bEl, "val");
    r.bold = bv !== "0" && bv !== "false";
  }
  const iEl = directChildrenByLocal(rPrEl, "i")[0];
  if (iEl) {
    const iv = wAttr(iEl, "val");
    r.italic = iv !== "0" && iv !== "false";
  }
  const uEl = directChildrenByLocal(rPrEl, "u")[0];
  if (uEl) {
    const uv = wAttr(uEl, "val");
    r.underline = uv !== "none" && uv !== "0";
  }
  const sEl = directChildrenByLocal(rPrEl, "strike")[0];
  if (sEl) {
    const sv = wAttr(sEl, "val");
    r.strike = sv !== "0" && sv !== "false";
  }
  const vaEl = directChildrenByLocal(rPrEl, "vertAlign")[0];
  if (vaEl) r.vertAlign = wAttr(vaEl, "val") || "";

  const cEl = directChildrenByLocal(rPrEl, "color")[0];
  if (cEl) {
    const rawC = wAttr(cEl, "val");
    if (rawC && rawC.toLowerCase() === "auto") {
      r.color = "auto";
    } else {
      const resolvedC = resolveOoxmlColor(
        rawC,
        wAttr(cEl, "themeColor"),
        wAttr(cEl, "themeTint"),
        wAttr(cEl, "themeShade"),
        themeColors
      );
      if (resolvedC) r.color = resolvedC;
    }
  }

  const hiEl = directChildrenByLocal(rPrEl, "highlight")[0];
  if (hiEl) {
    const hv = (wAttr(hiEl, "val") || "").toLowerCase();
    if (hv && hv !== "none") {
      const map = {
        yellow: "#fef08a",
        green: "#bbf7d0",
        cyan: "#bae6fd",
        magenta: "#f5d0fe",
        red: "#fecaca",
        blue: "#bfdbfe",
        lightgray: "#e2e8f0",
        darkgray: "#cbd5e1",
      };
      r.bg = map[hv] || "#fef08a";
    }
  }
  const shdEl = directChildrenByLocal(rPrEl, "shd")[0];
  if (shdEl && !r.bg) {
    const bg = parseShading(shdEl, themeColors);
    if (bg) r.bg = bg;
  }

  const szEl = directChildrenByLocal(rPrEl, "sz")[0];
  if (szEl) {
    const szVal = parseInt(wAttr(szEl, "val") || "0", 10);
    if (szVal > 0) r.fontSizePt = szVal / 2;
  }

  const rfEl = directChildrenByLocal(rPrEl, "rFonts")[0];
  if (rfEl) {
    const eastAsia = wAttr(rfEl, "eastAsia");
    const ascii = wAttr(rfEl, "ascii") || wAttr(rfEl, "hAnsi");
    const list = [];
    if (ascii) list.push(`"${ascii}"`);
    if (eastAsia && eastAsia !== ascii) list.push(`"${eastAsia}"`);
    if (list.length) r.fontFamily = list.join(", ");
  }

  return r;
}

function parseParaProps(pPrEl, themeColors) {
  const p = {};
  if (!pPrEl) return p;

  const pStyle = directChildrenByLocal(pPrEl, "pStyle")[0];
  if (pStyle) p.styleId = wAttr(pStyle, "val") || "";

  const olEl = directChildrenByLocal(pPrEl, "outlineLvl")[0];
  if (olEl) {
    const v = parseInt(wAttr(olEl, "val") || "", 10);
    if (Number.isFinite(v) && v >= 0 && v <= 5) p.outlineLvl = v;
  }

  const jc = directChildrenByLocal(pPrEl, "jc")[0];
  if (jc) {
    const jv = (wAttr(jc, "val") || "").toLowerCase();
    if (jv === "center" || jv === "right" || jv === "left" || jv === "both" || jv === "justify") {
      p.align = jv === "both" ? "justify" : jv;
    }
  }

  const sp = directChildrenByLocal(pPrEl, "spacing")[0];
  if (sp) {
    const before = wAttr(sp, "before");
    const after = wAttr(sp, "after");
    const line = wAttr(sp, "line");
    const lineRule = (wAttr(sp, "lineRule") || "auto").toLowerCase();
    if (before !== null) p.spaceBeforePt = twipsToPt(before);
    if (after !== null) p.spaceAfterPt = twipsToPt(after);
    if (line !== null) {
      const ln = Number(line);
      if (lineRule === "exact" || lineRule === "atleast") {
        p.lineHeightCss = `${twipsToPt(ln)}pt`;
      } else if (ln > 0) {
        p.lineHeightCss = String(Math.max(1.05, Math.min(3, Math.round((ln / 240) * 100) / 100)));
      }
    }
  }

  const ind = directChildrenByLocal(pPrEl, "ind")[0];
  if (ind) {
    const left = wAttr(ind, "left") ?? wAttr(ind, "start");
    const right = wAttr(ind, "right") ?? wAttr(ind, "end");
    const firstLine = wAttr(ind, "firstLine");
    const hanging = wAttr(ind, "hanging");
    if (left !== null) p.indLeftPt = twipsToPt(left);
    if (right !== null) p.indRightPt = twipsToPt(right);
    if (firstLine !== null) p.firstLinePt = twipsToPt(firstLine);
    if (hanging !== null) p.hangingPt = twipsToPt(hanging);
  }

  const pBdr = directChildrenByLocal(pPrEl, "pBdr")[0];
  if (pBdr) {
    const b = parseBordersGroup(pBdr, themeColors, "#1e3a8a");
    if (b) p.borders = b;
  }

  const shd = directChildrenByLocal(pPrEl, "shd")[0];
  if (shd) {
    const bg = parseShading(shd, themeColors);
    if (bg) p.bg = bg;
  }

  const numPr = directChildrenByLocal(pPrEl, "numPr")[0];
  if (numPr) {
    const numIdEl = directChildrenByLocal(numPr, "numId")[0];
    const ilvlEl = directChildrenByLocal(numPr, "ilvl")[0];
    const numId = numIdEl ? wAttr(numIdEl, "val") : null;
    if (numId && numId !== "0") {
      p.numId = numId;
      p.ilvl = parseInt(wAttr(ilvlEl, "val") || "0", 10) || 0;
    }
  }

  if (directChildrenByLocal(pPrEl, "pageBreakBefore").length > 0) {
    const pb = directChildrenByLocal(pPrEl, "pageBreakBefore")[0];
    if (wAttr(pb, "val") !== "0") p.pageBreakBefore = true;
  }
  if (directChildrenByLocal(pPrEl, "keepNext").length > 0) {
    const kn = directChildrenByLocal(pPrEl, "keepNext")[0];
    if (wAttr(kn, "val") !== "0") p.keepNext = true;
  }

  return p;
}

function parseStylesXml(stylesXml, themeColors) {
  const result = {
    defaultPPr: {},
    defaultRPr: { fontSizePt: 10.5 },
    defaultParagraphStyleId: null,
    defaultTableStyleId: null,
    styles: new Map(),
  };
  if (!stylesXml) return result;
  const sDoc = new DOMParser().parseFromString(stylesXml, "application/xml");

  const docDefaults = getByLocal(sDoc, "docDefaults")[0];
  if (docDefaults) {
    const rPrDef = getByLocal(docDefaults, "rPrDefault")[0];
    const pPrDef = getByLocal(docDefaults, "pPrDefault")[0];
    if (rPrDef) {
      const rPr = directChildrenByLocal(rPrDef, "rPr")[0];
      if (rPr) Object.assign(result.defaultRPr, parseRunProps(rPr, themeColors));
    }
    if (pPrDef) {
      const pPr = directChildrenByLocal(pPrDef, "pPr")[0];
      if (pPr) Object.assign(result.defaultPPr, parseParaProps(pPr, themeColors));
    }
  }

  for (const st of getByLocal(sDoc, "style")) {
    const id = wAttr(st, "styleId");
    if (!id) continue;
    const type = wAttr(st, "type") || "paragraph";
    const isDefault = wAttr(st, "default") === "1" || wAttr(st, "default") === "true";
    if (isDefault && type === "paragraph") result.defaultParagraphStyleId = id;
    if (isDefault && type === "table") result.defaultTableStyleId = id;
    const nameEl = directChildrenByLocal(st, "name")[0];
    const basedOnEl = directChildrenByLocal(st, "basedOn")[0];
    const pPrEl = directChildrenByLocal(st, "pPr")[0];
    const rPrEl = directChildrenByLocal(st, "rPr")[0];
    const tblPrEl = directChildrenByLocal(st, "tblPr")[0];
    const tcPrEl = directChildrenByLocal(st, "tcPr")[0];

    const tblStylePrs = {};
    for (const tsp of directChildrenByLocal(st, "tblStylePr")) {
      const tType = wAttr(tsp, "type");
      if (!tType) continue;
      const tspR = directChildrenByLocal(tsp, "rPr")[0];
      const tspTc = directChildrenByLocal(tsp, "tcPr")[0];
      tblStylePrs[tType] = {
        rPr: tspR ? parseRunProps(tspR, themeColors) : {},
        shd: tspTc ? parseShading(directChildrenByLocal(tspTc, "shd")[0], themeColors) : null,
        borders: tspTc ? parseBordersGroup(directChildrenByLocal(tspTc, "tcBorders")[0], themeColors) : null,
      };
    }

    result.styles.set(id, {
      id,
      type,
      name: (wAttr(nameEl, "val") || "").trim(),
      basedOn: wAttr(basedOnEl, "val") || null,
      pPr: pPrEl ? parseParaProps(pPrEl, themeColors) : {},
      rPr: rPrEl ? parseRunProps(rPrEl, themeColors) : {},
      tblBorders: tblPrEl ? parseBordersGroup(directChildrenByLocal(tblPrEl, "tblBorders")[0], themeColors) : null,
      tblCellMar: tblPrEl ? parseCellMargins(directChildrenByLocal(tblPrEl, "tblCellMar")[0]) : null,
      tblShd: tcPrEl ? parseShading(directChildrenByLocal(tcPrEl, "shd")[0], themeColors) : null,
      tblStylePrs,
    });
  }

  return result;
}

function resolveStyleChain(styleMap, styleId) {
  const chain = [];
  const seen = new Set();
  let cur = styleId;
  while (cur && !seen.has(cur) && styleMap.has(cur)) {
    seen.add(cur);
    const st = styleMap.get(cur);
    chain.unshift(st);
    cur = st.basedOn;
  }
  const mergedP = {};
  const mergedR = {};
  let name = "";
  for (const st of chain) {
    Object.assign(mergedP, st.pPr);
    if (st.pPr.borders) mergedP.borders = { ...(mergedP.borders || {}), ...st.pPr.borders };
    Object.assign(mergedR, st.rPr);
    if (st.name) name = st.name;
  }
  return { pPr: mergedP, rPr: mergedR, name };
}

function parseNumberingXml(numberingXml) {
  const numMap = new Map(); // numId -> abstractNumId
  const abstractMap = new Map(); // abstractNumId -> Map(ilvl -> { fmt, lvlText, start, indLeftPt })
  if (!numberingXml) return { numMap, abstractMap };
  const nDoc = new DOMParser().parseFromString(numberingXml, "application/xml");
  for (const abs of getByLocal(nDoc, "abstractNum")) {
    const absId = wAttr(abs, "abstractNumId");
    if (!absId) continue;
    const lvls = new Map();
    for (const lvl of directChildrenByLocal(abs, "lvl")) {
      const ilvl = parseInt(wAttr(lvl, "ilvl") || "0", 10) || 0;
      const fmt = (wAttr(directChildrenByLocal(lvl, "numFmt")[0], "val") || "bullet").toLowerCase();
      const lvlText = wAttr(directChildrenByLocal(lvl, "lvlText")[0], "val") || "•";
      const start = parseInt(wAttr(directChildrenByLocal(lvl, "start")[0], "val") || "1", 10) || 1;
      const pPr = directChildrenByLocal(lvl, "pPr")[0];
      const ind = pPr ? directChildrenByLocal(pPr, "ind")[0] : null;
      const indLeftPt = ind && wAttr(ind, "left") ? twipsToPt(wAttr(ind, "left")) : 18 * (ilvl + 1);
      lvls.set(ilvl, { fmt, lvlText, start, indLeftPt });
    }
    abstractMap.set(absId, lvls);
  }
  for (const num of getByLocal(nDoc, "num")) {
    const numId = wAttr(num, "numId");
    const absRef = wAttr(directChildrenByLocal(num, "abstractNumId")[0], "val");
    if (numId && absRef) numMap.set(numId, absRef);
  }
  return { numMap, abstractMap };
}

function detectHeadingLevel(styleId, styleName, outlineLvl) {
  if (typeof outlineLvl === "number" && outlineLvl >= 0 && outlineLvl <= 3) {
    return outlineLvl + 1;
  }
  const candidates = [styleId || "", styleName || ""];
  for (const raw of candidates) {
    const s = raw.trim().toLowerCase();
    if (!s) continue;
    if (/^(heading\s*1|标题\s*1|1|title)$/.test(s)) return 1;
    if (/^(heading\s*2|标题\s*2|2|subtitle)$/.test(s)) return 2;
    if (/^(heading\s*3|标题\s*3|3)$/.test(s)) return 3;
    if (/^(heading\s*4|标题\s*4|4)$/.test(s)) return 4;
  }
  return 0;
}

// ==================== OOXML (.docx) High-Fidelity Reader ====================

function parseDocxRich(entries) {
  const textByName = new Map();
  const binByName = new Map();
  for (const e of entries) {
    if (e.isBinary && e.base64) binByName.set(e.name, e.base64);
    else if (e.text) textByName.set(e.name, e.text);
  }

  const docXml = textByName.get("word/document.xml");
  if (!docXml) {
    return {
      blocks: [{ html: "<p><br/></p>", pageBreakBefore: false, hasHardPageBreak: false, keepNext: false, isTable: false }],
      section: {
        pageWpx: 794,
        pageHpx: 1123,
        orientation: "portrait",
        padTopPx: 72,
        padRightPx: 72,
        padBottomPx: 72,
        padLeftPx: 72,
        differentFirstPage: false,
        defaultHeaderText: "",
        firstHeaderText: "",
        defaultFooterText: "",
        firstFooterText: "",
      },
    };
  }

  const themeColors = parseThemeColors(textByName.get("word/theme/theme1.xml"));
  const stylesInfo = parseStylesXml(textByName.get("word/styles.xml"), themeColors);
  const numberingInfo = parseNumberingXml(textByName.get("word/numbering.xml"));

  const relMap = new Map();
  const relsXml = textByName.get("word/_rels/document.xml.rels");
  if (relsXml) {
    const rDoc = new DOMParser().parseFromString(relsXml, "application/xml");
    for (const rel of getByLocal(rDoc, "Relationship")) {
      const id = rel.getAttribute("Id");
      let target = (rel.getAttribute("Target") || "").replace(/^\/+/, "");
      if (!target.startsWith("word/") && !target.startsWith("http")) target = `word/${target}`;
      if (id) relMap.set(id, target);
    }
  }

  const extractHeaderFooterText = (xmlName) => {
    const xml = xmlName ? textByName.get(xmlName) : null;
    if (!xml) return "";
    const hfDoc = new DOMParser().parseFromString(xml, "application/xml");
    // Strip PAGE / NUMPAGES field codes cleanly so footer doesn't show "PAGE 1 NUMPAGES"
    const ps = getByLocal(hfDoc, "p");
    const lines = [];
    for (const p of ps) {
      let inFieldCode = false;
      let txt = "";
      for (const r of directChildrenByLocal(p, "r")) {
        for (let i = 0; i < r.children.length; i++) {
          const ch = r.children[i];
          if (ch.localName === "fldChar") {
            const ft = wAttr(ch, "fldCharType");
            if (ft === "begin") inFieldCode = true;
            else if (ft === "separate" || ft === "end") inFieldCode = false;
          } else if (ch.localName === "t" && !inFieldCode) {
            txt += ch.textContent || "";
          }
        }
      }
      const cleaned = txt.replace(/\s+/g, " ").trim();
      if (cleaned) lines.push(cleaned);
    }
    return lines.join(" · ").trim();
  };

  const doc = new DOMParser().parseFromString(docXml, "application/xml");
  const body = getByLocal(doc, "body")[0];
  if (!body) {
    return { blocks: [], section: { pageWpx: 794, pageHpx: 1123, orientation: "portrait", padTopPx: 72, padRightPx: 72, padBottomPx: 72, padLeftPx: 72, differentFirstPage: false, defaultHeaderText: "", firstHeaderText: "", defaultFooterText: "", firstFooterText: "" } };
  }

  // Parse final <w:sectPr> for real page size, margins, header/footer dist, docGrid linePitch & titlePg!
  const sectPrList = getByLocal(body, "sectPr");
  const sectPr = sectPrList[sectPrList.length - 1] || null;
  let pageWpx = 794;
  let pageHpx = 1123;
  let orientation = "portrait";
  let padTopPx = 76;
  let padRightPx = 76;
  let padBottomPx = 76;
  let padLeftPx = 76;
  let headerDistPx = 40;
  let footerDistPx = 40;
  let linePitchPt = 0;
  let differentFirstPage = false;
  let defaultHeaderText = "";
  let firstHeaderText = "";
  let defaultFooterText = "";
  let firstFooterText = "";

  if (sectPr) {
    const pgSz = directChildrenByLocal(sectPr, "pgSz")[0];
    if (pgSz) {
      const wVal = twipsToPx(wAttr(pgSz, "w") || "11906");
      const hVal = twipsToPx(wAttr(pgSz, "h") || "16838");
      if (wVal > 200 && hVal > 200) {
        pageWpx = Math.round(wVal);
        pageHpx = Math.round(hVal);
      }
      if ((wAttr(pgSz, "orient") || "").toLowerCase() === "landscape" || pageWpx > pageHpx) {
        orientation = "landscape";
      }
    }
    const pgMar = directChildrenByLocal(sectPr, "pgMar")[0];
    if (pgMar) {
      padTopPx = Math.max(24, Math.min(160, Math.round(twipsToPx(wAttr(pgMar, "top") || "1134"))));
      padBottomPx = Math.max(24, Math.min(160, Math.round(twipsToPx(wAttr(pgMar, "bottom") || "1134"))));
      padLeftPx = Math.max(24, Math.min(160, Math.round(twipsToPx(wAttr(pgMar, "left") || "1134"))));
      padRightPx = Math.max(24, Math.min(160, Math.round(twipsToPx(wAttr(pgMar, "right") || "1134"))));
      const hMar = wAttr(pgMar, "header");
      const fMar = wAttr(pgMar, "footer");
      if (hMar !== null) headerDistPx = Math.max(12, Math.min(padTopPx - 18, Math.round(twipsToPx(hMar))));
      if (fMar !== null) footerDistPx = Math.max(12, Math.min(padBottomPx - 18, Math.round(twipsToPx(fMar))));
    }
    const docGrid = directChildrenByLocal(sectPr, "docGrid")[0];
    if (docGrid) {
      const lp = Number(wAttr(docGrid, "linePitch") || "0");
      if (lp > 100 && lp < 1200) linePitchPt = twipsToPt(lp);
    }
    differentFirstPage = directChildrenByLocal(sectPr, "titlePg").length > 0;
    for (const hRef of directChildrenByLocal(sectPr, "headerReference")) {
      const t = (wAttr(hRef, "type") || "default").toLowerCase();
      const target = relMap.get(rAttr(hRef, "id"));
      const txt = extractHeaderFooterText(target);
      if (t === "first") firstHeaderText = txt;
      else if (t === "default" && !defaultHeaderText) defaultHeaderText = txt;
    }
    for (const fRef of directChildrenByLocal(sectPr, "footerReference")) {
      const t = (wAttr(fRef, "type") || "default").toLowerCase();
      const target = relMap.get(rAttr(fRef, "id"));
      const txt = extractHeaderFooterText(target);
      if (t === "first") firstFooterText = txt;
      else if (t === "default" && !defaultFooterText) defaultFooterText = txt;
    }
  }
  // Fallback header/footer scan only if sectPr didn't reference any
  if (!defaultHeaderText && !firstHeaderText) {
    for (const [k] of textByName.entries()) {
      if (/^word\/header\d*\.xml$/i.test(k)) {
        defaultHeaderText = extractHeaderFooterText(k);
        if (defaultHeaderText) break;
      }
    }
  }
  if (!defaultFooterText && !firstFooterText) {
    for (const [k] of textByName.entries()) {
      if (/^word\/footer\d*\.xml$/i.test(k)) {
        defaultFooterText = extractHeaderFooterText(k);
        if (defaultFooterText) break;
      }
    }
  }

  // Track global <w:p> index so lossless in-place XML patch save knows the exact original node!
  const allOrigParas = getByLocal(doc, "p");
  const paraIndexMap = new Map();
  allOrigParas.forEach((p, idx) => paraIndexMap.set(p, idx));

  // Resolve default paragraph style (Normal) once so every <w:p> without <w:pStyle> inherits it accurately!
  const normalChain = stylesInfo.defaultParagraphStyleId
    ? resolveStyleChain(stylesInfo.styles, stylesInfo.defaultParagraphStyleId)
    : { pPr: {}, rPr: {}, name: "Normal" };
  const hasDocLastRenderedBreaks = getByLocal(body, "lastRenderedPageBreak").length > 0;

  const listCounters = new Map(); // `${numId}:${ilvl}` -> count

  const renderParagraph = (pEl, ctxOpts = {}) => {
    const { inTable = false, cellBg = null, cellRPr = null } = ctxOpts;
    const origPidx = paraIndexMap.get(pEl);
    const pPrEl = directChildrenByLocal(pEl, "pPr")[0];
    const directP = parseParaProps(pPrEl, themeColors);
    const effectiveStyleId = directP.styleId || stylesInfo.defaultParagraphStyleId;
    const styleChain = effectiveStyleId
      ? resolveStyleChain(stylesInfo.styles, effectiveStyleId)
      : normalChain;

    const p = {
      ...stylesInfo.defaultPPr,
      ...styleChain.pPr,
      ...directP,
      borders: {
        ...(stylesInfo.defaultPPr.borders || {}),
        ...(styleChain.pPr.borders || {}),
        ...(directP.borders || {}),
      },
    };
    const baseR = {
      ...stylesInfo.defaultRPr,
      ...styleChain.rPr,
      ...(cellRPr || {}),
    };

    const headingLvl = inTable ? 0 : detectHeadingLevel(p.styleId, styleChain.name, p.outlineLvl);
    let tag = headingLvl ? `h${headingLvl}` : "p";
    const isQuote =
      !inTable &&
      !headingLvl &&
      ((p.styleId || "").toLowerCase().includes("quote") ||
        (styleChain.name || "").toLowerCase().includes("quote") ||
        (styleChain.name || "").includes("引用"));

    let hasHardPageBreak = false;
    let hasRenderedPageBreak = false;
    const parts = [];
    let rawPlainText = "";
    let maxRunFontPt = baseR.fontSizePt || 10.5;
    let allRunsBold = true;
    let hasVisibleText = false;

    const effectiveBg = p.bg || cellBg || null;
    const darkSurface = isDarkHexColor(effectiveBg);

    const walkRuns = (parentNode) => {
      for (let i = 0; i < parentNode.children.length; i++) {
        const ch = parentNode.children[i];
        if (ch.localName === "hyperlink") {
          const href = relMap.get(rAttr(ch, "id"));
          const innerBefore = parts.length;
          walkRuns(ch);
          if (href && parts.length > innerBefore) {
            const inner = parts.splice(innerBefore).join("");
            parts.push(`<a href="${escHtml(href)}" style="color:#2563eb;text-decoration:underline">${inner}</a>`);
          }
          continue;
        }
        if (ch.localName !== "r") continue;

        const rPrEl = directChildrenByLocal(ch, "rPr")[0];
        const directR = parseRunProps(rPrEl, themeColors);
        const rStyleChain = directR.rStyle ? resolveStyleChain(stylesInfo.styles, directR.rStyle) : { rPr: {} };
        const rf = { ...baseR, ...rStyleChain.rPr, ...directR };

        // Embedded images (<w:drawing> / <w:pict>) with EXACT wp:extent cx & cy aspect-ratio!
        for (const drawing of directChildrenByLocal(ch, "drawing")) {
          const blip = getByLocal(drawing, "blip")[0];
          const embed = rAttr(blip, "embed");
          const target = embed ? relMap.get(embed) : null;
          const b64 = target ? binByName.get(target) : null;
          if (b64) {
            const extent = getByLocal(drawing, "extent")[0];
            const cx = Number(extent?.getAttribute("cx") || "0");
            const cy = Number(extent?.getAttribute("cy") || "0");
            const wPx = cx > 0 ? Math.round(cx / 9525) : 0;
            const hPx = cy > 0 ? Math.round(cy / 9525) : 0;
            const imgStyles = ["display:block", "max-width:100%", "height:auto", "margin:0 auto"];
            if (wPx > 0) imgStyles.push(`width:${wPx}px`);
            if (cx > 0 && cy > 0) imgStyles.push(`aspect-ratio:${cx}/${cy}`);
            const dataAttrs = wPx > 0 && hPx > 0 ? ` data-w="${wPx}" data-h="${hPx}"` : "";
            parts.push(`<img src="data:${mimeForPath(target)};base64,${b64}" style="${imgStyles.join(";")}"${dataAttrs} />`);
          }
        }
        for (const pict of directChildrenByLocal(ch, "pict")) {
          const imgData = getByLocal(pict, "imagedata")[0];
          const embed = rAttr(imgData, "id");
          const target = embed ? relMap.get(embed) : null;
          const b64 = target ? binByName.get(target) : null;
          if (b64) {
            parts.push(`<img src="data:${mimeForPath(target)};base64,${b64}" style="display:block;max-width:100%;height:auto;margin:0 auto" />`);
          }
        }

        for (let ci = 0; ci < ch.children.length; ci++) {
          const rch = ch.children[ci];
          if (rch.localName === "lastRenderedPageBreak") {
            hasRenderedPageBreak = true;
          } else if (rch.localName === "br") {
            if ((wAttr(rch, "type") || "").toLowerCase() === "page") {
              hasHardPageBreak = true;
            } else {
              parts.push("<br/>");
            }
          } else if (rch.localName === "tab") {
            parts.push("&emsp;");
            rawPlainText += "\t";
          } else if (rch.localName === "t") {
            const rawTxt = rch.textContent || "";
            rawPlainText += rawTxt;
            if (rawTxt.trim()) {
              hasVisibleText = true;
              if (!rf.bold) allRunsBold = false;
              if (rf.fontSizePt && rf.fontSizePt > maxRunFontPt) maxRunFontPt = rf.fontSizePt;
            }
            let h = escHtml(rawTxt);
            if (!h) continue;
            const styles = [];
            let textCol = rf.color;
            if ((!textCol || textCol === "auto") && darkSurface) {
              textCol = "#FFFFFF";
            }
            if (textCol && textCol !== "auto") {
              styles.push(`color:${textCol}`);
            }
            if (rf.bg) styles.push(`background-color:${rf.bg};padding:0 2px;border-radius:2px`);
            if (rf.fontSizePt) styles.push(`font-size:${rf.fontSizePt}pt`);
            if (rf.fontFamily) styles.push(`font-family:${rf.fontFamily}`);
            if (styles.length) h = `<span style="${styles.join(";")}">${h}</span>`;
            if (rf.vertAlign === "superscript") h = `<sup>${h}</sup>`;
            if (rf.vertAlign === "subscript") h = `<sub>${h}</sub>`;
            if (rf.bold) h = `<strong>${h}</strong>`;
            if (rf.italic) h = `<em>${h}</em>`;
            if (rf.underline) h = `<u>${h}</u>`;
            if (rf.strike) h = `<s>${h}</s>`;
            parts.push(h);
          }
        }
      }
    };
    walkRuns(pEl);

    // Heuristic outline recognition for inline-styled headings (e.g., python-docx bold large-font section titles!)
    let heuristicHeadingLvl = headingLvl;
    if (!inTable && !heuristicHeadingLvl && hasVisibleText && allRunsBold && maxRunFontPt >= 13.5 && rawPlainText.trim().length <= 72 && !p.numId) {
      heuristicHeadingLvl = maxRunFontPt >= 15.5 ? 1 : 2;
      tag = `h${heuristicHeadingLvl}`;
    }

    // Numbering / bullet prefix
    let listPrefixHtml = "";
    if (p.numId && !inTable) {
      const absId = numberingInfo.numMap.get(p.numId);
      const lvlCfg = absId ? numberingInfo.abstractMap.get(absId)?.get(p.ilvl || 0) : null;
      const fmt = lvlCfg?.fmt || "bullet";
      if (fmt === "bullet") {
        const sym = lvlCfg?.lvlText && lvlCfg.lvlText.length <= 2 ? lvlCfg.lvlText : "▪";
        const bulletChar = sym === "" || sym === "" || sym === "o" ? "•" : sym;
        listPrefixHtml = `<span class="np-doc-list-mark">${escHtml(bulletChar)}</span>`;
      } else {
        const key = `${p.numId}:${p.ilvl || 0}`;
        const nextNum = (listCounters.get(key) ?? ((lvlCfg?.start || 1) - 1)) + 1;
        listCounters.set(key, nextNum);
        listPrefixHtml = `<span class="np-doc-list-mark">${nextNum}.</span>`;
      }
    }

    // Build paragraph inline styles accurately matching Word/WPS spacing & docGrid linePitch!
    const pStyles = [];
    if (p.align) pStyles.push(`text-align:${p.align}`);
    pStyles.push(`margin-top:${typeof p.spaceBeforePt === "number" ? p.spaceBeforePt : 0}pt`);
    if (typeof p.spaceAfterPt === "number") {
      pStyles.push(`margin-bottom:${p.spaceAfterPt}pt`);
    } else {
      pStyles.push("margin-bottom:0pt");
    }

    // Word/WPS East-Asian docGrid linePitch snapping (e.g. 360 twips = 18pt per body/table line!)
    const effectiveFontPt = maxRunFontPt || baseR.fontSizePt || 10.5;
    if (p.lineHeightCss) {
      if (p.lineHeightCss.endsWith("pt")) {
        pStyles.push(`line-height:${p.lineHeightCss}`);
      } else {
        const mult = parseFloat(p.lineHeightCss) || 1.25;
        const naturalPt = effectiveFontPt * mult;
        const snappedPt =
          linePitchPt > 0 && effectiveFontPt <= linePitchPt + 1
            ? Math.max(naturalPt, linePitchPt)
            : naturalPt;
        pStyles.push(`line-height:${Math.round(snappedPt * 10) / 10}pt`);
      }
    } else if (linePitchPt > 0 && effectiveFontPt <= linePitchPt + 1) {
      pStyles.push(`line-height:${linePitchPt}pt`);
    }
    if (baseR.fontSizePt) {
      pStyles.push(`font-size:${baseR.fontSizePt}pt`);
    }
    if (baseR.fontFamily) {
      pStyles.push(`font-family:${baseR.fontFamily}`);
    }

    if (typeof p.indLeftPt === "number" && p.indLeftPt > 0) pStyles.push(`padding-left:${p.indLeftPt}pt`);
    else if (p.numId && !inTable) pStyles.push(`padding-left:${14 + (p.ilvl || 0) * 14}pt`);
    if (typeof p.indRightPt === "number" && p.indRightPt > 0) pStyles.push(`padding-right:${p.indRightPt}pt`);
    if (typeof p.firstLinePt === "number" && p.firstLinePt > 0) pStyles.push(`text-indent:${p.firstLinePt}pt`);
    else if (typeof p.hangingPt === "number" && p.hangingPt > 0) pStyles.push(`text-indent:-${p.hangingPt}pt`);
    if (p.bg) {
      pStyles.push(`background-color:${p.bg}`);
      pStyles.push("padding:6pt 10pt;border-radius:3px");
    }
    if (p.borders) {
      for (const side of ["top", "bottom", "left", "right"]) {
        const b = p.borders[side];
        if (b && !b.none) {
          pStyles.push(`border-${side}:${b.css}`);
          if (side === "bottom") pStyles.push(`padding-bottom:${Math.max(3, b.spacePt || 4)}pt`);
          if (side === "top") pStyles.push(`padding-top:${Math.max(3, b.spacePt || 4)}pt`);
          if (side === "left") pStyles.push(`padding-left:${Math.max(8, (p.indLeftPt || 0) + (b.spacePt || 6))}pt`);
        }
      }
    }

    const inner = (listPrefixHtml + parts.join("")) || "<br/>";
    const attrs = ['class="np-ooxml-p"'];
    if (pStyles.length) attrs.push(`style="${pStyles.join(";")}"`);
    if (typeof origPidx === "number") {
      attrs.push(`data-orig-pidx="${origPidx}"`);
      attrs.push(`data-orig-text="${escHtml(rawPlainText)}"`);
    }
    if (heuristicHeadingLvl > 0) attrs.push(`data-outline-lvl="${heuristicHeadingLvl}"`);
    const attrStr = ` ${attrs.join(" ")}`;

    let html;
    if (inTable) html = `<p${attrStr}>${inner}</p>`;
    else if (isQuote) html = `<blockquote${attrStr}>${inner}</blockquote>`;
    else html = `<${tag}${attrStr}>${inner}</${tag}>`;

    return {
      html,
      pageBreakBefore: Boolean(p.pageBreakBefore || (hasDocLastRenderedBreaks && hasRenderedPageBreak)),
      hasHardPageBreak,
      keepNext: Boolean(p.keepNext || heuristicHeadingLvl > 0),
      isTable: false,
      isEmptyOnlyBreak: hasHardPageBreak && !hasVisibleText && !parts.length,
    };
  };

  const renderTable = (tblEl) => {
    const tblPr = directChildrenByLocal(tblEl, "tblPr")[0];
    const tblStyleId = tblPr ? wAttr(directChildrenByLocal(tblPr, "tblStyle")[0], "val") : null;
    const tblStyleObj = tblStyleId ? stylesInfo.styles.get(tblStyleId) : null;

    const tblBorders =
      parseBordersGroup(tblPr ? directChildrenByLocal(tblPr, "tblBorders")[0] : null, themeColors) ||
      tblStyleObj?.tblBorders ||
      null;
    const tblCellMar =
      parseCellMargins(tblPr ? directChildrenByLocal(tblPr, "tblCellMar")[0] : null) ||
      tblStyleObj?.tblCellMar ||
      null;
    const tblShd = tblPr ? parseShading(directChildrenByLocal(tblPr, "shd")[0], themeColors) : tblStyleObj?.tblShd || null;

    // Column widths: prefer explicit per-cell <w:tcW w:type="dxa"/> on the first unmerged row (how python-docx/Word set real column widths!)
    // falling back to <w:tblGrid><w:gridCol w:w="..."/> when cells don't specify dxa widths.
    const rawRows = directChildrenByLocal(tblEl, "tr");
    const tblGrid = directChildrenByLocal(tblEl, "tblGrid")[0];
    let colWidths = tblGrid
      ? directChildrenByLocal(tblGrid, "gridCol").map((gc) => Number(wAttr(gc, "w") || "0"))
      : [];
    for (const tr of rawRows) {
      const tcs = directChildrenByLocal(tr, "tc");
      const hasSpan = tcs.some((tc) => {
        const tcPr = directChildrenByLocal(tc, "tcPr")[0];
        const sp = Number(wAttr(directChildrenByLocal(tcPr, "gridSpan")[0], "val") || "1");
        return sp > 1;
      });
      if (!hasSpan && tcs.length > 0 && (colWidths.length === 0 || tcs.length === colWidths.length)) {
        const tcDxa = tcs.map((tc) => {
          const tcPr = directChildrenByLocal(tc, "tcPr")[0];
          const tcW = tcPr ? directChildrenByLocal(tcPr, "tcW")[0] : null;
          if (!tcW) return 0;
          const wt = (wAttr(tcW, "type") || "dxa").toLowerCase();
          return wt === "dxa" ? Number(wAttr(tcW, "w") || "0") : 0;
        });
        if (tcDxa.every((w) => w > 0)) {
          colWidths = tcDxa;
          break;
        }
      }
    }
    const totalGridW = colWidths.reduce((a, b) => a + (b > 0 ? b : 0), 0);

    // Table width & alignment
    const tblStyles = ["width:100%", "border-collapse:collapse", "table-layout:fixed", "margin:0"];
    const tblW = tblPr ? directChildrenByLocal(tblPr, "tblW")[0] : null;
    if (tblW) {
      const wType = (wAttr(tblW, "type") || "").toLowerCase();
      const wVal = Number(wAttr(tblW, "w") || "0");
      if (wType === "pct" && wVal > 0 && wVal < 5000) {
        tblStyles[0] = `width:${Math.round((wVal / 50) * 10) / 10}%`;
      } else if (wType === "dxa" && wVal > 0) {
        const contentWpx = Math.max(300, pageWpx - padLeftPx - padRightPx);
        const px = twipsToPx(wVal);
        if (px < contentWpx * 0.96) tblStyles[0] = `width:${Math.min(contentWpx, Math.round(px))}px`;
      }
    }
    const tblJc = tblPr ? (wAttr(directChildrenByLocal(tblPr, "jc")[0], "val") || "").toLowerCase() : "";
    if (tblJc === "center") tblStyles.push("margin-left:auto;margin-right:auto");
    else if (tblJc === "right") tblStyles.push("margin-left:auto");

    const colgroupHtml =
      totalGridW > 0
        ? `<colgroup>${colWidths
            .map((gw) => `<col style="width:${((gw / totalGridW) * 100).toFixed(2)}%"/>`)
            .join("")}</colgroup>`
        : "";

    const rowCount = rawRows.length;

    // First pass: resolve vMerge rowspans cleanly!
    const gridCells = []; // rows of { tcEl, span, colIdx, isRestart, isContinue, rowspan, trEl, trIdx }
    const activeVMerge = new Map(); // colIdx -> cellObj

    rawRows.forEach((trEl, trIdx) => {
      const rowList = [];
      let colCursor = 0;
      for (const tcEl of directChildrenByLocal(trEl, "tc")) {
        const tcPr = directChildrenByLocal(tcEl, "tcPr")[0];
        const span = Math.max(1, parseInt(wAttr(directChildrenByLocal(tcPr, "gridSpan")[0], "val") || "1", 10));
        const vmEl = directChildrenByLocal(tcPr, "vMerge")[0];
        const vmVal = vmEl ? (wAttr(vmEl, "val") || "continue").toLowerCase() : null;
        if (vmEl && vmVal !== "restart") {
          const master = activeVMerge.get(colCursor);
          if (master) master.rowspan += 1;
          colCursor += span;
          continue;
        }
        const cellObj = { tcEl, span, colIdx: colCursor, rowspan: 1, trIdx };
        if (vmEl && vmVal === "restart") {
          activeVMerge.set(colCursor, cellObj);
        } else {
          for (let k = 0; k < span; k++) activeVMerge.delete(colCursor + k);
        }
        rowList.push(cellObj);
        colCursor += span;
      }
      gridCells.push({ trEl, cells: rowList });
    });

    const trHtmlList = gridCells.map(({ trEl, cells }, rIdx) => {
      const trPr = directChildrenByLocal(trEl, "trPr")[0];
      const isHeaderRow = Boolean(trPr && directChildrenByLocal(trPr, "tblHeader").length > 0);
      const trH = trPr ? directChildrenByLocal(trPr, "trHeight")[0] : null;
      const trHpt = trH && wAttr(trH, "val") ? twipsToPt(wAttr(trH, "val")) : 0;

      const tdHtmlList = cells.map((cell) => {
        const tcPr = directChildrenByLocal(cell.tcEl, "tcPr")[0];
        const tcBorders = tcPr ? parseBordersGroup(directChildrenByLocal(tcPr, "tcBorders")[0], themeColors) : null;
        const tcMar = tcPr ? parseCellMargins(directChildrenByLocal(tcPr, "tcMar")[0]) : null;
        let cellBg = tcPr ? parseShading(directChildrenByLocal(tcPr, "shd")[0], themeColors) : null;
        let cellRPr = null;

        // Table style conditional formatting (firstRow / band1Horz)
        if (tblStyleObj?.tblStylePrs) {
          if (rIdx === 0 && tblStyleObj.tblStylePrs.firstRow) {
            if (!cellBg && tblStyleObj.tblStylePrs.firstRow.shd) cellBg = tblStyleObj.tblStylePrs.firstRow.shd;
            cellRPr = tblStyleObj.tblStylePrs.firstRow.rPr;
          } else if (rIdx % 2 === 1 && tblStyleObj.tblStylePrs.band1Horz) {
            if (!cellBg && tblStyleObj.tblStylePrs.band1Horz.shd) cellBg = tblStyleObj.tblStylePrs.band1Horz.shd;
          }
        }
        if (!cellBg && tblShd) cellBg = tblShd;

        const vAlign = tcPr ? (wAttr(directChildrenByLocal(tcPr, "vAlign")[0], "val") || "").toLowerCase() : "";
        const cssVAlign = vAlign === "center" ? "middle" : vAlign === "bottom" ? "bottom" : "top";

        // Resolve each border side: tcBorders > tblBorders (outer vs insideH/insideV) > subtle default
        const pickBorder = (side) => {
          if (tcBorders && tcBorders[side]) return tcBorders[side];
          if (tblBorders) {
            const isOuterTop = side === "top" && rIdx === 0;
            const isOuterBottom = side === "bottom" && rIdx + cell.rowspan >= rowCount;
            const isOuterLeft = side === "left" && cell.colIdx === 0;
            const isOuterRight = side === "right" && cell.colIdx + cell.span >= Math.max(colWidths.length, cells.length);
            if (side === "top") return isOuterTop ? tblBorders.top : tblBorders.insideH || tblBorders.top;
            if (side === "bottom") return isOuterBottom ? tblBorders.bottom : tblBorders.insideH || tblBorders.bottom;
            if (side === "left") return isOuterLeft ? tblBorders.left : tblBorders.insideV || tblBorders.left;
            if (side === "right") return isOuterRight ? tblBorders.right : tblBorders.insideV || tblBorders.right;
          }
          return null;
        };

        const tdStyles = [`vertical-align:${cssVAlign}`];
        if (cellBg) tdStyles.push(`background-color:${cellBg}`);
        if (trHpt > 0) tdStyles.push(`min-height:${trHpt}pt`);

        // Cell padding from tcMar -> tblCellMar -> clean Word default
        const padT = tcMar?.top ?? tblCellMar?.top ?? 5;
        const padB = tcMar?.bottom ?? tblCellMar?.bottom ?? 5;
        const padL = tcMar?.left ?? tblCellMar?.left ?? 8;
        const padR = tcMar?.right ?? tblCellMar?.right ?? 8;
        tdStyles.push(`padding:${padT}pt ${padR}pt ${padB}pt ${padL}pt`);

        for (const side of ["top", "bottom", "left", "right"]) {
          const b = pickBorder(side);
          if (b) {
            tdStyles.push(`border-${side}:${b.css}`);
          } else {
            // TableNormal in OOXML has no borders unless explicitly declared by tblBorders/tcBorders!
            tdStyles.push(`border-${side}:none`);
          }
        }

        // Fallback explicit tcW width if tblGrid was omitted
        if (totalGridW === 0 && tcPr) {
          const tcW = directChildrenByLocal(tcPr, "tcW")[0];
          const wType = (wAttr(tcW, "type") || "").toLowerCase();
          const wVal = Number(wAttr(tcW, "w") || "0");
          if (wType === "pct" && wVal > 0) tdStyles.push(`width:${(wVal / 50).toFixed(1)}%`);
          else if (wType === "dxa" && wVal > 0) tdStyles.push(`width:${twipsToPt(wVal)}pt`);
        }

        const innerParts = [];
        for (let ci = 0; ci < cell.tcEl.children.length; ci++) {
          const ch = cell.tcEl.children[ci];
          if (ch.localName === "p") {
            innerParts.push(renderParagraph(ch, { inTable: true, cellBg, cellRPr }).html);
          } else if (ch.localName === "tbl") {
            innerParts.push(renderTable(ch).html);
          }
        }
        const tdAttrs = [`style="${tdStyles.join(";")}"`];
        if (cell.span > 1) tdAttrs.push(`colspan="${cell.span}"`);
        if (cell.rowspan > 1) tdAttrs.push(`rowspan="${cell.rowspan}"`);
        if (cellBg) tdAttrs.push(`data-bg="${cellBg}"`);
        return `<td ${tdAttrs.join(" ")}>${innerParts.join("") || "<p><br/></p>"}</td>`;
      });

      const trAttr = isHeaderRow ? ' data-tbl-header="1"' : "";
      return `<tr${trAttr}>${tdHtmlList.join("")}</tr>`;
    });

    const singleRowKeepNext =
      rowCount === 1 &&
      getByLocal(rawRows[0], "keepNext").some((kn) => wAttr(kn, "val") !== "0");

    return {
      html: `<table class="np-doc-rich-table" style="${tblStyles.join(";")}">${colgroupHtml}<tbody>${trHtmlList.join("")}</tbody></table>`,
      pageBreakBefore: false,
      hasHardPageBreak: false,
      keepNext: singleRowKeepNext,
      isTable: true,
    };
  };

  const blocks = [];
  for (let i = 0; i < body.children.length; i++) {
    const child = body.children[i];
    if (child.localName === "p") {
      blocks.push(renderParagraph(child));
    } else if (child.localName === "tbl") {
      blocks.push(renderTable(child));
    }
  }
  if (blocks.length === 0) {
    blocks.push({ html: "<p><br/></p>", pageBreakBefore: false, hasHardPageBreak: false, keepNext: false, isTable: false });
  }

  return {
    blocks,
    section: {
      pageWpx,
      pageHpx,
      orientation,
      padTopPx,
      padRightPx,
      padBottomPx,
      padLeftPx,
      headerDistPx,
      footerDistPx,
      linePitchPt,
      differentFirstPage,
      defaultHeaderText,
      firstHeaderText,
      defaultFooterText,
      firstFooterText,
      hasDocLastRenderedBreaks,
    },
  };
}

// ==================== Real DOM-Height Pagination + Cross-Page Table Splitting ====================

async function paginateBlocksByRealHeight(blocks, section, hostRoot) {
  const contentW = Math.max(300, section.pageWpx - section.padLeftPx - section.padRightPx);
  // In Word/WPS, headers & footers live INSIDE top/bottom page margins — full printable height is pageH - padTop - padBottom!
  const pageBudgetH = Math.max(360, section.pageHpx - section.padTopPx - section.padBottomPx);

  // Build offscreen measurement sandbox with exact printable width & .np-doc-editor-area styling
  const sandbox = document.createElement("div");
  sandbox.className = "np-doc-editor-area np-doc-measure-sandbox";
  sandbox.style.cssText = `position:fixed;left:-99999px;top:0;width:${contentW}px;visibility:hidden;pointer-events:none;box-sizing:border-box;`;
  hostRoot.appendChild(sandbox);

  const measured = [];
  for (const b of blocks) {
    const wrap = document.createElement("div");
    wrap.innerHTML = b.html;
    const node = wrap.firstElementChild;
    if (!node) continue;
    sandbox.appendChild(node);
    measured.push({ block: b, node });
  }

  // Wait for any images lacking explicit wp:extent aspect-ratio to decode
  const imgs = Array.from(sandbox.querySelectorAll("img")).filter((im) => !im.getAttribute("data-h"));
  if (imgs.length > 0) {
    await Promise.race([
      Promise.all(
        imgs.map((im) =>
          im.complete
            ? Promise.resolve()
            : new Promise((res) => {
                im.onload = res;
                im.onerror = res;
              })
        )
      ),
      new Promise((res) => setTimeout(res, 250)),
    ]);
  }

  const getBoxMetrics = (el) => {
    const cs = window.getComputedStyle(el);
    const mt = parseFloat(cs.marginTop) || 0;
    const mb = parseFloat(cs.marginBottom) || 0;
    const h = el.getBoundingClientRect().height;
    return { mt, mb, h };
  };

  const pages = []; // Array of { html: string, hardBreak: boolean }
  let curParts = [];
  let curH = 0;
  let prevMb = 0;
  let nextHardBreak = false;

  const flushPage = (hard = false) => {
    if (curParts.length > 0) {
      pages.push({ html: curParts.join(""), hardBreak: nextHardBreak });
      curParts = [];
      curH = 0;
      prevMb = 0;
      nextHardBreak = hard;
    } else if (hard) {
      nextHardBreak = true;
    }
  };

  for (let i = 0; i < measured.length; i++) {
    const { block, node } = measured[i];

    if (block.isEmptyOnlyBreak) {
      flushPage(true);
      continue;
    }
    if (block.pageBreakBefore && curParts.length > 0) {
      flushPage(true);
    }

    const m = getBoxMetrics(node);
    const addH = (curParts.length === 0 ? 0 : Math.max(0, m.mt - prevMb)) + m.h + m.mb;

    // Keep heading or figure attached to the following block so headings/figures aren't orphaned at bottom of page
    if (block.keepNext && curParts.length > 0 && i + 1 < measured.length) {
      const nextM = getBoxMetrics(measured[i + 1].node);
      const nextNeed = Math.min(block.isTable ? 80 : 180, nextM.h + Math.max(0, nextM.mt - m.mb));
      if (curH + addH + nextNeed > pageBudgetH) {
        flushPage(false);
      }
    }

    const effAddH = (curParts.length === 0 ? 0 : Math.max(0, m.mt - prevMb)) + m.h + m.mb;
    if (curH + effAddH <= pageBudgetH || (curParts.length === 0 && !block.isTable)) {
      curParts.push(node.outerHTML);
      curH += effAddH;
      prevMb = m.mb;
      if (block.hasHardPageBreak) flushPage(true);
      continue;
    }

    // Cross-page Table Splitting with automatic repeating header rows!
    if (block.isTable && node.tagName === "TABLE") {
      const tbody = node.querySelector("tbody");
      const allTrs = tbody ? Array.from(tbody.children) : [];
      const hasRowspan = allTrs.some((tr) => tr.querySelector("td[rowspan]"));
      if (allTrs.length > 1 && !hasRowspan) {
        const colgroup = node.querySelector("colgroup")?.outerHTML || "";
        const tblStyle = node.getAttribute("style") || "";
        const tblCls = node.getAttribute("class") || "";

        const headerTrs = [];
        for (const tr of allTrs) {
          if (tr.getAttribute("data-tbl-header") === "1") headerTrs.push(tr);
          else break;
        }
        const headerHtml = headerTrs.map((tr) => tr.outerHTML).join("");
        const headerH = headerTrs.reduce((sum, tr) => sum + tr.getBoundingClientRect().height, 0);

        let rIdx = 0;
        let isFirstChunk = true;
        while (rIdx < allTrs.length) {
          let remH = pageBudgetH - curH - 4;
          const minNeeded = isFirstChunk
            ? headerH + (allTrs[headerTrs.length]?.getBoundingClientRect().height || 36)
            : headerH + (allTrs[rIdx]?.getBoundingClientRect().height || 36);
          if (curParts.length > 0 && remH < Math.max(68, minNeeded)) {
            flushPage(false);
            remH = pageBudgetH - 4;
          }

          const chunkRows = [];
          let chunkH = 2;
          if (!isFirstChunk && headerHtml) {
            chunkRows.push(headerHtml);
            chunkH += headerH;
          }
          let addedData = 0;
          while (rIdx < allTrs.length) {
            const trH = allTrs[rIdx].getBoundingClientRect().height || 28;
            if (addedData > 0 && chunkH + trH > remH) break;
            chunkRows.push(allTrs[rIdx].outerHTML);
            chunkH += trH;
            rIdx++;
            if (!isFirstChunk || rIdx > headerTrs.length) addedData++;
          }
          if (chunkRows.length === 0 && rIdx < allTrs.length) {
            chunkRows.push(allTrs[rIdx].outerHTML);
            rIdx++;
          }

          curParts.push(
            `<table class="${tblCls}" style="${tblStyle}">${colgroup}<tbody>${chunkRows.join("")}</tbody></table>`
          );
          curH += chunkH;
          prevMb = 0;
          isFirstChunk = false;
          if (rIdx < allTrs.length) {
            flushPage(false);
          }
        }
        continue;
      }
    }

    // Standard overflow to next page
    if (curParts.length > 0) flushPage(false);
    curParts.push(node.outerHTML);
    curH += m.h + m.mb;
    prevMb = m.mb;
    if (block.hasHardPageBreak) flushPage(true);
  }
  flushPage(false);
  sandbox.remove();

  if (pages.length === 0) pages.push({ html: "<p><br/></p>", hardBreak: false });
  return pages;
}

// ==================== Lossless In-Place XML Text Patching (Zero Style Loss!) ====================

function tryLosslessPatchOriginalDocx(originalEntries, pageEditorEls) {
  if (!originalEntries || !originalEntries.length) return null;
  const docEntry = originalEntries.find((e) => e.name === "word/document.xml");
  if (!docEntry || !docEntry.text) return null;

  const editsByPidx = new Map();
  let totalOrigNodes = 0;
  for (const ed of pageEditorEls) {
    ed.querySelectorAll("[data-orig-pidx]").forEach((el) => {
      totalOrigNodes++;
      const idx = Number(el.getAttribute("data-orig-pidx"));
      const origTxt = el.getAttribute("data-orig-text") ?? "";
      // Clone and remove visual-only list markers before reading plain text
      const clone = el.cloneNode(true);
      clone.querySelectorAll(".np-doc-list-mark").forEach((m) => m.remove());
      const curTxt = (clone.textContent || "").replace(/\u00a0/g, " ");
      if (curTxt !== origTxt) {
        editsByPidx.set(idx, curTxt);
      }
    });
  }
  if (totalOrigNodes === 0) return null;
  if (editsByPidx.size === 0) return originalEntries;

  const xmlDoc = new DOMParser().parseFromString(docEntry.text, "application/xml");
  const allP = getByLocal(xmlDoc, "p");
  const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

  for (const [pidx, newText] of editsByPidx.entries()) {
    const pEl = allP[pidx];
    if (!pEl) continue;
    const tNodes = getByLocal(pEl, "t");
    if (tNodes.length > 0) {
      tNodes[0].setAttribute("xml:space", "preserve");
      tNodes[0].textContent = newText;
      for (let k = 1; k < tNodes.length; k++) {
        tNodes[k].textContent = "";
      }
    } else {
      const rEl = xmlDoc.createElementNS(W_NS, "w:r");
      const tEl = xmlDoc.createElementNS(W_NS, "w:t");
      tEl.setAttribute("xml:space", "preserve");
      tEl.textContent = newText;
      rEl.appendChild(tEl);
      pEl.appendChild(rEl);
    }
  }

  const serialized = new XMLSerializer().serializeToString(xmlDoc);
  return originalEntries.map((e) =>
    e.name === "word/document.xml" ? { name: e.name, text: serialized } : e
  );
}

// ==================== Multi-Page DOM -> Standards-Compliant OOXML (.docx) ====================

function buildDocxFromPages(pageEditorEls, pageConfig) {
  const mediaEntries = [];
  const imgRels = [];
  let imgCounter = 1;
  let docPrId = 1;

  const registerImageDataUrl = (dataUrl) => {
    const m = /^data:image\/([a-zA-Z0-9+.-]+);base64,([\s\S]+)$/.exec(dataUrl || "");
    if (!m) return null;
    let ext = m[1].toLowerCase();
    if (ext === "jpeg") ext = "jpg";
    if (!["png", "jpg", "gif", "webp"].includes(ext)) ext = "png";
    const rId = `rIdImg${imgCounter}`;
    const fname = `media/image${imgCounter}.${ext}`;
    imgCounter++;
    mediaEntries.push({ name: `word/${fname}`, base64: m[2] });
    imgRels.push(
      `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${fname}"/>`
    );
    return rId;
  };

  const serializeRuns = (node, fmt = {}) => {
    const out = [];
    const walk = (n, cur) => {
      if (n.nodeType === 3) {
        const txt = n.nodeValue || "";
        if (!txt) return;
        const rPr = [];
        if (cur.bold) rPr.push("<w:b/>");
        if (cur.italic) rPr.push("<w:i/>");
        if (cur.underline) rPr.push('<w:u w:val="single"/>');
        if (cur.strike) rPr.push("<w:strike/>");
        if (cur.vertAlign) rPr.push(`<w:vertAlign w:val="${cur.vertAlign}"/>`);
        if (cur.fontFamily) {
          const ff = escXml(cur.fontFamily);
          rPr.push(`<w:rFonts w:ascii="${ff}" w:hAnsi="${ff}" w:eastAsia="${ff}"/>`);
        }
        if (cur.color) rPr.push(`<w:color w:val="${cur.color}"/>`);
        if (cur.bg) rPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${cur.bg}"/>`);
        if (cur.sizePt) {
          const half = Math.round(cur.sizePt * 2);
          rPr.push(`<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`);
        }
        const rPrXml = rPr.length ? `<w:rPr>${rPr.join("")}</w:rPr>` : "";
        out.push(`<w:r>${rPrXml}<w:t xml:space="preserve">${escXml(txt)}</w:t></w:r>`);
        return;
      }
      if (n.nodeType !== 1) return;
      if (n.classList?.contains("np-doc-list-mark")) return;
      const tag = n.tagName.toLowerCase();
      if (tag === "br") {
        out.push("<w:r><w:br/></w:r>");
        return;
      }
      if (tag === "img") {
        const rId = registerImageDataUrl(n.getAttribute("src") || "");
        if (rId) {
          const id = docPrId++;
          const wPx = Math.min(580, Math.max(80, n.clientWidth || n.naturalWidth || 360));
          const hPx = Math.min(
            520,
            Math.max(
              60,
              n.naturalHeight ? Math.round((n.naturalHeight / (n.naturalWidth || 1)) * wPx) : n.clientHeight || 220
            )
          );
          const cx = Math.round(wPx * 9525);
          const cy = Math.round(hPx * 9525);
          out.push(
            `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
              `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Image ${id}"/>` +
              `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
              `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
              `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
              `<pic:nvPicPr><pic:cNvPr id="${id}" name="Image ${id}"/><pic:cNvPicPr/></pic:nvPicPr>` +
              `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
              `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
              `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
          );
        }
        return;
      }

      const next = { ...cur };
      if (tag === "b" || tag === "strong") next.bold = true;
      if (tag === "i" || tag === "em") next.italic = true;
      if (tag === "u") next.underline = true;
      if (tag === "s" || tag === "strike" || tag === "del") next.strike = true;
      if (tag === "sup") next.vertAlign = "superscript";
      if (tag === "sub") next.vertAlign = "subscript";
      const st = n.style;
      if (st) {
        if (st.fontWeight === "bold" || Number(st.fontWeight) >= 600) next.bold = true;
        if (st.fontStyle === "italic") next.italic = true;
        if (st.textDecoration?.includes("underline")) next.underline = true;
        if (st.textDecoration?.includes("line-through")) next.strike = true;
        if (st.fontFamily) next.fontFamily = st.fontFamily.replace(/["']/g, "").split(",")[0].trim();
        const hexC = rgbToHex(st.color);
        if (hexC) next.color = hexC;
        const hexBg = rgbToHex(st.backgroundColor);
        if (hexBg && hexBg !== "FFFFFF") next.bg = hexBg;
        if (st.fontSize) {
          const m = /^(\d+(?:\.\d+)?)(pt|px)$/i.exec(st.fontSize);
          if (m) next.sizePt = m[2].toLowerCase() === "pt" ? Number(m[1]) : Number(m[1]) * 0.75;
        }
      }
      if (tag === "font") {
        const fc = n.getAttribute("color");
        if (fc) next.color = rgbToHex(fc) || next.color;
        const face = n.getAttribute("face");
        if (face) next.fontFamily = face;
        const fs = n.getAttribute("size");
        const szMap = { "1": 8, "2": 10, "3": 12, "4": 14, "5": 18, "6": 24, "7": 32 };
        if (fs && szMap[fs]) next.sizePt = szMap[fs];
      }
      for (let i = 0; i < n.childNodes.length; i++) walk(n.childNodes[i], next);
    };
    for (let i = 0; i < node.childNodes.length; i++) walk(node.childNodes[i], fmt);
    return out.join("");
  };

  const makePara = (node, opts = {}) => {
    const pPr = [];
    if (opts.styleId) pPr.push(`<w:pStyle w:val="${opts.styleId}"/>`);
    if (opts.numId) pPr.push(`<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${opts.numId}"/></w:numPr>`);
    const align = node.style?.textAlign;
    if (align === "center" || align === "right" || align === "left" || align === "justify") {
      pPr.push(`<w:jc w:val="${align === "justify" ? "both" : align}"/>`);
    }
    const pBg = rgbToHex(node.style?.backgroundColor);
    if (pBg && pBg !== "FFFFFF") {
      pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${pBg}"/>`);
    }
    if (opts.quote) {
      pPr.push('<w:ind w:left="480"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="3B82F6"/></w:pBdr>');
    }
    const pPrXml = pPr.length ? `<w:pPr>${pPr.join("")}</w:pPr>` : "";
    return `<w:p>${pPrXml}${serializeRuns(node)}</w:p>`;
  };

  const bodyParts = [];
  pageEditorEls.forEach((editorEl, pageIdx) => {
    if (pageIdx > 0 && editorEl.getAttribute("data-hard-break") === "1") {
      bodyParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    }
    const walkBlock = (node) => {
      if (node.nodeType === 3) {
        const t = (node.nodeValue || "").trim();
        if (t) bodyParts.push(`<w:p><w:r><w:t xml:space="preserve">${escXml(t)}</w:t></w:r></w:p>`);
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (tag === "h1") bodyParts.push(makePara(node, { styleId: "Heading1" }));
      else if (tag === "h2") bodyParts.push(makePara(node, { styleId: "Heading2" }));
      else if (tag === "h3") bodyParts.push(makePara(node, { styleId: "Heading3" }));
      else if (tag === "h4") bodyParts.push(makePara(node, { styleId: "Heading4" }));
      else if (tag === "blockquote") bodyParts.push(makePara(node, { quote: true }));
      else if (tag === "hr") {
        bodyParts.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="CBD5E1"/></w:pBdr></w:pPr></w:p>');
      } else if (tag === "ul" || tag === "ol") {
        const numId = tag === "ol" ? 2 : 1;
        for (const li of node.children) {
          if (li.tagName?.toLowerCase() === "li") bodyParts.push(makePara(li, { numId }));
        }
      } else if (tag === "table") {
        const rowsXml = [];
        node.querySelectorAll("tr").forEach((tr) => {
          const cellsXml = [];
          for (const td of tr.children) {
            const span = Number(td.getAttribute("colspan") || "1");
            const bgHex = rgbToHex(td.getAttribute("data-bg") || td.style?.backgroundColor);
            const shdXml = bgHex ? `<w:shd w:val="clear" w:color="auto" w:fill="${bgHex}"/>` : "";
            const tcPr = `<w:tcPr>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""}${shdXml}<w:tcBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/></w:tcBorders></w:tcPr>`;
            const ps = td.querySelectorAll("p");
            const inner = ps.length ? Array.from(ps).map((p) => makePara(p)).join("") : makePara(td);
            cellsXml.push(`<w:tc>${tcPr}${inner || "<w:p/>"}</w:tc>`);
          }
          rowsXml.push(`<w:tr>${cellsXml.join("")}</w:tr>`);
        });
        bodyParts.push(
          `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/></w:tblBorders></w:tblPr>${rowsXml.join("")}</w:tbl>`
        );
      } else if (tag === "div" && node.classList.contains("np-doc-cover-box")) {
        for (const c of node.children) walkBlock(c);
      } else {
        bodyParts.push(makePara(node));
      }
    };
    for (let i = 0; i < editorEl.childNodes.length; i++) walkBlock(editorEl.childNodes[i]);
  });

  if (bodyParts.length === 0) bodyParts.push("<w:p/>");

  const extraEntries = [];
  const extraRels = [];
  const extraCT = [];
  let sectHeaderFooter = "";

  if (pageConfig.headerText) {
    extraRels.push('<Relationship Id="rIdHdr1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>');
    extraCT.push('<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>');
    sectHeaderFooter += '<w:headerReference w:type="default" r:id="rIdHdr1"/>';
    extraEntries.push({
      name: "word/header1.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>${escXml(pageConfig.headerText)}</w:t></w:r></w:p></w:hdr>`,
    });
  }
  if (pageConfig.footerText || pageConfig.showPageNum) {
    extraRels.push('<Relationship Id="rIdFtr1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>');
    extraCT.push('<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>');
    sectHeaderFooter += '<w:footerReference w:type="default" r:id="rIdFtr1"/>';
    const fTxt = pageConfig.footerText ? `<w:r><w:t xml:space="preserve">${escXml(pageConfig.footerText)} </w:t></w:r>` : "";
    const pgField = pageConfig.showPageNum
      ? '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'
      : "";
    extraEntries.push({
      name: "word/footer1.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${fTxt}${pgField}</w:p></w:ftr>`,
    });
  }
  if (pageConfig.differentFirstPage) {
    sectHeaderFooter += "<w:titlePg/>";
  }

  const isLand = pageConfig.orientation === "landscape";
  const pgW = isLand ? 16838 : 11906;
  const pgH = isLand ? 11906 : 16838;
  const mar = pageConfig.margin === "narrow" ? 720 : pageConfig.margin === "wide" ? 1800 : 1440;

  return [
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
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
        '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
        extraCT.join("") +
        "</Types>",
    },
    {
      name: "_rels/.rels",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        "</Relationships>",
    },
    {
      name: "word/_rels/document.xml.rels",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '<Relationship Id="rIdNum" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
        extraRels.join("") +
        imgRels.join("") +
        "</Relationships>",
    },
    {
      name: "word/styles.xml",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:pPr><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>' +
        "</w:styles>",
    },
    {
      name: "word/numbering.xml",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:pPr><w:ind w:left="480" w:hanging="240"/></w:pPr></w:lvl></w:abstractNum>' +
        '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="480" w:hanging="240"/></w:pPr></w:lvl></w:abstractNum>' +
        '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' +
        '<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>' +
        "</w:numbering>",
    },
    {
      name: "word/document.xml",
      text:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<w:body>${bodyParts.join("")}<w:sectPr>${sectHeaderFooter}<w:pgSz w:w="${pgW}" w:h="${pgH}"${isLand ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${mar}" w:right="${mar}" w:bottom="${mar}" w:left="${mar}"/></w:sectPr></w:body></w:document>`,
    },
    ...extraEntries,
    ...mediaEntries,
  ];
}

// ==================== Main Word Studio UI (3-Tab Ribbon + Multi-Page Auto 2-Up) ====================

function mountWordWorkspace(ctx, container, initialFilePath, hooks = {}) {
  const state = {
    filePath: initialFilePath || null,
    originalEntries: null,
    structuralDirty: false,
    ribbonTab: "home",
    dirty: false,
    zoom: 1,
    showOutline: true,
    showFind: false,
    showHeaderFooterBar: false,
    lineHeight: "",
    margin: "normal",
    orientation: "portrait",
    pageWpx: 794,
    pageHpx: 1123,
    padTopPx: 76,
    padRightPx: 76,
    padBottomPx: 76,
    padLeftPx: 76,
    headerDistPx: 40,
    footerDistPx: 40,
    pageBg: "",
    layoutMode: "auto",
    differentFirstPage: false,
    headerText: "",
    firstHeaderText: "",
    footerText: "",
    firstFooterText: "",
    showPageNum: true,
    activePageIdx: 0,
    activeOutlineIdx: 0,
    painterFormat: null,
    currentFontSizePt: 12,
  };

  const markDirty = (v = true, structural = false) => {
    state.dirty = v;
    if (structural) state.structuralDirty = true;
    hooks.setDirty?.(v);
  };

  container.innerHTML = `
    <div class="np-doc-root" id="np-doc-root">
      <div class="np-doc-ribbon">
        <div class="np-doc-tabs-row">
          <div class="np-doc-tabs">
            <button class="np-doc-btn" data-act="toggle-outline" title="${ctx.isZh ? "目录大纲" : "Outline"}" style="margin-right:6px">☰</button>
            <button class="np-doc-tab active" data-rtab="home">${ctx.isZh ? "开始" : "Home"}</button>
            <button class="np-doc-tab" data-rtab="insert">${ctx.isZh ? "插入" : "Insert"}</button>
            <button class="np-doc-tab" data-rtab="page">${ctx.isZh ? "页面" : "Page"}</button>
          </div>
          <div style="display:flex;align-items:center;gap:5px;padding-bottom:4px">
            <button class="np-doc-btn" data-act="save-as" title="${ctx.isZh ? "另存为 .docx" : "Save As"}">${ctx.isZh ? "另存为" : "Save As"}</button>
            <button class="np-doc-btn" data-act="print" title="${ctx.isZh ? "打印 / 导出 PDF" : "Print / PDF"}">${ctx.isZh ? "导出 PDF" : "PDF"}</button>
          </div>
        </div>

        <!-- TAB 1: 开始 (Home) -->
        <div class="np-doc-bar" data-rpane="home">
          <button class="np-doc-btn" data-act="format-painter" title="${ctx.isZh ? "格式刷：先选中源文字点击格式刷，再刷目标文字" : "Format Painter"}">🖌 ${ctx.isZh ? "格式刷" : "Painter"}</button>
          <span class="np-doc-sep"></span>
          <select class="np-doc-select" id="np-doc-font" title="${ctx.isZh ? "字体" : "Font"}">
            <option value="">${ctx.isZh ? "默认字体" : "Default"}</option>
            <option value="Songti SC, SimSun, serif">宋体</option>
            <option value="Microsoft YaHei, PingFang SC, sans-serif">微软雅黑</option>
            <option value="Heiti SC, SimHei, sans-serif">黑体</option>
            <option value="Kaiti SC, KaiTi, serif">楷体</option>
            <option value="FangSong, STFangsong, serif">仿宋</option>
            <option value="Times New Roman, serif">Times New Roman</option>
            <option value="Arial, sans-serif">Arial</option>
            <option value="SF Mono, Menlo, Consolas, monospace">等宽字体</option>
          </select>
          <select class="np-doc-select" id="np-doc-size" title="${ctx.isZh ? "字号" : "Font Size"}">
            <option value="9">小五 (9pt)</option>
            <option value="10.5">五号 (10.5pt)</option>
            <option value="12" selected>小四 (12pt)</option>
            <option value="14">四号 (14pt)</option>
            <option value="16">三号 (16pt)</option>
            <option value="18">小二 (18pt)</option>
            <option value="22">二号 (22pt)</option>
            <option value="26">一号 (26pt)</option>
            <option value="36">小初 (36pt)</option>
          </select>
          <button class="np-doc-btn" data-act="font-inc" title="${ctx.isZh ? "增大字号" : "Increase Size"}">A+</button>
          <button class="np-doc-btn" data-act="font-dec" title="${ctx.isZh ? "减小字号" : "Decrease Size"}">A−</button>
          <button class="np-doc-btn" data-cmd="bold" title="${ctx.isZh ? "加粗" : "Bold"}"><strong>B</strong></button>
          <button class="np-doc-btn" data-cmd="italic" title="${ctx.isZh ? "斜体" : "Italic"}"><em>I</em></button>
          <button class="np-doc-btn" data-cmd="underline" title="${ctx.isZh ? "下划线" : "Underline"}"><u>U</u></button>
          <button class="np-doc-btn" data-cmd="strikeThrough" title="${ctx.isZh ? "删除线" : "Strikethrough"}"><s>S</s></button>
          <button class="np-doc-btn" data-cmd="subscript" title="${ctx.isZh ? "下标" : "Subscript"}">x₂</button>
          <button class="np-doc-btn" data-cmd="superscript" title="${ctx.isZh ? "上标" : "Superscript"}">x²</button>
          <button class="np-doc-btn" data-cmd="removeFormat" title="${ctx.isZh ? "清除格式" : "Clear Formatting"}">✕格式</button>
          <label class="np-doc-color-wrap" title="${ctx.isZh ? "文字颜色" : "Font Color"}">
            <span style="font-weight:700">A</span>
            <input type="color" class="np-doc-color" id="np-doc-fg" value="#1e293b" />
          </label>
          <label class="np-doc-color-wrap" title="${ctx.isZh ? "突出显示底色" : "Highlight"}">
            <span style="background:#fef08a;padding:0 2px;border-radius:2px">ab</span>
            <input type="color" class="np-doc-color" id="np-doc-hi" value="#fef08a" />
          </label>
          <span class="np-doc-sep"></span>
          <button class="np-doc-btn" data-cmd="insertUnorderedList" title="${ctx.isZh ? "项目符号" : "Bullets"}">•</button>
          <button class="np-doc-btn" data-cmd="insertOrderedList" title="${ctx.isZh ? "编号列表" : "Numbering"}">1.</button>
          <button class="np-doc-btn" data-cmd="outdent" title="${ctx.isZh ? "减少缩进" : "Outdent"}">⇤</button>
          <button class="np-doc-btn" data-cmd="indent" title="${ctx.isZh ? "增加缩进" : "Indent"}">⇥</button>
          <button class="np-doc-btn" data-cmd="justifyLeft" title="${ctx.isZh ? "左对齐" : "Left"}">⬱</button>
          <button class="np-doc-btn" data-cmd="justifyCenter" title="${ctx.isZh ? "居中对齐" : "Center"}">≡</button>
          <button class="np-doc-btn" data-cmd="justifyRight" title="${ctx.isZh ? "右对齐" : "Right"}">⇶</button>
          <button class="np-doc-btn" data-cmd="justifyFull" title="${ctx.isZh ? "两端对齐" : "Justify"}">☰</button>
          <select class="np-doc-select" id="np-doc-lh" title="${ctx.isZh ? "行距" : "Line Spacing"}">
            <option value="" selected>${ctx.isZh ? "原文档行距" : "Doc Spacing"}</option>
            <option value="1.2">1.0× 行距</option>
            <option value="1.45">1.25×</option>
            <option value="1.75">1.5×</option>
            <option value="2.1">2.0×</option>
          </select>
          <span class="np-doc-sep"></span>
          <div class="np-doc-styles-strip">
            <button class="np-doc-style-pill" data-block="P" style="font-size:11px">${ctx.isZh ? "正文" : "Normal"}</button>
            <button class="np-doc-style-pill" data-block="H1" style="font-size:13px;font-weight:700">${ctx.isZh ? "标题 1" : "H1"}</button>
            <button class="np-doc-style-pill" data-block="H2" style="font-size:12px;font-weight:700">${ctx.isZh ? "标题 2" : "H2"}</button>
            <button class="np-doc-style-pill" data-block="H3" style="font-size:11.5px;font-weight:600">${ctx.isZh ? "标题 3" : "H3"}</button>
            <button class="np-doc-style-pill" data-block="H4" style="font-size:11px;font-weight:600">${ctx.isZh ? "标题 4" : "H4"}</button>
            <button class="np-doc-style-pill" data-block="BLOCKQUOTE" style="font-size:11px;color:var(--text-muted)">${ctx.isZh ? "引用" : "Quote"}</button>
          </div>
          <span class="np-doc-sep"></span>
          <button class="np-doc-btn" data-act="toggle-find">🔍 ${ctx.isZh ? "查找替换" : "Find"}</button>
        </div>

        <!-- TAB 2: 插入 (Insert) -->
        <div class="np-doc-bar" data-rpane="insert" style="display:none">
          <button class="np-doc-btn" data-act="ins-blank-page">📄 ${ctx.isZh ? "空白页" : "Blank Page"}</button>
          <button class="np-doc-btn" data-act="ins-cover">📘 ${ctx.isZh ? "封面" : "Cover Page"}</button>
          <button class="np-doc-btn" data-act="ins-page-break">✂ ${ctx.isZh ? "分页符" : "Page Break"}</button>
          <button class="np-doc-btn" data-act="toggle-hf">📑 ${ctx.isZh ? "页眉 / 页脚 / 页码" : "Header & Footer"}</button>
          <span class="np-doc-sep"></span>
          <button class="np-doc-btn" data-act="ins-table">▦ ${ctx.isZh ? "插入表格" : "Table"}</button>
          <button class="np-doc-btn" data-act="ins-image">🖼 ${ctx.isZh ? "插入图片" : "Image"}</button>
          <button class="np-doc-btn" data-cmd="insertHorizontalRule">— ${ctx.isZh ? "分割线" : "Divider"}</button>
        </div>

        <!-- TAB 3: 页面 (Page Layout) -->
        <div class="np-doc-bar" data-rpane="page" style="display:none">
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text-secondary)">
            ${ctx.isZh ? "页边距" : "Margins"}
            <select class="np-doc-select" id="np-doc-margin">
              <option value="doc" selected>${ctx.isZh ? "原文档边距" : "Doc Margins"}</option>
              <option value="normal">${ctx.isZh ? "常规" : "Normal"}</option>
              <option value="narrow">${ctx.isZh ? "窄边距" : "Narrow"}</option>
              <option value="wide">${ctx.isZh ? "宽边距" : "Wide"}</option>
            </select>
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text-secondary)">
            ${ctx.isZh ? "纸张方向" : "Orientation"}
            <select class="np-doc-select" id="np-doc-orient">
              <option value="portrait" selected>${ctx.isZh ? "纵向 A4" : "Portrait"}</option>
              <option value="landscape">${ctx.isZh ? "横向 A4" : "Landscape"}</option>
            </select>
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text-secondary)">
            ${ctx.isZh ? "页面视图" : "Page View"}
            <select class="np-doc-select" id="np-doc-layout">
              <option value="auto" selected>${ctx.isZh ? "自动（宽屏双页并排）" : "Auto (2-Page Side by Side)"}</option>
              <option value="single">${ctx.isZh ? "始终单页" : "Single Page"}</option>
              <option value="two">${ctx.isZh ? "强制双页并排" : "Two Pages"}</option>
            </select>
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text-secondary)">
            ${ctx.isZh ? "纸张底色" : "Page Color"}
            <select class="np-doc-select" id="np-doc-pagebg">
              <option value="" selected>${ctx.isZh ? "默认纯白" : "Default"}</option>
              <option value="#fdfbf3">${ctx.isZh ? "护眼米黄" : "Warm Paper"}</option>
              <option value="#f1f8f4">${ctx.isZh ? "护眼浅绿" : "Soft Green"}</option>
              <option value="#f8fafc">${ctx.isZh ? "淡雅灰白" : "Cool Gray"}</option>
            </select>
          </label>
        </div>
      </div>

      <!-- Optional Header/Footer/PageNumber Editor Bar -->
      <div class="np-doc-subbar" id="np-doc-hfbar" style="display:none">
        <span style="font-weight:600;color:var(--text-secondary)">${ctx.isZh ? "页眉页脚设置：" : "Header/Footer:"}</span>
        <input class="np-doc-find-input" id="np-doc-hdr-in" placeholder="${ctx.isZh ? "输入页眉文字..." : "Header text..."}" />
        <input class="np-doc-find-input" id="np-doc-ftr-in" placeholder="${ctx.isZh ? "输入页脚文字..." : "Footer text..."}" />
        <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer">
          <input type="checkbox" id="np-doc-diff-first-chk" />
          ${ctx.isZh ? "首页不同" : "Different 1st Page"}
        </label>
        <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer">
          <input type="checkbox" id="np-doc-pgnum-chk" checked />
          ${ctx.isZh ? "显示页码" : "Page Numbers"}
        </label>
        <button class="np-doc-btn active" data-act="apply-hf">${ctx.isZh ? "应用" : "Apply"}</button>
        <button class="np-doc-btn" data-act="toggle-hf">✕</button>
      </div>

      <!-- Optional Find & Replace Bar -->
      <div class="np-doc-subbar" id="np-doc-findbar" style="display:none">
        <input class="np-doc-find-input" id="np-doc-find-q" placeholder="${ctx.isZh ? "查找文字..." : "Find..."}" />
        <input class="np-doc-find-input" id="np-doc-rep-q" placeholder="${ctx.isZh ? "替换为..." : "Replace..."}" />
        <button class="np-doc-btn" data-act="find-next">${ctx.isZh ? "查找下一个" : "Next"}</button>
        <button class="np-doc-btn" data-act="replace-all">${ctx.isZh ? "全部替换" : "Replace All"}</button>
        <button class="np-doc-btn" data-act="toggle-find">✕</button>
      </div>

      <div class="np-doc-body">
        <aside class="np-doc-outline" id="np-doc-outline">
          <div class="np-doc-outline-hdr">
            <span>${ctx.isZh ? "文档目录" : "Outline"}</span>
          </div>
          <div class="np-doc-outline-list" id="np-doc-outline-list"></div>
        </aside>
        <div class="np-doc-canvas" id="np-doc-canvas">
          <div class="np-doc-pages" id="np-doc-pages"></div>
        </div>
      </div>

      <div class="np-doc-footer">
        <div style="display:flex;align-items:center;gap:12px">
          <span id="np-doc-page-stat">页面: 1 / 1</span>
          <span id="np-doc-stats">0 字</span>
          <span id="np-doc-path" style="opacity:0.75;max-width:360px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(state.filePath || (ctx.isZh ? "新建 Word 文档（⌘S 保存）" : "Unsaved Word Doc"))}</span>
        </div>
        <div style="display:flex;align-items:center;gap:5px">
          <button class="np-doc-btn" data-act="zoom-out">−</button>
          <span id="np-doc-zoom" style="font-family:monospace;min-width:40px;text-align:center;cursor:pointer" title="${ctx.isZh ? "点击重置 100%" : "Reset 100%"}">100%</span>
          <button class="np-doc-btn" data-act="zoom-in">+</button>
        </div>
      </div>
    </div>
  `;

  const rootEl = container.querySelector("#np-doc-root");
  const canvas = container.querySelector("#np-doc-canvas");
  const pagesHost = container.querySelector("#np-doc-pages");
  const outlinePane = container.querySelector("#np-doc-outline");
  const outlineList = container.querySelector("#np-doc-outline-list");
  const findBar = container.querySelector("#np-doc-findbar");
  const hfBar = container.querySelector("#np-doc-hfbar");

  const getAllPageEditors = () => Array.from(pagesHost.querySelectorAll(".np-doc-editor-area"));
  const getActiveEditor = () => {
    const editors = getAllPageEditors();
    const sel = window.getSelection();
    if (sel && sel.anchorNode) {
      const hit = editors.find((ed) => ed.contains(sel.anchorNode));
      if (hit) return hit;
    }
    return editors[state.activePageIdx] || editors[0] || null;
  };

  const applyPageGeometry = () => {
    const baseW = state.orientation === "landscape" ? Math.max(state.pageWpx, state.pageHpx) : Math.min(state.pageWpx, state.pageHpx);
    const baseH = state.orientation === "landscape" ? Math.min(state.pageWpx, state.pageHpx) : Math.max(state.pageWpx, state.pageHpx);

    let padT = state.padTopPx;
    let padR = state.padRightPx;
    let padB = state.padBottomPx;
    let padL = state.padLeftPx;
    if (state.margin === "narrow") {
      padT = 36;
      padB = 36;
      padL = 36;
      padR = 36;
    } else if (state.margin === "normal") {
      padT = 56;
      padB = 56;
      padL = 62;
      padR = 62;
    } else if (state.margin === "wide") {
      padT = 76;
      padB = 76;
      padL = 88;
      padR = 88;
    }

    const visualW = Math.round(baseW * state.zoom);
    const pages = Array.from(pagesHost.querySelectorAll(".np-doc-page"));
    const total = pages.length;

    const availW = canvas.clientWidth - 40;
    const canFitTwo = availW >= visualW * 2 + 24;
    const useTwoUp =
      state.layoutMode === "two" ||
      (state.layoutMode === "auto" && total > 1 && (canFitTwo || state.zoom <= 0.72));

    pagesHost.classList.toggle("single-col", !useTwoUp);
    pagesHost.style.maxWidth = useTwoUp ? `${visualW * 2 + 28}px` : "none";

    pages.forEach((pg, idx) => {
      pg.style.width = `${baseW}px`;
      pg.style.minHeight = `${baseH}px`;
      pg.style.padding = `${padT}px ${padR}px ${padB}px ${padL}px`;
      pg.style.zoom = String(state.zoom);
      pg.style.background = state.pageBg || "";

      const ed = pg.querySelector(".np-doc-editor-area");
      if (ed && state.lineHeight) ed.style.lineHeight = state.lineHeight;

      const isFirst = idx === 0;
      const hdrText = isFirst && state.differentFirstPage ? state.firstHeaderText : state.headerText;
      const ftrText = isFirst && state.differentFirstPage ? state.firstFooterText : state.footerText;

      const hdr = pg.querySelector(".np-doc-page-header");
      if (hdr) {
        hdr.style.display = hdrText ? "flex" : "none";
        hdr.style.top = `${Math.max(12, Math.min(padT - 20, state.headerDistPx))}px`;
        hdr.style.left = `${padL}px`;
        hdr.style.right = `${padR}px`;
        hdr.innerHTML = `<span></span><span>${escHtml(hdrText)}</span>`;
      }
      const ftr = pg.querySelector(".np-doc-page-footer");
      if (ftr) {
        const showPageNumHere = state.showPageNum && !(isFirst && state.differentFirstPage && !ftrText);
        const showFtr = Boolean(ftrText || showPageNumHere);
        ftr.style.display = showFtr ? "flex" : "none";
        ftr.style.bottom = `${Math.max(12, Math.min(padB - 20, state.footerDistPx))}px`;
        ftr.style.left = `${padL}px`;
        ftr.style.right = `${padR}px`;
        ftr.innerHTML = `<span>${escHtml(ftrText)}</span><span>${showPageNumHere ? `${idx + 1} / ${total}` : ""}</span>`;
      }
    });

    const zEl = container.querySelector("#np-doc-zoom");
    if (zEl) zEl.textContent = `${Math.round(state.zoom * 100)}%`;
    const psEl = container.querySelector("#np-doc-page-stat");
    if (psEl)
      psEl.textContent = ctx.isZh
        ? `页面: ${Math.min(state.activePageIdx + 1, total)} / ${total}`
        : `Page ${Math.min(state.activePageIdx + 1, total)} / ${total}`;
  };

  const refreshOutlineAndStats = () => {
    const editors = getAllPageEditors();
    const totalChars = editors.reduce((acc, ed) => acc + (ed.innerText || "").replace(/\s+/g, "").length, 0);
    const statsEl = container.querySelector("#np-doc-stats");
    if (statsEl) statsEl.textContent = ctx.isZh ? `${totalChars} 字` : `${totalChars} chars`;

    const headings = [];
    editors.forEach((ed) => {
      ed.querySelectorAll("h1, h2, h3, h4, [data-outline-lvl]").forEach((h) => {
        if (!headings.includes(h)) headings.push(h);
      });
    });

    if (headings.length === 0) {
      outlineList.innerHTML = `<div style="padding:14px 8px;color:var(--text-muted);font-size:11px">${ctx.isZh ? "暂无标题（点上方「标题 1–4」即可生成目录）" : "No headings yet"}</div>`;
      return;
    }
    outlineList.innerHTML = headings
      .map((h, i) => {
        const lvl = Number(h.getAttribute("data-outline-lvl")) || Number(h.tagName[1]) || 1;
        const label = (h.textContent || "").trim() || `Heading ${i + 1}`;
        return `<button class="np-doc-outline-item ${i === state.activeOutlineIdx ? "active" : ""}" data-hidx="${i}" style="padding-left:${6 + (lvl - 1) * 14}px" title="${escHtml(label)}">${escHtml(label)}</button>`;
      })
      .join("");
    outlineList.querySelectorAll("[data-hidx]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-hidx"));
        const target = headings[idx];
        if (!target) return;
        state.activeOutlineIdx = idx;
        outlineList.querySelectorAll(".np-doc-outline-item").forEach((el, j) => el.classList.toggle("active", j === idx));
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.classList.remove("np-doc-flash");
        void target.offsetWidth;
        target.classList.add("np-doc-flash");
      })
    );
  };

  const createPageDom = (html, hardBreak = false) => {
    const pg = document.createElement("div");
    pg.className = "np-doc-page";
    pg.innerHTML = `
      <div class="np-doc-page-header" style="display:none"></div>
      <div class="np-doc-editor-area" contenteditable="true" spellcheck="false" data-hard-break="${hardBreak ? "1" : "0"}">${html}</div>
      <div class="np-doc-page-footer"></div>
    `;
    const ed = pg.querySelector(".np-doc-editor-area");
    ed.addEventListener("focus", () => {
      const idx = getAllPageEditors().indexOf(ed);
      if (idx >= 0) {
        state.activePageIdx = idx;
        applyPageGeometry();
      }
    });
    ed.addEventListener("input", () => {
      markDirty(true, false);
      refreshOutlineAndStats();
    });
    ed.addEventListener("mouseup", () => {
      if (!state.painterFormat) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      const fmt = state.painterFormat;
      if (fmt.bold) document.execCommand("bold");
      if (fmt.italic) document.execCommand("italic");
      if (fmt.underline) document.execCommand("underline");
      if (fmt.color) document.execCommand("foreColor", false, fmt.color);
      if (fmt.bg) document.execCommand("hiliteColor", false, fmt.bg);
      if (fmt.fontFamily) document.execCommand("fontName", false, fmt.fontFamily);
      if (fmt.fontSizePt) applyInlineFontSize(fmt.fontSizePt);
      state.painterFormat = null;
      rootEl.classList.remove("np-doc-painter-active");
      container.querySelector('[data-act="format-painter"]')?.classList.remove("active");
      markDirty(true, true);
    });
    return pg;
  };

  const loadPagesIntoDom = (pageObjs) => {
    pagesHost.innerHTML = "";
    pageObjs.forEach((p) => {
      const html = typeof p === "string" ? p : p.html;
      const hb = typeof p === "string" ? false : Boolean(p.hardBreak);
      pagesHost.appendChild(createPageDom(html, hb));
    });
    applyPageGeometry();
    refreshOutlineAndStats();
  };

  const applyInlineFontSize = (pt) => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    document.execCommand("fontSize", false, "7");
    pagesHost.querySelectorAll('font[size="7"]').forEach((el) => {
      const sp = document.createElement("span");
      sp.style.fontSize = `${pt}pt`;
      while (el.firstChild) sp.appendChild(el.firstChild);
      el.replaceWith(sp);
    });
    markDirty(true, true);
  };

  const onCanvasScroll = () => {
    const topLine = canvas.getBoundingClientRect().top + 110;
    const pages = Array.from(pagesHost.querySelectorAll(".np-doc-page"));
    let curPg = 0;
    for (let i = 0; i < pages.length; i++) {
      if (pages[i].getBoundingClientRect().top <= topLine) curPg = i;
      else break;
    }
    const psEl = container.querySelector("#np-doc-page-stat");
    if (psEl) psEl.textContent = ctx.isZh ? `页面: ${curPg + 1} / ${pages.length}` : `Page ${curPg + 1} / ${pages.length}`;

    const headings = Array.from(pagesHost.querySelectorAll("h1, h2, h3, h4, [data-outline-lvl]"));
    if (headings.length === 0) return;
    let active = 0;
    for (let i = 0; i < headings.length; i++) {
      if (headings[i].getBoundingClientRect().top <= topLine) active = i;
      else break;
    }
    if (active !== state.activeOutlineIdx) {
      state.activeOutlineIdx = active;
      outlineList.querySelectorAll(".np-doc-outline-item").forEach((el, j) => el.classList.toggle("active", j === active));
    }
  };
  canvas.addEventListener("scroll", onCanvasScroll, { passive: true });

  const onWheel = (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    state.zoom = Math.max(0.4, Math.min(2.2, Math.round((state.zoom + delta) * 10) / 10));
    applyPageGeometry();
  };
  canvas.addEventListener("wheel", onWheel, { passive: false });

  const saveDocument = async (saveAs = false) => {
    let target = saveAs ? null : state.filePath;
    if (!target) {
      target = await ctx.workspace.saveFile(
        ctx.isZh ? "保存 Word 文档" : "Save Word Document",
        "新建文档.docx",
        ["docx"]
      );
      if (!target) return;
      if (!target.toLowerCase().endsWith(".docx")) target += ".docx";
    }
    try {
      let entries = null;
      // Prefer lossless in-place XML text patch when original .docx had rich styles & no structural rewrite occurred!
      if (state.originalEntries && !state.structuralDirty) {
        entries = tryLosslessPatchOriginalDocx(state.originalEntries, getAllPageEditors());
      }
      if (!entries) {
        entries = buildDocxFromPages(getAllPageEditors(), {
          headerText: state.headerText,
          footerText: state.footerText,
          showPageNum: state.showPageNum,
          differentFirstPage: state.differentFirstPage,
          orientation: state.orientation,
          margin: state.margin === "doc" ? "normal" : state.margin,
        });
      }
      await ctx.office.writeZip({ targetPath: target, entries });
      state.filePath = target;
      state.originalEntries = entries;
      state.structuralDirty = false;
      hooks.updateFilePath?.(target);
      const pathEl = container.querySelector("#np-doc-path");
      if (pathEl) pathEl.textContent = target;
      markDirty(false);
      ctx.ui.notify(ctx.isZh ? `已保存 ${target.split(/[\\/]/).pop()}` : "Saved");
    } catch (err) {
      ctx.ui.notify(ctx.isZh ? `保存 Word 失败: ${err}` : `Save failed: ${err}`);
    }
  };

  container.querySelectorAll("[data-rtab]").forEach((tabBtn) =>
    tabBtn.addEventListener("click", () => {
      const name = tabBtn.getAttribute("data-rtab");
      state.ribbonTab = name;
      container.querySelectorAll("[data-rtab]").forEach((b) => b.classList.toggle("active", b === tabBtn));
      container.querySelectorAll("[data-rpane]").forEach((p) => {
        p.style.display = p.getAttribute("data-rpane") === name ? "flex" : "none";
      });
    })
  );

  container.querySelector('[data-act="toggle-outline"]').addEventListener("click", () => {
    state.showOutline = !state.showOutline;
    outlinePane.style.display = state.showOutline ? "flex" : "none";
    setTimeout(applyPageGeometry, 30);
  });
  container.querySelector('[data-act="save-as"]').addEventListener("click", () => saveDocument(true));
  container.querySelector('[data-act="print"]').addEventListener("click", () => window.print());

  container.querySelector('[data-act="format-painter"]').addEventListener("click", (e) => {
    const btn = e.currentTarget;
    if (state.painterFormat) {
      state.painterFormat = null;
      rootEl.classList.remove("np-doc-painter-active");
      btn.classList.remove("active");
      return;
    }
    const sel = window.getSelection();
    const anchorEl =
      sel && sel.anchorNode
        ? sel.anchorNode.nodeType === 1
          ? sel.anchorNode
          : sel.anchorNode.parentElement
        : null;
    if (!anchorEl) {
      ctx.ui.notify(ctx.isZh ? "请先将光标放在带格式的文字上再点格式刷" : "Select formatted text first");
      return;
    }
    const cs = window.getComputedStyle(anchorEl);
    state.painterFormat = {
      bold: Number(cs.fontWeight) >= 600 || cs.fontWeight === "bold",
      italic: cs.fontStyle === "italic",
      underline: cs.textDecorationLine?.includes("underline"),
      color: cs.color,
      bg: cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent" ? cs.backgroundColor : null,
      fontFamily: cs.fontFamily,
      fontSizePt: Math.round((parseFloat(cs.fontSize) || 14) * 0.75),
    };
    rootEl.classList.add("np-doc-painter-active");
    btn.classList.add("active");
    ctx.ui.notify(ctx.isZh ? "格式刷已吸取样式：请划选目标文字应用" : "Format copied — drag over text to apply");
  });

  container.querySelectorAll("[data-cmd]").forEach((btn) =>
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      document.execCommand(btn.getAttribute("data-cmd"), false);
      markDirty(true, true);
      refreshOutlineAndStats();
    })
  );
  container.querySelectorAll("[data-block]").forEach((btn) =>
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      document.execCommand("formatBlock", false, btn.getAttribute("data-block"));
      markDirty(true, true);
      refreshOutlineAndStats();
    })
  );

  container.querySelector("#np-doc-font").addEventListener("change", (e) => {
    if (!e.target.value) return;
    document.execCommand("fontName", false, e.target.value);
    markDirty(true, true);
  });
  container.querySelector("#np-doc-size").addEventListener("change", (e) => {
    state.currentFontSizePt = Number(e.target.value) || 12;
    applyInlineFontSize(state.currentFontSizePt);
  });
  container.querySelector('[data-act="font-inc"]').addEventListener("mousedown", (e) => {
    e.preventDefault();
    state.currentFontSizePt = Math.min(48, state.currentFontSizePt + 2);
    applyInlineFontSize(state.currentFontSizePt);
  });
  container.querySelector('[data-act="font-dec"]').addEventListener("mousedown", (e) => {
    e.preventDefault();
    state.currentFontSizePt = Math.max(8, state.currentFontSizePt - 2);
    applyInlineFontSize(state.currentFontSizePt);
  });
  container.querySelector("#np-doc-fg").addEventListener("change", (e) => {
    document.execCommand("foreColor", false, e.target.value);
    markDirty(true, true);
  });
  container.querySelector("#np-doc-hi").addEventListener("change", (e) => {
    document.execCommand("hiliteColor", false, e.target.value);
    markDirty(true, true);
  });
  container.querySelector("#np-doc-lh").addEventListener("change", (e) => {
    state.lineHeight = e.target.value;
    applyPageGeometry();
  });

  const insertNewPage = () => {
    const newPg = createPageDom("<p><br/></p>", true);
    const pages = Array.from(pagesHost.querySelectorAll(".np-doc-page"));
    const curPgEl = pages[state.activePageIdx];
    if (curPgEl && curPgEl.nextSibling) pagesHost.insertBefore(newPg, curPgEl.nextSibling);
    else pagesHost.appendChild(newPg);
    state.activePageIdx = Math.min(state.activePageIdx + 1, pagesHost.children.length - 1);
    applyPageGeometry();
    newPg.scrollIntoView({ behavior: "smooth", block: "center" });
    newPg.querySelector(".np-doc-editor-area")?.focus();
    markDirty(true, true);
  };
  container.querySelector('[data-act="ins-blank-page"]').addEventListener("click", insertNewPage);
  container.querySelector('[data-act="ins-page-break"]').addEventListener("click", insertNewPage);

  container.querySelector('[data-act="ins-cover"]').addEventListener("click", () => {
    const today = new Date().toISOString().slice(0, 10);
    const coverHtml = `<div class="np-doc-cover-box"><h1>${ctx.isZh ? "文档主标题" : "Document Title"}</h1><p style="font-size:1.15em;color:#475569">${ctx.isZh ? "副标题 / 方案概述" : "Subtitle"}</p><p style="margin-top:24px;color:#64748b">${ctx.isZh ? "作者：" : "Author: "}NotePadPro &emsp; ${today}</p></div>`;
    const coverPg = createPageDom(coverHtml, false);
    if (pagesHost.firstChild) {
      pagesHost.firstChild.querySelector(".np-doc-editor-area")?.setAttribute("data-hard-break", "1");
      pagesHost.insertBefore(coverPg, pagesHost.firstChild);
    } else {
      pagesHost.appendChild(coverPg);
    }
    state.activePageIdx = 0;
    state.differentFirstPage = true;
    applyPageGeometry();
    refreshOutlineAndStats();
    coverPg.scrollIntoView({ behavior: "smooth", block: "start" });
    markDirty(true, true);
  });

  const toggleHf = () => {
    state.showHeaderFooterBar = !state.showHeaderFooterBar;
    hfBar.style.display = state.showHeaderFooterBar ? "flex" : "none";
    if (state.showHeaderFooterBar) {
      container.querySelector("#np-doc-hdr-in").value = state.headerText;
      container.querySelector("#np-doc-ftr-in").value = state.footerText;
      container.querySelector("#np-doc-diff-first-chk").checked = state.differentFirstPage;
      container.querySelector("#np-doc-pgnum-chk").checked = state.showPageNum;
    }
  };
  container.querySelectorAll('[data-act="toggle-hf"]').forEach((b) => b.addEventListener("click", toggleHf));
  container.querySelector('[data-act="apply-hf"]').addEventListener("click", () => {
    state.headerText = (container.querySelector("#np-doc-hdr-in")?.value || "").trim();
    state.footerText = (container.querySelector("#np-doc-ftr-in")?.value || "").trim();
    state.differentFirstPage = Boolean(container.querySelector("#np-doc-diff-first-chk")?.checked);
    state.showPageNum = Boolean(container.querySelector("#np-doc-pgnum-chk")?.checked);
    applyPageGeometry();
    markDirty(true, true);
    ctx.ui.notify(ctx.isZh ? "页眉页脚与页码已更新" : "Header & footer updated");
  });

  container.querySelector('[data-act="ins-table"]').addEventListener("click", () => {
    const spec = window.prompt(ctx.isZh ? "输入表格行列（如 3x4）" : "Table rows x cols (e.g. 3x4)", "3x4");
    if (!spec) return;
    const m = /^(\d+)\s*[xX×*]\s*(\d+)$/.exec(spec.trim());
    const rows = Math.max(1, Math.min(20, m ? Number(m[1]) : 3));
    const cols = Math.max(1, Math.min(12, m ? Number(m[2]) : 4));
    let html = '<table class="np-doc-rich-table" style="width:100%;border-collapse:collapse"><tbody>';
    for (let r = 0; r < rows; r++) {
      html += "<tr>";
      for (let c = 0; c < cols; c++) html += '<td style="border:1px solid #cbd5e1;padding:5pt 8pt"><p><br/></p></td>';
      html += "</tr>";
    }
    html += "</tbody></table><p><br/></p>";
    const ed = getActiveEditor();
    ed?.focus();
    document.execCommand("insertHTML", false, html);
    markDirty(true, true);
  });

  container.querySelector('[data-act="ins-image"]').addEventListener("click", async () => {
    const imgPath = await ctx.workspace.pickFile(ctx.isZh ? "选择要插入的图片" : "Pick Image", [
      "png", "jpg", "jpeg", "gif", "webp",
    ]);
    if (!imgPath) return;
    try {
      const b64 = await ctx.workspace.readFileBase64(imgPath);
      const dataUrl = `data:${mimeForPath(imgPath)};base64,${b64}`;
      const ed = getActiveEditor();
      ed?.focus();
      document.execCommand("insertHTML", false, `<p><img src="${dataUrl}" /></p><p><br/></p>`);
      markDirty(true, true);
    } catch (err) {
      ctx.ui.notify(String(err));
    }
  });

  container.querySelector("#np-doc-margin").addEventListener("change", (e) => {
    state.margin = e.target.value;
    applyPageGeometry();
    markDirty(true, true);
  });
  container.querySelector("#np-doc-orient").addEventListener("change", (e) => {
    state.orientation = e.target.value;
    applyPageGeometry();
    markDirty(true, true);
  });
  container.querySelector("#np-doc-layout").addEventListener("change", (e) => {
    state.layoutMode = e.target.value;
    applyPageGeometry();
  });
  container.querySelector("#np-doc-pagebg").addEventListener("change", (e) => {
    state.pageBg = e.target.value;
    applyPageGeometry();
  });

  container.querySelector('[data-act="zoom-in"]').addEventListener("click", () => {
    state.zoom = Math.min(2.2, Math.round((state.zoom + 0.1) * 10) / 10);
    applyPageGeometry();
  });
  container.querySelector('[data-act="zoom-out"]').addEventListener("click", () => {
    state.zoom = Math.max(0.4, Math.round((state.zoom - 0.1) * 10) / 10);
    applyPageGeometry();
  });
  container.querySelector("#np-doc-zoom").addEventListener("click", () => {
    state.zoom = 1;
    applyPageGeometry();
  });

  const toggleFind = () => {
    state.showFind = !state.showFind;
    findBar.style.display = state.showFind ? "flex" : "none";
    if (state.showFind) container.querySelector("#np-doc-find-q")?.focus();
  };
  container.querySelectorAll('[data-act="toggle-find"]').forEach((b) => b.addEventListener("click", toggleFind));
  container.querySelector('[data-act="find-next"]').addEventListener("click", () => {
    const q = (container.querySelector("#np-doc-find-q")?.value || "").trim();
    if (!q) return;
    if (!window.find(q, false, false, true, false, false, false)) {
      ctx.ui.notify(ctx.isZh ? "未找到更多匹配项" : "No more matches");
    }
  });
  container.querySelector('[data-act="replace-all"]').addEventListener("click", () => {
    const q = container.querySelector("#np-doc-find-q")?.value || "";
    const rep = container.querySelector("#np-doc-rep-q")?.value || "";
    if (!q) return;
    let count = 0;
    getAllPageEditors().forEach((ed) => {
      const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.nodeValue && node.nodeValue.includes(q)) {
          const parts = node.nodeValue.split(q);
          count += parts.length - 1;
          node.nodeValue = parts.join(rep);
        }
      }
    });
    if (count > 0) {
      markDirty(true, false);
      refreshOutlineAndStats();
    }
    ctx.ui.notify(ctx.isZh ? `已替换 ${count} 处` : `Replaced ${count}`);
  });

  const onKeyDown = (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "f") {
      e.preventDefault();
      state.showFind = true;
      findBar.style.display = "flex";
      container.querySelector("#np-doc-find-q")?.focus();
    } else if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveDocument(false);
    }
  };
  const onHostSave = (ev) => {
    if (ev.detail?.path && ev.detail.path === state.filePath) {
      saveDocument(false);
    }
  };
  const onResize = () => applyPageGeometry();

  container.addEventListener("keydown", onKeyDown);
  window.addEventListener("np-office-save", onHostSave);
  window.addEventListener("resize", onResize);

  if (initialFilePath) {
    loadPagesIntoDom([{ html: `<p style="color:var(--text-muted)">${ctx.isZh ? "正在高保真解析 Word 文档..." : "Loading document..."}</p>`, hardBreak: false }]);
    ctx.office
      .readZip(initialFilePath, true)
      .then(async (entries) => {
        state.originalEntries = entries;
        const parsed = parseDocxRich(entries);
        const sec = parsed.section;
        state.pageWpx = sec.pageWpx;
        state.pageHpx = sec.pageHpx;
        state.orientation = sec.orientation;
        state.padTopPx = sec.padTopPx;
        state.padRightPx = sec.padRightPx;
        state.padBottomPx = sec.padBottomPx;
        state.padLeftPx = sec.padLeftPx;
        state.headerDistPx = sec.headerDistPx;
        state.footerDistPx = sec.footerDistPx;
        state.margin = "doc";
        state.differentFirstPage = sec.differentFirstPage;
        state.headerText = sec.defaultHeaderText;
        state.firstHeaderText = sec.firstHeaderText;
        state.footerText = sec.defaultFooterText;
        state.firstFooterText = sec.firstFooterText;

        const orientSel = container.querySelector("#np-doc-orient");
        if (orientSel) orientSel.value = sec.orientation;

        const pages = await paginateBlocksByRealHeight(parsed.blocks, sec, rootEl);
        // Auto-fit initial zoom slightly if 2 pages can sit cleanly side-by-side on wide screens
        loadPagesIntoDom(pages);
        markDirty(false);
      })
      .catch((err) => {
        loadPagesIntoDom([{ html: `<p style="color:var(--danger)">${escHtml(String(err))}</p>`, hardBreak: false }]);
      });
  } else {
    state.margin = "normal";
    loadPagesIntoDom([
      {
        html: `<h1>${ctx.isZh ? "未命名文档" : "Untitled Document"}</h1><p>${ctx.isZh ? "在这里开始编辑你的 Word 文档..." : "Start writing your document..."}</p>`,
        hardBreak: false,
      },
    ]);
  }

  return () => {
    canvas.removeEventListener("scroll", onCanvasScroll);
    canvas.removeEventListener("wheel", onWheel);
    container.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("np-office-save", onHostSave);
    window.removeEventListener("resize", onResize);
  };
}

export function activate(ctx) {
  ctx.ui.registerToolbarAction({
    id: "new-word",
    label: ctx.isZh ? "Word 文档工作室（新建文档）" : "Word Studio (New Doc)",
    icon: "word",
    onClick: () => ctx.ui.openPanel("word-studio-blank"),
  });

  ctx.ui.registerPanel({
    id: "word-studio-blank",
    title: ctx.isZh ? "Word 文档" : "Word Doc",
    render(container) {
      return mountWordWorkspace(ctx, container, null);
    },
  });

  ctx.ui.registerFileHandler({
    id: "docx-handler",
    extensions: ["docx"],
    render(container, fileCtx) {
      return mountWordWorkspace(ctx, container, fileCtx.filePath, {
        setDirty: fileCtx.setDirty,
        updateFilePath: fileCtx.updateFilePath,
      });
    },
  });

  ctx.ui.registerContextMenuAction({
    id: "open-in-word",
    label: ctx.isZh ? "在 Word 文档工作室中打开" : "Open in Word Studio",
    icon: "word",
    scopes: ["sidebar-file", "tab"],
    extensions: ["docx"],
    onClick: (target) => {
      if (target.path) ctx.editor.openFile(target.path);
    },
  });
}

export function deactivate() {}
