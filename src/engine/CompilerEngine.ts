// stage1/src/engine/CompilerEngine.ts
// MLIR/LLVM lowering, MCJIT yürütme ve TargetManager tabanlı In-Process LLD bağlayıcı.

import { TargetInfo, TargetManager, ArgNode, ArgList } from "./TargetManager.ts";
import { println, eprintln } from "../../std/io.ts";

export declare function mlirRegisterAllPasses(): void;
export declare function mlirContextCreate(): pointer;
export declare function mlirContextEnableMultithreading(context: pointer, enable: i32): void;
export declare function mlirDialectRegistryCreate(): pointer;
export declare function mlirRegisterAllDialects(registry: pointer): void;
export declare function mlirRegisterRypeDialect(registry: pointer): void;
export declare function mlirRegisterRypePasses(): void;
export declare function mlirContextAppendDialectRegistry(context: pointer, registry: pointer): void;
export declare function mlirDialectRegistryDestroy(registry: pointer): void;
export declare function mlirContextLoadAllAvailableDialects(context: pointer): void;
export declare function mlirRegisterAllLLVMTranslations(context: pointer): void;
export declare function mlirContextDestroy(context: pointer): void;
// SysV AMD64 (Linux): (ctx, dataPtr, len)
// Win64 x64 (Windows): (ctx, mlirStringRefPtr, ignored)
export declare function mlirModuleCreateParse(context: pointer, dataOrRef: pointer, lenOrZero: i64): pointer;
export declare function mlirModuleGetOperation(module: pointer): pointer;
export declare function mlirOperationVerify(op: pointer): boolean;
export declare function mlirModuleDestroy(module: pointer): void;
export declare function mlirPassManagerCreate(context: pointer): pointer;
export declare function mlirPassManagerGetAsOpPassManager(pm: pointer): pointer;
export declare function mlirPassManagerDestroy(pm: pointer): void;
export declare function mlirPassManagerRunOnOp(pm: pointer, op: pointer): i32;
// SysV AMD64 (Linux): (opPm, dataPtr, len, errFn, userData)
// Win64 x64 (Windows): (opPm, mlirStringRefPtr, errFn=0, userData=0, ignored=0)
export declare function mlirOpPassManagerAddPipeline(pm: pointer, dataOrRef: pointer, lenOrZero: i64, errFn: pointer, userData: pointer): i32;
export declare function mlirTranslateModuleToLLVMIR(op: pointer, llvmContext: pointer): pointer;

export declare function LLVMContextCreate(): pointer;
export declare function LLVMContextDispose(ctx: pointer): void;
export declare function LLVMPrintModuleToFile(module: pointer, filename: pointer, errorMessage: pointer): i32;
export declare function LLVMDisposeModule(module: pointer): void;
export declare function LLVMDisposeMessage(message: pointer): void;
export declare function LLVMInitializeX86TargetInfo(): void;
export declare function LLVMInitializeX86Target(): void;
export declare function LLVMInitializeX86TargetMC(): void;
export declare function LLVMInitializeX86AsmPrinter(): void;
export declare function LLVMInitializeWebAssemblyTargetInfo(): void;
export declare function LLVMInitializeWebAssemblyTarget(): void;
export declare function LLVMInitializeWebAssemblyTargetMC(): void;
export declare function LLVMInitializeWebAssemblyAsmPrinter(): void;
export declare function LLVMInitializeAArch64TargetInfo(): void;
export declare function LLVMInitializeAArch64Target(): void;
export declare function LLVMInitializeAArch64TargetMC(): void;
export declare function LLVMInitializeAArch64AsmPrinter(): void;
export declare function LLVMInitializeARMTargetInfo(): void;
export declare function LLVMInitializeARMTarget(): void;
export declare function LLVMInitializeARMTargetMC(): void;
export declare function LLVMInitializeARMAsmPrinter(): void;
export declare function LLVMGetTargetFromTriple(triple: pointer, targetOut: pointer, errorMessage: pointer): i32;
export declare function LLVMCreateTargetMachine(target: pointer, triple: pointer, cpu: pointer, features: pointer, level: i32, reloc: i32, codeModel: i32): pointer;
export declare function LLVMDisposeTargetMachine(tm: pointer): void;
export declare function LLVMTargetMachineEmitToFile(tm: pointer, module: pointer, filename: pointer, codegen: i32, errorMessage: pointer): i32;

// MCJIT
export declare function LLVMLinkInMCJIT(): void;
export declare function LLVMLoadLibraryPermanently(filename: pointer): i32;
export declare function LLVMGetNamedFunction(mod: pointer, name: pointer): pointer;
export declare function LLVMSetValueName2(val: pointer, name: pointer, nameLen: i64): void;
export declare function LLVMSetTarget(mod: pointer, triple: pointer): void;
export declare function LLVMCountParams(fn: pointer): i32;
export declare function LLVMCreateMCJITCompilerForModule(outEE: pointer, mod: pointer, options: pointer, sizeOfOptions: i64, outError: pointer): i32;
export declare function LLVMFindFunction(ee: pointer, name: pointer, outFn: pointer): i32;
export declare function LLVMRunFunction(ee: pointer, fn: pointer, numArgs: i32, args: pointer): pointer;
export declare function LLVMRunFunctionAsMain(ee: pointer, fn: pointer, argc: i32, argv: pointer, envp: pointer): i32;
export declare function LLVMGenericValueToInt(genVal: pointer, isSigned: i32): i64;
export declare function LLVMDisposeGenericValue(genVal: pointer): void;
export declare function LLVMDisposeExecutionEngine(ee: pointer): void;

// New Pass Manager (LLVMRunPasses)
export declare function LLVMCreatePassBuilderOptions(): pointer;
export declare function LLVMDisposePassBuilderOptions(opts: pointer): void;
export declare function LLVMRunPasses(mod: pointer, passes: pointer, tm: pointer, opts: pointer): pointer;
export declare function LLVMGetErrorMessage(err: pointer): pointer;
export declare function LLVMDisposeErrorMessage(msg: pointer): void;
export declare function LLVMGetFirstFunction(mod: pointer): pointer;
export declare function LLVMGetNextFunction(fn: pointer): pointer;
export declare function LLVMIsDeclaration(fn: pointer): i32;
export declare function LLVMGetEnumAttributeKindForName(name: pointer, sLen: i64): i32;
export declare function LLVMCreateEnumAttribute(ctx: pointer, kindId: i32, val: i64): pointer;
export declare function LLVMAddAttributeAtIndex(fn: pointer, idx: i32, attr: pointer): void;
export declare function LLVMAddModuleFlag(mod: pointer, behavior: i32, key: pointer, keyLen: i64, val: pointer): void;
export declare function LLVMInt32TypeInContext(ctx: pointer): pointer;
export declare function LLVMConstInt(intTy: pointer, n: i64, signExtend: i32): pointer;
export declare function LLVMValueAsMetadata(val: pointer): pointer;

export declare function link_elf(argc: i32, argv: pointer): boolean;
export declare function link_coff(argc: i32, argv: pointer): boolean;
export declare function link_macho(argc: i32, argv: pointer): boolean;
export declare function link_wasm(argc: i32, argv: pointer): boolean;
export declare function link_mingw(argc: i32, argv: pointer): boolean;

function write_ptr(dest: pointer, i32_idx: number, ptr: pointer): void {
  let addr: i64 = ptr as i64;
  let low: i32 = addr as i32;
  let high: i32 = (addr >> 32) as i32;
  ptr_write_i32(dest, i32_idx, low);
  ptr_write_i32(dest, i32_idx + 1, high);
}

function write_i64(dest: pointer, i32_idx: number, val: i64): void {
  let low: i32 = val as i32;
  let high: i32 = (val >> 32) as i32;
  ptr_write_i32(dest, i32_idx, low);
  ptr_write_i32(dest, i32_idx + 1, high);
}

function read_ptr(src: pointer, i32_idx: number): pointer {
  let low: i64 = (ptr_read_i32(src, i32_idx) as i64) & 0xFFFFFFFF;
  let high: i64 = ptr_read_i32(src, i32_idx + 1) as i64;
  let addr: i64 = low | (high << 32);
  return addr as pointer;
}

function makeMlirStringRef(str: string): pointer {
  let refBuf: pointer = malloc(16);
  if (refBuf === null) return null;
  write_ptr(refBuf, 0, str as pointer);
  write_i64(refBuf, 2, str.length as i64);
  return refBuf;
}

function disposeErrorOut(errMem: pointer): void {
  if (errMem === null) return;
  let msgPtr: pointer = read_ptr(errMem, 0);
  if (msgPtr !== null) {
    eprintln("  [LLVM] " + (msgPtr as string));
    LLVMDisposeMessage(msgPtr);
  }
}

function getMlirOptPrefix(optLevel: string): string {
  // Note: MLIR's `inline` pass defaults to max-iterations=4, inlining-threshold=-1U
  // and blows up exponentially on mutually recursive functions (e.g. std/json.ts).
  // Inlining is handled cleanly by LLVM's cost-model inliner in LLVMRunPasses.
  if (optLevel === "O1") {
    return "rype-ownership-verify,rype-devirtualize,rype-closure-opt,rype-union-opt,rype-escape-analysis,convert-rype-to-llvm,func.func(sccp,canonicalize,cse,loop-invariant-code-motion),symbol-dce,";
  }
  if (optLevel === "O2") {
    return "rype-ownership-verify,rype-devirtualize,rype-closure-opt,rype-union-opt,rype-escape-analysis,convert-rype-to-llvm,func.func(sccp,canonicalize,cse,loop-invariant-code-motion),symbol-dce,";
  }
  if (optLevel === "O3") {
    return "rype-ownership-verify,rype-devirtualize,rype-closure-opt,rype-union-opt,rype-escape-analysis,convert-rype-to-llvm,func.func(sccp,canonicalize,cse,loop-invariant-code-motion),symbol-dce,";
  }
  if (optLevel === "Os" || optLevel === "Oz") {
    return "rype-ownership-verify,rype-devirtualize,rype-closure-opt,rype-union-opt,rype-escape-analysis,convert-rype-to-llvm,func.func(sccp,canonicalize,cse),symbol-dce,";
  }
  return "rype-ownership-verify,convert-rype-to-llvm,";
}

function getLlvmCodeGenOptLevel(optLevel: string): i32 {
  if (optLevel === "O1") return 1;
  if (optLevel === "O2") return 2;
  if (optLevel === "O3") return 3;
  if (optLevel === "Os" || optLevel === "Oz") return 2;
  return 0;
}

function getLlvmPassPipeline(optLevel: string): string {
  if (optLevel === "O1") return "default<O1>";
  if (optLevel === "O2") return "default<O2>";
  if (optLevel === "O3") return "default<O3>";
  // LLVM 23 removed "default<Os>"/"default<Oz>" and requires "default<O2>" + optsize/minsize attrs.
  if (optLevel === "Os") return "default<O2>";
  if (optLevel === "Oz") return "default<O2>";
  return "";
}

function applySizeOptAttributes(llvmMod: pointer, llvmCtx: pointer, optLevel: string): void {
  if (optLevel !== "Os" && optLevel !== "Oz") return;
  let optSizeName: string = "optsize";
  let optSizeKind: i32 = LLVMGetEnumAttributeKindForName(optSizeName as pointer, 7);
  let optSizeAttr: pointer = optSizeKind !== 0 ? LLVMCreateEnumAttribute(llvmCtx, optSizeKind, 0) : null;
  let minSizeAttr: pointer = null;
  if (optLevel === "Oz") {
    let minSizeName: string = "minsize";
    let minSizeKind: i32 = LLVMGetEnumAttributeKindForName(minSizeName as pointer, 7);
    if (minSizeKind !== 0) {
      minSizeAttr = LLVMCreateEnumAttribute(llvmCtx, minSizeKind, 0);
    }
  }
  if (optSizeAttr === null && minSizeAttr === null) return;
  let fnIndex: i32 = -1; // LLVMAttributeFunctionIndex = ~0U
  let fn: pointer = LLVMGetFirstFunction(llvmMod);
  while (fn !== null) {
    if (LLVMIsDeclaration(fn) === 0) {
      if (optSizeAttr !== null) LLVMAddAttributeAtIndex(fn, fnIndex, optSizeAttr);
      if (minSizeAttr !== null) LLVMAddAttributeAtIndex(fn, fnIndex, minSizeAttr);
    }
    fn = LLVMGetNextFunction(fn);
  }
}

function runLlvmPassesOnModule(llvmMod: pointer, llvmCtx: pointer, tm: pointer, optLevel: string, passPipeline: string): boolean {
  if (passPipeline.length === 0) return true;
  applySizeOptAttributes(llvmMod, llvmCtx, optLevel);
  let opts: pointer = LLVMCreatePassBuilderOptions();
  if (opts === null) {
    eprintln("[Engine] LLVMCreatePassBuilderOptions başarısız!");
    return false;
  }
  let errRef: pointer = LLVMRunPasses(llvmMod, passPipeline as pointer, tm, opts);
  LLVMDisposePassBuilderOptions(opts);
  if (errRef !== null) {
    let msgPtr: pointer = LLVMGetErrorMessage(errRef);
    eprintln("[Engine] LLVMRunPasses (" + passPipeline + ") başarısız!");
    if (msgPtr !== null) {
      eprintln("  [LLVM] " + (msgPtr as string));
      LLVMDisposeErrorMessage(msgPtr);
    }
    return false;
  }
  return true;
}

function dumpLlvmModuleToFile(llvmMod: pointer, outputFile: string): void {
  let llFile: string = outputFile + ".ll";
  let dumpErr: pointer = malloc(8);
  if (dumpErr !== null) {
    write_ptr(dumpErr, 0, null);
    let dumpStatus: i32 = LLVMPrintModuleToFile(llvmMod, llFile as pointer, dumpErr);
    if (dumpStatus !== 0) {
      eprintln("[Engine] LLVM IR döküm hatası: " + llFile);
      disposeErrorOut(dumpErr);
    } else {
      println("  -> [LLVM IR] " + llFile + " yazıldı.");
    }
    free(dumpErr);
  }
}

export class CompilerEngine {
  static compile(
    mlirSource: string,
    outputFile: string,
    targetInfo: TargetInfo,
    nativeLibsHead: ArgNode,
    extraLibDirsHead: ArgNode,
    extraLibsHead: ArgNode,
    dumpLLVM: boolean,
    isJIT: boolean,
    optLevel: string,
    inputFile: string,
    debugInfo: boolean
  ): boolean {
    let effectiveOpt: string = optLevel.length > 0 ? optLevel : "O0";
    if (effectiveOpt !== "O0" && effectiveOpt !== "O1" && effectiveOpt !== "O2" && effectiveOpt !== "O3" && effectiveOpt !== "Os" && effectiveOpt !== "Oz") {
      eprintln("[Engine] Geçersiz optimizasyon seviyesi: " + effectiveOpt);
      return false;
    }
    let mlirOptPrefix: string = getMlirOptPrefix(effectiveOpt);
    let llvmPassPipeline: string = getLlvmPassPipeline(effectiveOpt);
    let codeGenLevel: i32 = getLlvmCodeGenOptLevel(effectiveOpt);
    let hostWin: boolean = TargetManager.hostIsWindows();

    println("  -> [1/6] MLIR ve LLVM motoru başlatılıyor (Opt: -" + effectiveOpt + ")...");
    mlirRegisterAllPasses();
    mlirRegisterRypePasses();

    let ctx: pointer = mlirContextCreate();
    if (ctx === null) {
      eprintln("[Engine] mlirContextCreate başarısız!");
      return false;
    }
    if (hostWin) {
      mlirContextEnableMultithreading(ctx, 0);
    }

    let reg: pointer = mlirDialectRegistryCreate();
    mlirRegisterAllDialects(reg);
    mlirRegisterRypeDialect(reg);
    mlirContextAppendDialectRegistry(ctx, reg);
    mlirDialectRegistryDestroy(reg);
    mlirContextLoadAllAvailableDialects(ctx);
    mlirRegisterAllLLVMTranslations(ctx);

    println("  -> [2/6] MLIR modülü ayrıştırılıyor...");
    let mod: pointer = null;
    if (hostWin) {
      let srcRef: pointer = makeMlirStringRef(mlirSource);
      if (srcRef === null) {
        mlirContextDestroy(ctx);
        eprintln("[Engine] MlirStringRef bellek ayırma hatası!");
        return false;
      }
      mod = mlirModuleCreateParse(ctx, srcRef, 0);
      free(srcRef);
    } else {
      mod = mlirModuleCreateParse(ctx, mlirSource as pointer, mlirSource.length as i64);
    }

    if (mod === null) {
      mlirContextDestroy(ctx);
      eprintln("[Engine] MLIR ayrıştırma hatası! Sözdizimi geçersiz.");
      return false;
    }

    println("  -> [3/6] PassManager lowering pipeline yürütülüyor (MLIR opt: -" + effectiveOpt + ")...");
    let pm: pointer = mlirPassManagerCreate(ctx);
    let opPm: pointer = mlirPassManagerGetAsOpPassManager(pm);

    let debugSuffix: string = debugInfo ? ",ensure-debug-info-scope-on-llvm-func" : "";
    let pipeline: string = mlirOptPrefix + "convert-vector-to-llvm,convert-math-to-llvm,convert-scf-to-cf,convert-cf-to-llvm,convert-arith-to-llvm,convert-func-to-llvm,reconcile-unrealized-casts" + debugSuffix;
    let pipeRes: i32 = 0;
    if (hostWin) {
      let pipeRef: pointer = makeMlirStringRef(pipeline);
      if (pipeRef === null) {
        mlirPassManagerDestroy(pm);
        mlirModuleDestroy(mod);
        mlirContextDestroy(ctx);
        eprintln("[Engine] Pipeline MlirStringRef bellek ayırma hatası!");
        return false;
      }
      pipeRes = mlirOpPassManagerAddPipeline(opPm, pipeRef, 0, null, null);
      free(pipeRef);
    } else {
      pipeRes = mlirOpPassManagerAddPipeline(opPm, pipeline as pointer, pipeline.length as i64, null, null);
    }

    if (pipeRes === 0) {
      mlirPassManagerDestroy(pm);
      mlirModuleDestroy(mod);
      mlirContextDestroy(ctx);
      eprintln("[Engine] Pass pipeline oluşturulamadı!");
      return false;
    }

    let op: pointer = mlirModuleGetOperation(mod);
    let runStatus: i32 = mlirPassManagerRunOnOp(pm, op);
    if (runStatus === 0) {
      mlirPassManagerDestroy(pm);
      mlirModuleDestroy(mod);
      mlirContextDestroy(ctx);
      eprintln("[Engine] MLIR lowering pass'leri başarısız oldu!");
      return false;
    }

    println("  -> [4/6] MLIR'dan LLVM IR modülüne çevriliyor...");
    let llvmCtx: pointer = LLVMContextCreate();
    let llvmMod: pointer = mlirTranslateModuleToLLVMIR(op, llvmCtx);
    if (llvmMod === null) {
      mlirPassManagerDestroy(pm);
      mlirModuleDestroy(mod);
      mlirContextDestroy(ctx);
      LLVMContextDispose(llvmCtx);
      eprintln("[Engine] LLVM IR çevirisi başarısız!");
      return false;
    }

    LLVMInitializeX86TargetInfo();
    LLVMInitializeX86Target();
    LLVMInitializeX86TargetMC();
    LLVMInitializeX86AsmPrinter();

    LLVMInitializeWebAssemblyTargetInfo();
    LLVMInitializeWebAssemblyTarget();
    LLVMInitializeWebAssemblyTargetMC();
    LLVMInitializeWebAssemblyAsmPrinter();

    LLVMInitializeAArch64TargetInfo();
    LLVMInitializeAArch64Target();
    LLVMInitializeAArch64TargetMC();
    LLVMInitializeAArch64AsmPrinter();

    LLVMInitializeARMTargetInfo();
    LLVMInitializeARMTarget();
    LLVMInitializeARMTargetMC();
    LLVMInitializeARMAsmPrinter();

    let targetMem: pointer = malloc(8);
    let errMem: pointer = malloc(8);
    if (targetMem === null || errMem === null) {
      if (targetMem !== null) free(targetMem);
      if (errMem !== null) free(errMem);
      LLVMDisposeModule(llvmMod);
      LLVMContextDispose(llvmCtx);
      mlirPassManagerDestroy(pm);
      mlirModuleDestroy(mod);
      mlirContextDestroy(ctx);
      eprintln("[Engine] Target belleği ayrılamadı!");
      return false;
    }
    write_ptr(targetMem, 0, null);
    write_ptr(errMem, 0, null);

    let tripleStr: string = targetInfo.triple;
    let getTargetStatus: i32 = LLVMGetTargetFromTriple(tripleStr as pointer, targetMem, errMem);
    if (getTargetStatus !== 0) {
      eprintln("[Engine] LLVM hedef mimariyi desteklemiyor (" + targetInfo.triple + ")");
      disposeErrorOut(errMem);
      free(targetMem);
      free(errMem);
      LLVMDisposeModule(llvmMod);
      LLVMContextDispose(llvmCtx);
      mlirPassManagerDestroy(pm);
      mlirModuleDestroy(mod);
      mlirContextDestroy(ctx);
      return false;
    }

    let target: pointer = read_ptr(targetMem, 0);
    free(targetMem);
    free(errMem);

    let emptyStr: string = "";
    let cpuStr: string = "generic";
    let tm: pointer = LLVMCreateTargetMachine(
      target,
      tripleStr as pointer,
      cpuStr as pointer,
      emptyStr as pointer,
      codeGenLevel,
      targetInfo.relocMode,
      0  // LLVMCodeModelDefault
    );
    if (tm === null) {
      eprintln("[Engine] LLVMCreateTargetMachine başarısız!");
      LLVMDisposeModule(llvmMod);
      LLVMContextDispose(llvmCtx);
      mlirPassManagerDestroy(pm);
      mlirModuleDestroy(mod);
      mlirContextDestroy(ctx);
      return false;
    }

    if (isJIT) {
      LLVMSetTarget(llvmMod, tripleStr as pointer);
    }

    if (debugInfo) {
      let i32Ty: pointer = LLVMInt32TypeInContext(llvmCtx);
      // LLVMModuleFlagBehaviorWarning = 1
      if (targetInfo.isWindows) {
        let cvKey: string = "CodeView";
        let cvVal: pointer = LLVMValueAsMetadata(LLVMConstInt(i32Ty, 1, 0));
        LLVMAddModuleFlag(llvmMod, 1, cvKey as pointer, 8, cvVal);
      } else {
        let dwKey: string = "Dwarf Version";
        let dwVal: pointer = LLVMValueAsMetadata(LLVMConstInt(i32Ty, 4, 0));
        LLVMAddModuleFlag(llvmMod, 1, dwKey as pointer, 13, dwVal);
      }
    }

    if (llvmPassPipeline.length > 0) {
      println("     LLVM New Pass Manager: " + llvmPassPipeline);
      if (!runLlvmPassesOnModule(llvmMod, llvmCtx, tm, effectiveOpt, llvmPassPipeline)) {
        LLVMDisposeTargetMachine(tm);
        LLVMDisposeModule(llvmMod);
        LLVMContextDispose(llvmCtx);
        mlirPassManagerDestroy(pm);
        mlirModuleDestroy(mod);
        mlirContextDestroy(ctx);
        return false;
      }
    }

    if (dumpLLVM) {
      dumpLlvmModuleToFile(llvmMod, outputFile);
    }

    if (isJIT) {
      LLVMLoadLibraryPermanently(null);
      if (hostWin) {
        let ucrtName: string = "ucrtbase.dll";
        let msvcrtName: string = "msvcrt.dll";
        let k32Name: string = "kernel32.dll";
        let wpName: string = "libwinpthread-1.dll";
        LLVMLoadLibraryPermanently(ucrtName as pointer);
        LLVMLoadLibraryPermanently(msvcrtName as pointer);
        LLVMLoadLibraryPermanently(k32Name as pointer);
        LLVMLoadLibraryPermanently(wpName as pointer);
        // Windows UCRT DLL'leri POSIX write/read yerine _write/_read export eder
        let wFrom: string = "write";
        let wTo: string = "_write";
        let wFn: pointer = LLVMGetNamedFunction(llvmMod, wFrom as pointer);
        if (wFn !== null && LLVMIsDeclaration(wFn) !== 0) {
          LLVMSetValueName2(wFn, wTo as pointer, 6);
        }
        let rFrom: string = "read";
        let rTo: string = "_read";
        let rFn: pointer = LLVMGetNamedFunction(llvmMod, rFrom as pointer);
        if (rFn !== null && LLVMIsDeclaration(rFn) !== 0) {
          LLVMSetValueName2(rFn, rTo as pointer, 5);
        }
        let mFrom: string = "mkdir";
        let mTo: string = "_mkdir";
        let mFn: pointer = LLVMGetNamedFunction(llvmMod, mFrom as pointer);
        if (mFn !== null && LLVMIsDeclaration(mFn) !== 0) {
          LLVMSetValueName2(mFn, mTo as pointer, 6);
        }
      }

      LLVMDisposeTargetMachine(tm);
      println("  -> [5/5] [MCJIT] Doğrudan bellek içi yürütme başlatılıyor...");
      LLVMLinkInMCJIT();
      let eeMem: pointer = malloc(8);
      let jitErr: pointer = malloc(8);
      if (eeMem === null || jitErr === null) {
        if (eeMem !== null) free(eeMem);
        if (jitErr !== null) free(jitErr);
        LLVMDisposeModule(llvmMod);
        LLVMContextDispose(llvmCtx);
        mlirPassManagerDestroy(pm);
        mlirModuleDestroy(mod);
        mlirContextDestroy(ctx);
        eprintln("[Engine] JIT bellek ayırma hatası!");
        return false;
      }
      write_ptr(eeMem, 0, null);
      write_ptr(jitErr, 0, null);
      let jitStatus: i32 = LLVMCreateMCJITCompilerForModule(eeMem, llvmMod, null, 0, jitErr);
      if (jitStatus !== 0) {
        eprintln("[Engine] MCJIT oluşturulamadı!");
        disposeErrorOut(jitErr);
        free(eeMem);
        free(jitErr);
        LLVMDisposeModule(llvmMod);
        LLVMContextDispose(llvmCtx);
        mlirPassManagerDestroy(pm);
        mlirModuleDestroy(mod);
        mlirContextDestroy(ctx);
        return false;
      }
      free(jitErr);

      let ee: pointer = read_ptr(eeMem, 0);
      free(eeMem);

      let fnMem: pointer = malloc(8);
      if (fnMem === null) {
        LLVMDisposeExecutionEngine(ee);
        LLVMContextDispose(llvmCtx);
        mlirPassManagerDestroy(pm);
        mlirModuleDestroy(mod);
        mlirContextDestroy(ctx);
        return false;
      }
      write_ptr(fnMem, 0, null);
      let findStatus: i32 = LLVMFindFunction(ee, "main" as pointer, fnMem);
      let jitOk: boolean = false;
      if (findStatus === 0) {
        let mainFn: pointer = read_ptr(fnMem, 0);
        let paramCount: i32 = LLVMCountParams(mainFn);
        let exitCode: i64 = 0;
        if (paramCount === 0) {
          let retVal: pointer = LLVMRunFunction(ee, mainFn, 0, null);
          if (retVal !== null) {
            exitCode = LLVMGenericValueToInt(retVal, 1);
            LLVMDisposeGenericValue(retVal);
          }
        } else {
          let argv0: string = inputFile.length > 0 ? inputFile : (outputFile.length > 0 ? outputFile : "rypescript-jit");
          let argvMem: pointer = malloc(16);
          let envpMem: pointer = malloc(8);
          if (argvMem !== null && envpMem !== null) {
            write_ptr(argvMem, 0, argv0 as pointer);
            write_ptr(argvMem, 2, null);
            write_ptr(envpMem, 0, null);
            exitCode = LLVMRunFunctionAsMain(ee, mainFn, 1, argvMem, envpMem) as i64;
          } else {
            eprintln("[Engine] JIT argv/envp belleği ayrılamadı!");
          }
          if (argvMem !== null) free(argvMem);
          if (envpMem !== null) free(envpMem);
        }
        println("  -> [MCJIT] Çıkış kodu: " + exitCode);
        jitOk = true;
      } else {
        eprintln("[Engine] MCJIT içinde @main bulunamadı!");
      }
      free(fnMem);
      LLVMDisposeExecutionEngine(ee);
      LLVMContextDispose(llvmCtx);
      mlirPassManagerDestroy(pm);
      mlirModuleDestroy(mod);
      mlirContextDestroy(ctx);
      return jitOk;
    }

    println("  -> [5/6] [AOT] LLVM TargetMachine ile doğrudan nesne dosyası üretiliyor (Hedef: " + targetInfo.triple + ", Format: " + targetInfo.format + ", Opt: -" + effectiveOpt + ")...");

    let objExt: string = (targetInfo.isWindows && targetInfo.linkerFlavor === "link_coff") ? ".obj" : ".o";
    let objFile: string = outputFile + objExt;

    let errOut: pointer = malloc(8);
    if (errOut === null) {
      LLVMDisposeTargetMachine(tm);
      LLVMDisposeModule(llvmMod);
      LLVMContextDispose(llvmCtx);
      mlirPassManagerDestroy(pm);
      mlirModuleDestroy(mod);
      mlirContextDestroy(ctx);
      return false;
    }
    write_ptr(errOut, 0, null);

    // LLVMCodeGenFileType: 1 = LLVMObjectFile (.o / .obj)
    let emitStatus: i32 = LLVMTargetMachineEmitToFile(tm, llvmMod, objFile as pointer, 1, errOut);
    if (emitStatus !== 0) {
      eprintln("[Engine] LLVM doğrudan nesne dosyasına derleyemedi!");
      disposeErrorOut(errOut);
      free(errOut);
      LLVMDisposeTargetMachine(tm);
      LLVMDisposeModule(llvmMod);
      LLVMContextDispose(llvmCtx);
      mlirPassManagerDestroy(pm);
      mlirModuleDestroy(mod);
      mlirContextDestroy(ctx);
      return false;
    }
    free(errOut);

    println("  -> [6/6] [In-Process LLD] " + targetInfo.linkerFlavor + " ile bağlanıyor (Format: " + targetInfo.format + ")...");
    let argList: ArgList = TargetManager.getLinkerArgs(targetInfo, objFile, outputFile, nativeLibsHead, extraLibDirsHead, extraLibsHead);
    let argc: number = argList.count;
    let linkOk: boolean = false;

    if (argc > 0) {
      let argvMem: pointer = malloc(argc * 8);
      if (argvMem === null) {
        eprintln("[Engine] Linker argv belleği ayrılamadı!");
      } else {
        let idx: number = 0;
        let curr = argList.head;
        while (curr !== null && idx < argc) {
          write_ptr(argvMem, idx * 2, curr.val as pointer);
          idx = idx + 1;
          curr = curr.next;
        }

        if (targetInfo.linkerFlavor === "link_elf") {
          linkOk = link_elf(argc as i32, argvMem);
        } else if (targetInfo.linkerFlavor === "link_wasm") {
          linkOk = link_wasm(argc as i32, argvMem);
        } else if (targetInfo.linkerFlavor === "link_coff") {
          linkOk = link_coff(argc as i32, argvMem);
        } else if (targetInfo.linkerFlavor === "link_macho") {
          linkOk = link_macho(argc as i32, argvMem);
        } else if (targetInfo.linkerFlavor === "link_mingw") {
          linkOk = link_mingw(argc as i32, argvMem);
        }
        free(argvMem);
      }
    } else {
      eprintln("[Engine] TargetManager boş linker argüman listesi döndürdü: " + targetInfo.linkerFlavor);
    }

    LLVMDisposeTargetMachine(tm);
    LLVMDisposeModule(llvmMod);
    LLVMContextDispose(llvmCtx);
    mlirPassManagerDestroy(pm);
    mlirModuleDestroy(mod);
    mlirContextDestroy(ctx);

    if (!linkOk) {
      eprintln("[Engine] In-Process LLD (" + targetInfo.linkerFlavor + ") linkleme hatası!");
      return false;
    }

    println("  -> [Nesne Dosyası] " + objFile + " saklandı.");
    return true;
  }
}
