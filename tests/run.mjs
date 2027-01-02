// tests/run.mjs
// Tek birleşik test koşucusu: --stage 1|2, --seed veya --bin <yol> [--opt <seviye>]
// Tüm derleme çıktılarını bin/tests-*/ dizinine yazar; tests/ kirlenmez.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dlopen } from "node:ffi";

const rootDir = process.cwd();
const isWin32 = process.platform === "win32";

function parseArgs(argv) {
  let stage = "1";
  let binOverride = null;
  let useSeed = false;
  let optLevel = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--stage" && i + 1 < argv.length) {
      stage = argv[++i];
    } else if (a === "--bin" && i + 1 < argv.length) {
      binOverride = argv[++i];
    } else if (a === "--seed") {
      useSeed = true;
    } else if (a === "--opt" && i + 1 < argv.length) {
      optLevel = argv[++i].replace(/^-/, "");
    }
  }
  return { stage, binOverride, useSeed, optLevel };
}

const { stage, binOverride, useSeed, optLevel } = parseArgs(process.argv.slice(2));

function resolveCompilerBin() {
  if (binOverride) return path.resolve(rootDir, binOverride);
  if (useSeed) {
    if (process.env.RYPESCRIPT_SEED) return path.resolve(rootDir, process.env.RYPESCRIPT_SEED);
    const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "bootstrap.json"), "utf8"));
    const spec = manifest.platforms[`${process.platform}-${process.arch}`];
    if (!spec) throw new Error(`Desteklenmeyen seed platformu: ${process.platform}-${process.arch}`);
    return path.resolve(rootDir, "bin/seed", spec.dir, spec.binary);
  }
  if (process.env.RYPESCRIPT_BIN) {
    return path.resolve(rootDir, process.env.RYPESCRIPT_BIN);
  }
  if (stage === "2") {
    return path.resolve(rootDir, isWin32 ? "bin/rypec_stage2.exe" : "bin/rypec_stage2");
  }
  if (stage === "1") {
    return path.resolve(rootDir, isWin32 ? "bin/rypec.exe" : "bin/rypec");
  }
  throw new Error(`Desteklenmeyen --stage değeri: ${stage} (Stage 0 'legacy/stage0-js' dalında arşivlendi; --stage 1|2, --seed veya --bin kullanın)`);
}

const compilerBin = resolveCompilerBin();
const baseLabel = binOverride ? "BIN" : (useSeed ? "SEED" : `STAGE ${stage}`);
const label = `${baseLabel}${optLevel ? ` -${optLevel}` : ""}`;
const outDir = path.join(rootDir, "bin", `tests-${binOverride ? "custom" : (useSeed ? "seed" : `s${stage}`)}${optLevel ? `-${optLevel}` : ""}`);
fs.mkdirSync(outDir, { recursive: true });

const compilerLibDir = useSeed ? path.dirname(compilerBin) : path.join(rootDir, "bin");
const runEnv = isWin32
  ? {
      ...process.env,
      PATH: `${compilerLibDir};${(process.env.MSYS2_UCRT64_ROOT || "C:\\msys64\\ucrt64").replace(/\//g, "\\")}\\bin;${process.env.PATH || ""}`,
    }
  : {
      ...process.env,
      LD_LIBRARY_PATH: `${compilerLibDir}:${process.env.LD_LIBRARY_PATH || ""}`,
    };

function compile(srcRel, outAbs, extraArgs = []) {
  const optArgs = optLevel ? [`-${optLevel}`] : [];
  execFileSync(compilerBin, [srcRel, ...optArgs, ...extraArgs, "-o", outAbs], {
    cwd: rootDir,
    stdio: "pipe",
    env: runEnv,
  });
}

const semanticScenarios = [
  { name: "Const yeniden atama hatası", code: `const maxUsers: number = 100;\nmaxUsers = 200;\n`, expectedError: "bir sabittir (const); yeniden değer atanamaz" },
  { name: "Aynı kapsamda mükerrer let tanımlama hatası", code: `let count = 10;\nlet count = 20;\n`, expectedError: "bu kapsamda zaten tanımlanmış" },
  { name: "Tanımsız değişkene atama hatası", code: `undeclaredVar = 42;\n`, expectedError: "tanımsız değişken" },
  { name: "Fonksiyon argüman sayısı uyuşmazlığı", code: `function add(a: number, b: number): number { return a + b; }\nadd(10);\n`, expectedError: "Argüman sayısı uyuşmazlığı" },
  { name: "Fonksiyon argüman tipi uyuşmazlığı", code: `function multiply(a: number, b: number): number { return a * b; }\nmultiply(10, "gecersiz");\n`, expectedError: "geçersiz argüman türü" },
  { name: "Fonksiyon dönüş tipi uyuşmazlığı", code: `function getAge(): number { return "otuz"; }\n`, expectedError: "Dönüş türü uyuşmazlığı" },
  { name: "Döngü dışında break kullanımı", code: `let x = 10;\nbreak;\n`, expectedError: "'break'" },
  { name: "Döngü dışında continue kullanımı", code: `let y = 20;\ncontinue;\n`, expectedError: "'continue'" },
  { name: "Fonksiyon dışında return kullanımı", code: `return 100;\n`, expectedError: "return", allowSyntaxError: true },
  { name: "Sınıf dışında this kullanımı", code: `let x = this;\n`, expectedError: "'this'" },
  { name: "Üst sınıfı olmayan sınıfta super() çağrısı", code: `class StandaloneClass { constructor() { super(); } }\n`, expectedError: "super" },
  { name: "Tanımsız sınıf için new çağrısı", code: `const obj = new UnknownEntity();\n`, expectedError: "Tanımsız sınıf" },
  { name: "Interface üzerinde var olmayan alana erişim", code: `interface Point { x: number; y: number; }\nconst p: Point = { x: 10, y: 20 };\nlet val = p.z;\n`, expectedError: "bulunamadı" },
  { name: "Sınıf üzerinde var olmayan metoda erişim", code: `class Engine { start(): void {} }\nconst e = new Engine();\ne.fly();\n`, expectedError: "bulunamadı" },
  { name: "Uyumsuz tiplerde çıkarma (-) işlemi", code: `const res = "merhaba" - 5;\n`, expectedError: "'-'" },
  { name: "Enum içinde tanımlı olmayan üye", code: `enum Status { Active = 1, Inactive = 2 }\nconst s = Status.Pending;\n`, expectedError: "Pending" },
  { name: "Diziye sayısal olmayan indeks ile erişim", code: `const numbers: number[] = [1, 2, 3];\nconst val = numbers["bir"];\n`, expectedError: "Dizi indeksi" },
  { name: "Tanımsız fonksiyon çağrısı", code: `nonExistentFunction(1, 2);\n`, expectedError: "nonExistentFunction" },
  { name: "unwrap() fonksiyonunun Result harici tipte çağrılması", code: `unwrap("hatali_parametre");\n`, expectedError: "unwrap()" },
  { name: "sleep() fonksiyonuna string verilmesi", code: `sleep("5000");\n`, expectedError: "sleep()" },
  { name: "Readonly alana yapıcı dışında değer atama hatası", code: `class User { readonly id: number; constructor(id: number) { this.id = id; } updateId(newId: number): void { this.id = newId; } }\n`, expectedError: "readonly" },
  { name: "Soyut sınıfın doğrudan örneklenmesi hatası", code: `abstract class Shape { abstract area(): number; }\nconst s = new Shape();\n`, expectedError: "Soyut sınıf" },
  { name: "Somut sınıfın soyut metodu override etmemesi hatası", code: `abstract class Animal { abstract speak(): string; }\nclass Dog extends Animal {}\n`, expectedError: "soyut metot" },
  { name: "Override işaretli metodun üst sınıfta bulunamaması hatası", code: `class Base {}\nclass Derived extends Base { override nonexistent(): void {} }\n`, expectedError: "override" },
  { name: "Private üyeye dışarıdan erişim hatası", code: `class Account { private balance: number = 100; }\nconst a = new Account();\nconst b = a.balance;\n`, expectedError: "private" },
  { name: "Protected üyeye ilgisiz sınıftan erişim hatası", code: `class Base { protected token: string = "secret"; }\nclass Other { test(b: Base): string { return b.token; } }\n`, expectedError: "protected" },
  { name: "instanceof arayüz (interface) üzerinde kullanılamaz hatası", code: `interface Disposable { dispose(): void; }\nclass MyRes implements Disposable { dispose(): void {} }\nconst r = new MyRes();\nconst isD = r instanceof Disposable;\n`, expectedError: "instanceof" },
];

function runSemanticDiagnostics() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rypec-sem-"));
  let passed = 0;
  let syntaxRejected = 0;
  const failures = [];
  try {
    for (let i = 0; i < semanticScenarios.length; i++) {
      const sc = semanticScenarios[i];
      const srcFile = path.join(tmpDir, `tc_${i}.ts`);
      const outFile = path.join(tmpDir, `tc_${i}${isWin32 ? ".exe" : ""}`);
      fs.writeFileSync(srcFile, sc.code, "utf8");
      const r = spawnSync(compilerBin, [srcFile, "-o", outFile], {
        cwd: rootDir,
        encoding: "utf8",
        env: runEnv,
      });
      const combined = `${r.stdout || ""}\n${r.stderr || ""}`;
      if (r.status === 0) {
        failures.push(`#${i + 1} (${sc.name}): Derleme 0 döndü (hata kaçırıldı!)`);
      } else if (sc.allowSyntaxError && combined.includes("Syntax Hatası")) {
        syntaxRejected++;
        passed++;
      } else if (combined.includes(sc.expectedError)) {
        passed++;
      } else {
        failures.push(`#${i + 1} (${sc.name}): Beklenen '${sc.expectedError}' bulunamadı. Çıktı: ${combined.trim().slice(0, 200)}`);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  if (failures.length > 0) {
    throw new Error(`Semantik testler (${passed}/${semanticScenarios.length}):\n${failures.join("\n")}`);
  }
  return `${passed}/${semanticScenarios.length} yakalandı (oxc_parser syntax reddi: ${syntaxRejected})`;
}

const testCases = [
  { name: "Semantic Diagnostics Suite (27 Scenarios)", type: "custom", run: runSemanticDiagnostics },
  { name: "Step 1: Typed Arrays & C-Style Strings", type: "aot", src: "tests/test_typed_arrays_strings.ts", id: "test_typed_arrays_strings", expect: ["10", "R"] },
  { name: "Step 3: Fat Pointer Closures & Captures", type: "aot", src: "tests/test_closures.ts", id: "test_closures", expect: ["15", "100"] },
  { name: "Step 4: Interface-Based Dynamic Polymorphism (Itables)", type: "aot", src: "tests/test_interface_polymorphism.ts", id: "test_interface_polymorphism", expect: ["Cat says: Meow"] },
  { name: "Step 5: SIMD Hardware Vectorization & Intrinsics", type: "aot", src: "tests/test_simd.ts", id: "test_simd", expect: ["210"] },
  { name: "Main Override: Custom Function Main as Entry Point", type: "aot", src: "tests/test_main_override.ts", id: "test_main_override" },
  { name: "Main Override: @noentry Pragma Decorator Exemption", type: "aot", src: "tests/test_main_noentry_full.ts", id: "test_main_noentry_full" },
  { name: "Core Primitives: CLI args, Ptr-Int Casts, Raw Memory, charCodeAt", type: "aot", src: "tests/core_primitives_test.ts", id: "core_primitives_test" },
  { name: "Static Class Members & Namespaces Syntax Support", type: "aot", src: "tests/static_namespace_test.ts", id: "static_namespace_test", expect: ["100"] },
  { name: "Enterprise OOP, Safe Downcasting & Flow Control", type: "aot", src: "tests/oop_flow_test.ts", id: "oop_flow_test" },
  { name: "Control Flow, RAII Scope Cleanup & Edge Cases", type: "aot", src: "tests/control_flow_edge_test.ts", id: "control_flow_edge_test", args: ["test_arg"], expect: ["test_arg"] },
  { name: "All-in-One Comprehensive Integration (integrate.ts)", type: "aot", src: "tests/integrate.ts", id: "integrate" },
  { name: "Mega Integration (mega_main.ts + models + types)", type: "aot", src: "tests/mega_main.ts", id: "mega_main", expect: ["1000.000000", "3.1416", "777.000000", "102.000000", "50.000000", "65.000000", "Sifira bolme", "310.000000", "TÜM TESTLER"] },
  { name: "Ultimate Integration (ultimate_main.ts + models + types)", type: "aot", src: "tests/ultimate_main.ts", id: "ultimate_main", expect: ["1998.000000", "94.5000", "RypeCoreEngine", "TÜM TESTLER"] },
  { name: "Allocators (Arena, Pool, FixedBuffer)", type: "aot", src: "tests/allocators_all_test.ts", id: "allocators_all_test", silent: true },
  { name: "Concurrency (Channels & Threads)", type: "aot", src: "tests/concurrency_test.ts", id: "concurrency_test", silent: true },
  { name: "Decorators & Pragmas", type: "aot", src: "tests/decorators_test.ts", id: "decorators_test", silent: true },
  { name: "Enums", type: "aot", src: "tests/enum_test.ts", id: "enum_test", silent: true },
  { name: "Finally & Defer", type: "aot", src: "tests/finally_defer_test.ts", id: "finally_defer_test", silent: true },
  { name: "Function Pointers", type: "aot", src: "tests/fn_ptr_test.ts", id: "fn_ptr_test", silent: true },
  { name: "Generics (Monomorphization)", type: "aot", src: "tests/generic_test.ts", id: "generic_test", silent: true },
  { name: "Ownership & Borrowing", type: "aot", src: "tests/ownership_test.ts", id: "ownership_test", silent: true },
  { name: "Result & Error Handling", type: "aot", src: "tests/result_test.ts", id: "result_test", silent: true },
  { name: "Unions (Tagged & Untagged)", type: "aot", src: "tests/union_test.ts", id: "union_test", silent: true },
  { name: "RAII using Statement", type: "aot", src: "tests/using_test.ts", id: "using_test" },
  { name: "String Operations", type: "aot", src: "tests/string_test.ts", id: "string_test", silent: true },
  { name: "ESTree Features (for..of, for..in, labels, comma, void, non-null, as)", type: "aot", src: "tests/estree_features_test.ts", id: "estree_test" },
  { name: "Standard Library (std/ buffer, fs, path, process, cli)", type: "aot", src: "tests/std_test.ts", id: "std_test" },
  { name: "Standard Library (std/ io, stringbuilder)", type: "aot", src: "tests/io_stringbuilder_test.ts", id: "io_stringbuilder_test" },
  { name: "Standard Library Phase 1 (std:math, string, fs, path, env, time, collections)", type: "aot", src: "tests/std_modules_test.ts", id: "std_modules_test", expect: ["TÜM STD FAZ 1 TESTLERİ BAŞARIYLA GEÇTİ"] },
  { name: "RypeScript Custom MLIR Dialect (rype.*)", type: "aot", src: "tests/rype_dialect_test.ts", id: "rype_dialect_test", expect: ["TÜM RYPE DIALECT TESTLERİ BAŞARIYLA GEÇTİ"] },
  { name: "RypeScript Dialect Faz 2 (itable, closure, union-opt)", type: "aot", src: "tests/rype_dialect_faz2_test.ts", id: "rype_dialect_faz2_test", expect: ["TÜM RYPE DIALECT FAZ 2 TESTLERİ BAŞARIYLA GEÇTİ"] },
  { name: "RypeScript Dialect Faz 3 (move, borrow, using, verify)", type: "aot", src: "tests/rype_dialect_faz3_test.ts", id: "rype_dialect_faz3_test", expect: ["TÜM RYPE DIALECT FAZ 3 TESTLERİ BAŞARIYLA GEÇTİ"] },
  { name: "Dynamic Runtime & JSON (std/dyn + std/json)", type: "aot", src: "tests/dyn_json_test.ts", id: "dyn_json_test", expect: ["TÜM DYN & JSON TESTLERİ BAŞARIYLA GEÇTİ"] },
  { name: "Compiler: Rest Parameters & Spread Syntax (...args)", type: "aot", src: "tests/rest_spread_test.ts", id: "rest_spread_test" },
  {
    name: isWin32 ? "Shared Library (.dll) FFI Export" : "Shared Object (.so) FFI Export",
    type: "custom",
    run: () => {
      if (isWin32) {
        const dllPath = path.join(outDir, "libmath.dll");
        compile("tests/math_test.ts", dllPath, ["-f", "dll"]);
        const { functions } = dlopen(dllPath, {
          add: { arguments: ["f64", "f64"], return: "f64" },
          multiply: { arguments: ["f64", "f64"], return: "f64" },
        });
        const sum = functions.add(15.5, 24.5);
        const prod = functions.multiply(6, 7);
        if (sum !== 40 || prod !== 42) throw new Error(`Beklenen 40/42, alınan ${sum}/${prod}`);
        return `add=${sum}, multiply=${prod}`;
      }
      const soPath = path.join(outDir, "libmath.so");
      compile("tests/math_test.ts", soPath, ["-f", "so"]);
      return execFileSync(process.execPath, ["tests/test_so_runner.js"], {
        cwd: rootDir,
        stdio: "pipe",
        env: { ...runEnv, RYPESCRIPT_TEST_SO: soPath },
      }).toString();
    },
  },
  {
    name: "Node-API (.node) C-Extension",
    type: "custom",
    run: () => {
      const nodePath = path.join(outDir, "napi_addon.node");
      compile("tests/napi_test.ts", nodePath, ["-f", "napi"]);
      return execFileSync(process.execPath, ["tests/test_napi_runner.js"], {
        cwd: rootDir,
        stdio: "pipe",
        env: { ...runEnv, RYPESCRIPT_TEST_NODE: nodePath },
      }).toString();
    },
  },
  {
    name: "WebAssembly (.wasm) Export",
    type: "custom",
    run: () => {
      const wasmPath = path.join(outDir, "math.wasm");
      compile("tests/math_test.ts", wasmPath, ["-f", "wasm"]);
      return execFileSync(process.execPath, ["tests/test_wasm_runner.js"], {
        cwd: rootDir,
        stdio: "pipe",
        env: { ...runEnv, RYPESCRIPT_TEST_WASM: wasmPath },
      }).toString();
    },
  },
];

if (!fs.existsSync(compilerBin)) {
  console.error(`Hata: Derleyici ikilisi bulunamadı: ${compilerBin}`);
  process.exit(1);
}

console.log("================================================================================");
console.log(`       RYPESCRIPT TEST SUITE [${label}] -> ${compilerBin}`);
console.log("================================================================================\n");

const results = [];
let passCount = 0;
let failCount = 0;

for (const tc of testCases) {
  process.stdout.write(`[*] [${label}] ${tc.name.padEnd(55)} ... `);
  const start = Date.now();
  try {
    let output = "";
    if (tc.type === "aot") {
      const binPath = path.join(outDir, `${tc.id}${isWin32 ? ".exe" : ""}`);
      compile(tc.src, binPath);
      output = execFileSync(binPath, tc.args || [], {
        cwd: rootDir,
        stdio: "pipe",
        env: runEnv,
      }).toString();
      if (!tc.silent && output.trim().length === 0) {
        throw new Error(`Boş stdout döndü (${binPath})`);
      }
      if (tc.expect) {
        for (const marker of tc.expect) {
          if (!output.includes(marker)) {
            throw new Error(`Beklenen çıktı parçası bulunamadı: "${marker}"\nAlınan:\n${output.slice(0, 600)}`);
          }
        }
      }
    } else if (tc.type === "custom") {
      output = tc.run();
    }
    const duration = ((Date.now() - start) / 1000).toFixed(2);
    console.log(`\x1b[32mBAŞARILI\x1b[0m (${duration}s)`);
    results.push({ name: tc.name, status: "PASS", duration, output });
    passCount++;
  } catch (err) {
    const duration = ((Date.now() - start) / 1000).toFixed(2);
    console.log(`\x1b[31mBAŞARISIZ\x1b[0m (${duration}s)`);
    const stderr = err.stderr ? err.stderr.toString() : "";
    const stdout = err.stdout ? err.stdout.toString() : "";
    results.push({ name: tc.name, status: "FAIL", duration, error: (stderr || stdout || err.message).trim() });
    failCount++;
  }
}

console.log("\n================================================================================");
console.log(`                            ÖZET: ${passCount} BAŞARILI / ${failCount} BAŞARISIZ`);
console.log("================================================================================\n");

if (failCount > 0) {
  console.log("BAŞARISIZ OLAN TESTLER:");
  for (const r of results) {
    if (r.status === "FAIL") {
      console.log(`\n--- [${r.name}] ---`);
      console.log(r.error);
    }
  }
  process.exit(1);
}
console.log(`>>> TÜM [${label}] TESTLERİ %100 BAŞARIYLA TAMAMLANDI! <<<`);
process.exit(0);
