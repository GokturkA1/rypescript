// scripts/build-mlir-c-win.mjs
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

if (process.platform !== "win32") {
  console.log("[build-mlir-c-win] Windows dışı platform; atlanıyor.");
  process.exit(0);
}

const forceRebuild = process.argv.includes("--force");
const rootDir = process.cwd();
const binDir = path.join(rootDir, "bin");
fs.mkdirSync(binDir, { recursive: true });

const msysRoot = (process.env.MSYS2_UCRT64_ROOT || "C:\\msys64\\ucrt64").replace(/\//g, "\\");
const msysBin = path.join(msysRoot, "bin");
const msysLib = path.join(msysRoot, "lib");
const clangxx = path.join(msysBin, "clang++.exe");
const dlltool = path.join(msysBin, "llvm-dlltool.exe");
const readobj = path.join(msysBin, "llvm-readobj.exe");
const env = { ...process.env, PATH: `${msysBin};${process.env.PATH || ""}` };

const REQUIRED_EXPORTS = [
  "mlirContextAppendDialectRegistry",
  "mlirContextAttachDiagnosticHandler",
  "mlirContextCreate",
  "mlirContextDestroy",
  "mlirContextDetachDiagnosticHandler",
  "mlirContextEnableMultithreading",
  "mlirContextLoadAllAvailableDialects",
  "mlirDiagnosticGetSeverity",
  "mlirDiagnosticPrint",
  "mlirDialectRegistryCreate",
  "mlirDialectRegistryDestroy",
  "mlirModuleCreateParse",
  "mlirModuleDestroy",
  "mlirModuleGetOperation",
  "mlirOpPassManagerAddPipeline",
  "mlirOperationVerify",
  "mlirPassManagerCreate",
  "mlirPassManagerDestroy",
  "mlirPassManagerGetAsOpPassManager",
  "mlirPassManagerRunOnOp",
  "mlirRegisterAllDialects",
  "mlirRegisterAllLLVMTranslations",
  "mlirRegisterAllPasses",
  "mlirTranslateModuleToLLVMIR",
];

function getExportSet(dllPath) {
  if (!fs.existsSync(dllPath)) return new Set();
  const dump = execFileSync(readobj, ["--coff-exports", dllPath], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    env,
  });
  const set = new Set();
  for (const line of dump.split(/\r?\n/)) {
    const m = line.match(/Name:\s+(\S+)/);
    if (m) set.add(m[1]);
  }
  return set;
}

function hasAllRequired(exportSet) {
  return REQUIRED_EXPORTS.every((sym) => exportSet.has(sym));
}

function writeImportLib(outImp) {
  const defPath = path.join(binDir, "libMLIR-C.def");
  const defContent = [
    "LIBRARY libMLIR-C.dll",
    "EXPORTS",
    ...REQUIRED_EXPORTS.map((s) => `  ${s}`),
    "",
  ].join("\n");
  fs.writeFileSync(defPath, defContent, "utf8");
  execFileSync(dlltool, ["-d", defPath, "-l", outImp, "-m", "i386:x86-64"], {
    stdio: "inherit",
    env,
  });
  return defPath;
}

const outDll = path.join(binDir, "libMLIR-C.dll");
const outImp = path.join(binDir, "libMLIR-C.dll.a");
const msysDll = path.join(msysBin, "libMLIR-C.dll");
const msysImp = path.join(msysLib, "libMLIR-C.dll.a");

// 1. MSYS2 UCRT64 libMLIR-C.dll tüm gerekli sembolleri dışa aktarıyorsa doğrudan kullan
const msysExports = getExportSet(msysDll);
if (!forceRebuild && hasAllRequired(msysExports)) {
  console.log(`[build-mlir-c-win] MSYS2 ${msysDll} tüm gerekli sembolleri içeriyor (${msysExports.size} export).`);
  if (fs.existsSync(msysImp)) {
    fs.copyFileSync(msysImp, outImp);
  } else {
    const defPath = writeImportLib(outImp);
    fs.unlinkSync(defPath);
  }
  fs.copyFileSync(msysDll, outDll);
  console.log(`✓ [build-mlir-c-win] ${outDll} ve ${outImp} hazır.`);
  process.exit(0);
}

// 2. Zaten yerel olarak üretilmiş geçerli bin/libMLIR-C.dll varsa tekrar bağlama
if (!forceRebuild && hasAllRequired(getExportSet(outDll))) {
  if (!fs.existsSync(outImp)) {
    const defPath = writeImportLib(outImp);
    fs.unlinkSync(defPath);
  }
  console.log(`✓ [build-mlir-c-win] Mevcut ${outDll} (${fs.statSync(outDll).size} B) tüm ${REQUIRED_EXPORTS.length} sembolü içeriyor.`);
  process.exit(0);
}

// 3. MSYS2 libMLIR-C.dll paketleme hatası (eksik export tablosu): UCRT64 libMLIR*.a arşivlerinden üret
console.log(
  `[build-mlir-c-win] MSYS2 libMLIR-C.dll eksik export içeriyor (${msysExports.size} export bulundu, ${REQUIRED_EXPORTS.length} gerekli). UCRT64 libMLIR*.a arşivlerinden derleniyor...`
);

let llvmImp = null;
const llvmMatches = fs.readdirSync(msysLib)
  .filter((f) => /^libLLVM(-\d+)?\.dll\.a$/i.test(f))
  .sort()
  .reverse();
if (llvmMatches.length > 0) llvmImp = path.join(msysLib, llvmMatches[0]);
if (!llvmImp) {
  console.error(`Hata: ${msysLib} altında libLLVM-*.dll.a bulunamadı.`);
  process.exit(1);
}

const mlirArchives = fs.readdirSync(msysLib)
  .filter((f) => /^libMLIR.*\.a$/i.test(f) && !f.toLowerCase().endsWith(".dll.a"))
  .sort()
  .map((f) => path.join(msysLib, f).replace(/\\/g, "/"));

if (mlirArchives.length === 0) {
  console.error(`Hata: ${msysLib} altında libMLIR*.a arşivleri bulunamadı.`);
  process.exit(1);
}

const defPath = path.join(binDir, "libMLIR-C.def");
const rspPath = path.join(binDir, "mlir_c_link.rsp");
fs.writeFileSync(
  defPath,
  [
    "LIBRARY libMLIR-C.dll",
    "EXPORTS",
    ...REQUIRED_EXPORTS.map((s) => `  ${s}`),
    "",
  ].join("\n"),
  "utf8"
);

const rspLines = [
  "-Wl,--start-group",
  ...mlirArchives,
  "-Wl,--end-group",
];
fs.writeFileSync(rspPath, rspLines.join("\n"), "utf8");

execFileSync(
  clangxx,
  [
    "-O2",
    "-shared",
    "-fuse-ld=lld",
    "-o", outDll,
    defPath,
    `@${rspPath}`,
    llvmImp,
    "-lws2_32",
    "-lole32",
    "-luuid",
    "-lntdll",
    "-lpthread",
  ],
  { stdio: "inherit", env }
);

execFileSync(dlltool, ["-d", defPath, "-l", outImp, "-m", "i386:x86-64"], {
  stdio: "inherit",
  env,
});

try { fs.unlinkSync(rspPath); } catch {}
try { fs.unlinkSync(defPath); } catch {}

const builtExports = getExportSet(outDll);
if (!hasAllRequired(builtExports)) {
  const missing = REQUIRED_EXPORTS.filter((s) => !builtExports.has(s));
  console.error(`Hata: Üretilen ${outDll} eksik semboller içeriyor: ${missing.join(", ")}`);
  process.exit(1);
}

console.log(`✓ [build-mlir-c-win] ${outDll} (${fs.statSync(outDll).size} B)`);
console.log(`✓ [build-mlir-c-win] ${outImp} (${fs.statSync(outImp).size} B, ${builtExports.size} exports)`);
