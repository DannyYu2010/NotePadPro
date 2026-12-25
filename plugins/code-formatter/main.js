// JSON / SQL / XML Formatter v1.0.0 — Ultra-lightweight official plugin

const FORMATTABLE = new Set(["json", "jsonc", "sql", "xml", "svg"]);

function formatJson(raw, indent = 2) {
  try {
    return { ok: true, output: JSON.stringify(JSON.parse(raw), null, indent) + "\n" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function minifyJson(raw) {
  try {
    return { ok: true, output: JSON.stringify(JSON.parse(raw)) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// Smart SQL formatter: preserves `--` & `/* */` comments, formats CREATE TABLE (...) columns on separate indented lines,
// and neatly breaks SELECT / FROM / JOIN / WHERE / GROUP BY / ORDER BY / VALUES clauses.
const SQL_KEYWORDS = new Set([
  "SELECT", "DISTINCT", "FROM", "WHERE", "JOIN", "INNER", "LEFT", "RIGHT", "FULL", "OUTER", "CROSS",
  "ON", "AND", "OR", "NOT", "IN", "IS", "NULL", "AS", "GROUP", "BY", "HAVING", "ORDER", "ASC", "DESC",
  "LIMIT", "OFFSET", "UNION", "ALL", "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE", "CREATE",
  "TABLE", "IF", "EXISTS", "DATABASE", "USE", "ALTER", "DROP", "PRIMARY", "KEY", "UNIQUE", "INDEX",
  "FOREIGN", "REFERENCES", "DEFAULT", "COMMENT", "AUTO_INCREMENT", "ENGINE", "CHARSET", "COLLATE",
  "CASE", "WHEN", "THEN", "ELSE", "END", "BETWEEN", "LIKE", "UNSIGNED",
]);

const CLAUSE_BREAKS = new Set([
  "FROM", "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "OFFSET", "UNION", "SET", "VALUES",
  "LEFT", "RIGHT", "INNER", "FULL", "CROSS", "JOIN",
]);

function tokenizeSql(sql) {
  const tokens = [];
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const ch = sql[i];
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && sql[i + 1] === "\n") i++;
      tokens.push({ type: "nl", value: "\n" });
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      while (i < n && sql[i] !== "\n" && sql[i] !== "\r" && /\s/.test(sql[i])) i++;
      tokens.push({ type: "ws", value: " " });
      continue;
    }
    // Line comment --
    if (ch === "-" && sql[i + 1] === "-") {
      let j = i + 2;
      while (j < n && sql[j] !== "\n" && sql[j] !== "\r") j++;
      tokens.push({ type: "comment", value: sql.slice(i, j).trimEnd() });
      i = j;
      continue;
    }
    // Block comment /* ... */
    if (ch === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      const j = end === -1 ? n : end + 2;
      tokens.push({ type: "bcomment", value: sql.slice(i, j) });
      i = j;
      continue;
    }
    // Strings or quoted identifiers
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      let j = i + 1;
      while (j < n) {
        if (sql[j] === "\\" && q !== "`") {
          j += 2;
          continue;
        }
        if (sql[j] === q) {
          if (sql[j + 1] === q) {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      tokens.push({ type: "str", value: sql.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === "(" || ch === ")" || ch === "," || ch === ";") {
      tokens.push({ type: "punct", value: ch });
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(sql[j])) j++;
      const raw = sql.slice(i, j);
      const up = raw.toUpperCase();
      tokens.push({ type: SQL_KEYWORDS.has(up) ? "kw" : "word", value: SQL_KEYWORDS.has(up) ? up : raw });
      i = j;
      continue;
    }
    let j = i + 1;
    while (j < n && !/[\s(),;'"`-]/.test(sql[j])) j++;
    tokens.push({ type: "other", value: sql.slice(i, j) });
    i = j;
  }
  return tokens;
}

function formatSql(raw) {
  const tokens = tokenizeSql(raw);
  const out = [];
  let line = "";
  let depth = 0;
  let inCreateTable = false;
  let createParenDepth = -1;
  let prevSignificant = "";

  const flushLine = (trimOnly = false) => {
    const trimmed = line.trimEnd();
    if (trimmed.length > 0 || !trimOnly) {
      out.push(trimmed);
    }
    line = "";
  };

  const ensureIndent = (lvl) => {
    if (line.length === 0) line = "  ".repeat(Math.max(0, lvl));
  };

  const pushSpace = () => {
    if (line.length > 0 && !line.endsWith(" ") && !line.endsWith("(")) {
      line += " ";
    }
  };

  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx];

    if (tok.type === "ws") continue;

    if (tok.type === "nl") {
      // Preserve intentional blank lines between statements / comment sections
      if (line.trim() === "" && out.length > 0 && out[out.length - 1] !== "") {
        out.push("");
      }
      continue;
    }

    if (tok.type === "comment" || tok.type === "bcomment") {
      if (line.trim().length > 0) flushLine(true);
      ensureIndent(depth);
      line += tok.value;
      flushLine(true);
      continue;
    }

    if (tok.type === "punct" && tok.value === ";") {
      line = line.trimEnd() + ";";
      flushLine(true);
      depth = 0;
      inCreateTable = false;
      createParenDepth = -1;
      prevSignificant = ";";
      continue;
    }

    if (tok.type === "kw" && tok.value === "CREATE") {
      if (line.trim().length > 0) flushLine(true);
      inCreateTable = true;
      createParenDepth = -1;
    }

    if (tok.type === "punct" && tok.value === "(") {
      if (inCreateTable && createParenDepth === -1) {
        // Opening column list of CREATE TABLE
        pushSpace();
        line += "(";
        flushLine(true);
        depth += 1;
        createParenDepth = depth;
        prevSignificant = "(";
        continue;
      }
      if (prevSignificant && !["(", ",", "SELECT", "VALUES", "IN"].includes(prevSignificant)) {
        // Function call or type precision like VARCHAR(64) — attach directly
      } else {
        pushSpace();
      }
      line += "(";
      depth += 1;
      prevSignificant = "(";
      continue;
    }

    if (tok.type === "punct" && tok.value === ")") {
      if (inCreateTable && depth === createParenDepth) {
        if (line.trim().length > 0) flushLine(true);
        depth = Math.max(0, depth - 1);
        ensureIndent(depth);
        line += ")";
        inCreateTable = false;
        createParenDepth = -1;
        prevSignificant = ")";
        continue;
      }
      depth = Math.max(0, depth - 1);
      line = line.trimEnd() + ")";
      prevSignificant = ")";
      continue;
    }

    if (tok.type === "punct" && tok.value === ",") {
      line = line.trimEnd() + ",";
      if (inCreateTable && depth === createParenDepth) {
        flushLine(true);
      } else {
        line += " ";
      }
      prevSignificant = ",";
      continue;
    }

    if (
      tok.type === "kw" &&
      depth === 0 &&
      CLAUSE_BREAKS.has(tok.value) &&
      !(tok.value === "JOIN" && ["LEFT", "RIGHT", "INNER", "FULL", "CROSS", "OUTER"].includes(prevSignificant)) &&
      !(tok.value === "SET" && prevSignificant === "CHARACTER")
    ) {
      if (line.trim().length > 0) flushLine(true);
      ensureIndent(0);
      line += tok.value;
      prevSignificant = tok.value;
      continue;
    }

    if (tok.type === "kw" && depth === 0 && (tok.value === "AND" || tok.value === "OR")) {
      if (line.trim().length > 0) flushLine(true);
      ensureIndent(1);
      line += tok.value;
      prevSignificant = tok.value;
      continue;
    }

    ensureIndent(depth);
    pushSpace();
    line += tok.value;
    prevSignificant = tok.value;
  }

  if (line.trim().length > 0) flushLine(true);
  // Collapse >2 consecutive blank lines
  const cleaned = [];
  for (const l of out) {
    if (l === "" && cleaned[cleaned.length - 1] === "") continue;
    cleaned.push(l);
  }
  return { ok: true, output: cleaned.join("\n").trim() + "\n" };
}

function formatXml(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, output: "" };
  const normalized = trimmed.replace(/>\s+</g, "><");
  const parts = normalized.split(/(<[^>]+>)/g).filter((p) => p.length > 0);
  const lines = [];
  let indent = 0;

  for (let i = 0; i < parts.length; i++) {
    const token = parts[i];
    if (!token.startsWith("<")) {
      const txt = token.trim();
      if (txt) lines.push("  ".repeat(indent) + txt);
      continue;
    }
    if (/^<\//.test(token)) {
      indent = Math.max(0, indent - 1);
      lines.push("  ".repeat(indent) + token);
    } else if (/^<\?|^<!|\/>$/.test(token)) {
      lines.push("  ".repeat(indent) + token);
    } else {
      const nextText = parts[i + 1];
      const nextClose = parts[i + 2];
      if (
        nextText &&
        !nextText.startsWith("<") &&
        nextClose &&
        /^<\//.test(nextClose) &&
        nextText.trim().length <= 80 &&
        !nextText.includes("\n")
      ) {
        lines.push("  ".repeat(indent) + token + nextText.trim() + nextClose);
        i += 2;
      } else {
        lines.push("  ".repeat(indent) + token);
        indent += 1;
      }
    }
  }
  return { ok: true, output: lines.join("\n") + "\n" };
}

function formatByExt(raw, ext) {
  const low = (ext || "").toLowerCase();
  if (low === "json" || low === "jsonc") return formatJson(raw);
  if (low === "sql") return formatSql(raw);
  if (low === "xml" || low === "svg") return formatXml(raw);
  // Auto-detect JSON when plain text
  const t = raw.trim();
  if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
    return formatJson(raw);
  }
  return { ok: false, error: "仅支持 JSON / SQL / XML 格式文档" };
}

let shortcutHandler = null;

export function activate(ctx) {
  const formatActive = () => {
    const tab = ctx.editor.getActiveTab();
    if (!tab) {
      ctx.ui.notify(ctx.isZh ? "请先打开一个 JSON / SQL / XML 文档" : "Open a JSON/SQL/XML file first");
      return;
    }
    const res = formatByExt(ctx.editor.getContent(), tab.ext);
    if (!res.ok || res.output === undefined) {
      ctx.ui.notify(ctx.isZh ? `格式化失败: ${res.error}` : `Format error: ${res.error}`);
      return;
    }
    ctx.editor.setContent(res.output);
    ctx.ui.notify(
      ctx.isZh
        ? `${(tab.ext || "文本").toUpperCase()} 已格式化（可按 ⌘/Ctrl+Z 撤销）`
        : "Formatted (Cmd/Ctrl+Z to undo)"
    );
  };

  const minifyActiveJson = () => {
    const res = minifyJson(ctx.editor.getContent());
    if (!res.ok || res.output === undefined) {
      ctx.ui.notify(ctx.isZh ? `JSON 校验失败: ${res.error}` : `Invalid JSON: ${res.error}`);
      return;
    }
    ctx.editor.setContent(res.output);
    ctx.ui.notify(ctx.isZh ? "已压缩为单行 JSON（可按 ⌘/Ctrl+Z 撤销）" : "Minified JSON");
  };

  const formatTargetFile = async (target, minify = false) => {
    if (target.scope === "editor" || target.scope === "tab") {
      if (minify) minifyActiveJson();
      else formatActive();
      return;
    }
    if (target.path) {
      await ctx.editor.openFile(target.path);
      setTimeout(() => {
        if (minify) minifyActiveJson();
        else formatActive();
      }, 60);
    }
  };

  ctx.ui.registerToolbarAction({
    id: "format-code",
    label: ctx.isZh ? "格式化 JSON / SQL / XML (⇧⌥F)" : "Format JSON / SQL / XML",
    icon: "format",
    onClick: formatActive,
  });

  ctx.ui.registerContextMenuAction({
    id: "ctx-format",
    label: ctx.isZh ? "格式化 JSON / SQL / XML" : "Format JSON / SQL / XML",
    icon: "format",
    scopes: ["editor", "sidebar-file", "tab"],
    extensions: ["json", "jsonc", "sql", "xml", "svg"],
    onClick: (target) => formatTargetFile(target, false),
  });

  ctx.ui.registerContextMenuAction({
    id: "ctx-minify-json",
    label: ctx.isZh ? "压缩 JSON（单行）" : "Minify JSON",
    icon: "format",
    scopes: ["editor", "sidebar-file", "tab"],
    extensions: ["json", "jsonc"],
    onClick: (target) => formatTargetFile(target, true),
  });

  shortcutHandler = (e) => {
    if (e.shiftKey && e.altKey && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === "f") {
      const tab = ctx.editor.getActiveTab();
      if (tab && FORMATTABLE.has((tab.ext || "").toLowerCase())) {
        e.preventDefault();
        formatActive();
      }
    }
  };
  window.addEventListener("keydown", shortcutHandler);
}

export function deactivate() {
  if (shortcutHandler) {
    window.removeEventListener("keydown", shortcutHandler);
    shortcutHandler = null;
  }
}
