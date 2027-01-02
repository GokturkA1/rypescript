// scripts/build-node-lib-win.mjs
// Windows PE DLL (.node) linkleme için process.execPath (node.exe) export tablosundan
// bin/libnode.a import kütüphanesini üretir. Linux/macOS üzerinde sessizce atlanır.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

if (process.platform !== "win32") {
  console.log("[build-node-lib-win] Windows dışı platform; atlanıyor.");
  process.exit(0);
}

const forceRebuild = process.argv.includes("--force");
const rootDir = process.cwd();
const binDir = path.join(rootDir, "bin");
fs.mkdirSync(binDir, { recursive: true });

const outLib = path.join(binDir, "libnode.a");
if (!forceRebuild && fs.existsSync(outLib) && fs.statSync(outLib).size > 0) {
  console.log(`✓ [build-node-lib-win] Mevcut ${outLib} (${fs.statSync(outLib).size} B) hazır.`);
  process.exit(0);
}

const msysRoot = (process.env.MSYS2_UCRT64_ROOT || "C:\\msys64\\ucrt64").replace(/\//g, "\\");
const msysBin = path.join(msysRoot, "bin");
const objdump = path.join(msysBin, "llvm-objdump.exe");
const dlltool = path.join(msysBin, "llvm-dlltool.exe");
const env = { ...process.env, PATH: `${msysBin};${process.env.PATH || ""}` };

const nodeExe = process.execPath;
if (!fs.existsSync(nodeExe)) {
  console.error(`Hata: node.exe bulunamadı: ${nodeExe}`);
  process.exit(1);
}

const dump = execFileSync(objdump, ["-p", nodeExe], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  env,
});

const symbols = [];
const seen = new Set();
for (const line of dump.split(/\r?\n/)) {
  const m = line.match(/^\s*\d+\s+0x[0-9a-fA-F]+\s+((?:napi_|node_api_|uv_)\S+)/);
  if (m && !seen.has(m[1])) {
    seen.add(m[1]);
    symbols.push(m[1]);
  }
}

if (!seen.has("napi_get_cb_info")) {
  console.error(`Hata: ${nodeExe} export tablosunda napi_* sembolleri bulunamadı.`);
  process.exit(1);
}

const defPath = path.join(binDir, "libnode.def");
fs.writeFileSync(
  defPath,
  [
    "LIBRARY node.exe",
    "EXPORTS",
    ...symbols.map((s) => `  ${s}`),
    "",
  ].join("\n"),
  "utf8"
);

execFileSync(dlltool, ["-d", defPath, "-l", outLib, "-m", "i386:x86-64"], {
  stdio: "inherit",
  env,
});
try { fs.unlinkSync(defPath); } catch {}

console.log(`✓ [build-node-lib-win] ${outLib} (${fs.statSync(outLib).size} B, ${symbols.length} exports)`);
