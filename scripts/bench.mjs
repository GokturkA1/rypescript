// scripts/bench.mjs
// RypeScript optimizasyon seviyeleri (-O0, -O2, -O3, -Os) benchmark koşucusu.
// Hem Stage 0 (node index.js) hem Stage 1 (--stage 1 / --bin <yol>) destekler.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const isWin32 = process.platform === "win32";

let stage = "0";
let binOverride = null;
let levelsArg = ["O0", "O2", "O3", "Os"];
let runs = 3;

const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--stage" && i + 1 < argv.length) {
    stage = argv[++i];
  } else if (a === "--bin" && i + 1 < argv.length) {
    binOverride = argv[++i];
  } else if (a === "--levels" && i + 1 < argv.length) {
    levelsArg = argv[++i].split(",").map((s) => s.trim().replace(/^-/, "")).filter(Boolean);
  } else if (a === "--runs" && i + 1 < argv.length) {
    runs = Math.max(1, parseInt(argv[++i], 10) || 3);
  }
}

const isStage0 = !binOverride && stage === "0";
const compilerBin = binOverride
  ? path.resolve(rootDir, binOverride)
  : stage === "1"
    ? path.resolve(rootDir, isWin32 ? "bin/rypec.exe" : "bin/rypec")
    : stage === "2"
      ? path.resolve(rootDir, isWin32 ? "bin/rypec_stage2.exe" : "bin/rypec_stage2")
      : path.resolve(rootDir, "index.js");

if (!isStage0 && !fs.existsSync(compilerBin)) {
  console.error(`Hata: Derleyici ikilisi bulunamadı: ${compilerBin}`);
  process.exit(1);
}

const benchDir = path.join(rootDir, "bin", `bench-s${binOverride ? "custom" : stage}`);
fs.mkdirSync(benchDir, { recursive: true });

const runEnv = isWin32
  ? {
      ...process.env,
      PATH: `${path.join(rootDir, "bin")};${(process.env.MSYS2_UCRT64_ROOT || "C:\\msys64\\ucrt64").replace(/\//g, "\\")}\\bin;${process.env.PATH || ""}`,
    }
  : {
      ...process.env,
      LD_LIBRARY_PATH: `${path.join(rootDir, "bin")}:${process.env.LD_LIBRARY_PATH || ""}`,
    };

const benchmarks = [
  { id: "loop_arith", src: "benchmarks/loop_arith.ts" },
  { id: "fib_recursion", src: "benchmarks/fib_recursion.ts" },
  { id: "struct_oop", src: "benchmarks/struct_oop.ts" },
];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function measureCompile(src, outPath, level) {
  const t0 = process.hrtime.bigint();
  if (isStage0) {
    execFileSync(process.execPath, ["index.js", src, `-${level}`, "-o", outPath], {
      cwd: rootDir,
      stdio: "pipe",
      env: runEnv,
    });
  } else {
    execFileSync(compilerBin, [src, `-${level}`, "-o", outPath], {
      cwd: rootDir,
      stdio: "pipe",
      env: runEnv,
    });
  }
  const t1 = process.hrtime.bigint();
  return Number(t1 - t0) / 1e6;
}

function measureRun(exePath) {
  const timesMs = [];
  let lastOut = "";
  for (let i = 0; i < runs; i++) {
    const t0 = process.hrtime.bigint();
    const out = execFileSync(exePath, [], {
      cwd: rootDir,
      stdio: "pipe",
      env: runEnv,
    }).toString().trim();
    const t1 = process.hrtime.bigint();
    if (i > 0 && out !== lastOut) {
      throw new Error(`Tutarsız çıktı (${exePath}): "${lastOut}" vs "${out}"`);
    }
    lastOut = out;
    timesMs.push(Number(t1 - t0) / 1e6);
  }
  return { medianMs: median(timesMs), output: lastOut };
}

console.log(`=== RypeScript Benchmark [${isStage0 ? "Stage 0" : path.basename(compilerBin)}] (${runs} koşu medyan) ===\n`);

for (const b of benchmarks) {
  console.log(`[${b.id}] (${b.src})`);
  console.log("  Opt   | Derleme (ms) | Çalışma (ms) | Hızlanma | Boyut (B)  | Çıktı");
  console.log("  ------|--------------|--------------|----------|------------|----------------");

  let baselineMs = null;
  let baselineOut = null;

  for (const level of levelsArg) {
    const outExe = path.join(benchDir, `${b.id}_${level}${isWin32 ? ".exe" : ""}`);
    const compileMs = measureCompile(b.src, outExe, level);
    const sizeBytes = fs.statSync(outExe).size;
    const { medianMs, output } = measureRun(outExe);

    if (baselineMs === null) {
      baselineMs = medianMs;
      baselineOut = output;
    } else if (output !== baselineOut) {
      throw new Error(`Çıktı uyuşmazlığı [${b.id} -${level}]: beklenen "${baselineOut}", alınan "${output}"`);
    }

    const speedup = medianMs > 0 ? (baselineMs / medianMs).toFixed(2) + "x" : "-";
    console.log(
      `  -${level.padEnd(4)} | ${compileMs.toFixed(1).padStart(12)} | ${medianMs.toFixed(2).padStart(12)} | ${speedup.padStart(8)} | ${String(sizeBytes).padStart(10)} | ${output}`
    );
  }
  console.log("");
}
