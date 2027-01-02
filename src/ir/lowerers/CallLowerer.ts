// stage1/src/ir/lowerers/CallLowerer.ts
// VCall dinamik dispatch, spawn/join doğrulama ve null guard, güvenli assert,
// Ok/Err/unwrap, Map/Set (rts_map_*_str_ptr), dinamik parametre listesi ve rest/spread.

import { ASTNode } from "../../frontend/ASTNode.ts";
import { MLIRBuilder, SSAValue } from "../MLIRBuilder.ts";
import { LowererContext } from "../LowererContext.ts";
import { strContainsUtil } from "../LowererTypes.ts";

export class CallLowerer {
  ctx: LowererContext;
  builder: MLIRBuilder;

  constructor(ctx: LowererContext) {
    this.ctx = ctx;
    this.builder = ctx.builder;
  }

  lowerCallExpression(expr: ASTNode): SSAValue {
    if (expr === null || expr.callee === null) {
      return new SSAValue("", "none");
    }

    let simdRes = this.ctx.tryLowerSIMDCall(expr);
    if (simdRes !== null) {
      return simdRes;
    }

    let callee = expr.callee;

    // 1. Built-in String Metotları
    if (callee.type === "MemberExpression" && callee.property !== null) {
      let propName: string = callee.property.name;

      if (propName === "charCodeAt") {
        let base = this.ctx.lowerExpression(callee.object);
        if (base.isString && !base.isArray && base.structName.length === 0) {
          let idxVal = expr.firstChild !== null ? this.ctx.lowerExpression(expr.firstChild) : this.builder.createConstant(0, "i64");
          let idxI64 = this.builder.coerceType(idxVal, "i64");
          let charPtr = this.builder.nextSSA();
          this.builder.emit(charPtr + " = llvm.getelementptr " + base.ssa + "[" + idxI64.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, i8");
          let byteVal = this.builder.load(new SSAValue(charPtr, "!llvm.ptr"), "i8");
          let extSSA = this.builder.nextSSA();
          this.builder.emit(extSSA + " = arith.extui " + byteVal.ssa + " : i8 to i32");
          return new SSAValue(extSSA, "i32");
        }
      }

      if (propName === "slice" || propName === "substring") {
        let base = this.ctx.lowerExpression(callee.object);
        if (base.isString && !base.isArray && base.structName.length === 0) {
          let startVal = this.ctx.lowerExpression(expr.firstChild);
          let startI64 = this.builder.coerceType(startVal, "i64");
          let endI64: SSAValue = null;
          if (expr.firstChild !== null && expr.firstChild.next !== null) {
            let endVal = this.ctx.lowerExpression(expr.firstChild.next);
            endI64 = this.builder.coerceType(endVal, "i64");
          }
          if (endI64 === null) endI64 = this.builder.createConstant(-1, "i64");
          let sliceSSA = this.builder.nextSSA();
          this.builder.emit(sliceSSA + " = func.call @rts_str_slice(" + base.ssa + ", " + startI64.ssa + ", " + endI64.ssa + ") : (!llvm.ptr, i64, i64) -> !llvm.ptr");
          let res = new SSAValue(sliceSSA, "!llvm.ptr");
          res.isString = true;
          return res;
        }
      }

      if (callee.object !== null && callee.object.name === "String" && propName === "fromCharCode") {
        let codeVal = this.ctx.lowerExpression(expr.firstChild);
        let codeI32 = this.builder.coerceType(codeVal, "i32");
        let truncSSA = this.builder.nextSSA();
        this.builder.emit(truncSSA + " = arith.trunci " + codeI32.ssa + " : i32 to i8");
        let buf = this.builder.allocateHeap(2);
        this.builder.store(buf, new SSAValue(truncSSA, "i8"));
        let c1 = this.builder.createConstant(1, "i64");
        let endPtr = this.builder.nextSSA();
        this.builder.emit(endPtr + " = llvm.getelementptr " + buf.ptr + "[" + c1.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, i8");
        let c0_i8 = this.builder.nextSSA();
        this.builder.emit(c0_i8 + " = llvm.mlir.constant(0 : i8) : i8");
        this.builder.emit("llvm.store " + c0_i8 + ", " + endPtr + " : i8, !llvm.ptr");
        buf.isString = true;
        return buf;
      }
    }

    if (callee.type === "Identifier") {
      let cname: string = callee.name;

      if (cname === "move") {
        let argNode = expr.firstChild;
        let val = this.ctx.lowerExpression(argNode);
        if (val.type === "!llvm.ptr") {
          let vName: string = (argNode !== null && argNode.type === "Identifier") ? argNode.name : "";
          let mssa: string = this.builder.nextSSA();
          let srcS: string = val.ssa.length > 0 ? val.ssa : val.ptr;
          if (vName.length > 0) {
            this.builder.emit(mssa + ' = "rype.move"(' + srcS + ') {var_name = "' + this.builder.escapeMlirLocPath(vName) + '"} : (!llvm.ptr) -> !llvm.ptr');
          } else {
            this.builder.emit(mssa + ' = "rype.move"(' + srcS + ') : (!llvm.ptr) -> !llvm.ptr');
          }
          let mres = new SSAValue(mssa, "!llvm.ptr");
          mres.ptr = mssa;
          mres.structName = val.structName;
          mres.isString = val.isString;
          mres.isArray = val.isArray;
          mres.isUnion = val.isUnion;
          mres.isArena = val.isArena;
          mres.isPool = val.isPool;
          mres.isFixedBuffer = val.isFixedBuffer;
          mres.isChannel = val.isChannel;
          mres.isMap = val.isMap;
          return mres;
        }
        return val;
      }

      if (cname === "borrow") {
        let argNode = expr.firstChild;
        let val = this.ctx.lowerExpression(argNode);
        if (val.type === "!llvm.ptr") {
          let vName: string = (argNode !== null && argNode.type === "Identifier") ? argNode.name : "";
          let bssa: string = this.builder.nextSSA();
          let srcS: string = val.ssa.length > 0 ? val.ssa : val.ptr;
          if (vName.length > 0) {
            this.builder.emit(bssa + ' = "rype.borrow"(' + srcS + ') {var_name = "' + this.builder.escapeMlirLocPath(vName) + '"} : (!llvm.ptr) -> !llvm.ptr');
          } else {
            this.builder.emit(bssa + ' = "rype.borrow"(' + srcS + ') : (!llvm.ptr) -> !llvm.ptr');
          }
          let bres = new SSAValue(bssa, "!llvm.ptr");
          bres.ptr = bssa;
          bres.structName = val.structName;
          bres.isString = val.isString;
          bres.isArray = val.isArray;
          bres.isUnion = val.isUnion;
          bres.isArena = val.isArena;
          bres.isPool = val.isPool;
          bres.isFixedBuffer = val.isFixedBuffer;
          bres.isChannel = val.isChannel;
          bres.isMap = val.isMap;
          bres.isBorrowed = true;
          return bres;
        }
        val.isBorrowed = true;
        return val;
      }

      if (cname === "sleep") {
        let msVal = this.ctx.lowerExpression(expr.firstChild);
        let msI32 = this.builder.coerceType(msVal, "i32");
        this.builder.emitSleep(msI32);
        return new SSAValue("", "none");
      }

      if (cname === "spawn") {
        let fnArg = expr.firstChild;
        if (fnArg === null || fnArg.name.length === 0) {
          return this.builder.createConstant(0, "!llvm.ptr");
        }
        let targetFnName: string = fnArg.name;
        let runnerName: string = "__spawn_runner_" + targetFnName;
        let hasArg: boolean = fnArg.next !== null;
        let nullAttr = this.builder.nextSSA();
        this.builder.emit(nullAttr + " = llvm.mlir.zero : !llvm.ptr");
        let argSSA: string = nullAttr;
        let argType: string = "!llvm.ptr";
        if (hasArg) {
          let customArg = this.ctx.lowerExpression(fnArg.next);
          let coercedArg = this.builder.coerceType(customArg, "!llvm.ptr");
          argSSA = coercedArg.ssa.length > 0 ? coercedArg.ssa : coercedArg.ptr;
        }
        this.ctx.registerSpawnRunner(targetFnName, runnerName, hasArg, argType);
        let c8 = this.builder.nextSSA();
        this.builder.emit(c8 + " = llvm.mlir.constant(8 : i64) : i64");
        let thSlot = this.builder.nextSSA();
        this.builder.emit(thSlot + " = llvm.call @malloc(" + c8 + ") : (i64) -> !llvm.ptr");
        let runnerAddr = this.builder.nextSSA();
        this.builder.emit(runnerAddr + " = func.constant @" + runnerName + " : (!llvm.ptr) -> !llvm.ptr");
        let createRes = this.builder.nextSSA();
        this.builder.emit(createRes + " = func.call @pthread_create(" + thSlot + ", " + nullAttr + ", " + runnerAddr + ", " + argSSA + ") : (!llvm.ptr, !llvm.ptr, (!llvm.ptr) -> !llvm.ptr, !llvm.ptr) -> i32");
        let res = new SSAValue(thSlot, "!llvm.ptr");
        res.ptr = thSlot;
        res.isThread = true;
        res.isHeap = true;
        return res;
      }

      if (cname === "join" && this.ctx.funcRegistry.get("join") === null) {
        if (expr.firstChild === null) return new SSAValue("", "none");
        let thVal = this.builder.coerceType(this.ctx.lowerExpression(expr.firstChild), "!llvm.ptr");
        let thSrc = thVal.ptr.length > 0 ? thVal.ptr : thVal.ssa;
        let nullPtr = this.builder.nextSSA();
        this.builder.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
        let isValid = this.builder.nextSSA();
        this.builder.emit(isValid + ' = llvm.icmp "ne" ' + thSrc + ", " + nullPtr + " : !llvm.ptr");
        this.builder.emit("scf.if " + isValid + " {");
        let thId = this.builder.nextSSA();
        this.builder.emit("  " + thId + " = llvm.load " + thSrc + " : !llvm.ptr -> i64");
        let joinRes = this.builder.nextSSA();
        this.builder.emit("  " + joinRes + " = llvm.call @pthread_join(" + thId + ", " + nullPtr + ") : (i64, !llvm.ptr) -> i32");
        this.builder.emit("  llvm.call @free(" + thSrc + ") : (!llvm.ptr) -> ()");
        this.builder.emit("  scf.yield");
        this.builder.emit("}");
        return new SSAValue("", "none");
      }

      if (cname === "alloca") {
        let szVal = expr.firstChild !== null ? this.ctx.lowerExpression(expr.firstChild) : this.builder.createConstant(16, "i32");
        let szI32 = this.builder.coerceType(szVal, "i32");
        let ptr = this.builder.nextSSA();
        this.builder.emit(ptr + " = llvm.alloca " + szI32.ssa + " x i8 : (i32) -> !llvm.ptr");
        let res = new SSAValue(ptr, "!llvm.ptr");
        res.isRef = true;
        return res;
      }

      if (cname === "malloc") {
        let szVal = this.ctx.lowerExpression(expr.firstChild);
        let szI64 = this.builder.coerceType(szVal, "i64");
        let ssa = this.builder.nextSSA();
        this.builder.emit(ssa + " = llvm.call @malloc(" + szI64.ssa + ") : (i64) -> !llvm.ptr");
        let res = new SSAValue(ssa, "!llvm.ptr");
        res.isRef = true;
        return res;
      }

      if (cname === "free") {
        let ptrVal = this.ctx.lowerExpression(expr.firstChild);
        let srcSSA = ptrVal.ssa.length > 0 ? ptrVal.ssa : ptrVal.ptr;
        this.builder.emit("llvm.call @free(" + srcSSA + ") : (!llvm.ptr) -> ()");
        return new SSAValue("", "none");
      }

      if (cname === "memcpy") {
        let arg0 = this.ctx.lowerExpression(expr.firstChild);
        let arg1 = this.ctx.lowerExpression(expr.firstChild.next);
        let arg2 = this.ctx.lowerExpression(expr.firstChild.next.next);
        let szI64 = this.builder.coerceType(arg2, "i64");
        let ssa = this.builder.nextSSA();
        this.builder.emit(ssa + " = llvm.call @memcpy(" + arg0.ssa + ", " + arg1.ssa + ", " + szI64.ssa + ") : (!llvm.ptr, !llvm.ptr, i64) -> !llvm.ptr");
        return new SSAValue(ssa, "!llvm.ptr");
      }

      if (cname === "ptr_read_u8") {
        let ptrVal = this.ctx.lowerExpression(expr.firstChild);
        let offNode = expr.firstChild !== null ? expr.firstChild.next : null;
        let offVal = offNode !== null ? this.ctx.lowerExpression(offNode) : this.builder.createConstant(0, "i64");
        let offI64 = this.builder.coerceType(offVal, "i64");
        let elemPtr = this.builder.nextSSA();
        let srcSSA = ptrVal.ssa.length > 0 ? ptrVal.ssa : ptrVal.ptr;
        this.builder.emit(elemPtr + " = llvm.getelementptr " + srcSSA + "[" + offI64.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, i8");
        let byteVal = this.builder.load(new SSAValue(elemPtr, "!llvm.ptr"), "i8");
        let extVal = this.builder.nextSSA();
        this.builder.emit(extVal + " = arith.extui " + byteVal.ssa + " : i8 to i32");
        return new SSAValue(extVal, "i32");
      }

      if (cname === "ptr_write_u8") {
        let ptrVal = this.ctx.lowerExpression(expr.firstChild);
        let offVal = this.ctx.lowerExpression(expr.firstChild.next);
        let offI64 = this.builder.coerceType(offVal, "i64");
        let byteVal = this.ctx.lowerExpression(expr.firstChild.next.next);
        let byteI32 = this.builder.coerceType(byteVal, "i32");
        let byteTrunc = this.builder.nextSSA();
        this.builder.emit(byteTrunc + " = arith.trunci " + byteI32.ssa + " : i32 to i8");
        let elemPtr = this.builder.nextSSA();
        let srcSSA = ptrVal.ssa.length > 0 ? ptrVal.ssa : ptrVal.ptr;
        this.builder.emit(elemPtr + " = llvm.getelementptr " + srcSSA + "[" + offI64.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, i8");
        this.builder.store(new SSAValue(elemPtr, "!llvm.ptr"), new SSAValue(byteTrunc, "i8"));
        return new SSAValue("", "none");
      }

      if (cname === "ptr_read_i32") {
        let ptrVal = this.ctx.lowerExpression(expr.firstChild);
        let offNode = expr.firstChild !== null ? expr.firstChild.next : null;
        let offVal = offNode !== null ? this.ctx.lowerExpression(offNode) : this.builder.createConstant(0, "i64");
        let offI64 = this.builder.coerceType(offVal, "i64");
        let elemPtr = this.builder.nextSSA();
        let srcSSA = ptrVal.ssa.length > 0 ? ptrVal.ssa : ptrVal.ptr;
        this.builder.emit(elemPtr + " = llvm.getelementptr " + srcSSA + "[" + offI64.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, i32");
        return this.builder.load(new SSAValue(elemPtr, "!llvm.ptr"), "i32");
      }

      if (cname === "ptr_write_i32") {
        let ptrVal = this.ctx.lowerExpression(expr.firstChild);
        let offVal = this.ctx.lowerExpression(expr.firstChild.next);
        let offI64 = this.builder.coerceType(offVal, "i64");
        let v = this.ctx.lowerExpression(expr.firstChild.next.next);
        let vI32 = this.builder.coerceType(v, "i32");
        let elemPtr = this.builder.nextSSA();
        let srcSSA = ptrVal.ssa.length > 0 ? ptrVal.ssa : ptrVal.ptr;
        this.builder.emit(elemPtr + " = llvm.getelementptr " + srcSSA + "[" + offI64.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, i32");
        this.builder.store(new SSAValue(elemPtr, "!llvm.ptr"), vI32);
        return new SSAValue("", "none");
      }

      if (cname === "ptr_read_f64") {
        let ptrVal = this.ctx.lowerExpression(expr.firstChild);
        let offNode = expr.firstChild !== null ? expr.firstChild.next : null;
        let offVal = offNode !== null ? this.ctx.lowerExpression(offNode) : this.builder.createConstant(0, "i64");
        let offI64 = this.builder.coerceType(offVal, "i64");
        let elemPtr = this.builder.nextSSA();
        let srcSSA = ptrVal.ssa.length > 0 ? ptrVal.ssa : ptrVal.ptr;
        this.builder.emit(elemPtr + " = llvm.getelementptr " + srcSSA + "[" + offI64.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, f64");
        return this.builder.load(new SSAValue(elemPtr, "!llvm.ptr"), "f64");
      }

      if (cname === "ptr_write_f64") {
        let ptrVal = this.ctx.lowerExpression(expr.firstChild);
        let offVal = this.ctx.lowerExpression(expr.firstChild.next);
        let offI64 = this.builder.coerceType(offVal, "i64");
        let v = this.ctx.lowerExpression(expr.firstChild.next.next);
        let vF64 = this.builder.coerceType(v, "f64");
        let elemPtr = this.builder.nextSSA();
        let srcSSA = ptrVal.ssa.length > 0 ? ptrVal.ssa : ptrVal.ptr;
        this.builder.emit(elemPtr + " = llvm.getelementptr " + srcSSA + "[" + offI64.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, f64");
        this.builder.store(new SSAValue(elemPtr, "!llvm.ptr"), vF64);
        return new SSAValue("", "none");
      }

      if (cname === "ptr_add") {
        let ptrVal = this.ctx.lowerExpression(expr.firstChild);
        let offVal = this.ctx.lowerExpression(expr.firstChild.next);
        let offI64 = this.builder.coerceType(offVal, "i64");
        let resPtr = this.builder.nextSSA();
        let srcSSA = ptrVal.ssa.length > 0 ? ptrVal.ssa : ptrVal.ptr;
        this.builder.emit(resPtr + " = llvm.getelementptr " + srcSSA + "[" + offI64.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, i8");
        return new SSAValue(resPtr, "!llvm.ptr");
      }

      // Kullanıcı tanımlı assert varsa önceliklendir
      if (cname === "assert" && this.ctx.funcRegistry.get("assert") === null) {
        let condArg = expr.firstChild;
        let condVal = condArg !== null ? this.ctx.lowerExpression(condArg) : this.builder.createConstant(1, "i1");
        let condI1 = this.builder.ensureConditionI1(condVal);
        let passBlock = this.builder.nextBlock("assert_pass");
        let failBlock = this.builder.nextBlock("assert_fail");

        this.builder.emit("cf.cond_br " + condI1.ssa + ", " + passBlock + ", " + failBlock);
        this.builder.hasTerminated = false;
        this.builder.emitBlockLabel(failBlock);
        let prefixVal = this.builder.createStringConstant("[ASSERTION FAILED] ");
        this.builder.emit("func.call @rts_print_str(" + prefixVal.ssa + ") : (!llvm.ptr) -> ()");
        if (condArg !== null && condArg.next !== null) {
          let msgVal = this.ctx.lowerExpression(condArg.next);
          let msgStr = this.builder.convertToString(msgVal);
          this.builder.emit("func.call @rts_print_str(" + msgStr.ssa + ") : (!llvm.ptr) -> ()");
        }
        this.builder.emit("func.call @rts_print_newline() : () -> ()");
        this.builder.emit("llvm.call @abort() : () -> ()");
        this.builder.emit("cf.br " + passBlock);
        this.builder.hasTerminated = false;
        this.builder.emitBlockLabel(passBlock);
        return new SSAValue("", "none");
      }

      if (cname === "panic") {
        if (expr.firstChild !== null) {
          let msgVal = this.ctx.lowerExpression(expr.firstChild);
          let msgStr = this.builder.convertToString(msgVal);
          this.builder.emit("func.call @rts_print_str(" + msgStr.ssa + ") : (!llvm.ptr) -> ()");
          this.builder.emit("func.call @rts_print_newline() : () -> ()");
        }
        this.builder.emit("llvm.call @abort() : () -> ()");
        return new SSAValue("", "none");
      }

      if (cname === "unwrap") {
        let arg = expr.firstChild;
        let base = arg !== null ? this.ctx.lowerExpression(arg) : this.builder.createConstant(0, "!llvm.ptr");
        let srcSSA = base.ssa.length > 0 ? base.ssa : base.ptr;
        let okPtr = this.builder.nextSSA();
        this.builder.emit(okPtr + " = llvm.getelementptr " + srcSSA + "[0, 0] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
        let okVal = this.builder.load(new SSAValue(okPtr, "!llvm.ptr"), "i1");
        let failLbl = this.builder.nextBlock("unwrap_fail");
        let okLbl = this.builder.nextBlock("unwrap_ok");
        this.builder.emit("cf.cond_br " + okVal.ssa + ", " + okLbl + ", " + failLbl);
        this.builder.hasTerminated = false;
        this.builder.emitBlockLabel(failLbl);
        let pMsg = this.builder.createStringConstant("[PANIC] unwrap() called on Err");
        this.builder.emit("func.call @rts_print_str(" + pMsg.ssa + ") : (!llvm.ptr) -> ()");
        this.builder.emit("func.call @rts_print_newline() : () -> ()");
        this.builder.emit("llvm.call @abort() : () -> ()");
        this.builder.emit("cf.br " + okLbl);
        this.builder.hasTerminated = false;
        this.builder.emitBlockLabel(okLbl);
        let valPtr = this.builder.nextSSA();
        this.builder.emit(valPtr + " = llvm.getelementptr " + srcSSA + "[0, 1] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
        return this.builder.load(new SSAValue(valPtr, "!llvm.ptr"), "!llvm.ptr");
      }

      if (cname === "Ok") {
        let arg = expr.firstChild;
        let val = arg !== null ? this.ctx.lowerExpression(arg) : this.builder.createConstant(0, "i32");
        let slot = this.builder.allocateHeap(24);
        slot.structName = "Result";
        let c1 = this.builder.createConstant(1, "i1");
        let okPtr = this.builder.nextSSA();
        this.builder.emit(okPtr + " = llvm.getelementptr " + slot.ptr + "[0, 0] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
        this.builder.store(new SSAValue(okPtr, "!llvm.ptr"), c1);

        let valPtr = this.builder.nextSSA();
        this.builder.emit(valPtr + " = llvm.getelementptr " + slot.ptr + "[0, 1] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
        let coercedVal = this.builder.coerceType(val, "!llvm.ptr");
        this.builder.store(new SSAValue(valPtr, "!llvm.ptr"), coercedVal);

        let errPtr = this.builder.nextSSA();
        this.builder.emit(errPtr + " = llvm.getelementptr " + slot.ptr + "[0, 2] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
        let zero = this.builder.createConstant(0, "!llvm.ptr");
        this.builder.store(new SSAValue(errPtr, "!llvm.ptr"), zero);
        return slot;
      }

      if (cname === "Err") {
        let arg = expr.firstChild;
        let errVal = arg !== null ? this.ctx.lowerExpression(arg) : this.builder.createConstant(0, "!llvm.ptr");
        let slot = this.builder.allocateHeap(24);
        slot.structName = "Result";
        let c0 = this.builder.createConstant(0, "i1");
        let okPtr = this.builder.nextSSA();
        this.builder.emit(okPtr + " = llvm.getelementptr " + slot.ptr + "[0, 0] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
        this.builder.store(new SSAValue(okPtr, "!llvm.ptr"), c0);

        let valPtr = this.builder.nextSSA();
        this.builder.emit(valPtr + " = llvm.getelementptr " + slot.ptr + "[0, 1] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
        let zero = this.builder.createConstant(0, "!llvm.ptr");
        this.builder.store(new SSAValue(valPtr, "!llvm.ptr"), zero);

        let errPtr = this.builder.nextSSA();
        this.builder.emit(errPtr + " = llvm.getelementptr " + slot.ptr + "[0, 2] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
        let coercedErr = this.builder.coerceType(errVal, "!llvm.ptr");
        this.builder.store(new SSAValue(errPtr, "!llvm.ptr"), coercedErr);
        return slot;
      }
    }

    let funcName: string = "";
    let isInstanceMethod: boolean = false;
    let thisSSA: string = "";
    let isIndirectClosure: boolean = false;
    let closureVal: SSAValue = null;

    if (callee.type === "Identifier") {
      let sym = this.ctx.symbolTable.get(callee.name);
      let gSym = sym === null ? this.ctx.globals.get(callee.name) : null;
      if (sym !== null && sym.type === "!llvm.struct<(!llvm.ptr, !llvm.ptr)>") {
        let sigCheck = this.ctx.funcRegistry.get(callee.name);
        if (sigCheck === null) {
          closureVal = this.ctx.lowerExpression(callee);
          isIndirectClosure = true;
        }
      } else if (gSym !== null && gSym.type === "!llvm.struct<(!llvm.ptr, !llvm.ptr)>") {
        let sigCheck = this.ctx.funcRegistry.get(callee.name);
        if (sigCheck === null) {
          closureVal = this.ctx.lowerExpression(callee);
          isIndirectClosure = true;
        }
      } else if (sym !== null && sym.type === "!llvm.ptr" && (sym.structName.length === 0 || !this.ctx.classRegistry.has(sym.structName)) && !sym.isString && !sym.isArray && !sym.isArena && !sym.isPool && !sym.isFixedBuffer && !sym.isChannel && !sym.isMap && !sym.isUnion) {
        if (this.ctx.funcRegistry.get(callee.name) === null) {
          let fnVal = this.ctx.lowerExpression(callee);
          let indArgStr: string = "";
          let indTypeStr: string = "";
          let aCount: number = 0;
          let aNode = expr.firstChild;
          while (aNode !== null) {
            let aVal = this.ctx.lowerExpression(aNode);
            if (aCount > 0) {
              indArgStr = indArgStr + ", ";
              indTypeStr = indTypeStr + ", ";
            }
            indArgStr = indArgStr + aVal.ssa;
            indTypeStr = indTypeStr + aVal.type;
            aCount = aCount + 1;
            aNode = aNode.next;
          }
          let retT: string = this.ctx.currentFunctionRetType;
          if (retT.length === 0) retT = "f64";
          let retSig: string = retT === "none" ? "()" : retT;
          let callableType: string = "(" + indTypeStr + ") -> " + retSig;
          let callableSSA = this.builder.nextSSA();
          this.builder.emit(callableSSA + " = builtin.unrealized_conversion_cast " + fnVal.ssa + " : !llvm.ptr to " + callableType);
          if (retT === "none") {
            this.builder.emit("func.call_indirect " + callableSSA + "(" + indArgStr + ") : " + callableType);
            return new SSAValue("", "none");
          }
          let callRes = this.builder.nextSSA();
          this.builder.emit(callRes + " = func.call_indirect " + callableSSA + "(" + indArgStr + ") : " + callableType);
          return new SSAValue(callRes, retT);
        }
      }
      if (!isIndirectClosure) funcName = callee.name;
    } else if (callee.type === "Super") {
      let curCls = this.ctx.currentClassName;
      let clsInfo = this.ctx.classRegistry.get(curCls);
      let superName = clsInfo !== null ? clsInfo.superClass : "";
      if (superName.length === 0) return new SSAValue("", "none");
      funcName = superName + "_constructor";
      isInstanceMethod = true;
      let symThis = this.ctx.symbolTable.get("this");
      if (symThis !== null) {
        let loaded = this.builder.load(new SSAValue(symThis.ptr, "!llvm.ptr"), "!llvm.ptr");
        thisSSA = loaded.ssa;
      } else {
        thisSSA = "%arg_this";
      }
    } else if (callee.type === "MemberExpression") {
      let propName: string = callee.property !== null ? callee.property.name : "";

      if (propName === "unwrap") {
        let base = this.ctx.lowerExpression(callee.object);
        let srcSSA = base.ssa.length > 0 ? base.ssa : base.ptr;
        let valPtr = this.builder.nextSSA();
        this.builder.emit(valPtr + " = llvm.getelementptr " + srcSSA + "[0, 1] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
        return this.builder.load(new SSAValue(valPtr, "!llvm.ptr"), "!llvm.ptr");
      }

      let candidate = this.ctx.extractMemberChainStr(callee);
      let isNamespaceOrStaticChain: boolean = false;
      if (candidate.length > 0 && strContainsUtil(candidate, "_")) {
        if (this.ctx.funcRegistry.get(candidate) !== null) {
          funcName = candidate;
          isInstanceMethod = false;
          isNamespaceOrStaticChain = true;
        } else if (this.ctx.currentNamespacePrefix.length > 0) {
          let nsCandidate = this.ctx.currentNamespacePrefix + "_" + candidate;
          if (this.ctx.funcRegistry.get(nsCandidate) !== null) {
            funcName = nsCandidate;
            isInstanceMethod = false;
            isNamespaceOrStaticChain = true;
          }
        }
      }

      if (!isNamespaceOrStaticChain) {
        let isSuperCall: boolean = callee.object !== null && callee.object.type === "Super";
        let isStaticCall: boolean = false;
        if (callee.object !== null && callee.object.type === "Identifier") {
          let clsObjName = callee.object.name;
          if (this.ctx.classRegistry.has(clsObjName) ||
              (this.ctx.currentNamespacePrefix.length > 0 && this.ctx.classRegistry.has(this.ctx.currentNamespacePrefix + "_" + clsObjName))) {
            isStaticCall = true;
          }
        }
        let isThisCall: boolean = callee.object !== null && callee.object.type === "ThisExpression";

        if (isSuperCall) {
          let clsName = this.ctx.currentClassName;
          let clsInfo = this.ctx.classRegistry.get(clsName);
          let superName = clsInfo !== null ? clsInfo.superClass : "";
          if (superName.length === 0) return new SSAValue("", "none");
          funcName = superName + "_" + propName;
          isInstanceMethod = true;
          let symThis = this.ctx.symbolTable.get("this");
          if (symThis !== null) {
            let loaded = this.builder.load(new SSAValue(symThis.ptr, "!llvm.ptr"), "!llvm.ptr");
            thisSSA = loaded.ssa;
          } else {
            thisSSA = "%arg_this";
          }
        } else if (isStaticCall) {
          let clsObjName = callee.object.name;
          if (!this.ctx.classRegistry.has(clsObjName) && this.ctx.currentNamespacePrefix.length > 0) {
            clsObjName = this.ctx.currentNamespacePrefix + "_" + clsObjName;
          }
          funcName = clsObjName + "_" + propName;
        } else if (isThisCall) {
          let clsName = this.ctx.currentClassName;
          let routerName = clsName + "_vcall_" + propName;
          if (this.ctx.vcallRouters.has(routerName)) {
            funcName = routerName;
          } else {
            let resolvedFn: string = clsName + "_" + propName;
            let currCls = this.ctx.classRegistry.get(clsName);
            let guard: number = 0;
            while (currCls !== null && guard < 32) {
              let candidateRouter = currCls.name + "_vcall_" + propName;
              if (this.ctx.vcallRouters.has(candidateRouter)) {
                resolvedFn = candidateRouter;
                break;
              }
              let m = currCls.getMethod(propName);
              if (m !== null) {
                resolvedFn = m.fnName;
                break;
              }
              if (currCls.superClass.length === 0) break;
              currCls = this.ctx.classRegistry.get(currCls.superClass);
              guard = guard + 1;
            }
            funcName = resolvedFn;
          }
          isInstanceMethod = true;
          let symThis = this.ctx.symbolTable.get("this");
          if (symThis !== null) {
            let loaded = this.builder.load(new SSAValue(symThis.ptr, "!llvm.ptr"), "!llvm.ptr");
            thisSSA = loaded.ssa;
          } else {
            thisSSA = "%arg_this";
          }
        } else {
          let base = this.ctx.lowerExpression(callee.object);
          let srcBase = base.ssa.length > 0 ? base.ssa : base.ptr;

          if (base.isMap) {
            if (propName === "add" && expr.firstChild !== null) {
              let kVal = this.builder.convertToString(this.ctx.lowerExpression(expr.firstChild));
              let oneF = this.builder.createConstant(1.0, "f64");
              this.builder.emit("func.call @rts_map_set_str_f64(" + srcBase + ", " + kVal.ssa + ", " + oneF.ssa + ") : (!llvm.ptr, !llvm.ptr, f64) -> ()");
              return new SSAValue("", "none");
            }
            if (propName === "set" && expr.firstChild !== null && expr.firstChild.next !== null) {
              let kVal = this.builder.convertToString(this.ctx.lowerExpression(expr.firstChild));
              let vVal = this.ctx.lowerExpression(expr.firstChild.next);
              if (vVal.type === "!llvm.ptr" || vVal.isString) {
                this.builder.emit("func.call @rts_map_set_str_ptr(" + srcBase + ", " + kVal.ssa + ", " + vVal.ssa + ") : (!llvm.ptr, !llvm.ptr, !llvm.ptr) -> ()");
              } else {
                let vf = this.builder.coerceType(vVal, "f64");
                this.builder.emit("func.call @rts_map_set_str_f64(" + srcBase + ", " + kVal.ssa + ", " + vf.ssa + ") : (!llvm.ptr, !llvm.ptr, f64) -> ()");
              }
              return new SSAValue("", "none");
            }
            if (propName === "get" && expr.firstChild !== null) {
              let kVal = this.builder.convertToString(this.ctx.lowerExpression(expr.firstChild));
              let ssa = this.builder.nextSSA();
              this.builder.emit(ssa + " = func.call @rts_map_get_str_f64(" + srcBase + ", " + kVal.ssa + ") : (!llvm.ptr, !llvm.ptr) -> f64");
              return new SSAValue(ssa, "f64");
            }
            if (propName === "has" && expr.firstChild !== null) {
              let kVal = this.builder.convertToString(this.ctx.lowerExpression(expr.firstChild));
              let ssa = this.builder.nextSSA();
              this.builder.emit(ssa + " = func.call @rts_map_has_str(" + srcBase + ", " + kVal.ssa + ") : (!llvm.ptr, !llvm.ptr) -> i1");
              return new SSAValue(ssa, "i1");
            }
            if (propName === "size") {
              let ssa = this.builder.nextSSA();
              this.builder.emit(ssa + " = func.call @rts_map_size(" + srcBase + ") : (!llvm.ptr) -> i64");
              return new SSAValue(ssa, "i64");
            }
          }

          if (base.isArena) {
            if (propName === "alloc") {
              let szI64 = this.builder.coerceType(this.ctx.lowerExpression(expr.firstChild), "i64");
              let ssa = this.builder.nextSSA();
              this.builder.emit(ssa + " = func.call @rts_arena_alloc(" + srcBase + ", " + szI64.ssa + ") : (!llvm.ptr, i64) -> !llvm.ptr");
              let res = new SSAValue(ssa, "!llvm.ptr");
              res.isRef = true;
              return res;
            } else if (propName === "reset") {
              this.builder.emit("func.call @rts_arena_reset(" + srcBase + ") : (!llvm.ptr) -> ()");
              return new SSAValue("", "none");
            } else if (propName === "destroy" || propName === "dispose") {
              this.builder.emit("func.call @rts_arena_destroy(" + srcBase + ") : (!llvm.ptr) -> ()");
              return new SSAValue("", "none");
            }
          }

          if (base.isPool) {
            if (propName === "alloc") {
              let ssa = this.builder.nextSSA();
              this.builder.emit(ssa + " = func.call @rts_pool_alloc(" + srcBase + ") : (!llvm.ptr) -> !llvm.ptr");
              let res = new SSAValue(ssa, "!llvm.ptr");
              res.isRef = true;
              return res;
            } else if (propName === "free") {
              let chVal = this.ctx.lowerExpression(expr.firstChild);
              let chSrc = chVal.ssa.length > 0 ? chVal.ssa : chVal.ptr;
              this.builder.emit("func.call @rts_pool_free(" + srcBase + ", " + chSrc + ") : (!llvm.ptr, !llvm.ptr) -> ()");
              return new SSAValue("", "none");
            } else if (propName === "destroy" || propName === "dispose") {
              this.builder.emit("func.call @rts_pool_destroy(" + srcBase + ") : (!llvm.ptr) -> ()");
              return new SSAValue("", "none");
            }
          }

          if (base.isFixedBuffer) {
            if (propName === "alloc") {
              let szI64 = this.builder.coerceType(this.ctx.lowerExpression(expr.firstChild), "i64");
              let ssa = this.builder.nextSSA();
              this.builder.emit(ssa + " = func.call @rts_fixed_buffer_alloc(" + srcBase + ", " + szI64.ssa + ") : (!llvm.ptr, i64) -> !llvm.ptr");
              let res = new SSAValue(ssa, "!llvm.ptr");
              res.isRef = true;
              return res;
            } else if (propName === "reset") {
              this.builder.emit("func.call @rts_fixed_buffer_reset(" + srcBase + ") : (!llvm.ptr) -> ()");
              return new SSAValue("", "none");
            } else if (propName === "destroy" || propName === "dispose") {
              this.builder.emit("func.call @rts_fixed_buffer_destroy(" + srcBase + ") : (!llvm.ptr) -> ()");
              return new SSAValue("", "none");
            }
          }

          if (base.isChannel) {
            if (propName === "send") {
              let sF64 = this.builder.coerceType(this.ctx.lowerExpression(expr.firstChild), "f64");
              this.builder.emit("func.call @rts_chan_send_f64(" + srcBase + ", " + sF64.ssa + ") : (!llvm.ptr, f64) -> ()");
              return new SSAValue("", "none");
            } else if (propName === "recv") {
              let ssa = this.builder.nextSSA();
              this.builder.emit(ssa + " = func.call @rts_chan_recv_f64(" + srcBase + ") : (!llvm.ptr) -> f64");
              return new SSAValue(ssa, "f64");
            }
          }

          let clsName: string = base.structName;
          if (clsName.length === 0) {
            let foundSig = this.ctx.funcRegistry.findMethod(propName);
            funcName = foundSig !== null ? foundSig.name : propName;
          } else {
            // Eğer sınıf/interface üzerinde bu isim bir alan (fonksiyon göstericisi veya closure) ise indirect call yap
            let clsObj = this.ctx.classRegistry.get(clsName);
            let fieldObj = clsObj !== null ? clsObj.getField(propName) : null;
            if (fieldObj !== null && clsObj.getMethod(propName) === null) {
              let fPtr = this.builder.nextSSA();
              let fIdx: i64 = fieldObj.index as i64;
              this.builder.emit(fPtr + " = llvm.getelementptr " + srcBase + "[0, " + fIdx + "] : (!llvm.ptr) -> !llvm.ptr, " + clsObj.mlirType);
              if (fieldObj.type === "!llvm.struct<(!llvm.ptr, !llvm.ptr)>") {
                closureVal = this.builder.load(new SSAValue(fPtr, "!llvm.ptr"), "!llvm.struct<(!llvm.ptr, !llvm.ptr)>");
                isIndirectClosure = true;
              } else {
                let fnVal = this.builder.load(new SSAValue(fPtr, "!llvm.ptr"), "!llvm.ptr");
                let indArgStr: string = "";
                let indTypeStr: string = "";
                let aCount: number = 0;
                let aNode = expr.firstChild;
                while (aNode !== null) {
                  let aVal = this.builder.coerceType(this.ctx.lowerExpression(aNode), "f64");
                  if (aCount > 0) {
                    indArgStr = indArgStr + ", ";
                    indTypeStr = indTypeStr + ", ";
                  }
                  indArgStr = indArgStr + aVal.ssa;
                  indTypeStr = indTypeStr + aVal.type;
                  aCount = aCount + 1;
                  aNode = aNode.next;
                }
                let retT: string = this.ctx.currentFunctionRetType;
                if (retT.length === 0) retT = "f64";
                let retSig: string = retT === "none" ? "()" : retT;
                let callableType: string = "(" + indTypeStr + ") -> " + retSig;
                let callableSSA = this.builder.nextSSA();
                this.builder.emit(callableSSA + " = builtin.unrealized_conversion_cast " + fnVal.ssa + " : !llvm.ptr to " + callableType);
                if (retT === "none") {
                  this.builder.emit("func.call_indirect " + callableSSA + "(" + indArgStr + ") : " + callableType);
                  return new SSAValue("", "none");
                }
                let callRes = this.builder.nextSSA();
                this.builder.emit(callRes + " = func.call_indirect " + callableSSA + "(" + indArgStr + ") : " + callableType);
                return new SSAValue(callRes, retT);
              }
            }

            if (!isIndirectClosure) {
            // VCall / interface router kontrolü
            let routerName = clsName + "_vcall_" + propName;
            if (this.ctx.vcallRouters.has(routerName)) {
              funcName = routerName;
            } else {
              // Kalıtım zincirinde metot ara
              let resolvedFn: string = clsName + "_" + propName;
              let currCls = clsObj;
              let guard: number = 0;
              while (currCls !== null && guard < 32) {
                let candidateRouter = currCls.name + "_vcall_" + propName;
                if (this.ctx.vcallRouters.has(candidateRouter)) {
                  resolvedFn = candidateRouter;
                  break;
                }
                let m = currCls.getMethod(propName);
                if (m !== null) {
                  resolvedFn = m.fnName;
                  break;
                }
                if (currCls.superClass.length === 0) break;
                currCls = this.ctx.classRegistry.get(currCls.superClass);
                guard = guard + 1;
              }
              funcName = resolvedFn;
            }
            }
          }
          isInstanceMethod = true;
          thisSSA = srcBase;
        }
      }
    } else {
      closureVal = this.ctx.lowerExpression(callee);
      if (closureVal.type === "!llvm.struct<(!llvm.ptr, !llvm.ptr)>") {
        isIndirectClosure = true;
      }
    }

    if (isIndirectClosure && closureVal !== null) {
      let cSrc = closureVal.ssa.length > 0 ? closureVal.ssa : closureVal.ptr;
      let cArgStr: string = cSrc;
      let cTypeStr: string = "!llvm.struct<(!llvm.ptr, !llvm.ptr)>";
      let aNode = expr.firstChild;
      while (aNode !== null) {
        let aVal = this.ctx.lowerExpression(aNode);
        if (aVal.type === "i32" || aVal.type === "i64" || aVal.type === "f32") {
          aVal = this.builder.coerceType(aVal, "f64");
        }
        cArgStr = cArgStr + ", " + aVal.ssa;
        cTypeStr = cTypeStr + ", " + aVal.type;
        aNode = aNode.next;
      }

      let retT: string = this.ctx.currentFunctionRetType;
      if (retT.length === 0 || retT === "none" || retT === "i32") retT = "f64";
      if (retT === "none") {
        this.builder.emit('"rype.closure_call"(' + cArgStr + ') : (' + cTypeStr + ') -> ()');
        return new SSAValue("", "none");
      }
      let callRes = this.builder.nextSSA();
      this.builder.emit(callRes + ' = "rype.closure_call"(' + cArgStr + ') : (' + cTypeStr + ') -> ' + retT);
      return new SSAValue(callRes, retT);
    }

    if (funcName.length === 0) funcName = "__anon_call";
    if (funcName === "main" && this.ctx.funcRegistry.get("rts_fn_main") !== null) {
      funcName = "rts_fn_main";
    }
    let callTypeArgs = expr.get("typeArguments");
    if (callTypeArgs === null) callTypeArgs = expr.get("typeParameters");
    if (this.ctx.monomorphizer.getTemplate(funcName) !== null) {
      funcName = this.ctx.ensureMonoFunction(funcName, callTypeArgs);
    }

    let lookupName: string = funcName;
    if (this.ctx.funcRegistry.get(lookupName) === null && this.ctx.currentNamespacePrefix.length > 0) {
      let nsCandidate = this.ctx.currentNamespacePrefix + "_" + lookupName;
      if (this.ctx.funcRegistry.get(nsCandidate) !== null) {
        funcName = nsCandidate;
        lookupName = nsCandidate;
      }
    }
    // VCall router adıysa taban metot imzasını al
    let sig = this.ctx.funcRegistry.get(lookupName);
    if (sig === null && strContainsUtil(lookupName, "_vcall_")) {
      let idx: number = -1;
      let len: number = lookupName.length;
      for (let i: number = 0; i <= len - 7; i++) {
        if (lookupName.slice(i, i + 7) === "_vcall_") {
          idx = i;
          break;
        }
      }
      if (idx > 0) {
        let baseName = lookupName.slice(0, idx) + "_" + lookupName.slice(idx + 7, len);
        sig = this.ctx.funcRegistry.get(baseName);
      }
    }

    let argStr: string = "";
    let typeStr: string = "";
    let argIdx: number = 0;

    if (isInstanceMethod) {
      argStr = thisSSA;
      typeStr = "!llvm.ptr";
      argIdx = 1;
    }

    if (sig !== null && sig.hasRest) {
      let isSingleSpread: boolean = expr.firstChild !== null && expr.firstChild.next === null && expr.firstChild.type === "SpreadElement";
      if (isSingleSpread) {
        let inner = expr.firstChild.argument !== null ? expr.firstChild.argument : expr.firstChild.firstChild;
        let val = this.ctx.lowerExpression(inner);
        if (isInstanceMethod) {
          argStr = thisSSA + ", " + val.ssa;
          typeStr = "!llvm.ptr, !llvm.ptr";
        } else {
          argStr = val.ssa;
          typeStr = "!llvm.ptr";
        }
      } else {
        let fixedCount: number = sig.paramCount > 0 ? (sig.paramCount - 1) : 0;
        if (isInstanceMethod && fixedCount > 0) fixedCount = fixedCount - 1;
        let aNode = expr.firstChild;
        let aIdx: number = isInstanceMethod ? 1 : 0;
        let fIdx: number = 0;
        while (aNode !== null && fIdx < fixedCount) {
          let val = this.ctx.lowerExpression(aNode);
          let expectedType = sig.getParam(aIdx);
          if (expectedType.length > 0) val = this.builder.coerceType(val, expectedType);
          if (argIdx > 0) {
            argStr = argStr + ", ";
            typeStr = typeStr + ", ";
          }
          argStr = argStr + val.ssa;
          typeStr = typeStr + val.type;
          argIdx = argIdx + 1;
          aIdx = aIdx + 1;
          fIdx = fIdx + 1;
          aNode = aNode.next;
        }

        let restCount: number = 0;
        let cNode = aNode;
        while (cNode !== null) {
          restCount = restCount + 1;
          cNode = cNode.next;
        }

        let byteSize: number = 8 + restCount * 8;
        if (byteSize < 16) byteSize = 16;
        let heapSlot = this.builder.allocateHeap(byteSize);
        let lenConst = this.builder.createConstant(restCount, "i64");
        this.builder.emit("llvm.store " + lenConst.ssa + ", " + heapSlot.ptr + " : i64, !llvm.ptr");

        let rIdx: number = 0;
        while (aNode !== null) {
          let aVal = this.ctx.lowerExpression(aNode);
          let elemType: string = (sig.hasStringRest || aVal.isString) ? "!llvm.ptr" : (aVal.type === "!llvm.ptr" ? "!llvm.ptr" : "f64");
          let coercedElem = sig.hasStringRest ? this.builder.convertToString(aVal) : this.builder.coerceType(aVal, elemType);
          let idxConst = this.builder.createConstant(rIdx + 1, "i64");
          let elemPtr = this.builder.nextSSA();
          this.builder.emit(elemPtr + " = llvm.getelementptr " + heapSlot.ptr + "[" + idxConst.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, " + elemType);
          this.builder.store(new SSAValue(elemPtr, "!llvm.ptr"), coercedElem);
          rIdx = rIdx + 1;
          aNode = aNode.next;
        }

        if (argIdx > 0) {
          argStr = argStr + ", ";
          typeStr = typeStr + ", ";
        }
        argStr = argStr + heapSlot.ptr;
        typeStr = typeStr + "!llvm.ptr";
      }
    } else {
      let argNode = expr.firstChild;
      while (argNode !== null) {
        let val = this.ctx.lowerExpression(argNode);
        if (sig !== null) {
          let expectedType = sig.getParam(argIdx);
          if (expectedType.length > 0) val = this.builder.coerceType(val, expectedType);
        }
        if (val.ssa.length > 0) {
          if (argIdx > 0) {
            argStr = argStr + ", ";
            typeStr = typeStr + ", ";
          }
          argStr = argStr + val.ssa;
          typeStr = typeStr + val.type;
          argIdx = argIdx + 1;
        }
        argNode = argNode.next;
      }
      // Eksik opsiyonel parametreler için sıfır/null doldur
      if (sig !== null) {
        while (argIdx < sig.paramCount) {
          let expectedType = sig.getParam(argIdx);
          if (expectedType.length === 0) break;
          let zVal = this.builder.createConstant(0, expectedType);
          if (argIdx > 0) {
            argStr = argStr + ", ";
            typeStr = typeStr + ", ";
          }
          argStr = argStr + zVal.ssa;
          typeStr = typeStr + expectedType;
          argIdx = argIdx + 1;
        }
      }
    }

    let retType: string = "i32";
    if (sig !== null) {
      retType = sig.retType;
    } else if (funcName === "print" || funcName === "println" || funcName === "eprint" || funcName === "eprintln" || funcName === "free") {
      retType = "none";
    }

    let vcallIdx: number = -1;
    if (isInstanceMethod && !isIndirectClosure && argIdx >= 1 && !(sig !== null && sig.hasRest)) {
      let fLen: number = funcName.length;
      for (let vi: number = 1; vi <= fLen - 8; vi++) {
        if (funcName.slice(vi, vi + 7) === "_vcall_") {
          vcallIdx = vi;
          break;
        }
      }
    }

    if (vcallIdx > 0) {
      let rawBaseName: string = funcName.slice(0, vcallIdx);
      let vCls: string = this.builder.escapeMlirLocPath(rawBaseName);
      let vMethod: string = this.builder.escapeMlirLocPath(funcName.slice(vcallIdx + 7, funcName.length));
      let vRouter: string = this.builder.escapeMlirLocPath(funcName);
      let vBaseObj = this.ctx.classRegistry.get(rawBaseName);
      let isIfaceCall: boolean = vBaseObj !== null && vBaseObj.isInterface;
      let opName: string = isIfaceCall ? "rype.itable_call" : "rype.vcall";
      let targetAttrKey: string = isIfaceCall ? "iface_name" : "class_name";
      if (retType === "none") {
        this.builder.emit('"' + opName + '"(' + argStr + ') {' + targetAttrKey + ' = "' + vCls + '", method_name = "' + vMethod + '", router_name = "' + vRouter + '"} : (' + typeStr + ') -> ()');
        return new SSAValue("", "none");
      }
      let vssa: string = this.builder.nextSSA();
      this.builder.emit(vssa + ' = "' + opName + '"(' + argStr + ') {' + targetAttrKey + ' = "' + vCls + '", method_name = "' + vMethod + '", router_name = "' + vRouter + '"} : (' + typeStr + ') -> ' + retType);
      let vres = new SSAValue(vssa, retType);
      if (sig !== null) {
        if (sig.structRetName.length > 0) vres.structName = sig.structRetName;
        if (sig.resultValueStruct.length > 0) vres.resultValueStruct = sig.resultValueStruct;
        if (sig.isRetString) vres.isString = true;
        if (sig.isRetUnion) vres.isUnion = true;
      }
      if (retType === "!llvm.ptr" && vres.structName.length === 0 && !vres.isUnion) {
        vres.isString = true;
      }
      return vres;
    }

    if (retType === "none") {
      this.builder.emit("func.call @" + funcName + "(" + argStr + ") : (" + typeStr + ") -> ()");
      return new SSAValue("", "none");
    }
    let ssa: string = this.builder.nextSSA();
    this.builder.emit(ssa + " = func.call @" + funcName + "(" + argStr + ") : (" + typeStr + ") -> " + retType);
    let res = new SSAValue(ssa, retType);
    if (sig !== null) {
      if (sig.structRetName.length > 0) res.structName = sig.structRetName;
      if (sig.resultValueStruct.length > 0) res.resultValueStruct = sig.resultValueStruct;
      if (sig.isRetString) res.isString = true;
      if (sig.isRetUnion) res.isUnion = true;
    }
    if (retType === "!llvm.ptr" && res.structName.length === 0 && !res.isUnion) {
      res.isString = true;
    }
    return res;
  }
}
