use ignore::WalkBuilder;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolLocation {
    pub path: String,
    pub relative_path: String,
    pub file_name: String,
    pub line_number: usize,
    pub preview: String,
    /// "parameter" | "local" | "definition" | "declaration" | "type" | "macro" | "variable" | "enum" | "include" | "import" | "reference"
    pub kind: String,
    pub priority: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolInspectInfo {
    pub name: String,
    pub kind: String,
    pub type_name: String,
    pub size_info: Option<String>,
    pub declaration: String,
    pub path: String,
    pub relative_path: String,
    pub line_number: usize,
}

fn is_code_file(path: &Path) -> bool {
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    matches!(
        ext.as_str(),
        "c" | "h"
            | "cc"
            | "cpp"
            | "cxx"
            | "hpp"
            | "hh"
            | "hxx"
            | "py"
            | "rs"
            | "ts"
            | "tsx"
            | "js"
            | "jsx"
            | "mjs"
            | "cjs"
            | "go"
            | "java"
            | "cs"
            | "swift"
            | "kt"
            | "sh"
            | "sql"
    )
}

fn is_python_file(path: Option<&str>) -> bool {
    path.and_then(|p| Path::new(p).extension())
        .map(|e| e.to_string_lossy().eq_ignore_ascii_case("py"))
        .unwrap_or(false)
}

fn indent_width(line: &str) -> usize {
    let mut w = 0usize;
    for ch in line.chars() {
        match ch {
            ' ' => w += 1,
            '\t' => w += 4,
            _ => break,
        }
    }
    w
}

/// Extract `#include "foo.h"`, Python `import foo` / `from foo import bar`, and JS/TS imports.
/// Returns (imported_file_names, symbol_to_module_file_hints).
fn extract_import_context(content: &str) -> (HashSet<String>, HashMap<String, String>) {
    let mut file_hints = HashSet::new();
    let mut symbol_to_file = HashMap::new();

    let re_inc = Regex::new(r#"^\s*#\s*include\s*["<]([^">]+)[">]"#).ok();
    let re_py_from = Regex::new(r"^\s*from\s+\.*([A-Za-z0-9_\.]+)\s+import\s+(.+)").ok();
    let re_py_imp = Regex::new(r"^\s*import\s+([A-Za-z0-9_\.]+)(?:\s+as\s+([A-Za-z_]\w*))?").ok();
    let re_js_from = Regex::new(r#"from\s+["']([^"']+)["']"#).ok();

    for line in content.lines().take(260) {
        if let Some(c) = re_inc.as_ref().and_then(|r| r.captures(line)) {
            if let Some(m) = c.get(1) {
                let name = Path::new(m.as_str())
                    .file_name()
                    .map(|f| f.to_string_lossy().to_lowercase())
                    .unwrap_or_default();
                if !name.is_empty() {
                    file_hints.insert(name);
                }
            }
        } else if let Some(c) = re_py_from.as_ref().and_then(|r| r.captures(line)) {
            let mod_path = c.get(1).map(|m| m.as_str()).unwrap_or("");
            let imported = c.get(2).map(|m| m.as_str()).unwrap_or("");
            if let Some(last) = mod_path.split('.').last() {
                let py_file = format!("{}.py", last.to_lowercase());
                file_hints.insert(py_file.clone());
                for item in imported.split(',') {
                    let clean = item
                        .split('#')
                        .next()
                        .unwrap_or("")
                        .trim()
                        .trim_matches(|ch| ch == '(' || ch == ')');
                    let mut parts = clean.split_whitespace();
                    if let Some(orig) = parts.next() {
                        let alias = if parts.next() == Some("as") {
                            parts.next().unwrap_or(orig)
                        } else {
                            orig
                        };
                        if !alias.is_empty() && alias != "*" {
                            symbol_to_file.insert(alias.to_string(), py_file.clone());
                            symbol_to_file.insert(orig.to_string(), py_file.clone());
                        }
                    }
                }
            }
        } else if let Some(c) = re_py_imp.as_ref().and_then(|r| r.captures(line)) {
            if let Some(m) = c.get(1) {
                if let Some(last) = m.as_str().split('.').last() {
                    let py_file = format!("{}.py", last.to_lowercase());
                    file_hints.insert(py_file.clone());
                    let alias = c.get(2).map(|a| a.as_str()).unwrap_or(last);
                    symbol_to_file.insert(alias.to_string(), py_file);
                }
            }
        } else if let Some(c) = re_js_from.as_ref().and_then(|r| r.captures(line)) {
            if let Some(m) = c.get(1) {
                if let Some(last) = m.as_str().split('/').last() {
                    let clean = last.to_lowercase();
                    file_hints.insert(clean.clone());
                    file_hints.insert(format!("{}.ts", clean));
                    file_hints.insert(format!("{}.tsx", clean));
                    file_hints.insert(format!("{}.js", clean));
                    file_hints.insert(format!("{}.jsx", clean));
                }
            }
        }
    }
    (file_hints, symbol_to_file)
}

fn find_module_file(
    module_rel: &str,
    exts: &[&str],
    current_file: Option<&str>,
    root_dir: Option<&Path>,
) -> Option<PathBuf> {
    let cleaned = module_rel.trim().trim_start_matches("./").trim_start_matches("../");
    let rel_path_base = cleaned.replace('.', "/");

    let try_candidates = |base_dir: &Path| -> Option<PathBuf> {
        let direct = base_dir.join(cleaned);
        if direct.is_file() {
            return Some(direct);
        }
        for ext in exts {
            let p1 = base_dir.join(format!("{}.{}", cleaned, ext));
            if p1.is_file() {
                return Some(p1);
            }
            let p2 = base_dir.join(format!("{}.{}", rel_path_base, ext));
            if p2.is_file() {
                return Some(p2);
            }
            let p3 = base_dir.join(&rel_path_base).join(format!("__init__.{}", ext));
            if p3.is_file() {
                return Some(p3);
            }
            let p4 = base_dir.join(cleaned).join(format!("index.{}", ext));
            if p4.is_file() {
                return Some(p4);
            }
        }
        None
    };

    if let Some(cf) = current_file {
        if let Some(parent) = Path::new(cf).parent() {
            if let Some(found) = try_candidates(parent) {
                return Some(found);
            }
        }
    }
    if let Some(root) = root_dir {
        if let Some(found) = try_candidates(root) {
            return Some(found);
        }
        // Fallback: walk workspace for matching stem
        let leaf = Path::new(&rel_path_base)
            .file_name()
            .map(|f| f.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if !leaf.is_empty() {
            let walker = WalkBuilder::new(root)
                .hidden(true)
                .git_ignore(true)
                .max_depth(Some(8))
                .build();
            for entry in walker.flatten() {
                let p = entry.path();
                if !p.is_file() {
                    continue;
                }
                let fname = p
                    .file_name()
                    .map(|f| f.to_string_lossy().to_lowercase())
                    .unwrap_or_default();
                if fname == cleaned.to_lowercase() {
                    return Some(p.to_path_buf());
                }
                for ext in exts {
                    if fname == format!("{}.{}", leaf, ext) {
                        return Some(p.to_path_buf());
                    }
                }
            }
        }
    }
    None
}

/// Resolve `#include "foo.h"`, Python `import foo` / `from foo import bar`, and JS/TS `import ... from "..."`.
fn try_resolve_import_or_include_line(
    line_text: &str,
    symbol: &str,
    current_file: Option<&str>,
    root_dir: Option<&Path>,
) -> Vec<SymbolLocation> {
    let trimmed = line_text.trim();
    let make_loc = |p: &Path, line_number: usize, preview: String, kind: &str| -> SymbolLocation {
        let rel = root_dir
            .and_then(|r| p.strip_prefix(r).ok())
            .unwrap_or(p)
            .to_string_lossy()
            .to_string();
        SymbolLocation {
            path: p.to_string_lossy().to_string(),
            relative_path: rel,
            file_name: p
                .file_name()
                .map(|f| f.to_string_lossy().to_string())
                .unwrap_or_default(),
            line_number,
            preview,
            kind: kind.to_string(),
            priority: 0,
        }
    };

    // 1. C/C++ #include "foo.h"
    if trimmed.starts_with('#') && trimmed.contains("include") {
        if let Ok(re) = Regex::new(r#"#\s*include\s*["<]([^">]+)[">]"#) {
            if let Some(caps) = re.captures(trimmed) {
                let inc_rel = caps.get(1).map(|m| m.as_str()).unwrap_or("");
                if let Some(p) = find_module_file(inc_rel, &[], current_file, root_dir) {
                    return vec![make_loc(&p, 1, format!("#include \"{}\"", inc_rel), "include")];
                }
            }
        }
        return Vec::new();
    }

    // 2. Python `from mod import sym` or `import mod`
    if let Ok(re) = Regex::new(r"^from\s+\.*([A-Za-z0-9_\.]+)\s+import\s+(.+)") {
        if let Some(caps) = re.captures(trimmed) {
            let mod_name = caps.get(1).map(|m| m.as_str()).unwrap_or("");
            if let Some(p) = find_module_file(mod_name, &["py"], current_file, root_dir) {
                // If user clicked the imported symbol (not the module name), jump straight to its def inside the file!
                let mod_leaf = mod_name.split('.').last().unwrap_or(mod_name);
                if !symbol.is_empty() && symbol != mod_leaf && symbol != "from" && symbol != "import" {
                    if let Ok(txt) = fs::read_to_string(&p) {
                        let pstr = p.to_string_lossy().to_string();
                        let rel = root_dir
                            .and_then(|r| p.strip_prefix(r).ok())
                            .unwrap_or(&p)
                            .to_string_lossy()
                            .to_string();
                        let fname = p
                            .file_name()
                            .map(|f| f.to_string_lossy().to_string())
                            .unwrap_or_default();
                        let defs = scan_file_for_definitions(&txt, &pstr, &rel, &fname, symbol, None, 0);
                        if !defs.is_empty() {
                            return defs;
                        }
                    }
                }
                return vec![make_loc(&p, 1, format!("from {} import ...", mod_name), "import")];
            }
        }
    }
    if let Ok(re) = Regex::new(r"^import\s+([A-Za-z0-9_\.]+)") {
        if let Some(caps) = re.captures(trimmed) {
            let mod_name = caps.get(1).map(|m| m.as_str()).unwrap_or("");
            if let Some(p) = find_module_file(mod_name, &["py"], current_file, root_dir) {
                return vec![make_loc(&p, 1, format!("import {}", mod_name), "import")];
            }
        }
    }

    // 3. JS / TS `import ... from "./foo"`
    if let Ok(re) = Regex::new(r#"from\s+["']([^"']+)["']"#) {
        if let Some(caps) = re.captures(trimmed) {
            let mod_path = caps.get(1).map(|m| m.as_str()).unwrap_or("");
            if let Some(p) = find_module_file(mod_path, &["ts", "tsx", "js", "jsx"], current_file, root_dir) {
                if !symbol.is_empty() && symbol != "from" && symbol != "import" {
                    if let Ok(txt) = fs::read_to_string(&p) {
                        let pstr = p.to_string_lossy().to_string();
                        let rel = root_dir
                            .and_then(|r| p.strip_prefix(r).ok())
                            .unwrap_or(&p)
                            .to_string_lossy()
                            .to_string();
                        let fname = p
                            .file_name()
                            .map(|f| f.to_string_lossy().to_string())
                            .unwrap_or_default();
                        let defs = scan_file_for_definitions(&txt, &pstr, &rel, &fname, symbol, None, 0);
                        if !defs.is_empty() {
                            return defs;
                        }
                    }
                }
                return vec![make_loc(&p, 1, trimmed.to_string(), "import")];
            }
        }
    }

    Vec::new()
}

/// Find enclosing class & function scope at `cursor_line` (1-indexed) and check local params & local vars first!
struct LocalScopeContext {
    enclosing_class: Option<String>,
    local_hits: Vec<SymbolLocation>,
}

fn analyze_local_scope(
    content: &str,
    current_file: &str,
    rel_path: &str,
    file_name: &str,
    symbol: &str,
    qualifier: Option<&str>,
    cursor_line: usize,
) -> LocalScopeContext {
    let lines: Vec<&str> = content.lines().collect();
    if cursor_line == 0 || cursor_line > lines.len() {
        return LocalScopeContext {
            enclosing_class: None,
            local_hits: Vec::new(),
        };
    }

    let cur_idx = cursor_line - 1;
    let esc = regex::escape(symbol);
    let is_py = is_python_file(Some(current_file));
    let mut enclosing_class: Option<String> = None;
    let mut local_hits: Vec<SymbolLocation> = Vec::new();

    let make_loc = |line_idx: usize, kind: &str, priority: u8| SymbolLocation {
        path: current_file.to_string(),
        relative_path: rel_path.to_string(),
        file_name: file_name.to_string(),
        line_number: line_idx + 1,
        preview: lines[line_idx].trim().chars().take(160).collect(),
        kind: kind.to_string(),
        priority,
    };

    if is_py {
        // Walk upward using Python indentation to locate enclosing `def` and enclosing `class`
        let cur_indent = indent_width(lines[cur_idx]);
        let mut min_indent = cur_indent;
        let mut func_start_idx: Option<usize> = None;
        let mut func_indent: usize = 0;

        let re_py_def = Regex::new(r"^\s*(?:async\s+)?def\s+[A-Za-z_]\w*\s*\(").ok();
        let re_py_cls = Regex::new(r"^\s*class\s+([A-Za-z_]\w*)").ok();

        for i in (0..=cur_idx).rev() {
            let raw = lines[i];
            let tr = raw.trim();
            if tr.is_empty() || tr.starts_with('#') {
                continue;
            }
            let ind = indent_width(raw);
            if ind < min_indent || i == cur_idx {
                if func_start_idx.is_none()
                    && re_py_def.as_ref().is_some_and(|r| r.is_match(raw))
                {
                    func_start_idx = Some(i);
                    func_indent = ind;
                }
                if enclosing_class.is_none() {
                    if let Some(c) = re_py_cls.as_ref().and_then(|r| r.captures(raw)) {
                        if ind < cur_indent || (func_start_idx.is_some() && ind < func_indent) {
                            enclosing_class = c.get(1).map(|m| m.as_str().to_string());
                        }
                    }
                }
                if ind < min_indent {
                    min_indent = ind;
                }
                if ind == 0 && enclosing_class.is_some() {
                    break;
                }
            }
        }

        // Only resolve local parameters & local variables when there's NO qualifier (not `obj.sym` / `self.sym`)
        if qualifier.is_none() {
            if let Some(f_idx) = func_start_idx {
                // Gather possibly multi-line def signature up to `:`
                let mut sig_end = f_idx;
                let mut sig_text = String::new();
                for j in f_idx..(f_idx + 8).min(lines.len()) {
                    sig_text.push_str(lines[j]);
                    sig_text.push(' ');
                    sig_end = j;
                    if lines[j].contains("):") || lines[j].trim_end().ends_with(':') {
                        break;
                    }
                }

                // 1. Check function parameters inside `def foo(a, b=1, *args, **kwargs):`
                if let (Some(lp), Some(rp)) = (sig_text.find('('), sig_text.rfind(')')) {
                    if lp < rp {
                        let params_str = &sig_text[lp + 1..rp];
                        let re_param = Regex::new(&format!(r"(?:^|,)\s*\*{{0,2}}\b{}\b\s*(?::|=|,|$)", esc)).ok();
                        if re_param.as_ref().is_some_and(|r| r.is_match(params_str)) {
                            // Find the exact line inside the signature containing `symbol`
                            let mut param_line = f_idx;
                            let re_word = Regex::new(&format!(r"\b{}\b", esc)).ok();
                            for j in f_idx..=sig_end {
                                if re_word.as_ref().is_some_and(|r| r.is_match(lines[j])) {
                                    param_line = j;
                                    break;
                                }
                            }
                            if param_line != cur_idx {
                                local_hits.push(make_loc(param_line, "parameter", 0));
                            }
                        }
                    }
                }

                // 2. Check local variable assignment / for-loop var / with-as / except-as inside this function up to cursor_line
                let re_local_assign = Regex::new(&format!(
                    r"^\s*(?:[A-Za-z_]\w*\s*,\s*)*\b{}\b(?:\s*,\s*[A-Za-z_]\w*)*\s*(?::[^=]+)?=(?:[^=]|$)",
                    esc
                ))
                .ok();
                let re_local_for = Regex::new(&format!(
                    r"^\s*(?:async\s+)?for\s+(?:[A-Za-z_]\w*\s*,\s*)*\b{}\b(?:\s*,\s*[A-Za-z_]\w*)*\s+in\b",
                    esc
                ))
                .ok();
                let re_local_as = Regex::new(&format!(r"\bas\s+{}\b", esc)).ok();

                for j in (sig_end + 1)..=cur_idx {
                    let raw = lines[j];
                    let tr = raw.trim();
                    if tr.is_empty() || tr.starts_with('#') {
                        continue;
                    }
                    if indent_width(raw) <= func_indent {
                        break;
                    }
                    if re_local_assign.as_ref().is_some_and(|r| r.is_match(raw))
                        || re_local_for.as_ref().is_some_and(|r| r.is_match(raw))
                        || re_local_as.as_ref().is_some_and(|r| r.is_match(raw))
                    {
                        if j != cur_idx {
                            local_hits.push(make_loc(j, "local", 1));
                        }
                        break; // First binding in function scope!
                    }
                }
            }
        }
    } else {
        // Brace-based languages (C / C++ / Rust / JS / TS / Go / Java)
        let mut brace_depth = 0i32;
        let mut func_start_idx: Option<usize> = None;
        let re_cls = Regex::new(r"^\s*(?:export\s+)?(?:pub\s+)?(?:class|struct|impl)\s+(?:<[^>]+>\s+)?([A-Za-z_]\w*)").ok();
        let re_fn_hdr = Regex::new(
            r"(?:^\s*(?:(?:pub|export|default|async|unsafe|static|inline|virtual|extern|const|constexpr)\s+)*(?:fn|function|func)\s+[A-Za-z_]\w*\s*\()|(?:^[A-Za-z_][\w:<>\s\*&]+\s+[A-Za-z_][\w:]*\s*\([^;]*$)"
        ).ok();

        for i in (0..=cur_idx).rev() {
            let raw = lines[i];
            let tr = raw.trim();
            if tr.starts_with("//") {
                continue;
            }
            for ch in tr.chars().rev() {
                if ch == '}' {
                    brace_depth += 1;
                } else if ch == '{' {
                    brace_depth -= 1;
                }
            }
            if brace_depth < 0 && func_start_idx.is_none() {
                // Walk up 0..3 lines to capture function header above `{`
                for k in (i.saturating_sub(3)..=i).rev() {
                    if lines[k].contains('(') && re_fn_hdr.as_ref().is_some_and(|r| r.is_match(lines[k])) {
                        func_start_idx = Some(k);
                        break;
                    }
                }
                if func_start_idx.is_none() {
                    func_start_idx = Some(i);
                }
            }
            if enclosing_class.is_none() {
                if let Some(c) = re_cls.as_ref().and_then(|r| r.captures(raw)) {
                    if !tr.ends_with(';') {
                        enclosing_class = c.get(1).map(|m| m.as_str().to_string());
                    }
                }
            }
            if cur_idx.saturating_sub(i) > 250 {
                break;
            }
        }

        if qualifier.is_none() {
            if let Some(f_idx) = func_start_idx {
                // 1. Check function parameters
                let re_param = Regex::new(&format!(
                    r"(?:[(,]\s*)(?:(?:const|mut|unsigned|signed|struct|enum|ref)\s+)*[A-Za-z_][\w:<>\s\*&]*\b{}\b\s*(?:[,)=:]|$)",
                    esc
                ))
                .ok();
                let re_ts_rs_param = Regex::new(&format!(
                    r"(?:[(,]\s*)(?:mut\s+)?\b{}\b\s*(?::|=|,|\))",
                    esc
                ))
                .ok();
                for j in f_idx..(f_idx + 5).min(cur_idx + 1) {
                    let l = lines[j];
                    if l.contains(symbol)
                        && (re_param.as_ref().is_some_and(|r| r.is_match(l))
                            || re_ts_rs_param.as_ref().is_some_and(|r| r.is_match(l)))
                    {
                        if j != cur_idx {
                            local_hits.push(make_loc(j, "parameter", 0));
                        }
                        break;
                    }
                    if l.contains('{') {
                        break;
                    }
                }

                // 2. Check local variable declarations inside function up to cursor
                let re_var_c = Regex::new(&format!(
                    r"^\s*(?:(?:static|const|constexpr|volatile|auto|unsigned|signed|struct|enum)\s+)*[A-Za-z_][\w:<>\*&]*\s+[\*&]*\b{}\b(?:\s*\[[^\]]*\])?\s*(?:=|;|,)",
                    esc
                ))
                .ok();
                let re_var_js_rs = Regex::new(&format!(
                    r"^\s*(?:const|let|var)\s+(?:mut\s+)?(?:\{{[^}}]*\b{}\b[^}}]*\}}|\b{}\b)",
                    esc, esc
                ))
                .ok();
                for j in (f_idx + 1)..=cur_idx {
                    let l = lines[j];
                    if !l.contains(symbol) {
                        continue;
                    }
                    if re_var_js_rs.as_ref().is_some_and(|r| r.is_match(l))
                        || (re_var_c.as_ref().is_some_and(|r| r.is_match(l))
                            && !l.trim_start().starts_with(symbol))
                    {
                        if j != cur_idx {
                            local_hits.push(make_loc(j, "local", 1));
                        }
                        break;
                    }
                }
            }
        }
    }

    LocalScopeContext {
        enclosing_class,
        local_hits,
    }
}

/// Infer qualifier class/type from expressions like `self.foo()`, `server.start()` (where `server = Server()`),
/// `fpga_ins.init()` (where `CFpgaMgtEngine fpga_ins`), or `ErrorCode::kSuccess`.
fn resolve_qualifier_type(
    qualifier: &str,
    current_content: &str,
    enclosing_class: Option<&str>,
) -> Option<String> {
    if qualifier.is_empty() {
        return None;
    }
    if qualifier == "self" || qualifier == "this" || qualifier == "cls" {
        return enclosing_class.map(|s| s.to_string());
    }
    if qualifier.chars().next().is_some_and(|c| c.is_uppercase()) {
        return Some(qualifier.to_string());
    }
    let esc = regex::escape(qualifier);

    // 1. Python / JS / TS constructor or type annotation: `server = Server(...)` or `server: Server` or `const s = new Server()`
    let re_ctor = Regex::new(&format!(
        r"\b{}\b\s*(?::\s*([A-Z][A-Za-z0-9_]*))?\s*=\s*(?:new\s+)?([A-Z][A-Za-z0-9_]*)\s*\(",
        esc
    ))
    .ok();
    let re_ann = Regex::new(&format!(r"\b{}\b\s*:\s*([A-Z][A-Za-z0-9_]*)", esc)).ok();
    // 2. C/C++ variable declaration: `CFpgaMgtEngine fpga_ins;`
    let re_cpp = Regex::new(&format!(
        r"(?:^|[\s(,])(?:(?:static|extern|const|struct|class)\s+)*([A-Za-z_][\w:<>]*)\s*[\*&]*\s+\b{}\b\s*(?:=|;|,|\)|\()",
        esc
    ))
    .ok();

    for line in current_content.lines() {
        if !line.contains(qualifier) {
            continue;
        }
        if let Some(c) = re_ctor.as_ref().and_then(|r| r.captures(line)) {
            if let Some(ty) = c.get(1).or_else(|| c.get(2)).map(|m| m.as_str()) {
                return Some(ty.to_string());
            }
        }
        if let Some(c) = re_ann.as_ref().and_then(|r| r.captures(line)) {
            if let Some(ty) = c.get(1).map(|m| m.as_str()) {
                return Some(ty.to_string());
            }
        }
        if let Some(c) = re_cpp.as_ref().and_then(|r| r.captures(line)) {
            let ty = c.get(1).map(|m| m.as_str()).unwrap_or("");
            if !ty.is_empty()
                && !matches!(
                    ty,
                    "return" | "if" | "for" | "while" | "auto" | "let" | "var" | "const" | "def" | "class" | "import" | "from"
                )
            {
                return Some(ty.to_string());
            }
        }
    }
    None
}

fn scan_file_for_definitions(
    content: &str,
    path_str: &str,
    rel_path: &str,
    file_name: &str,
    symbol: &str,
    target_class: Option<&str>,
    file_priority_boost: u8,
) -> Vec<SymbolLocation> {
    let esc = regex::escape(symbol);
    let mut hits = Vec::new();
    let is_py = is_python_file(Some(path_str));

    let re_macro = Regex::new(&format!(r"^\s*#\s*define\s+{}\b", esc)).ok();
    let re_type = Regex::new(&format!(
        r"^\s*(?:export\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:typedef\s+)?(?:struct|class|enum(?:\s+class)?|union|interface|trait|type)\s+{}\b",
        esc
    ))
    .ok();
    let re_typedef_tail = Regex::new(&format!(r"^\s*typedef\b[^;]+\b{}\s*;", esc)).ok();
    let re_using = Regex::new(&format!(r"^\s*using\s+{}\s*=", esc)).ok();
    let re_enum_val = Regex::new(&format!(r"^\s*{}\s*(?:=\s*[^,}}]+)?\s*,?\s*(?://.*)?$", esc)).ok();
    let re_py_cls = Regex::new(&format!(r"^\s*class\s+{}\b", esc)).ok();
    let re_py_def = Regex::new(&format!(r"^\s*(?:async\s+)?def\s+{}\b", esc)).ok();
    let re_py_self_attr = Regex::new(&format!(r"^\s*self\.{}\s*(?::[^=]+)?=(?:[^=]|$)", esc)).ok();
    let re_rs_fn = Regex::new(&format!(
        r"^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+{}\b",
        esc
    ))
    .ok();
    let re_js_fn = Regex::new(&format!(
        r"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+{}\b",
        esc
    ))
    .ok();
    let re_go_fn = Regex::new(&format!(r"^\s*func\s+(?:\([^)]+\)\s+)?{}\s*\(", esc)).ok();
    let re_cpp_method_def = Regex::new(&format!(
        r"^\s*(?:(?:virtual|static|inline|extern|const|constexpr|unsigned|signed)\s+)*(?:[A-Za-z_][\w:<>\*&]*\s+)?([A-Za-z_]\w*)::{}\s*\(",
        esc
    ))
    .ok();
    let re_cpp_fn = Regex::new(&format!(
        r"^\s*(?:(?:virtual|static|inline|extern|const|constexpr|unsigned|signed)\s+)*[A-Za-z_][\w:<>\*&]*\s+{}\s*\([^;]*$",
        esc
    ))
    .ok();
    let re_cpp_decl = Regex::new(&format!(
        r"^\s*(?:(?:virtual|static|inline|extern|const|constexpr|unsigned|signed)\s+)*[A-Za-z_][\w:<>\*&]*\s+{}\s*\([^)]*\)\s*(?:const|override|final)?\s*(?:=\s*0)?\s*;",
        esc
    ))
    .ok();
    let re_var_c = Regex::new(&format!(
        r"^\s*(?:(?:static|extern|const|constexpr|volatile|mutable|unsigned|signed|struct|enum)\s+)*[A-Za-z_][\w:<>\*&]*\s+[\*&]*\b{}\b(?:\s*\[\s*[^\]]*\s*\])?\s*(?:=|;|,)",
        esc
    ))
    .ok();
    let re_var_js_rs = Regex::new(&format!(
        r"^\s*(?:export\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:const|let|var|static)\s+(?:mut\s+)?{}\b",
        esc
    ))
    .ok();
    let re_py_assign = Regex::new(&format!(r"^\s*{}\s*(?::[^=]+)?=(?:[^=]|$)", esc)).ok();

    let mut in_enum_depth = 0i32;
    let mut current_class_scope: Option<(String, usize)> = None; // (class_name, indent)
    let re_enter_class = Regex::new(r"^\s*(?:export\s+)?(?:class|struct)\s+([A-Za-z_]\w*)").ok();

    for (idx, line) in content.lines().enumerate() {
        let trimmed = line.trim();
        let ind = indent_width(line);

        if is_py {
            if let Some((_, cls_ind)) = &current_class_scope {
                if !trimmed.is_empty() && !trimmed.starts_with('#') && ind <= *cls_ind {
                    current_class_scope = None;
                }
            }
        }

        if trimmed.starts_with("enum ") || trimmed.starts_with("enum\t") || trimmed.contains(" enum ") {
            if trimmed.contains('{') {
                in_enum_depth = 1;
            }
        } else if in_enum_depth > 0 {
            if trimmed.contains('{') {
                in_enum_depth += 1;
            }
            if trimmed.contains('}') {
                in_enum_depth -= 1;
            }
        }

        if let Some(c) = re_enter_class.as_ref().and_then(|r| r.captures(line)) {
            if !trimmed.ends_with(';') {
                if let Some(name) = c.get(1).map(|m| m.as_str().to_string()) {
                    current_class_scope = Some((name, ind));
                }
            }
        }

        if trimmed.is_empty()
            || trimmed.starts_with("//")
            || trimmed.starts_with("/*")
            || trimmed.starts_with('*')
            || (trimmed.starts_with('#')
                && !trimmed.starts_with("#define")
                && !trimmed.starts_with("# define"))
        {
            continue;
        }
        if !line.contains(symbol) {
            continue;
        }
        if trimmed.starts_with("if ")
            || trimmed.starts_with("if(")
            || trimmed.starts_with("for ")
            || trimmed.starts_with("for(")
            || trimmed.starts_with("while ")
            || trimmed.starts_with("while(")
            || trimmed.starts_with("return ")
            || trimmed.starts_with("switch")
            || trimmed.starts_with("elif ")
        {
            continue;
        }

        let in_target_class = target_class.is_some()
            && current_class_scope
                .as_ref()
                .map(|(n, _)| n.as_str())
                == target_class;

        let matched: Option<(&str, u8)> = if re_macro.as_ref().is_some_and(|r| r.is_match(line)) {
            Some(("macro", 2))
        } else if re_py_cls.as_ref().is_some_and(|r| r.is_match(line))
            || re_type.as_ref().is_some_and(|r| r.is_match(line))
            || re_typedef_tail.as_ref().is_some_and(|r| r.is_match(line))
            || re_using.as_ref().is_some_and(|r| r.is_match(line))
        {
            Some(("type", 1))
        } else if let Some(c) = re_cpp_method_def.as_ref().and_then(|r| r.captures(line)) {
            let cls = c.get(1).map(|m| m.as_str()).unwrap_or("");
            if target_class == Some(cls) {
                Some(("definition", 0))
            } else {
                Some(("definition", 3))
            }
        } else if re_py_def.as_ref().is_some_and(|r| r.is_match(line)) {
            if in_target_class {
                Some(("definition", 0))
            } else if target_class.is_some() {
                Some(("definition", 4))
            } else if ind == 0 {
                Some(("definition", 2))
            } else {
                Some(("definition", 3))
            }
        } else if re_rs_fn.as_ref().is_some_and(|r| r.is_match(line))
            || re_js_fn.as_ref().is_some_and(|r| r.is_match(line))
            || re_go_fn.as_ref().is_some_and(|r| r.is_match(line))
        {
            if in_target_class {
                Some(("definition", 0))
            } else {
                Some(("definition", 2))
            }
        } else if re_cpp_fn.as_ref().is_some_and(|r| r.is_match(line)) {
            Some(("definition", 2))
        } else if re_cpp_decl.as_ref().is_some_and(|r| r.is_match(line)) {
            if in_target_class {
                Some(("declaration", 1))
            } else {
                Some(("declaration", 4))
            }
        } else if re_py_self_attr.as_ref().is_some_and(|r| r.is_match(line)) {
            if in_target_class {
                Some(("variable", 1))
            } else {
                Some(("variable", 6))
            }
        } else if in_enum_depth > 0 && re_enum_val.as_ref().is_some_and(|r| r.is_match(line)) {
            Some(("enum", 2))
        } else if re_var_js_rs.as_ref().is_some_and(|r| r.is_match(line)) {
            if ind == 0 {
                Some(("variable", 4))
            } else {
                Some(("variable", 7))
            }
        } else if re_py_assign.as_ref().is_some_and(|r| r.is_match(line)) {
            // Top-level module constant/variable gets much higher priority than local assignments in other functions!
            if ind == 0 {
                Some(("variable", 4))
            } else if in_target_class && current_class_scope.as_ref().is_some_and(|(_, ci)| ind == ci + 4) {
                Some(("variable", 2))
            } else {
                Some(("variable", 9))
            }
        } else if re_var_c.as_ref().is_some_and(|r| r.is_match(line)) && !trimmed.starts_with(symbol) {
            Some(("variable", 6))
        } else {
            None
        };

        if let Some((kind, prio)) = matched {
            let preview: String = trimmed.chars().take(160).collect();
            hits.push(SymbolLocation {
                path: path_str.to_string(),
                relative_path: rel_path.to_string(),
                file_name: file_name.to_string(),
                line_number: idx + 1,
                preview,
                kind: kind.to_string(),
                priority: prio.saturating_add(file_priority_boost),
            });
        }
    }
    hits
}

fn primitive_byte_size(raw_type: &str) -> Option<(usize, &'static str)> {
    let t = raw_type
        .replace("const ", "")
        .replace("volatile ", "")
        .replace("static ", "")
        .replace("extern ", "")
        .replace("inline ", "")
        .replace("register ", "")
        .replace("mutable ", "")
        .replace("std::", "");
    let clean = t.trim();

    if clean.ends_with('*') || clean.contains("* ") || clean.ends_with('&') {
        return Some((8, "64-bit 指针/引用"));
    }

    match clean {
        "bool" | "char" | "signed char" | "unsigned char" | "int8_t" | "uint8_t" | "u8" | "i8"
        | "byte" | "BYTE" => Some((1, "8-bit")),
        "short" | "short int" | "signed short" | "unsigned short" | "int16_t" | "uint16_t"
        | "u16" | "i16" | "WORD" => Some((2, "16-bit")),
        "int" | "signed" | "signed int" | "unsigned" | "unsigned int" | "int32_t" | "uint32_t"
        | "float" | "i32" | "u32" | "f32" | "DWORD" => Some((4, "32-bit")),
        "long" | "unsigned long" | "long long" | "unsigned long long" | "int64_t" | "uint64_t"
        | "size_t" | "ssize_t" | "ptrdiff_t" | "uintptr_t" | "intptr_t" | "double" | "i64"
        | "u64" | "isize" | "usize" | "f64" | "time_t" | "QWORD" => Some((8, "64-bit")),
        "long double" | "i128" | "u128" | "__int128" => Some((16, "128-bit")),
        "string" => Some((24, "std::string 对象头 (64-bit)")),
        "vector" => Some((24, "std::vector 对象头 (64-bit)")),
        _ => {
            if clean.starts_with("vector<") {
                Some((24, "std::vector 对象头"))
            } else if clean.starts_with("shared_ptr<") {
                Some((16, "std::shared_ptr"))
            } else if clean.starts_with("unique_ptr<") {
                Some((8, "std::unique_ptr"))
            } else {
                None
            }
        }
    }
}

fn estimate_struct_size_in_text(text: &str, type_name: &str) -> Option<String> {
    let esc = regex::escape(type_name);
    let pat = format!(r"(?s)\b(?:struct|class)\s+{}\b[^{{;]*\{{(.*?)\}};", esc);
    let re = Regex::new(&pat).ok()?;
    let caps = re.captures(text)?;
    let body = caps.get(1)?.as_str();

    let field_re = Regex::new(
        r"^\s*([A-Za-z_][\w:<>,\s\*&]*?)\s+([A-Za-z_]\w*)(?:\s*\[\s*(\d+)\s*\])?\s*(?:=[^;]+)?;",
    )
    .ok()?;

    let mut total_bytes = 0usize;
    let mut field_count = 0usize;
    let mut all_known = true;

    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with("//")
            || trimmed.starts_with("/*")
            || trimmed.starts_with('*')
            || trimmed.starts_with("public:")
            || trimmed.starts_with("private:")
            || trimmed.starts_with("protected:")
            || trimmed.contains('(')
        {
            continue;
        }
        if let Some(fc) = field_re.captures(trimmed) {
            let ftype = fc.get(1).map(|m| m.as_str().trim()).unwrap_or("");
            if ftype.starts_with("return") || ftype.starts_with("typedef") || ftype.starts_with("using") {
                continue;
            }
            let arr_len: usize = fc
                .get(3)
                .and_then(|m| m.as_str().parse().ok())
                .unwrap_or(1);
            field_count += 1;
            if let Some((sz, _)) = primitive_byte_size(ftype) {
                total_bytes += sz * arr_len;
            } else {
                all_known = false;
            }
        }
    }

    if field_count == 0 {
        return None;
    }
    if all_known && total_bytes > 0 {
        Some(format!("{} 字段 · 约 {} 字节 (不含对齐填充)", field_count, total_bytes))
    } else if total_bytes > 0 {
        Some(format!("{} 字段 · 基础成员 ≥ {} 字节", field_count, total_bytes))
    } else {
        Some(format!("复合类型 · 含 {} 个成员", field_count))
    }
}

#[tauri::command]
pub fn find_symbol_definitions(
    symbol: String,
    current_file: Option<String>,
    current_content: Option<String>,
    cursor_line: Option<usize>,
    root_dir: Option<String>,
    qualifier: Option<String>,
    line_text: Option<String>,
) -> Result<Vec<SymbolLocation>, String> {
    let root_path_opt = root_dir.as_deref().map(Path::new);
    let sym = symbol.trim();

    // 0. Direct `#include`, Python `import` / `from ... import`, and JS/TS `import ... from` jump!
    if let Some(lt) = line_text.as_deref() {
        let tr = lt.trim_start();
        if (tr.starts_with('#') && tr.contains("include"))
            || tr.starts_with("import ")
            || tr.starts_with("from ")
        {
            let imp_hits =
                try_resolve_import_or_include_line(lt, sym, current_file.as_deref(), root_path_opt);
            if !imp_hits.is_empty() {
                return Ok(imp_hits);
            }
        }
    }

    if sym.len() < 2 || !sym.chars().all(|c| c.is_alphanumeric() || c == '_') {
        return Ok(Vec::new());
    }

    let (imported_files, symbol_to_file) = current_content
        .as_deref()
        .map(extract_import_context)
        .unwrap_or_default();

    // 1. Analyze enclosing function / class scope at cursor_line (params, locals, self/this class!)
    let mut results: Vec<SymbolLocation> = Vec::new();
    let mut enclosing_class: Option<String> = None;

    if let (Some(cf), Some(cc)) = (current_file.as_deref(), current_content.as_deref()) {
        let p = Path::new(cf);
        let rel = root_path_opt
            .and_then(|r| p.strip_prefix(r).ok())
            .unwrap_or(p)
            .to_string_lossy()
            .to_string();
        let fname = p
            .file_name()
            .map(|f| f.to_string_lossy().to_string())
            .unwrap_or_default();

        if let Some(cl) = cursor_line {
            let scope = analyze_local_scope(
                cc,
                cf,
                &rel,
                &fname,
                sym,
                qualifier.as_deref(),
                cl,
            );
            enclosing_class = scope.enclosing_class;
            results.extend(scope.local_hits);
        }

        let target_class = qualifier.as_deref().and_then(|q| {
            resolve_qualifier_type(q, cc, enclosing_class.as_deref())
        });

        // If qualifier is an imported module name (e.g. `utils.check_md5`), don't bias current file above `utils.py`
        let qual_module_file = qualifier
            .as_deref()
            .and_then(|q| {
                symbol_to_file
                    .get(q)
                    .cloned()
                    .or_else(|| Some(format!("{}.py", q.to_lowercase())))
            });
        let direct_symbol_file = symbol_to_file.get(sym).cloned();

        // 2. Scan current buffer for top-level & class definitions
        results.extend(scan_file_for_definitions(
            cc,
            cf,
            &rel,
            &fname,
            sym,
            target_class.as_deref(),
            if direct_symbol_file.is_some() { 5 } else { 1 },
        ));

        // 3. Scan workspace directory with smart import/module prioritization
        if let Some(root) = root_path_opt {
            if root.is_dir() {
                let walker = WalkBuilder::new(root)
                    .hidden(true)
                    .git_ignore(true)
                    .max_depth(Some(10))
                    .build();
                for entry_res in walker {
                    if results.len() >= 60 {
                        break;
                    }
                    let Ok(entry) = entry_res else { continue };
                    let path = entry.path();
                    if !path.is_file() || !is_code_file(path) {
                        continue;
                    }
                    let pstr = path.to_string_lossy().to_string();
                    if current_file.as_deref() == Some(pstr.as_str()) {
                        continue;
                    }
                    if pstr.contains("/node_modules/")
                        || pstr.contains("/target/")
                        || pstr.contains("/build/")
                        || pstr.contains("/.idea/")
                        || pstr.contains("/__pycache__/")
                    {
                        continue;
                    }
                    if let Ok(meta) = fs::metadata(path) {
                        if meta.len() > 2 * 1024 * 1024 {
                            continue;
                        }
                    }
                    let Ok(text) = fs::read_to_string(path) else {
                        continue;
                    };
                    if !text.contains(sym) {
                        continue;
                    }
                    let rel_w = path
                        .strip_prefix(root)
                        .unwrap_or(path)
                        .to_string_lossy()
                        .to_string();
                    let fname_w = path
                        .file_name()
                        .map(|f| f.to_string_lossy().to_string())
                        .unwrap_or_default();
                    let fname_low = fname_w.to_lowercase();

                    let boost = if qual_module_file.as_deref() == Some(fname_low.as_str())
                        || direct_symbol_file.as_deref() == Some(fname_low.as_str())
                    {
                        0
                    } else if imported_files.contains(&fname_low) {
                        3
                    } else {
                        12
                    };

                    results.extend(scan_file_for_definitions(
                        &text,
                        &pstr,
                        &rel_w,
                        &fname_w,
                        sym,
                        target_class.as_deref(),
                        boost,
                    ));
                }
            }
        }
    }

    // Sort by (priority, line_number) and deduplicate same (path, line_number) keeping best priority
    results.sort_by_key(|r| (r.priority, r.line_number));
    let mut seen: HashSet<(String, usize)> = HashSet::new();
    results.retain(|r| seen.insert((r.path.clone(), r.line_number)));
    results.truncate(24);
    Ok(results)
}

/// Find all whole-word references to a symbol across the opened directory (VS Code Shift+F12).
#[tauri::command]
pub fn find_symbol_references(
    symbol: String,
    current_file: Option<String>,
    current_content: Option<String>,
    root_dir: Option<String>,
) -> Result<Vec<SymbolLocation>, String> {
    let sym = symbol.trim();
    if sym.len() < 2 || !sym.chars().all(|c| c.is_alphanumeric() || c == '_') {
        return Ok(Vec::new());
    }
    let re = Regex::new(&format!(r"\b{}\b", regex::escape(sym)))
        .map_err(|e| e.to_string())?;
    let root_path_opt = root_dir.as_deref().map(Path::new);
    let mut hits = Vec::new();

    if let (Some(cf), Some(cc)) = (current_file.as_deref(), current_content.as_deref()) {
        let p = Path::new(cf);
        let rel = root_path_opt
            .and_then(|r| p.strip_prefix(r).ok())
            .unwrap_or(p)
            .to_string_lossy()
            .to_string();
        let fname = p
            .file_name()
            .map(|f| f.to_string_lossy().to_string())
            .unwrap_or_default();
        for (idx, line) in cc.lines().enumerate() {
            if re.is_match(line) {
                hits.push(SymbolLocation {
                    path: cf.to_string(),
                    relative_path: rel.clone(),
                    file_name: fname.clone(),
                    line_number: idx + 1,
                    preview: line.trim().chars().take(160).collect(),
                    kind: "reference".to_string(),
                    priority: 0,
                });
                if hits.len() >= 150 {
                    break;
                }
            }
        }
    }

    if let Some(root) = root_path_opt {
        if root.is_dir() {
            let walker = WalkBuilder::new(root)
                .hidden(true)
                .git_ignore(true)
                .max_depth(Some(10))
                .build();
            for entry in walker.flatten() {
                if hits.len() >= 150 {
                    break;
                }
                let path = entry.path();
                if !path.is_file() || !is_code_file(path) {
                    continue;
                }
                let pstr = path.to_string_lossy().to_string();
                if current_file.as_deref() == Some(pstr.as_str()) {
                    continue;
                }
                if pstr.contains("/node_modules/")
                    || pstr.contains("/target/")
                    || pstr.contains("/build/")
                    || pstr.contains("/__pycache__/")
                {
                    continue;
                }
                let Ok(text) = fs::read_to_string(path) else {
                    continue;
                };
                if !text.contains(sym) {
                    continue;
                }
                let rel = path
                    .strip_prefix(root)
                    .unwrap_or(path)
                    .to_string_lossy()
                    .to_string();
                let fname = path
                    .file_name()
                    .map(|f| f.to_string_lossy().to_string())
                    .unwrap_or_default();
                for (idx, line) in text.lines().enumerate() {
                    if re.is_match(line) {
                        hits.push(SymbolLocation {
                            path: pstr.clone(),
                            relative_path: rel.clone(),
                            file_name: fname.clone(),
                            line_number: idx + 1,
                            preview: line.trim().chars().take(160).collect(),
                            kind: "reference".to_string(),
                            priority: 1,
                        });
                        if hits.len() >= 150 {
                            break;
                        }
                    }
                }
            }
        }
    }

    Ok(hits)
}

fn analyze_declaration_line(
    symbol: &str,
    decl: &str,
    full_text: &str,
    root_dir: Option<&Path>,
) -> (String, String, Option<String>) {
    let esc = regex::escape(symbol);

    if let Ok(re) = Regex::new(&format!(r"^\s*#\s*define\s+{}\s+(.+)$", esc)) {
        if let Some(c) = re.captures(decl) {
            let val = c.get(1).map(|m| m.as_str().trim()).unwrap_or("");
            let sz = if val.starts_with('"') && val.ends_with('"') && val.len() >= 2 {
                Some(format!("字符串常量 · 长度 {} 字节", val.len() - 2))
            } else {
                Some(format!("宏值 = {}", val.chars().take(48).collect::<String>()))
            };
            return ("macro".to_string(), "宏定义 (#define)".to_string(), sz);
        }
    }

    if let Ok(re) = Regex::new(&format!(
        r"\b(struct|class|enum|union|interface|trait)\s+{}\b",
        esc
    )) {
        if let Some(c) = re.captures(decl) {
            let kw = c.get(1).map(|m| m.as_str()).unwrap_or("type");
            let sz = estimate_struct_size_in_text(full_text, symbol);
            return ("type".to_string(), format!("{} {}", kw, symbol), sz);
        }
    }

    if let Ok(re) = Regex::new(&format!(
        r"(?:^|[(,]\s*)((?:(?:static|extern|const|constexpr|volatile|mutable|unsigned|signed|struct|enum)\s+)*[A-Za-z_][\w:<>\s\*&]*?)\s+([\*&]*)\b{}\b(?:\s*\[\s*(\d+)\s*\])?",
        esc
    )) {
        if let Some(c) = re.captures(decl) {
            let base_type = c.get(1).map(|m| m.as_str().trim()).unwrap_or("");
            let ptrs = c.get(2).map(|m| m.as_str().trim()).unwrap_or("");
            let arr_n: Option<usize> = c.get(3).and_then(|m| m.as_str().parse().ok());

            if !base_type.is_empty()
                && !matches!(
                    base_type,
                    "return" | "def" | "class" | "function" | "if" | "elif" | "while" | "for" | "let" | "const" | "var" | "fn"
                )
            {
                let full_type = if ptrs.is_empty() {
                    if let Some(n) = arr_n {
                        format!("{}[{}]", base_type, n)
                    } else {
                        base_type.to_string()
                    }
                } else {
                    format!("{}{}", base_type, ptrs)
                };

                let size_info = if !ptrs.is_empty() {
                    Some("8 字节 (64-bit 指针/引用)".to_string())
                } else if let Some((unit_sz, note)) = primitive_byte_size(base_type) {
                    if let Some(n) = arr_n {
                        Some(format!("{} 字节 ({} × {})", unit_sz * n, base_type, n))
                    } else {
                        Some(format!("{} 字节 ({})", unit_sz, note))
                    }
                } else {
                    let clean_type = base_type
                        .replace("const ", "")
                        .replace("static ", "")
                        .replace("struct ", "")
                        .trim()
                        .to_string();
                    let mut struct_sz = estimate_struct_size_in_text(full_text, &clean_type);
                    if struct_sz.is_none() {
                        if let Some(root) = root_dir {
                            let walker = WalkBuilder::new(root)
                                .hidden(true)
                                .git_ignore(true)
                                .max_depth(Some(8))
                                .build();
                            for entry in walker.flatten() {
                                let p = entry.path();
                                let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
                                if matches!(ext, "h" | "hpp" | "hh" | "c" | "cpp") {
                                    if let Ok(txt) = fs::read_to_string(p) {
                                        if txt.contains(&clean_type) {
                                            if let Some(found) = estimate_struct_size_in_text(&txt, &clean_type) {
                                                struct_sz = Some(found);
                                                break;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    struct_sz
                };

                return ("variable".to_string(), full_type, size_info);
            }
        }
    }

    if let Ok(re) = Regex::new(&format!(
        r"\b(?:let|const|var|static)\s+(?:mut\s+)?{}\s*:\s*([^=;]+)",
        esc
    )) {
        if let Some(c) = re.captures(decl) {
            let ty = c.get(1).map(|m| m.as_str().trim()).unwrap_or("unknown");
            let sz = primitive_byte_size(ty).map(|(b, n)| format!("{} 字节 ({})", b, n));
            return ("variable".to_string(), ty.to_string(), sz);
        }
    }

    if let Ok(re) = Regex::new(&format!(r"\b{}\s*(?::\s*([^=]+))?=\s*(.+)$", esc)) {
        if let Some(c) = re.captures(decl) {
            let ann = c.get(1).map(|m| m.as_str().trim());
            let rhs = c.get(2).map(|m| m.as_str().trim().trim_end_matches(';')).unwrap_or("");
            if let Some(t_ann) = ann {
                return ("variable".to_string(), t_ann.to_string(), None);
            }
            if (rhs.starts_with('"') && rhs.ends_with('"')) || (rhs.starts_with('\'') && rhs.ends_with('\'')) {
                let char_len = rhs.chars().count().saturating_sub(2);
                return (
                    "variable".to_string(),
                    "字符串 (str / string)".to_string(),
                    Some(format!("长度 {} 字符", char_len)),
                );
            }
            if rhs.starts_with('[') {
                let items = if rhs.ends_with(']') && rhs.len() > 2 {
                    Some(format!("约 {} 项", rhs.split(',').count()))
                } else {
                    Some("列表 / 数组".to_string())
                };
                return ("variable".to_string(), "列表 / 数组 (list / Array)".to_string(), items);
            }
            if rhs.starts_with('{') {
                return ("variable".to_string(), "字典 / 对象 (dict / Object)".to_string(), None);
            }
            if rhs.parse::<i64>().is_ok() {
                return ("variable".to_string(), "整数 (int)".to_string(), Some("8 字节 (64-bit)".to_string()));
            }
            if rhs.parse::<f64>().is_ok() {
                return ("variable".to_string(), "浮点数 (float)".to_string(), Some("8 字节 (64-bit)".to_string()));
            }
            if rhs == "true" || rhs == "false" || rhs == "True" || rhs == "False" {
                return ("variable".to_string(), "布尔值 (bool)".to_string(), Some("1 字节".to_string()));
            }
        }
    }

    if decl.contains(&format!("{}(", symbol)) || decl.contains(&format!("{} (", symbol)) {
        return ("function".to_string(), "函数 / 方法 (Function)".to_string(), None);
    }

    ("symbol".to_string(), "符号 (Symbol)".to_string(), None)
}

#[tauri::command]
pub fn inspect_symbol_info(
    symbol: String,
    current_file: Option<String>,
    current_content: Option<String>,
    cursor_line: Option<usize>,
    root_dir: Option<String>,
) -> Result<Option<SymbolInspectInfo>, String> {
    let sym = symbol.trim();
    if sym.len() < 2 || !sym.chars().all(|c| c.is_alphanumeric() || c == '_') {
        return Ok(None);
    }

    let defs = find_symbol_definitions(
        sym.to_string(),
        current_file.clone(),
        current_content.clone(),
        cursor_line,
        root_dir.clone(),
        None,
        None,
    )?;

    let Some(best) = defs.into_iter().next() else {
        return Ok(None);
    };

    let full_text = if current_file.as_deref() == Some(best.path.as_str()) {
        current_content.unwrap_or_default()
    } else {
        fs::read_to_string(&best.path).unwrap_or_default()
    };

    let (kind, type_name, size_info) = analyze_declaration_line(
        sym,
        &best.preview,
        &full_text,
        root_dir.as_deref().map(Path::new),
    );

    Ok(Some(SymbolInspectInfo {
        name: sym.to_string(),
        kind: if best.kind == "parameter" { "parameter".to_string() } else { kind },
        type_name,
        size_info,
        declaration: best.preview,
        path: best.path,
        relative_path: best.relative_path,
        line_number: best.line_number,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_python_scope_param_local_and_self() {
        let py = r#"class Server:
    def __init__(self):
        self.host = "127.0.0.1"

    def helper(self):
        command = ["ls"]
        return command

    def get_remote_md5(self, host, file_path, port=22):
        command = ["md5sum", file_path]
        if host != self.host:
            command = ["ssh", str(port)]
        return self.helper()

if __name__ == "__main__":
    server = Server()
    server.get_remote_md5("1.2.3.4", "/tmp/a")
"#;
        // 1. Parameter `file_path` at line 10 -> jumps to line 9 (`def get_remote_md5`)
        let res = find_symbol_definitions(
            "file_path".into(),
            Some("op_server.py".into()),
            Some(py.into()),
            Some(10),
            None,
            None,
            None,
        )
        .unwrap();
        assert_eq!(res[0].line_number, 9);
        assert_eq!(res[0].kind, "parameter");

        // 2. Local var `command` at line 12 -> jumps to line 10 (NOT line 6 in `helper`!)
        let res2 = find_symbol_definitions(
            "command".into(),
            Some("op_server.py".into()),
            Some(py.into()),
            Some(12),
            None,
            None,
            None,
        )
        .unwrap();
        assert_eq!(res2[0].line_number, 10);
        assert_eq!(res2[0].kind, "local");

        // 3. `self.host` at line 11 -> jumps to line 3 (`self.host = "127.0.0.1"`)
        let res3 = find_symbol_definitions(
            "host".into(),
            Some("op_server.py".into()),
            Some(py.into()),
            Some(11),
            None,
            Some("self".into()),
            None,
        )
        .unwrap();
        assert_eq!(res3[0].line_number, 3);

        // 4. `server.get_remote_md5` at line 17 -> infers `server = Server()` -> jumps to line 9!
        let res4 = find_symbol_definitions(
            "get_remote_md5".into(),
            Some("op_server.py".into()),
            Some(py.into()),
            Some(17),
            None,
            Some("server".into()),
            None,
        )
        .unwrap();
        assert_eq!(res4[0].line_number, 9);
    }
}
