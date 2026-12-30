// stage1/src/ir/lowerers/NapiLowerer.ts
// Gerçek Node-API (.node) C-Extension Lowering
// Güvenlik sertleştirmeleri dahil:
//  - napi_get_value_bool: i8 sıfır ilklendirmeli + cmpi ne, 0 -> i1
//  - napi_get_value_string_utf8: iki geçişli dinamik UTF-8 tampon + UINT64_MAX wrap-around + st2==0 kontrolü

import { LowererContext } from "../LowererContext.ts";
import { ModuleInfo } from "../../frontend/ModuleResolver.ts";
import { ASTDoc, ASTNode } from "../../frontend/ASTNode.ts";
import { SSAValue } from "../MLIRBuilder.ts";

class NapiFnEntry {
  origName: string;
  exportName: string;
  wrapperName: string;
  next: NapiFnEntry;

  constructor(origName: string, exportName: string, wrapperName: string) {
    this.origName = origName;
    this.exportName = exportName;
    this.wrapperName = wrapperName;
    this.next = null;
  }
}

export class NapiLowerer {
  ctx: LowererContext;
  entriesHead: NapiFnEntry;
  entriesTail: NapiFnEntry;
  entryCount: number;

  constructor(ctx: LowererContext) {
    this.ctx = ctx;
    this.entriesHead = null;
    this.entriesTail = null;
    this.entryCount = 0;
  }

  appendEntry(origName: string, exportName: string, wrapperName: string): void {
    let entry = new NapiFnEntry(origName, exportName, wrapperName);
    if (this.entriesHead === null) {
      this.entriesHead = entry;
      this.entriesTail = entry;
    } else {
      this.entriesTail.next = entry;
      this.entriesTail = entry;
    }
    this.entryCount = this.entryCount + 1;
  }

  emitNapiWrappers(firstModule: ModuleInfo): void {
    this.entriesHead = null;
    this.entriesTail = null;
    this.entryCount = 0;

    let currMod = firstModule;
    while (currMod !== null) {
      if (currMod.decorators !== null && currMod.astJson.length > 0) {
        let doc = new ASTDoc(currMod.astJson);
        if (doc.root !== null) {
          let prog = doc.root.get("program");
          if (prog !== null) {
            let stmt = prog.firstChild;
            while (stmt !== null) {
              let decl = stmt;
              if (stmt.type === "ExportNamedDeclaration" || stmt.type === "ExportDefaultDeclaration") {
                if (stmt.declaration !== null) decl = stmt.declaration;
              }
              if (decl.type === "FunctionDeclaration" && decl.id !== null) {
                let fnName: string = decl.id.name;
                if (currMod.decorators.hasDecorator(fnName, "napi")) {
                  let expName: string = currMod.decorators.getDecoratorArg(fnName, "export_name");
                  if (expName.length === 0) expName = fnName;
                  this.appendEntry(fnName, expName, "__napi_wrap_" + fnName);
                }
              }
              stmt = stmt.next;
            }
          }
          doc.dispose();
        }
      }
      currMod = currMod.next;
    }

    let head = this.entriesHead;
    let count: number = this.entryCount;
    if (count === 0) return;

    let builder = this.ctx.builder;
    // N-API dış C bildirimleri
    builder.emitRaw("  llvm.func @napi_get_cb_info(!llvm.ptr, !llvm.ptr, !llvm.ptr, !llvm.ptr, !llvm.ptr, !llvm.ptr) -> i32");
    builder.emitRaw("  llvm.func @napi_get_value_double(!llvm.ptr, !llvm.ptr, !llvm.ptr) -> i32");
    builder.emitRaw("  llvm.func @napi_get_value_bool(!llvm.ptr, !llvm.ptr, !llvm.ptr) -> i32");
    builder.emitRaw("  llvm.func @napi_get_value_string_utf8(!llvm.ptr, !llvm.ptr, !llvm.ptr, i64, !llvm.ptr) -> i32");
    builder.emitRaw("  llvm.func @napi_create_double(!llvm.ptr, f64, !llvm.ptr) -> i32");
    builder.emitRaw("  llvm.func @napi_get_boolean(!llvm.ptr, i1, !llvm.ptr) -> i32");
    builder.emitRaw("  llvm.func @napi_create_string_utf8(!llvm.ptr, !llvm.ptr, i64, !llvm.ptr) -> i32");
    builder.emitRaw("  llvm.func @napi_define_properties(!llvm.ptr, !llvm.ptr, i64, !llvm.ptr) -> i32");
    builder.emitRaw("");

    // 1. Her @napi fonksiyonu için wrapper thunk
    let fn = head;
    while (fn !== null) {
      let sig = this.ctx.funcRegistry.get(fn.origName);
      if (sig !== null) {
        builder.beginFunction("func.func @" + fn.wrapperName + "(%arg_env: !llvm.ptr, %arg_info: !llvm.ptr) -> !llvm.ptr");
        let pCount: i64 = sig.paramCount as i64;
        let arrSz: i64 = pCount > 0 ? pCount : 1;
        let cParamCnt = builder.nextSSA();
        builder.emit(cParamCnt + " = llvm.mlir.constant(" + pCount + " : i64) : i64");
        let argcSlot = builder.allocateStack("i64");
        builder.store(argcSlot, new SSAValue(cParamCnt, "i64"));

        let arrType: string = "!llvm.array<" + arrSz + " x !llvm.ptr>";
        let argsArray = builder.allocateStack(arrType);
        let nullPtr = builder.nextSSA();
        builder.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
        let cbRes = builder.nextSSA();
        builder.emit(cbRes + " = llvm.call @napi_get_cb_info(%arg_env, %arg_info, " + argcSlot.ptr + ", " + argsArray.ptr + ", " + nullPtr + ", " + nullPtr + ") : (!llvm.ptr, !llvm.ptr, !llvm.ptr, !llvm.ptr, !llvm.ptr, !llvm.ptr) -> i32");

        let callArgs: string = "";
        let callTypes: string = "";
        for (let i: i32 = 0; i < (sig.paramCount as i32); i++) {
          let pType: string = sig.getParam(i);
          let elemGEP = builder.nextSSA();
          builder.emit(elemGEP + " = llvm.getelementptr " + argsArray.ptr + "[0, " + i + "] : (!llvm.ptr) -> !llvm.ptr, " + arrType);
          let napiVal = builder.load(new SSAValue(elemGEP, "!llvm.ptr"), "!llvm.ptr");
          let argSSA: string = "";

          if (pType === "f64" || pType === "i64" || pType === "i32") {
            let outSlot = builder.allocateStack("f64");
            let zF = builder.createConstant(0.0, "f64");
            builder.store(outSlot, zF);
            let st = builder.nextSSA();
            builder.emit(st + " = llvm.call @napi_get_value_double(%arg_env, " + napiVal.ssa + ", " + outSlot.ptr + ") : (!llvm.ptr, !llvm.ptr, !llvm.ptr) -> i32");
            let loaded = builder.load(outSlot, "f64");
            if (pType !== "f64") loaded = builder.coerceType(loaded, pType);
            argSSA = loaded.ssa;
          } else if (pType === "i1") {
            // Güvenlik: outSlot sıfır ilklendirme (başarısızlıkta başlatılmamış bellek okunmasın)
            let outSlot = builder.allocateStack("i8");
            let zeroI8 = builder.nextSSA();
            builder.emit(zeroI8 + " = arith.constant 0 : i8");
            builder.store(outSlot, new SSAValue(zeroI8, "i8"));
            let st = builder.nextSSA();
            builder.emit(st + " = llvm.call @napi_get_value_bool(%arg_env, " + napiVal.ssa + ", " + outSlot.ptr + ") : (!llvm.ptr, !llvm.ptr, !llvm.ptr) -> i32");
            let rawByte = builder.load(outSlot, "i8");
            let asBool = builder.nextSSA();
            builder.emit(asBool + " = arith.cmpi ne, " + rawByte.ssa + ", " + zeroI8 + " : i8");
            argSSA = asBool;
          } else {
            // İki geçişli dinamik UTF-8 string okuma + UINT64_MAX taşma ve st2==0 kontrolü
            let c0_64 = builder.nextSSA();
            builder.emit(c0_64 + " = llvm.mlir.constant(0 : i64) : i64");
            let c1_64 = builder.nextSSA();
            builder.emit(c1_64 + " = llvm.mlir.constant(1 : i64) : i64");
            let c0_32 = builder.nextSSA();
            builder.emit(c0_32 + " = arith.constant 0 : i32");
            let c0_8 = builder.nextSSA();
            builder.emit(c0_8 + " = arith.constant 0 : i8");

            let lenSlot = builder.allocateStack("i64");
            builder.store(lenSlot, new SSAValue(c0_64, "i64"));
            let st1 = builder.nextSSA();
            builder.emit(st1 + " = llvm.call @napi_get_value_string_utf8(%arg_env, " + napiVal.ssa + ", " + nullPtr + ", " + c0_64 + ", " + lenSlot.ptr + ") : (!llvm.ptr, !llvm.ptr, !llvm.ptr, i64, !llvm.ptr) -> i32");
            let ok1 = builder.nextSSA();
            builder.emit(ok1 + " = arith.cmpi eq, " + st1 + ", " + c0_32 + " : i32");

            let strSlot = builder.allocateStack("!llvm.ptr");
            let emptyStr = builder.createStringConstant("");
            builder.store(strSlot, emptyStr);

            builder.emit("scf.if " + ok1 + " {");
            let realLen = builder.load(lenSlot, "i64");
            let allocSz = builder.nextSSA();
            builder.emit(allocSz + " = arith.addi " + realLen.ssa + ", " + c1_64 + " : i64");
            let noOverflow = builder.nextSSA();
            builder.emit(noOverflow + " = arith.cmpi ugt, " + allocSz + ", " + realLen.ssa + " : i64");
            builder.emit("  scf.if " + noOverflow + " {");
            let strBuf = builder.nextSSA();
            builder.emit("    " + strBuf + " = llvm.call @malloc(" + allocSz + ") : (i64) -> !llvm.ptr");
            let isNonNull = builder.nextSSA();
            builder.emit("    " + isNonNull + ' = llvm.icmp "ne" ' + strBuf + ", " + nullPtr + " : !llvm.ptr");
            builder.emit("    scf.if " + isNonNull + " {");
            let copiedSlot = builder.allocateStack("i64");
            let st2 = builder.nextSSA();
            builder.emit("      " + st2 + " = llvm.call @napi_get_value_string_utf8(%arg_env, " + napiVal.ssa + ", " + strBuf + ", " + allocSz + ", " + copiedSlot.ptr + ") : (!llvm.ptr, !llvm.ptr, !llvm.ptr, i64, !llvm.ptr) -> i32");
            let ok2 = builder.nextSSA();
            builder.emit("      " + ok2 + " = arith.cmpi eq, " + st2 + ", " + c0_32 + " : i32");
            builder.emit("      scf.if " + ok2 + " {");
            let termP = builder.nextSSA();
            builder.emit("        " + termP + " = llvm.getelementptr " + strBuf + "[" + realLen.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, i8");
            builder.emit("        llvm.store " + c0_8 + ", " + termP + " : i8, !llvm.ptr");
            builder.emit("        llvm.store " + strBuf + ", " + strSlot.ptr + " : !llvm.ptr, !llvm.ptr");
            builder.emit("      } else {");
            builder.emit("        llvm.call @free(" + strBuf + ") : (!llvm.ptr) -> ()");
            builder.emit("      }");
            builder.emit("    }");
            builder.emit("  }");
            builder.emit("}");
            let finalStr = builder.load(strSlot, "!llvm.ptr");
            argSSA = finalStr.ssa;
          }

          if (i > 0) {
            callArgs = callArgs + ", ";
            callTypes = callTypes + ", ";
          }
          callArgs = callArgs + argSSA;
          callTypes = callTypes + pType;
        }

        if (sig.retType === "none") {
          builder.emit("func.call @" + fn.origName + "(" + callArgs + ") : (" + callTypes + ") -> ()");
          builder.createReturn(new SSAValue(nullPtr, "!llvm.ptr"));
        } else {
          let natRes = builder.nextSSA();
          builder.emit(natRes + " = func.call @" + fn.origName + "(" + callArgs + ") : (" + callTypes + ") -> " + sig.retType);
          let jsRetSlot = builder.allocateStack("!llvm.ptr");
          builder.store(jsRetSlot, new SSAValue(nullPtr, "!llvm.ptr"));
          if (sig.retType === "f64" || sig.retType === "i64" || sig.retType === "i32") {
            let asF64 = builder.coerceType(new SSAValue(natRes, sig.retType), "f64");
            let cr = builder.nextSSA();
            builder.emit(cr + " = llvm.call @napi_create_double(%arg_env, " + asF64.ssa + ", " + jsRetSlot.ptr + ") : (!llvm.ptr, f64, !llvm.ptr) -> i32");
          } else if (sig.retType === "i1") {
            let cr = builder.nextSSA();
            builder.emit(cr + " = llvm.call @napi_get_boolean(%arg_env, " + natRes + ", " + jsRetSlot.ptr + ") : (!llvm.ptr, i1, !llvm.ptr) -> i32");
          } else if (sig.retType === "!llvm.ptr" || sig.isRetString) {
            let len64 = builder.nextSSA();
            builder.emit(len64 + " = func.call @rts_strlen(" + natRes + ") : (!llvm.ptr) -> i64");
            let cr = builder.nextSSA();
            builder.emit(cr + " = llvm.call @napi_create_string_utf8(%arg_env, " + natRes + ", " + len64 + ", " + jsRetSlot.ptr + ") : (!llvm.ptr, !llvm.ptr, i64, !llvm.ptr) -> i32");
          }
          let outJs = builder.load(jsRetSlot, "!llvm.ptr");
          builder.createReturn(outJs);
        }
        builder.endFunction();
      }
      fn = fn.next;
    }

    // 2. Modül kayıt noktası: napi_register_module_v1
    builder.beginFunction("func.func @napi_register_module_v1(%arg_env: !llvm.ptr, %arg_exports: !llvm.ptr) -> !llvm.ptr");
    let cnt64: i64 = count as i64;
    let descType: string = "!llvm.struct<(!llvm.ptr, !llvm.ptr, !llvm.ptr, !llvm.ptr, !llvm.ptr, !llvm.ptr, i32, !llvm.ptr)>";
    let propArrType: string = "!llvm.array<" + cnt64 + " x " + descType + ">";
    let propArray = builder.allocateStack(propArrType);
    let nullPtr = builder.nextSSA();
    builder.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
    let zeroI32 = builder.createConstant(0, "i32");

    let idx: i32 = 0;
    fn = head;
    while (fn !== null) {
      let nameSym = builder.getOrRegisterString(fn.exportName);
      let nameAddr = builder.nextSSA();
      builder.emit(nameAddr + " = llvm.mlir.addressof " + nameSym + " : !llvm.ptr");
      let wrapConst = builder.nextSSA();
      builder.emit(wrapConst + " = func.constant @" + fn.wrapperName + " : (!llvm.ptr, !llvm.ptr) -> !llvm.ptr");
      let wrapPtr = builder.nextSSA();
      builder.emit(wrapPtr + " = builtin.unrealized_conversion_cast " + wrapConst + " : (!llvm.ptr, !llvm.ptr) -> !llvm.ptr to !llvm.ptr");

      let p0 = builder.nextSSA();
      builder.emit(p0 + " = llvm.getelementptr " + propArray.ptr + "[0, " + idx + ", 0] : (!llvm.ptr) -> !llvm.ptr, " + propArrType);
      builder.emit("llvm.store " + nameAddr + ", " + p0 + " : !llvm.ptr, !llvm.ptr");
      let p1 = builder.nextSSA();
      builder.emit(p1 + " = llvm.getelementptr " + propArray.ptr + "[0, " + idx + ", 1] : (!llvm.ptr) -> !llvm.ptr, " + propArrType);
      builder.emit("llvm.store " + nullPtr + ", " + p1 + " : !llvm.ptr, !llvm.ptr");
      let p2 = builder.nextSSA();
      builder.emit(p2 + " = llvm.getelementptr " + propArray.ptr + "[0, " + idx + ", 2] : (!llvm.ptr) -> !llvm.ptr, " + propArrType);
      builder.emit("llvm.store " + wrapPtr + ", " + p2 + " : !llvm.ptr, !llvm.ptr");
      let p3 = builder.nextSSA();
      builder.emit(p3 + " = llvm.getelementptr " + propArray.ptr + "[0, " + idx + ", 3] : (!llvm.ptr) -> !llvm.ptr, " + propArrType);
      builder.emit("llvm.store " + nullPtr + ", " + p3 + " : !llvm.ptr, !llvm.ptr");
      let p4 = builder.nextSSA();
      builder.emit(p4 + " = llvm.getelementptr " + propArray.ptr + "[0, " + idx + ", 4] : (!llvm.ptr) -> !llvm.ptr, " + propArrType);
      builder.emit("llvm.store " + nullPtr + ", " + p4 + " : !llvm.ptr, !llvm.ptr");
      let p5 = builder.nextSSA();
      builder.emit(p5 + " = llvm.getelementptr " + propArray.ptr + "[0, " + idx + ", 5] : (!llvm.ptr) -> !llvm.ptr, " + propArrType);
      builder.emit("llvm.store " + nullPtr + ", " + p5 + " : !llvm.ptr, !llvm.ptr");
      let p6 = builder.nextSSA();
      builder.emit(p6 + " = llvm.getelementptr " + propArray.ptr + "[0, " + idx + ", 6] : (!llvm.ptr) -> !llvm.ptr, " + propArrType);
      builder.emit("llvm.store " + zeroI32.ssa + ", " + p6 + " : i32, !llvm.ptr");
      let p7 = builder.nextSSA();
      builder.emit(p7 + " = llvm.getelementptr " + propArray.ptr + "[0, " + idx + ", 7] : (!llvm.ptr) -> !llvm.ptr, " + propArrType);
      builder.emit("llvm.store " + nullPtr + ", " + p7 + " : !llvm.ptr, !llvm.ptr");

      idx = idx + 1;
      fn = fn.next;
    }

    let cCnt = builder.nextSSA();
    builder.emit(cCnt + " = llvm.mlir.constant(" + cnt64 + " : i64) : i64");
    let defRes = builder.nextSSA();
    builder.emit(defRes + " = llvm.call @napi_define_properties(%arg_env, %arg_exports, " + cCnt + ", " + propArray.ptr + ") : (!llvm.ptr, !llvm.ptr, i64, !llvm.ptr) -> i32");
    builder.createReturn(new SSAValue("%arg_exports", "!llvm.ptr"));
    builder.endFunction();
  }
}
