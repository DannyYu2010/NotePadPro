// NotePadPro Official Plugin: Vim Mode (MIT License)
// Ultra-lightweight Vim keybindings controller & cheat-sheet panel.

let lastCtx = null;

const STORAGE_KEY = "vim_config_v2";

const VIM_CHEATSHEET_ZH = [
  { keys: "i / a / o", desc: "光标前 / 后 / 下行进入插入模式" },
  { keys: "Esc / jk", desc: "返回普通模式 (Normal)" },
  { keys: "h j k l", desc: "左 / 下 / 上 / 右移动光标" },
  { keys: "w / b / 0 / $", desc: "按词跳动 / 行首 / 行尾" },
  { keys: "gg / G / :行号", desc: "文档首行 / 末行 / 跳转指定行" },
  { keys: "dd / yy / p", desc: "剪切整行 / 复制整行 / 粘贴" },
  { keys: 'ciw / di"', desc: "快速修改单词 / 删除引号内文本" },
  { keys: "v / V / Ctrl+v", desc: "字符 / 整行 / 矩形块可视选择" },
  { keys: "u / Ctrl+r", desc: "撤销 / 重做" },
  { keys: "/关键词 + n/N", desc: "搜索文本并切换下/上一个" },
  { keys: ":w / :q / :wq", desc: "保存文件 / 关闭标签 / 保存并关闭" },
  { keys: ":%s/旧/新/g", desc: "全文正则批量替换" },
];

const VIM_CHEATSHEET_EN = [
  { keys: "i / a / o", desc: "Insert before / after / new line below" },
  { keys: "Esc / jk", desc: "Return to Normal mode" },
  { keys: "h j k l", desc: "Move cursor Left / Down / Up / Right" },
  { keys: "w / b / 0 / $", desc: "Next/prev word, line start / end" },
  { keys: "gg / G / :N", desc: "Top / bottom / jump to line N" },
  { keys: "dd / yy / p", desc: "Cut line / yank line / paste" },
  { keys: 'ciw / di"', desc: "Change word / delete inside quotes" },
  { keys: "v / V / Ctrl+v", desc: "Char / Line / Visual Block select" },
  { keys: "u / Ctrl+r", desc: "Undo / Redo" },
  { keys: "/term + n/N", desc: "Search and jump next / previous" },
  { keys: ":w / :q / :wq", desc: "Save / close tab / save & close" },
  { keys: ":%s/old/new/g", desc: "Global regex search & replace" },
];

function loadConfig(ctx) {
  const saved = ctx.storage.get(STORAGE_KEY);
  if (saved && typeof saved === "object") {
    return {
      vimMode: saved.vimMode === true,
      vimRelativeNumbers: saved.vimRelativeNumbers !== false,
      vimJkEscape: saved.vimJkEscape !== false,
    };
  }
  return {
    vimMode: false,
    vimRelativeNumbers: true,
    vimJkEscape: true,
  };
}

function saveAndApply(ctx, cfg) {
  ctx.storage.set(STORAGE_KEY, cfg);
  ctx.editor.setVimConfig?.(cfg);
}

export function activate(ctx) {
  lastCtx = ctx;
  const initialCfg = loadConfig(ctx);
  saveAndApply(ctx, initialCfg);

  ctx.ui.registerPanel({
    id: "vim-mode:panel",
    title: ctx.isZh ? "Vim 编辑风格" : "Vim Mode",
    render(container) {
      let cfg = loadConfig(ctx);
      const sheet = ctx.isZh ? VIM_CHEATSHEET_ZH : VIM_CHEATSHEET_EN;

      const draw = () => {
        container.innerHTML = `
          <div class="np-vim-root">
            <div class="np-vim-wrap">
              <div class="np-vim-header">
                <div>
                  <h2>${ctx.isZh ? "Vim 键盘编辑风格" : "Vim Keybindings"}</h2>
                  <p>${
                    ctx.isZh
                      ? "支持 Normal / Insert / Visual / Visual Block 模式与常用 Ex 命令（:w / :q / :wq / :x），停用或卸载本插件后立即恢复普通编辑。"
                      : "Full Normal / Insert / Visual / Block modes and Ex commands (:w / :q / :wq / :x). Disabling or uninstalling immediately restores standard editing."
                  }</p>
                </div>
                <span class="np-vim-pill ${cfg.vimMode ? "on" : "off"}">
                  ${cfg.vimMode ? (ctx.isZh ? "已开启" : "Active") : (ctx.isZh ? "已关闭（默认）" : "Off (Default)")}
                </span>
              </div>

              <div class="np-vim-card">
                <label class="np-vim-row">
                  <div>
                    <div class="np-vim-title">${ctx.isZh ? "启用 Vim 键盘模式" : "Enable Vim Mode"}</div>
                    <div class="np-vim-sub">${
                      ctx.isZh
                        ? "在所有代码、纯文本与 Markdown 编辑器中启用 Vim 键位"
                        : "Enable Vim keybindings across all code, text, and Markdown editors"
                    }</div>
                  </div>
                  <input type="checkbox" data-k="vimMode" class="np-vim-switch" ${cfg.vimMode ? "checked" : ""} />
                </label>

                <label class="np-vim-row ${cfg.vimMode ? "" : "dim"}">
                  <div>
                    <div class="np-vim-title">${ctx.isZh ? "混合相对行号 (Hybrid Relative Numbers)" : "Hybrid Relative Line Numbers"}</div>
                    <div class="np-vim-sub">${
                      ctx.isZh
                        ? "当前行显示绝对行号，其余行显示相对行距，便于 5j / 3k 精准跳转"
                        : "Shows absolute number on current line and relative distances for 5j / 3k jumps"
                    }</div>
                  </div>
                  <input type="checkbox" data-k="vimRelativeNumbers" class="np-vim-switch" ${cfg.vimRelativeNumbers ? "checked" : ""} ${cfg.vimMode ? "" : "disabled"} />
                </label>

                <label class="np-vim-row ${cfg.vimMode ? "" : "dim"}">
                  <div>
                    <div class="np-vim-title">${ctx.isZh ? "连按 jk 退出插入模式" : "Map jk to Escape in Insert Mode"}</div>
                    <div class="np-vim-sub">${
                      ctx.isZh
                        ? "插入模式下快按 jk 等同于 Esc，快速回到普通模式"
                        : "Pressing jk quickly in Insert mode returns to Normal mode"
                    }</div>
                  </div>
                  <input type="checkbox" data-k="vimJkEscape" class="np-vim-switch" ${cfg.vimJkEscape ? "checked" : ""} ${cfg.vimMode ? "" : "disabled"} />
                </label>
              </div>

              <div class="np-vim-section-title">${ctx.isZh ? "Vim 常用指令速查" : "Vim Quick Reference"}</div>
              <div class="np-vim-grid">
                ${sheet
                  .map(
                    (item) => `
                  <div class="np-vim-item">
                    <code>${item.keys}</code>
                    <span>${item.desc}</span>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>
          </div>
        `;

        container.querySelectorAll("input[data-k]").forEach((el) => {
          el.addEventListener("change", (e) => {
            const k = e.target.getAttribute("data-k");
            const checked = Boolean(e.target.checked);
            cfg = { ...cfg, [k]: checked };
            saveAndApply(ctx, cfg);
            draw();
            if (k === "vimMode") {
              ctx.ui.notify(
                checked
                  ? ctx.isZh
                    ? "Vim 模式已开启"
                    : "Vim mode enabled"
                  : ctx.isZh
                  ? "Vim 模式已暂停"
                  : "Vim mode paused"
              );
            }
          });
        });
      };

      draw();
      return () => {};
    },
  });

  ctx.ui.registerToolbarAction({
    id: "open",
    label: ctx.isZh ? "Vim 编辑风格配置与速查" : "Vim Mode Settings & Reference",
    icon: "vim",
    onClick: () => ctx.ui.openPanel("vim-mode:panel"),
  });
}

export function deactivate() {
  if (lastCtx) {
    lastCtx.editor.setVimConfig?.({ vimMode: false });
    lastCtx = null;
  }
}
