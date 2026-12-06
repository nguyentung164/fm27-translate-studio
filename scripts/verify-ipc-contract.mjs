import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const LIB_RS = path.join(ROOT, "src-tauri", "src", "lib.rs");
const API_TS = path.join(ROOT, "src", "lib", "api.ts");
const SRC_DIR = path.join(ROOT, "src");

function snakeToCamel(s) {
  return s.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

function parseRustCommands(src) {
  const commands = new Map();
  // Match #[tauri::command] followed by optional #[allow(...)] and (async)? fn name(params)
  const fnRe =
    /#\[tauri::command\](?:\s*#\[[^\]]+\])*\s*(?:pub\s+)?(?:async\s+)?fn\s+([a-zA-Z0-9_]+)\s*\(([\s\S]*?)\)\s*(?:->|\{)/g;
  let m;
  while ((m = fnRe.exec(src)) !== null) {
    const name = m[1];
    const rawParams = m[2];
    const params = [];
    // Split top-level comma-separated parameters (respecting nested <>/()/[])
    let depth = 0;
    let cur = "";
    const parts = [];
    for (const ch of rawParams) {
      if (ch === "<" || ch === "(" || ch === "[") depth++;
      else if (ch === ">" || ch === ")" || ch === "]") depth--;
      if (ch === "," && depth === 0) {
        parts.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) parts.push(cur);

    for (const part of parts) {
      const cleaned = part.replace(/\/\/[^\n]*/g, "").trim();
      if (!cleaned) continue;
      const colonIdx = cleaned.indexOf(":");
      if (colonIdx === -1) continue;
      const rawName = cleaned.slice(0, colonIdx).trim().replace(/^mut\s+/, "");
      const rawType = cleaned.slice(colonIdx + 1).trim();
      // Skip injected Tauri parameters
      if (
        rawType.startsWith("State<") ||
        rawType.startsWith("tauri::State<") ||
        rawType === "AppHandle" ||
        rawType === "tauri::AppHandle" ||
        rawType === "Window" ||
        rawType === "WebviewWindow"
      ) {
        continue;
      }
      const optional = rawType.startsWith("Option<");
      params.push({
        rustName: rawName,
        jsName: snakeToCamel(rawName),
        optional,
        type: rawType,
      });
    }
    commands.set(name, params);
  }

  // Parse invoke_handler(tauri::generate_handler![ ... ])
  const handlerMatch = src.match(/generate_handler!\s*\[([\s\S]*?)\]/);
  const registered = new Set();
  if (handlerMatch) {
    for (const tok of handlerMatch[1].split(",")) {
      const id = tok.replace(/\/\/[^\n]*/g, "").trim();
      if (id) registered.add(id);
    }
  }
  return { commands, registered };
}

function parseApiInvocations(src) {
  const calls = [];
  // Match invoke<...>("cmd_name") or invoke<...>("cmd_name", { ... }) or invoke<...>("cmd_name", params)
  const invRe = /invoke(?:<[\s\S]*?>)?\s*\(\s*["']([a-zA-Z0-9_]+)["']\s*(?:,\s*([\s\S]*?))?\)/g;
  // Walk balanced parentheses properly instead of naive regex
  let idx = 0;
  while ((idx = src.indexOf("invoke", idx)) !== -1) {
    const prev = idx > 0 ? src[idx - 1] : " ";
    if (/[a-zA-Z0-9_$]/.test(prev)) {
      idx += 6;
      continue;
    }
    let pos = idx + 6;
    while (pos < src.length && /\s/.test(src[pos])) pos++;
    // Optional generic <...>
    if (src[pos] === "<") {
      let g = 1;
      pos++;
      while (pos < src.length && g > 0) {
        if (src[pos] === "<") g++;
        else if (src[pos] === ">") g--;
        pos++;
      }
      while (pos < src.length && /\s/.test(src[pos])) pos++;
    }
    if (src[pos] !== "(") {
      idx = pos;
      continue;
    }
    // Extract balanced (...)
    let pDepth = 1;
    const startArgs = pos + 1;
    pos++;
    let inStr = null;
    while (pos < src.length && pDepth > 0) {
      const ch = src[pos];
      if (inStr) {
        if (ch === "\\" && pos + 1 < src.length) pos++;
        else if (ch === inStr) inStr = null;
      } else {
        if (ch === '"' || ch === "'" || ch === "`") inStr = ch;
        else if (ch === "(") pDepth++;
        else if (ch === ")") pDepth--;
      }
      pos++;
    }
    const inside = src.slice(startArgs, pos - 1).trim();
    const cmdMatch = inside.match(/^["']([a-zA-Z0-9_]+)["'](?:\s*,\s*([\s\S]+))?$/);
    if (cmdMatch) {
      const cmd = cmdMatch[1];
      const argExpr = cmdMatch[2]?.trim() ?? null;
      let keys = null; // null = dynamic variable passed directly (e.g. params)
      if (!argExpr) {
        keys = [];
      } else if (argExpr.startsWith("{") && argExpr.endsWith("}")) {
        keys = extractTopLevelObjectKeys(argExpr.slice(1, -1));
      }
      calls.push({ cmd, keys, argExpr });
    }
    idx = pos;
  }
  return calls;
}

function extractTopLevelObjectKeys(body) {
  const keys = [];
  let depth = 0;
  let cur = "";
  const parts = [];
  for (const ch of body) {
    if (ch === "{" || ch === "(" || ch === "[") depth++;
    else if (ch === "}" || ch === ")" || ch === "]") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur);
  for (const part of parts) {
    const cleaned = part.replace(/\/\/[^\n]*/g, "").trim();
    if (!cleaned) continue;
    const m = cleaned.match(/^([a-zA-Z0-9_]+)\s*(?::|$)/);
    if (m) keys.push(m[1]);
  }
  return keys;
}

function walkFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(ts|tsx)$/.test(ent.name)) out.push(full);
  }
  return out;
}

const rustSrc = fs.readFileSync(LIB_RS, "utf8");
const apiSrc = fs.readFileSync(API_TS, "utf8");

const { commands, registered } = parseRustCommands(rustSrc);
const apiCalls = parseApiInvocations(apiSrc);

const errors = [];
const warnings = [];

// 1. Every #[tauri::command] must be registered in generate_handler![]
for (const cmd of commands.keys()) {
  if (!registered.has(cmd)) {
    errors.push(`Rust command "${cmd}" is defined with #[tauri::command] but NOT registered in generate_handler![]`);
  }
}
for (const reg of registered) {
  if (!commands.has(reg)) {
    errors.push(`Handler "${reg}" is listed in generate_handler![] but has no #[tauri::command] fn`);
  }
}

// 2. Every api.ts invoke(...) must match registered Rust command & parameter names
const invokedSet = new Set();
for (const call of apiCalls) {
  invokedSet.add(call.cmd);
  if (!registered.has(call.cmd)) {
    errors.push(`Frontend api.ts invokes "${call.cmd}" which is NOT registered in Rust generate_handler![]`);
    continue;
  }
  const expectedParams = commands.get(call.cmd) || [];
  if (call.keys === null) {
    // Variable object passed directly (like applyFmPatch(params)) — acceptable if command takes params
    continue;
  }
  const expectedByJs = new Map(expectedParams.map((p) => [p.jsName, p]));
  for (const k of call.keys) {
    if (!expectedByJs.has(k)) {
      errors.push(
        `Frontend api.ts passes unknown arg "${k}" to "${call.cmd}" (Rust expects: [${expectedParams
          .map((p) => p.jsName)
          .join(", ")}])`
      );
    }
  }
  for (const p of expectedParams) {
    if (!p.optional && !call.keys.includes(p.jsName)) {
      errors.push(
        `Frontend api.ts is missing REQUIRED arg "${p.jsName}" (Rust "${p.rustName}: ${p.type}") for "${call.cmd}"`
      );
    }
  }
}

// 3. Check for stray invoke() calls outside api.ts
for (const file of walkFiles(SRC_DIR)) {
  if (path.resolve(file) === path.resolve(API_TS)) continue;
  const content = fs.readFileSync(file, "utf8");
  const stray = parseApiInvocations(content);
  for (const s of stray) {
    if (!registered.has(s.cmd)) {
      errors.push(`Stray invoke("${s.cmd}") in ${path.relative(ROOT, file)} is not registered in Rust`);
    } else {
      warnings.push(`Direct invoke("${s.cmd}") found in ${path.relative(ROOT, file)} (prefer src/lib/api.ts)`);
    }
  }
}

// 4. Warn if any Rust command is never called by api.ts
for (const cmd of registered) {
  if (!invokedSet.has(cmd)) {
    warnings.push(`Rust command "${cmd}" is registered but never invoked in src/lib/api.ts`);
  }
}

// 5. Verify Tauri 2 Window capabilities when onCloseRequested / destroy() are used
const capPath = path.join(ROOT, "src-tauri", "capabilities", "default.json");
if (fs.existsSync(capPath)) {
  const cap = JSON.parse(fs.readFileSync(capPath, "utf8"));
  const perms = new Set(cap.permissions || []);
  const allSrc = walkFiles(SRC_DIR)
    .map((f) => fs.readFileSync(f, "utf8"))
    .join("\n");
  if ((allSrc.includes("onCloseRequested(") || allSrc.includes(".destroy(")) && !perms.has("core:window:allow-destroy")) {
    errors.push(
      'Frontend uses onCloseRequested() or window.destroy(), but "core:window:allow-destroy" is missing from src-tauri/capabilities/default.json!'
    );
  }
  if (allSrc.includes(".close()") && !perms.has("core:window:allow-close")) {
    errors.push(
      'Frontend uses window.close(), but "core:window:allow-close" is missing from src-tauri/capabilities/default.json!'
    );
  }
}

console.log(
  `IPC Contract Check: ${commands.size} Rust commands, ${registered.size} registered, ${apiCalls.length} frontend calls.`
);
if (warnings.length > 0) {
  for (const w of warnings) console.warn("  WARN:", w);
}
if (errors.length > 0) {
  for (const e of errors) console.error("  ERROR:", e);
  process.exit(1);
}
console.log("IPC Contract Check: PASS (100% matched!)");
