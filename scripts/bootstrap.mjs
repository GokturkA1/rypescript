// scripts/bootstrap.mjs
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const binDir = path.join(rootDir, "bin");
const isWin32 = process.platform === "win32";
const skipTests = process.argv.includes("--skip-tests");
const skipStage1Build = process.argv.includes("--skip-stage1-build");

fs.mkdirSync(binDir, { recursive: true });

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function getLinkFlags() {
  if (isWin32) {
    const msysLib = (process.env.MSYS2_UCRT64_ROOT || "C:/msys64/ucrt64").replace(/\\/g, "/") + "/lib";
    let llvmLib = "LLVM-23";
    if (fs.existsSync(msysLib)) {
      const m = fs.readdirSync(msysLib)
        .filter((f) => /^libLLVM(-\d+)?\.dll\.a$/i.test(f))
        .sort()
        .reverse();
      if (m.length > 0) llvmLib = m[0].replace(/^lib/i, "").replace(/\.dll\.a$/i, "");
    }
    return ["-Lbin", `-L${msysLib}`, "-lrypescript_bridge", "-loxc_parser", "-lMLIR-C", `-l${llvmLib}`];
  }
  const flags = ["-Lbin"];
  let llvmDir = process.env.LLVM_LIB_DIR || "";
  if (!llvmDir) {
    if (fs.existsSync("/opt/llvm-rype/lib")) llvmDir = "/opt/llvm-rype/lib";
    else if (fs.existsSync("/usr/local/lib")) llvmDir = "/usr/local/lib";
  }
  if (llvmDir) flags.push(`-L${llvmDir}`);
  let llvmLibName = process.env.LLVM_LIB_NAME || "LLVM";
  if (!process.env.LLVM_LIB_NAME && llvmDir && fs.existsSync(llvmDir)) {
    const entries = fs.readdirSync(llvmDir);
    if (!entries.includes("libLLVM.so")) {
      const m = entries.filter((f) => /^libLLVM-\d+\.so$/i.test(f)).sort().reverse();
      if (m.length > 0) llvmLibName = m[0].replace(/^lib/, "").replace(/\.so$/, "");
    }
  }
  flags.push("-lrypescript_bridge", "-loxc_parser", "-lMLIR-C", `-l${llvmLibName}`);
  return flags;
}

function extractPureMlir(rawText) {
  const start = rawText.indexOf("module {");
  if (start === -1) {
    throw new Error("MLIR dökümünde 'module {' başlangıcı bulunamadı.");
  }
  let end = rawText.lastIndexOf("\n}\r\n");
  let len = 4;
  if (end === -1) {
    end = rawText.lastIndexOf("\n}\n");
    len = 3;
  }
  if (end === -1) {
    throw new Error("MLIR dökümünde kapanış '}' bulunamadı.");
  }
  return Buffer.from(rawText.slice(start, end + len), "utf8");
}

function getObjPath(exePath) {
  const withExeO = `${exePath}.o`;
  if (fs.existsSync(withExeO)) return withExeO;
  const replaced = exePath.replace(/\.exe$/i, ".o");
  return replaced;
}

const s1Bin = path.join(binDir, isWin32 ? "rypec.exe" : "rypec");
const s2Bin = path.join(binDir, isWin32 ? "rypec_stage2.exe" : "rypec_stage2");
const s3Bin = path.join(binDir, isWin32 ? "rypec_stage3.exe" : "rypec_stage3");
const linkFlags = getLinkFlags();

if (!skipStage1Build) {
  console.log("=== [Bootstrap 1/4] Stage 0 -> Stage 1 ===");
  execFileSync(process.execPath, ["index.js", "stage1/main.ts", "-o", path.relative(rootDir, s1Bin), ...linkFlags], {
    cwd: rootDir,
    stdio: "inherit",
  });
}

if (!fs.existsSync(s1Bin)) {
  console.error(`Hata: Stage 1 ikilisi bulunamadı: ${s1Bin}`);
  process.exit(1);
}

const env = isWin32
  ? {
      ...process.env,
      PATH: `${binDir};${(process.env.MSYS2_UCRT64_ROOT || "C:\\msys64\\ucrt64").replace(/\//g, "\\")}\\bin;${process.env.PATH || ""}`,
    }
  : {
      ...process.env,
      LD_LIBRARY_PATH: `${binDir}:${process.env.LD_LIBRARY_PATH || ""}`,
    };

console.log("=== [Bootstrap 2/4] Stage 1 -> Stage 2 ===");
const s1Out = execFileSync(s1Bin, ["stage1/main.ts", "--dump-mlir", "-o", path.relative(rootDir, s2Bin), ...linkFlags], {
  cwd: rootDir,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  env,
});

console.log("=== [Bootstrap 3/4] Stage 2 -> Stage 3 ===");
const s2Out = execFileSync(s2Bin, ["stage1/main.ts", "--dump-mlir", "-o", path.relative(rootDir, s3Bin), ...linkFlags], {
  cwd: rootDir,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  env,
});

console.log("=== [Bootstrap 4/4] Stage 3 MLIR Doğrulama ===");
const tmpS3Out = path.join(binDir, isWin32 ? "rypec_stage3_check.exe" : "rypec_stage3_check");
const s3Out = execFileSync(s3Bin, ["stage1/main.ts", "--dump-mlir", "-o", path.relative(rootDir, tmpS3Out), ...linkFlags], {
  cwd: rootDir,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  env,
});
try { fs.unlinkSync(tmpS3Out); } catch {}
try { fs.unlinkSync(`${tmpS3Out}.o`); } catch {}

// --help smoke checks
execFileSync(s1Bin, ["--help"], { cwd: rootDir, stdio: "pipe", env });
execFileSync(s2Bin, ["--help"], { cwd: rootDir, stdio: "pipe", env });
execFileSync(s3Bin, ["--help"], { cwd: rootDir, stdio: "pipe", env });

const m1 = extractPureMlir(s1Out);
const m2 = extractPureMlir(s2Out);
const m3 = extractPureMlir(s3Out);
const h1 = sha(m1);
const h2 = sha(m2);
const h3 = sha(m3);

console.log("\n=== SABİT NOKTA (FIXED-POINT) DOĞRULAMASI ===");
console.log(`MLIR S1: ${m1.length} B  sha256=${h1}`);
console.log(`MLIR S2: ${m2.length} B  sha256=${h2}`);
console.log(`MLIR S3: ${m3.length} B  sha256=${h3}`);

if (!m1.equals(m2) || !m2.equals(m3)) {
  console.error("✗ HATA: Saf MLIR çıktıları eşleşmiyor (S1 == S2 == S3 başarısız)!");
  process.exit(1);
}
console.log("✓ Saf MLIR sabit noktası: S1 == S2 == S3");

const o2Path = getObjPath(s2Bin);
const o3Path = getObjPath(s3Bin);
if (!fs.existsSync(o2Path) || !fs.existsSync(o3Path)) {
  console.error(`Hata: Nesne dosyası bulunamadı (${o2Path} / ${o3Path})`);
  process.exit(1);
}
const o2 = fs.readFileSync(o2Path);
const o3 = fs.readFileSync(o3Path);
console.log(`OBJ  S2: ${o2.length} B  sha256=${sha(o2)}`);
console.log(`OBJ  S3: ${o3.length} B  sha256=${sha(o3)}`);

if (!o2.equals(o3)) {
  console.error("✗ HATA: Nesne dosyaları eşleşmiyor (S2.o == S3.o başarısız)!");
  process.exit(1);
}
console.log("✓ Nesne dosyası sabit noktası: S2.o == S3.o");

if (!skipTests) {
  console.log("\n=== Stage 1 Test Suite ===");
  execFileSync(process.execPath, ["tests/run.mjs", "--bin", path.relative(rootDir, s1Bin)], { cwd: rootDir, stdio: "inherit", env });
  console.log("\n=== Stage 2 Test Suite ===");
  execFileSync(process.execPath, ["tests/run.mjs", "--bin", path.relative(rootDir, s2Bin)], { cwd: rootDir, stdio: "inherit", env });
}

console.log("\n>>> BOOTSTRAP VE SABİT NOKTA DOĞRULAMASI %100 BAŞARILI! <<<");
