// src/engine/CompilerEngine.js
import { dlopen, getRawPointer, suffix, toString as ffiToString } from "node:ffi";
import { existsSync, unlinkSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { TargetManager } from "./TargetManager.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "../../");
const isWin32 = process.platform === "win32";

function resolveLibraryPath({ envVar, candidates, scanDir, scanRegex }) {
  const fromEnv = envVar ? process.env[envVar] : null;
  if (fromEnv && existsSync(fromEnv)) {
    return fromEnv;
  }
  for (const cand of candidates) {
    if (cand && existsSync(cand)) {
      return cand;
    }
  }
  if (scanDir && scanRegex && existsSync(scanDir)) {
    try {
      const matches = readdirSync(scanDir)
        .filter((name) => scanRegex.test(name))
        .sort()
        .reverse();
      if (matches.length > 0) {
        return path.join(scanDir, matches[0]);
      }
    } catch {}
  }
  return fromEnv || candidates[0];
}

function prependWindowsDllPaths(dirs) {
  if (!isWin32) return;
  const current = process.env.PATH || "";
  const existing = new Set(
    current
      .split(";")
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean)
  );
  const toPrepend = [];
  for (const dir of dirs) {
    if (!dir || !existsSync(dir)) continue;
    const norm = path.resolve(dir);
    if (!existing.has(norm.toLowerCase())) {
      toPrepend.push(norm);
      existing.add(norm.toLowerCase());
    }
  }
  if (toPrepend.length > 0) {
    process.env.PATH = `${toPrepend.join(";")};${current}`;
  }
}

const msysUcrtBin = isWin32 ? (process.env.MSYS2_UCRT64_BIN || "C:\\msys64\\ucrt64\\bin") : null;

const libMLIR = isWin32
  ? resolveLibraryPath({
      envVar: "RYPESCRIPT_MLIR_LIB",
      candidates: [
        path.join(projectRoot, "bin", "libMLIR-C.dll"),
        path.join(projectRoot, "libMLIR-C.dll"),
        path.join(msysUcrtBin, "libMLIR-C.dll"),
        "libMLIR-C.dll",
      ],
    })
  : resolveLibraryPath({
      envVar: "RYPESCRIPT_MLIR_LIB",
      candidates: [
        "/usr/local/lib/libMLIR-C.so",
        "/usr/lib/libMLIR-C.so",
      ],
    });

const libLLVM = isWin32
  ? resolveLibraryPath({
      envVar: "RYPESCRIPT_LLVM_LIB",
      candidates: [
        path.join(msysUcrtBin, "libLLVM-23.dll"),
        path.join(projectRoot, "libLLVM-23.dll"),
        path.join(projectRoot, "libLLVM.dll"),
      ],
      scanDir: msysUcrtBin,
      scanRegex: /^libLLVM(-\d+)?\.dll$/i,
    })
  : resolveLibraryPath({
      envVar: "RYPESCRIPT_LLVM_LIB",
      candidates: [
        "/usr/local/lib/libLLVM.so",
        "/usr/lib/libLLVM.so",
      ],
    });

if (isWin32) {
  prependWindowsDllPaths([
    msysUcrtBin,
    path.join(projectRoot, "bin"),
    path.isAbsolute(libMLIR) ? path.dirname(libMLIR) : null,
    path.isAbsolute(libLLVM) ? path.dirname(libLLVM) : null,
    projectRoot,
  ]);
}

const mlirDefs = {
  mlirContextCreate: { arguments: [], return: "pointer" },
  mlirContextDestroy: { arguments: ["pointer"], return: "void" },
  mlirDialectRegistryCreate: { arguments: [], return: "pointer" },
  mlirRegisterAllDialects: { arguments: ["pointer"], return: "void" },
  mlirRegisterAllPasses: { arguments: [], return: "void" },
  mlirRegisterAllLLVMTranslations: { arguments: ["pointer"], return: "void" },
  mlirContextAppendDialectRegistry: { arguments: ["pointer", "pointer"], return: "void" },
  mlirDialectRegistryDestroy: { arguments: ["pointer"], return: "void" },
  mlirContextLoadAllAvailableDialects: { arguments: ["pointer"], return: "void" },

  mlirModuleCreateParse: isWin32
    ? { arguments: ["pointer", "pointer"], return: "pointer" }
    : { arguments: ["pointer", "pointer", "uint64"], return: "pointer" },
  mlirModuleGetOperation: { arguments: ["pointer"], return: "pointer" },
  mlirOperationVerify: { arguments: ["pointer"], return: "bool" },
  mlirModuleDestroy: { arguments: ["pointer"], return: "void" },

  mlirPassManagerCreate: { arguments: ["pointer"], return: "pointer" },
  mlirPassManagerGetAsOpPassManager: { arguments: ["pointer"], return: "pointer" },
  mlirPassManagerDestroy: { arguments: ["pointer"], return: "void" },
  mlirPassManagerRunOnOp: { arguments: ["pointer", "pointer"], return: "uint8" },
  mlirOpPassManagerAddPipeline: isWin32
    ? { arguments: ["pointer", "pointer", "pointer", "pointer"], return: "uint8" }
    : { arguments: ["pointer", "pointer", "uint64", "pointer", "pointer"], return: "uint8" },

  mlirTranslateModuleToLLVMIR: { arguments: ["pointer", "pointer"], return: "pointer" },
};
if (isWin32) {
  mlirDefs.mlirContextEnableMultithreading = { arguments: ["pointer", "uint8"], return: "void" };
}

const { functions: mlir } = dlopen(libMLIR, mlirDefs);

// 3. LLVM C API (TargetMachine, Object Emitter ve MCJIT)
const { functions: llvm } = dlopen(libLLVM, {
  LLVMContextCreate: { arguments: [], return: "pointer" },
  LLVMContextDispose: { arguments: ["pointer"], return: "void" },
  LLVMDisposeMessage: { arguments: ["pointer"], return: "void" },
  LLVMPrintModuleToFile: { arguments: ["pointer", "pointer", "pointer"], return: "int32" },
  LLVMDisposeModule: { arguments: ["pointer"], return: "void" },

  // Target & TargetMachine API (X86 + WebAssembly + AArch64 + ARM + RISCV)
  LLVMInitializeX86TargetInfo: { arguments: [], return: "void" },
  LLVMInitializeX86Target: { arguments: [], return: "void" },
  LLVMInitializeX86TargetMC: { arguments: [], return: "void" },
  LLVMInitializeX86AsmPrinter: { arguments: [], return: "void" },

  LLVMInitializeWebAssemblyTargetInfo: { arguments: [], return: "void" },
  LLVMInitializeWebAssemblyTarget: { arguments: [], return: "void" },
  LLVMInitializeWebAssemblyTargetMC: { arguments: [], return: "void" },
  LLVMInitializeWebAssemblyAsmPrinter: { arguments: [], return: "void" },

  LLVMInitializeAArch64TargetInfo: { arguments: [], return: "void" },
  LLVMInitializeAArch64Target: { arguments: [], return: "void" },
  LLVMInitializeAArch64TargetMC: { arguments: [], return: "void" },
  LLVMInitializeAArch64AsmPrinter: { arguments: [], return: "void" },

  LLVMInitializeARMTargetInfo: { arguments: [], return: "void" },
  LLVMInitializeARMTarget: { arguments: [], return: "void" },
  LLVMInitializeARMTargetMC: { arguments: [], return: "void" },
  LLVMInitializeARMAsmPrinter: { arguments: [], return: "void" },
  LLVMGetDefaultTargetTriple: { arguments: [], return: "pointer" },
  LLVMGetTargetFromTriple: { arguments: ["pointer", "pointer", "pointer"], return: "int32" },
  LLVMCreateTargetMachine: {
    arguments: ["pointer", "pointer", "pointer", "pointer", "int32", "int32", "int32"],
    return: "pointer",
  },
  LLVMDisposeTargetMachine: { arguments: ["pointer"], return: "void" },
  LLVMTargetMachineEmitToFile: {
    arguments: ["pointer", "pointer", "pointer", "int32", "pointer"],
    return: "int32",
  },

  // MCJIT ExecutionEngine API
  LLVMLinkInMCJIT: { arguments: [], return: "void" },
  LLVMLoadLibraryPermanently: { arguments: ["pointer"], return: "int32" },
  LLVMGetNamedFunction: { arguments: ["pointer", "pointer"], return: "pointer" },
  LLVMSetValueName2: { arguments: ["pointer", "pointer", "uint64"], return: "void" },
  LLVMSetTarget: { arguments: ["pointer", "pointer"], return: "void" },
  LLVMCountParams: { arguments: ["pointer"], return: "uint32" },
  LLVMCreateMCJITCompilerForModule: {
    arguments: ["pointer", "pointer", "pointer", "uint64", "pointer"],
    return: "int32",
  },
  LLVMFindFunction: { arguments: ["pointer", "pointer", "pointer"], return: "int32" },
  LLVMRunFunction: { arguments: ["pointer", "pointer", "uint32", "pointer"], return: "pointer" },
  LLVMRunFunctionAsMain: {
    arguments: ["pointer", "pointer", "uint32", "pointer", "pointer"],
    return: "int32",
  },
  LLVMGenericValueToInt: { arguments: ["pointer", "int32"], return: "uint64" },
  LLVMDisposeGenericValue: { arguments: ["pointer"], return: "void" },
  LLVMDisposeExecutionEngine: { arguments: ["pointer"], return: "void" },

  // New Pass Manager (LLVMRunPasses)
  LLVMCreatePassBuilderOptions: { arguments: [], return: "pointer" },
  LLVMDisposePassBuilderOptions: { arguments: ["pointer"], return: "void" },
  LLVMRunPasses: { arguments: ["pointer", "pointer", "pointer", "pointer"], return: "pointer" },
  LLVMGetErrorMessage: { arguments: ["pointer"], return: "pointer" },
  LLVMDisposeErrorMessage: { arguments: ["pointer"], return: "void" },
  LLVMGetFirstFunction: { arguments: ["pointer"], return: "pointer" },
  LLVMGetNextFunction: { arguments: ["pointer"], return: "pointer" },
  LLVMIsDeclaration: { arguments: ["pointer"], return: "int32" },
  LLVMGetEnumAttributeKindForName: { arguments: ["pointer", "uint64"], return: "uint32" },
  LLVMCreateEnumAttribute: { arguments: ["pointer", "uint32", "uint64"], return: "pointer" },
  LLVMAddAttributeAtIndex: { arguments: ["pointer", "uint32", "pointer"], return: "void" },
});

// 4. LLD In-Process Bridge (native/bridge/rypescript_bridge.cpp)
const libBridge = isWin32
  ? resolveLibraryPath({
      envVar: "RYPESCRIPT_BRIDGE_LIB",
      candidates: [
        path.join(projectRoot, "bin", "rypescript_bridge.dll"),
        path.join(projectRoot, "rypescript_bridge.dll"),
        path.join(__dirname, "rypescript_bridge.dll"),
        path.join(msysUcrtBin, "rypescript_bridge.dll"),
      ],
    })
  : resolveLibraryPath({
      envVar: "RYPESCRIPT_BRIDGE_LIB",
      candidates: [
        path.join(projectRoot, "bin", "librypescript_bridge.so"),
        path.join(projectRoot, "librypescript_bridge.so"),
        path.join(__dirname, "librypescript_bridge.so"),
        "/usr/local/lib/librypescript_bridge.so",
        "/usr/lib/librypescript_bridge.so",
      ],
    });

const { functions: bridge } = dlopen(libBridge, {
  link_elf: { arguments: ["int32", "pointer"], return: "bool" },
  link_coff: { arguments: ["int32", "pointer"], return: "bool" },
  link_macho: { arguments: ["int32", "pointer"], return: "bool" },
  link_wasm: { arguments: ["int32", "pointer"], return: "bool" },
  link_mingw: { arguments: ["int32", "pointer"], return: "bool" },
});

function makeMlirStringRef(buf) {
  const ref = Buffer.alloc(16);
  ref.writeBigUInt64LE(getRawPointer(buf), 0);
  ref.writeBigUInt64LE(BigInt(buf.length), 8);
  return ref;
}

function normalizeOptLevel(raw) {
  const lvl = raw == null || raw === "" ? "O0" : String(raw).replace(/^-/, "");
  if (!["O0", "O1", "O2", "O3", "Os", "Oz"].includes(lvl)) {
    throw new Error(`[Engine] Geçersiz optimizasyon seviyesi: ${raw} (desteklenen: O0, O1, O2, O3, Os, Oz)`);
  }
  return lvl;
}

function getMlirOptPasses(optLevel) {
  switch (optLevel) {
    case "O0":
      return [];
    case "O1":
      return [
        "func.func(sccp,canonicalize,cse,loop-invariant-code-motion)",
        "symbol-dce",
      ];
    case "O2":
      return [
        "inline",
        "func.func(sccp,canonicalize,cse,loop-invariant-code-motion)",
        "symbol-dce",
      ];
    case "O3":
      return [
        "inline",
        "func.func(sccp,canonicalize,cse,loop-invariant-code-motion)",
        "inline",
        "func.func(canonicalize,cse)",
        "symbol-dce",
      ];
    case "Os":
    case "Oz":
      return [
        "inline",
        "func.func(sccp,canonicalize,cse)",
        "symbol-dce",
      ];
    default:
      return [];
  }
}

function getLlvmCodeGenOptLevel(optLevel) {
  switch (optLevel) {
    case "O0": return 0; // LLVMCodeGenLevelNone
    case "O1": return 1; // LLVMCodeGenLevelLess
    case "O2": return 2; // LLVMCodeGenLevelDefault
    case "O3": return 3; // LLVMCodeGenLevelAggressive
    case "Os": return 2; // LLVMCodeGenLevelDefault
    case "Oz": return 2; // LLVMCodeGenLevelDefault
    default: return 0;
  }
}

function getLlvmPassPipeline(optLevel) {
  switch (optLevel) {
    case "O1": return "default<O1>";
    case "O2": return "default<O2>";
    case "O3": return "default<O3>";
    // LLVM 23 removed "default<Os>"/"default<Oz>" and requires "default<O2>" + optsize/minsize attrs.
    case "Os": return "default<O2>";
    case "Oz": return "default<O2>";
    default: return null;
  }
}

function applySizeOptAttributes(mod, llvmCtx, optLevel) {
  if (optLevel !== "Os" && optLevel !== "Oz") return;
  const attrNames = optLevel === "Oz" ? ["optsize", "minsize"] : ["optsize"];
  const attrs = [];
  for (const name of attrNames) {
    const nameBuf = Buffer.from(name, "utf8");
    const kindId = llvm.LLVMGetEnumAttributeKindForName(nameBuf, BigInt(nameBuf.length));
    if (kindId !== 0) {
      const attr = llvm.LLVMCreateEnumAttribute(llvmCtx, kindId, 0n);
      if (attr && attr !== 0n) attrs.push(attr);
    }
  }
  if (attrs.length === 0) return;
  const FN_INDEX = 0xFFFFFFFF; // LLVMAttributeFunctionIndex
  let fn = llvm.LLVMGetFirstFunction(mod);
  while (fn && fn !== 0n) {
    if (!llvm.LLVMIsDeclaration(fn)) {
      for (const attr of attrs) {
        llvm.LLVMAddAttributeAtIndex(fn, FN_INDEX, attr);
      }
    }
    fn = llvm.LLVMGetNextFunction(fn);
  }
}

function readCStringFromPtr(ptr) {
  if (!ptr || ptr === 0n) return "";
  try {
    return ffiToString(ptr);
  } catch {
    return `0x${ptr.toString(16)}`;
  }
}

export class CompilerEngine {
  static compile(mlirSource, outputFile, options = {}) {
    const optLevel = normalizeOptLevel(options.optLevel);
    const mlirOptPasses = getMlirOptPasses(optLevel);
    const llvmPassPipeline = getLlvmPassPipeline(optLevel);
    const codeGenOptLevel = getLlvmCodeGenOptLevel(optLevel);

    console.log(`  -> [1/6] MLIR ve LLVM motoru başlatılıyor (Opt: -${optLevel})...`);
    mlir.mlirRegisterAllPasses();

    const ctx = mlir.mlirContextCreate();
    if (!ctx) {
      throw new Error("[Engine] MLIR Context oluşturulamadı!");
    }
    if (isWin32 && typeof mlir.mlirContextEnableMultithreading === "function") {
      // Windows libwinpthread + MLIR thread-pool yarışı/çökmesini önle
      mlir.mlirContextEnableMultithreading(ctx, 0);
    }

    let mod = null;
    let pm = null;
    let llvmCtx = null;
    let llvmMod = null;
    let tm = null;
    let ee = null;
    let ownershipTransferredToMCJIT = false;

    const freeLlvmErr = (errBuf) => {
      const msgPtr = errBuf.readBigUInt64LE(0);
      if (msgPtr !== 0n) {
        llvm.LLVMDisposeMessage(msgPtr);
        errBuf.writeBigUInt64LE(0n, 0);
      }
    };

    try {
      const reg = mlir.mlirDialectRegistryCreate();
      mlir.mlirRegisterAllDialects(reg);
      mlir.mlirContextAppendDialectRegistry(ctx, reg);
      mlir.mlirDialectRegistryDestroy(reg);
      mlir.mlirContextLoadAllAvailableDialects(ctx);
      mlir.mlirRegisterAllLLVMTranslations(ctx);

      console.log("  -> [2/6] MLIR modülü ayrıştırılıyor...");
      const buf = Buffer.from(mlirSource, "utf8");
      mod = isWin32
        ? mlir.mlirModuleCreateParse(ctx, makeMlirStringRef(buf))
        : mlir.mlirModuleCreateParse(ctx, buf, BigInt(buf.length));
      if (!mod) {
        throw new Error("[Engine] MLIR ayrıştırma hatası! Sözdizimi geçersiz.");
      }

      const op = mlir.mlirModuleGetOperation(mod);
      if (!mlir.mlirOperationVerify(op)) {
        throw new Error("[Engine] MLIR Operasyon doğrulaması başarısız!");
      }

      console.log(`  -> [3/6] PassManager lowering pipeline yürütülüyor (MLIR opt: -${optLevel}${mlirOptPasses.length > 0 ? " [" + mlirOptPasses.join(",") + "]" : " [atlandı]"})...`);
      pm = mlir.mlirPassManagerCreate(ctx);
      const opm = mlir.mlirPassManagerGetAsOpPassManager(pm);

      const pipelineStr = [
        ...mlirOptPasses,
        "convert-vector-to-llvm",
        "convert-math-to-llvm",
        "convert-scf-to-cf",
        "convert-cf-to-llvm",
        "convert-arith-to-llvm",
        "convert-func-to-llvm",
        "reconcile-unrealized-casts",
      ].join(",");

      const pipelineBuf = Buffer.from(pipelineStr, "utf8");
      const addStatus = isWin32
        ? mlir.mlirOpPassManagerAddPipeline(
            opm,
            makeMlirStringRef(pipelineBuf),
            null,
            null
          )
        : mlir.mlirOpPassManagerAddPipeline(
            opm,
            pipelineBuf,
            BigInt(pipelineBuf.length),
            null,
            null
          );

      if (addStatus === 0) {
        throw new Error("[Engine] Pass pipeline oluşturulamadı!");
      }

      const runStatus = mlir.mlirPassManagerRunOnOp(pm, op);
      if (runStatus === 0) {
        throw new Error("[Engine] MLIR lowering pass'leri başarısız oldu!");
      }

      console.log("  -> [4/6] MLIR'dan LLVM IR modülüne çevriliyor...");
      console.log(`     MLIR Lib: ${libMLIR}`);
      console.log(`     LLVM Lib: ${libLLVM}`);

      llvmCtx = llvm.LLVMContextCreate();
      llvmMod = mlir.mlirTranslateModuleToLLVMIR(op, llvmCtx);
      if (!llvmMod) {
        throw new Error("[Engine] LLVM IR çevirisi başarısız!");
      }

      // Target alt sistemlerini başlat (X86, WebAssembly, AArch64, ARM, RISCV)
      llvm.LLVMInitializeX86TargetInfo();
      llvm.LLVMInitializeX86Target();
      llvm.LLVMInitializeX86TargetMC();
      llvm.LLVMInitializeX86AsmPrinter();

      llvm.LLVMInitializeWebAssemblyTargetInfo();
      llvm.LLVMInitializeWebAssemblyTarget();
      llvm.LLVMInitializeWebAssemblyTargetMC();
      llvm.LLVMInitializeWebAssemblyAsmPrinter();

      llvm.LLVMInitializeAArch64TargetInfo();
      llvm.LLVMInitializeAArch64Target();
      llvm.LLVMInitializeAArch64TargetMC();
      llvm.LLVMInitializeAArch64AsmPrinter();

      llvm.LLVMInitializeARMTargetInfo();
      llvm.LLVMInitializeARMTarget();
      llvm.LLVMInitializeARMTargetMC();
      llvm.LLVMInitializeARMAsmPrinter();

      const targetInfo = options.targetInfo || TargetManager.resolve({
        target: options.target,
        format: options.format,
        outputFile,
        jit: options.jit,
        linkMode: options.linkMode,
      });

      const dumpLlvmIfRequested = () => {
        if (!options.dumpLLVM) return;
        console.log("\n=== LLVM IR ===");
        const dumpPath = outputFile ? `${outputFile}.ll` : "dump.ll";
        const dumpPathBuf = Buffer.from(dumpPath + "\0", "utf8");
        const dumpErrOut = Buffer.alloc(8);
        const printStatus = llvm.LLVMPrintModuleToFile(llvmMod, dumpPathBuf, dumpErrOut);
        if (printStatus !== 0) {
          freeLlvmErr(dumpErrOut);
          throw new Error(`[Engine] LLVM IR dosyaya yazılamadı: ${dumpPath}`);
        }
        if (existsSync(dumpPath)) {
          console.log(readFileSync(dumpPath, "utf8"));
        }
      };

      const runLlvmPasses = (machine) => {
        if (!llvmPassPipeline) return;
        applySizeOptAttributes(llvmMod, llvmCtx, optLevel);
        const passOpts = llvm.LLVMCreatePassBuilderOptions();
        if (!passOpts) {
          throw new Error("[Engine] LLVMCreatePassBuilderOptions başarısız!");
        }
        try {
          const passesBuf = Buffer.from(llvmPassPipeline + "\0", "utf8");
          const errRef = llvm.LLVMRunPasses(llvmMod, passesBuf, machine, passOpts);
          if (errRef && errRef !== 0n) {
            const msgPtr = llvm.LLVMGetErrorMessage(errRef);
            const detail = readCStringFromPtr(msgPtr);
            if (msgPtr && msgPtr !== 0n) {
              llvm.LLVMDisposeErrorMessage(msgPtr);
            }
            throw new Error(`[Engine] LLVMRunPasses (${llvmPassPipeline}) başarısız! (${detail})`);
          }
        } finally {
          llvm.LLVMDisposePassBuilderOptions(passOpts);
        }
      };

      const createTargetMachine = () => {
        const tripleBuf = Buffer.from(targetInfo.tripleWithNull, "utf8");
        const targetOut = Buffer.alloc(8);
        const errOut = Buffer.alloc(8);

        const getTargetStatus = llvm.LLVMGetTargetFromTriple(tripleBuf, targetOut, errOut);
        if (getTargetStatus !== 0) {
          freeLlvmErr(errOut);
          throw new Error(
            `[Engine] LLVM kütüphaneniz bu hedef mimariyi desteklemiyor (${targetInfo.triple}). ` +
            `LLVM kurulurken hedef mimari etkinleştirilmemiş olabilir.`
          );
        }
        const target = targetOut.readBigUInt64LE(0);

        const emptyBuf = Buffer.from("\0", "utf8");
        const cpuBuf = Buffer.from("generic\0", "utf8");
        const machine = llvm.LLVMCreateTargetMachine(
          target,
          tripleBuf,
          cpuBuf,
          emptyBuf,
          codeGenOptLevel,
          targetInfo.relocMode,
          0  // LLVMCodeModelDefault
        );
        if (!machine) {
          throw new Error(`[Engine] LLVMTargetMachine oluşturulamadı (${targetInfo.triple})!`);
        }
        return machine;
      };

      // 1. JIT ÇALIŞTIRMA MODU (Sıfır Dosya, Doğrudan Bellekte Yürütme)
      if (options.jit) {
        const jitTripleBuf = Buffer.from(targetInfo.tripleWithNull, "utf8");
        llvm.LLVMSetTarget(llvmMod, jitTripleBuf);

        if (isWin32) {
          // Windows MCJIT'te UCRT/Win32/winpthread sembollerini süreç içine yükle
          llvm.LLVMLoadLibraryPermanently(null);
          for (const dll of ["ucrtbase.dll", "msvcrt.dll", "kernel32.dll", "libwinpthread-1.dll"]) {
            llvm.LLVMLoadLibraryPermanently(Buffer.from(dll + "\0", "utf8"));
          }
          // Windows UCRT DLL'leri POSIX write/read yerine _write/_read export eder
          for (const [fromName, toName] of [["write", "_write"], ["read", "_read"]]) {
            const fn = llvm.LLVMGetNamedFunction(llvmMod, Buffer.from(fromName + "\0", "utf8"));
            if (fn && fn !== 0n && llvm.LLVMIsDeclaration(fn)) {
              const toBuf = Buffer.from(toName, "utf8");
              llvm.LLVMSetValueName2(fn, toBuf, BigInt(toBuf.length));
            }
          }
        } else {
          llvm.LLVMLoadLibraryPermanently(null);
        }

        if (llvmPassPipeline) {
          const jitTm = createTargetMachine();
          try {
            runLlvmPasses(jitTm);
          } finally {
            llvm.LLVMDisposeTargetMachine(jitTm);
          }
        }
        dumpLlvmIfRequested();

        console.log("  -> [5/6] [JIT] MCJIT Execution Engine hazırlanıyor...");
        llvm.LLVMLinkInMCJIT();

        const eeOut = Buffer.alloc(8);
        const errOut = Buffer.alloc(8);
        const jitStatus = llvm.LLVMCreateMCJITCompilerForModule(eeOut, llvmMod, null, 0n, errOut);
        if (jitStatus !== 0) {
          freeLlvmErr(errOut);
          throw new Error("[Engine] MCJIT oluşturulamadı!");
        }

        ownershipTransferredToMCJIT = true;
        ee = eeOut.readBigUInt64LE(0);
        console.log("  -> [6/6] [JIT] @main fonksiyonu bellekten çalıştırılıyor...\n");

        const fnNameBuf = Buffer.from("main\0", "utf8");
        const fnOut = Buffer.alloc(8);
        const findStatus = llvm.LLVMFindFunction(ee, fnNameBuf, fnOut);
        if (findStatus !== 0) {
          throw new Error("[Engine] JIT: @main fonksiyonu bulunamadı!");
        }

        const fnVal = fnOut.readBigUInt64LE(0);
        const paramCount = llvm.LLVMCountParams(fnVal);
        let exitCode = 0;

        if (paramCount === 0) {
          const retGeneric = llvm.LLVMRunFunction(ee, fnVal, 0, null);
          if (retGeneric && retGeneric !== 0n) {
            exitCode = Number(llvm.LLVMGenericValueToInt(retGeneric, 1));
            llvm.LLVMDisposeGenericValue(retGeneric);
          }
        } else {
          const argv0Str = options.inputFile || outputFile || "rypescript-jit";
          const argv0Buf = Buffer.from(argv0Str + "\0", "utf8");
          const argvBuf = Buffer.alloc(16); // [argv0, NULL]
          argvBuf.writeBigUInt64LE(getRawPointer(argv0Buf), 0);
          argvBuf.writeBigUInt64LE(0n, 8);
          const envpBuf = Buffer.alloc(8); // [NULL]
          envpBuf.writeBigUInt64LE(0n, 0);
          exitCode = llvm.LLVMRunFunctionAsMain(ee, fnVal, 1, argvBuf, envpBuf);
        }

        console.log(`\n[JIT] Çalışma başarıyla tamamlandı (Exit Code: ${exitCode})`);
        return;
      }

      // 2. AOT DERLEME MODU (Doğrudan RAM'den Nesne Dosyasına)
      console.log(`  -> [5/6] [AOT] LLVM TargetMachine ile doğrudan nesne dosyası üretiliyor (Hedef: ${targetInfo.triple}, Format: ${targetInfo.format}, Opt: -${optLevel})...`);
      tm = createTargetMachine();

      if (llvmPassPipeline) {
        console.log(`     LLVM New Pass Manager: ${llvmPassPipeline}`);
        runLlvmPasses(tm);
      }

      dumpLlvmIfRequested();

      const outExt = path.extname(outputFile);
      const objExt = targetInfo.isWindows && targetInfo.linkerFlavor === "link_coff" ? ".obj" : ".o";
      const objFile = outExt && outExt !== objExt
        ? outputFile.slice(0, -outExt.length) + objExt
        : (outExt === objExt ? outputFile : `${outputFile}${objExt}`);
      const objFileBuf = Buffer.from(objFile + "\0", "utf8");

      const emitErrOut = Buffer.alloc(8);
      const emitStatus = llvm.LLVMTargetMachineEmitToFile(tm, llvmMod, objFileBuf, 1, emitErrOut);
      if (emitStatus !== 0) {
        freeLlvmErr(emitErrOut);
        throw new Error(`[Engine] LLVM doğrudan ${objExt} dosyasına derleyemedi!`);
      }

      console.log(`  -> [6/6] [In-Process LLD] ${targetInfo.linkerFlavor} ile bağlanıyor (Format: ${targetInfo.format})...`);
      const linkerArgs = TargetManager.getLinkerArgs(targetInfo, objFile, outputFile, options);

      const argBuffers = linkerArgs.map((arg) => Buffer.from(arg + "\0", "utf8"));
      const argvBuf = Buffer.alloc(linkerArgs.length * 8);

      for (let i = 0; i < linkerArgs.length; i++) {
        const ptr = getRawPointer(argBuffers[i]);
        argvBuf.writeBigUInt64LE(ptr, i * 8);
      }

      const linkFn = bridge[targetInfo.linkerFlavor];
      if (typeof linkFn !== "function") {
        throw new Error(`[Engine] Desteklenmeyen linker fonksiyonu: ${targetInfo.linkerFlavor}`);
      }

      const linkOk = linkFn(linkerArgs.length, argvBuf);
      if (!linkOk) {
        throw new Error(`[Engine] In-Process LLD (${targetInfo.linkerFlavor} / ${targetInfo.format}) linkleme hatası!`);
      }
      console.log(`  -> [Nesne Dosyası] ${objFile} saklandı.`);
    } finally {
      if (ee) llvm.LLVMDisposeExecutionEngine(ee);
      if (tm) llvm.LLVMDisposeTargetMachine(tm);
      if (llvmMod && !ownershipTransferredToMCJIT) llvm.LLVMDisposeModule(llvmMod);
      if (llvmCtx) llvm.LLVMContextDispose(llvmCtx);
      if (pm) mlir.mlirPassManagerDestroy(pm);
      if (mod) mlir.mlirModuleDestroy(mod);
      mlir.mlirContextDestroy(ctx);
    }
  }
}
