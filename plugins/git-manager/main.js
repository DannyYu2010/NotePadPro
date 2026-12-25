// Git Manager v1.1.0 — Full Git workspace, config (user/remote/proxy/CLI path), branch switch & clone/init

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatUnifiedDiff(raw) {
  if (!raw || !raw.trim()) return "";
  return raw
    .split("\n")
    .map((line) => {
      if (line.startsWith("+++") || line.startsWith("---")) {
        return `<span style="color:var(--text-muted)">${esc(line)}</span>`;
      }
      if (line.startsWith("+")) return `<span class="np-vcs-diff-add">${esc(line)}</span>`;
      if (line.startsWith("-")) return `<span class="np-vcs-diff-del">${esc(line)}</span>`;
      if (line.startsWith("@@")) return `<span class="np-vcs-diff-hunk">${esc(line)}</span>`;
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
    ctx.ui.openPanel("git-manager-main");
    if (dir) {
      if (activeSwitchDir) activeSwitchDir(dir);
      else pendingDir = dir;
    }
  };

  ctx.ui.registerToolbarAction({
    id: "open-git-manager",
    label: ctx.isZh ? "Git 版本控制" : "Git Manager",
    icon: "git",
    onClick: () => ctx.ui.openPanel("git-manager-main"),
  });

  ctx.ui.registerContextMenuAction({
    id: "git-open-here",
    label: ctx.isZh ? "在 Git 版本控制中打开" : "Open in Git Manager",
    icon: "git",
    scopes: ["sidebar-dir", "sidebar-file", "editor"],
    onClick: openForTarget,
  });

  ctx.ui.registerPanel({
    id: "git-manager-main",
    title: ctx.isZh ? "Git 版本控制" : "Git Manager",
    render(container) {
      const savedCfg = ctx.storage.get("git_cfg") || {};
      const state = {
        customBin: savedCfg.customBin || "",
        customCwd: savedCfg.customCwd || "",
        probe: null, // VcsProbeResult
        isRepo: false,
        branch: "",
        branches: [],
        files: [], // { xy, path, staged }
        selectedPath: null,
        diffText: "",
        logText: "",
        view: "diff", // "diff" | "log" | "config"
        commitMsg: "",
        busy: false,
        // Config form values
        cfgScope: "local", // "local" | "global"
        cfgUserName: "",
        cfgUserEmail: "",
        cfgRemoteUrl: "",
        cfgProxy: "",
        // Clone form
        cloneUrl: "",
        cloneTargetDir: "",
      };

      const saveLocalPrefs = () => {
        ctx.storage.set("git_cfg", {
          customBin: state.customBin,
          customCwd: state.customCwd,
        });
      };

      const getCwd = () => state.customCwd || ctx.workspace.getRootDir() || "";
      const runGit = (cwd, sub, args = []) =>
        ctx.vcs.git(cwd, sub, args, state.customBin || null);

      const loadGitConfigValues = async () => {
        if (!state.probe?.available) return;
        const cwd = getCwd();
        const scopeFlag = state.cfgScope === "global" || !state.isRepo ? "--global" : "--local";
        const [uName, uEmail, proxy] = await Promise.all([
          runGit(cwd, "config", [scopeFlag, "--get", "user.name"]),
          runGit(cwd, "config", [scopeFlag, "--get", "user.email"]),
          runGit(cwd, "config", [scopeFlag, "--get", "http.proxy"]),
        ]);
        state.cfgUserName = uName.ok ? uName.stdout.trim() : "";
        state.cfgUserEmail = uEmail.ok ? uEmail.stdout.trim() : "";
        state.cfgProxy = proxy.ok ? proxy.stdout.trim() : "";
        if (state.isRepo && cwd) {
          const rem = await runGit(cwd, "remote", ["get-url", "origin"]);
          state.cfgRemoteUrl = rem.ok ? rem.stdout.trim() : "";
        } else {
          state.cfgRemoteUrl = "";
        }
      };

      const refresh = async () => {
        state.busy = true;
        draw();
        try {
          state.probe = await ctx.vcs.probe("git", state.customBin || null);
          if (!state.probe.available) {
            state.isRepo = false;
            state.files = [];
            state.branch = "";
            state.branches = [];
            return;
          }

          const cwd = getCwd();
          if (!cwd) {
            state.isRepo = false;
            state.files = [];
            state.branch = "";
            state.branches = [];
            return;
          }

          const br = await runGit(cwd, "rev-parse", ["--abbrev-ref", "HEAD"]);
          if (!br.ok) {
            // Could be freshly `git init`ed repo with no commits yet
            const top = await runGit(cwd, "rev-parse", ["--is-inside-work-tree"]);
            if (!top.ok || top.stdout.trim() !== "true") {
              state.isRepo = false;
              state.files = [];
              state.branch = "";
              state.branches = [];
              return;
            }
            state.isRepo = true;
            state.branch = "(main/unborn)";
          } else {
            state.isRepo = true;
            state.branch = br.stdout.trim();
          }

          const [st, brList] = await Promise.all([
            runGit(cwd, "status", ["--porcelain"]),
            runGit(cwd, "branch", ["--format=%(refname:short)"]),
          ]);
          state.branches = brList.ok
            ? brList.stdout
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean)
            : [];

          const list = [];
          for (const line of st.stdout.split("\n")) {
            if (line.length < 4) continue;
            const xy = line.slice(0, 2);
            const path = line.slice(3).trim();
            list.push({
              xy,
              path,
              staged: xy[0] !== " " && xy[0] !== "?",
            });
          }
          state.files = list;
          if (state.selectedPath && !list.some((f) => f.path === state.selectedPath)) {
            state.selectedPath = null;
            state.diffText = "";
          }
          if (!state.selectedPath && list.length > 0 && state.view === "diff") {
            await loadFileDiff(list[0].path, list[0].staged, false);
          }
          if (state.view === "config") {
            await loadGitConfigValues();
          }
        } catch (err) {
          ctx.ui.notify(String(err));
        } finally {
          state.busy = false;
          draw();
        }
      };

      const loadFileDiff = async (path, staged, rerender = true) => {
        const cwd = getCwd();
        if (!cwd || !state.isRepo) return;
        state.selectedPath = path;
        state.view = "diff";
        const args = staged ? ["--cached", "--", path] : ["--", path];
        const res = await runGit(cwd, "diff", args);
        state.diffText =
          res.stdout.trim() ||
          (ctx.isZh
            ? "（新文件或无文本差异，可直接暂存提交）"
            : "(Untracked file or no textual diff)");
        if (rerender) draw();
      };

      const loadLog = async () => {
        const cwd = getCwd();
        if (!cwd || !state.isRepo) return;
        state.view = "log";
        const res = await runGit(cwd, "log", [
          "-n",
          "30",
          "--pretty=format:%h  %ad  %an  %s",
          "--date=short",
        ]);
        state.logText = res.ok
          ? res.stdout || (ctx.isZh ? "（暂无提交记录）" : "(No commits yet)")
          : res.stderr;
        draw();
      };

      const renderConfigView = () => {
        const cliOk = Boolean(state.probe?.available);
        return `
          <div class="np-vcs-panel-wrap">
            <div class="np-vcs-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
                <h3 style="margin:0">${ctx.isZh ? "Git 环境与路径配置" : "Git CLI Environment"}</h3>
                <span class="${cliOk ? "np-vcs-pill-ok" : "np-vcs-pill-warn"}">
                  ${cliOk ? esc(state.probe.version || "Git Ready") : ctx.isZh ? "未检测到 Git" : "Git Not Found"}
                </span>
              </div>
              <p>${
                cliOk
                  ? (ctx.isZh ? "当前使用的可执行文件：" : "Active binary: ") + esc(state.probe.resolvedPath || "git")
                  : ctx.isZh
                  ? "未在常见系统目录中找到 git，可手动指定已有 git 程序路径，或按下方命令安装。"
                  : "Git CLI was not found automatically. Specify a custom path or install Git below."
              }</p>
              <div class="np-vcs-field">
                <label>${ctx.isZh ? "自定义 git 可执行文件路径（留空则自动探测）" : "Custom git executable path (optional)"}</label>
                <div class="np-vcs-input-row">
                  <input class="np-vcs-input" id="np-git-bin" value="${esc(state.customBin)}" placeholder="/usr/bin/git  /  /opt/homebrew/bin/git" />
                  <button class="np-vcs-btn" data-act="pick-git-bin">${ctx.isZh ? "浏览..." : "Browse..."}</button>
                  <button class="np-vcs-btn primary" data-act="save-git-bin">${ctx.isZh ? "保存并检测" : "Save & Detect"}</button>
                </div>
              </div>
              ${
                !cliOk && state.probe?.installCmd
                  ? `<div class="np-vcs-codebox">
                      <span>${esc(state.probe.installCmd)}</span>
                      <button class="np-vcs-btn" data-act="copy-install">${ctx.isZh ? "复制命令" : "Copy"}</button>
                    </div>`
                  : ""
              }
            </div>

            ${
              cliOk
                ? `<div class="np-vcs-card">
                    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
                      <h3 style="margin:0">${ctx.isZh ? "身份、远程与代理配置" : "Identity, Remote & Proxy"}</h3>
                      <div style="display:flex;gap:4px">
                        <button class="np-vcs-btn ${state.cfgScope === "local" ? "primary" : ""}" data-scope="local" ${state.isRepo ? "" : "disabled"}>${ctx.isZh ? "当前仓库 (--local)" : "Local Repo"}</button>
                        <button class="np-vcs-btn ${state.cfgScope === "global" || !state.isRepo ? "primary" : ""}" data-scope="global">${ctx.isZh ? "全局 (--global)" : "Global"}</button>
                      </div>
                    </div>
                    <div class="np-vcs-field">
                      <label>user.name（${ctx.isZh ? "提交者姓名" : "Author Name"}）</label>
                      <input class="np-vcs-input" id="np-git-uname" value="${esc(state.cfgUserName)}" placeholder="Your Name" />
                    </div>
                    <div class="np-vcs-field">
                      <label>user.email（${ctx.isZh ? "提交者邮箱" : "Author Email"}）</label>
                      <input class="np-vcs-input" id="np-git-uemail" value="${esc(state.cfgUserEmail)}" placeholder="you@example.com" />
                    </div>
                    ${
                      state.isRepo
                        ? `<div class="np-vcs-field">
                            <label>remote origin URL（${ctx.isZh ? "远程仓库地址" : "Origin URL"}）</label>
                            <input class="np-vcs-input" id="np-git-remote" value="${esc(state.cfgRemoteUrl)}" placeholder="https://github.com/user/repo.git 或 git@github.com:user/repo.git" />
                          </div>`
                        : ""
                    }
                    <div class="np-vcs-field">
                      <label>http.proxy（${ctx.isZh ? "代理地址，留空则清除" : "HTTP Proxy, leave blank to unset"}）</label>
                      <input class="np-vcs-input" id="np-git-proxy" value="${esc(state.cfgProxy)}" placeholder="http://127.0.0.1:7890" />
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
                      <button class="np-vcs-btn" data-act="close-config">${ctx.isZh ? "返回" : "Back"}</button>
                      <button class="np-vcs-btn primary" data-act="save-git-cfg">${ctx.isZh ? "保存配置" : "Save Config"}</button>
                    </div>
                  </div>`
                : ""
            }
          </div>
        `;
      };

      const renderNotRepoView = (cwd) => `
        <div class="np-vcs-panel-wrap">
          <div class="np-vcs-card">
            <h3>${ctx.isZh ? "当前目录尚未关联 Git 仓库" : "Not a Git Repository"}</h3>
            <p>${
              cwd
                ? (ctx.isZh ? "当前目录：" : "Current folder: ") + `<code>${esc(cwd)}</code>`
                : ctx.isZh
                ? "尚未选择项目目录，请选择一个本地 Git 仓库，或直接克隆远程仓库。"
                : "No folder selected yet."
            }</p>
            <div style="display:flex;flex-wrap:wrap;gap:8px">
              <button class="np-vcs-btn primary" data-act="pick-repo">${ctx.isZh ? "选择本地 Git 仓库目录" : "Open Local Repo"}</button>
              ${cwd ? `<button class="np-vcs-btn" data-act="git-init">${ctx.isZh ? "在此目录初始化 Git (git init)" : "Initialize Git Here"}</button>` : ""}
              <button class="np-vcs-btn" data-act="open-config">${ctx.isZh ? "⚙ Git 配置" : "⚙ Git Config"}</button>
            </div>
          </div>

          <div class="np-vcs-card">
            <h3>${ctx.isZh ? "克隆远程仓库 (git clone)" : "Clone Remote Repository"}</h3>
            <div class="np-vcs-field">
              <label>${ctx.isZh ? "远程仓库地址（HTTPS / SSH）" : "Repository URL"}</label>
              <input class="np-vcs-input" id="np-git-clone-url" value="${esc(state.cloneUrl)}" placeholder="https://github.com/owner/repo.git" />
            </div>
            <div class="np-vcs-field">
              <label>${ctx.isZh ? "克隆到本地父目录" : "Clone into Folder"}</label>
              <div class="np-vcs-input-row">
                <input class="np-vcs-input" id="np-git-clone-dir" value="${esc(state.cloneTargetDir || cwd)}" placeholder="/path/to/workspace" />
                <button class="np-vcs-btn" data-act="pick-clone-dir">${ctx.isZh ? "选择目录..." : "Browse..."}</button>
              </div>
            </div>
            <button class="np-vcs-btn primary" data-act="run-clone" ${state.busy ? "disabled" : ""}>${state.busy ? (ctx.isZh ? "正在克隆..." : "Cloning...") : ctx.isZh ? "开始克隆" : "Clone"}</button>
          </div>
        </div>
      `;

      const draw = () => {
        const cwd = getCwd();
        const cliOk = Boolean(state.probe?.available);
        const repoReady = cliOk && state.isRepo;

        const branchSelect =
          repoReady && state.branches.length > 0
            ? `<select class="np-vcs-select" id="np-git-branch-sel" title="${ctx.isZh ? "切换分支" : "Switch Branch"}">
                ${state.branches
                  .map(
                    (b) =>
                      `<option value="${esc(b)}" ${b === state.branch ? "selected" : ""}>⎇ ${esc(b)}</option>`
                  )
                  .join("")}
              </select>`
            : state.branch
            ? `<span class="np-vcs-flag A">⎇ ${esc(state.branch)}</span>`
            : "";

        let bodyHtml = "";
        if (!cliOk || state.view === "config") {
          bodyHtml = renderConfigView();
        } else if (!state.isRepo) {
          bodyHtml = renderNotRepoView(cwd);
        } else {
          const fileRows = state.files
            .map((f, idx) => {
              const flagChar = f.xy.includes("?") ? "U" : f.xy.trim()[0] || "M";
              return `<div class="np-vcs-row ${state.selectedPath === f.path ? "active" : ""}" data-fidx="${idx}">
                <div style="display:flex;align-items:center;gap:6px;min-width:0">
                  <span class="np-vcs-flag ${flagChar}">${esc(f.xy.trim() || "M")}</span>
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(f.path)}">${esc(f.path)}</span>
                </div>
                <div style="display:flex;gap:3px;flex-shrink:0">
                  <button class="np-vcs-btn" data-stage="${idx}" title="${f.staged ? "Unstage" : "Stage"}">${f.staged ? "−" : "+"}</button>
                  <button class="np-vcs-btn" data-discard="${idx}" title="${ctx.isZh ? "还原" : "Discard"}">↺</button>
                </div>
              </div>`;
            })
            .join("");

          bodyHtml = `
            <div class="np-vcs-main">
              <div class="np-vcs-left">
                <div class="np-vcs-list">
                  ${
                    state.files.length === 0
                      ? `<div style="padding:20px;text-align:center;color:var(--text-muted)">${ctx.isZh ? "工作区干净，暂无改动" : "Working tree clean"}</div>`
                      : fileRows
                  }
                </div>
                <div class="np-vcs-commit">
                  <textarea id="np-git-msg" placeholder="${ctx.isZh ? "输入提交说明（Commit Message）..." : "Commit message..."}">${esc(state.commitMsg)}</textarea>
                  <button class="np-vcs-btn primary" data-act="commit">${ctx.isZh ? "提交 (git commit)" : "Commit"}</button>
                </div>
              </div>
              <div class="np-vcs-right">
                ${
                  state.view === "log"
                    ? esc(state.logText)
                    : state.selectedPath
                    ? `<div style="margin-bottom:8px;font-weight:600;color:var(--text-secondary)">${esc(state.selectedPath)}</div>` +
                      formatUnifiedDiff(state.diffText)
                    : `<div style="color:var(--text-muted)">${ctx.isZh ? "点击左侧变更文件查看差异" : "Select a changed file to preview diff"}</div>`
                }
              </div>
            </div>
          `;
        }

        container.innerHTML = `
          <div class="np-vcs-root">
            <div class="np-vcs-bar">
              <div style="display:flex;align-items:center;gap:8px;min-width:0">
                <strong>Git</strong>
                ${branchSelect}
                <span style="color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:340px" title="${esc(cwd)}">${esc(cwd || (ctx.isZh ? "未选择目录" : "No folder"))}</span>
                <button class="np-vcs-btn" data-act="pick-repo">${ctx.isZh ? "切换目录" : "Folder"}</button>
              </div>
              <div style="display:flex;gap:6px;flex-shrink:0">
                <button class="np-vcs-btn ${state.view === "config" ? "primary" : ""}" data-act="open-config">⚙ ${ctx.isZh ? "配置" : "Config"}</button>
                <button class="np-vcs-btn" data-act="refresh">${ctx.isZh ? "刷新" : "Refresh"}</button>
                <button class="np-vcs-btn" data-act="stage-all" ${repoReady ? "" : "disabled"}>${ctx.isZh ? "全部暂存" : "Stage All"}</button>
                <button class="np-vcs-btn" data-act="log" ${repoReady ? "" : "disabled"}>${ctx.isZh ? "日志" : "Log"}</button>
                <button class="np-vcs-btn" data-act="pull" ${repoReady ? "" : "disabled"}>Pull</button>
                <button class="np-vcs-btn" data-act="push" ${repoReady ? "" : "disabled"}>Push</button>
              </div>
            </div>
            ${bodyHtml}
          </div>
        `;

        // Top bar bindings
        container.querySelector('[data-act="refresh"]')?.addEventListener("click", refresh);
        container.querySelectorAll('[data-act="pick-repo"]').forEach((btn) =>
          btn.addEventListener("click", async () => {
            const dir = await ctx.workspace.pickFolder(ctx.isZh ? "选择本地 Git 仓库目录" : "Select Git Repository");
            if (!dir) return;
            state.customCwd = dir;
            saveLocalPrefs();
            ctx.workspace.openFolder?.(dir);
            state.view = "diff";
            await refresh();
          })
        );
        container.querySelectorAll('[data-act="open-config"]').forEach((btn) =>
          btn.addEventListener("click", async () => {
            if (state.view === "config") {
              state.view = "diff";
              draw();
              return;
            }
            state.view = "config";
            if (!state.isRepo) state.cfgScope = "global";
            await loadGitConfigValues();
            draw();
          })
        );
        container.querySelector('[data-act="close-config"]')?.addEventListener("click", () => {
          state.view = "diff";
          draw();
        });

        // Branch switcher
        const brSel = container.querySelector("#np-git-branch-sel");
        brSel?.addEventListener("change", async () => {
          const target = brSel.value;
          if (!target || target === state.branch || !cwd) return;
          const res = await runGit(cwd, "checkout", [target]);
          ctx.ui.notify(res.ok ? (ctx.isZh ? `已切换分支到 ${target}` : `Switched to ${target}`) : res.stderr);
          refresh();
        });

        // Repo init & clone
        container.querySelector('[data-act="git-init"]')?.addEventListener("click", async () => {
          if (!cwd) return;
          const res = await runGit(cwd, "init", []);
          ctx.ui.notify(res.ok ? (ctx.isZh ? "已初始化 Git 仓库" : "Git initialized") : res.stderr);
          refresh();
        });
        const cloneUrlEl = container.querySelector("#np-git-clone-url");
        cloneUrlEl?.addEventListener("input", () => {
          state.cloneUrl = cloneUrlEl.value;
        });
        const cloneDirEl = container.querySelector("#np-git-clone-dir");
        cloneDirEl?.addEventListener("input", () => {
          state.cloneTargetDir = cloneDirEl.value;
        });
        container.querySelector('[data-act="pick-clone-dir"]')?.addEventListener("click", async () => {
          const dir = await ctx.workspace.pickFolder(ctx.isZh ? "选择克隆存放目录" : "Select Clone Folder");
          if (!dir) return;
          state.cloneTargetDir = dir;
          draw();
        });
        container.querySelector('[data-act="run-clone"]')?.addEventListener("click", async () => {
          const url = state.cloneUrl.trim();
          const parentDir = (state.cloneTargetDir || cwd || "").trim();
          if (!url || !parentDir) {
            ctx.ui.notify(ctx.isZh ? "请填写远程仓库地址并选择存放目录" : "Enter repo URL and folder");
            return;
          }
          state.busy = true;
          draw();
          const res = await runGit(parentDir, "clone", [url]);
          state.busy = false;
          if (res.ok) {
            const repoName = url.replace(/\/+$/, "").split(/[/:]/).pop()?.replace(/\.git$/i, "") || "";
            const sep = parentDir.includes("\\") ? "\\" : "/";
            const clonedPath = repoName ? `${parentDir}${sep}${repoName}` : parentDir;
            state.customCwd = clonedPath;
            saveLocalPrefs();
            ctx.workspace.openFolder?.(clonedPath);
            ctx.ui.notify(ctx.isZh ? `克隆成功：${repoName}` : "Cloned successfully");
            await refresh();
          } else {
            ctx.ui.notify(res.stderr || res.stdout || "Clone failed");
            draw();
          }
        });

        // Config actions
        const binInput = container.querySelector("#np-git-bin");
        binInput?.addEventListener("input", () => {
          state.customBin = binInput.value;
        });
        container.querySelector('[data-act="pick-git-bin"]')?.addEventListener("click", async () => {
          const p = await ctx.workspace.pickFile(ctx.isZh ? "选择 git 可执行文件" : "Pick git binary");
          if (!p) return;
          state.customBin = p;
          saveLocalPrefs();
          await refresh();
        });
        container.querySelector('[data-act="save-git-bin"]')?.addEventListener("click", async () => {
          saveLocalPrefs();
          await refresh();
          ctx.ui.notify(
            state.probe?.available
              ? ctx.isZh
                ? `已检测到 ${state.probe.version || "Git"}`
                : "Git detected"
              : ctx.isZh
              ? "仍未检测到可用 Git，请检查路径"
              : "Git still not found"
          );
        });
        container.querySelector('[data-act="copy-install"]')?.addEventListener("click", () => {
          if (state.probe?.installCmd) {
            navigator.clipboard?.writeText(state.probe.installCmd);
            ctx.ui.notify(ctx.isZh ? "已复制安装命令" : "Copied");
          }
        });

        container.querySelectorAll("[data-scope]").forEach((btn) =>
          btn.addEventListener("click", async () => {
            state.cfgScope = btn.getAttribute("data-scope");
            await loadGitConfigValues();
            draw();
          })
        );
        container.querySelector('[data-act="save-git-cfg"]')?.addEventListener("click", async () => {
          const nameVal = (container.querySelector("#np-git-uname")?.value || "").trim();
          const emailVal = (container.querySelector("#np-git-uemail")?.value || "").trim();
          const proxyVal = (container.querySelector("#np-git-proxy")?.value || "").trim();
          const remoteVal = (container.querySelector("#np-git-remote")?.value || "").trim();
          const scopeFlag = state.cfgScope === "global" || !state.isRepo ? "--global" : "--local";

          if (nameVal) await runGit(cwd, "config", [scopeFlag, "user.name", nameVal]);
          if (emailVal) await runGit(cwd, "config", [scopeFlag, "user.email", emailVal]);
          if (proxyVal) {
            await runGit(cwd, "config", [scopeFlag, "http.proxy", proxyVal]);
          } else {
            await runGit(cwd, "config", [scopeFlag, "--unset", "http.proxy"]);
          }
          if (state.isRepo && remoteVal) {
            const setRes = await runGit(cwd, "remote", ["set-url", "origin", remoteVal]);
            if (!setRes.ok) {
              await runGit(cwd, "remote", ["add", "origin", remoteVal]);
            }
          }
          await loadGitConfigValues();
          ctx.ui.notify(ctx.isZh ? "Git 配置已保存" : "Git config saved");
          draw();
        });

        // Repo operations
        container.querySelector('[data-act="log"]')?.addEventListener("click", loadLog);
        container.querySelector('[data-act="stage-all"]')?.addEventListener("click", async () => {
          if (!cwd || !repoReady) return;
          const res = await runGit(cwd, "add", ["-A"]);
          ctx.ui.notify(res.ok ? (ctx.isZh ? "已全部暂存" : "Staged all") : res.stderr);
          refresh();
        });
        container.querySelector('[data-act="pull"]')?.addEventListener("click", async () => {
          if (!cwd || !repoReady) return;
          const res = await runGit(cwd, "pull", []);
          ctx.ui.notify(res.ok ? res.stdout.trim() || "Pull OK" : res.stderr);
          refresh();
        });
        container.querySelector('[data-act="push"]')?.addEventListener("click", async () => {
          if (!cwd || !repoReady) return;
          const res = await runGit(cwd, "push", []);
          ctx.ui.notify(res.ok ? (ctx.isZh ? "推送成功" : "Push OK") : res.stderr);
          refresh();
        });

        const msgEl = container.querySelector("#np-git-msg");
        msgEl?.addEventListener("input", () => {
          state.commitMsg = msgEl.value;
        });
        container.querySelector('[data-act="commit"]')?.addEventListener("click", async () => {
          if (!cwd || !repoReady) return;
          const msg = state.commitMsg.trim();
          if (!msg) {
            ctx.ui.notify(ctx.isZh ? "请先填写提交说明" : "Enter a commit message");
            return;
          }
          const res = await runGit(cwd, "commit", ["-m", msg]);
          if (res.ok) {
            state.commitMsg = "";
            ctx.ui.notify(ctx.isZh ? "提交成功" : "Committed");
            refresh();
          } else {
            ctx.ui.notify(res.stderr || res.stdout);
          }
        });

        container.querySelectorAll("[data-fidx]").forEach((row) =>
          row.addEventListener("click", (e) => {
            if (e.target.closest("button")) return;
            const f = state.files[Number(row.getAttribute("data-fidx"))];
            if (f) loadFileDiff(f.path, f.staged);
          })
        );
        container.querySelectorAll("[data-stage]").forEach((btn) =>
          btn.addEventListener("click", async () => {
            const f = state.files[Number(btn.getAttribute("data-stage"))];
            if (!f || !cwd) return;
            const res = f.staged
              ? await runGit(cwd, "reset", ["HEAD", "--", f.path])
              : await runGit(cwd, "add", ["--", f.path]);
            if (!res.ok) ctx.ui.notify(res.stderr);
            refresh();
          })
        );
        container.querySelectorAll("[data-discard]").forEach((btn) =>
          btn.addEventListener("click", async () => {
            const f = state.files[Number(btn.getAttribute("data-discard"))];
            if (!f || !cwd) return;
            const res = await runGit(cwd, "restore", ["--", f.path]);
            ctx.ui.notify(res.ok ? (ctx.isZh ? `已还原 ${f.path}` : `Restored ${f.path}`) : res.stderr);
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
