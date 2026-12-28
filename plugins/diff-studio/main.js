// Diff Studio v1.1.0 — Side-by-side file & folder diff with full drag-and-drop panes

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const SKIP_TAB_EXTS = new Set(["pdf", "docx", "pptx", "doc", "ppt", "npdraw", "plugin"]);

function getComparableOpenTabs(ctx) {
  return ctx.editor
    .getOpenTabs()
    .filter(
      (t) =>
        !t.isBinary &&
        t.kind !== "draw" &&
        t.kind !== "plugin" &&
        !SKIP_TAB_EXTS.has((t.ext || "").toLowerCase())
    );
}

// Fast LCS line diff (gracefully falls back to linear compare for huge files)
function computeLineDiff(leftLines, rightLines, ignoreWs) {
  const norm = (s) => (ignoreWs ? s.trim().replace(/\s+/g, " ") : s);
  const n = leftLines.length;
  const m = rightLines.length;

  if (n * m > 2_500_000) {
    const rows = [];
    const maxLen = Math.max(n, m);
    for (let i = 0; i < maxLen; i++) {
      const l = i < n ? leftLines[i] : null;
      const r = i < m ? rightLines[i] : null;
      const eq = l !== null && r !== null && norm(l) === norm(r);
      rows.push({
        type: eq ? "same" : l === null ? "add" : r === null ? "del" : "chg",
        li: l !== null ? i : -1,
        ri: r !== null ? i : -1,
        left: l ?? "",
        right: r ?? "",
      });
    }
    return rows;
  }

  let start = 0;
  while (start < n && start < m && norm(leftLines[start]) === norm(rightLines[start])) start++;
  let endL = n - 1;
  let endR = m - 1;
  while (endL >= start && endR >= start && norm(leftLines[endL]) === norm(rightLines[endR])) {
    endL--;
    endR--;
  }

  const rows = [];
  for (let i = 0; i < start; i++) {
    rows.push({ type: "same", li: i, ri: i, left: leftLines[i], right: rightLines[i] });
  }

  const subL = endL >= start ? leftLines.slice(start, endL + 1) : [];
  const subR = endR >= start ? rightLines.slice(start, endR + 1) : [];
  const aLen = subL.length;
  const bLen = subR.length;

  if (aLen > 0 || bLen > 0) {
    const dp = Array.from({ length: aLen + 1 }, () => new Uint32Array(bLen + 1));
    for (let i = aLen - 1; i >= 0; i--) {
      const la = norm(subL[i]);
      for (let j = bLen - 1; j >= 0; j--) {
        if (la === norm(subR[j])) dp[i][j] = dp[i + 1][j + 1] + 1;
        else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }

    let i = 0;
    let j = 0;
    const ops = [];
    while (i < aLen && j < bLen) {
      if (norm(subL[i]) === norm(subR[j])) {
        ops.push({ op: "eq", li: start + i, ri: start + j });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ op: "del", li: start + i });
        i++;
      } else {
        ops.push({ op: "add", ri: start + j });
        j++;
      }
    }
    while (i < aLen) ops.push({ op: "del", li: start + i++ });
    while (j < bLen) ops.push({ op: "add", ri: start + j++ });

    let k = 0;
    while (k < ops.length) {
      if (ops[k].op === "eq") {
        rows.push({
          type: "same",
          li: ops[k].li,
          ri: ops[k].ri,
          left: leftLines[ops[k].li],
          right: rightLines[ops[k].ri],
        });
        k++;
        continue;
      }
      const dels = [];
      const adds = [];
      while (k < ops.length && ops[k].op !== "eq") {
        if (ops[k].op === "del") dels.push(ops[k].li);
        else adds.push(ops[k].ri);
        k++;
      }
      const pairs = Math.max(dels.length, adds.length);
      for (let p = 0; p < pairs; p++) {
        const li = p < dels.length ? dels[p] : -1;
        const ri = p < adds.length ? adds[p] : -1;
        rows.push({
          type: li >= 0 && ri >= 0 ? "chg" : li >= 0 ? "del" : "add",
          li,
          ri,
          left: li >= 0 ? leftLines[li] : "",
          right: ri >= 0 ? rightLines[ri] : "",
        });
      }
    }
  }

  for (let i = endL + 1, j = endR + 1; i < n && j < m; i++, j++) {
    rows.push({ type: "same", li: i, ri: j, left: leftLines[i], right: rightLines[j] });
  }
  return rows;
}

function highlightInlineChange(a, b) {
  let pre = 0;
  const minLen = Math.min(a.length, b.length);
  while (pre < minLen && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (
    suf < minLen - pre &&
    a[a.length - 1 - suf] === b[b.length - 1 - suf]
  ) {
    suf++;
  }
  const leftHtml =
    esc(a.slice(0, pre)) +
    (a.length - suf > pre
      ? `<span class="np-diff-char-del">${esc(a.slice(pre, a.length - suf))}</span>`
      : "") +
    esc(a.slice(a.length - suf));
  const rightHtml =
    esc(b.slice(0, pre)) +
    (b.length - suf > pre
      ? `<span class="np-diff-char-add">${esc(b.slice(pre, b.length - suf))}</span>`
      : "") +
    esc(b.slice(b.length - suf));
  return { leftHtml, rightHtml };
}

function groupHunks(rows) {
  const hunks = [];
  let idx = 0;
  while (idx < rows.length) {
    if (rows[idx].type === "same") {
      idx++;
      continue;
    }
    const start = idx;
    while (idx < rows.length && rows[idx].type !== "same") idx++;
    hunks.push({ start, end: idx - 1 });
  }
  return hunks;
}

export function activate(ctx) {
  const openPanel = () => ctx.ui.openPanel("diff-studio-main");
  let pendingQueue = [];
  let activePanelDrop = null;

  const dispatchToPanel = (detail) => {
    openPanel();
    if (activePanelDrop) {
      activePanelDrop(detail);
    } else {
      pendingQueue.push(detail);
    }
  };

  ctx.ui.registerToolbarAction({
    id: "open-diff-studio",
    label: ctx.isZh ? "差异对比" : "Diff Studio",
    icon: "diff",
    onClick: openPanel,
  });

  // Right-click menu integration for Sidebar files/folders, Editor, and Tabs
  ctx.ui.registerContextMenuAction({
    id: "diff-left-file",
    label: ctx.isZh ? "差异对比：设为左侧 (L)" : "Diff Studio: Set as Left",
    icon: "diff",
    scopes: ["sidebar-file", "editor", "tab"],
    onClick: (target) =>
      dispatchToPanel({
        targetKey: "diff-left",
        paths: target.path ? [target.path] : [],
        isDir: false,
        tab: !target.path ? { title: target.name, content: target.content || "" } : undefined,
      }),
  });

  ctx.ui.registerContextMenuAction({
    id: "diff-right-file",
    label: ctx.isZh ? "差异对比：设为右侧 (R)" : "Diff Studio: Set as Right",
    icon: "diff",
    scopes: ["sidebar-file", "editor", "tab"],
    onClick: (target) =>
      dispatchToPanel({
        targetKey: "diff-right",
        paths: target.path ? [target.path] : [],
        isDir: false,
        tab: !target.path ? { title: target.name, content: target.content || "" } : undefined,
      }),
  });

  ctx.ui.registerContextMenuAction({
    id: "diff-left-dir",
    label: ctx.isZh ? "目录对比：设为左侧目录 (L)" : "Diff Studio: Set Left Folder",
    icon: "diff",
    scopes: ["sidebar-dir"],
    onClick: (target) =>
      target.path &&
      dispatchToPanel({
        targetKey: "diff-dir-left",
        paths: [target.path],
        isDir: true,
      }),
  });

  ctx.ui.registerContextMenuAction({
    id: "diff-right-dir",
    label: ctx.isZh ? "目录对比：设为右侧目录 (R)" : "Diff Studio: Set Right Folder",
    icon: "diff",
    scopes: ["sidebar-dir"],
    onClick: (target) =>
      target.path &&
      dispatchToPanel({
        targetKey: "diff-dir-right",
        paths: [target.path],
        isDir: true,
      }),
  });

  ctx.ui.registerPanel({
    id: "diff-studio-main",
    title: ctx.isZh ? "差异对比工作室" : "Diff Studio",
    render(container) {
      const state = {
        mode: "file", // "file" | "folder"
        leftTitle: "",
        rightTitle: "",
        leftPath: null,
        rightPath: null,
        leftEncoding: "UTF-8",
        leftLineEnding: "LF",
        rightEncoding: "UTF-8",
        rightLineEnding: "LF",
        leftText: "",
        rightText: "",
        leftLoaded: false,
        rightLoaded: false,
        leftDirty: false,
        rightDirty: false,
        mergeUndoStack: [],
        ignoreWs: false,
        onlyDiffs: false,
        showPaste: false,
        activeHunk: 0,
        // Folder compare
        leftDir: "",
        rightDir: "",
        dirItems: [],
        dirFilter: "all",
      };

      // Preload up to 2 open comparable text tabs if available
      const initTabs = getComparableOpenTabs(ctx);
      if (initTabs.length >= 1) {
        state.leftTitle = initTabs[0].title;
        state.leftPath = initTabs[0].path || null;
        state.leftEncoding = initTabs[0].encoding || "UTF-8";
        state.leftLineEnding = initTabs[0].lineEnding || "LF";
        state.leftText = initTabs[0].content || "";
        state.leftLoaded = true;
      }
      if (initTabs.length >= 2) {
        state.rightTitle = initTabs[1].title;
        state.rightPath = initTabs[1].path || null;
        state.rightEncoding = initTabs[1].encoding || "UTF-8";
        state.rightLineEnding = initTabs[1].lineEnding || "LF";
        state.rightText = initTabs[1].content || "";
        state.rightLoaded = true;
      }

      const loadFileIntoSide = async (side, filePath, preferOpenBuffer = false) => {
        const openMatch = preferOpenBuffer
          ? getComparableOpenTabs(ctx).find((t) => t.path === filePath)
          : null;
        let txt = "";
        let enc = "UTF-8";
        let le = "LF";
        if (openMatch) {
          txt = openMatch.content || "";
          enc = openMatch.encoding || "UTF-8";
          le = openMatch.lineEnding || "LF";
        } else if (typeof ctx.workspace.readFileWithMeta === "function") {
          const meta = await ctx.workspace.readFileWithMeta(filePath);
          txt = meta.content;
          enc = meta.encoding || "UTF-8";
          le = meta.lineEnding || "LF";
        } else {
          txt = await ctx.workspace.readFile(filePath);
        }
        const name = filePath.split(/[\\/]/).pop() || filePath;
        if (side === "left") {
          state.leftTitle = openMatch?.dirty ? `${name} (${ctx.isZh ? "未保存内存" : "Unsaved"})` : name;
          state.leftPath = filePath;
          state.leftEncoding = enc;
          state.leftLineEnding = le;
          state.leftText = txt;
          state.leftLoaded = true;
          state.leftDirty = false;
        } else {
          state.rightTitle = openMatch?.dirty ? `${name} (${ctx.isZh ? "未保存内存" : "Unsaved"})` : name;
          state.rightPath = filePath;
          state.rightEncoding = enc;
          state.rightLineEnding = le;
          state.rightText = txt;
          state.rightLoaded = true;
          state.rightDirty = false;
        }
      };

      const runDirCompare = async () => {
        if (!state.leftDir || !state.rightDir) return;
        try {
          state.dirItems = await ctx.workspace.compareDirs(state.leftDir, state.rightDir);
          draw();
        } catch (err) {
          ctx.ui.notify(String(err));
        }
      };

      // Listen for files/folders/tabs dragged from Finder, Sidebar, or Top Tab Bar!
      const handleExternalDrop = async (ev) => {
        const detail = ev.detail || {};
        const key = detail.targetKey;
        if (
          key !== "diff-left" &&
          key !== "diff-right" &&
          key !== "diff-dir-left" &&
          key !== "diff-dir-right"
        ) {
          return;
        }

        const paths = Array.isArray(detail.paths) ? detail.paths : [];

        // Dragged an open tab (unsaved scratchpad OR dirty disk-backed tab!) directly into left/right pane:
        // ALWAYS prefer the live in-memory tab content instead of stale disk bytes!
        if (detail.tab && paths.length <= 1) {
          const side = key === "diff-left" || key === "diff-dir-left" ? "left" : "right";
          const tabPath = detail.tab.path || paths[0] || null;
          const liveTab = tabPath
            ? getComparableOpenTabs(ctx).find((t) => t.path === tabPath)
            : null;
          const liveContent = liveTab ? liveTab.content || "" : detail.tab.content || "";
          const enc = liveTab?.encoding || "UTF-8";
          const le = liveTab?.lineEnding || "LF";
          state.mode = "file";
          if (side === "left") {
            state.leftTitle = detail.tab.title || "左侧文本";
            state.leftPath = tabPath;
            state.leftEncoding = enc;
            state.leftLineEnding = le;
            state.leftText = liveContent;
            state.leftLoaded = true;
            state.leftDirty = false;
          } else {
            state.rightTitle = detail.tab.title || "右侧文本";
            state.rightPath = tabPath;
            state.rightEncoding = enc;
            state.rightLineEnding = le;
            state.rightText = liveContent;
            state.rightLoaded = true;
            state.rightDirty = false;
          }
          draw();
          return;
        }

        if (paths.length === 0) return;

        try {
          // Determine whether first dropped path is a directory
          const firstKind =
            typeof detail.isDir === "boolean"
              ? detail.isDir
                ? "dir"
                : "file"
              : await ctx.workspace.getPathKind(paths[0]);

          if (firstKind === "dir" || key === "diff-dir-left" || key === "diff-dir-right") {
            if (firstKind !== "dir") {
              ctx.ui.notify(ctx.isZh ? "目录对比模式请拖入文件夹" : "Please drop a folder here");
              return;
            }
            state.mode = "folder";
            if (paths.length >= 2) {
              state.leftDir = paths[0];
              state.rightDir = paths[1];
            } else if (key === "diff-left" || key === "diff-dir-left") {
              state.leftDir = paths[0];
            } else {
              state.rightDir = paths[0];
            }
            draw();
            if (state.leftDir && state.rightDir) {
              await runDirCompare();
            }
            return;
          }

          // File drop: if 2 files dropped simultaneously, populate Left & Right together!
          state.mode = "file";
          if (paths.length >= 2) {
            await loadFileIntoSide("left", paths[0], true);
            await loadFileIntoSide("right", paths[1], true);
            ctx.ui.notify(ctx.isZh ? "已载入左右两个对比文件" : "Loaded both files");
          } else {
            const side = key === "diff-left" ? "left" : "right";
            await loadFileIntoSide(side, paths[0], true);
            ctx.ui.notify(
              ctx.isZh
                ? `已放入${side === "left" ? "左侧" : "右侧"}对比框：${paths[0].split(/[\\/]/).pop()}`
                : `Loaded into ${side} pane`
            );
          }
          draw();
        } catch (err) {
          ctx.ui.notify(ctx.isZh ? `载入对比文件失败: ${err}` : String(err));
        }
      };

      window.addEventListener("np-file-drop-target", handleExternalDrop);

      const mergeHunk = (hunk, rows, direction) => {
        state.mergeUndoStack.push({
          leftText: state.leftText,
          rightText: state.rightText,
          leftDirty: state.leftDirty,
          rightDirty: state.rightDirty,
        });
        if (state.mergeUndoStack.length > 40) state.mergeUndoStack.shift();
        const leftLines = state.leftText.split("\n");
        const rightLines = state.rightText.split("\n");
        const slice = rows.slice(hunk.start, hunk.end + 1);
        const lIndices = slice.map((r) => r.li).filter((x) => x >= 0);
        const rIndices = slice.map((r) => r.ri).filter((x) => x >= 0);

        if (direction === "l2r") {
          const replacement = lIndices.map((idx) => leftLines[idx]);
          let insertAt = rIndices.length > 0 ? rIndices[0] : 0;
          if (rIndices.length === 0) {
            for (let k = hunk.start - 1; k >= 0; k--) {
              if (rows[k].ri >= 0) {
                insertAt = rows[k].ri + 1;
                break;
              }
            }
          }
          rightLines.splice(insertAt, rIndices.length, ...replacement);
          state.rightText = rightLines.join("\n");
          state.rightLoaded = true;
          state.rightDirty = true;
        } else {
          const replacement = rIndices.map((idx) => rightLines[idx]);
          let insertAt = lIndices.length > 0 ? lIndices[0] : 0;
          if (lIndices.length === 0) {
            for (let k = hunk.start - 1; k >= 0; k--) {
              if (rows[k].li >= 0) {
                insertAt = rows[k].li + 1;
                break;
              }
            }
          }
          leftLines.splice(insertAt, lIndices.length, ...replacement);
          state.leftText = leftLines.join("\n");
          state.leftLoaded = true;
          state.leftDirty = true;
        }
        draw();
      };

      const draw = () => {
        const openTabs = getComparableOpenTabs(ctx);
        const leftLines = state.leftLoaded ? state.leftText.split("\n") : [];
        const rightLines = state.rightLoaded ? state.rightText.split("\n") : [];
        const rows =
          state.mode === "file" && (state.leftLoaded || state.rightLoaded)
            ? computeLineDiff(leftLines, rightLines, state.ignoreWs)
            : [];
        const hunks = state.mode === "file" ? groupHunks(rows) : [];
        if (state.activeHunk >= hunks.length) state.activeHunk = Math.max(0, hunks.length - 1);

        const hunkByRowStart = new Map();
        hunks.forEach((h, idx) => hunkByRowStart.set(h.start, { h, idx }));

        const tabOptions = (selectedTitle) =>
          `<option value="">${ctx.isZh ? "选择已打开文本..." : "Pick open tab..."}</option>` +
          openTabs
            .map(
              (t, i) =>
                `<option value="${i}" ${t.title === selectedTitle ? "selected" : ""}>${esc(t.title)}</option>`
            )
            .join("");

        const leftLabel = ctx.isZh ? "左侧对比框" : "Left Pane";
        const rightLabel = ctx.isZh ? "右侧对比框" : "Right Pane";

        let bodyHtml = "";
        if (state.mode === "file") {
          const rowsHtml = rows
            .map((r, rIdx) => {
              if (state.onlyDiffs && r.type === "same") return "";
              const hInfo = hunkByRowStart.get(rIdx);
              const isActive = hInfo && hInfo.idx === state.activeHunk;
              let lHtml = esc(r.left);
              let rHtml = esc(r.right);
              if (r.type === "chg") {
                const hi = highlightInlineChange(r.left, r.right);
                lHtml = hi.leftHtml;
                rHtml = hi.rightHtml;
              }
              const lCls =
                r.type === "del"
                  ? "np-diff-del"
                  : r.type === "chg"
                  ? "np-diff-chg"
                  : r.type === "add"
                  ? "np-diff-empty"
                  : "";
              const rCls =
                r.type === "add"
                  ? "np-diff-add"
                  : r.type === "chg"
                  ? "np-diff-chg"
                  : r.type === "del"
                  ? "np-diff-empty"
                  : "";
              const mergeBtns = hInfo
                ? `<button class="np-diff-merge-btn" data-merge="l2r" data-hidx="${hInfo.idx}" title="${ctx.isZh ? "应用到右侧 →" : "Copy to right →"}">→</button><button class="np-diff-merge-btn" data-merge="r2l" data-hidx="${hInfo.idx}" title="${ctx.isZh ? "← 应用到左侧" : "← Copy to left"}">←</button>`
                : "";
              return `<tr data-row="${rIdx}" class="${isActive ? "np-diff-hunk-active" : ""}">
                <td class="np-diff-ln" data-np-file-drop="diff-left" data-np-drop-label="${leftLabel}">${r.li >= 0 ? r.li + 1 : ""}</td>
                <td class="np-diff-code ${lCls}" data-np-file-drop="diff-left" data-np-drop-label="${leftLabel}">${lHtml || "&nbsp;"}</td>
                <td class="np-diff-mid">${mergeBtns}</td>
                <td class="np-diff-ln" data-np-file-drop="diff-right" data-np-drop-label="${rightLabel}">${r.ri >= 0 ? r.ri + 1 : ""}</td>
                <td class="np-diff-code ${rCls}" data-np-file-drop="diff-right" data-np-drop-label="${rightLabel}">${rHtml || "&nbsp;"}</td>
              </tr>`;
            })
            .join("");

          const leftEmptyHint = !state.leftLoaded
            ? `<div class="np-diff-empty-box"><strong>${ctx.isZh ? "将文件拖入左侧框" : "Drop Left File Here"}</strong><br/>${ctx.isZh ? "支持从左侧目录树、顶部标签或 Finder 直接拖入" : "Drag from Sidebar, Tabs, or Finder"}</div>`
            : "";
          const rightEmptyHint = !state.rightLoaded
            ? `<div class="np-diff-empty-box"><strong>${ctx.isZh ? "将文件拖入右侧框" : "Drop Right File Here"}</strong><br/>${ctx.isZh ? "支持从左侧目录树、顶部标签或 Finder 直接拖入" : "Drag from Sidebar, Tabs, or Finder"}</div>`
            : "";

          // Full-height filler row keeps the bold center divider stretching 100% top-to-bottom AND makes empty space droppable!
          const fillerRow = `<tr class="np-diff-filler-row">
            <td class="np-diff-ln np-diff-filler-cell" data-np-file-drop="diff-left" data-np-drop-label="${leftLabel}"></td>
            <td class="np-diff-code np-diff-filler-cell" data-np-file-drop="diff-left" data-np-drop-label="${leftLabel}">${leftEmptyHint}</td>
            <td class="np-diff-mid np-diff-filler-cell"></td>
            <td class="np-diff-ln np-diff-filler-cell" data-np-file-drop="diff-right" data-np-drop-label="${rightLabel}"></td>
            <td class="np-diff-code np-diff-filler-cell" data-np-file-drop="diff-right" data-np-drop-label="${rightLabel}">${rightEmptyHint}</td>
          </tr>`;

          bodyHtml = `<table class="np-diff-table"><tbody>${rowsHtml}${fillerRow}</tbody></table>`;
        } else {
          const filtered = state.dirItems.filter((it) =>
            state.dirFilter === "diff" ? it.status !== "same" : true
          );
          if (state.dirItems.length === 0) {
            bodyHtml = `<div class="np-diff-folder-zones">
              <div class="np-diff-folder-zone" data-pick-dir="left" data-np-file-drop="diff-dir-left" data-np-drop-label="${ctx.isZh ? "左侧目录" : "Left Folder"}">
                <div style="font-weight:600;margin-bottom:6px;color:var(--text-primary)">${ctx.isZh ? "左侧目录" : "Left Folder"}</div>
                <div style="font-size:11px;color:var(--text-muted);word-break:break-all">${state.leftDir ? esc(state.leftDir) : ctx.isZh ? "点击选择，或直接拖入一个文件夹" : "Click to pick or drop a folder"}</div>
              </div>
              <div class="np-diff-folder-zone" data-pick-dir="right" data-np-file-drop="diff-dir-right" data-np-drop-label="${ctx.isZh ? "右侧目录" : "Right Folder"}">
                <div style="font-weight:600;margin-bottom:6px;color:var(--text-primary)">${ctx.isZh ? "右侧目录" : "Right Folder"}</div>
                <div style="font-size:11px;color:var(--text-muted);word-break:break-all">${state.rightDir ? esc(state.rightDir) : ctx.isZh ? "点击选择，或直接拖入一个文件夹" : "Click to pick or drop a folder"}</div>
              </div>
            </div>`;
          } else {
            const labelMap = {
              modified: ctx.isZh ? "有差异" : "Modified",
              left_only: ctx.isZh ? "仅左侧" : "Left Only",
              right_only: ctx.isZh ? "仅右侧" : "Right Only",
              same: ctx.isZh ? "一致" : "Same",
            };
            bodyHtml = filtered
              .map(
                (it, idx) => `<div class="np-diff-folder-row" data-dir-idx="${idx}">
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.relPath)}</span>
                  <span class="np-diff-badge ${esc(it.status)}">${labelMap[it.status] || it.status}</span>
                </div>`
              )
              .join("");
          }
        }

        container.innerHTML = `
          <div class="np-diff-root">
            <div class="np-diff-bar">
              <button class="np-diff-btn ${state.mode === "file" ? "active" : ""}" data-mode="file">${ctx.isZh ? "文件对比" : "File Diff"}</button>
              <button class="np-diff-btn ${state.mode === "folder" ? "active" : ""}" data-mode="folder">${ctx.isZh ? "目录对比" : "Folder Diff"}</button>
              ${
                state.mode === "file"
                  ? `
                <select class="np-diff-select" data-pick-tab="left">${tabOptions(state.leftTitle)}</select>
                <button class="np-diff-btn" data-pick-file="left">${ctx.isZh ? "左选文件" : "Left File"}</button>
                <button class="np-diff-btn" data-act="swap-sides" title="${ctx.isZh ? "左右互换" : "Swap Sides"}">⇄</button>
                <select class="np-diff-select" data-pick-tab="right">${tabOptions(state.rightTitle)}</select>
                <button class="np-diff-btn" data-pick-file="right">${ctx.isZh ? "右选文件" : "Right File"}</button>
                <button class="np-diff-btn ${state.showPaste ? "active" : ""}" data-act="toggle-paste">${ctx.isZh ? "粘贴编辑" : "Paste/Edit"}</button>
                <button class="np-diff-btn ${state.ignoreWs ? "active" : ""}" data-act="toggle-ws">${ctx.isZh ? "忽略空白" : "Ignore Space"}</button>
                <button class="np-diff-btn ${state.onlyDiffs ? "active" : ""}" data-act="toggle-only">${ctx.isZh ? "只看差异" : "Only Diffs"}</button>
                <span style="margin-left:auto;color:var(--text-muted);font-family:monospace">${hunks.length ? `${state.activeHunk + 1}/${hunks.length}` : ctx.isZh ? "0 处差异" : "0 diffs"}</span>
                <button class="np-diff-btn" data-act="prev-hunk" ${hunks.length ? "" : "disabled"}>↑</button>
                <button class="np-diff-btn" data-act="next-hunk" ${hunks.length ? "" : "disabled"}>↓</button>
                ${state.leftPath ? `<button class="np-diff-btn" data-act="compare-disk" title="${ctx.isZh ? "左侧内存 vs 右侧磁盘原文" : "Compare Buffer vs Disk"}">${ctx.isZh ? "比磁盘" : "vs Disk"}</button>` : ""}
                ${state.mergeUndoStack.length > 0 ? `<button class="np-diff-btn" data-act="undo-merge" title="${ctx.isZh ? "撤销上一步合并" : "Undo Last Merge"}">↺</button>` : ""}
                ${state.leftPath && state.leftDirty ? `<button class="np-diff-btn active" data-save="left">${ctx.isZh ? "保存左侧" : "Save Left"}</button>` : ""}
                ${state.rightPath && state.rightDirty ? `<button class="np-diff-btn active" data-save="right">${ctx.isZh ? "保存右侧" : "Save Right"}</button>` : ""}
              `
                  : `
                <button class="np-diff-btn" data-pick-dir="left">${state.leftDir ? esc(state.leftDir.split(/[\\/]/).pop()) : ctx.isZh ? "选择左侧目录..." : "Left Folder..."}</button>
                <span style="color:var(--text-muted)">⇄</span>
                <button class="np-diff-btn" data-pick-dir="right">${state.rightDir ? esc(state.rightDir.split(/[\\/]/).pop()) : ctx.isZh ? "选择右侧目录..." : "Right Folder..."}</button>
                <button class="np-diff-btn active" data-act="run-dir-diff">${ctx.isZh ? "开始对比" : "Compare"}</button>
                <button class="np-diff-btn ${state.dirFilter === "diff" ? "active" : ""}" data-act="toggle-dir-filter">${ctx.isZh ? "只看不同" : "Only Changed"}</button>
              `
              }
            </div>
            ${
              state.mode === "file"
                ? `<div class="np-diff-pane-headers">
                    <div class="np-diff-pane-hdr left" data-np-file-drop="diff-left" data-np-drop-label="${leftLabel}" title="${esc(state.leftPath || state.leftTitle)}">
                      <div style="display:flex;align-items:center;gap:6px;min-width:0">
                        <span class="np-diff-side-tag left">L</span>
                        <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(state.leftTitle || (ctx.isZh ? "未载入文件" : "No file"))}</strong>
                        ${state.leftDirty ? `<span style="color:var(--accent)">●</span>` : ""}
                      </div>
                      <span class="np-diff-drop-hint">${ctx.isZh ? "可拖入文件" : "Drop file"}</span>
                    </div>
                    <div class="np-diff-pane-hdr-mid">⇄</div>
                    <div class="np-diff-pane-hdr right" data-np-file-drop="diff-right" data-np-drop-label="${rightLabel}" title="${esc(state.rightPath || state.rightTitle)}">
                      <div style="display:flex;align-items:center;gap:6px;min-width:0">
                        <span class="np-diff-side-tag right">R</span>
                        <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(state.rightTitle || (ctx.isZh ? "未载入文件" : "No file"))}</strong>
                        ${state.rightDirty ? `<span style="color:var(--accent)">●</span>` : ""}
                      </div>
                      <span class="np-diff-drop-hint">${ctx.isZh ? "可拖入文件" : "Drop file"}</span>
                    </div>
                  </div>`
                : ""
            }
            ${
              state.mode === "file" && state.showPaste
                ? `<div class="np-diff-paste-grid">
                    <textarea data-paste="left" placeholder="${ctx.isZh ? "粘贴或编辑左侧文本..." : "Left text..."}">${esc(state.leftText)}</textarea>
                    <textarea data-paste="right" placeholder="${ctx.isZh ? "粘贴或编辑右侧文本..." : "Right text..."}">${esc(state.rightText)}</textarea>
                  </div>`
                : ""
            }
            <div class="np-diff-body" id="np-diff-scroll">${bodyHtml}</div>
          </div>
        `;

        // Bind events
        container.querySelectorAll("[data-mode]").forEach((btn) =>
          btn.addEventListener("click", () => {
            state.mode = btn.getAttribute("data-mode");
            draw();
          })
        );

        container.querySelector('[data-act="swap-sides"]')?.addEventListener("click", () => {
          [state.leftTitle, state.rightTitle] = [state.rightTitle, state.leftTitle];
          [state.leftPath, state.rightPath] = [state.rightPath, state.leftPath];
          [state.leftEncoding, state.rightEncoding] = [state.rightEncoding, state.leftEncoding];
          [state.leftLineEnding, state.rightLineEnding] = [state.rightLineEnding, state.leftLineEnding];
          [state.leftText, state.rightText] = [state.rightText, state.leftText];
          [state.leftLoaded, state.rightLoaded] = [state.rightLoaded, state.leftLoaded];
          [state.leftDirty, state.rightDirty] = [state.rightDirty, state.leftDirty];
          draw();
        });

        container.querySelector('[data-act="undo-merge"]')?.addEventListener("click", () => {
          const prev = state.mergeUndoStack.pop();
          if (!prev) return;
          state.leftText = prev.leftText;
          state.rightText = prev.rightText;
          state.leftDirty = prev.leftDirty;
          state.rightDirty = prev.rightDirty;
          draw();
        });

        container.querySelector('[data-act="compare-disk"]')?.addEventListener("click", async () => {
          if (!state.leftPath) return;
          try {
            await loadFileIntoSide("left", state.leftPath, true);
            await loadFileIntoSide("right", state.leftPath, false);
            state.rightTitle = `${state.leftPath.split(/[\\/]/).pop()} (${ctx.isZh ? "磁盘原版" : "Disk"})`;
            draw();
          } catch (err) {
            ctx.ui.notify(String(err));
          }
        });

        container.querySelectorAll("[data-pick-tab]").forEach((sel) =>
          sel.addEventListener("change", () => {
            const idx = Number(sel.value);
            if (!Number.isFinite(idx) || sel.value === "") return;
            const tab = openTabs[idx];
            if (!tab) return;
            if (sel.getAttribute("data-pick-tab") === "left") {
              state.leftTitle = tab.title;
              state.leftPath = tab.path || null;
              state.leftEncoding = tab.encoding || "UTF-8";
              state.leftLineEnding = tab.lineEnding || "LF";
              state.leftText = tab.content || "";
              state.leftLoaded = true;
              state.leftDirty = false;
            } else {
              state.rightTitle = tab.title;
              state.rightPath = tab.path || null;
              state.rightEncoding = tab.encoding || "UTF-8";
              state.rightLineEnding = tab.lineEnding || "LF";
              state.rightText = tab.content || "";
              state.rightLoaded = true;
              state.rightDirty = false;
            }
            draw();
          })
        );

        container.querySelectorAll("[data-pick-file]").forEach((btn) =>
          btn.addEventListener("click", async () => {
            const side = btn.getAttribute("data-pick-file");
            const path = await ctx.workspace.pickFile(ctx.isZh ? "选择对比文件" : "Pick File");
            if (!path) return;
            try {
              await loadFileIntoSide(side, path);
              draw();
            } catch (err) {
              ctx.ui.notify(String(err));
            }
          })
        );

        container.querySelectorAll("[data-paste]").forEach((ta) =>
          ta.addEventListener("input", () => {
            if (ta.getAttribute("data-paste") === "left") {
              state.leftText = ta.value;
              state.leftLoaded = true;
              state.leftTitle = state.leftTitle || (ctx.isZh ? "左侧粘贴文本" : "Left Paste");
              state.leftDirty = true;
            } else {
              state.rightText = ta.value;
              state.rightLoaded = true;
              state.rightTitle = state.rightTitle || (ctx.isZh ? "右侧粘贴文本" : "Right Paste");
              state.rightDirty = true;
            }
            draw();
          })
        );

        container.querySelectorAll("[data-merge]").forEach((btn) =>
          btn.addEventListener("click", () => {
            const hIdx = Number(btn.getAttribute("data-hidx"));
            const dir = btn.getAttribute("data-merge");
            if (hunks[hIdx]) mergeHunk(hunks[hIdx], rows, dir);
          })
        );

        container.querySelectorAll("[data-save]").forEach((btn) =>
          btn.addEventListener("click", async () => {
            const side = btn.getAttribute("data-save");
            const target = side === "left" ? state.leftPath : state.rightPath;
            const content = side === "left" ? state.leftText : state.rightText;
            const enc = side === "left" ? state.leftEncoding || "UTF-8" : state.rightEncoding || "UTF-8";
            const le = side === "left" ? state.leftLineEnding || "LF" : state.rightLineEnding || "LF";
            if (!target) return;
            const dirtyTab = getComparableOpenTabs(ctx).find((t) => t.path === target && t.dirty);
            if (dirtyTab) {
              const ok = window.confirm(
                ctx.isZh
                  ? `⚠️ 文件「${dirtyTab.title}」在主编辑器中有未保存修改。\n直接从差异对比保存会覆盖磁盘版本，确定继续吗？`
                  : `File "${dirtyTab.title}" has unsaved edits in the editor. Overwrite on disk anyway?`
              );
              if (!ok) return;
            }
            try {
              await ctx.workspace.writeFile(target, content, enc, le);
              if (side === "left") state.leftDirty = false;
              else state.rightDirty = false;
              ctx.ui.notify(
                ctx.isZh
                  ? `已保存 ${target.split(/[\\/]/).pop()} (${enc} / ${le})`
                  : `Saved (${enc} / ${le})`
              );
              draw();
            } catch (err) {
              ctx.ui.notify(String(err));
            }
          })
        );

        const scrollToHunk = (idx) => {
          if (!hunks[idx]) return;
          state.activeHunk = idx;
          draw();
          const rowEl = container.querySelector(`tr[data-row="${hunks[idx].start}"]`);
          if (rowEl) rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
        };

        container.querySelector('[data-act="toggle-paste"]')?.addEventListener("click", () => {
          state.showPaste = !state.showPaste;
          draw();
        });
        container.querySelector('[data-act="toggle-ws"]')?.addEventListener("click", () => {
          state.ignoreWs = !state.ignoreWs;
          draw();
        });
        container.querySelector('[data-act="toggle-only"]')?.addEventListener("click", () => {
          state.onlyDiffs = !state.onlyDiffs;
          draw();
        });
        container.querySelector('[data-act="prev-hunk"]')?.addEventListener("click", () => {
          if (hunks.length) scrollToHunk((state.activeHunk - 1 + hunks.length) % hunks.length);
        });
        container.querySelector('[data-act="next-hunk"]')?.addEventListener("click", () => {
          if (hunks.length) scrollToHunk((state.activeHunk + 1) % hunks.length);
        });

        // Folder diff actions
        container.querySelectorAll("[data-pick-dir]").forEach((btn) =>
          btn.addEventListener("click", async () => {
            const side = btn.getAttribute("data-pick-dir");
            const dir = await ctx.workspace.pickFolder(ctx.isZh ? "选择对比目录" : "Pick Folder");
            if (!dir) return;
            if (side === "left") state.leftDir = dir;
            else state.rightDir = dir;
            draw();
            if (state.leftDir && state.rightDir) {
              await runDirCompare();
            }
          })
        );
        container.querySelector('[data-act="run-dir-diff"]')?.addEventListener("click", async () => {
          if (!state.leftDir || !state.rightDir) {
            ctx.ui.notify(ctx.isZh ? "请先选择左右两个目录" : "Pick both folders first");
            return;
          }
          await runDirCompare();
        });
        container.querySelector('[data-act="toggle-dir-filter"]')?.addEventListener("click", () => {
          state.dirFilter = state.dirFilter === "diff" ? "all" : "diff";
          draw();
        });

        const filteredDir = state.dirItems.filter((it) =>
          state.dirFilter === "diff" ? it.status !== "same" : true
        );
        container.querySelectorAll("[data-dir-idx]").forEach((row) =>
          row.addEventListener("click", async () => {
            const it = filteredDir[Number(row.getAttribute("data-dir-idx"))];
            if (!it) return;
            try {
              state.leftPath = it.leftPath || null;
              state.rightPath = it.rightPath || null;
              state.leftTitle = it.relPath + " (L)";
              state.rightTitle = it.relPath + " (R)";
              state.leftText = it.leftPath ? await ctx.workspace.readFile(it.leftPath) : "";
              state.rightText = it.rightPath ? await ctx.workspace.readFile(it.rightPath) : "";
              state.leftLoaded = true;
              state.rightLoaded = true;
              state.leftDirty = false;
              state.rightDirty = false;
              state.mode = "file";
              draw();
            } catch (err) {
              ctx.ui.notify(String(err));
            }
          })
        );
      };

      draw();
      activePanelDrop = (detail) => handleExternalDrop({ detail });
      if (pendingQueue.length > 0) {
        const queued = pendingQueue.splice(0, pendingQueue.length);
        queued.forEach((d) => handleExternalDrop({ detail: d }));
      }
      return () => {
        activePanelDrop = null;
        window.removeEventListener("np-file-drop-target", handleExternalDrop);
      };
    },
  });
}

export function deactivate() {}
