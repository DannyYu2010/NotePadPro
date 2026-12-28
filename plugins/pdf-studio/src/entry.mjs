import * as pdfjsLib from "pdfjs-dist";
import { PDFDocument, degrees } from "pdf-lib";

// Injected at build time by build.mjs as an inline string so worker works 100% offline
declareWorker();

function declareWorker() {
  if (typeof __PDF_WORKER_CODE__ === "string" && __PDF_WORKER_CODE__.length > 0) {
    const blob = new Blob([__PDF_WORKER_CODE__], { type: "text/javascript" });
    pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
  }
}

function b64ToBytes(b64) {
  const clean = b64.includes(",") ? b64.split(",")[1] : b64;
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(bin);
}

const COLORS = ["#dc2626", "#2563eb", "#0f172a", "#059669", "#f59e0b"];

export async function activate(ctx) {
  const isZh = () => Boolean(ctx.isZh);

  ctx.ui.registerToolbarAction({
    id: "open-pdf",
    label: isZh() ? "打开 PDF 工作室" : "Open PDF Studio",
    icon: "pdf",
    onClick: async () => {
      const fp = await ctx.workspace.pickFile(
        isZh() ? "选择要编辑的 PDF 文件" : "Open PDF File",
        ["pdf"]
      );
      if (fp) {
        await ctx.editor.openFile(fp);
      }
    },
  });

  ctx.ui.registerFileHandler({
    id: "pdf-editor",
    extensions: ["pdf"],
    title: isZh() ? "PDF 工作室" : "PDF Studio",
    icon: "pdf",
    mount: async (container, fileCtx) => {
      let currentPath = fileCtx.filePath;
      let rawBytes = null;
      let pdfDoc = null;
      let pageCount = 0;
      let pageNum = 1;
      let zoom = 1.25;
      let tool = "read"; // read | text | redact | pen | hl
      let color = "#dc2626";
      let fontSize = 15;
      let dirty = false;

      // Normalized overlays per page (0..1 coordinates)
      const strokes = []; // { page, mode, color, size, pts: [{nx, ny}] }
      const redacts = []; // { page, nx, ny, nw, nh }
      const texts = []; // { page, nx, ny, text, color, fontSizeRatio }
      const undoStack = [];

      const markDirty = (val) => {
        dirty = val;
        fileCtx.setDirty?.(val);
      };

      container.innerHTML = "";
      const root = document.createElement("div");
      root.className = "np-pdf-root";

      const bar = document.createElement("div");
      bar.className = "np-pdf-bar";
      const stage = document.createElement("div");
      stage.className = "np-pdf-stage";
      root.appendChild(bar);
      root.appendChild(stage);
      container.appendChild(root);

      const pageWrap = document.createElement("div");
      pageWrap.className = "np-pdf-page-wrap";
      const pdfCanvas = document.createElement("canvas");
      pdfCanvas.className = "np-pdf-canvas";
      const inkCanvas = document.createElement("canvas");
      inkCanvas.className = "np-pdf-overlay";
      const domOverlay = document.createElement("div");
      domOverlay.className = "np-pdf-overlay";
      domOverlay.style.pointerEvents = "none";
      pageWrap.appendChild(pdfCanvas);
      pageWrap.appendChild(inkCanvas);
      pageWrap.appendChild(domOverlay);
      stage.appendChild(pageWrap);

      let pageW = 600;
      let pageH = 800;

      const drawOverlays = (previewStroke = null, previewRedact = null) => {
        const dpr = window.devicePixelRatio || 1;
        inkCanvas.width = Math.max(1, Math.floor(pageW * dpr));
        inkCanvas.height = Math.max(1, Math.floor(pageH * dpr));
        inkCanvas.style.width = `${pageW}px`;
        inkCanvas.style.height = `${pageH}px`;
        const c = inkCanvas.getContext("2d");
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, pageW, pageH);

        // 1. Redact / Whiteout boxes
        for (const r of redacts) {
          if (r.page !== pageNum) continue;
          c.fillStyle = "#ffffff";
          c.fillRect(r.nx * pageW, r.ny * pageH, r.nw * pageW, r.nh * pageH);
          c.strokeStyle = "rgba(148,163,184,0.45)";
          c.setLineDash([4, 3]);
          c.strokeRect(r.nx * pageW, r.ny * pageH, r.nw * pageW, r.nh * pageH);
          c.setLineDash([]);
        }
        if (previewRedact) {
          c.fillStyle = "rgba(255,255,255,0.85)";
          c.strokeStyle = "#2563eb";
          c.lineWidth = 1.5;
          c.fillRect(previewRedact.x, previewRedact.y, previewRedact.w, previewRedact.h);
          c.strokeRect(previewRedact.x, previewRedact.y, previewRedact.w, previewRedact.h);
        }

        // 2. Strokes
        const allStrokes = previewStroke ? [...strokes, previewStroke] : strokes;
        for (const s of allStrokes) {
          if (s.page !== pageNum || s.pts.length < 2) continue;
          c.save();
          c.lineCap = "round";
          c.lineJoin = "round";
          c.strokeStyle = s.color;
          c.globalAlpha = s.mode === "hl" ? 0.35 : 1;
          c.lineWidth = s.mode === "hl" ? s.size * 3.8 * zoom : s.size * zoom;
          c.beginPath();
          c.moveTo(s.pts[0].nx * pageW, s.pts[0].ny * pageH);
          for (let i = 1; i < s.pts.length; i++) {
            c.lineTo(s.pts[i].nx * pageW, s.pts[i].ny * pageH);
          }
          c.stroke();
          c.restore();
        }

        // 3. Text boxes
        for (const t of texts) {
          if (t.page !== pageNum) continue;
          c.save();
          const px = Math.max(10, t.fontSizeRatio * pageH);
          c.font = `600 ${px}px "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif`;
          c.fillStyle = t.color;
          c.textBaseline = "top";
          const lines = t.text.split("\n");
          lines.forEach((ln, idx) => {
            c.fillText(ln, t.nx * pageW, t.ny * pageH + idx * px * 1.35);
          });
          c.restore();
        }
      };

      const renderPage = async () => {
        if (!pdfDoc) return;
        const page = await pdfDoc.getPage(pageNum);
        const vp = page.getViewport({ scale: zoom });
        const dpr = window.devicePixelRatio || 1;
        pageW = Math.floor(vp.width);
        pageH = Math.floor(vp.height);
        pageWrap.style.width = `${pageW}px`;
        pageWrap.style.height = `${pageH}px`;
        pdfCanvas.width = Math.floor(pageW * dpr);
        pdfCanvas.height = Math.floor(pageH * dpr);
        pdfCanvas.style.width = `${pageW}px`;
        pdfCanvas.style.height = `${pageH}px`;
        const ctx2d = pdfCanvas.getContext("2d");
        ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvasContext: ctx2d, viewport: vp }).promise;
        drawOverlays();
        renderToolbar();
      };

      const loadBytes = async (bytes) => {
        rawBytes = bytes;
        const task = pdfjsLib.getDocument({ data: bytes.slice(0) });
        pdfDoc = await task.promise;
        pageCount = pdfDoc.numPages;
        if (pageNum > pageCount) pageNum = Math.max(1, pageCount);
        await renderPage();
      };

      const bakeToPdfBytes = async () => {
        const doc = await PDFDocument.load(rawBytes);
        const pages = doc.getPages();
        const pagesWithEdits = new Set([
          ...strokes.map((s) => s.page),
          ...redacts.map((r) => r.page),
          ...texts.map((t) => t.page),
        ]);

        for (const pNo of pagesWithEdits) {
          const p = pages[pNo - 1];
          if (!p) continue;
          const { width, height } = p.getSize();
          const scale = 2.5;
          const off = document.createElement("canvas");
          off.width = Math.max(1, Math.round(width * scale));
          off.height = Math.max(1, Math.round(height * scale));
          const c = off.getContext("2d");
          c.scale(scale, scale);

          for (const r of redacts) {
            if (r.page !== pNo) continue;
            c.fillStyle = "#ffffff";
            c.fillRect(r.nx * width, r.ny * height, r.nw * width, r.nh * height);
          }
          for (const s of strokes) {
            if (s.page !== pNo || s.pts.length < 2) continue;
            c.save();
            c.lineCap = "round";
            c.lineJoin = "round";
            c.strokeStyle = s.color;
            c.globalAlpha = s.mode === "hl" ? 0.35 : 1;
            c.lineWidth = s.mode === "hl" ? s.size * 3.8 : s.size;
            c.beginPath();
            c.moveTo(s.pts[0].nx * width, s.pts[0].ny * height);
            for (let i = 1; i < s.pts.length; i++) {
              c.lineTo(s.pts[i].nx * width, s.pts[i].ny * height);
            }
            c.stroke();
            c.restore();
          }
          for (const t of texts) {
            if (t.page !== pNo) continue;
            const px = Math.max(9, t.fontSizeRatio * height);
            c.font = `600 ${px}px "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif`;
            c.fillStyle = t.color;
            c.textBaseline = "top";
            t.text.split("\n").forEach((ln, idx) => {
              c.fillText(ln, t.nx * width, t.ny * height + idx * px * 1.35);
            });
          }

          const pngUrl = off.toDataURL("image/png");
          const pngImg = await doc.embedPng(b64ToBytes(pngUrl));
          p.drawImage(pngImg, { x: 0, y: 0, width, height });
        }
        return doc.save();
      };

      const savePdf = async (saveAs = false) => {
        try {
          let target = currentPath;
          if (saveAs) {
            const base = currentPath.split(/[\\/]/).pop() || "document.pdf";
            const picked = await ctx.workspace.saveFile(
              isZh() ? "另存为 PDF" : "Save PDF As",
              base,
              ["pdf"]
            );
            if (!picked) return;
            target = picked;
          }
          const outBytes = await bakeToPdfBytes();
          await ctx.workspace.writeFileBase64(target, bytesToB64(outBytes));
          strokes.length = 0;
          redacts.length = 0;
          texts.length = 0;
          undoStack.length = 0;
          currentPath = target;
          fileCtx.updateFilePath?.(target);
          markDirty(false);
          await loadBytes(outBytes);
          ctx.ui.notify(isZh() ? "PDF 已保存" : "PDF saved");
        } catch (err) {
          ctx.ui.notify(`${isZh() ? "保存 PDF 失败" : "Save PDF failed"}: ${err}`);
        }
      };

      const rotatePage = async () => {
        try {
          const doc = await PDFDocument.load(await bakeToPdfBytes());
          const p = doc.getPage(pageNum - 1);
          p.setRotation(degrees((p.getRotation().angle + 90) % 360));
          const nextBytes = await doc.save();
          strokes.length = 0;
          redacts.length = 0;
          texts.length = 0;
          markDirty(true);
          await loadBytes(nextBytes);
          ctx.ui.notify(isZh() ? "已旋转 90°（记得保存）" : "Rotated 90°");
        } catch (err) {
          ctx.ui.notify(String(err));
        }
      };

      const deleteCurrentPage = async () => {
        if (pageCount <= 1) {
          ctx.ui.notify(isZh() ? "至少需要保留 1 页" : "Cannot delete the last page");
          return;
        }
        try {
          const doc = await PDFDocument.load(await bakeToPdfBytes());
          doc.removePage(pageNum - 1);
          const nextBytes = await doc.save();
          strokes.length = 0;
          redacts.length = 0;
          texts.length = 0;
          markDirty(true);
          await loadBytes(nextBytes);
          ctx.ui.notify(isZh() ? "已删除当前页（记得保存）" : "Page deleted");
        } catch (err) {
          ctx.ui.notify(String(err));
        }
      };

      const mergePdfs = async () => {
        try {
          const picked = await ctx.workspace.pickFiles(
            isZh() ? "选择要合并到末尾的 PDF" : "Pick PDFs to Append",
            ["pdf"]
          );
          if (!picked || picked.length === 0) return;
          const doc = await PDFDocument.load(await bakeToPdfBytes());
          for (const fp of picked) {
            const b64 = await ctx.workspace.readFileBase64(fp);
            const other = await PDFDocument.load(b64ToBytes(b64));
            const copied = await doc.copyPages(other, other.getPageIndices());
            copied.forEach((p) => doc.addPage(p));
          }
          const nextBytes = await doc.save();
          strokes.length = 0;
          redacts.length = 0;
          texts.length = 0;
          markDirty(true);
          await loadBytes(nextBytes);
          ctx.ui.notify(
            isZh()
              ? `已合并 ${picked.length} 份 PDF，共 ${pageCount} 页（记得保存）`
              : `Merged ${picked.length} PDF(s)`
          );
        } catch (err) {
          ctx.ui.notify(String(err));
        }
      };

      const undoLast = () => {
        const last = undoStack.pop();
        if (!last) return;
        if (last.kind === "stroke") strokes.pop();
        else if (last.kind === "redact") redacts.pop();
        else if (last.kind === "text") texts.pop();
        drawOverlays();
        renderToolbar();
      };

      // Pointer interaction on overlay canvas
      let activeStroke = null;
      let redactStart = null;

      inkCanvas.addEventListener("pointerdown", (e) => {
        if (tool === "read" || e.button !== 0) return;
        const rect = inkCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        if (tool === "text") {
          const input = document.createElement("textarea");
          input.className = "np-pdf-text-input";
          input.style.left = `${x}px`;
          input.style.top = `${y}px`;
          input.style.color = color;
          input.style.fontSize = `${Math.round(fontSize * zoom)}px`;
          input.style.pointerEvents = "auto";
          input.rows = 1;
          input.placeholder = isZh() ? "输入文字，Esc 完成..." : "Type text...";
          domOverlay.appendChild(input);
          setTimeout(() => input.focus(), 10);
          const commit = () => {
            const val = input.value.trim();
            input.remove();
            if (!val) return;
            texts.push({
              page: pageNum,
              nx: x / pageW,
              ny: y / pageH,
              text: val,
              color,
              fontSizeRatio: (fontSize * zoom) / pageH,
            });
            undoStack.push({ kind: "text" });
            markDirty(true);
            drawOverlays();
            renderToolbar();
          };
          input.addEventListener("blur", commit);
          input.addEventListener("keydown", (ke) => {
            if (ke.key === "Escape") input.blur();
          });
          return;
        }

        inkCanvas.setPointerCapture(e.pointerId);
        if (tool === "redact") {
          redactStart = { x, y };
          return;
        }
        if (tool === "pen" || tool === "hl") {
          activeStroke = {
            page: pageNum,
            mode: tool,
            color: tool === "hl" ? "#fde047" : color,
            size: tool === "hl" ? 4.5 : 2.6,
            pts: [{ nx: x / pageW, ny: y / pageH }],
          };
        }
      });

      inkCanvas.addEventListener("pointermove", (e) => {
        const rect = inkCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        if (redactStart) {
          drawOverlays(null, {
            x: Math.min(redactStart.x, x),
            y: Math.min(redactStart.y, y),
            w: Math.abs(x - redactStart.x),
            h: Math.abs(y - redactStart.y),
          });
        } else if (activeStroke) {
          activeStroke.pts.push({ nx: x / pageW, ny: y / pageH });
          drawOverlays(activeStroke);
        }
      });

      const finishPointer = (e) => {
        const rect = inkCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        if (redactStart) {
          const rx = Math.min(redactStart.x, x);
          const ry = Math.min(redactStart.y, y);
          const rw = Math.abs(x - redactStart.x);
          const rh = Math.abs(y - redactStart.y);
          redactStart = null;
          if (rw > 6 && rh > 6) {
            redacts.push({
              page: pageNum,
              nx: rx / pageW,
              ny: ry / pageH,
              nw: rw / pageW,
              nh: rh / pageH,
            });
            undoStack.push({ kind: "redact" });
            markDirty(true);
          }
          drawOverlays();
          renderToolbar();
        }
        if (activeStroke) {
          if (activeStroke.pts.length > 1) {
            strokes.push(activeStroke);
            undoStack.push({ kind: "stroke" });
            markDirty(true);
          }
          activeStroke = null;
          drawOverlays();
          renderToolbar();
        }
      };
      inkCanvas.addEventListener("pointerup", finishPointer);
      inkCanvas.addEventListener("pointercancel", finishPointer);

      // Ctrl/Cmd + wheel zoom
      stage.addEventListener(
        "wheel",
        (e) => {
          if (!(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          zoom = Math.min(3.5, Math.max(0.5, zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
          renderPage();
        },
        { passive: false }
      );

      const mkBtn = (label, onClick, opts = {}) => {
        const b = document.createElement("button");
        b.className = `np-pdf-btn${opts.active ? " active" : ""}${opts.danger ? " danger" : ""}`;
        b.textContent = label;
        if (opts.disabled) b.disabled = true;
        b.addEventListener("click", onClick);
        return b;
      };

      const renderToolbar = () => {
        bar.innerHTML = "";
        inkCanvas.style.cursor =
          tool === "read" ? "default" : tool === "text" ? "text" : "crosshair";

        const g1 = document.createElement("div");
        g1.className = "np-pdf-group";
        g1.appendChild(
          mkBtn("◀", () => {
            if (pageNum > 1) {
              pageNum--;
              renderPage();
            }
          })
        );
        const pgInfo = document.createElement("span");
        pgInfo.style.padding = "0 4px";
        pgInfo.textContent = `${pageNum} / ${pageCount || 1}`;
        g1.appendChild(pgInfo);
        g1.appendChild(
          mkBtn("▶", () => {
            if (pageNum < pageCount) {
              pageNum++;
              renderPage();
            }
          })
        );
        g1.appendChild(
          mkBtn("-", () => {
            zoom = Math.max(0.5, +(zoom - 0.15).toFixed(2));
            renderPage();
          })
        );
        const zInfo = document.createElement("span");
        zInfo.textContent = `${Math.round(zoom * 100)}%`;
        g1.appendChild(zInfo);
        g1.appendChild(
          mkBtn("+", () => {
            zoom = Math.min(3.5, +(zoom + 0.15).toFixed(2));
            renderPage();
          })
        );

        const g2 = document.createElement("div");
        g2.className = "np-pdf-group";
        const tools = [
          { id: "read", zh: "浏览", en: "Read" },
          { id: "text", zh: "加文字", en: "Text" },
          { id: "redact", zh: "白底涂改", en: "Whiteout" },
          { id: "pen", zh: "画笔", en: "Pen" },
          { id: "hl", zh: "荧光笔", en: "Highlight" },
        ];
        tools.forEach((t) => {
          g2.appendChild(
            mkBtn(isZh() ? t.zh : t.en, () => {
              tool = t.id;
              renderToolbar();
            }, { active: tool === t.id })
          );
        });
        COLORS.forEach((c) => {
          const sw = document.createElement("button");
          sw.className = `np-pdf-color${color === c ? " active" : ""}`;
          sw.style.background = c;
          sw.addEventListener("click", () => {
            color = c;
            renderToolbar();
          });
          g2.appendChild(sw);
        });

        const g3 = document.createElement("div");
        g3.className = "np-pdf-group";
        g3.appendChild(mkBtn(isZh() ? "撤销" : "Undo", undoLast, { disabled: undoStack.length === 0 }));
        g3.appendChild(mkBtn(isZh() ? "旋转90°" : "Rotate", rotatePage));
        g3.appendChild(mkBtn(isZh() ? "合并PDF" : "Merge", mergePdfs));
        g3.appendChild(mkBtn(isZh() ? "删页" : "Del Page", deleteCurrentPage, { danger: true }));
        g3.appendChild(
          mkBtn(isZh() ? (dirty ? "保存 *" : "保存") : "Save", () => savePdf(false), {
            active: dirty,
          })
        );
        g3.appendChild(mkBtn(isZh() ? "另存为" : "Save As", () => savePdf(true)));

        bar.appendChild(g1);
        bar.appendChild(g2);
        bar.appendChild(g3);
      };

      const onKey = (e) => {
        // Ignore shortcuts when kept alive in a hidden background tab
        if (container.offsetParent === null) return;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          savePdf(false);
        } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          undoLast();
        }
      };
      const onHostSave = (ev) => {
        const p = ev.detail?.path;
        if (p && p === currentPath) {
          savePdf(false);
        }
      };
      window.addEventListener("keydown", onKey);
      window.addEventListener("np-office-save", onHostSave);

      try {
        const b64 = await ctx.workspace.readFileBase64(currentPath);
        await loadBytes(b64ToBytes(b64));
      } catch (err) {
        stage.innerHTML = `<div style="padding:32px;color:#ef4444">${String(err)}</div>`;
      }

      return () => {
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("np-office-save", onHostSave);
        if (pdfDoc) pdfDoc.destroy?.();
      };
    },
  });
}
