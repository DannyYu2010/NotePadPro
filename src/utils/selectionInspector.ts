/**
 * Lightweight zero-dependency Selection Inspector for NotePadPro:
 * 1) Safe recursive-descent math expression evaluator (supports + - * / % ^, parentheses,
 *    sin/cos/tan/sqrt/abs/log/log10/ln/exp/ceil/floor/round/min/max/pow, pi/e, 0x hex literals)
 * 2) Integer base converter (HEX / DEC / BIN / OCT)
 * 3) Unix timestamp decoder (10-digit seconds & 13-digit milliseconds -> Local & UTC time)
 */

export interface SelectionInsight {
  kind: "math" | "base" | "timestamp";
  input: string;
  mathResult?: string;
  bases?: {
    hex: string;
    dec: string;
    bin: string;
    oct: string;
  };
  timestamp?: {
    unit: "s" | "ms";
    local: string;
    utc: string;
  };
}

// --- Safe Math Expression Evaluator (No eval / Function) ---

type Token =
  | { type: "num"; value: number }
  | { type: "id"; value: string }
  | { type: "op"; value: string }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" };

function tokenizeMath(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  const n = input.length;
  while (i < n) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "0" && (input[i + 1] === "x" || input[i + 1] === "X")) {
      let j = i + 2;
      while (j < n && /[0-9a-fA-F_]/.test(input[j])) j++;
      if (j === i + 2) return null;
      const val = parseInt(input.slice(i + 2, j).replace(/_/g, ""), 16);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: "num", value: val });
      i = j;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      let sawDot = false;
      while (j < n && (/[0-9_]/.test(input[j]) || (input[j] === "." && !sawDot))) {
        if (input[j] === ".") sawDot = true;
        j++;
      }
      if (j < n && (input[j] === "e" || input[j] === "E")) {
        let k = j + 1;
        if (k < n && (input[k] === "+" || input[k] === "-")) k++;
        if (k < n && /[0-9]/.test(input[k])) {
          while (k < n && /[0-9]/.test(input[k])) k++;
          j = k;
        }
      }
      const raw = input.slice(i, j).replace(/_/g, "");
      if (raw === ".") return null;
      const val = Number(raw);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: "num", value: val });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[a-zA-Z0-9_]/.test(input[j])) j++;
      tokens.push({ type: "id", value: input.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }
    if (ch === "*" && input[i + 1] === "*") {
      tokens.push({ type: "op", value: "^" });
      i += 2;
      continue;
    }
    if ("+-*/%^".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    return null;
  }
  return tokens;
}

const MATH_CONSTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
};

const MATH_FUNCS: Record<string, (...args: number[]) => number> = {
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  sqrt: (x) => Math.sqrt(x),
  cbrt: (x) => Math.cbrt(x),
  abs: (x) => Math.abs(x),
  ln: (x) => Math.log(x),
  log: (x) => Math.log10(x),
  log10: (x) => Math.log10(x),
  log2: (x) => Math.log2(x),
  exp: (x) => Math.exp(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  round: (x) => Math.round(x),
  pow: (a, b) => Math.pow(a, b),
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
};

export function evaluateSafeMath(expr: string): number | null {
  const trimmed = expr.trim();
  if (!trimmed || trimmed.length > 160) return null;
  const tokens = tokenizeMath(trimmed);
  if (!tokens || tokens.length < 2) return null;
  // Require at least one operator or function call so plain numbers go to base/timestamp inspector
  const hasMathOp = tokens.some(
    (t) =>
      t.type === "op" ||
      (t.type === "id" && t.value in MATH_FUNCS)
  );
  if (!hasMathOp) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number => {
    let left = parseTerm();
    while (peek()?.type === "op" && (peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { value: string }).value;
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (peek()?.type === "op" && (peek() as { value: string }).value.match(/^[*/%]$/)) {
      const op = (consume() as { value: string }).value;
      const right = parsePower();
      if (op === "*") left *= right;
      else if (op === "/") left /= right;
      else left %= right;
    }
    return left;
  };

  const parsePower = (): number => {
    const base = parseUnary();
    if (peek()?.type === "op" && (peek() as { value: string }).value === "^") {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (peek()?.type === "op" && (peek() as { value: string }).value === "+") {
      consume();
      return parseUnary();
    }
    if (peek()?.type === "op" && (peek() as { value: string }).value === "-") {
      consume();
      return -parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) throw new Error("unexpected eof");
    if (tok.type === "num") {
      consume();
      return tok.value;
    }
    if (tok.type === "id") {
      consume();
      if (peek()?.type === "lparen") {
        const fn = MATH_FUNCS[tok.value];
        if (!fn) throw new Error("unknown fn");
        consume(); // (
        const args: number[] = [];
        if (peek()?.type !== "rparen") {
          args.push(parseExpr());
          while (peek()?.type === "comma") {
            consume();
            args.push(parseExpr());
          }
        }
        if (peek()?.type !== "rparen") throw new Error("missing )");
        consume();
        return fn(...args);
      }
      if (tok.value in MATH_CONSTS) {
        return MATH_CONSTS[tok.value];
      }
      throw new Error("unknown id");
    }
    if (tok.type === "lparen") {
      consume();
      const val = parseExpr();
      if (peek()?.type !== "rparen") throw new Error("missing )");
      consume();
      return val;
    }
    throw new Error("unexpected token");
  };

  try {
    const res = parseExpr();
    if (pos !== tokens.length || !Number.isFinite(res)) return null;
    return res;
  } catch {
    return null;
  }
}

function formatNumberClean(val: number): string {
  if (Math.abs(val) < 1e-12 && val !== 0) {
    return val.toExponential(6);
  }
  if (Number.isInteger(val)) {
    return String(val);
  }
  return Number(val.toPrecision(12)).toString();
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatLocalDate(d: Date, withMs: boolean): string {
  const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  return withMs ? `${base}.${String(d.getMilliseconds()).padStart(3, "0")}` : base;
}

function parseIntegerForBases(trimmed: string): bigint | null {
  const clean = trimmed.replace(/_/g, "");
  try {
    if (/^0[xX][0-9a-fA-F]{1,16}$/.test(clean)) {
      return BigInt(clean);
    }
    if (/^0[bB][01]{2,64}$/.test(clean)) {
      return BigInt(clean);
    }
    if (/^0[oO][0-7]{2,22}$/.test(clean)) {
      return BigInt(clean);
    }
    if (/^[0-9]{1,19}$/.test(clean)) {
      return BigInt(clean);
    }
    // Pure hex string of even length 4..16 containing at least one A-F (e.g. AABBCCDD)
    if (/^[0-9a-fA-F]{4,16}$/.test(clean) && /[a-fA-F]/.test(clean)) {
      return BigInt(`0x${clean}`);
    }
  } catch {
    return null;
  }
  return null;
}

function groupBin(bin: string): string {
  const padLen = Math.ceil(bin.length / 4) * 4;
  const padded = bin.padStart(padLen, "0");
  return padded.replace(/(.{4})(?=.)/g, "$1 ");
}

/**
 * Inspect selected text and return a non-intrusive insight (Timestamp / Base / Math) if applicable.
 */
export function inspectSelectionText(raw: string): SelectionInsight | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 160 || trimmed.includes("\n")) return null;

  // 1. Check Unix timestamp (10-digit seconds or 13-digit ms in plausible range 2000..2100)
  if (/^\d{10}$/.test(trimmed)) {
    const sec = Number(trimmed);
    if (sec >= 946684800 && sec <= 4102444800) {
      const d = new Date(sec * 1000);
      const bi = BigInt(trimmed);
      return {
        kind: "timestamp",
        input: trimmed,
        timestamp: {
          unit: "s",
          local: formatLocalDate(d, false),
          utc: d.toISOString().replace("T", " ").replace(".000Z", " UTC"),
        },
        bases: {
          hex: `0x${bi.toString(16).toUpperCase()}`,
          dec: bi.toString(10),
          bin: groupBin(bi.toString(2)),
          oct: `0o${bi.toString(8)}`,
        },
      };
    }
  }
  if (/^\d{13}$/.test(trimmed)) {
    const ms = Number(trimmed);
    if (ms >= 946684800000 && ms <= 4102444800000) {
      const d = new Date(ms);
      return {
        kind: "timestamp",
        input: trimmed,
        timestamp: {
          unit: "ms",
          local: formatLocalDate(d, true),
          utc: d.toISOString().replace("T", " ").replace("Z", " UTC"),
        },
      };
    }
  }

  // 2. Check integer base conversion
  const bigVal = parseIntegerForBases(trimmed);
  if (bigVal !== null) {
    // Avoid popping up on tiny trivial single-digit numbers like "1" unless hex/bin/oct prefixed
    const isPrefixed = /^0[xXbBoO]/.test(trimmed) || /[a-fA-F]/.test(trimmed);
    if (isPrefixed || trimmed.length >= 2) {
      return {
        kind: "base",
        input: trimmed,
        bases: {
          hex: `0x${bigVal.toString(16).toUpperCase()}`,
          dec: bigVal.toString(10),
          bin: groupBin(bigVal.toString(2)),
          oct: `0o${bigVal.toString(8)}`,
        },
      };
    }
  }

  // 3. Check math expression
  const mathVal = evaluateSafeMath(trimmed);
  if (mathVal !== null) {
    const resStr = formatNumberClean(mathVal);
    let bases: SelectionInsight["bases"];
    if (Number.isInteger(mathVal) && mathVal >= 0 && mathVal <= Number.MAX_SAFE_INTEGER) {
      const bi = BigInt(mathVal);
      bases = {
        hex: `0x${bi.toString(16).toUpperCase()}`,
        dec: bi.toString(10),
        bin: groupBin(bi.toString(2)),
        oct: `0o${bi.toString(8)}`,
      };
    }
    return {
      kind: "math",
      input: trimmed,
      mathResult: resStr,
      bases,
    };
  }

  return null;
}
