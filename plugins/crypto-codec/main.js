// Offline Codec & Crypto v1.0.0 — 100% local, zero-dependency official NotePadPro plugin (MIT)

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: false });

function bytesToBase64(bytes, pad = true, urlSafe = false) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  let out = btoa(bin);
  if (urlSafe) out = out.replace(/\+/g, "-").replace(/\//g, "_");
  if (!pad) out = out.replace(/=+$/, "");
  return out;
}

function base64ToBytes(raw) {
  let cleaned = raw.trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  while (cleaned.length % 4 !== 0) cleaned += "=";
  const bin = atob(cleaned);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(raw) {
  const clean = raw.trim().replace(/^0x/i, "").replace(/[\s:-]+/g, "");
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error("无效的 Hex 十六进制字符串");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

// Compact RFC 1321 MD5 (UTF-8 input -> lowercase hex)
function md5Hex(str) {
  const msg = textEncoder.encode(str);
  const bitLen = msg.length * 8;
  const paddedLen = ((msg.length + 8) >> 6) * 64 + 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, bitLen >>> 0, true);
  dv.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }

  for (let off = 0; off < paddedLen; off += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const tmp = D;
      D = C;
      C = B;
      const sum = (A + F + K[i] + M[g]) >>> 0;
      B = (B + ((sum << s[i]) | (sum >>> (32 - s[i])))) >>> 0;
      A = tmp;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, a0, true);
  outDv.setUint32(4, b0, true);
  outDv.setUint32(8, c0, true);
  outDv.setUint32(12, d0, true);
  return bytesToHex(out);
}

async function shaHex(alg, str) {
  const digest = await crypto.subtle.digest(alg, textEncoder.encode(str));
  return bytesToHex(new Uint8Array(digest));
}

async function deriveAesKey(password, salt, algName, usage) {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    baseKey,
    { name: algName, length: 256 },
    false,
    usage
  );
}

async function aesEncrypt(plain, password, mode) {
  if (!password) throw new Error("请输入加密密钥 / 口令");
  const algName = mode === "AES-CBC" ? "AES-CBC" : "AES-GCM";
  const ivLen = algName === "AES-CBC" ? 16 : 12;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(ivLen));
  const key = await deriveAesKey(password, salt, algName, ["encrypt"]);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: algName, iv }, key, textEncoder.encode(plain))
  );
  const packed = new Uint8Array(16 + ivLen + cipher.length);
  packed.set(salt, 0);
  packed.set(iv, 16);
  packed.set(cipher, 16 + ivLen);
  return bytesToBase64(packed, true, false);
}

async function aesDecrypt(b64, password, mode) {
  if (!password) throw new Error("请输入解密密钥 / 口令");
  const algName = mode === "AES-CBC" ? "AES-CBC" : "AES-GCM";
  const ivLen = algName === "AES-CBC" ? 16 : 12;
  const packed = base64ToBytes(b64);
  if (packed.length <= 16 + ivLen) throw new Error("密文长度不合法");
  const salt = packed.subarray(0, 16);
  const iv = packed.subarray(16, 16 + ivLen);
  const cipher = packed.subarray(16 + ivLen);
  const key = await deriveAesKey(password, salt, algName, ["decrypt"]);
  try {
    const plain = await crypto.subtle.decrypt({ name: algName, iv }, key, cipher);
    return textDecoder.decode(plain);
  } catch {
    throw new Error("解密失败：密钥错误、算法模式不匹配或密文已损坏");
  }
}

function decodeJwtOffline(raw) {
  const parts = raw.trim().split(".");
  if (parts.length < 2) throw new Error("不是合法的 JWT（需包含 Header.Payload）");
  const header = JSON.parse(textDecoder.decode(base64ToBytes(parts[0])));
  const payload = JSON.parse(textDecoder.decode(base64ToBytes(parts[1])));
  const notes = {};
  for (const k of ["iat", "exp", "nbf"]) {
    if (typeof payload[k] === "number") {
      notes[k] = new Date(payload[k] * 1000).toLocaleString();
    }
  }
  return JSON.stringify(
    {
      header,
      payload,
      ...(Object.keys(notes).length ? { _timestampsLocal: notes } : {}),
      signaturePresent: Boolean(parts[2]),
    },
    null,
    2
  );
}

function unicodeEncode(str) {
  let out = "";
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (cp > 0x7f) {
      if (cp <= 0xffff) {
        out += "\\u" + cp.toString(16).padStart(4, "0");
      } else {
        const hi = Math.floor((cp - 0x10000) / 0x400) + 0xd800;
        const lo = ((cp - 0x10000) % 0x400) + 0xdc00;
        out += "\\u" + hi.toString(16) + "\\u" + lo.toString(16);
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function unicodeDecode(str) {
  return str.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function htmlEncode(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function htmlDecode(str) {
  const el = document.createElement("textarea");
  el.innerHTML = str;
  return el.value;
}

export function activate(api) {
  const isZh = api.isZh;
  let pendingInput = "";

  const openTool = (prefill) => {
    const sel = prefill !== undefined ? prefill : api.editor.getSelection();
    if (sel) pendingInput = sel;
    api.ui.openPanel("crypto-codec-panel");
  };

  api.ui.registerToolbarAction({
    id: "open-crypto-codec",
    label: isZh ? "离线编解码与加解密" : "Offline Codec & Crypto",
    icon: "crypto",
    onClick: () => openTool(),
  });

  api.ui.registerContextMenuAction({
    id: "ctx-open-crypto",
    label: isZh ? "编解码 / 加解密选中内容..." : "Codec / Crypto Selection...",
    icon: "crypto",
    scopes: ["editor"],
    onClick: () => openTool(),
  });

  api.ui.registerContextMenuAction({
    id: "ctx-b64-encode",
    label: isZh ? "Base64 编码替换选区" : "Base64 Encode Selection",
    icon: "crypto",
    scopes: ["editor"],
    onClick: () => {
      const sel = api.editor.getSelection();
      if (!sel) {
        api.ui.notify(isZh ? "请先选中需要编码的文本" : "Select text first");
        return;
      }
      const out = bytesToBase64(textEncoder.encode(sel), true, false);
      if (api.editor.replaceSelection(out)) {
        api.ui.notify(isZh ? "已完成 Base64 编码并替换选区" : "Encoded selection to Base64");
      }
    },
  });

  api.ui.registerContextMenuAction({
    id: "ctx-b64-decode",
    label: isZh ? "Base64 解码替换选区" : "Base64 Decode Selection",
    icon: "crypto",
    scopes: ["editor"],
    onClick: () => {
      const sel = api.editor.getSelection();
      if (!sel) {
        api.ui.notify(isZh ? "请先选中需要解码的 Base64 文本" : "Select Base64 text first");
        return;
      }
      try {
        const out = textDecoder.decode(base64ToBytes(sel));
        if (api.editor.replaceSelection(out)) {
          api.ui.notify(isZh ? "已完成 Base64 解码并替换选区" : "Decoded Base64 selection");
        }
      } catch (err) {
        api.ui.notify((isZh ? "Base64 解码失败：" : "Base64 decode failed: ") + err.message);
      }
    },
  });

  api.ui.registerContextMenuAction({
    id: "ctx-url-decode",
    label: isZh ? "URL 解码替换选区" : "URL Decode Selection",
    icon: "crypto",
    scopes: ["editor"],
    onClick: () => {
      const sel = api.editor.getSelection();
      if (!sel) {
        api.ui.notify(isZh ? "请先选中需要解码的 URL 文本" : "Select URL text first");
        return;
      }
      try {
        const out = decodeURIComponent(sel);
        if (api.editor.replaceSelection(out)) {
          api.ui.notify(isZh ? "已完成 URL 解码并替换选区" : "Decoded URL selection");
        }
      } catch (err) {
        api.ui.notify((isZh ? "URL 解码失败：" : "URL decode failed: ") + err.message);
      }
    },
  });

  api.ui.registerPanel({
    id: "crypto-codec-panel",
    title: isZh ? "离线编解码与加解密" : "Offline Codec & Crypto",
    render: (container) => {
      const initialVal = pendingInput || api.editor.getSelection() || "";
      pendingInput = "";

      container.innerHTML = `
        <div class="np-cc-root">
          <div class="np-cc-header">
            <div class="np-cc-title">
              <span>🔐 ${isZh ? "离线编解码与加解密工作室" : "Offline Codec & Crypto Studio"}</span>
              <span class="np-cc-badge">${isZh ? "100% 本地离线 · 零上传" : "100% Offline"}</span>
            </div>
            <div class="np-cc-actions">
              <button class="np-cc-btn" data-act="pull-sel">${isZh ? "读取编辑器选区" : "Pull Selection"}</button>
              <button class="np-cc-btn" data-act="swap">${isZh ? "⇅ 互换输入输出" : "⇅ Swap"}</button>
              <button class="np-cc-btn" data-act="clear">${isZh ? "清空" : "Clear"}</button>
            </div>
          </div>

          <div class="np-cc-controls">
            <label>
              <span>${isZh ? "算法" : "Algorithm"}:</span>
              <select class="np-cc-select" data-el="alg">
                <option value="base64">Base64</option>
                <option value="url">URL</option>
                <option value="hex">Hex (十六进制)</option>
                <option value="unicode">Unicode (\\uXXXX)</option>
                <option value="html">HTML Entities</option>
                <option value="jwt">JWT ${isZh ? "离线解析" : "Decoder"}</option>
                <option value="md5">MD5 ${isZh ? "哈希" : "Hash"}</option>
                <option value="sha1">SHA-1 ${isZh ? "哈希" : "Hash"}</option>
                <option value="sha256">SHA-256 ${isZh ? "哈希" : "Hash"}</option>
                <option value="sha512">SHA-512 ${isZh ? "哈希" : "Hash"}</option>
                <option value="aes-gcm">AES-256-GCM (PBKDF2)</option>
                <option value="aes-cbc">AES-256-CBC (PBKDF2)</option>
              </select>
            </label>

            <label data-wrap="op">
              <span>${isZh ? "操作" : "Mode"}:</span>
              <select class="np-cc-select" data-el="op">
                <option value="encode">${isZh ? "编码 / 加密" : "Encode / Encrypt"}</option>
                <option value="decode">${isZh ? "解码 / 解密" : "Decode / Decrypt"}</option>
              </select>
            </label>

            <label data-wrap="b64-opts">
              <input type="checkbox" data-el="pad" checked />
              <span>${isZh ? "包含 '=' 填充" : "Include '=' padding"}</span>
            </label>
            <label data-wrap="b64-opts">
              <input type="checkbox" data-el="urlsafe" />
              <span>URL-Safe</span>
            </label>

            <label data-wrap="pwd" style="display:none">
              <span>${isZh ? "密钥口令" : "Password"}:</span>
              <input type="password" class="np-cc-input" data-el="pwd" placeholder="${isZh ? "输入加密/解密口令..." : "Enter passphrase..."}" style="width:180px" />
            </label>
          </div>

          <div class="np-cc-body">
            <div class="np-cc-pane">
              <div class="np-cc-pane-head">
                <span>${isZh ? "输入文本" : "Input"}</span>
                <span data-el="in-len">0</span>
              </div>
              <textarea class="np-cc-textarea" data-el="input" placeholder="${isZh ? "在此粘贴待处理文本，或点击右上角「读取编辑器选区」..." : "Paste text here or click Pull Selection..."}"></textarea>
            </div>
            <div class="np-cc-pane">
              <div class="np-cc-pane-head">
                <span>${isZh ? "输出结果" : "Output"}</span>
                <span data-el="out-len">0</span>
              </div>
              <textarea class="np-cc-textarea" data-el="output" readonly placeholder="${isZh ? "执行后结果将显示在此处..." : "Result will appear here..."}"></textarea>
            </div>
          </div>

          <div class="np-cc-footer">
            <div class="np-cc-status" data-el="status">${isZh ? "就绪（全部运算仅在本地内存完成）" : "Ready (all computation runs locally)"}</div>
            <div class="np-cc-actions">
              <button class="np-cc-btn np-cc-btn-primary" data-act="run">${isZh ? "执行" : "Execute"}</button>
              <button class="np-cc-btn" data-act="copy">${isZh ? "复制到剪贴板" : "Copy Result"}</button>
              <button class="np-cc-btn" data-act="replace">${isZh ? "替换编辑器选区" : "Replace Selection"}</button>
            </div>
          </div>
        </div>
      `;

      const $ = (sel) => container.querySelector(sel);
      const algEl = $('[data-el="alg"]');
      const opEl = $('[data-el="op"]');
      const padEl = $('[data-el="pad"]');
      const urlSafeEl = $('[data-el="urlsafe"]');
      const pwdEl = $('[data-el="pwd"]');
      const inputEl = $('[data-el="input"]');
      const outputEl = $('[data-el="output"]');
      const statusEl = $('[data-el="status"]');
      const inLenEl = $('[data-el="in-len"]');
      const outLenEl = $('[data-el="out-len"]');

      inputEl.value = initialVal;
      inLenEl.textContent = String(initialVal.length);

      const syncVisibility = () => {
        const alg = algEl.value;
        const isOneWay = alg === "jwt" || alg === "md5" || alg === "sha1" || alg === "sha256" || alg === "sha512";
        const isAes = alg === "aes-gcm" || alg === "aes-cbc";
        $('[data-wrap="op"]').style.display = isOneWay ? "none" : "inline-flex";
        container.querySelectorAll('[data-wrap="b64-opts"]').forEach((el) => {
          el.style.display = alg === "base64" && opEl.value === "encode" ? "inline-flex" : "none";
        });
        $('[data-wrap="pwd"]').style.display = isAes ? "inline-flex" : "none";
      };

      const setStatus = (msg, cls = "") => {
        statusEl.textContent = msg;
        statusEl.className = "np-cc-status" + (cls ? " " + cls : "");
      };

      const execute = async () => {
        const alg = algEl.value;
        const op = opEl.value;
        const src = inputEl.value;
        try {
          let result = "";
          if (alg === "base64") {
            result =
              op === "encode"
                ? bytesToBase64(textEncoder.encode(src), padEl.checked, urlSafeEl.checked)
                : textDecoder.decode(base64ToBytes(src));
          } else if (alg === "url") {
            result = op === "encode" ? encodeURIComponent(src) : decodeURIComponent(src);
          } else if (alg === "hex") {
            result =
              op === "encode"
                ? bytesToHex(textEncoder.encode(src))
                : textDecoder.decode(hexToBytes(src));
          } else if (alg === "unicode") {
            result = op === "encode" ? unicodeEncode(src) : unicodeDecode(src);
          } else if (alg === "html") {
            result = op === "encode" ? htmlEncode(src) : htmlDecode(src);
          } else if (alg === "jwt") {
            result = decodeJwtOffline(src);
          } else if (alg === "md5") {
            result = md5Hex(src);
          } else if (alg === "sha1") {
            result = await shaHex("SHA-1", src);
          } else if (alg === "sha256") {
            result = await shaHex("SHA-256", src);
          } else if (alg === "sha512") {
            result = await shaHex("SHA-512", src);
          } else if (alg === "aes-gcm" || alg === "aes-cbc") {
            const mode = alg === "aes-cbc" ? "AES-CBC" : "AES-GCM";
            result =
              op === "encode"
                ? await aesEncrypt(src, pwdEl.value, mode)
                : await aesDecrypt(src, pwdEl.value, mode);
          }
          outputEl.value = result;
          outLenEl.textContent = String(result.length);
          setStatus(isZh ? "完成。" : "Done.", "ok");
        } catch (err) {
          setStatus(err instanceof Error ? err.message : String(err), "err");
        }
      };

      algEl.addEventListener("change", syncVisibility);
      opEl.addEventListener("change", syncVisibility);
      inputEl.addEventListener("input", () => {
        inLenEl.textContent = String(inputEl.value.length);
      });
      syncVisibility();

      container.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-act]");
        if (!btn) return;
        const act = btn.getAttribute("data-act");
        if (act === "run") {
          execute();
        } else if (act === "pull-sel") {
          const sel = api.editor.getSelection();
          if (sel) {
            inputEl.value = sel;
            inLenEl.textContent = String(sel.length);
            setStatus(isZh ? "已读取当前编辑器选区" : "Pulled editor selection", "ok");
          } else {
            setStatus(isZh ? "当前编辑器未选中任何文本" : "No text selected in editor");
          }
        } else if (act === "swap") {
          const prevOut = outputEl.value;
          outputEl.value = inputEl.value;
          inputEl.value = prevOut;
          inLenEl.textContent = String(inputEl.value.length);
          outLenEl.textContent = String(outputEl.value.length);
        } else if (act === "clear") {
          inputEl.value = "";
          outputEl.value = "";
          inLenEl.textContent = "0";
          outLenEl.textContent = "0";
          setStatus(isZh ? "已清空" : "Cleared");
        } else if (act === "copy") {
          if (!outputEl.value) return;
          navigator.clipboard?.writeText(outputEl.value).then(
            () => setStatus(isZh ? "已复制到剪贴板" : "Copied to clipboard", "ok"),
            () => setStatus(isZh ? "复制失败" : "Copy failed", "err")
          );
        } else if (act === "replace") {
          if (!outputEl.value) {
            setStatus(isZh ? "请先点击「执行」生成结果" : "Run execute first");
            return;
          }
          if (api.editor.replaceSelection(outputEl.value)) {
            setStatus(isZh ? "已替换编辑器当前选区" : "Replaced editor selection", "ok");
          } else {
            setStatus(isZh ? "未能替换：请先在可编辑标签页中定位光标或选区" : "No editable editor active", "err");
          }
        }
      });
    },
  });
}
