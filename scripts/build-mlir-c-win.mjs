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
const dialectDir = path.join(rootDir, "native", "dialect");
const objDir = path.join(binDir, "rype-dialect-objs");
fs.mkdirSync(binDir, { recursive: true });
fs.mkdirSync(objDir, { recursive: true });

const msysRoot = (process.env.MSYS2_UCRT64_ROOT || "C:\\msys64\\ucrt64").replace(/\//g, "\\");
const msysBin = path.join(msysRoot, "bin");
const msysInclude = path.join(msysRoot, "include");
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
  "mlirRegisterRypeDialect",
  "mlirRegisterRypePasses",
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

function getLatestMtime(dir) {
  if (!fs.existsSync(dir)) return 0;
  let max = 0;
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    const st = fs.statSync(full);
    if (st.mtimeMs > max) max = st.mtimeMs;
  }
  return max;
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
const dialectFiles = fs.readdirSync(dialectDir).filter((f) => f.endsWith(".cpp")).sort();
const latestDialectMtime = getLatestMtime(dialectDir);

// 1. Yerel bin/libMLIR-C.dll tüm 26 sembolü (rype.* dahil) içeriyor ve kaynaklardan güncelse tekrar bağlama
if (!forceRebuild && fs.existsSync(outDll) && fs.statSync(outDll).mtimeMs >= latestDialectMtime) {
  const existingExports = getExportSet(outDll);
  if (hasAllRequired(existingExports)) {
    if (!fs.existsSync(outImp)) {
      const defPath = writeImportLib(outImp);
      fs.unlinkSync(defPath);
    }
    console.log(`✓ [build-mlir-c-win] Mevcut ${outDll} (${fs.statSync(outDll).size} B) tüm ${REQUIRED_EXPORTS.length} sembolü içeriyor (güncel).`);
    process.exit(0);
  }
}

// 2. native/dialect/*.cpp kaynaklarını derle
console.log(`[build-mlir-c-win] native/dialect (${dialectFiles.length} dosya) derleniyor...`);
const dialectObjs = [];
for (const file of dialectFiles) {
  const srcPath = path.join(dialectDir, file);
  const objPath = path.join(objDir, file.replace(/\.cpp$/, ".o"));
  execFileSync(
    clangxx,
    [
      "-std=c++17",
      "-O2",
      "-fno-rtti",
      "-fno-exceptions",
      `-I${msysInclude}`,
      `-I${dialectDir}`,
      "-c", srcPath,
      "-o", objPath,
    ],
    { stdio: "inherit", env }
  );
  dialectObjs.push(objPath.replace(/\\/g, "/"));
}

// 3. UCRT64 libMLIR*.a + rype dialect nesneleri -> tek bin/libMLIR-C.dll (tek MLIR/TypeID örneği)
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
  ...dialectObjs,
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
