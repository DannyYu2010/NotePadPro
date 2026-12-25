// SVN Manager v1.1.0 — Auto-discovery, custom CLI path, credentials config, checkout & working copy UI

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatDiff(raw) {
  if (!raw || !raw.trim()) return "";
  return raw
    .split("\n")
    .map((line) => {
      if (line.startsWith("+++") || line.startsWith("---")) {
        return `<span style="color:var(--text-muted)">${esc(line)}</span>`;
      }
      if (line.startsWith("+")) return `<span class="np-svn-diff-add">${esc(line)}</span>`;
      if (line.startsWith("-")) return `<span class="np-svn-diff-del">${esc(line)}</span>`;
      if (line.startsWith("@@")) return `<span class="np-svn-diff-hunk">${esc(line)}</span>`;
      return `<span>${esc(line)}</span>`;
    })
    .join("\n");
}

export function activate(ctx) {
  let pendingDir = null;
  let activeSwitchDir = null;

  const openForTarget = (target) => {
    let dir = target.path || "";
    if (!target.isDir && dir) {
      const idx = Math.max(dir.lastIndexOf("/"), dir.lastIndexOf("\\"));
      if (idx > 0) dir = dir.slice(0, idx);
    }
    ctx.ui.openPanel("svn-manager-main");
    if (dir) {
      if (activeSwitchDir) activeSwitchDir(dir);
      else pendingDir = dir;
    }
  };

  ctx.ui.registerToolbarAction({
    id: "open-svn-manager",
    label: ctx.isZh ? "SVN 版本控制" : "SVN Manager",
    icon: "svn",
    onClick: () => ctx.ui.openPanel("svn-manager-main"),
  });

  ctx.ui.registerContextMenuAction({
    id: "svn-open-here",
    label: ctx.isZh ? "在 SVN 版本控制中打开" : "Open in SVN Manager",
    icon: "svn",
    scopes: ["sidebar-dir", "sidebar-file", "editor"],
    onClick: openForTarget,
  });

  ctx.ui.registerPanel({
    id: "svn-manager-main",
    title: ctx.isZh ? "SVN 版本控制" : "SVN Manager",
    render(container) {
      const savedCfg = ctx.storage.get("svn_cfg") || {};
      const state = {
        customBin: savedCfg.customBin || "",
        customCwd: savedCfg.customCwd || "",
        username: savedCfg.username || "",
        password: savedCfg.password || "",
        trustCert: Boolean(savedCfg.trustCert),
        defaultRepoUrl: savedCfg.defaultRepoUrl || "",
        probe: null, // VcsProbeResult
        isWorkingCopy: false,
        rev: "",
        url: "",
        files: [], // { code, path, checked }
        selectedPath: null,
        diffText: "",
        logText: "",
        view: "diff", // "diff" | "log" | "config"
        commitMsg: "",
        busy: false,
        checkoutUrl: savedCfg.defaultRepoUrl || "",
        checkoutTargetDir: "",
      };

      const saveLocalPrefs = () => {
        ctx.storage.set("svn_cfg", {
          customBin: state.customBin,
          customCwd: state.customCwd,
          username: state.username,
          password: state.password,
          trustCert: state.trustCert,
          defaultRepoUrl: state.defaultRepoUrl,
        });
      };

      const getCwd = () => state.customCwd || ctx.workspace.getRootDir() || "";

      const buildAuthArgs = () => {
        const extra = [];
        if (state.username.trim()) {
          extra.push("--username", state.username.trim());
        }
        if (state.password) {
          extra.push("--password", state.password, "--no-auth-cache");
        }
        if (state.trustCert) {
          extra.push("--trust-server-cert-failures=unknown-ca,cn-mismatch,expired,not-yet-valid,other");
        }
        return extra;
      };

      const runSvn = (cwd, sub, args = [], withAuth = false) =>
        ctx.vcs.svn(
          cwd,
          sub,
          withAuth ? [...buildAuthArgs(), ...args] : args,
          state.customBin || null
        );

      const refresh = async () => {
        state.busy = true;
        draw();
        try {
          state.probe = await ctx.vcs.probe("svn", state.customBin || null);
          if (!state.probe.available) {
            state.isWorkingCopy = false;
            state.files = [];
            state.rev = "";
            state.url = "";
            return;
          }

          const cwd = getCwd();
          if (!cwd) {
            state.isWorkingCopy = false;
            state.files = [];
            return;
          }

          const info = await runSvn(cwd, "info", []);
          if (!info.ok) {
            state.isWorkingCopy = false;
            state.files = [];
            state.rev = "";
            state.url = "";
            return;
          }

          state.isWorkingCopy = true;
          const revMatch = info.stdout.match(/(?:Revision|版本)\s*[:：]\s*(\d+)/i);
          const urlMatch = info.stdout.match(/URL\s*[:：]\s*(\S+)/i);
          state.rev = revMatch ? `r${revMatch[1]}` : "";
          state.url = urlMatch ? urlMatch[1] : "";

          const st = await runSvn(cwd, "status", []);
          const list = [];
          for (const line of st.stdout.split("\n")) {
            if (line.length < 9) continue;
            const code = line[0];
            const path = line.slice(8).trim();
            if (!path) continue;
            list.push({ code, path, checked: code !== "?" });
          }
          state.files = list;
          if (state.selectedPath && !list.some((f) => f.path === state.selectedPath)) {
            state.selectedPath = null;
            state.diffText = "";
          }
          if (!state.selectedPath && list.length > 0 && state.view === "diff") {
            await loadDiff(list[0].path, false);
          }
        } catch (err) {
          ctx.ui.notify(String(err));
        } finally {
          state.busy = false;
          draw();
        }
      };

      const loadDiff = async (path, rerender = true) => {
        const cwd = getCwd();
        if (!cwd || !state.isWorkingCopy) return;
        state.selectedPath = path;
        state.view = "diff";
        const res = await runSvn(cwd, "diff", [path]);
        state.diffText =
          res.stdout.trim() ||
          (ctx.isZh ? "（未纳入版本控制或无文本差异）" : "(Unversioned or no textual diff)");
        if (rerender) draw();
      };

      const loadLog = async () => {
        const cwd = getCwd();
        if (!cwd || !state.isWorkingCopy) return;
        state.view = "log";
        const res = await runSvn(cwd, "log", ["-l", "20"], true);
        state.logText = res.ok ? res.stdout : res.stderr;
        draw();
      };

      const renderConfigOrMissingView = () => {
        const cliOk = Boolean(state.probe?.available);
        const searched = (state.probe?.searchedPaths || []).slice(0, 4).join(" , ");
        return `
          <div class="np-svn-panel-wrap">
            <div class="np-svn-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
                <h3 style="margin:0">${ctx.isZh ? "SVN 环境与可执行文件路径" : "SVN CLI Environment"}</h3>
                <span class="${cliOk ? "np-svn-pill-ok" : "np-svn-pill-warn"}">
                  ${cliOk ? esc(state.probe.version || "SVN Ready") : ctx.isZh ? "本机未检测到 SVN" : "SVN Not Installed"}
                </span>
              </div>
              <p>${
                cliOk
                  ? (ctx.isZh ? "已自动检测到 SVN 程序：" : "Detected binary: ") + `<code>${esc(state.probe.resolvedPath || "svn")}</code>`
                  : ctx.isZh
                  ? "为了保持 NotePadPro 仅 ~8 MB 的极致轻量，SVN 插件直接调用本机 svn 客户端。系统已自动扫描常见目录但未找到 svn，你可以手动指定已有路径，或按下方命令安装后点击「重新检测」。"
                  : "To stay lightweight, SVN Manager uses your system svn client. Specify an existing svn path or install it below."
              }</p>
              ${
                !cliOk && searched
                  ? `<div style="font-size:10.5px;color:var(--text-muted);margin-bottom:10px;word-break:break-all">${ctx.isZh ? "已扫描路径：" : "Scanned: "}${esc(searched)}</div>`
                  : ""
              }
              <div class="np-svn-field">
                <label>${ctx.isZh ? "自定义 svn 可执行文件路径（留空则自动探测）" : "Custom svn executable path (optional)"}</label>
                <div class="np-svn-input-row">
                  <input class="np-svn-input" id="np-svn-bin" value="${esc(state.customBin)}" placeholder="/opt/homebrew/bin/svn  或  C:\\Program Files\\TortoiseSVN\\bin\\svn.exe" />
                  <button class="np-svn-btn" data-act="pick-svn-bin">${ctx.isZh ? "浏览..." : "Browse..."}</button>
                  <button class="np-svn-btn primary" data-act="save-svn-bin">${ctx.isZh ? "保存并检测" : "Save & Detect"}</button>
                </div>
              </div>
              ${
                !cliOk && state.probe?.installCmd
                  ? `<div style="margin-top:8px">
                      <div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px;font-weight:500">${ctx.isZh ? "推荐安装方式：" : "Install command:"}</div>
                      <div class="np-svn-codebox">
                        <span>${esc(state.probe.installCmd)}</span>
                        <button class="np-svn-btn" data-act="copy-install">${ctx.isZh ? "复制命令" : "Copy"}</button>
                      </div>
                    </div>`
                  : ""
              }
            </div>

            <div class="np-svn-card">
              <h3>${ctx.isZh ? "SVN 账号与仓库配置" : "SVN Credentials & Repository"}</h3>
              <p>${ctx.isZh ? "配置后将在检出（Checkout）、更新（Update）、提交（Commit）及查看日志时自动携带认证参数。" : "Used automatically for checkout, update, commit, and log."}</p>
              <div class="np-svn-field">
                <label>${ctx.isZh ? "默认 SVN 仓库地址（可选）" : "Default Repository URL (optional)"}</label>
                <input class="np-svn-input" id="np-svn-url" value="${esc(state.defaultRepoUrl)}" placeholder="https://svn.company.com/repos/project/trunk" />
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
                <div class="np-svn-field">
                  <label>${ctx.isZh ? "用户名（--username）" : "Username"}</label>
                  <input class="np-svn-input" id="np-svn-user" value="${esc(state.username)}" placeholder="zhangsan" />
                </div>
                <div class="np-svn-field">
                  <label>${ctx.isZh ? "密码 / Token（--password）" : "Password / Token"}</label>
                  <input class="np-svn-input" type="password" id="np-svn-pass" value="${esc(state.password)}" placeholder="••••••••" />
                </div>
              </div>
              <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--text-secondary);cursor:pointer;margin-top:4px">
                <input type="checkbox" id="np-svn-trust" ${state.trustCert ? "checked" : ""} />
                ${ctx.isZh ? "信任企业内网自签名 HTTPS 证书（跳过证书校验弹窗）" : "Trust self-signed HTTPS certificates"}
              </label>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
                ${cliOk ? `<button class="np-svn-btn" data-act="close-config">${ctx.isZh ? "返回" : "Back"}</button>` : ""}
                <button class="np-svn-btn primary" data-act="save-svn-cfg">${ctx.isZh ? "保存配置" : "Save Config"}</button>
              </div>
            </div>
          </div>
        `;
      };

      const renderNotWcView = (cwd) => `
        <div class="np-svn-panel-wrap">
          <div class="np-svn-card">
            <h3>${ctx.isZh ? "当前目录不是 SVN 工作副本" : "Not an SVN Working Copy"}</h3>
            <p>${
              cwd
                ? (ctx.isZh ? "当前目录：" : "Current folder: ") + `<code>${esc(cwd)}</code>`
                : ctx.isZh
                ? "尚未选择工作副本目录，请选择已有 SVN 目录，或在下方直接检出仓库。"
                : "No folder selected yet."
            }</p>
            <div style="display:flex;flex-wrap:wrap;gap:8px">
              <button class="np-svn-btn primary" data-act="pick-wc">${ctx.isZh ? "选择本地 SVN 工作副本目录" : "Open Local Working Copy"}</button>
              <button class="np-svn-btn" data-act="open-config">⚙ ${ctx.isZh ? "SVN 账号与路径配置" : "SVN Config"}</button>
            </div>
          </div>

          <div class="np-svn-card">
            <h3>${ctx.isZh ? "从 SVN 服务器检出 (svn checkout)" : "Checkout from SVN Server"}</h3>
            <div class="np-svn-field">
              <label>${ctx.isZh ? "SVN 仓库地址" : "Repository URL"}</label>
              <input class="np-svn-input" id="np-svn-co-url" value="${esc(state.checkoutUrl || state.defaultRepoUrl)}" placeholder="https://svn.company.com/repos/project/trunk" />
            </div>
            <div class="np-svn-field">
              <label>${ctx.isZh ? "检出到本地目录" : "Target Local Folder"}</label>
              <div class="np-svn-input-row">
                <input class="np-svn-input" id="np-svn-co-dir" value="${esc(state.checkoutTargetDir || cwd)}" placeholder="/path/to/local-folder" />
                <button class="np-svn-btn" data-act="pick-co-dir">${ctx.isZh ? "选择目录..." : "Browse..."}</button>
              </div>
            </div>
            <button class="np-svn-btn primary" data-act="run-checkout" ${state.busy ? "disabled" : ""}>${state.busy ? (ctx.isZh ? "正在检出..." : "Checking out...") : ctx.isZh ? "开始检出" : "Checkout"}</button>
          </div>
        </div>
      `;

      const draw = () => {
        const cwd = getCwd();
        const cliOk = Boolean(state.probe?.available);
        const wcReady = cliOk && state.isWorkingCopy;

        let bodyHtml = "";
        if (!cliOk || state.view === "config") {
          bodyHtml = renderConfigOrMissingView();
        } else if (!state.isWorkingCopy) {
          bodyHtml = renderNotWcView(cwd);
        } else {
          const rows = state.files
            .map(
              (f, idx) => `<div class="np-svn-row ${state.selectedPath === f.path ? "active" : ""}" data-fidx="${idx}">
                <div style="display:flex;align-items:center;gap:6px;min-width:0">
                  <input type="checkbox" data-chk="${idx}" ${f.checked ? "checked" : ""} />
                  <span class="np-svn-flag">${esc(f.code)}</span>
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(f.path)}">${esc(f.path)}</span>
                </div>
                <div style="display:flex;gap:3px;flex-shrink:0">
                  ${f.code === "?" ? `<button class="np-svn-btn" data-add="${idx}" title="svn add">+</button>` : ""}
                  <button class="np-svn-btn" data-revert="${idx}" title="svn revert">↺</button>
                </div>
              </div>`
            )
            .join("");

          bodyHtml = `
            <div class="np-svn-main">
              <div class="np-svn-left">
                <div class="np-svn-list">
                  ${
                    state.files.length === 0
                      ? `<div style="padding:20px;text-align:center;color:var(--text-muted)">${ctx.isZh ? "工作副本干净，暂无改动" : "Working copy clean"}</div>`
                      : rows
                  }
                </div>
                <div class="np-svn-commit">
                  <textarea id="np-svn-msg" placeholder="${ctx.isZh ? "输入 SVN 提交说明..." : "SVN commit message..."}">${esc(state.commitMsg)}</textarea>
                  <button class="np-svn-btn primary" data-act="commit">${ctx.isZh ? "提交勾选文件 (svn commit)" : "Commit Checked"}</button>
                </div>
              </div>
              <div class="np-svn-right">
                ${
                  state.view === "log"
                    ? esc(state.logText)
                    : state.selectedPath
                    ? `<div style="margin-bottom:8px;font-weight:600;color:var(--text-secondary)">${esc(state.selectedPath)}</div>` +
                      formatDiff(state.diffText)
                    : `<div style="color:var(--text-muted)">${ctx.isZh ? "点击左侧变更文件查看差异" : "Select a file to preview diff"}</div>`
                }
              </div>
            </div>
          `;
        }

        container.innerHTML = `
          <div class="np-svn-root">
            <div class="np-svn-bar">
              <div style="display:flex;align-items:center;gap:8px;min-width:0">
                <strong>SVN</strong>
                ${state.rev ? `<span class="np-svn-flag">${esc(state.rev)}</span>` : ""}
                <span style="color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:340px" title="${esc(state.url || cwd)}">${esc(state.url || cwd || (ctx.isZh ? "未选择目录" : "No folder"))}</span>
                <button class="np-svn-btn" data-act="pick-wc" ${cliOk ? "" : "disabled"}>${ctx.isZh ? "切换目录" : "Folder"}</button>
              </div>
              <div style="display:flex;gap:6px;flex-shrink:0">
                <button class="np-svn-btn ${state.view === "config" || !cliOk ? "primary" : ""}" data-act="open-config">⚙ ${ctx.isZh ? "配置" : "Config"}</button>
                <button class="np-svn-btn" data-act="refresh">${ctx.isZh ? "刷新" : "Refresh"}</button>
                <button class="np-svn-btn" data-act="update" ${wcReady ? "" : "disabled"}>${ctx.isZh ? "更新 (Update)" : "Update"}</button>
                <button class="np-svn-btn" data-act="cleanup" ${wcReady ? "" : "disabled"}>${ctx.isZh ? "清理 (Cleanup)" : "Cleanup"}</button>
                <button class="np-svn-btn" data-act="log" ${wcReady ? "" : "disabled"}>${ctx.isZh ? "日志 (Log)" : "Log"}</button>
              </div>
            </div>
            ${bodyHtml}
          </div>
        `;

        container.querySelector('[data-act="refresh"]')?.addEventListener("click", refresh);
        container.querySelectorAll('[data-act="pick-wc"]').forEach((btn) =>
          btn.addEventListener("click", async () => {
            const dir = await ctx.workspace.pickFolder(ctx.isZh ? "选择本地 SVN 工作副本" : "Select SVN Working Copy");
            if (!dir) return;
            state.customCwd = dir;
            saveLocalPrefs();
            ctx.workspace.openFolder?.(dir);
            state.view = "diff";
            await refresh();
          })
        );
        container.querySelectorAll('[data-act="open-config"]').forEach((btn) =>
          btn.addEventListener("click", () => {
            if (!cliOk) return;
            state.view = state.view === "config" ? "diff" : "config";
            draw();
          })
        );
        container.querySelector('[data-act="close-config"]')?.addEventListener("click", () => {
          state.view = "diff";
          draw();
        });

        // Config bindings
        const binEl = container.querySelector("#np-svn-bin");
        binEl?.addEventListener("input", () => {
          state.customBin = binEl.value;
        });
        container.querySelector('[data-act="pick-svn-bin"]')?.addEventListener("click", async () => {
          const p = await ctx.workspace.pickFile(ctx.isZh ? "选择 svn 可执行文件" : "Pick svn binary");
          if (!p) return;
          state.customBin = p;
          saveLocalPrefs();
          await refresh();
        });
        container.querySelector('[data-act="save-svn-bin"]')?.addEventListener("click", async () => {
          saveLocalPrefs();
          await refresh();
          ctx.ui.notify(
            state.probe?.available
              ? ctx.isZh
                ? `已检测到 ${state.probe.version || "SVN"}`
                : "SVN detected"
              : ctx.isZh
              ? "未检测到可用 SVN，请确认已安装或检查路径"
              : "SVN still not found"
          );
        });
        container.querySelector('[data-act="copy-install"]')?.addEventListener("click", () => {
          if (state.probe?.installCmd) {
            navigator.clipboard?.writeText(state.probe.installCmd);
            ctx.ui.notify(ctx.isZh ? "已复制安装命令" : "Copied");
          }
        });
        container.querySelector('[data-act="save-svn-cfg"]')?.addEventListener("click", () => {
          state.defaultRepoUrl = (container.querySelector("#np-svn-url")?.value || "").trim();
          state.username = (container.querySelector("#np-svn-user")?.value || "").trim();
          state.password = container.querySelector("#np-svn-pass")?.value || "";
          state.trustCert = Boolean(container.querySelector("#np-svn-trust")?.checked);
          state.checkoutUrl = state.defaultRepoUrl || state.checkoutUrl;
          saveLocalPrefs();
          ctx.ui.notify(ctx.isZh ? "SVN 配置已保存" : "SVN config saved");
          if (state.probe?.available) {
            state.view = "diff";
            refresh();
          }
        });

        // Checkout bindings
        const coUrlEl = container.querySelector("#np-svn-co-url");
        coUrlEl?.addEventListener("input", () => {
          state.checkoutUrl = coUrlEl.value;
        });
        const coDirEl = container.querySelector("#np-svn-co-dir");
        coDirEl?.addEventListener("input", () => {
          state.checkoutTargetDir = coDirEl.value;
        });
        container.querySelector('[data-act="pick-co-dir"]')?.addEventListener("click", async () => {
          const dir = await ctx.workspace.pickFolder(ctx.isZh ? "选择检出存放目录" : "Select Checkout Folder");
          if (!dir) return;
          state.checkoutTargetDir = dir;
          draw();
        });
        container.querySelector('[data-act="run-checkout"]')?.addEventListener("click", async () => {
          const url = (state.checkoutUrl || state.defaultRepoUrl || "").trim();
          const targetDir = (state.checkoutTargetDir || cwd || "").trim();
          if (!url || !targetDir) {
            ctx.ui.notify(ctx.isZh ? "请填写 SVN 仓库地址并选择本地目录" : "Enter SVN URL and target folder");
            return;
          }
          state.busy = true;
          draw();
          const res = await runSvn(targetDir, "checkout", [url, "."], true);
          state.busy = false;
          if (res.ok) {
            state.customCwd = targetDir;
            saveLocalPrefs();
            ctx.workspace.openFolder?.(targetDir);
            ctx.ui.notify(ctx.isZh ? "SVN 检出成功" : "SVN checkout complete");
            await refresh();
          } else {
            ctx.ui.notify(res.stderr || res.stdout || "Checkout failed");
            draw();
          }
        });

        // Working copy actions (only active when wcReady)
        container.querySelector('[data-act="log"]')?.addEventListener("click", loadLog);
        container.querySelector('[data-act="update"]')?.addEventListener("click", async () => {
          if (!cwd || !wcReady) return;
          const res = await runSvn(cwd, "update", [], true);
          ctx.ui.notify(res.ok ? res.stdout.trim() || "SVN Update OK" : res.stderr);
          refresh();
        });
        container.querySelector('[data-act="cleanup"]')?.addEventListener("click", async () => {
          if (!cwd || !wcReady) return;
          const res = await runSvn(cwd, "cleanup", []);
          ctx.ui.notify(res.ok ? (ctx.isZh ? "SVN Cleanup 完成" : "Cleanup OK") : res.stderr);
          refresh();
        });

        const msgEl = container.querySelector("#np-svn-msg");
        msgEl?.addEventListener("input", () => {
          state.commitMsg = msgEl.value;
        });
        container.querySelector('[data-act="commit"]')?.addEventListener("click", async () => {
          if (!cwd || !wcReady) return;
          const msg = state.commitMsg.trim();
          const targets = state.files.filter((f) => f.checked && f.code !== "?").map((f) => f.path);
          if (!msg) {
            ctx.ui.notify(ctx.isZh ? "请先填写提交说明" : "Enter a commit message");
            return;
          }
          if (targets.length === 0) {
            ctx.ui.notify(ctx.isZh ? "请至少勾选一个已纳入版本控制的文件" : "Select versioned files to commit");
            return;
          }
          const res = await runSvn(cwd, "commit", ["-m", msg, ...targets], true);
          if (res.ok) {
            state.commitMsg = "";
            ctx.ui.notify(ctx.isZh ? "SVN 提交成功" : "SVN committed");
            refresh();
          } else {
            ctx.ui.notify(res.stderr || res.stdout);
          }
        });

        container.querySelectorAll("[data-chk]").forEach((cb) =>
          cb.addEventListener("change", () => {
            const f = state.files[Number(cb.getAttribute("data-chk"))];
            if (f) f.checked = cb.checked;
          })
        );
        container.querySelectorAll("[data-fidx]").forEach((row) =>
          row.addEventListener("click", (e) => {
            if (e.target.closest("button") || e.target.closest("input")) return;
            const f = state.files[Number(row.getAttribute("data-fidx"))];
            if (f) loadDiff(f.path);
          })
        );
        container.querySelectorAll("[data-add]").forEach((btn) =>
          btn.addEventListener("click", async () => {
            const f = state.files[Number(btn.getAttribute("data-add"))];
            if (!f || !cwd) return;
            const res = await runSvn(cwd, "add", [f.path]);
            if (!res.ok) ctx.ui.notify(res.stderr);
            refresh();
          })
        );
        container.querySelectorAll("[data-revert]").forEach((btn) =>
          btn.addEventListener("click", async () => {
            const f = state.files[Number(btn.getAttribute("data-revert"))];
            if (!f || !cwd) return;
            const res = await runSvn(cwd, "revert", [f.path]);
            ctx.ui.notify(res.ok ? (ctx.isZh ? `已还原 ${f.path}` : `Reverted ${f.path}`) : res.stderr);
            refresh();
          })
        );
      };

      activeSwitchDir = async (dir) => {
        state.customCwd = dir;
        saveLocalPrefs();
        state.view = "diff";
        await refresh();
      };
      if (pendingDir) {
        state.customCwd = pendingDir;
        saveLocalPrefs();
        pendingDir = null;
      }
      refresh();
      return () => {
        activeSwitchDir = null;
      };
    },
  });
}

export function deactivate() {}
