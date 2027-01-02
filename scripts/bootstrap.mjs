// scripts/bootstrap.mjs
// Saf self-hosting bootstrap: Seed (0.2.0) -> Stage 1 -> Stage 2 -> Stage 3
// Sabit nokta garantisi: S1 == S2 == S3 (saf MLIR SHA-256) ve S2.o == S3.o (SHA-256).

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const binDir = path.join(rootDir, "bin");
const isWin32 = process.platform === "win32";
const skipTests = process.argv.includes("--skip-tests");
const skipStage1Build = process.argv.includes("--skip-stage1-build");
const entrySrc = "src/main.ts";

fs.mkdirSync(binDir, { recursive: true });

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function resolveSeedBinary() {
  if (process.env.RYPESCRIPT_SEED) {
    const p = path.resolve(rootDir, process.env.RYPESCRIPT_SEED);
    if (!fs.existsSync(p)) {
      throw new Error(`RYPESCRIPT_SEED bulunamadı: ${p}`);
    }
    return p;
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "bootstrap.json"), "utf8"));
  const platKey = `${process.platform}-${process.arch}`;
  const spec = manifest.platforms[platKey];
  if (!spec) {
    throw new Error(`Desteklenmeyen seed platformu: ${platKey}`);
  }
  const seedBin = path.join(binDir, "seed", spec.dir, spec.binary);
  if (!fs.existsSync(seedBin)) {
    throw new Error(`Seed ikilisi bulunamadı (${seedBin}). Önce 'npm run fetch:seed' çalıştırın.`);
  }
  return seedBin;
}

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

function makeEnvForBinary(libDir) {
  if (isWin32) {
    const msysBin = `${(process.env.MSYS2_UCRT64_ROOT || "C:\\msys64\\ucrt64").replace(/\//g, "\\")}\\bin`;
    return {
      ...process.env,
      PATH: `${libDir};${msysBin};${process.env.PATH || ""}`,
    };
  }
  const llvmDir = process.env.LLVM_LIB_DIR || "";
  const parts = [libDir];
  if (llvmDir) parts.push(llvmDir);
  if (process.env.LD_LIBRARY_PATH) parts.push(process.env.LD_LIBRARY_PATH);
  return {
    ...process.env,
    LD_LIBRARY_PATH: parts.join(":"),
  };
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
  return exePath.replace(/\.exe$/i, ".o");
}

const s1Bin = path.join(binDir, isWin32 ? "rypec.exe" : "rypec");
const s2Bin = path.join(binDir, isWin32 ? "rypec_stage2.exe" : "rypec_stage2");
const s3Bin = path.join(binDir, isWin32 ? "rypec_stage3.exe" : "rypec_stage3");
const linkFlags = getLinkFlags();
const binEnv = makeEnvForBinary(binDir);

if (!skipStage1Build) {
  const seedBin = resolveSeedBinary();
  const seedEnv = makeEnvForBinary(path.dirname(seedBin));
  console.log(`=== [Bootstrap 1/4] Seed (${path.relative(rootDir, seedBin)}) -> Stage 1 ===`);
  execFileSync(seedBin, [entrySrc, "-o", path.relative(rootDir, s1Bin), ...linkFlags], {
    cwd: rootDir,
    stdio: "inherit",
    env: seedEnv,
  });
}

if (!fs.existsSync(s1Bin)) {
  console.error(`Hata: Stage 1 ikilisi bulunamadı: ${s1Bin}`);
  process.exit(1);
}

console.log("=== [Bootstrap 2/4] Stage 1 -> Stage 2 ===");
const s1Out = execFileSync(s1Bin, [entrySrc, "--dump-mlir", "-o", path.relative(rootDir, s2Bin), ...linkFlags], {
  cwd: rootDir,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  env: binEnv,
});

console.log("=== [Bootstrap 3/4] Stage 2 -> Stage 3 ===");
const s2Out = execFileSync(s2Bin, [entrySrc, "--dump-mlir", "-o", path.relative(rootDir, s3Bin), ...linkFlags], {
  cwd: rootDir,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  env: binEnv,
});

console.log("=== [Bootstrap 4/4] Stage 3 MLIR Doğrulama ===");
const tmpS3Out = path.join(binDir, isWin32 ? "rypec_stage3_check.exe" : "rypec_stage3_check");
const s3Out = execFileSync(s3Bin, [entrySrc, "--dump-mlir", "-o", path.relative(rootDir, tmpS3Out), ...linkFlags], {
  cwd: rootDir,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  env: binEnv,
});
try { fs.unlinkSync(tmpS3Out); } catch {}
try { fs.unlinkSync(`${tmpS3Out}.o`); } catch {}

// --help smoke checks
execFileSync(s1Bin, ["--help"], { cwd: rootDir, stdio: "pipe", env: binEnv });
execFileSync(s2Bin, ["--help"], { cwd: rootDir, stdio: "pipe", env: binEnv });
execFileSync(s3Bin, ["--help"], { cwd: rootDir, stdio: "pipe", env: binEnv });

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
  execFileSync(process.execPath, ["tests/run.mjs", "--bin", path.relative(rootDir, s1Bin)], { cwd: rootDir, stdio: "inherit", env: binEnv });
  console.log("\n=== Stage 2 Test Suite ===");
  execFileSync(process.execPath, ["tests/run.mjs", "--bin", path.relative(rootDir, s2Bin)], { cwd: rootDir, stdio: "inherit", env: binEnv });
}

console.log("\n>>> BOOTSTRAP VE SABİT NOKTA DOĞRULAMASI %100 BAŞARILI! <<<");
