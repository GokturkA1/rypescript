// stage1/src/ir/lowerers/SimdLowerer.ts
import { ASTNode } from "../../frontend/ASTNode.ts";
import { MLIRBuilder, SSAValue } from "../MLIRBuilder.ts";
import { LowererContext } from "../LowererContext.ts";
import { strContainsUtil, strStartsWithUtil } from "../LowererTypes.ts";

export class VectorMeta {
  len: number;
  elem: string;
  mlirType: string;
  isFloat: boolean;

  constructor(len: number, elem: string, mlirType: string, isFloat: boolean) {
    this.len = len;
    this.elem = elem;
    this.mlirType = mlirType;
    this.isFloat = isFloat;
  }
}

export function getVectorMeta(name: string): VectorMeta {
  if (name === "f32x4") return new VectorMeta(4, "f32", "vector<4xf32>", true);
  if (name === "f64x2") return new VectorMeta(2, "f64", "vector<2xf64>", true);
  if (name === "i32x4") return new VectorMeta(4, "i32", "vector<4xi32>", false);
  if (name === "i64x2") return new VectorMeta(2, "i64", "vector<2xi64>", false);
  if (name === "f64x4") return new VectorMeta(4, "f64", "vector<4xf64>", true);
  if (name === "f32x8") return new VectorMeta(8, "f32", "vector<8xf32>", true);
  if (name === "i32x8") return new VectorMeta(8, "i32", "vector<8xi32>", false);
  return null;
}

export class SimdLowerer {
  ctx: LowererContext;

  constructor(ctx: LowererContext) {
    this.ctx = ctx;
  }

  get builder(): MLIRBuilder {
    return this.ctx.builder;
  }

  lowerExpression(expr: ASTNode): SSAValue {
    return this.ctx.lowerExpression(expr);
  }

  tryLowerSIMDCall(expr: ASTNode): SSAValue {
    if (expr === null || expr.callee === null) return null;

    let calleeName: string = "";
    let memberObj: string = "";
    let memberProp: string = "";

    if (expr.callee.type === "Identifier") {
      calleeName = expr.callee.name;
    } else if (expr.callee.type === "MemberExpression" && !expr.callee.computed) {
      if (expr.callee.object !== null) {
        memberObj = expr.callee.object.name;
      }
      if (expr.callee.property !== null) {
        memberProp = expr.callee.property.name;
      }
    }

    // 1. Doğrudan veya simd.f32x4(...) constructor çağrısı
    let ctorType: string = "";
    if (calleeName.length > 0 && getVectorMeta(calleeName) !== null) {
      ctorType = calleeName;
    } else if (memberObj === "simd" && memberProp.length > 0 && getVectorMeta(memberProp) !== null) {
      ctorType = memberProp;
    }

    if (ctorType.length > 0) {
      let meta = getVectorMeta(ctorType);
      let argCount: number = expr.childCount;
      if (argCount === 0) {
        let zeroRes = this.builder.createConstant(0, meta.mlirType);
        zeroRes.isVector = true;
        return zeroRes;
      }

      if (argCount === 1) {
        let val = this.lowerExpression(expr.firstChild);
        val = this.builder.coerceType(val, meta.elem);
        let ssa = this.builder.nextSSA();
        let srcSSA = val.ssa.length > 0 ? val.ssa : val.ptr;
        this.builder.emit(ssa + " = vector.broadcast " + srcSSA + " : " + meta.elem + " to " + meta.mlirType);
        let res = new SSAValue(ssa, meta.mlirType);
        res.isVector = true;
        return res;
      }

      // Birden fazla argüman -> vector.from_elements
      let argSSAs: string = "";
      let aNode = expr.firstChild;
      let count: number = 0;
      while (aNode !== null && count < meta.len) {
        let val = this.lowerExpression(aNode);
        val = this.builder.coerceType(val, meta.elem);
        let srcSSA = val.ssa.length > 0 ? val.ssa : val.ptr;
        if (count > 0) argSSAs = argSSAs + ", ";
        argSSAs = argSSAs + srcSSA;
        count = count + 1;
        aNode = aNode.next;
      }

      while (count < meta.len) {
        let zeroVal = this.builder.createConstant(0, meta.elem);
        if (count > 0) argSSAs = argSSAs + ", ";
        argSSAs = argSSAs + zeroVal.ssa;
        count = count + 1;
      }

      let ssa = this.builder.nextSSA();
      this.builder.emit(ssa + " = vector.from_elements " + argSSAs + " : " + meta.mlirType);
      let res = new SSAValue(ssa, meta.mlirType);
      res.isVector = true;
      return res;
    }

    // 2. splat: f32x4.splat(v) veya simd.splat_f32x4(v)
    let isSplat: boolean = false;
    let splatType: string = "";
    if (memberObj.length > 0 && getVectorMeta(memberObj) !== null && memberProp === "splat") {
      isSplat = true;
      splatType = memberObj;
    } else if (memberObj === "simd" && strStartsWithUtil(memberProp, "splat_")) {
      isSplat = true;
      splatType = memberProp.substring(6, memberProp.length);
    }

    if (isSplat && splatType.length > 0) {
      let meta = getVectorMeta(splatType);
      if (meta !== null) {
        let val = this.lowerExpression(expr.firstChild);
        val = this.builder.coerceType(val, meta.elem);
        let ssa = this.builder.nextSSA();
        let srcSSA = val.ssa.length > 0 ? val.ssa : val.ptr;
        this.builder.emit(ssa + " = vector.broadcast " + srcSSA + " : " + meta.elem + " to " + meta.mlirType);
        let res = new SSAValue(ssa, meta.mlirType);
        res.isVector = true;
        return res;
      }
    }

    // 3. load: f32x4.load(ptr) veya simd.load_f32x4(ptr)
    let isLoad: boolean = false;
    let loadType: string = "";
    if (memberObj.length > 0 && getVectorMeta(memberObj) !== null && memberProp === "load") {
      isLoad = true;
      loadType = memberObj;
    } else if (memberObj === "simd" && strStartsWithUtil(memberProp, "load_")) {
      isLoad = true;
      loadType = memberProp.substring(5, memberProp.length);
    }

    if (isLoad && loadType.length > 0) {
      let meta = getVectorMeta(loadType);
      if (meta !== null) {
        let ptrVal = this.lowerExpression(expr.firstChild);
        let srcPtr = ptrVal.ssa.length > 0 ? ptrVal.ssa : ptrVal.ptr;
        let ssa = this.builder.nextSSA();
        this.builder.emit(ssa + " = llvm.load " + srcPtr + " : !llvm.ptr -> " + meta.mlirType);
        let res = new SSAValue(ssa, meta.mlirType);
        res.isVector = true;
        return res;
      }
    }

    // 4. store: f32x4.store(ptr, vec) veya simd.store(ptr, vec)
    if ((memberObj.length > 0 && getVectorMeta(memberObj) !== null && memberProp === "store") ||
        (memberObj === "simd" && memberProp === "store")) {
      let ptrVal = this.lowerExpression(expr.firstChild);
      let vecVal = this.lowerExpression(expr.firstChild.next);
      let srcPtr = ptrVal.ssa.length > 0 ? ptrVal.ssa : ptrVal.ptr;
      let srcVec = vecVal.ssa.length > 0 ? vecVal.ssa : vecVal.ptr;
      this.builder.emit("llvm.store " + srcVec + ", " + srcPtr + " : " + vecVal.type + ", !llvm.ptr");
      return new SSAValue("", "none");
    }

    // 5. Aritmetik: simd.add / sub / mul / div veya f32x4.add / sub / mul / div
    if ((memberObj === "simd" || (memberObj.length > 0 && getVectorMeta(memberObj) !== null)) &&
        (memberProp === "add" || memberProp === "sub" || memberProp === "mul" || memberProp === "div")) {
      let a = this.lowerExpression(expr.firstChild);
      let b = this.lowerExpression(expr.firstChild.next);
      let op = "+";
      if (memberProp === "sub") op = "-";
      else if (memberProp === "mul") op = "*";
      else if (memberProp === "div") op = "/";
      return this.builder.createArithmetic(op, a, b);
    }

    // 6. fma: simd.fma(a, b, c) veya f32x4.fma(a, b, c)
    if ((memberObj === "simd" || (memberObj.length > 0 && getVectorMeta(memberObj) !== null)) && memberProp === "fma") {
      let a = this.lowerExpression(expr.firstChild);
      let b = this.lowerExpression(expr.firstChild.next);
      let c = this.lowerExpression(expr.firstChild.next.next);
      let ssa = this.builder.nextSSA();
      let aSSA = a.ssa.length > 0 ? a.ssa : a.ptr;
      let bSSA = b.ssa.length > 0 ? b.ssa : b.ptr;
      let cSSA = c.ssa.length > 0 ? c.ssa : c.ptr;
      this.builder.emit(ssa + " = vector.fma " + aSSA + ", " + bSSA + ", " + cSSA + " : " + a.type);
      let res = new SSAValue(ssa, a.type);
      res.isVector = true;
      return res;
    }

    // 7. reduce_add / sum: simd.reduce_add(a), simd.sum(a), f32x4.reduce_add(a)
    if ((memberObj === "simd" || (memberObj.length > 0 && getVectorMeta(memberObj) !== null)) &&
        (memberProp === "reduce_add" || memberProp === "sum")) {
      let a = this.lowerExpression(expr.firstChild);
      let elemType = "f32";
      if (strContainsUtil(a.type, "f64")) elemType = "f64";
      else if (strContainsUtil(a.type, "i32")) elemType = "i32";
      else if (strContainsUtil(a.type, "i64")) elemType = "i64";

      let ssa = this.builder.nextSSA();
      let aSSA = a.ssa.length > 0 ? a.ssa : a.ptr;
      this.builder.emit(ssa + " = vector.reduction <add>, " + aSSA + " : " + a.type + " into " + elemType);
      if (elemType === "f32") {
        let ext = this.builder.nextSSA();
        this.builder.emit(ext + " = arith.extf " + ssa + " : f32 to f64");
        return new SSAValue(ext, "f64");
      }
      if (elemType === "i32") {
        let ext = this.builder.nextSSA();
        this.builder.emit(ext + " = arith.extsi " + ssa + " : i32 to i64");
        return new SSAValue(ext, "i64");
      }
      return new SSAValue(ssa, elemType);
    }

    // 8. reduce_mul: simd.reduce_mul(a), f32x4.reduce_mul(a)
    if ((memberObj === "simd" || (memberObj.length > 0 && getVectorMeta(memberObj) !== null)) && memberProp === "reduce_mul") {
      let a = this.lowerExpression(expr.firstChild);
      let elemType = "f32";
      if (strContainsUtil(a.type, "f64")) elemType = "f64";
      else if (strContainsUtil(a.type, "i32")) elemType = "i32";
      else if (strContainsUtil(a.type, "i64")) elemType = "i64";

      let ssa = this.builder.nextSSA();
      let aSSA = a.ssa.length > 0 ? a.ssa : a.ptr;
      this.builder.emit(ssa + " = vector.reduction <mul>, " + aSSA + " : " + a.type + " into " + elemType);
      if (elemType === "f32") {
        let ext = this.builder.nextSSA();
        this.builder.emit(ext + " = arith.extf " + ssa + " : f32 to f64");
        return new SSAValue(ext, "f64");
      }
      if (elemType === "i32") {
        let ext = this.builder.nextSSA();
        this.builder.emit(ext + " = arith.extsi " + ssa + " : i32 to i64");
        return new SSAValue(ext, "i64");
      }
      return new SSAValue(ssa, elemType);
    }

    // 9. reduce_min: simd.reduce_min(a), f32x4.reduce_min(a)
    if ((memberObj === "simd" || (memberObj.length > 0 && getVectorMeta(memberObj) !== null)) && memberProp === "reduce_min") {
      let a = this.lowerExpression(expr.firstChild);
      let elemType = "f32";
      let isFloat = true;
      if (strContainsUtil(a.type, "f64")) { elemType = "f64"; isFloat = true; }
      else if (strContainsUtil(a.type, "i32")) { elemType = "i32"; isFloat = false; }
      else if (strContainsUtil(a.type, "i64")) { elemType = "i64"; isFloat = false; }

      let redKind = isFloat ? "minimumf" : "minsi";
      let ssa = this.builder.nextSSA();
      let aSSA = a.ssa.length > 0 ? a.ssa : a.ptr;
      this.builder.emit(ssa + " = vector.reduction <" + redKind + ">, " + aSSA + " : " + a.type + " into " + elemType);
      if (elemType === "f32") {
        let ext = this.builder.nextSSA();
        this.builder.emit(ext + " = arith.extf " + ssa + " : f32 to f64");
        return new SSAValue(ext, "f64");
      }
      if (elemType === "i32") {
        let ext = this.builder.nextSSA();
        this.builder.emit(ext + " = arith.extsi " + ssa + " : i32 to i64");
        return new SSAValue(ext, "i64");
      }
      return new SSAValue(ssa, elemType);
    }

    // 10. reduce_max: simd.reduce_max(a), f32x4.reduce_max(a)
    if ((memberObj === "simd" || (memberObj.length > 0 && getVectorMeta(memberObj) !== null)) && memberProp === "reduce_max") {
      let a = this.lowerExpression(expr.firstChild);
      let elemType = "f32";
      let isFloat = true;
      if (strContainsUtil(a.type, "f64")) { elemType = "f64"; isFloat = true; }
      else if (strContainsUtil(a.type, "i32")) { elemType = "i32"; isFloat = false; }
      else if (strContainsUtil(a.type, "i64")) { elemType = "i64"; isFloat = false; }

      let redKind = isFloat ? "maximumf" : "maxsi";
      let ssa = this.builder.nextSSA();
      let aSSA = a.ssa.length > 0 ? a.ssa : a.ptr;
      this.builder.emit(ssa + " = vector.reduction <" + redKind + ">, " + aSSA + " : " + a.type + " into " + elemType);
      if (elemType === "f32") {
        let ext = this.builder.nextSSA();
        this.builder.emit(ext + " = arith.extf " + ssa + " : f32 to f64");
        return new SSAValue(ext, "f64");
      }
      if (elemType === "i32") {
        let ext = this.builder.nextSSA();
        this.builder.emit(ext + " = arith.extsi " + ssa + " : i32 to i64");
        return new SSAValue(ext, "i64");
      }
      return new SSAValue(ssa, elemType);
    }

    // 11. extract: simd.extract(v, idx), f32x4.extract(v, idx) (lane sınır ve null korumalı)
    if ((memberObj === "simd" || (memberObj.length > 0 && getVectorMeta(memberObj) !== null)) && memberProp === "extract") {
      if (expr.firstChild === null || expr.firstChild.next === null) {
        return this.builder.createConstant(0, "f64");
      }
      let v = this.lowerExpression(expr.firstChild);
      let idxNode = expr.firstChild.next;
      let laneCount: number = 4;
      if (strContainsUtil(v.type, "x2>")) laneCount = 2;
      else if (strContainsUtil(v.type, "x8>")) laneCount = 8;
      if (idxNode.isLiteralNumber) {
        let laneIdx: number = idxNode.numVal;
        if (laneIdx < 0 || laneIdx >= laneCount) {
          return this.builder.createConstant(0, "f64");
        }
      }
      let idxVal = this.lowerExpression(idxNode);
      let idxI32 = this.builder.coerceType(idxVal, "i32");
      let idxSSA = this.builder.nextSSA();
      this.builder.emit(idxSSA + " = arith.index_cast " + idxI32.ssa + " : i32 to index");

      let elemType = "f32";
      if (strContainsUtil(v.type, "f64")) elemType = "f64";
      else if (strContainsUtil(v.type, "i32")) elemType = "i32";
      else if (strContainsUtil(v.type, "i64")) elemType = "i64";

      let ssa = this.builder.nextSSA();
      let vSSA = v.ssa.length > 0 ? v.ssa : v.ptr;
      this.builder.emit(ssa + " = vector.extract " + vSSA + "[" + idxSSA + "] : " + elemType + " from " + v.type);
      if (elemType === "f32") {
        let ext = this.builder.nextSSA();
        this.builder.emit(ext + " = arith.extf " + ssa + " : f32 to f64");
        return new SSAValue(ext, "f64");
      }
      if (elemType === "i32") {
        let ext = this.builder.nextSSA();
        this.builder.emit(ext + " = arith.extsi " + ssa + " : i32 to i64");
        return new SSAValue(ext, "i64");
      }
      return new SSAValue(ssa, elemType);
    }

    // 12. insert: simd.insert(v, idx, val), f32x4.insert(v, idx, val) (lane sınır ve null korumalı)
    if ((memberObj === "simd" || (memberObj.length > 0 && getVectorMeta(memberObj) !== null)) && memberProp === "insert") {
      if (expr.firstChild === null || expr.firstChild.next === null || expr.firstChild.next.next === null) {
        return this.builder.createConstant(0, "i32");
      }
      let v = this.lowerExpression(expr.firstChild);
      let idxNode = expr.firstChild.next;
      let laneCount: number = 4;
      if (strContainsUtil(v.type, "x2>")) laneCount = 2;
      else if (strContainsUtil(v.type, "x8>")) laneCount = 8;
      if (idxNode.isLiteralNumber) {
        let laneIdx: number = idxNode.numVal;
        if (laneIdx < 0 || laneIdx >= laneCount) {
          return v;
        }
      }
      let idxVal = this.lowerExpression(idxNode);
      let val = this.lowerExpression(idxNode.next);

      let elemType = "f32";
      if (strContainsUtil(v.type, "f64")) elemType = "f64";
      else if (strContainsUtil(v.type, "i32")) elemType = "i32";
      else if (strContainsUtil(v.type, "i64")) elemType = "i64";

      val = this.builder.coerceType(val, elemType);
      let idxI32 = this.builder.coerceType(idxVal, "i32");
      let idxSSA = this.builder.nextSSA();
      this.builder.emit(idxSSA + " = arith.index_cast " + idxI32.ssa + " : i32 to index");

      let ssa = this.builder.nextSSA();
      let vSSA = v.ssa.length > 0 ? v.ssa : v.ptr;
      let valSSA = val.ssa.length > 0 ? val.ssa : val.ptr;
      this.builder.emit(ssa + " = vector.insert " + valSSA + ", " + vSSA + "[" + idxSSA + "] : " + elemType + " into " + v.type);
      let res = new SSAValue(ssa, v.type);
      res.isVector = true;
      return res;
    }

    // 13. sqrt: simd.sqrt(v), f32x4.sqrt(v)
    if ((memberObj === "simd" || (memberObj.length > 0 && getVectorMeta(memberObj) !== null)) && memberProp === "sqrt") {
      let v = this.lowerExpression(expr.firstChild);
      let ssa = this.builder.nextSSA();
      let vSSA = v.ssa.length > 0 ? v.ssa : v.ptr;
      this.builder.emit(ssa + " = math.sqrt " + vSSA + " : " + v.type);
      let res = new SSAValue(ssa, v.type);
      res.isVector = true;
      return res;
    }

    // 14. abs: simd.abs(v), f32x4.abs(v)
    if ((memberObj === "simd" || (memberObj.length > 0 && getVectorMeta(memberObj) !== null)) && memberProp === "abs") {
      let v = this.lowerExpression(expr.firstChild);
      let isFloat = strContainsUtil(v.type, "f32") || strContainsUtil(v.type, "f64");
      let ssa = this.builder.nextSSA();
      let vSSA = v.ssa.length > 0 ? v.ssa : v.ptr;
      let absOp = isFloat ? "math.absf" : "math.absi";
      this.builder.emit(ssa + " = " + absOp + " " + vSSA + " : " + v.type);
      let res = new SSAValue(ssa, v.type);
      res.isVector = true;
      return res;
    }

    return null;
  }
}
