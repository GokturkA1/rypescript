// scripts/build-mlir-c-linux.mjs
// Linux: native/dialect/*.cpp + libMLIRCAPI*.a + libMLIR*.a -> bin/libMLIR-C.so (tek MLIR/TypeID örneği)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

if (process.platform === "win32") {
  console.log("[build-mlir-c-linux] Windows platformu; atlanıyor.");
  process.exit(0);
}

const rootDir = process.cwd();
const binDir = path.join(rootDir, "bin");
const dialectDir = path.join(rootDir, "native", "dialect");
const objDir = path.join(binDir, "rype-dialect-objs");
fs.mkdirSync(binDir, { recursive: true });
fs.mkdirSync(objDir, { recursive: true });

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

function findLlvmConfig() {
  if (process.env.LLVM_CONFIG) return process.env.LLVM_CONFIG;
  if (process.env.LLVM_VER) return `llvm-config-${process.env.LLVM_VER}`;
  for (const name of ["llvm-config", "llvm-config-23", "llvm-config-22", "llvm-config-21", "llvm-config-20"]) {
    try {
      execFileSync(name, ["--version"], { stdio: "ignore" });
      return name;
    } catch {}
  }
  throw new Error("llvm-config bulunamadı (LLVM_CONFIG veya LLVM_VER ayarlayın).");
}

const llvmConfig = findLlvmConfig();
const llvmVer = execFileSync(llvmConfig, ["--version"], { encoding: "utf8" }).trim().split(".")[0];
const llvmInclude = execFileSync(llvmConfig, ["--includedir"], { encoding: "utf8" }).trim();
const llvmLibDir = process.env.LLVM_LIB_DIR || execFileSync(llvmConfig, ["--libdir"], { encoding: "utf8" }).trim();
const cxx = process.env.CXX || `clang++-${llvmVer}`;
const llvmLibName = process.env.LLVM_LIB_NAME || `LLVM-${llvmVer}`;

const dialectFiles = fs.readdirSync(dialectDir).filter((f) => f.endsWith(".cpp")).sort();
console.log(`[build-mlir-c-linux] LLVM ${llvmVer}, CXX=${cxx}, native/dialect (${dialectFiles.length} dosya) derleniyor...`);

const dialectObjs = [];
for (const file of dialectFiles) {
  const srcPath = path.join(dialectDir, file);
  const objPath = path.join(objDir, file.replace(/\.cpp$/, ".o"));
  execFileSync(
    cxx,
    [
      "-std=c++17",
      "-O2",
      "-fPIC",
      "-fno-rtti",
      "-fno-exceptions",
      `-I${llvmInclude}`,
      `-I${dialectDir}`,
      "-c", srcPath,
      "-o", objPath,
    ],
    { stdio: "inherit" }
  );
  dialectObjs.push(objPath);
}

const allEntries = fs.readdirSync(llvmLibDir);
const capiArchives = allEntries
  .filter((f) => /^libMLIRCAPI.*\.a$/.test(f))
  .sort()
  .map((f) => path.join(llvmLibDir, f));
const mlirArchives = allEntries
  .filter((f) => /^libMLIR.*\.a$/.test(f))
  .sort()
  .map((f) => path.join(llvmLibDir, f));

if (capiArchives.length === 0 || mlirArchives.length === 0) {
  throw new Error(`${llvmLibDir} altında libMLIRCAPI*.a / libMLIR*.a arşivleri bulunamadı.`);
}

const outSo = path.join(binDir, "libMLIR-C.so");
const rspPath = path.join(binDir, "mlir_c_link.rsp");
fs.writeFileSync(
  rspPath,
  [
    ...dialectObjs,
    "-Wl,--whole-archive",
    ...capiArchives,
    "-Wl,--no-whole-archive",
    "-Wl,--start-group",
    ...mlirArchives,
    "-Wl,--end-group",
  ].join("\n"),
  "utf8"
);

execFileSync(
  cxx,
  [
    "-O2",
    "-shared",
    "-fPIC",
    "-fuse-ld=lld",
    "-o", outSo,
    `@${rspPath}`,
    `-L${llvmLibDir}`,
    `-l${llvmLibName}`,
    "-lpthread",
    "-ldl",
    "-lm",
    `-Wl,-rpath,${llvmLibDir}`,
  ],
  { stdio: "inherit" }
);

try { fs.unlinkSync(rspPath); } catch {}

const nmOut = execFileSync("nm", ["-D", "--defined-only", outSo], {
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
});
const exported = new Set();
for (const line of nmOut.split(/\r?\n/)) {
  const parts = line.trim().split(/\s+/);
  if (parts.length >= 3) exported.add(parts[2]);
}
const missing = REQUIRED_EXPORTS.filter((sym) => !exported.has(sym));
if (missing.length > 0) {
  throw new Error(`Üretilen ${outSo} eksik semboller içeriyor: ${missing.join(", ")}`);
}

console.log(`✓ [build-mlir-c-linux] ${outSo} (${fs.statSync(outSo).size} B, ${REQUIRED_EXPORTS.length}/${REQUIRED_EXPORTS.length} sembol doğrulandı)`);
