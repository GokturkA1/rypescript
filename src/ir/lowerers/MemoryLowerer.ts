// stage1/src/ir/lowerers/MemoryLowerer.ts
// Allocator/Channel/Map örnekleme ve estimateByteSize() + typeId header ile sınıf tahsisi.

import { ASTNode } from "../../frontend/ASTNode.ts";
import { MLIRBuilder, SSAValue } from "../MLIRBuilder.ts";
import { LowererContext } from "../LowererContext.ts";
import { ClassInfo } from "../LowererTypes.ts";

export class MemoryLowerer {
  ctx: LowererContext;

  constructor(ctx: LowererContext) {
    this.ctx = ctx;
  }

  get builder(): MLIRBuilder {
    return this.ctx.builder;
  }

  lowerNew(expr: ASTNode, className: string): SSAValue {
    if (className === "Channel") {
      let capVal: SSAValue = null;
      if (expr.firstChild !== null) {
        capVal = this.builder.coerceType(this.ctx.lowerExpression(expr.firstChild), "i64");
      } else {
        capVal = this.builder.createConstant(1, "i64");
      }
      let ptr = this.builder.nextSSA();
      this.builder.emit(ptr + " = func.call @rts_chan_new(" + capVal.ssa + ") : (i64) -> !llvm.ptr");
      let res = new SSAValue(ptr, "!llvm.ptr");
      res.ptr = ptr;
      res.isChannel = true;
      res.isRef = true;
      res.isHeap = true;
      return res;
    }

    if (className === "Arena") {
      let capVal: SSAValue = null;
      if (expr.firstChild !== null) {
        capVal = this.builder.coerceType(this.ctx.lowerExpression(expr.firstChild), "i64");
      } else {
        capVal = this.builder.createConstant(64 * 1024, "i64");
      }
      let ptr = this.builder.nextSSA();
      this.builder.emit(ptr + " = func.call @rts_arena_new(" + capVal.ssa + ") : (i64) -> !llvm.ptr");
      let res = new SSAValue(ptr, "!llvm.ptr");
      res.ptr = ptr;
      res.isArena = true;
      res.isRef = true;
      res.isHeap = true;
      return res;
    }

    if (className === "Pool") {
      let chunkSz: SSAValue = null;
      let chunkCnt: SSAValue = null;
      if (expr.firstChild !== null && expr.firstChild.next !== null) {
        chunkSz = this.builder.coerceType(this.ctx.lowerExpression(expr.firstChild), "i64");
        chunkCnt = this.builder.coerceType(this.ctx.lowerExpression(expr.firstChild.next), "i64");
      } else {
        chunkSz = this.builder.createConstant(64, "i64");
        chunkCnt = this.builder.createConstant(16, "i64");
      }
      let ptr = this.builder.nextSSA();
      this.builder.emit(ptr + " = func.call @rts_pool_new(" + chunkSz.ssa + ", " + chunkCnt.ssa + ") : (i64, i64) -> !llvm.ptr");
      let res = new SSAValue(ptr, "!llvm.ptr");
      res.ptr = ptr;
      res.isPool = true;
      res.isRef = true;
      res.isHeap = true;
      return res;
    }

    if (className === "FixedBuffer") {
      let capVal: SSAValue = null;
      if (expr.firstChild !== null) {
        capVal = this.builder.coerceType(this.ctx.lowerExpression(expr.firstChild), "i64");
      } else {
        capVal = this.builder.createConstant(1024, "i64");
      }
      let ptr = this.builder.nextSSA();
      this.builder.emit(ptr + " = func.call @rts_fixed_buffer_new(" + capVal.ssa + ") : (i64) -> !llvm.ptr");
      let res = new SSAValue(ptr, "!llvm.ptr");
      res.ptr = ptr;
      res.isFixedBuffer = true;
      res.isRef = true;
      res.isHeap = true;
      return res;
    }

    if (className === "Map" || className === "Set") {
      let ptr = this.builder.nextSSA();
      this.builder.emit(ptr + " = func.call @rts_map_new() : () -> !llvm.ptr");
      let res = new SSAValue(ptr, "!llvm.ptr");
      res.ptr = ptr;
      res.isMap = true;
      res.isRef = true;
      res.isHeap = true;
      return res;
    }

    let resolvedClassName: string = className;
    if (this.ctx.monomorphizer.getTemplate(resolvedClassName) !== null) {
      let tArgs = expr.get("typeArguments");
      if (tArgs === null) tArgs = expr.get("typeParameters");
      resolvedClassName = this.ctx.ensureMonoClass(resolvedClassName, tArgs);
    }
    let classInfo: ClassInfo = this.ctx.classRegistry.get(resolvedClassName);
    if (classInfo === null && this.ctx.currentNamespacePrefix.length > 0) {
      resolvedClassName = this.ctx.currentNamespacePrefix + "_" + className;
      classInfo = this.ctx.classRegistry.get(resolvedClassName);
    }

    if (classInfo !== null) {
      let byteSize: i64 = classInfo.estimateByteSize() as i64;
      if (byteSize < 8) byteSize = 8;
      let typeIdI64: i64 = classInfo.typeId as i64;
      let ptr: string = this.builder.nextSSA();
      let escCls: string = this.builder.escapeMlirLocPath(resolvedClassName);
      this.builder.emit(
        ptr + ' = "rype.new"() {byte_size = ' + byteSize + ' : i64, type_id = ' + typeIdI64 + ' : i32, class_name = "' + escCls + '"} : () -> !llvm.ptr'
      );
      let slot = new SSAValue(ptr, "!llvm.ptr");
      slot.ptr = ptr;
      slot.isRef = true;
      slot.isHeap = true;

      let ctorName = resolvedClassName + "_constructor";
      let ctorSig = this.ctx.funcRegistry.get(ctorName);
      if (ctorSig !== null) {
        let ctorArgs = slot.ptr;
        let ctorTypes = "!llvm.ptr";
        let aNode = expr.firstChild;
        let argIdx: number = 1;
        while (aNode !== null) {
          let aVal = this.ctx.lowerExpression(aNode);
          let pType = ctorSig.getParam(argIdx);
          if (pType.length > 0) {
            aVal = this.builder.coerceType(aVal, pType);
          }
          let aSSA = aVal.ssa.length > 0 ? aVal.ssa : aVal.ptr;
          ctorArgs = ctorArgs + ", " + aSSA;
          ctorTypes = ctorTypes + ", " + aVal.type;
          argIdx = argIdx + 1;
          aNode = aNode.next;
        }
        this.builder.emit("func.call @" + ctorName + "(" + ctorArgs + ") : (" + ctorTypes + ") -> ()");
      }

      slot.structName = resolvedClassName;
      return slot;
    }

    return this.builder.createConstant(0, "i32");
  }
}
