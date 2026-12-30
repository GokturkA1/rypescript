// scripts/build-oxc.mjs
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const binDir = path.join(rootDir, "bin");
const manifestPath = path.join(rootDir, "oxc-parser", "Cargo.toml");
const targetDir = process.env.OXC_TARGET_DIR
  ? path.resolve(rootDir, process.env.OXC_TARGET_DIR)
  : path.join(binDir, "oxc-target");

if (!fs.existsSync(manifestPath)) {
  console.error(`Hata: oxc-parser Cargo.toml bulunamadı: ${manifestPath}`);
  process.exit(1);
}
fs.mkdirSync(binDir, { recursive: true });

console.log(`[build-oxc] Derleniyor (--target-dir ${targetDir})...`);
execFileSync("cargo", [
  "build",
  "--release",
  "--manifest-path", manifestPath,
  "--target-dir", targetDir,
], { stdio: "inherit" });

const releaseDir = path.join(targetDir, "release");

if (process.platform === "win32") {
  const msysRoot = (process.env.MSYS2_UCRT64_ROOT || "C:\\msys64\\ucrt64").replace(/\//g, "\\");
  const msysBin = path.join(msysRoot, "bin");
  const dlltool = path.join(msysBin, "llvm-dlltool.exe");
  const readobj = path.join(msysBin, "llvm-readobj.exe");

  const srcDll = path.join(releaseDir, "oxc_parser.dll");
  if (!fs.existsSync(srcDll)) {
    console.error(`Hata: Derlenen oxc_parser.dll bulunamadı: ${srcDll}`);
    process.exit(1);
  }
  const dstDll = path.join(binDir, "oxc_parser.dll");
  const dstImp = path.join(binDir, "liboxc_parser.dll.a");
  const defPath = path.join(binDir, "oxc_parser.def");

  fs.copyFileSync(srcDll, dstDll);

  const env = { ...process.env, PATH: `${msysBin};${process.env.PATH || ""}` };
  const dump = execFileSync(readobj, ["--coff-exports", dstDll], { encoding: "utf8", env });
  const exports = [];
  for (const line of dump.split(/\r?\n/)) {
    const m = line.match(/Name:\s+(\S+)/);
    if (m && m[1].startsWith("oxc_")) exports.push(m[1]);
  }
  if (!exports.includes("oxc_parse") || !exports.includes("oxc_parse_with_options") || !exports.includes("oxc_free_string")) {
    console.error(`Hata: oxc_parser.dll beklenen export'ları içermiyor: ${exports.join(", ")}`);
    process.exit(1);
  }
  const defContent = [
    "LIBRARY oxc_parser.dll",
    "EXPORTS",
    ...exports.sort().map((s) => `  ${s}`),
    "",
  ].join("\n");
  fs.writeFileSync(defPath, defContent, "utf8");
  execFileSync(dlltool, ["-d", defPath, "-l", dstImp, "-m", "i386:x86-64"], { stdio: "inherit", env });
  fs.unlinkSync(defPath);

  console.log(`✓ [build-oxc] ${dstDll} (${fs.statSync(dstDll).size} B)`);
  console.log(`✓ [build-oxc] ${dstImp} (${fs.statSync(dstImp).size} B, ${exports.length} exports)`);
} else {
  const srcSo = path.join(releaseDir, "liboxc_parser.so");
  const srcA = path.join(releaseDir, "liboxc_parser.a");
  if (!fs.existsSync(srcSo) && !fs.existsSync(srcA)) {
    console.error(`Hata: ${releaseDir} altında liboxc_parser.so/.a bulunamadı.`);
    process.exit(1);
  }
  if (fs.existsSync(srcSo)) {
    const dstSo = path.join(binDir, "liboxc_parser.so");
    fs.copyFileSync(srcSo, dstSo);
    console.log(`✓ [build-oxc] ${dstSo} (${fs.statSync(dstSo).size} B)`);
  }
  if (fs.existsSync(srcA)) {
    const dstA = path.join(binDir, "liboxc_parser.a");
    fs.copyFileSync(srcA, dstA);
    console.log(`✓ [build-oxc] ${dstA} (${fs.statSync(dstA).size} B)`);
  }
}
