// Excel Studio v1.0.0 — Lightweight OOXML (.xlsx) & CSV Spreadsheet Plugin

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

function colToLetter(col) {
  let n = col + 1;
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function letterToCol(letters) {
  let col = 0;
  const up = letters.toUpperCase();
  for (let i = 0; i < up.length; i++) {
    col = col * 26 + (up.charCodeAt(i) - 64);
  }
  return col - 1;
}

function cellKey(r, c) {
  return `${r},${c}`;
}

function addrOf(r, c) {
  return `${colToLetter(c)}${r + 1}`;
}

function parseAddr(ref) {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  return { r: parseInt(m[2], 10) - 1, c: letterToCol(m[1]) };
}

function createEmptySheet(name = "Sheet1") {
  return {
    name,
    rows: 40,
    cols: 14,
    cells: {}, // "r,c" -> { raw: string, style?: { bold?, italic?, align?, color?, bg?, numFmt? } }
    colWidths: {}, // colIdx -> px
    merges: [], // { r1, c1, r2, c2 }
    freezeTop: false,
  };
}

// ==================== CSV Parser & Serializer ====================

function parseCsvText(text) {
  const clean = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQ) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQ = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  const sheet = createEmptySheet("Sheet1");
  let maxC = 14;
  rows.forEach((cols, r) => {
    if (cols.length > maxC) maxC = cols.length;
    cols.forEach((val, c) => {
      if (val !== "") sheet.cells[cellKey(r, c)] = { raw: val };
    });
  });
  sheet.rows = Math.max(40, rows.length + 10);
  sheet.cols = Math.max(14, maxC + 2);
  return { sheets: [sheet] };
}

function serializeCsv(sheet, evalCell, opts = {}) {
  const { includeBom = true, lineEnding = "LF" } = opts;
  let maxR = 0;
  let maxC = 0;
  for (const k of Object.keys(sheet.cells)) {
    const [r, c] = k.split(",").map(Number);
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  }
  const lines = [];
  for (let r = 0; r <= maxR; r++) {
    const vals = [];
    for (let c = 0; c <= maxC; c++) {
      const cell = sheet.cells[cellKey(r, c)];
      const raw = cell && cell.raw !== undefined ? String(cell.raw) : "";
      const v = raw.startsWith("=") ? String(evalCell(sheet, r, c).display ?? "") : raw;
      if (/[",\r\n]/.test(v)) vals.push(`"${v.replace(/"/g, '""')}"`);
      else vals.push(v);
    }
    lines.push(vals.join(","));
  }
  const nl = lineEnding === "CRLF" ? "\r\n" : "\n";
  return (includeBom ? "\uFEFF" : "") + lines.join(nl) + nl;
}

// ==================== OOXML (.xlsx) Reader ====================

function parseXmlDoc(xmlText) {
  return new DOMParser().parseFromString(xmlText, "application/xml");
}

function getByLocalName(parent, localName) {
  const out = [];
  const all = parent.getElementsByTagName("*");
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) out.push(all[i]);
  }
  return out;
}

function parseColorAttr(el) {
  if (!el) return null;
  const rgb = el.getAttribute("rgb");
  if (!rgb) return null;
  const hex = rgb.length === 8 ? rgb.slice(2) : rgb;
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex}`;
  return null;
}

function parseXlsxZipEntries(entries) {
  const byName = new Map(entries.map((e) => [e.name, e.text || ""]));
  const sharedStrings = [];
  const ssXml = byName.get("xl/sharedStrings.xml");
  if (ssXml) {
    const doc = parseXmlDoc(ssXml);
    for (const si of getByLocalName(doc, "si")) {
      const ts = getByLocalName(si, "t");
      sharedStrings.push(ts.map((t) => t.textContent || "").join(""));
    }
  }

  // Parse basic cell styles (bold, italic, text color, fill bg, alignment, numFmt)
  const styles = [];
  const stylesXml = byName.get("xl/styles.xml");
  if (stylesXml) {
    const doc = parseXmlDoc(stylesXml);
    const fonts = [];
    const fontsEl = getByLocalName(doc, "fonts")[0];
    if (fontsEl) {
      for (const f of getByLocalName(fontsEl, "font")) {
        const bold = getByLocalName(f, "b").length > 0;
        const italic = getByLocalName(f, "i").length > 0;
        const color = parseColorAttr(getByLocalName(f, "color")[0]);
        fonts.push({ bold, italic, color });
      }
    }
    const fills = [];
    const fillsEl = getByLocalName(doc, "fills")[0];
    if (fillsEl) {
      for (const fill of getByLocalName(fillsEl, "fill")) {
        const pf = getByLocalName(fill, "patternFill")[0];
        const pType = pf?.getAttribute("patternType");
        const fg = pType === "solid" ? parseColorAttr(getByLocalName(pf, "fgColor")[0]) : null;
        fills.push(fg);
      }
    }
    const cellXfsEl = getByLocalName(doc, "cellXfs")[0];
    if (cellXfsEl) {
      for (const xf of getByLocalName(cellXfsEl, "xf")) {
        const fIdx = parseInt(xf.getAttribute("fontId") || "0", 10);
        const fillIdx = parseInt(xf.getAttribute("fillId") || "0", 10);
        const numFmtId = parseInt(xf.getAttribute("numFmtId") || "0", 10);
        const alignEl = getByLocalName(xf, "alignment")[0];
        const align = alignEl?.getAttribute("horizontal") || undefined;
        let numFmt;
        if (numFmtId === 9 || numFmtId === 10) numFmt = "percent";
        else if (numFmtId === 3 || numFmtId === 4) numFmt = "comma";
        else if (numFmtId >= 5 && numFmtId <= 8) numFmt = "currency";
        const fnt = fonts[fIdx] || {};
        const bg = fills[fillIdx] || undefined;
        const st = {};
        if (fnt.bold) st.bold = true;
        if (fnt.italic) st.italic = true;
        if (fnt.color && fnt.color.toUpperCase() !== "#000000") st.color = fnt.color;
        if (bg && bg.toUpperCase() !== "#FFFFFF") st.bg = bg;
        if (align === "left" || align === "center" || align === "right") st.align = align;
        if (numFmt) st.numFmt = numFmt;
        styles.push(st);
      }
    }
  }

  // Parse workbook & rels
  const relMap = new Map();
  const relsXml = byName.get("xl/_rels/workbook.xml.rels");
  if (relsXml) {
    const rDoc = parseXmlDoc(relsXml);
    for (const rel of getByLocalName(rDoc, "Relationship")) {
      const id = rel.getAttribute("Id");
      let target = rel.getAttribute("Target") || "";
      target = target.replace(/^\/+/, "");
      if (!target.startsWith("xl/")) target = `xl/${target}`;
      if (id) relMap.set(id, target);
    }
  }

  const sheets = [];
  const wbXml = byName.get("xl/workbook.xml");
  if (wbXml) {
    const wDoc = parseXmlDoc(wbXml);
    const sheetEls = getByLocalName(wDoc, "sheet");
    sheetEls.forEach((shEl, idx) => {
      const name = shEl.getAttribute("name") || `Sheet${idx + 1}`;
      const rId =
        shEl.getAttribute("r:id") ||
        shEl.getAttributeNS(
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "id"
        );
      const targetPath = (rId && relMap.get(rId)) || `xl/worksheets/sheet${idx + 1}.xml`;
      const xml = byName.get(targetPath);
      const sheet = createEmptySheet(name);

      if (xml) {
        const sDoc = parseXmlDoc(xml);
        let maxR = 39;
        let maxC = 13;

        // Column widths
        for (const colEl of getByLocalName(sDoc, "col")) {
          const min = parseInt(colEl.getAttribute("min") || "1", 10) - 1;
          const max = parseInt(colEl.getAttribute("max") || String(min + 1), 10) - 1;
          const w = parseFloat(colEl.getAttribute("width") || "0");
          if (w > 0) {
            const px = Math.max(48, Math.min(420, Math.round(w * 7.8)));
            for (let c = min; c <= Math.min(max, min + 50); c++) {
              sheet.colWidths[c] = px;
            }
          }
        }

        // Cells
        for (const cEl of getByLocalName(sDoc, "c")) {
          const ref = cEl.getAttribute("r");
          const pos = ref ? parseAddr(ref) : null;
          if (!pos) continue;
          if (pos.r > maxR) maxR = pos.r;
          if (pos.c > maxC) maxC = pos.c;

          const t = cEl.getAttribute("t") || "";
          const sIdx = parseInt(cEl.getAttribute("s") || "-1", 10);
          const fEl = getByLocalName(cEl, "f")[0];
          const vEl = getByLocalName(cEl, "v")[0];
          let raw = "";
          if (fEl && (fEl.textContent || "").trim()) {
            const fText = fEl.textContent.trim();
            raw = fText.startsWith("=") ? fText : `=${fText}`;
          } else if (t === "s") {
            const si = parseInt(vEl?.textContent || "0", 10);
            raw = sharedStrings[si] ?? "";
          } else if (t === "inlineStr") {
            raw = getByLocalName(cEl, "t")
              .map((el) => el.textContent || "")
              .join("");
          } else if (t === "b") {
            raw = vEl?.textContent === "1" ? "TRUE" : "FALSE";
          } else if (vEl) {
            raw = vEl.textContent || "";
          }

          const st = sIdx >= 0 && styles[sIdx] ? { ...styles[sIdx] } : undefined;
          const hasStyle = st && Object.keys(st).length > 0;
          if (raw !== "" || hasStyle) {
            sheet.cells[cellKey(pos.r, pos.c)] = hasStyle ? { raw, style: st } : { raw };
          }
        }

        // Merged cells
        for (const mEl of getByLocalName(sDoc, "mergeCell")) {
          const ref = mEl.getAttribute("ref") || "";
          const [a, b] = ref.split(":");
          const p1 = a ? parseAddr(a) : null;
          const p2 = b ? parseAddr(b) : null;
          if (p1 && p2) {
            sheet.merges.push({
              r1: Math.min(p1.r, p2.r),
              c1: Math.min(p1.c, p2.c),
              r2: Math.max(p1.r, p2.r),
              c2: Math.max(p1.c, p2.c),
            });
          }
        }

        sheet.rows = Math.max(40, maxR + 10);
        sheet.cols = Math.max(14, maxC + 4);
      }
      sheets.push(sheet);
    });
  }

  if (sheets.length === 0) sheets.push(createEmptySheet("Sheet1"));
  return { sheets };
}

// ==================== OOXML (.xlsx) Writer ====================

function buildXlsxEntries(workbook, evalCell) {
  const shared = [];
  const sharedIdx = new Map();
  const internStr = (str) => {
    if (sharedIdx.has(str)) return sharedIdx.get(str);
    const idx = shared.length;
    shared.push(str);
    sharedIdx.set(str, idx);
    return idx;
  };

  // Deduplicate styles (fonts, fills, xfs)
  const fonts = [{ bold: false, italic: false, color: null }];
  const fontKeyMap = new Map([["0|0|", 0]]);
  const getFontId = (st) => {
    const key = `${st.bold ? 1 : 0}|${st.italic ? 1 : 0}|${st.color || ""}`;
    if (fontKeyMap.has(key)) return fontKeyMap.get(key);
    const id = fonts.length;
    fonts.push({ bold: !!st.bold, italic: !!st.italic, color: st.color || null });
    fontKeyMap.set(key, id);
    return id;
  };

  const fills = [null, "gray125"];
  const fillKeyMap = new Map([["", 0]]);
  const getFillId = (bg) => {
    const key = (bg || "").toUpperCase();
    if (fillKeyMap.has(key)) return fillKeyMap.get(key);
    const id = fills.length;
    fills.push(key);
    fillKeyMap.set(key, id);
    return id;
  };

  const xfs = [{ fontId: 0, fillId: 0, numFmtId: 0, align: "" }];
  const xfKeyMap = new Map([["0|0|0|", 0]]);
  const getStyleId = (st) => {
    if (!st || Object.keys(st).length === 0) return 0;
    const fontId = getFontId(st);
    const fillId = getFillId(st.bg);
    const numFmtId =
      st.numFmt === "percent" ? 10 : st.numFmt === "comma" ? 4 : st.numFmt === "currency" ? 7 : 0;
    const align = st.align || "";
    const key = `${fontId}|${fillId}|${numFmtId}|${align}`;
    if (xfKeyMap.has(key)) return xfKeyMap.get(key);
    const id = xfs.length;
    xfs.push({ fontId, fillId, numFmtId, align });
    xfKeyMap.set(key, id);
    return id;
  };

  const entries = [];
  const sheetContentTypes = [];
  const sheetRels = [];
  const sheetWbNodes = [];

  workbook.sheets.forEach((sheet, sIdx) => {
    const num = sIdx + 1;
    const relId = `rId${num}`;
    sheetContentTypes.push(
      `<Override PartName="/xl/worksheets/sheet${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );
    sheetRels.push(
      `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${num}.xml"/>`
    );
    sheetWbNodes.push(`<sheet name="${escXml(sheet.name)}" sheetId="${num}" r:id="${relId}"/>`);

    // Group non-empty cells by row
    const rowsMap = new Map();
    for (const [k, cell] of Object.entries(sheet.cells)) {
      if (!cell) continue;
      const hasStyle = cell.style && Object.keys(cell.style).length > 0;
      if ((cell.raw ?? "") === "" && !hasStyle) continue;
      const [r, c] = k.split(",").map(Number);
      if (!rowsMap.has(r)) rowsMap.set(r, []);
      rowsMap.get(r).push({ c, cell });
    }
    const sortedRows = Array.from(rowsMap.keys()).sort((a, b) => a - b);

    // Column widths XML
    const colEntries = Object.entries(sheet.colWidths)
      .map(([c, px]) => ({ c: Number(c), w: Math.max(4, px / 7.8) }))
      .sort((a, b) => a.c - b.c);
    const colsXml = colEntries.length
      ? `<cols>${colEntries
          .map(
            (ce) =>
              `<col min="${ce.c + 1}" max="${ce.c + 1}" width="${ce.w.toFixed(2)}" customWidth="1"/>`
          )
          .join("")}</cols>`
      : "";

    const rowsXml = sortedRows
      .map((r) => {
        const items = rowsMap.get(r).sort((a, b) => a.c - b.c);
        const cellsXml = items
          .map(({ c, cell }) => {
            const ref = addrOf(r, c);
            const sId = getStyleId(cell.style);
            const sAttr = sId > 0 ? ` s="${sId}"` : "";
            const raw = String(cell.raw ?? "");
            if (raw.startsWith("=")) {
              const ev = evalCell(sheet, r, c);
              const formula = escXml(raw.slice(1));
              if (typeof ev.value === "number" && Number.isFinite(ev.value)) {
                return `<c r="${ref}"${sAttr}><f>${formula}</f><v>${ev.value}</v></c>`;
              }
              return `<c r="${ref}" t="str"${sAttr}><f>${formula}</f><v>${escXml(String(ev.display ?? ""))}</v></c>`;
            }
            if (raw !== "" && !isNaN(Number(raw)) && /^-?\d+(\.\d+)?$/.test(raw.trim())) {
              return `<c r="${ref}"${sAttr}><v>${raw.trim()}</v></c>`;
            }
            if (raw === "") {
              return `<c r="${ref}"${sAttr}/>`;
            }
            const si = internStr(raw);
            return `<c r="${ref}" t="s"${sAttr}><v>${si}</v></c>`;
          })
          .join("");
        return `<row r="${r + 1}">${cellsXml}</row>`;
      })
      .join("");

    const mergesXml = sheet.merges.length
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges
          .map((m) => `<mergeCell ref="${addrOf(m.r1, m.c1)}:${addrOf(m.r2, m.c2)}"/>`)
          .join("")}</mergeCells>`
      : "";

    entries.push({
      name: `xl/worksheets/sheet${num}.xml`,
      text:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        colsXml +
        `<sheetData>${rowsXml}</sheetData>` +
        mergesXml +
        `</worksheet>`,
    });
  });

  const stylesRelId = `rId${workbook.sheets.length + 1}`;
  const ssRelId = `rId${workbook.sheets.length + 2}`;

  entries.push({
    name: "[Content_Types].xml",
    text:
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>` +
      sheetContentTypes.join("") +
      `</Types>`,
  });

  entries.push({
    name: "_rels/.rels",
    text:
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`,
  });

  entries.push({
    name: "xl/workbook.xml",
    text:
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${sheetWbNodes.join("")}</sheets>` +
      `</workbook>`,
  });

  entries.push({
    name: "xl/_rels/workbook.xml.rels",
    text:
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheetRels.join("") +
      `<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `<Relationship Id="${ssRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
      `</Relationships>`,
  });

  entries.push({
    name: "xl/sharedStrings.xml",
    text:
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">` +
      shared.map((s) => `<si><t xml:space="preserve">${escXml(s)}</t></si>`).join("") +
      `</sst>`,
  });

  const fontsXml = fonts
    .map((f) => {
      const rgb = f.color ? f.color.replace("#", "").toUpperCase() : null;
      return `<font>${f.bold ? "<b/>" : ""}${f.italic ? "<i/>" : ""}<sz val="11"/>${
        rgb ? `<color rgb="FF${rgb}"/>` : ""
      }<name val="Calibri"/></font>`;
    })
    .join("");

  const fillsXml = fills
    .map((fl) => {
      if (!fl) return `<fill><patternFill patternType="none"/></fill>`;
      if (fl === "gray125") return `<fill><patternFill patternType="gray125"/></fill>`;
      const rgb = fl.replace("#", "").toUpperCase();
      return `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
    })
    .join("");

  const xfsXml = xfs
    .map(
      (x) =>
        `<xf numFmtId="${x.numFmtId}" fontId="${x.fontId}" fillId="${x.fillId}" borderId="0" xfId="0"${
          x.fontId ? ' applyFont="1"' : ""
        }${x.fillId ? ' applyFill="1"' : ""}${x.numFmtId ? ' applyNumberFormat="1"' : ""}${
          x.align ? ' applyAlignment="1"' : ""
        }>${x.align ? `<alignment horizontal="${x.align}"/>` : ""}</xf>`
    )
    .join("");

  entries.push({
    name: "xl/styles.xml",
    text:
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="${fonts.length}">${fontsXml}</fonts>` +
      `<fills count="${fills.length}">${fillsXml}</fills>` +
      `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${xfs.length}">${xfsXml}</cellXfs>` +
      `</styleSheet>`,
  });

  return entries;
}

// ==================== Lightweight Formula Evaluator ====================

function formatDisplayValue(val, numFmt) {
  if (typeof val !== "number" || !Number.isFinite(val)) return String(val ?? "");
  if (numFmt === "percent") return `${(val * 100).toFixed(2)}%`;
  if (numFmt === "comma") return val.toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (numFmt === "currency") {
    return "¥" + val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(6)));
}

function createEvaluator(workbook) {
  const cache = new Map();
  const visiting = new Set();

  const findSheet = (name, fallback) => {
    if (!name) return fallback;
    const clean = name.replace(/^'|'$/g, "");
    return workbook.sheets.find((s) => s.name === clean) || fallback;
  };

  const toNum = (v) => {
    if (typeof v === "number") return v;
    if (typeof v === "boolean") return v ? 1 : 0;
    const s = String(v ?? "").trim();
    if (s === "") return 0;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  };

  const expandRange = (sh, r1, c1, r2, c2) => {
    const vals = [];
    const rs = Math.min(r1, r2);
    const re = Math.max(r1, r2);
    const cs = Math.min(c1, c2);
    const ce = Math.max(c1, c2);
    for (let r = rs; r <= re; r++) {
      for (let c = cs; c <= ce; c++) {
        vals.push(evalCell(sh, r, c).value);
      }
    }
    return vals;
  };

  const splitTopArgs = (s) => {
    const out = [];
    let cur = "";
    let depth = 0;
    let inStr = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"') {
        inStr = !inStr;
        cur += ch;
      } else if (!inStr && ch === "(") {
        depth++;
        cur += ch;
      } else if (!inStr && ch === ")") {
        depth--;
        cur += ch;
      } else if (!inStr && depth === 0 && ch === ",") {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim().length > 0) out.push(cur.trim());
    return out;
  };

  const evalRangeArg = (sheet, expr) => {
    const m = /^(?:([^!]+)!)?(\$?[A-Za-z]+\$?\d+):(\$?[A-Za-z]+\$?\d+)$/.exec(expr.trim());
    if (m) {
      const sh = findSheet(m[1], sheet);
      const p1 = parseAddr(m[2]);
      const p2 = parseAddr(m[3]);
      if (p1 && p2) return expandRange(sh, p1.r, p1.c, p2.r, p2.c);
    }
    return [evalExpr(sheet, expr)];
  };

  const evalExpr = (sheet, rawExpr) => {
    const expr = rawExpr.trim();
    if (!expr) return "";
    if (expr.startsWith('"') && expr.endsWith('"')) return expr.slice(1, -1).replace(/""/g, '"');
    if (/^TRUE$/i.test(expr)) return true;
    if (/^FALSE$/i.test(expr)) return false;

    // Strip wrapping parens
    if (expr.startsWith("(") && expr.endsWith(")")) {
      let d = 0;
      let wraps = true;
      let inS = false;
      for (let i = 0; i < expr.length - 1; i++) {
        if (expr[i] === '"') inS = !inS;
        else if (!inS && expr[i] === "(") d++;
        else if (!inS && expr[i] === ")") d--;
        if (d === 0) {
          wraps = false;
          break;
        }
      }
      if (wraps) return evalExpr(sheet, expr.slice(1, -1));
    }

    // Comparison operators (lowest precedence)
    const findOp = (ops) => {
      let d = 0;
      let inS = false;
      for (let i = expr.length - 1; i >= 0; i--) {
        const ch = expr[i];
        if (ch === '"') inS = !inS;
        if (inS) continue;
        if (ch === ")") d++;
        else if (ch === "(") d--;
        if (d !== 0) continue;
        for (const op of ops) {
          if (i - op.length + 1 >= 0 && expr.slice(i - op.length + 1, i + 1) === op) {
            const leftIdx = i - op.length + 1;
            if ((op === "+" || op === "-") && leftIdx === 0) continue;
            if ((op === "+" || op === "-") && /[+\-*/^(=<>]/.test(expr[leftIdx - 1] || "")) continue;
            return { op, idx: leftIdx };
          }
        }
      }
      return null;
    };

    const cmp = findOp(["<>", "<=", ">=", "=", "<", ">"]);
    if (cmp) {
      const a = evalExpr(sheet, expr.slice(0, cmp.idx));
      const b = evalExpr(sheet, expr.slice(cmp.idx + cmp.op.length));
      const na = toNum(a);
      const nb = toNum(b);
      const useNum = !isNaN(na) && !isNaN(nb) && a !== "" && b !== "";
      const lv = useNum ? na : String(a);
      const rv = useNum ? nb : String(b);
      if (cmp.op === "=") return lv === rv;
      if (cmp.op === "<>") return lv !== rv;
      if (cmp.op === "<") return lv < rv;
      if (cmp.op === ">") return lv > rv;
      if (cmp.op === "<=") return lv <= rv;
      if (cmp.op === ">=") return lv >= rv;
    }

    const add = findOp(["+", "-"]);
    if (add) {
      const a = toNum(evalExpr(sheet, expr.slice(0, add.idx)));
      const b = toNum(evalExpr(sheet, expr.slice(add.idx + 1)));
      if (isNaN(a) || isNaN(b)) return "#VALUE!";
      return add.op === "+" ? a + b : a - b;
    }

    const mul = findOp(["*", "/"]);
    if (mul) {
      const a = toNum(evalExpr(sheet, expr.slice(0, mul.idx)));
      const b = toNum(evalExpr(sheet, expr.slice(mul.idx + 1)));
      if (isNaN(a) || isNaN(b)) return "#VALUE!";
      if (mul.op === "/") return b === 0 ? "#DIV/0!" : a / b;
      return a * b;
    }

    const pow = findOp(["^"]);
    if (pow) {
      const a = toNum(evalExpr(sheet, expr.slice(0, pow.idx)));
      const b = toNum(evalExpr(sheet, expr.slice(pow.idx + 1)));
      return isNaN(a) || isNaN(b) ? "#VALUE!" : Math.pow(a, b);
    }

    // Unary minus
    if (expr.startsWith("-")) {
      const v = toNum(evalExpr(sheet, expr.slice(1)));
      return isNaN(v) ? "#VALUE!" : -v;
    }

    // Function call FUNC(arg1, arg2, ...)
    const fnMatch = /^([A-Za-z_][A-Za-z0-9_]*)\(([\s\S]*)\)$/.exec(expr);
    if (fnMatch) {
      const fn = fnMatch[1].toUpperCase();
      const rawArgs = splitTopArgs(fnMatch[2]);
      const nums = () =>
        rawArgs
          .flatMap((a) => evalRangeArg(sheet, a))
          .filter((v) => v !== "" && v !== null && v !== undefined)
          .map(toNum)
          .filter((n) => Number.isFinite(n));

      if (fn === "SUM") return nums().reduce((acc, x) => acc + x, 0);
      if (fn === "AVERAGE" || fn === "AVG") {
        const list = nums();
        return list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
      }
      if (fn === "COUNT") return nums().length;
      if (fn === "COUNTA") {
        return rawArgs
          .flatMap((a) => evalRangeArg(sheet, a))
          .filter((v) => String(v ?? "").trim() !== "").length;
      }
      if (fn === "MIN") {
        const list = nums();
        return list.length ? Math.min(...list) : 0;
      }
      if (fn === "MAX") {
        const list = nums();
        return list.length ? Math.max(...list) : 0;
      }
      if (fn === "IF") {
        const cond = evalExpr(sheet, rawArgs[0] || "FALSE");
        return cond ? evalExpr(sheet, rawArgs[1] || "") : evalExpr(sheet, rawArgs[2] || "");
      }
      if (fn === "IFERROR") {
        const v = evalExpr(sheet, rawArgs[0] || "");
        return typeof v === "string" && v.startsWith("#") ? evalExpr(sheet, rawArgs[1] || "") : v;
      }
      if (fn === "ROUND") {
        const v = toNum(evalExpr(sheet, rawArgs[0] || "0"));
        const d = toNum(evalExpr(sheet, rawArgs[1] || "0"));
        const f = Math.pow(10, d);
        return Math.round(v * f) / f;
      }
      if (fn === "ABS") return Math.abs(toNum(evalExpr(sheet, rawArgs[0] || "0")));
      if (fn === "SQRT") return Math.sqrt(toNum(evalExpr(sheet, rawArgs[0] || "0")));
      if (fn === "CONCAT" || fn === "CONCATENATE") {
        return rawArgs.flatMap((a) => evalRangeArg(sheet, a)).map((v) => String(v ?? "")).join("");
      }
      if (fn === "LEN") return String(evalExpr(sheet, rawArgs[0] || "")).length;
      if (fn === "UPPER") return String(evalExpr(sheet, rawArgs[0] || "")).toUpperCase();
      if (fn === "LOWER") return String(evalExpr(sheet, rawArgs[0] || "")).toLowerCase();
      if (fn === "TRIM") return String(evalExpr(sheet, rawArgs[0] || "")).trim();
      if (fn === "TODAY") return new Date().toISOString().slice(0, 10);
      if (fn === "SUMIF" || fn === "COUNTIF") {
        const rangeVals = evalRangeArg(sheet, rawArgs[0] || "");
        const crit = String(evalExpr(sheet, rawArgs[1] || ""));
        const sumVals = rawArgs[2] ? evalRangeArg(sheet, rawArgs[2]) : rangeVals;
        const matchCrit = (v) => {
          const m = /^(<=|>=|<>|<|>|=)(.*)$/.exec(crit);
          if (m) {
            const target = toNum(m[2]);
            const nv = toNum(v);
            if (!isNaN(target) && !isNaN(nv)) {
              if (m[1] === ">") return nv > target;
              if (m[1] === "<") return nv < target;
              if (m[1] === ">=") return nv >= target;
              if (m[1] === "<=") return nv <= target;
              if (m[1] === "<>") return nv !== target;
              return nv === target;
            }
          }
          return String(v) === crit;
        };
        let acc = 0;
        let cnt = 0;
        rangeVals.forEach((rv, i) => {
          if (matchCrit(rv)) {
            cnt++;
            const sn = toNum(sumVals[i]);
            if (Number.isFinite(sn)) acc += sn;
          }
        });
        return fn === "COUNTIF" ? cnt : acc;
      }
      return "#NAME?";
    }

    // Cell reference (with optional Sheet! prefix)
    const refMatch = /^(?:([^!]+)!)?(\$?[A-Za-z]+\$?\d+)$/.exec(expr);
    if (refMatch) {
      const sh = findSheet(refMatch[1], sheet);
      const pos = parseAddr(refMatch[2]);
      if (!pos) return "#REF!";
      return evalCell(sh, pos.r, pos.c).value;
    }

    const n = Number(expr);
    if (Number.isFinite(n)) return n;
    return "#NAME?";
  };

  const evalCell = (sheet, r, c) => {
    const ck = `${sheet.name}!${r},${c}`;
    if (cache.has(ck)) return cache.get(ck);
    const cell = sheet.cells[cellKey(r, c)];
    if (!cell || cell.raw === undefined || cell.raw === "") {
      const empty = { value: "", display: "" };
      cache.set(ck, empty);
      return empty;
    }
    const raw = String(cell.raw);
    if (raw.startsWith("=")) {
      if (visiting.has(ck)) return { value: "#CYCLE!", display: "#CYCLE!" };
      visiting.add(ck);
      let val;
      try {
        val = evalExpr(sheet, raw.slice(1));
      } catch {
        val = "#ERROR!";
      } finally {
        visiting.delete(ck);
      }
      const res = {
        value: val,
        display: formatDisplayValue(val, cell.style?.numFmt),
      };
      cache.set(ck, res);
      return res;
    }
    const trimmed = raw.trim();
    // Preserve leading zeros (e.g. stock codes "000001", zip codes "00123") and >15-digit IDs verbatim!
    const hasLeadingZero = /^-?0\d+$/.test(trimmed);
    const tooLongInt = /^-?\d{16,}$/.test(trimmed);
    const isNum =
      trimmed !== "" && !hasLeadingZero && !tooLongInt && /^-?\d+(\.\d+)?$/.test(trimmed);
    const val = isNum ? Number(trimmed) : raw;
    const res = {
      value: val,
      display: isNum ? formatDisplayValue(val, cell.style?.numFmt) : raw,
    };
    cache.set(ck, res);
    return res;
  };

  return evalCell;
}

// ==================== Main Spreadsheet UI Renderer ====================

function mountExcelWorkspace(ctx, container, initialFilePath, hooks = {}) {
  const state = {
    filePath: initialFilePath || null,
    workbook: { sheets: [createEmptySheet("Sheet1")] },
    sheetIdx: 0,
    sel: { r1: 0, c1: 0, r2: 0, c2: 0 },
    editing: null, // { r, c, value }
    undoStack: [],
    redoStack: [],
    dirty: false,
    showFind: false,
    findQuery: "",
    replaceQuery: "",
    draggingSel: false,
    loading: Boolean(initialFilePath),
  };

  const curSheet = () => state.workbook.sheets[state.sheetIdx] || state.workbook.sheets[0];

  const markDirty = (v = true) => {
    state.dirty = v;
    hooks.setDirty?.(v);
  };

  const pushUndo = () => {
    state.undoStack.push(JSON.stringify(state.workbook));
    if (state.undoStack.length > 40) state.undoStack.shift();
    state.redoStack = [];
    markDirty(true);
  };

  const doUndo = () => {
    if (!state.undoStack.length) return;
    state.redoStack.push(JSON.stringify(state.workbook));
    state.workbook = JSON.parse(state.undoStack.pop());
    if (state.sheetIdx >= state.workbook.sheets.length) state.sheetIdx = 0;
    markDirty(true);
    render();
  };

  const doRedo = () => {
    if (!state.redoStack.length) return;
    state.undoStack.push(JSON.stringify(state.workbook));
    state.workbook = JSON.parse(state.redoStack.pop());
    if (state.sheetIdx >= state.workbook.sheets.length) state.sheetIdx = 0;
    markDirty(true);
    render();
  };

  const normSel = () => ({
    r1: Math.min(state.sel.r1, state.sel.r2),
    c1: Math.min(state.sel.c1, state.sel.c2),
    r2: Math.max(state.sel.r1, state.sel.r2),
    c2: Math.max(state.sel.c1, state.sel.c2),
  });

  const setCellRaw = (r, c, rawVal, recordUndo = true) => {
    const sh = curSheet();
    const k = cellKey(r, c);
    const prev = sh.cells[k]?.raw ?? "";
    if (prev === rawVal) return;
    if (recordUndo) pushUndo();
    const existing = sh.cells[k];
    if (rawVal === "" && (!existing?.style || Object.keys(existing.style).length === 0)) {
      delete sh.cells[k];
    } else {
      sh.cells[k] = { ...(existing || {}), raw: rawVal };
    }
  };

  const applyStyleToSel = (updater) => {
    const sh = curSheet();
    const s = normSel();
    pushUndo();
    for (let r = s.r1; r <= s.r2; r++) {
      for (let c = s.c1; c <= s.c2; c++) {
        const k = cellKey(r, c);
        const cur = sh.cells[k] || { raw: "" };
        const nextStyle = { ...(cur.style || {}) };
        updater(nextStyle);
        sh.cells[k] = { ...cur, style: nextStyle };
      }
    }
    render();
  };

  const loadFromDisk = async (path) => {
    state.loading = true;
    render();
    try {
      const low = path.toLowerCase();
      if (low.endsWith(".csv")) {
        if (typeof ctx.workspace.readFileWithMeta === "function") {
          const meta = await ctx.workspace.readFileWithMeta(path);
          state.csvEncoding = meta.encoding || "UTF-8";
          state.csvLineEnding = meta.lineEnding || "LF";
          state.workbook = parseCsvText(meta.content);
        } else {
          const text = await ctx.workspace.readFile(path);
          state.csvEncoding = "UTF-8";
          state.csvLineEnding = "LF";
          state.workbook = parseCsvText(text);
        }
      } else {
        const entries = await ctx.office.readZip(path, false);
        state.workbook = parseXlsxZipEntries(entries);
      }
      state.filePath = path;
      state.sheetIdx = 0;
      state.sel = { r1: 0, c1: 0, r2: 0, c2: 0 };
      state.undoStack = [];
      state.redoStack = [];
      markDirty(false);
    } catch (err) {
      ctx.ui.notify(ctx.isZh ? `打开表格失败: ${err}` : `Failed to open: ${err}`);
    } finally {
      state.loading = false;
      render();
    }
  };

  const saveWorkbook = async (saveAs = false) => {
    let target = saveAs ? null : state.filePath;
    if (!target) {
      target = await ctx.workspace.saveFile(
        ctx.isZh ? "保存 Excel 表格" : "Save Spreadsheet",
        "新建表格.xlsx",
        ["xlsx"]
      );
      if (!target) return;
      if (!target.toLowerCase().endsWith(".xlsx") && !target.toLowerCase().endsWith(".csv")) {
        target += ".xlsx";
      }
    }
    try {
      const evalCell = createEvaluator(state.workbook);
      if (target.toLowerCase().endsWith(".csv")) {
        const enc = state.csvEncoding || "UTF-8";
        const le = state.csvLineEnding || "LF";
        // Preserve original encoding/BOM/line-ending when saving an existing CSV (no forced BOM/LF!)
        const csvOut = serializeCsv(curSheet(), evalCell, {
          includeBom: false,
          lineEnding: "LF",
        });
        await ctx.workspace.writeFile(target, csvOut, enc, le);
      } else {
        const entries = buildXlsxEntries(state.workbook, evalCell);
        await ctx.office.writeZip({ targetPath: target, entries });
      }
      state.filePath = target;
      hooks.updateFilePath?.(target);
      markDirty(false);
      ctx.ui.notify(ctx.isZh ? `已保存 ${target.split(/[\\/]/).pop()}` : "Saved");
      render();
    } catch (err) {
      ctx.ui.notify(ctx.isZh ? `保存失败: ${err}` : `Save failed: ${err}`);
    }
  };

  const exportCsv = async () => {
    const baseName = state.filePath
      ? state.filePath.split(/[\\/]/).pop().replace(/\.(xlsx|csv)$/i, "")
      : curSheet().name;
    const target = await ctx.workspace.saveFile(
      ctx.isZh ? "导出当前工作表为 CSV" : "Export Sheet as CSV",
      `${baseName}.csv`,
      ["csv"]
    );
    if (!target) return;
    try {
      const evalCell = createEvaluator(state.workbook);
      await ctx.workspace.writeFile(target, serializeCsv(curSheet(), evalCell), "UTF-8");
      ctx.ui.notify(ctx.isZh ? `已导出 CSV：${target.split(/[\\/]/).pop()}` : "Exported CSV");
    } catch (err) {
      ctx.ui.notify(String(err));
    }
  };

  const commitInlineEdit = (moveDir = null) => {
    if (!state.editing) return;
    const { r, c, value } = state.editing;
    state.editing = null;
    setCellRaw(r, c, value, true);
    if (moveDir === "down") {
      const nr = Math.min(curSheet().rows - 1, r + 1);
      state.sel = { r1: nr, c1: c, r2: nr, c2: c };
    } else if (moveDir === "right") {
      const nc = Math.min(curSheet().cols - 1, c + 1);
      state.sel = { r1: r, c1: nc, r2: r, c2: nc };
    }
    render();
    container.querySelector(".np-xls-grid-wrap")?.focus();
  };

  const render = () => {
    const sh = curSheet();
    const evalCell = createEvaluator(state.workbook);
    const s = normSel();
    const activeCell = sh.cells[cellKey(state.sel.r1, state.sel.c1)];
    const activeRaw = activeCell?.raw ?? "";
    const activeStyle = activeCell?.style || {};

    // Build merge lookup maps
    const mergeMaster = new Map();
    const mergeHidden = new Set();
    for (const m of sh.merges) {
      mergeMaster.set(cellKey(m.r1, m.c1), m);
      for (let r = m.r1; r <= m.r2; r++) {
        for (let c = m.c1; c <= m.c2; c++) {
          if (r !== m.r1 || c !== m.c1) mergeHidden.add(cellKey(r, c));
        }
      }
    }

    // Selection summary stats (Count, Sum, Avg)
    let countAll = 0;
    let countNum = 0;
    let sumNum = 0;
    for (let r = s.r1; r <= s.r2; r++) {
      for (let c = s.c1; c <= s.c2; c++) {
        const ev = evalCell(sh, r, c);
        if (ev.display !== "") {
          countAll++;
          if (typeof ev.value === "number" && Number.isFinite(ev.value)) {
            countNum++;
            sumNum += ev.value;
          }
        }
      }
    }

    const addrLabel =
      s.r1 === s.r2 && s.c1 === s.c2
        ? addrOf(s.r1, s.c1)
        : `${addrOf(s.r1, s.c1)}:${addrOf(s.r2, s.c2)}`;

    const findQ = state.showFind ? state.findQuery.trim().toLowerCase() : "";

    // Build table header & body HTML
    const colHdrs = [];
    for (let c = 0; c < sh.cols; c++) {
      const w = sh.colWidths[c] || 104;
      const selCol = c >= s.c1 && c <= s.c2;
      colHdrs.push(
        `<th class="np-xls-col-hdr ${selCol ? "sel-hdr" : ""}" data-col-hdr="${c}" style="width:${w}px">${colToLetter(c)}<div class="np-xls-col-resizer" data-resize-col="${c}"></div></th>`
      );
    }

    const bodyRows = [];
    for (let r = 0; r < sh.rows; r++) {
      const selRow = r >= s.r1 && r <= s.r2;
      const tds = [`<th class="np-xls-row-hdr ${selRow ? "sel-hdr" : ""}" data-row-hdr="${r}">${r + 1}</th>`];
      for (let c = 0; c < sh.cols; c++) {
        const k = cellKey(r, c);
        if (mergeHidden.has(k)) continue;
        const m = mergeMaster.get(k);
        const spanAttrs = m
          ? ` rowspan="${m.r2 - m.r1 + 1}" colspan="${m.c2 - m.c1 + 1}"`
          : "";
        const cell = sh.cells[k];
        const st = cell?.style || {};
        const ev = evalCell(sh, r, c);
        const isAct = r === state.sel.r1 && c === state.sel.c1;
        const inRng = r >= s.r1 && r <= s.r2 && c >= s.c1 && c <= s.c2 && !(s.r1 === s.r2 && s.c1 === s.c2);
        const hitFind = findQ && ev.display.toLowerCase().includes(findQ);

        const inlineCss = [
          st.bold ? "font-weight:700" : "",
          st.italic ? "font-style:italic" : "",
          st.color ? `color:${st.color}` : "",
          st.bg ? `background:${st.bg}` : "",
          st.align
            ? `text-align:${st.align}`
            : typeof ev.value === "number"
            ? "text-align:right"
            : "",
        ]
          .filter(Boolean)
          .join(";");

        const isEditingHere = state.editing && state.editing.r === r && state.editing.c === c;
        const inner = isEditingHere
          ? `<input class="np-xls-inline-input" id="np-xls-inline" value="${escHtml(state.editing.value)}" />`
          : escHtml(ev.display);

        tds.push(
          `<td class="np-xls-cell ${isAct ? "active-cell" : ""} ${inRng ? "in-range" : ""} ${hitFind ? "find-hit" : ""}" data-r="${r}" data-c="${c}"${spanAttrs}${inlineCss ? ` style="${inlineCss}"` : ""}>${inner}</td>`
        );
      }
      bodyRows.push(`<tr>${tds.join("")}</tr>`);
    }

    const scrollPrev = container.querySelector(".np-xls-grid-wrap");
    const prevScrollTop = scrollPrev ? scrollPrev.scrollTop : 0;
    const prevScrollLeft = scrollPrev ? scrollPrev.scrollLeft : 0;

    container.innerHTML = `
      <div class="np-xls-root">
        <div class="np-xls-toolbar">
          <button class="np-xls-btn" data-act="undo" ${state.undoStack.length ? "" : "disabled"} title="⌘/Ctrl+Z">↶</button>
          <button class="np-xls-btn" data-act="redo" ${state.redoStack.length ? "" : "disabled"} title="⌘/Ctrl+⇧+Z">↷</button>
          <span class="np-xls-sep"></span>
          <button class="np-xls-btn ${activeStyle.bold ? "active" : ""}" data-act="bold"><strong>B</strong></button>
          <button class="np-xls-btn ${activeStyle.italic ? "active" : ""}" data-act="italic"><em>I</em></button>
          <button class="np-xls-btn ${activeStyle.align === "left" ? "active" : ""}" data-align="left">⬱</button>
          <button class="np-xls-btn ${activeStyle.align === "center" ? "active" : ""}" data-align="center">≡</button>
          <button class="np-xls-btn ${activeStyle.align === "right" ? "active" : ""}" data-align="right">⇶</button>
          <input type="color" class="np-xls-color" id="np-xls-fg" value="${activeStyle.color || "#1e293b"}" title="${ctx.isZh ? "文字颜色" : "Text Color"}" />
          <input type="color" class="np-xls-color" id="np-xls-bg" value="${activeStyle.bg || "#ffffff"}" title="${ctx.isZh ? "单元格填充色" : "Fill Color"}" />
          <select class="np-xls-select" id="np-xls-numfmt" title="${ctx.isZh ? "数字格式" : "Number Format"}">
            <option value="" ${!activeStyle.numFmt ? "selected" : ""}>${ctx.isZh ? "常规" : "General"}</option>
            <option value="comma" ${activeStyle.numFmt === "comma" ? "selected" : ""}>1,234.56</option>
            <option value="percent" ${activeStyle.numFmt === "percent" ? "selected" : ""}>0.00%</option>
            <option value="currency" ${activeStyle.numFmt === "currency" ? "selected" : ""}>¥ 货币</option>
          </select>
          <button class="np-xls-btn" data-act="merge">${ctx.isZh ? "合并/拆分" : "Merge"}</button>
          <span class="np-xls-sep"></span>
          <button class="np-xls-btn" data-act="ins-row">${ctx.isZh ? "+行" : "+Row"}</button>
          <button class="np-xls-btn" data-act="del-row">${ctx.isZh ? "-行" : "-Row"}</button>
          <button class="np-xls-btn" data-act="ins-col">${ctx.isZh ? "+列" : "+Col"}</button>
          <button class="np-xls-btn" data-act="del-col">${ctx.isZh ? "-列" : "-Col"}</button>
          <span class="np-xls-sep"></span>
          <button class="np-xls-btn" data-act="sort-asc" title="${ctx.isZh ? "按当前列升序" : "Sort A-Z"}">A↓Z</button>
          <button class="np-xls-btn" data-act="sort-desc" title="${ctx.isZh ? "按当前列降序" : "Sort Z-A"}">Z↓A</button>
          <button class="np-xls-btn ${sh.freezeTop ? "active" : ""}" data-act="freeze">${ctx.isZh ? "冻结首行" : "Freeze Top"}</button>
          <button class="np-xls-btn ${state.showFind ? "active" : ""}" data-act="toggle-find">${ctx.isZh ? "查找替换" : "Find"}</button>
          <div style="margin-left:auto;display:flex;align-items:center;gap:4px">
            <button class="np-xls-btn" data-act="save-as">${ctx.isZh ? "另存为" : "Save As"}</button>
            <button class="np-xls-btn" data-act="export-csv">${ctx.isZh ? "导出 CSV" : "CSV"}</button>
          </div>
        </div>

        <div class="np-xls-fxbar">
          <span class="np-xls-addr">${addrLabel}</span>
          <span class="np-xls-fx-tag">fx</span>
          <input class="np-xls-fx-input" id="np-xls-fx" value="${escHtml(activeRaw)}" placeholder="${ctx.isZh ? "输入内容或公式（如 =SUM(A1:A10)、=AVERAGE(B1:B5)、=IF(A1>0,\"盈\",\"亏\")）" : "Enter value or formula (=SUM(A1:A10))"}" />
        </div>

        ${
          state.showFind
            ? `<div class="np-xls-findbar">
                <input class="np-xls-find-input" id="np-xls-find-q" value="${escHtml(state.findQuery)}" placeholder="${ctx.isZh ? "查找内容..." : "Find..."}" />
                <input class="np-xls-find-input" id="np-xls-rep-q" value="${escHtml(state.replaceQuery)}" placeholder="${ctx.isZh ? "替换为..." : "Replace with..."}" />
                <button class="np-xls-btn" data-act="replace-all">${ctx.isZh ? "全部替换" : "Replace All"}</button>
                <button class="np-xls-btn" data-act="toggle-find">✕</button>
              </div>`
            : ""
        }

        <div class="np-xls-grid-wrap" tabindex="0">
          ${
            state.loading
              ? `<div style="padding:36px;text-align:center;color:var(--text-muted)">${ctx.isZh ? "正在解析工作簿..." : "Loading workbook..."}</div>`
              : `<table class="np-xls-table ${sh.freezeTop ? "freeze-top" : ""}">
                  <thead><tr><th class="np-xls-corner"></th>${colHdrs.join("")}</tr></thead>
                  <tbody>${bodyRows.join("")}</tbody>
                </table>
                <div style="padding:8px 12px;display:flex;gap:8px">
                  <button class="np-xls-btn" data-act="more-rows">${ctx.isZh ? "+ 增加 20 行" : "+ 20 Rows"}</button>
                  <button class="np-xls-btn" data-act="more-cols">${ctx.isZh ? "+ 增加 5 列" : "+ 5 Cols"}</button>
                </div>`
          }
        </div>

        <div class="np-xls-footer">
          <div class="np-xls-sheets">
            ${state.workbook.sheets
              .map(
                (sheetItem, idx) =>
                  `<button class="np-xls-sheet-tab ${idx === state.sheetIdx ? "active" : ""}" data-sheet="${idx}">
                    <span>${escHtml(sheetItem.name)}</span>
                    ${
                      state.workbook.sheets.length > 1
                        ? `<span data-del-sheet="${idx}" style="opacity:0.55;font-size:10px">✕</span>`
                        : ""
                    }
                  </button>`
              )
              .join("")}
            <button class="np-xls-btn" data-act="add-sheet" title="${ctx.isZh ? "新建工作表" : "Add Sheet"}">+</button>
          </div>
          <div class="np-xls-stats">
            ${countAll > 0 ? `<span>${ctx.isZh ? "计数" : "Count"}: ${countAll}</span>` : ""}
            ${
              countNum > 0
                ? `<span>${ctx.isZh ? "求和" : "Sum"}: ${formatDisplayValue(sumNum, "")}</span>
                   <span>${ctx.isZh ? "平均" : "Avg"}: ${formatDisplayValue(sumNum / countNum, "")}</span>`
                : ""
            }
          </div>
        </div>
      </div>
    `;

    const wrap = container.querySelector(".np-xls-grid-wrap");
    if (wrap) {
      wrap.scrollTop = prevScrollTop;
      wrap.scrollLeft = prevScrollLeft;
    }

    // Bind inline edit input if active
    const inlineEl = container.querySelector("#np-xls-inline");
    if (inlineEl) {
      inlineEl.focus();
      inlineEl.setSelectionRange(inlineEl.value.length, inlineEl.value.length);
      inlineEl.addEventListener("input", () => {
        if (state.editing) state.editing.value = inlineEl.value;
      });
      inlineEl.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          commitInlineEdit("down");
        } else if (e.key === "Tab") {
          e.preventDefault();
          commitInlineEdit("right");
        } else if (e.key === "Escape") {
          e.preventDefault();
          state.editing = null;
          render();
          container.querySelector(".np-xls-grid-wrap")?.focus();
        }
      });
      inlineEl.addEventListener("blur", () => {
        commitInlineEdit(null);
      });
    }

    // Formula bar binding
    const fxEl = container.querySelector("#np-xls-fx");
    fxEl?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        setCellRaw(state.sel.r1, state.sel.c1, fxEl.value, true);
        const nr = Math.min(sh.rows - 1, state.sel.r1 + 1);
        state.sel = { r1: nr, c1: state.sel.c1, r2: nr, c2: state.sel.c1 };
        render();
        container.querySelector(".np-xls-grid-wrap")?.focus();
      }
    });
    fxEl?.addEventListener("blur", () => {
      setCellRaw(state.sel.r1, state.sel.c1, fxEl.value, true);
      render();
    });

    // Toolbar actions
    container.querySelector('[data-act="save"]')?.addEventListener("click", () => saveWorkbook(false));
    container.querySelector('[data-act="save-as"]')?.addEventListener("click", () => saveWorkbook(true));
    container.querySelector('[data-act="export-csv"]')?.addEventListener("click", exportCsv);
    container.querySelector('[data-act="undo"]')?.addEventListener("click", doUndo);
    container.querySelector('[data-act="redo"]')?.addEventListener("click", doRedo);
    container.querySelector('[data-act="bold"]')?.addEventListener("click", () => {
      const next = !activeStyle.bold;
      applyStyleToSel((st) => {
        if (next) st.bold = true;
        else delete st.bold;
      });
    });
    container.querySelector('[data-act="italic"]')?.addEventListener("click", () => {
      const next = !activeStyle.italic;
      applyStyleToSel((st) => {
        if (next) st.italic = true;
        else delete st.italic;
      });
    });
    container.querySelectorAll("[data-align]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const a = btn.getAttribute("data-align");
        applyStyleToSel((st) => {
          st.align = a;
        });
      })
    );
    container.querySelector("#np-xls-fg")?.addEventListener("change", (e) => {
      const color = e.target.value;
      applyStyleToSel((st) => {
        st.color = color;
      });
    });
    container.querySelector("#np-xls-bg")?.addEventListener("change", (e) => {
      const bg = e.target.value;
      applyStyleToSel((st) => {
        if (bg.toLowerCase() === "#ffffff") delete st.bg;
        else st.bg = bg;
      });
    });
    container.querySelector("#np-xls-numfmt")?.addEventListener("change", (e) => {
      const nf = e.target.value;
      applyStyleToSel((st) => {
        if (nf) st.numFmt = nf;
        else delete st.numFmt;
      });
    });

    container.querySelector('[data-act="merge"]')?.addEventListener("click", () => {
      pushUndo();
      const existingIdx = sh.merges.findIndex(
        (m) => m.r1 <= s.r2 && m.r2 >= s.r1 && m.c1 <= s.c2 && m.c2 >= s.c1
      );
      if (existingIdx >= 0) {
        sh.merges.splice(existingIdx, 1);
      } else if (s.r1 !== s.r2 || s.c1 !== s.c2) {
        sh.merges.push({ r1: s.r1, c1: s.c1, r2: s.r2, c2: s.c2 });
      }
      render();
    });

    // Row & column insert/delete
    const shiftCells = (axis, at, delta) => {
      pushUndo();
      const next = {};
      for (const [k, v] of Object.entries(sh.cells)) {
        let [r, c] = k.split(",").map(Number);
        if (axis === "row") {
          if (delta < 0 && r === at) continue;
          if (r >= at) r += delta;
        } else {
          if (delta < 0 && c === at) continue;
          if (c >= at) c += delta;
        }
        if (r >= 0 && c >= 0) next[cellKey(r, c)] = v;
      }
      sh.cells = next;
      if (axis === "row") sh.rows = Math.max(10, sh.rows + delta);
      else sh.cols = Math.max(5, sh.cols + delta);
      render();
    };
    container.querySelector('[data-act="ins-row"]')?.addEventListener("click", () => shiftCells("row", s.r1, 1));
    container.querySelector('[data-act="del-row"]')?.addEventListener("click", () => shiftCells("row", s.r1, -1));
    container.querySelector('[data-act="ins-col"]')?.addEventListener("click", () => shiftCells("col", s.c1, 1));
    container.querySelector('[data-act="del-col"]')?.addEventListener("click", () => shiftCells("col", s.c1, -1));

    // Sort by active column (keeps row 0 header if freezeTop is enabled)
    const sortByCol = (asc) => {
      const col = state.sel.c1;
      const startRow = sh.freezeTop ? 1 : 0;
      let maxR = startRow - 1;
      for (const k of Object.keys(sh.cells)) {
        const [r] = k.split(",").map(Number);
        if (r > maxR) maxR = r;
      }
      if (maxR <= startRow) return;
      pushUndo();
      const ev = createEvaluator(state.workbook);
      const rowData = [];
      for (let r = startRow; r <= maxR; r++) {
        const map = {};
        for (let c = 0; c < sh.cols; c++) {
          const item = sh.cells[cellKey(r, c)];
          if (item) map[c] = item;
        }
        rowData.push({ key: ev(sh, r, col).value, map });
      }
      rowData.sort((a, b) => {
        const emptyA = a.key === "" || a.key === null || a.key === undefined;
        const emptyB = b.key === "" || b.key === null || b.key === undefined;
        if (emptyA && emptyB) return 0;
        if (emptyA) return 1;
        if (emptyB) return -1;
        const cmp =
          typeof a.key === "number" && typeof b.key === "number"
            ? a.key - b.key
            : String(a.key).localeCompare(String(b.key), "zh-CN");
        return asc ? cmp : -cmp;
      });
      for (let r = startRow; r <= maxR; r++) {
        for (let c = 0; c < sh.cols; c++) delete sh.cells[cellKey(r, c)];
        const rowMap = rowData[r - startRow].map;
        for (const [cStr, val] of Object.entries(rowMap)) {
          sh.cells[cellKey(r, Number(cStr))] = val;
        }
      }
      render();
    };
    container.querySelector('[data-act="sort-asc"]')?.addEventListener("click", () => sortByCol(true));
    container.querySelector('[data-act="sort-desc"]')?.addEventListener("click", () => sortByCol(false));
    container.querySelector('[data-act="freeze"]')?.addEventListener("click", () => {
      sh.freezeTop = !sh.freezeTop;
      render();
    });
    container.querySelector('[data-act="toggle-find"]')?.addEventListener("click", () => {
      state.showFind = !state.showFind;
      render();
      if (state.showFind) container.querySelector("#np-xls-find-q")?.focus();
    });
    container.querySelector("#np-xls-find-q")?.addEventListener("input", (e) => {
      state.findQuery = e.target.value;
      render();
      const inp = container.querySelector("#np-xls-find-q");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    container.querySelector("#np-xls-rep-q")?.addEventListener("input", (e) => {
      state.replaceQuery = e.target.value;
    });
    container.querySelector('[data-act="replace-all"]')?.addEventListener("click", () => {
      const q = state.findQuery;
      if (!q) return;
      pushUndo();
      let count = 0;
      for (const cell of Object.values(sh.cells)) {
        if (cell.raw && String(cell.raw).includes(q)) {
          cell.raw = String(cell.raw).split(q).join(state.replaceQuery);
          count++;
        }
      }
      ctx.ui.notify(ctx.isZh ? `已替换 ${count} 个单元格` : `Replaced ${count} cells`);
      render();
    });

    container.querySelector('[data-act="more-rows"]')?.addEventListener("click", () => {
      sh.rows += 20;
      render();
    });
    container.querySelector('[data-act="more-cols"]')?.addEventListener("click", () => {
      sh.cols += 5;
      render();
    });

    // Sheet tabs
    container.querySelectorAll("[data-sheet]").forEach((btn) => {
      const idx = Number(btn.getAttribute("data-sheet"));
      btn.addEventListener("click", (e) => {
        if (e.target.closest("[data-del-sheet]")) return;
        state.sheetIdx = idx;
        state.sel = { r1: 0, c1: 0, r2: 0, c2: 0 };
        render();
      });
      btn.addEventListener("dblclick", () => {
        const curName = state.workbook.sheets[idx].name;
        const next = window.prompt(ctx.isZh ? "重命名工作表" : "Rename Sheet", curName);
        if (next && next.trim()) {
          pushUndo();
          state.workbook.sheets[idx].name = next.trim();
          render();
        }
      });
    });
    container.querySelectorAll("[data-del-sheet]").forEach((el) =>
      el.addEventListener("click", () => {
        const idx = Number(el.getAttribute("data-del-sheet"));
        if (state.workbook.sheets.length <= 1) return;
        pushUndo();
        state.workbook.sheets.splice(idx, 1);
        state.sheetIdx = Math.max(0, Math.min(state.sheetIdx, state.workbook.sheets.length - 1));
        render();
      })
    );
    container.querySelector('[data-act="add-sheet"]')?.addEventListener("click", () => {
      pushUndo();
      state.workbook.sheets.push(createEmptySheet(`Sheet${state.workbook.sheets.length + 1}`));
      state.sheetIdx = state.workbook.sheets.length - 1;
      state.sel = { r1: 0, c1: 0, r2: 0, c2: 0 };
      render();
    });

    // Cell mouse selection & double-click edit
    container.querySelectorAll("td.np-xls-cell").forEach((td) => {
      const r = Number(td.getAttribute("data-r"));
      const c = Number(td.getAttribute("data-c"));
      td.addEventListener("mousedown", (e) => {
        if (e.button !== 0 || state.editing) return;
        if (e.shiftKey) {
          state.sel.r2 = r;
          state.sel.c2 = c;
        } else {
          state.sel = { r1: r, c1: c, r2: r, c2: c };
          state.draggingSel = true;
        }
        render();
        container.querySelector(".np-xls-grid-wrap")?.focus();
      });
      td.addEventListener("mouseenter", () => {
        if (!state.draggingSel) return;
        if (state.sel.r2 !== r || state.sel.c2 !== c) {
          state.sel.r2 = r;
          state.sel.c2 = c;
          render();
        }
      });
      td.addEventListener("dblclick", () => {
        state.sel = { r1: r, c1: c, r2: r, c2: c };
        state.editing = { r, c, value: sh.cells[cellKey(r, c)]?.raw ?? "" };
        render();
      });
    });

    // Header selection & column resize
    container.querySelectorAll("[data-col-hdr]").forEach((th) =>
      th.addEventListener("mousedown", (e) => {
        if (e.target.closest("[data-resize-col]")) return;
        const c = Number(th.getAttribute("data-col-hdr"));
        state.sel = { r1: 0, c1: c, r2: sh.rows - 1, c2: c };
        render();
      })
    );
    container.querySelectorAll("[data-row-hdr]").forEach((th) =>
      th.addEventListener("mousedown", () => {
        const r = Number(th.getAttribute("data-row-hdr"));
        state.sel = { r1: r, c1: 0, r2: r, c2: sh.cols - 1 };
        render();
      })
    );
    container.querySelectorAll("[data-resize-col]").forEach((handle) =>
      handle.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const c = Number(handle.getAttribute("data-resize-col"));
        const startX = e.clientX;
        const startW = sh.colWidths[c] || 104;
        const onMove = (ev) => {
          sh.colWidths[c] = Math.max(48, Math.min(480, startW + (ev.clientX - startX)));
          const hdr = container.querySelector(`[data-col-hdr="${c}"]`);
          if (hdr) hdr.style.width = `${sh.colWidths[c]}px`;
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          markDirty(true);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      })
    );

    // Keyboard navigation, typing to edit, copy/paste TSV, undo/redo
    wrap?.addEventListener("keydown", async (e) => {
      if (state.editing) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveWorkbook(false);
        return;
      }
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        state.showFind = true;
        render();
        container.querySelector("#np-xls-find-q")?.focus();
        return;
      }
      if (mod && e.key.toLowerCase() === "c") {
        e.preventDefault();
        const ev = createEvaluator(state.workbook);
        const lines = [];
        for (let r = s.r1; r <= s.r2; r++) {
          const rowVals = [];
          for (let c = s.c1; c <= s.c2; c++) rowVals.push(ev(sh, r, c).display);
          lines.push(rowVals.join("\t"));
        }
        navigator.clipboard?.writeText(lines.join("\n"));
        ctx.ui.notify(ctx.isZh ? "已复制选区" : "Copied");
        return;
      }
      if (mod && e.key.toLowerCase() === "v") {
        e.preventDefault();
        try {
          const txt = await navigator.clipboard.readText();
          if (!txt) return;
          pushUndo();
          const lines = txt.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
          lines.forEach((line, dr) => {
            const cols = line.split("\t");
            cols.forEach((val, dc) => {
              const rr = state.sel.r1 + dr;
              const cc = state.sel.c1 + dc;
              if (rr >= sh.rows) sh.rows = rr + 5;
              if (cc >= sh.cols) sh.cols = cc + 2;
              setCellRaw(rr, cc, val, false);
            });
          });
          render();
        } catch {
          // ignore
        }
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        pushUndo();
        for (let r = s.r1; r <= s.r2; r++) {
          for (let c = s.c1; c <= s.c2; c++) {
            const k = cellKey(r, c);
            if (sh.cells[k]) sh.cells[k].raw = "";
          }
        }
        render();
        return;
      }
      if (e.key === "Enter" || e.key === "F2") {
        e.preventDefault();
        state.editing = {
          r: state.sel.r1,
          c: state.sel.c1,
          value: sh.cells[cellKey(state.sel.r1, state.sel.c1)]?.raw ?? "",
        };
        render();
        return;
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.key)) {
        e.preventDefault();
        let nr = state.sel.r1;
        let nc = state.sel.c1;
        if (e.key === "ArrowUp") nr = Math.max(0, nr - 1);
        if (e.key === "ArrowDown") nr = Math.min(sh.rows - 1, nr + 1);
        if (e.key === "ArrowLeft") nc = Math.max(0, nc - 1);
        if (e.key === "ArrowRight" || e.key === "Tab") {
          nc = Math.min(sh.cols - 1, nc + (e.shiftKey && e.key === "Tab" ? -1 : 1));
          nc = Math.max(0, nc);
        }
        state.sel = { r1: nr, c1: nc, r2: nr, c2: nc };
        render();
        return;
      }
      if (!mod && !e.altKey && e.key.length === 1) {
        e.preventDefault();
        state.editing = { r: state.sel.r1, c: state.sel.c1, value: e.key };
        render();
      }
    });
  };

  const onMouseUpGlobal = () => {
    state.draggingSel = false;
  };
  const onHostSave = (ev) => {
    const p = ev.detail?.path;
    if (p && p === state.filePath) {
      saveWorkbook(false);
    }
  };
  window.addEventListener("mouseup", onMouseUpGlobal);
  window.addEventListener("np-office-save", onHostSave);

  if (initialFilePath) {
    loadFromDisk(initialFilePath);
  } else {
    render();
  }

  return () => {
    window.removeEventListener("mouseup", onMouseUpGlobal);
    window.removeEventListener("np-office-save", onHostSave);
  };
}

export function activate(ctx) {
  let pendingOpenPath = null;

  ctx.ui.registerToolbarAction({
    id: "new-excel",
    label: ctx.isZh ? "Excel 表格工作室（新建空白表格）" : "Excel Studio (New Sheet)",
    icon: "excel",
    onClick: () => {
      pendingOpenPath = null;
      ctx.ui.openPanel("excel-studio-blank");
    },
  });

  // Standalone blank spreadsheet panel (or CSV opened via right-click)
  ctx.ui.registerPanel({
    id: "excel-studio-blank",
    title: ctx.isZh ? "Excel 表格" : "Excel Sheet",
    render(container) {
      const targetPath = pendingOpenPath;
      pendingOpenPath = null;
      return mountExcelWorkspace(ctx, container, targetPath);
    },
  });

  // Automatic file handler: takes over all .xlsx files cleanly when plugin is enabled!
  ctx.ui.registerFileHandler({
    id: "xlsx-handler",
    extensions: ["xlsx"],
    render(container, fileCtx) {
      return mountExcelWorkspace(ctx, container, fileCtx.filePath, {
        setDirty: fileCtx.setDirty,
        updateFilePath: fileCtx.updateFilePath,
      });
    },
  });

  // Right-click menu integration for .xlsx and .csv files
  ctx.ui.registerContextMenuAction({
    id: "open-in-excel",
    label: ctx.isZh ? "在 Excel 表格工作室中打开" : "Open in Excel Studio",
    icon: "excel",
    scopes: ["sidebar-file", "tab"],
    extensions: ["xlsx", "csv"],
    onClick: (target) => {
      if (!target.path) return;
      if (target.path.toLowerCase().endsWith(".xlsx")) {
        ctx.editor.openFile(target.path);
      } else {
        pendingOpenPath = target.path;
        ctx.ui.openPanel("excel-studio-blank");
      }
    },
  });
}

export function deactivate() {}
