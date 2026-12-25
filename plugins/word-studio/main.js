// Word Studio v1.1.0 — WPS-style 3-tab Ribbon (开始/插入/页面) + Multi-Page Automatic 2-Page Zoom Layout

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

function directChildrenByLocal(el, localName) {
  const out = [];
  for (let i = 0; i < el.children.length; i++) {
    if (el.children[i].localName === localName) out.push(el.children[i]);
  }
  return out;
}

function mimeForPath(name) {
  const low = name.toLowerCase();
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

// ==================== OOXML (.docx) Reader -> Paginated HTML Blocks ====================

function parseDocxToPages(entries) {
  const textByName = new Map();
  const binByName = new Map();
  for (const e of entries) {
    if (e.isBinary && e.base64) binByName.set(e.name, e.base64);
    else if (e.text) textByName.set(e.name, e.text);
  }

  const docXml = textByName.get("word/document.xml");
  if (!docXml) return { pages: ["<p><br/></p>"], headerText: "", footerText: "" };

  let headerText = "";
  let footerText = "";
  for (const [k, v] of textByName.entries()) {
    if (!headerText && /^word\/header\d*\.xml$/i.test(k)) {
      const hDoc = new DOMParser().parseFromString(v, "application/xml");
      headerText = getByLocal(hDoc, "t").map((t) => t.textContent || "").join("").trim();
    }
    if (!footerText && /^word\/footer\d*\.xml$/i.test(k)) {
      const fDoc = new DOMParser().parseFromString(v, "application/xml");
      footerText = getByLocal(fDoc, "t").map((t) => t.textContent || "").join("").trim();
    }
  }

  const relMap = new Map();
  const relsXml = textByName.get("word/_rels/document.xml.rels");
  if (relsXml) {
    const rDoc = new DOMParser().parseFromString(relsXml, "application/xml");
    for (const rel of getByLocal(rDoc, "Relationship")) {
      const id = rel.getAttribute("Id");
      let target = (rel.getAttribute("Target") || "").replace(/^\/+/, "");
      if (!target.startsWith("word/")) target = `word/${target}`;
      if (id) relMap.set(id, target);
    }
  }

  const doc = new DOMParser().parseFromString(docXml, "application/xml");
  const body = getByLocal(doc, "body")[0];
  if (!body) return { pages: ["<p><br/></p>"], headerText, footerText };

  const renderParagraph = (pEl, inTable = false) => {
    const pPr = directChildrenByLocal(pEl, "pPr")[0];
    let tag = "p";
    let align = "";
    let isList = false;
    let isQuote = false;
    let pageBreakBefore = false;

    if (pPr) {
      const pStyle = directChildrenByLocal(pPr, "pStyle")[0];
      const sv = (pStyle?.getAttribute("w:val") || pStyle?.getAttribute("val") || "").toLowerCase();
      if (/^(heading1|1|标题\s*1|title)$/.test(sv)) tag = "h1";
      else if (/^(heading2|2|标题\s*2|subtitle)$/.test(sv)) tag = "h2";
      else if (/^(heading3|3|标题\s*3)$/.test(sv)) tag = "h3";
      else if (/^(heading4|4|标题\s*4)$/.test(sv)) tag = "h4";
      else if (sv.includes("quote") || sv.includes("引用")) isQuote = true;

      const jc = directChildrenByLocal(pPr, "jc")[0];
      const jv = jc?.getAttribute("w:val") || jc?.getAttribute("val") || "";
      if (jv === "center" || jv === "right" || jv === "left" || jv === "both") {
        align = jv === "both" ? "justify" : jv;
      }
      if (directChildrenByLocal(pPr, "numPr").length > 0) isList = true;
      if (directChildrenByLocal(pPr, "pageBreakBefore").length > 0) pageBreakBefore = true;
    }

    let hasHardPageBreak = false;
    const parts = [];
    let plainLen = 0;

    for (const rEl of getByLocal(pEl, "r")) {
      const rPr = directChildrenByLocal(rEl, "rPr")[0];
      let bold = false;
      let italic = false;
      let underline = false;
      let strike = false;
      let vertAlign = "";
      let color = "";
      let bg = "";
      let fontSizePt = 0;

      if (rPr) {
        const bEl = directChildrenByLocal(rPr, "b")[0];
        if (bEl && bEl.getAttribute("w:val") !== "0" && bEl.getAttribute("w:val") !== "false") bold = true;
        const iEl = directChildrenByLocal(rPr, "i")[0];
        if (iEl && iEl.getAttribute("w:val") !== "0" && iEl.getAttribute("w:val") !== "false") italic = true;
        const uEl = directChildrenByLocal(rPr, "u")[0];
        if (uEl && uEl.getAttribute("w:val") !== "none") underline = true;
        const sEl = directChildrenByLocal(rPr, "strike")[0];
        if (sEl && sEl.getAttribute("w:val") !== "0") strike = true;
        const vaEl = directChildrenByLocal(rPr, "vertAlign")[0];
        vertAlign = vaEl?.getAttribute("w:val") || vaEl?.getAttribute("val") || "";
        const cEl = directChildrenByLocal(rPr, "color")[0];
        const cv = cEl?.getAttribute("w:val") || cEl?.getAttribute("val") || "";
        if (/^[0-9a-fA-F]{6}$/.test(cv) && cv.toUpperCase() !== "000000") color = `#${cv}`;
        const hiEl = directChildrenByLocal(rPr, "highlight")[0];
        const hv = hiEl?.getAttribute("w:val") || hiEl?.getAttribute("val") || "";
        if (hv && hv !== "none") {
          const map = { yellow: "#fef08a", green: "#bbf7d0", cyan: "#bae6fd", magenta: "#f5d0fe", red: "#fecaca", lightGray: "#e2e8f0" };
          bg = map[hv] || "#fef08a";
        }
        const szEl = directChildrenByLocal(rPr, "sz")[0];
        const szVal = parseInt(szEl?.getAttribute("w:val") || szEl?.getAttribute("val") || "0", 10);
        if (szVal > 0) fontSizePt = szVal / 2;
      }

      for (const blip of getByLocal(rEl, "blip")) {
        const embed =
          blip.getAttribute("r:embed") ||
          blip.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "embed");
        const target = embed ? relMap.get(embed) : null;
        const b64 = target ? binByName.get(target) : null;
        if (b64) {
          parts.push(`<img src="data:${mimeForPath(target)};base64,${b64}" />`);
          plainLen += 320;
        }
      }

      for (let ci = 0; ci < rEl.children.length; ci++) {
        const ch = rEl.children[ci];
        if (ch.localName === "br") {
          if ((ch.getAttribute("w:type") || ch.getAttribute("type")) === "page") {
            hasHardPageBreak = true;
          } else {
            parts.push("<br/>");
          }
        } else if (ch.localName === "tab") {
          parts.push("&emsp;");
        } else if (ch.localName === "t") {
          const rawTxt = ch.textContent || "";
          plainLen += rawTxt.length;
          let h = escHtml(rawTxt);
          if (!h) continue;
          const styles = [];
          if (color) styles.push(`color:${color}`);
          if (bg) styles.push(`background-color:${bg}`);
          if (fontSizePt && fontSizePt !== 11 && tag === "p") styles.push(`font-size:${fontSizePt}pt`);
          if (styles.length) h = `<span style="${styles.join(";")}">${h}</span>`;
          if (vertAlign === "superscript") h = `<sup>${h}</sup>`;
          if (vertAlign === "subscript") h = `<sub>${h}</sub>`;
          if (bold) h = `<strong>${h}</strong>`;
          if (italic) h = `<em>${h}</em>`;
          if (underline) h = `<u>${h}</u>`;
          if (strike) h = `<s>${h}</s>`;
          parts.push(h);
        }
      }
    }

    const inner = parts.join("") || "<br/>";
    const styleAttr = align ? ` style="text-align:${align}"` : "";
    let html;
    if (inTable) html = `<p${styleAttr}>${inner}</p>`;
    else if (isQuote) html = `<blockquote${styleAttr}>${inner}</blockquote>`;
    else if (isList) html = `<ul><li${styleAttr}>${inner}</li></ul>`;
    else html = `<${tag}${styleAttr}>${inner}</${tag}>`;

    const estWeight = Math.max(36, Math.ceil(plainLen / 38) * 28 + (tag.startsWith("h") ? 36 : 14));
    return { html, estWeight, pageBreakBefore, hasHardPageBreak };
  };

  const renderTable = (tblEl) => {
    const trHtml = [];
    let rowCount = 0;
    for (const tr of directChildrenByLocal(tblEl, "tr")) {
      rowCount++;
      const tdHtml = [];
      for (const tc of directChildrenByLocal(tr, "tc")) {
        const tcPr = directChildrenByLocal(tc, "tcPr")[0];
        const gridSpan = tcPr ? directChildrenByLocal(tcPr, "gridSpan")[0] : null;
        const span = parseInt(gridSpan?.getAttribute("w:val") || gridSpan?.getAttribute("val") || "1", 10);
        const paras = directChildrenByLocal(tc, "p").map((p) => renderParagraph(p, true).html).join("");
        tdHtml.push(`<td${span > 1 ? ` colspan="${span}"` : ""}>${paras || "<p><br/></p>"}</td>`);
      }
      trHtml.push(`<tr>${tdHtml.join("")}</tr>`);
    }
    return {
      html: `<table><tbody>${trHtml.join("")}</tbody></table>`,
      estWeight: Math.max(80, rowCount * 46),
      pageBreakBefore: false,
      hasHardPageBreak: false,
    };
  };

  // Paginate blocks into real A4 pages (respecting hard breaks + soft A4 height budget ~860px)
  const PAGE_BUDGET = 860;
  const pages = [];
  let curBlocks = [];
  let curWeight = 0;

  const flushPage = () => {
    if (curBlocks.length > 0) {
      pages.push(curBlocks.join("").replace(/<\/ul><ul>/g, ""));
      curBlocks = [];
      curWeight = 0;
    }
  };

  for (let i = 0; i < body.children.length; i++) {
    const child = body.children[i];
    let item = null;
    if (child.localName === "p") item = renderParagraph(child, false);
    else if (child.localName === "tbl") item = renderTable(child);
    if (!item) continue;

    if (item.pageBreakBefore && curBlocks.length > 0) {
      flushPage();
    }
    if (curBlocks.length > 0 && curWeight + item.estWeight > PAGE_BUDGET) {
      flushPage();
    }
    curBlocks.push(item.html);
    curWeight += item.estWeight;
    if (item.hasHardPageBreak) {
      flushPage();
    }
  }
  flushPage();

  if (pages.length === 0) pages.push("<p><br/></p>");
  return { pages, headerText, footerText };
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
      const tag = n.tagName.toLowerCase();
      if (tag === "br") {
        out.push("<w:r><w:br/></w:r>");
        return;
      }
      if (tag === "img") {
        const rId = registerImageDataUrl(n.getAttribute("src") || "");
        if (rId) {
          const id = docPrId++;
          const wPx = Math.min(540, Math.max(80, n.naturalWidth || n.clientWidth || 360));
          const hPx = Math.min(480, Math.max(60, n.naturalHeight ? Math.round((n.naturalHeight / (n.naturalWidth || 1)) * wPx) : n.clientHeight || 220));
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
            const tcPr = `<w:tcPr>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""}<w:tcBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/></w:tcBorders></w:tcPr>`;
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
    ribbonTab: "home", // "home" | "insert" | "page"
    dirty: false,
    zoom: 1,
    showOutline: true,
    showFind: false,
    showHeaderFooterBar: false,
    lineHeight: "1.75",
    margin: "normal", // "narrow" | "normal" | "wide"
    orientation: "portrait", // "portrait" | "landscape"
    pageBg: "",
    layoutMode: "auto", // "auto" | "single" | "two"
    headerText: "",
    footerText: "",
    showPageNum: true,
    activePageIdx: 0,
    activeOutlineIdx: 0,
    // Format Painter clipboard
    painterFormat: null, // { fontFamily, fontSize, bold, italic, underline, color, backgroundColor }
    currentFontSizePt: 12,
  };

  const markDirty = (v = true) => {
    state.dirty = v;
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
            <option value="1.2">1.0× 行距</option>
            <option value="1.45">1.25×</option>
            <option value="1.75" selected>1.5×</option>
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
              <option value="normal" selected>${ctx.isZh ? "常规" : "Normal"}</option>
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
              <option value="auto" selected>${ctx.isZh ? "自动（缩小时双页并排）" : "Auto (2-Page on Zoom Out)"}</option>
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
          <span id="np-doc-zoom" style="font-family:monospace;min-width:40px;text-align:center">100%</span>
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
    const baseW = state.orientation === "landscape" ? 1040 : 780;
    const baseH = state.orientation === "landscape" ? 740 : 1060;
    const basePad = state.margin === "narrow" ? 30 : state.margin === "wide" ? 76 : 52;

    const w = Math.round(baseW * state.zoom);
    const minH = Math.round(baseH * state.zoom);
    const padX = Math.round(basePad * state.zoom);
    const padY = Math.round(40 * state.zoom);
    const fSize = (14.5 * state.zoom).toFixed(1);

    const pages = Array.from(pagesHost.querySelectorAll(".np-doc-page"));
    const total = pages.length;

    // Auto 2-page side-by-side when zoomed out enough to fit 2 pages (or forced "two")!
    const availW = canvas.clientWidth - 40;
    const canFitTwo = availW >= w * 2 + 24;
    const useTwoUp =
      state.layoutMode === "two" ||
      (state.layoutMode === "auto" && total > 1 && (canFitTwo || state.zoom <= 0.72));

    pagesHost.classList.toggle("single-col", !useTwoUp);
    pagesHost.style.maxWidth = useTwoUp ? `${w * 2 + 24}px` : "none";

    pages.forEach((pg, idx) => {
      pg.style.width = `${w}px`;
      pg.style.minHeight = `${minH}px`;
      pg.style.padding = `${padY}px ${padX}px`;
      pg.style.fontSize = `${fSize}px`;
      pg.style.background = state.pageBg || "";
      const ed = pg.querySelector(".np-doc-editor-area");
      if (ed) ed.style.lineHeight = state.lineHeight;
      const hdr = pg.querySelector(".np-doc-page-header");
      if (hdr) {
        hdr.style.display = state.headerText ? "flex" : "none";
        hdr.innerHTML = `<span></span><span>${escHtml(state.headerText)}</span>`;
      }
      const ftr = pg.querySelector(".np-doc-page-footer");
      if (ftr) {
        const showFtr = Boolean(state.footerText || state.showPageNum);
        ftr.style.display = showFtr ? "flex" : "none";
        ftr.innerHTML = `<span>${escHtml(state.footerText)}</span><span>${
          state.showPageNum ? `${idx + 1} / ${total}` : ""
        }</span>`;
      }
    });

    const zEl = container.querySelector("#np-doc-zoom");
    if (zEl) zEl.textContent = `${Math.round(state.zoom * 100)}%`;
    const psEl = container.querySelector("#np-doc-page-stat");
    if (psEl) psEl.textContent = ctx.isZh ? `页面: ${Math.min(state.activePageIdx + 1, total)} / ${total}` : `Page ${Math.min(state.activePageIdx + 1, total)} / ${total}`;
  };

  const refreshOutlineAndStats = () => {
    const editors = getAllPageEditors();
    const totalChars = editors.reduce((acc, ed) => acc + (ed.innerText || "").replace(/\s+/g, "").length, 0);
    const statsEl = container.querySelector("#np-doc-stats");
    if (statsEl) statsEl.textContent = ctx.isZh ? `${totalChars} 字` : `${totalChars} chars`;

    const headings = [];
    editors.forEach((ed) => {
      ed.querySelectorAll("h1, h2, h3, h4").forEach((h) => headings.push(h));
    });

    if (headings.length === 0) {
      outlineList.innerHTML = `<div style="padding:14px 8px;color:var(--text-muted);font-size:11px">${ctx.isZh ? "暂无标题（点上方「标题 1–4」即可生成目录）" : "No headings yet"}</div>`;
      return;
    }
    outlineList.innerHTML = headings
      .map((h, i) => {
        const lvl = Number(h.tagName[1]) || 1;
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
      markDirty(true);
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
      markDirty(true);
    });
    return pg;
  };

  const loadPagesIntoDom = (pagesHtmlArr) => {
    pagesHost.innerHTML = "";
    pagesHtmlArr.forEach((h, i) => {
      pagesHost.appendChild(createPageDom(h, i > 0));
    });
    applyPageGeometry();
    refreshOutlineAndStats();
  };

  const applyInlineFontSize = (pt) => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    if (sel.isCollapsed) return;
    document.execCommand("fontSize", false, "7");
    pagesHost.querySelectorAll('font[size="7"]').forEach((el) => {
      const sp = document.createElement("span");
      sp.style.fontSize = `${pt}pt`;
      while (el.firstChild) sp.appendChild(el.firstChild);
      el.replaceWith(sp);
    });
    markDirty(true);
  };

  // Scroll-spy for outline & active page number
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

    const headings = Array.from(pagesHost.querySelectorAll("h1, h2, h3, h4"));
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

  // Ctrl / Cmd + Wheel proportional zoom (automatically switches to 2-page side-by-side when zoomed out!)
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
      const entries = buildDocxFromPages(getAllPageEditors(), {
        headerText: state.headerText,
        footerText: state.footerText,
        showPageNum: state.showPageNum,
        orientation: state.orientation,
        margin: state.margin,
      });
      await ctx.office.writeZip({ targetPath: target, entries });
      state.filePath = target;
      hooks.updateFilePath?.(target);
      const pathEl = container.querySelector("#np-doc-path");
      if (pathEl) pathEl.textContent = target;
      markDirty(false);
      ctx.ui.notify(ctx.isZh ? `已保存 ${target.split(/[\\/]/).pop()}` : "Saved");
    } catch (err) {
      ctx.ui.notify(ctx.isZh ? `保存 Word 失败: ${err}` : `Save failed: ${err}`);
    }
  };

  // Ribbon tab switching (开始 / 插入 / 页面)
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

  // Common actions
  container.querySelector('[data-act="toggle-outline"]').addEventListener("click", () => {
    state.showOutline = !state.showOutline;
    outlinePane.style.display = state.showOutline ? "flex" : "none";
    setTimeout(applyPageGeometry, 30);
  });
  container.querySelector('[data-act="save-as"]').addEventListener("click", () => saveDocument(true));
  container.querySelector('[data-act="print"]').addEventListener("click", () => window.print());

  // Format Painter (格式刷)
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
      fontSizePt: Math.round((parseFloat(cs.fontSize) || 14.5) * 0.75 / state.zoom),
    };
    rootEl.classList.add("np-doc-painter-active");
    btn.classList.add("active");
    ctx.ui.notify(ctx.isZh ? "格式刷已吸取样式：请划选目标文字应用" : "Format copied — drag over text to apply");
  });

  // Formatting commands
  container.querySelectorAll("[data-cmd]").forEach((btn) =>
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      document.execCommand(btn.getAttribute("data-cmd"), false);
      markDirty(true);
      refreshOutlineAndStats();
    })
  );
  container.querySelectorAll("[data-block]").forEach((btn) =>
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      document.execCommand("formatBlock", false, btn.getAttribute("data-block"));
      markDirty(true);
      refreshOutlineAndStats();
    })
  );

  container.querySelector("#np-doc-font").addEventListener("change", (e) => {
    if (!e.target.value) return;
    document.execCommand("fontName", false, e.target.value);
    markDirty(true);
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
    markDirty(true);
  });
  container.querySelector("#np-doc-hi").addEventListener("change", (e) => {
    document.execCommand("hiliteColor", false, e.target.value);
    markDirty(true);
  });
  container.querySelector("#np-doc-lh").addEventListener("change", (e) => {
    state.lineHeight = e.target.value;
    applyPageGeometry();
  });

  // Insert tab actions (空白页 / 封面 / 分页符 / 页眉页脚页码 / 表格 / 图片)
  container.querySelector('[data-act="ins-blank-page"]').addEventListener("click", () => {
    const newPg = createPageDom("<p><br/></p>", true);
    const pages = Array.from(pagesHost.querySelectorAll(".np-doc-page"));
    const curPgEl = pages[state.activePageIdx];
    if (curPgEl && curPgEl.nextSibling) pagesHost.insertBefore(newPg, curPgEl.nextSibling);
    else pagesHost.appendChild(newPg);
    state.activePageIdx = Math.min(state.activePageIdx + 1, pagesHost.children.length - 1);
    applyPageGeometry();
    newPg.scrollIntoView({ behavior: "smooth", block: "center" });
    newPg.querySelector(".np-doc-editor-area")?.focus();
    markDirty(true);
  });

  container.querySelector('[data-act="ins-page-break"]').addEventListener("click", () => {
    const newPg = createPageDom("<p><br/></p>", true);
    const pages = Array.from(pagesHost.querySelectorAll(".np-doc-page"));
    const curPgEl = pages[state.activePageIdx];
    if (curPgEl && curPgEl.nextSibling) pagesHost.insertBefore(newPg, curPgEl.nextSibling);
    else pagesHost.appendChild(newPg);
    state.activePageIdx = Math.min(state.activePageIdx + 1, pagesHost.children.length - 1);
    applyPageGeometry();
    newPg.scrollIntoView({ behavior: "smooth", block: "center" });
    newPg.querySelector(".np-doc-editor-area")?.focus();
    markDirty(true);
  });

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
    applyPageGeometry();
    refreshOutlineAndStats();
    coverPg.scrollIntoView({ behavior: "smooth", block: "start" });
    markDirty(true);
  });

  const toggleHf = () => {
    state.showHeaderFooterBar = !state.showHeaderFooterBar;
    hfBar.style.display = state.showHeaderFooterBar ? "flex" : "none";
    if (state.showHeaderFooterBar) {
      container.querySelector("#np-doc-hdr-in").value = state.headerText;
      container.querySelector("#np-doc-ftr-in").value = state.footerText;
      container.querySelector("#np-doc-pgnum-chk").checked = state.showPageNum;
    }
  };
  container.querySelectorAll('[data-act="toggle-hf"]').forEach((b) => b.addEventListener("click", toggleHf));
  container.querySelector('[data-act="apply-hf"]').addEventListener("click", () => {
    state.headerText = (container.querySelector("#np-doc-hdr-in")?.value || "").trim();
    state.footerText = (container.querySelector("#np-doc-ftr-in")?.value || "").trim();
    state.showPageNum = Boolean(container.querySelector("#np-doc-pgnum-chk")?.checked);
    applyPageGeometry();
    markDirty(true);
    ctx.ui.notify(ctx.isZh ? "页眉页脚与页码已更新" : "Header & footer updated");
  });

  container.querySelector('[data-act="ins-table"]').addEventListener("click", () => {
    const spec = window.prompt(ctx.isZh ? "输入表格行列（如 3x4）" : "Table rows x cols (e.g. 3x4)", "3x4");
    if (!spec) return;
    const m = /^(\d+)\s*[xX×*]\s*(\d+)$/.exec(spec.trim());
    const rows = Math.max(1, Math.min(20, m ? Number(m[1]) : 3));
    const cols = Math.max(1, Math.min(12, m ? Number(m[2]) : 4));
    let html = "<table><tbody>";
    for (let r = 0; r < rows; r++) {
      html += "<tr>";
      for (let c = 0; c < cols; c++) html += "<td><p><br/></p></td>";
      html += "</tr>";
    }
    html += "</tbody></table><p><br/></p>";
    const ed = getActiveEditor();
    ed?.focus();
    document.execCommand("insertHTML", false, html);
    markDirty(true);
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
      markDirty(true);
    } catch (err) {
      ctx.ui.notify(String(err));
    }
  });

  // Page layout tab bindings
  container.querySelector("#np-doc-margin").addEventListener("change", (e) => {
    state.margin = e.target.value;
    applyPageGeometry();
    markDirty(true);
  });
  container.querySelector("#np-doc-orient").addEventListener("change", (e) => {
    state.orientation = e.target.value;
    applyPageGeometry();
    markDirty(true);
  });
  container.querySelector("#np-doc-layout").addEventListener("change", (e) => {
    state.layoutMode = e.target.value;
    applyPageGeometry();
  });
  container.querySelector("#np-doc-pagebg").addEventListener("change", (e) => {
    state.pageBg = e.target.value;
    applyPageGeometry();
  });

  // Zoom controls
  container.querySelector('[data-act="zoom-in"]').addEventListener("click", () => {
    state.zoom = Math.min(2.2, Math.round((state.zoom + 0.1) * 10) / 10);
    applyPageGeometry();
  });
  container.querySelector('[data-act="zoom-out"]').addEventListener("click", () => {
    state.zoom = Math.max(0.4, Math.round((state.zoom - 0.1) * 10) / 10);
    applyPageGeometry();
  });

  // Find & Replace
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
      markDirty(true);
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
    loadPagesIntoDom([`<p style="color:var(--text-muted)">${ctx.isZh ? "正在解析 Word 文档..." : "Loading document..."}</p>`]);
    ctx.office
      .readZip(initialFilePath, true)
      .then((entries) => {
        const parsed = parseDocxToPages(entries);
        state.headerText = parsed.headerText;
        state.footerText = parsed.footerText;
        loadPagesIntoDom(parsed.pages);
        markDirty(false);
      })
      .catch((err) => {
        loadPagesIntoDom([`<p style="color:var(--danger)">${escHtml(String(err))}</p>`]);
      });
  } else {
    loadPagesIntoDom([
      `<h1>${ctx.isZh ? "未命名文档" : "Untitled Document"}</h1><p>${ctx.isZh ? "在这里开始编辑你的 Word 文档..." : "Start writing your document..."}</p>`,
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
