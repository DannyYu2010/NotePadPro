// Packet Studio v1.0.0 — Lightweight offline PCAP / PCAPNG / Exablaze EXPCAP analyzer (MIT)

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + " KB";
  return bytes + " B";
}

function base64ToUint8(b64) {
  const bin = atob(b64 || "");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function rowClassFor(row) {
  if (row.isError) return "np-ps-row-err";
  const p = (row.protocol || "").toUpperCase();
  if (p === "HTTP") return "np-ps-row-http";
  if (p === "DNS") return "np-ps-row-dns";
  if (p === "TLS") return "np-ps-row-tls";
  if (p === "ARP") return "np-ps-row-arp";
  if (p === "UDP") return "np-ps-row-udp";
  if (p === "TCP") return "np-ps-row-tcp";
  return "";
}

function renderHexView(bytes, hlStart, hlEnd) {
  const rows = [];
  for (let off = 0; off < bytes.length; off += 16) {
    const offStr = off.toString(16).padStart(4, "0");
    let hexLeft = "";
    let hexRight = "";
    let ascii = "";
    for (let i = 0; i < 16; i++) {
      const idx = off + i;
      const inHl = hlStart !== null && hlEnd !== null && idx >= hlStart && idx < hlEnd;
      if (idx < bytes.length) {
        const b = bytes[idx];
        const hh = b.toString(16).padStart(2, "0");
        const span = `<span class="np-ps-byte${inHl ? " hl" : ""}">${hh}</span>`;
        if (i < 8) hexLeft += span + " ";
        else hexRight += span + " ";
        const ch = b >= 32 && b <= 126 ? escHtml(String.fromCharCode(b)) : ".";
        ascii += `<span class="np-ps-ascii${inHl ? " hl" : ""}">${ch}</span>`;
      } else {
        if (i < 8) hexLeft += "   ";
        else hexRight += "   ";
      }
    }
    rows.push(
      `<div class="np-ps-hex-row"><span class="np-ps-hex-off">${offStr}</span><span>${hexLeft} ${hexRight}</span><span>${ascii}</span></div>`
    );
  }
  return rows.join("");
}

function mountPacketWorkspace(api, container, initialPath) {
  const isZh = api.isZh;
  const PAGE_SIZE = 250;

  let currentPath = initialPath || "";
  let summary = null;
  let filterExpr = "";
  let pageOffset = 0;
  let queryRes = null;
  let selectedNo = null;
  let detail = null;
  let detailBytes = new Uint8Array(0);
  let hlRange = null; // [start, end]
  let expandedLayers = new Set([0, 1, 2, 3, 4]);
  let streamModal = null; // { data, mode: 'text' | 'hex' }
  let destroyed = false;

  const openFile = async (filePath) => {
    if (!filePath) return;
    if (currentPath && currentPath !== filePath) {
      api.packet.close(currentPath).catch(() => {});
    }
    currentPath = filePath;
    summary = null;
    queryRes = null;
    selectedNo = null;
    detail = null;
    hlRange = null;
    pageOffset = 0;
    filterExpr = "";
    renderLoading(isZh ? "正在解析抓包文件..." : "Parsing capture file...");
    try {
      summary = await api.packet.open(filePath);
      if (destroyed) return;
      await runQuery(0, true);
    } catch (err) {
      if (!destroyed) renderError(String(err));
    }
  };

  const runQuery = async (offset = 0, autoSelectFirst = false) => {
    if (!currentPath) return;
    pageOffset = Math.max(0, offset);
    try {
      queryRes = await api.packet.query({
        path: currentPath,
        filter: filterExpr,
        offset: pageOffset,
        limit: PAGE_SIZE,
      });
      if (destroyed) return;
      if (autoSelectFirst && queryRes.rows.length > 0) {
        await selectPacket(queryRes.rows[0].no);
      } else {
        renderAll();
      }
    } catch (err) {
      api.ui.notify(String(err));
    }
  };

  const selectPacket = async (pktNo) => {
    selectedNo = pktNo;
    hlRange = null;
    try {
      detail = await api.packet.detail(currentPath, pktNo);
      detailBytes = base64ToUint8(detail.rawBase64);
      expandedLayers = new Set(detail.layers.map((_, i) => i));
      if (!destroyed) renderAll();
    } catch (err) {
      api.ui.notify(String(err));
    }
  };

  const openFollowTcp = async () => {
    if (!currentPath || !selectedNo) return;
    try {
      const data = await api.packet.followTcp(currentPath, selectedNo);
      streamModal = { data, mode: "text" };
      renderAll();
    } catch (err) {
      api.ui.notify(String(err));
    }
  };

  const renderLoading = (msg) => {
    container.innerHTML = `<div class="np-ps-root"><div class="np-ps-empty"><div>⏳ ${escHtml(msg)}</div></div></div>`;
  };

  const renderError = (msg) => {
    container.innerHTML = `
      <div class="np-ps-root">
        <div class="np-ps-empty">
          <div style="color:var(--danger);font-weight:600">${isZh ? "抓包文件解析失败" : "Failed to parse capture"}</div>
          <div style="font-family:var(--editor-font-family);font-size:11.5px;max-width:520px">${escHtml(msg)}</div>
          <button class="np-ps-btn np-ps-btn-primary" data-act="pick-file">${isZh ? "打开其他抓包文件 (.pcap / .pcapng / .expcap)" : "Open Capture File"}</button>
        </div>
      </div>`;
  };

  const renderEmpty = () => {
    container.innerHTML = `
      <div class="np-ps-root">
        <div class="np-ps-empty">
          <div style="font-size:15px;font-weight:600;color:var(--text-primary)">📡 ${isZh ? "抓包分析工作室（离线轻量版）" : "Packet Studio (Offline Analyzer)"}</div>
          <div style="max-width:460px;line-height:1.6">
            ${
              isZh
                ? "原生离线解析 PCAP、PCAPNG 与 Exablaze EXPCAP（支持皮秒硬件时间戳、exanic 端口、VLAN、过滤表达式、Hex 联动高亮与追踪 TCP 流），无需抓包驱动或管理员权限。"
                : "Offline analyzer for PCAP, PCAPNG, and Exablaze EXPCAP (picosecond timestamps, exanic device:port, VLAN, display filters, linked Hex view, and Follow TCP Stream)."
            }
          </div>
          <button class="np-ps-btn np-ps-btn-primary" data-act="pick-file">${isZh ? "打开抓包文件 (.pcap / .pcapng / .expcap)" : "Open Capture File"}</button>
        </div>
      </div>`;
  };

  const renderAll = () => {
    if (!summary) {
      renderEmpty();
      return;
    }

    const protoEntries = Object.entries(summary.protoCounts || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7);

    const rows = queryRes?.rows || [];
    const totalMatched = queryRes?.totalMatched ?? 0;
    const showDevCol = Boolean(summary.hasExpcap);
    const hasPrev = pageOffset > 0;
    const hasNext = pageOffset + PAGE_SIZE < totalMatched;

    const tableRowsHtml = rows
      .map((r) => {
        const cls = [rowClassFor(r), r.no === selectedNo ? "np-ps-row-selected" : ""].join(" ").trim();
        const srcDisp = r.srcPort != null ? `${r.src}:${r.srcPort}` : r.src;
        const dstDisp = r.dstPort != null ? `${r.dst}:${r.dstPort}` : r.dst;
        return `
          <tr class="${cls}" data-pkt-no="${r.no}">
            <td>${r.no}</td>
            <td>${escHtml(r.timeAbs)}</td>
            <td>${escHtml(r.deltaStr)}</td>
            ${showDevCol ? `<td>${escHtml(r.devPort || "-")}</td>` : ""}
            <td>${escHtml(srcDisp)}</td>
            <td>${escHtml(dstDisp)}</td>
            <td><strong>${escHtml(r.protocol)}</strong>${r.vlanId != null ? ` <span style="opacity:.7">V${r.vlanId}</span>` : ""}</td>
            <td>${r.length}</td>
            <td title="${escHtml(r.info)}">${escHtml(r.info)}${r.expcapFlags && r.expcapFlags !== "OK" ? ` [${escHtml(r.expcapFlags)}]` : ""}</td>
          </tr>`;
      })
      .join("");

    const layersHtml = detail
      ? detail.layers
          .map((layer, idx) => {
            const open = expandedLayers.has(idx);
            const fieldsHtml = open
              ? `<div class="np-ps-fields">${layer.fields
                  .map((f, fidx) => {
                    const active = hlRange && hlRange[0] === f.startByte && hlRange[1] === f.endByte;
                    return `<div class="np-ps-field${active ? " active" : ""}" data-hl-start="${f.startByte}" data-hl-end="${f.endByte}" data-field-idx="${idx}-${fidx}">
                      <span class="np-ps-field-name">${escHtml(f.name)}:</span>
                      <span>${escHtml(f.value)}</span>
                    </div>`;
                  })
                  .join("")}</div>`
              : "";
            return `
              <div class="np-ps-layer">
                <div class="np-ps-layer-head" data-layer-idx="${idx}" data-hl-start="${layer.startByte}" data-hl-end="${layer.endByte}">
                  <span>${open ? "▾" : "▸"}</span>
                  <span>${escHtml(layer.name)}</span>
                  <span class="np-ps-layer-summary">${escHtml(layer.summary)}</span>
                </div>
                ${fieldsHtml}
              </div>`;
          })
          .join("")
      : `<div class="np-ps-empty">${isZh ? "点击上方任意报文查看协议树解析" : "Select a packet above to inspect layers"}</div>`;

    const hexHtml = detail
      ? renderHexView(detailBytes, hlRange ? hlRange[0] : null, hlRange ? hlRange[1] : null)
      : `<div class="np-ps-empty">${isZh ? "选中报文后展示 Hex + ASCII 十六进制视图" : "Hex + ASCII dump will appear here"}</div>`;

    const modalHtml = streamModal
      ? (() => {
          const d = streamModal.data;
          const mode = streamModal.mode;
          const segsHtml =
            d.segments.length === 0
              ? `<div class="np-ps-empty">${isZh ? "该 TCP 连接没有应用层载荷数据（仅握手/挥手包）" : "No payload segments in this TCP stream"}</div>`
              : d.segments
                  .map(
                    (s) => `
                <div class="np-ps-seg ${s.direction === "client" ? "np-ps-seg-client" : "np-ps-seg-server"}">
                  <div class="np-ps-seg-meta">#${s.packetNo} · ${s.direction === "client" ? `${escHtml(d.clientEndpoint)} → ${escHtml(d.serverEndpoint)}` : `${escHtml(d.serverEndpoint)} → ${escHtml(d.clientEndpoint)}`} · ${escHtml(s.timeAbs)} · ${s.byteLen} B</div>
                  <div>${escHtml(mode === "hex" ? s.hex : s.text)}</div>
                </div>`
                  )
                  .join("");
          return `
            <div class="np-ps-modal-backdrop" data-act="close-stream-bg">
              <div class="np-ps-modal">
                <div class="np-ps-top">
                  <div class="np-ps-badges">
                    <span class="np-ps-fmt">Follow TCP Stream</span>
                    <span class="np-ps-meta">${escHtml(d.clientEndpoint)} ⇄ ${escHtml(d.serverEndpoint)} · ${d.totalPackets} pkts · ${formatSize(d.totalBytes)}</span>
                  </div>
                  <div class="np-ps-badges">
                    <button class="np-ps-btn ${mode === "text" ? "np-ps-btn-primary" : ""}" data-act="stream-mode" data-mode="text">UTF-8 / ASCII</button>
                    <button class="np-ps-btn ${mode === "hex" ? "np-ps-btn-primary" : ""}" data-act="stream-mode" data-mode="hex">Hex Dump</button>
                    <button class="np-ps-btn" data-act="copy-stream">${isZh ? "复制流内容" : "Copy"}</button>
                    <button class="np-ps-btn" data-act="close-stream">✕</button>
                  </div>
                </div>
                <div class="np-ps-modal-body">${segsHtml}</div>
              </div>
            </div>`;
        })()
      : "";

    container.innerHTML = `
      <div class="np-ps-root">
        <div class="np-ps-top">
          <div class="np-ps-badges">
            <span class="np-ps-fmt">${escHtml(summary.format)}</span>
            <span class="np-ps-meta">${formatSize(summary.sizeBytes)} · ${summary.totalPackets.toLocaleString()} ${isZh ? "包" : "pkts"}${summary.truncatedPackets ? "+" : ""} · ${isZh ? `解析 ${summary.openMs}ms` : `${summary.openMs}ms`}</span>
            <div class="np-ps-chips">
              ${protoEntries
                .map(
                  ([proto, cnt]) =>
                    `<button class="np-ps-chip" data-quick-filter="${escHtml(proto.toLowerCase())}">${escHtml(proto)} (${cnt})</button>`
                )
                .join("")}
              <button class="np-ps-chip" data-quick-filter="err" style="color:var(--danger)">${isZh ? "异常/RST" : "Errors/RST"}</button>
            </div>
          </div>
          <div class="np-ps-badges">
            <button class="np-ps-btn" data-act="follow-tcp" ${detail && detail.isTcp ? "" : "disabled"}>${isZh ? "追踪 TCP 流" : "Follow TCP"}</button>
            <button class="np-ps-btn" data-act="pick-file">${isZh ? "打开其他抓包" : "Open File"}</button>
          </div>
        </div>

        <div class="np-ps-filterbar">
          <input class="np-ps-filter-input" data-el="filter" value="${escHtml(filterExpr)}" placeholder="${
            isZh
              ? "显示过滤表达式：如 tcp && port == 18201、ip == 10.0.0.1、http || dns、dev == 0、rst、或直接搜关键词（回车应用）"
              : "Display filter: e.g. tcp && port == 443, ip == 10.0.0.1, http || dns, dev == 0, rst (Enter)"
          }" />
          <button class="np-ps-btn np-ps-btn-primary" data-act="apply-filter">${isZh ? "应用过滤" : "Apply"}</button>
          ${filterExpr ? `<button class="np-ps-btn" data-act="clear-filter">${isZh ? "清除" : "Clear"}</button>` : ""}
        </div>

        <div class="np-ps-main">
          <div class="np-ps-table-wrap">
            <table class="np-ps-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>${isZh ? (showDevCol ? "硬件时间 (ps)" : "时间") : "Time"}</th>
                  <th>Δt</th>
                  ${showDevCol ? "<th>ExaNIC</th>" : ""}
                  <th>${isZh ? "源地址" : "Source"}</th>
                  <th>${isZh ? "目的地址" : "Destination"}</th>
                  <th>${isZh ? "协议" : "Proto"}</th>
                  <th>${isZh ? "长度" : "Len"}</th>
                  <th>${isZh ? "摘要信息" : "Info"}</th>
                </tr>
              </thead>
              <tbody>
                ${
                  tableRowsHtml ||
                  `<tr><td colspan="${showDevCol ? 9 : 8}" style="text-align:center;padding:24px;color:var(--text-muted)">${
                    isZh ? "当前过滤条件下无匹配报文" : "No packets match the current filter"
                  }</td></tr>`
                }
              </tbody>
            </table>
          </div>

          <div class="np-ps-pager">
            <span>
              ${
                isZh
                  ? `命中 ${totalMatched.toLocaleString()} / ${summary.totalPackets.toLocaleString()} 包（过滤 ${queryRes?.elapsedMs ?? 0}ms）· 当前显示 ${totalMatched === 0 ? 0 : pageOffset + 1}–${Math.min(pageOffset + PAGE_SIZE, totalMatched)}`
                  : `Matched ${totalMatched.toLocaleString()} / ${summary.totalPackets.toLocaleString()} pkts (${queryRes?.elapsedMs ?? 0}ms)`
              }
            </span>
            <div class="np-ps-badges">
              <button class="np-ps-btn" data-act="prev-page" ${hasPrev ? "" : "disabled"}>${isZh ? "上一页" : "Prev"}</button>
              <button class="np-ps-btn" data-act="next-page" ${hasNext ? "" : "disabled"}>${isZh ? "下一页" : "Next"}</button>
            </div>
          </div>

          <div class="np-ps-bottom">
            <div class="np-ps-tree">${layersHtml}</div>
            <div class="np-ps-hex-wrap">
              <div class="np-ps-hex-bar">
                <span>
                  ${
                    detail
                      ? isZh
                        ? `报文 #${detail.no} · 捕获 ${detail.capLen} B / 线速 ${detail.wireLen} B${hlRange ? ` · 选中字节 [${hlRange[0]}..${hlRange[1]}) (${hlRange[1] - hlRange[0]} B)` : ""}`
                        : `Packet #${detail.no} · ${detail.capLen} B${hlRange ? ` · bytes [${hlRange[0]}..${hlRange[1]})` : ""}`
                      : "Hex / ASCII"
                  }
                </span>
                ${detail ? `<button class="np-ps-btn" data-act="copy-hex">${isZh ? "复制 Hex" : "Copy Hex"}</button>` : ""}
              </div>
              <div class="np-ps-hex-body">${hexHtml}</div>
            </div>
          </div>
        </div>
        ${modalHtml}
      </div>
    `;
  };

  const onClick = async (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;

    // Quick filter chip
    const qf = target.closest("[data-quick-filter]");
    if (qf) {
      filterExpr = qf.getAttribute("data-quick-filter") || "";
      await runQuery(0, true);
      return;
    }

    // Packet row select
    const rowEl = target.closest("tr[data-pkt-no]");
    if (rowEl) {
      const no = parseInt(rowEl.getAttribute("data-pkt-no") || "", 10);
      if (Number.isFinite(no)) await selectPacket(no);
      return;
    }

    // Field highlight click
    const fieldEl = target.closest("[data-field-idx]");
    if (fieldEl) {
      const s = parseInt(fieldEl.getAttribute("data-hl-start") || "0", 10);
      const en = parseInt(fieldEl.getAttribute("data-hl-end") || "0", 10);
      hlRange = [s, en];
      renderAll();
      return;
    }

    // Layer expand/collapse + highlight
    const layerEl = target.closest("[data-layer-idx]");
    if (layerEl) {
      const idx = parseInt(layerEl.getAttribute("data-layer-idx") || "0", 10);
      const s = parseInt(layerEl.getAttribute("data-hl-start") || "0", 10);
      const en = parseInt(layerEl.getAttribute("data-hl-end") || "0", 10);
      if (expandedLayers.has(idx)) expandedLayers.delete(idx);
      else expandedLayers.add(idx);
      hlRange = [s, en];
      renderAll();
      return;
    }

    const actEl = target.closest("[data-act]");
    if (!actEl) return;
    const act = actEl.getAttribute("data-act");

    if (act === "close-stream-bg" && target !== actEl) return;
    if (act === "close-stream" || act === "close-stream-bg") {
      streamModal = null;
      renderAll();
    } else if (act === "stream-mode") {
      if (streamModal) {
        streamModal.mode = actEl.getAttribute("data-mode") || "text";
        renderAll();
      }
    } else if (act === "copy-stream") {
      if (streamModal) {
        const mode = streamModal.mode;
        const txt = streamModal.data.segments.map((s) => (mode === "hex" ? s.hex : s.text)).join("\n");
        navigator.clipboard?.writeText(txt).catch(() => {});
        api.ui.notify(isZh ? "已复制 TCP 流内容" : "Copied TCP stream");
      }
    } else if (act === "follow-tcp") {
      await openFollowTcp();
    } else if (act === "apply-filter") {
      const inp = container.querySelector('[data-el="filter"]');
      filterExpr = inp ? inp.value : "";
      await runQuery(0, true);
    } else if (act === "clear-filter") {
      filterExpr = "";
      await runQuery(0, true);
    } else if (act === "prev-page") {
      await runQuery(Math.max(0, pageOffset - PAGE_SIZE), false);
    } else if (act === "next-page") {
      await runQuery(pageOffset + PAGE_SIZE, false);
    } else if (act === "copy-hex") {
      if (detailBytes.length > 0) {
        const slice = hlRange ? detailBytes.subarray(hlRange[0], hlRange[1]) : detailBytes;
        const hexStr = Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join(" ");
        navigator.clipboard?.writeText(hexStr).catch(() => {});
        api.ui.notify(isZh ? "已复制十六进制字节" : "Copied hex bytes");
      }
    } else if (act === "pick-file") {
      const picked = await api.workspace.pickFile(
        isZh ? "打开抓包文件" : "Open Capture File",
        ["pcap", "pcapng", "expcap", "cap"]
      );
      if (picked) await openFile(picked);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.getAttribute("data-el") === "filter") {
      filterExpr = e.target.value;
      runQuery(0, true);
    } else if (e.key === "Escape" && streamModal) {
      streamModal = null;
      renderAll();
    }
  };

  container.addEventListener("click", onClick);
  container.addEventListener("keydown", onKeyDown);

  if (initialPath) {
    openFile(initialPath);
  } else {
    renderEmpty();
  }

  return () => {
    destroyed = true;
    container.removeEventListener("click", onClick);
    container.removeEventListener("keydown", onKeyDown);
    if (currentPath) {
      api.packet.close(currentPath).catch(() => {});
    }
  };
}

export function activate(api) {
  const isZh = api.isZh;

  api.ui.registerToolbarAction({
    id: "open-packet-studio",
    label: isZh ? "抓包分析工作室 (PCAP / EXPCAP)" : "Packet Studio (PCAP / EXPCAP)",
    icon: "packet",
    onClick: () => api.ui.openPanel("packet-studio-panel"),
  });

  api.ui.registerPanel({
    id: "packet-studio-panel",
    title: isZh ? "抓包分析工作室" : "Packet Studio",
    render: (container) => mountPacketWorkspace(api, container, ""),
  });

  api.ui.registerFileHandler({
    id: "packet-file-handler",
    extensions: ["pcap", "pcapng", "expcap"],
    render: (container, fileCtx) => mountPacketWorkspace(api, container, fileCtx.filePath || ""),
  });
}
