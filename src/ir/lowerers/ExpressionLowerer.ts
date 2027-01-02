// stage1/src/ir/lowerers/ExpressionLowerer.ts
// Kısa-devre CFG (&&, ||, ??, ? :), enum erişimi, getter çağrısı, güvenli sayı literal,
// tip-doğru dizi erişimi ve LowererContext tabanlı döngüsüz ifade lowering.

import { ASTNode } from "../../frontend/ASTNode.ts";
import { MLIRBuilder, SSAValue } from "../MLIRBuilder.ts";
import { LowererContext } from "../LowererContext.ts";
import { ClassField, ClassInfo, SymbolTable, strContainsUtil } from "../LowererTypes.ts";

function isSafeIntNumber(n: number): boolean {
  if (n !== n) return false; // NaN
  if (n > 2147483647.0 || n < -2147483648.0) return false;
  let nI32: i32 = n as i32;
  let nBack: number = nI32 as number;
  return n === nBack;
}

export class ExpressionLowerer {
  ctx: LowererContext;
  builder: MLIRBuilder;
  symbolTable: SymbolTable;

  constructor(ctx: LowererContext) {
    this.ctx = ctx;
    this.builder = ctx.builder;
    this.symbolTable = ctx.symbolTable;
  }

  lowerExpression(expr: ASTNode): SSAValue {
    if (expr === null) {
      return this.builder.createConstant(0, "i32");
    }

    let t: string = expr.type;

    if (
      t === "ParenthesizedExpression" ||
      t === "NonNullExpression" ||
      t === "TSNonNullExpression" ||
      t === "ChainExpression" ||
      t === "TSSatisfiesExpression"
    ) {
      let inner = expr.expression !== null ? expr.expression : expr.firstChild;
      return this.lowerExpression(inner);
    }

    if (t === "SequenceExpression") {
      let exprs = expr.get("expressions");
      let lastVal = this.builder.createConstant(0, "i32");
      if (exprs !== null) {
        let count: number = exprs.size();
        for (let i: number = 0; i < count; i++) {
          lastVal = this.lowerExpression(exprs.at(i));
        }
      } else {
        let child = expr.firstChild;
        while (child !== null) {
          lastVal = this.lowerExpression(child);
          child = child.next;
        }
      }
      return lastVal;
    }

    if (t === "TemplateLiteral") {
      let quasis = expr.get("quasis");
      let exprs = expr.get("expressions");
      let result: SSAValue = null;
      let qCount: number = quasis !== null ? quasis.size() : 0;
      let eCount: number = exprs !== null ? exprs.size() : 0;

      for (let i: number = 0; i < qCount; i++) {
        let q = quasis.at(i);
        let valObj = q !== null ? q.get("value") : null;
        let text: string = "";
        if (valObj !== null) {
          text = valObj.getString("cooked");
          if (text.length === 0) text = valObj.getString("raw");
        }
        if (text.length > 0) {
          let textVal = this.builder.createStringConstant(text);
          result = result !== null ? this.builder.createStringConcat(result, textVal) : textVal;
        }
        if (i < eCount) {
          let exprVal = this.lowerExpression(exprs.at(i));
          let strVal = this.builder.convertToString(exprVal);
          result = result !== null ? this.builder.createStringConcat(result, strVal) : strVal;
        }
      }
      if (result === null) return this.builder.createStringConstant("");
      return result;
    }

    if (t === "TSAsExpression" || t === "TSTypeAssertion") {
      let inner = expr.expression !== null ? expr.expression : expr.firstChild;
      let val = this.lowerExpression(inner);
      let targetType: string = this.ctx.typeLowerer.resolveType(expr.typeAnnotation);
      let targetStruct: string = this.ctx.typeLowerer.getStructName(expr.typeAnnotation);
      let targetIsStr: boolean = this.ctx.typeLowerer.isStringType(expr.typeAnnotation);
      let targetIsUnion: boolean = this.ctx.typeLowerer.isUnionType(expr.typeAnnotation);
      if (val.isUnion && val.type === "!llvm.ptr" && !targetIsUnion && targetType.length > 0 && targetType !== "none") {
        let expTag: i64 = 5;
        if (targetIsStr) expTag = 3;
        else if (targetType === "i1") expTag = 4;
        else if (targetType === "i8" || targetType === "i16" || targetType === "i32" || targetType === "i64") expTag = 1;
        else if (targetType === "f32" || targetType === "f64") expTag = 2;
        let uSrc: string = val.ssa.length > 0 ? val.ssa : val.ptr;
        let unboxSSA: string = this.builder.nextSSA();
        this.builder.emit(unboxSSA + ' = "rype.union_unbox"(' + uSrc + ') {expected_tag = ' + expTag + ' : i32} : (!llvm.ptr) -> ' + targetType);
        let unboxed = new SSAValue(unboxSSA, targetType);
        if (targetStruct.length > 0) unboxed.structName = targetStruct;
        if (targetIsStr) unboxed.isString = true;
        return unboxed;
      }
      let outVal = val;
      if (targetType.length > 0 && targetType !== "none" && targetType !== val.type) {
        outVal = this.builder.coerceType(val, targetType);
      }
      if (targetStruct.length > 0) outVal.structName = targetStruct;
      if (targetIsStr) outVal.isString = true;
      return outVal;
    }

    if (expr.isLiteralString) {
      return this.builder.createStringConstant(expr.strVal);
    }

    if (expr.isLiteralNumber) {
      let n: number = expr.numVal;
      let rawLit: string = expr.raw;
      let isHexLit: boolean = rawLit.length >= 2 && rawLit.charCodeAt(0) === 48 && (rawLit.charCodeAt(1) === 120 || rawLit.charCodeAt(1) === 88);
      let hasFloatSyntax: boolean = !isHexLit && (strContainsUtil(rawLit, ".") || strContainsUtil(rawLit, "e") || strContainsUtil(rawLit, "E"));
      let isInt: boolean = !hasFloatSyntax && isSafeIntNumber(n);
      let litType: string = isInt ? "i32" : "f64";
      return this.builder.createConstant(n, litType);
    }

    if (expr.isLiteralBoolean) {
      return this.builder.createConstant(expr.boolVal ? 1 : 0, "i1");
    }

    if (expr.isLiteralNull) {
      let nullSSA = this.builder.nextSSA();
      this.builder.emit(nullSSA + " = llvm.mlir.zero : !llvm.ptr");
      return new SSAValue(nullSSA, "!llvm.ptr");
    }

    if (t === "ThisExpression") {
      let sym = this.symbolTable.get("this");
      if (sym !== null) {
        let loaded = this.builder.load(new SSAValue(sym.ptr, "!llvm.ptr"), "!llvm.ptr");
        loaded.structName = sym.structName;
        return loaded;
      }
      let thisVal = new SSAValue("%arg_this", "!llvm.ptr");
      thisVal.structName = this.ctx.currentClassName;
      return thisVal;
    }

    if (t === "Identifier") {
      let idName: string = expr.name;
      if (idName === "null" || idName === "undefined") {
        let nullSSA = this.builder.nextSSA();
        this.builder.emit(nullSSA + " = llvm.mlir.zero : !llvm.ptr");
        return new SSAValue(nullSSA, "!llvm.ptr");
      }
      if (idName === "this") {
        let sym = this.symbolTable.get("this");
        if (sym !== null) {
          let loaded = this.builder.load(new SSAValue(sym.ptr, "!llvm.ptr"), "!llvm.ptr");
          loaded.structName = sym.structName;
          return loaded;
        }
        let thisVal = new SSAValue("%arg_this", "!llvm.ptr");
        thisVal.structName = this.ctx.currentClassName;
        return thisVal;
      }

      let sym = this.symbolTable.get(idName);
      if (sym !== null) {
        let loaded = this.builder.load(new SSAValue(sym.ptr, "!llvm.ptr"), sym.type);
        loaded.structName = sym.structName;
        loaded.resultValueStruct = sym.resultValueStruct;
        loaded.isArray = sym.isArray;
        loaded.isString = sym.isString;
        loaded.isArena = sym.isArena;
        loaded.isPool = sym.isPool;
        loaded.isFixedBuffer = sym.isFixedBuffer;
        loaded.isChannel = sym.isChannel;
        loaded.isUnion = sym.isUnion;
        loaded.isMap = sym.isMap;
        loaded.isUnsigned = sym.isUnsigned;
        return loaded;
      }

      let g = this.ctx.currentNamespacePrefix.length > 0
        ? this.ctx.globals.get(this.ctx.currentNamespacePrefix + "_" + idName)
        : null;
      if (g === null) {
        g = this.ctx.globals.get(idName);
      }
      if (g !== null) {
        let addr = this.builder.nextSSA();
        this.builder.emit(addr + " = llvm.mlir.addressof " + g.globalSym + " : !llvm.ptr");
        let loaded = this.builder.load(new SSAValue(addr, "!llvm.ptr"), g.type);
        loaded.structName = g.structName;
        loaded.resultValueStruct = g.resultValueStruct;
        loaded.isArray = g.isArray;
        loaded.isString = g.isString;
        loaded.isArena = g.isArena;
        loaded.isPool = g.isPool;
        loaded.isFixedBuffer = g.isFixedBuffer;
        loaded.isChannel = g.isChannel;
        loaded.isUnion = g.isUnion;
        loaded.isMap = g.isMap;
        return loaded;
      }

      // Top-level fonksiyon referansı (callback / HOF / fat-pointer thunk)
      let fnSig = this.ctx.funcRegistry.get(idName);
      if (fnSig !== null) {
        let thunk = this.ctx.lambdaLifter.getOrRegisterThunk(idName, fnSig);
        let pTypes: string = "!llvm.ptr";
        for (let pi: number = 0; pi < fnSig.paramCount; pi++) {
          pTypes = pTypes + ", " + fnSig.getParam(pi);
        }
        let rSig: string = fnSig.retType === "none" ? "()" : fnSig.retType;
        let thunkType: string = "(" + pTypes + ") -> " + rSig;
        let fnConst = this.builder.nextSSA();
        this.builder.emit(fnConst + " = func.constant @" + thunk.fnName + " : " + thunkType);
        let fnPtr = this.builder.nextSSA();
        this.builder.emit(fnPtr + " = builtin.unrealized_conversion_cast " + fnConst + " : " + thunkType + " to !llvm.ptr");
        let nullEnv = this.builder.nextSSA();
        this.builder.emit(nullEnv + " = llvm.mlir.zero : !llvm.ptr");
        let u0 = this.builder.nextSSA();
        this.builder.emit(u0 + " = llvm.mlir.undef : !llvm.struct<(!llvm.ptr, !llvm.ptr)>");
        let u1 = this.builder.nextSSA();
        this.builder.emit(u1 + " = llvm.insertvalue " + fnPtr + ", " + u0 + "[0] : !llvm.struct<(!llvm.ptr, !llvm.ptr)>");
        let u2 = this.builder.nextSSA();
        this.builder.emit(u2 + " = llvm.insertvalue " + nullEnv + ", " + u1 + "[1] : !llvm.struct<(!llvm.ptr, !llvm.ptr)>");
        return new SSAValue(u2, "!llvm.struct<(!llvm.ptr, !llvm.ptr)>");
      }
      return this.builder.createConstant(0, "i32");
    }

    if (t === "ArrowFunctionExpression" || t === "FunctionExpression") {
      let retType: string = expr.returnType !== null ? this.ctx.typeLowerer.resolveType(expr.returnType) : "f64";
      if (retType.length === 0) retType = "f64";
      let lam = this.ctx.lambdaLifter.registerLambda(expr, retType, this.symbolTable);

      let envPtrSSA: string = "";
      if (lam.captureCount > 0) {
        let byteSz: number = lam.captureCount * 8;
        if (byteSz < 8) byteSz = 8;
        let envSlot = this.builder.allocateHeap(byteSz);
        let cv = lam.capturesHead;
        while (cv !== null) {
          let sym = this.symbolTable.get(cv.name);
          if (sym !== null) {
            let loaded = this.builder.load(new SSAValue(sym.ptr, "!llvm.ptr"), sym.type);
            let fPtr = this.builder.nextSSA();
            let cIdx: i64 = cv.index as i64;
            this.builder.emit(fPtr + " = llvm.getelementptr " + envSlot.ptr + "[0, " + cIdx + "] : (!llvm.ptr) -> !llvm.ptr, " + lam.envStructType);
            this.builder.store(new SSAValue(fPtr, "!llvm.ptr"), loaded);
          }
          cv = cv.next;
        }
        envPtrSSA = envSlot.ptr;
      } else {
        envPtrSSA = this.builder.nextSSA();
        this.builder.emit(envPtrSSA + " = llvm.mlir.zero : !llvm.ptr");
      }

      let pTypes: string = "!llvm.ptr";
      let pNode = expr.firstChild;
      while (pNode !== null) {
        let pt: string = pNode.typeAnnotation !== null ? this.ctx.typeLowerer.resolveType(pNode.typeAnnotation) : "f64";
        pTypes = pTypes + ", " + pt;
        pNode = pNode.next;
      }
      let rSig: string = retType === "none" ? "()" : retType;
      let fnType: string = "(" + pTypes + ") -> " + rSig;
      let fnConst = this.builder.nextSSA();
      this.builder.emit(fnConst + " = func.constant @" + lam.fnName + " : " + fnType);
      let fnPtr = this.builder.nextSSA();
      this.builder.emit(fnPtr + " = builtin.unrealized_conversion_cast " + fnConst + " : " + fnType + " to !llvm.ptr");
      let u0 = this.builder.nextSSA();
      this.builder.emit(u0 + " = llvm.mlir.undef : !llvm.struct<(!llvm.ptr, !llvm.ptr)>");
      let u1 = this.builder.nextSSA();
      this.builder.emit(u1 + " = llvm.insertvalue " + fnPtr + ", " + u0 + "[0] : !llvm.struct<(!llvm.ptr, !llvm.ptr)>");
      let u2 = this.builder.nextSSA();
      this.builder.emit(u2 + " = llvm.insertvalue " + envPtrSSA + ", " + u1 + "[1] : !llvm.struct<(!llvm.ptr, !llvm.ptr)>");
      return new SSAValue(u2, "!llvm.struct<(!llvm.ptr, !llvm.ptr)>");
    }

    if (t === "MemberExpression") {
      let obj = expr.object;
      let prop = expr.property;

      // process.argc / process.argv (ve Process.argc / Process.argv)
      if (!expr.computed && obj !== null && obj.type === "Identifier" && prop !== null && (obj.name === "process" || obj.name === "Process")) {
        if (prop.name === "argc") {
          let addr = this.builder.nextSSA();
          this.builder.emit(addr + " = llvm.mlir.addressof @rts_process_argc : !llvm.ptr");
          return this.builder.load(new SSAValue(addr, "!llvm.ptr"), "i32");
        }
        if (prop.name === "argv") {
          let addr = this.builder.nextSSA();
          this.builder.emit(addr + " = llvm.mlir.addressof @rts_process_argv : !llvm.ptr");
          let loaded = this.builder.load(new SSAValue(addr, "!llvm.ptr"), "!llvm.ptr");
          loaded.isArray = true;
          loaded.isString = true;
          return loaded;
        }
      }

      // Enum üye erişimi: Color.Red (sayısal ve string enum)
      if (!expr.computed && obj !== null && obj.type === "Identifier" && prop !== null) {
        let en = this.ctx.enums.get(obj.name);
        if (en !== null) {
          let mem = en.getMember(prop.name);
          if (mem !== null) {
            if (mem.isString) {
              return this.builder.createStringConstant(mem.strVal);
            }
            return this.builder.createConstant(mem.val as number, "i32");
          }
        }
      }

      let candidate = this.ctx.extractMemberChainStr(expr);
      if (candidate.length > 0 && strContainsUtil(candidate, "_")) {
        let g = this.ctx.globals.get(candidate);
        if (g === null && this.ctx.currentNamespacePrefix.length > 0) {
          g = this.ctx.globals.get(this.ctx.currentNamespacePrefix + "_" + candidate);
        }
        if (g !== null) {
          let addr = this.builder.nextSSA();
          this.builder.emit(addr + " = llvm.mlir.addressof " + g.globalSym + " : !llvm.ptr");
          let loaded = this.builder.load(new SSAValue(addr, "!llvm.ptr"), g.type);
          loaded.structName = g.structName;
          loaded.isArray = g.isArray;
          loaded.isString = g.isString;
          loaded.isArena = g.isArena;
          loaded.isPool = g.isPool;
          loaded.isFixedBuffer = g.isFixedBuffer;
          loaded.isChannel = g.isChannel;
          loaded.isUnion = g.isUnion;
          loaded.isMap = g.isMap;
          return loaded;
        }
      }

      if (expr.computed) {
        // Enum reverse mapping: HttpCode[404] -> "NotFound"
        if (obj !== null && obj.type === "Identifier" && prop !== null && prop.isLiteralNumber) {
          let en = this.ctx.enums.get(obj.name);
          if (en !== null) {
            let mem = en.getMemberByValue(prop.numVal as i64);
            if (mem !== null) {
              return this.builder.createStringConstant(mem.name);
            }
          }
        }
        let base = this.lowerExpression(obj);
        if (base.isVector || strContainsUtil(base.type, "vector<")) {
          let idxVal = this.lowerExpression(prop);
          let idxI32 = this.builder.coerceType(idxVal, "i32");
          let idxSSA = this.builder.nextSSA();
          this.builder.emit(idxSSA + " = arith.index_cast " + idxI32.ssa + " : i32 to index");
          let elemType: string = "f32";
          if (strContainsUtil(base.type, "f64")) elemType = "f64";
          else if (strContainsUtil(base.type, "i32")) elemType = "i32";
          else if (strContainsUtil(base.type, "i64")) elemType = "i64";
          let ssa = this.builder.nextSSA();
          let baseSSA = base.ssa.length > 0 ? base.ssa : base.ptr;
          this.builder.emit(ssa + " = vector.extract " + baseSSA + "[" + idxSSA + "] : " + elemType + " from " + base.type);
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

        // Tek karakter string indeksleme: lang[0] -> i8 okuma + 2 bayt null-terminated string
        if (base.isString && !base.isArray) {
          let idxVal = this.lowerExpression(prop);
          let idxI64 = this.builder.coerceType(idxVal, "i64");
          let chPtr = this.builder.nextSSA();
          this.builder.emit(chPtr + " = llvm.getelementptr " + base.ssa + "[" + idxI64.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, i8");
          let chByte = this.builder.load(new SSAValue(chPtr, "!llvm.ptr"), "i8");
          let buf = this.builder.allocateHeap(2);
          this.builder.store(buf, chByte);
          let c1_s = this.builder.createConstant(1, "i64");
          let endP = this.builder.nextSSA();
          this.builder.emit(endP + " = llvm.getelementptr " + buf.ptr + "[" + c1_s.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, i8");
          let z8 = this.builder.nextSSA();
          this.builder.emit(z8 + " = llvm.mlir.constant(0 : i8) : i8");
          this.builder.emit("llvm.store " + z8 + ", " + endP + " : i8, !llvm.ptr");
          buf.isString = true;
          buf.isArray = false;
          return buf;
        }

        let idxVal = this.lowerExpression(prop);
        let idxI64 = this.builder.coerceType(idxVal, "i64");
        let c1 = this.builder.createConstant(1, "i64");
        let realIdx = this.builder.createArithmetic("+", idxI64, c1);
        let elemType: string = base.isString ? "!llvm.ptr" : "f64";
        let elemPtr = this.builder.nextSSA();
        this.builder.emit(elemPtr + " = llvm.getelementptr " + base.ssa + "[" + realIdx.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, " + elemType);
        let loaded = this.builder.load(new SSAValue(elemPtr, "!llvm.ptr"), elemType);
        if (base.isString) {
          loaded.isString = true;
          loaded.isArray = false;
        }
        return loaded;
      }

      let propName: string = prop !== null ? prop.name : "";

      // .length ve Map/Set .size
      if (propName === "size") {
        let base = this.lowerExpression(obj);
        if (base.isMap) {
          let szSSA = this.builder.nextSSA();
          this.builder.emit(szSSA + " = func.call @rts_map_size(" + base.ssa + ") : (!llvm.ptr) -> i64");
          return new SSAValue(szSSA, "i64");
        }
      }
      if (propName === "length") {
        let base = this.lowerExpression(obj);
        let isClassWithLength: boolean = false;
        if (base.structName.length > 0) {
          let cls = this.ctx.classRegistry.get(base.structName);
          if (cls !== null && cls.getField("length") !== null) {
            isClassWithLength = true;
          }
        }
        if (!isClassWithLength) {
          if (base.isString && !base.isArray) {
            let lenSSA = this.builder.nextSSA();
            this.builder.emit(lenSSA + " = func.call @rts_strlen(" + base.ssa + ") : (!llvm.ptr) -> i64");
            let tr = this.builder.nextSSA();
            this.builder.emit(tr + " = arith.trunci " + lenSSA + " : i64 to i32");
            return new SSAValue(tr, "i32");
          }
          let lenSSA = this.builder.nextSSA();
          this.builder.emit(lenSSA + " = llvm.load " + base.ssa + " : !llvm.ptr -> i64");
          let tr = this.builder.nextSSA();
          this.builder.emit(tr + " = arith.trunci " + lenSSA + " : i64 to i32");
          return new SSAValue(tr, "i32");
        }
      }

      if (propName === "ok" || propName === "value" || propName === "error") {
        let base = this.lowerExpression(obj);
        let isResultObj: boolean = base.structName === "Result" || base.structName.length === 0;
        if (!isResultObj && base.structName.length > 0) {
          let clsCheck = this.ctx.classRegistry.get(base.structName);
          if (clsCheck === null || clsCheck.getField(propName) === null) {
            isResultObj = true;
          }
        }
        if (isResultObj) {
          if (propName === "ok") {
            let okPtr = this.builder.nextSSA();
            this.builder.emit(okPtr + " = llvm.getelementptr " + base.ssa + "[0, 0] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
            return this.builder.load(new SSAValue(okPtr, "!llvm.ptr"), "i1");
          }
          if (propName === "value") {
            let valPtr = this.builder.nextSSA();
            this.builder.emit(valPtr + " = llvm.getelementptr " + base.ssa + "[0, 1] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
            let loaded = this.builder.load(new SSAValue(valPtr, "!llvm.ptr"), "!llvm.ptr");
            if (base.resultValueStruct.length > 0) {
              loaded.structName = base.resultValueStruct;
              loaded.isString = false;
            } else {
              loaded.isString = true;
            }
            return loaded;
          }
          let errPtr = this.builder.nextSSA();
          this.builder.emit(errPtr + " = llvm.getelementptr " + base.ssa + "[0, 2] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>");
          let loaded = this.builder.load(new SSAValue(errPtr, "!llvm.ptr"), "!llvm.ptr");
          loaded.isString = true;
          return loaded;
        }
      }

      // Sınıf alanı veya getter erişimi
      let base = this.lowerExpression(obj);
      let clsName: string = base.structName;
      if (clsName.length === 0 && obj !== null && obj.type === "ThisExpression") {
        clsName = this.ctx.currentClassName;
      }

      let classInfo: ClassInfo = null;
      let field: ClassField = null;
      if (clsName.length > 0) {
        classInfo = this.ctx.classRegistry.get(clsName);
        if (classInfo !== null) {
          // Önce getter kontrolü
          let mInfo = classInfo.getMethod(propName);
          if (mInfo !== null && mInfo.isGetter) {
            let sig = this.ctx.funcRegistry.get(mInfo.fnName);
            if (sig !== null && sig.retType !== "none") {
              let routerName: string = classInfo.name + "_vcall_" + propName;
              let targetFn: string = this.ctx.vcallRouters.has(routerName) ? routerName : mInfo.fnName;
              let callSSA = this.builder.nextSSA();
              this.builder.emit(callSSA + " = func.call @" + targetFn + "(" + base.ssa + ") : (!llvm.ptr) -> " + sig.retType);
              let gRes = new SSAValue(callSSA, sig.retType);
              gRes.structName = sig.structRetName;
              gRes.isString = sig.isRetString;
              gRes.isUnion = sig.isRetUnion;
              return gRes;
            }
          }
          field = classInfo.getField(propName);
        }
      }
      if (field === null) {
        classInfo = this.ctx.classRegistry.findClassForField(propName);
        if (classInfo !== null) {
          field = classInfo.getField(propName);
        }
      }

      if (field !== null && classInfo !== null) {
        let fieldPtr = this.builder.nextSSA();
        let fIdx: i64 = field.index as i64;
        this.builder.emit(fieldPtr + " = llvm.getelementptr " + base.ssa + "[0, " + fIdx + "] : (!llvm.ptr) -> !llvm.ptr, " + classInfo.mlirType);
        let loaded = this.builder.load(new SSAValue(fieldPtr, "!llvm.ptr"), field.type);
        loaded.structName = field.structName;
        loaded.isString = field.isString;
        loaded.isArray = field.isArray;
        loaded.isUnion = field.isUnion;
        return loaded;
      }

      return this.builder.createConstant(0, "i32");
    }

    if (t === "LogicalExpression") {
      let op: string = expr.operator;

      // Gerçek kısa-devre nullish coalescing (??): !llvm.ptr ve Tagged Union (tag === 0)
      if (op === "??") {
        let left = this.lowerExpression(expr.left);
        if (left.isUnion && left.type === "!llvm.ptr") {
          let resSlot = this.builder.allocateStack("!llvm.ptr");
          this.builder.store(resSlot, left);

          let nullPtr = this.builder.nextSSA();
          this.builder.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
          let isPtrNull = this.builder.nextSSA();
          this.builder.emit(isPtrNull + ' = llvm.icmp "eq" ' + left.ssa + ", " + nullPtr + " : !llvm.ptr");

          let tagCheckLbl = this.builder.nextBlock("nc_tag");
          let rhsLbl = this.builder.nextBlock("nc_rhs");
          let doneLbl = this.builder.nextBlock("nc_done");

          this.builder.emit("cf.cond_br " + isPtrNull + ", " + rhsLbl + ", " + tagCheckLbl);
          this.builder.hasTerminated = false;
          this.builder.emitBlockLabel(tagCheckLbl);
          let tagPtr = this.builder.nextSSA();
          this.builder.emit(tagPtr + " = llvm.getelementptr " + left.ssa + "[0, 0] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i32, i64)>");
          let tagVal = this.builder.load(new SSAValue(tagPtr, "!llvm.ptr"), "i32");
          let c0 = this.builder.createConstant(0, "i32");
          let isTagNull = this.builder.nextSSA();
          this.builder.emit(isTagNull + " = arith.cmpi eq, " + tagVal.ssa + ", " + c0.ssa + " : i32");
          this.builder.emit("cf.cond_br " + isTagNull + ", " + rhsLbl + ", " + doneLbl);

          this.builder.hasTerminated = false;
          this.builder.emitBlockLabel(rhsLbl);
          let right = this.lowerExpression(expr.right);
          let boxedR = right.isUnion ? right : this.ctx.typeLowerer.boxIntoUnion(this.builder, right);
          this.builder.store(resSlot, boxedR);
          this.builder.emit("cf.br " + doneLbl);

          this.builder.hasTerminated = false;
          this.builder.emitBlockLabel(doneLbl);
          let finalU = this.builder.load(resSlot, "!llvm.ptr");
          finalU.isUnion = true;
          return finalU;
        }

        let resSlot = this.builder.allocateStack(left.type);
        this.builder.store(resSlot, left);
        if (left.type === "!llvm.ptr") {
          let nullPtr = this.builder.nextSSA();
          this.builder.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
          let isNull = this.builder.nextSSA();
          this.builder.emit(isNull + ' = llvm.icmp "eq" ' + left.ssa + ", " + nullPtr + " : !llvm.ptr");
          let rhsLbl = this.builder.nextBlock("nc_rhs");
          let doneLbl = this.builder.nextBlock("nc_done");
          this.builder.emit("cf.cond_br " + isNull + ", " + rhsLbl + ", " + doneLbl);
          this.builder.hasTerminated = false;
          this.builder.emitBlockLabel(rhsLbl);
          let right = this.lowerExpression(expr.right);
          let coercedR = this.builder.coerceType(right, left.type);
          this.builder.store(resSlot, coercedR);
          this.builder.emit("cf.br " + doneLbl);
          this.builder.hasTerminated = false;
          this.builder.emitBlockLabel(doneLbl);
        }
        let out = this.builder.load(resSlot, left.type);
        out.structName = left.structName;
        out.isString = left.isString;
        return out;
      }

      let isAnd: boolean = op === "&&";
      let left = this.lowerExpression(expr.left);
      let lCond = this.builder.ensureConditionI1(left);

      let resSlot = this.builder.allocateStack("i1");
      this.builder.store(resSlot, lCond);

      let rhsLabel = this.builder.nextBlock(isAnd ? "sc_and_rhs" : "sc_or_rhs");
      let doneLabel = this.builder.nextBlock(isAnd ? "sc_and_done" : "sc_or_done");

      if (isAnd) {
        this.builder.emit("cf.cond_br " + lCond.ssa + ", " + rhsLabel + ", " + doneLabel);
      } else {
        this.builder.emit("cf.cond_br " + lCond.ssa + ", " + doneLabel + ", " + rhsLabel);
      }

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(rhsLabel);
      let right = this.lowerExpression(expr.right);
      let rCond = this.builder.ensureConditionI1(right);
      this.builder.store(resSlot, rCond);
      this.builder.emit("cf.br " + doneLabel);

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(doneLabel);
      return this.builder.load(resSlot, "i1");
    }

    if (t === "BinaryExpression") {
      let left = this.lowerExpression(expr.left);
      let right = this.lowerExpression(expr.right);
      let op: string = expr.operator;

      if (op === "in") {
        if (right.isMap) {
          let keyStr = this.builder.convertToString(left);
          let hasSSA = this.builder.nextSSA();
          let mapSrc = right.ssa.length > 0 ? right.ssa : right.ptr;
          this.builder.emit(hasSSA + " = func.call @rts_map_has_str(" + mapSrc + ", " + keyStr.ssa + ") : (!llvm.ptr, !llvm.ptr) -> i1");
          return new SSAValue(hasSSA, "i1");
        }
        if (left.isString && expr.left !== null && expr.left.isLiteralString && right.structName.length > 0) {
          let clsInfo = this.ctx.classRegistry.get(right.structName);
          if (clsInfo !== null) {
            let found: boolean = clsInfo.getField(expr.left.strVal) !== null || clsInfo.getMethod(expr.left.strVal) !== null;
            return this.builder.createConstant(found ? 1 : 0, "i1");
          }
        }
        return this.builder.createConstant(0, "i1");
      }

      if (op === "instanceof") {
        let targetName: string = "";
        if (expr.right !== null) {
          if (expr.right.type === "Identifier") {
            targetName = expr.right.name;
          } else if (expr.right.type === "MemberExpression") {
            targetName = this.ctx.extractMemberChainStr(expr.right);
          }
        }
        if (targetName.length > 0) {
          let targetCls = this.ctx.classRegistry.get(targetName);
          if (targetCls === null && this.ctx.currentNamespacePrefix.length > 0) {
            targetCls = this.ctx.classRegistry.get(this.ctx.currentNamespacePrefix + "_" + targetName);
          }
          if (targetCls !== null && left.type === "!llvm.ptr") {
            let nullPtr = this.builder.nextSSA();
            this.builder.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
            let isNonNull = this.builder.nextSSA();
            this.builder.emit(isNonNull + ' = llvm.icmp "ne" ' + left.ssa + ", " + nullPtr + " : !llvm.ptr");
            let resSlot = this.builder.allocateStack("i1");
            let falseC = this.builder.createConstant(0, "i1");
            this.builder.store(resSlot, falseC);
            this.builder.emit("scf.if " + isNonNull + " {");
            let tId = this.builder.nextSSA();
            this.builder.emit("  " + tId + " = llvm.load " + left.ssa + " : !llvm.ptr -> i32");
            let cMatch = this.builder.createConstant(0, "i1");
            let accSSA: string = cMatch.ssa;
            let curr = this.ctx.classRegistry.head;
            while (curr !== null) {
              let matches: boolean = curr.name === targetCls.name;
              if (!matches) {
                let p = curr;
                let g: number = 0;
                while (p !== null && p.superClass.length > 0 && g < 32) {
                  if (p.superClass === targetCls.name) {
                    matches = true;
                    break;
                  }
                  p = this.ctx.classRegistry.get(p.superClass);
                  g = g + 1;
                }
              }
              if (matches) {
                let cid = this.builder.createConstant(curr.typeId, "i32");
                let eq = this.builder.nextSSA();
                this.builder.emit("  " + eq + " = arith.cmpi eq, " + tId + ", " + cid.ssa + " : i32");
                let orSSA = this.builder.nextSSA();
                this.builder.emit("  " + orSSA + " = arith.ori " + accSSA + ", " + eq + " : i1");
                accSSA = orSSA;
              }
              curr = curr.next;
            }
            this.builder.emit("  llvm.store " + accSSA + ", " + resSlot.ptr + " : i1, !llvm.ptr");
            this.builder.emit("  scf.yield");
            this.builder.emit("}");
            return this.builder.load(resSlot, "i1");
          }
        }
        return this.builder.createConstant(0, "i1");
      }

      if (op === "+") {
        if (left.isString || right.isString) {
          return this.builder.createStringConcat(left, right);
        }
        if (left.isUnion && left.type === "!llvm.ptr") {
          let uNumL = this.builder.nextSSA();
          this.builder.emit(uNumL + " = func.call @rts_union_get_number(" + left.ssa + ") : (!llvm.ptr) -> f64");
          left = new SSAValue(uNumL, "f64");
        }
        if (right.isUnion && right.type === "!llvm.ptr") {
          let uNumR = this.builder.nextSSA();
          this.builder.emit(uNumR + " = func.call @rts_union_get_number(" + right.ssa + ") : (!llvm.ptr) -> f64");
          right = new SSAValue(uNumR, "f64");
        }
        if (left.type === "i8" || left.type === "i16" || right.type === "i8" || right.type === "i16") {
          let l32 = this.builder.coerceType(left, "i32");
          let r32 = this.builder.coerceType(right, "i32");
          return this.builder.createArithmetic(op, l32, r32);
        }
        return this.builder.createArithmetic(op, left, right);
      }
      if (op === "==" || op === "===" || op === "!=" || op === "!==" || op === "<" || op === "<=" || op === ">" || op === ">=") {
        return this.builder.createComparison(op, left, right);
      }
      // Tagged Union payload unboxing (ör. typeof x === "number" sonrası x * 2.0)
      if (left.isUnion && left.type === "!llvm.ptr") {
        let uNumL = this.builder.nextSSA();
        this.builder.emit(uNumL + " = func.call @rts_union_get_number(" + left.ssa + ") : (!llvm.ptr) -> f64");
        left = new SSAValue(uNumL, "f64");
      }
      if (right.isUnion && right.type === "!llvm.ptr") {
        let uNumR = this.builder.nextSSA();
        this.builder.emit(uNumR + " = func.call @rts_union_get_number(" + right.ssa + ") : (!llvm.ptr) -> f64");
        right = new SSAValue(uNumR, "f64");
      }
      if (op === "&" || op === "|" || op === "^" || op === "<<" || op === ">>" || op === ">>>") {
        let lInt = this.builder.coerceType(left, "i64");
        let rInt = this.builder.coerceType(right, "i64");
        return this.builder.createArithmetic(op, lInt, rInt);
      }
      if (op === "-" || op === "*") {
        if (left.type === "i8" || left.type === "i16" || right.type === "i8" || right.type === "i16") {
          let l32 = this.builder.coerceType(left, "i32");
          let r32 = this.builder.coerceType(right, "i32");
          return this.builder.createArithmetic(op, l32, r32);
        }
      }
      return this.builder.createArithmetic(op, left, right);
    }

    if (t === "UnaryExpression") {
      let op: string = expr.operator;
      let arg = this.lowerExpression(expr.argument);
      if (op === "void") {
        let nullSSA = this.builder.nextSSA();
        this.builder.emit(nullSSA + " = llvm.mlir.zero : !llvm.ptr");
        return new SSAValue(nullSSA, "!llvm.ptr");
      }
      if (op === "~") {
        let vInt = this.builder.coerceType(arg, "i64");
        return this.builder.createBitwiseNot(vInt);
      }
      if (op === "+") {
        if (arg.type !== "f64" && arg.type !== "f32" && arg.type !== "i64" && arg.type !== "i32") {
          return this.builder.coerceType(arg, "f64");
        }
        return arg;
      }
      if (op === "-") {
        if (arg.isVector || strContainsUtil(arg.type, "vector<")) {
          let isFloat: boolean = strContainsUtil(arg.type, "f32") || strContainsUtil(arg.type, "f64");
          let ssa = this.builder.nextSSA();
          let argSSA = arg.ssa.length > 0 ? arg.ssa : arg.ptr;
          if (isFloat) {
            this.builder.emit(ssa + " = arith.negf " + argSSA + " : " + arg.type);
          } else {
            let zeroVec = this.builder.createConstant(0, arg.type);
            this.builder.emit(ssa + " = arith.subi " + zeroVec.ssa + ", " + argSSA + " : " + arg.type);
          }
          let res = new SSAValue(ssa, arg.type);
          res.isVector = true;
          return res;
        }
        if (arg.type === "f64" || arg.type === "f32") {
          let zero = this.builder.createConstant(0.0, arg.type);
          return this.builder.createArithmetic("-", zero, arg);
        }
        let zero = this.builder.createConstant(0, arg.type === "i32" ? "i32" : "i64");
        return this.builder.createArithmetic("-", zero, arg);
      }
      if (op === "!") {
        if (arg.type === "!llvm.ptr") {
          let nullPtr = this.builder.nextSSA();
          this.builder.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
          let cmpSSA = this.builder.nextSSA();
          this.builder.emit(cmpSSA + ' = llvm.icmp "eq" ' + arg.ssa + ", " + nullPtr + " : !llvm.ptr");
          return new SSAValue(cmpSSA, "i1");
        }
        let cond = this.builder.coerceType(arg, "i1");
        let c1 = this.builder.createConstant(1, "i1");
        let ssa = this.builder.nextSSA();
        this.builder.emit(ssa + " = arith.xori " + cond.ssa + ", " + c1.ssa + " : i1");
        return new SSAValue(ssa, "i1");
      }
      if (op === "typeof") {
        if (arg.isUnion) {
          let uSSA = this.builder.nextSSA();
          this.builder.emit(uSSA + " = func.call @rts_union_typeof(" + arg.ssa + ") : (!llvm.ptr) -> !llvm.ptr");
          let uRes = new SSAValue(uSSA, "!llvm.ptr");
          uRes.isString = true;
          return uRes;
        }
        let typeName: string = "object";
        if (arg.isString) typeName = "string";
        else if (arg.type === "i64" || arg.type === "f64" || arg.type === "i32" || arg.type === "f32") typeName = "number";
        else if (arg.type === "i1") typeName = "boolean";
        return this.builder.createStringConstant(typeName);
      }
      return arg;
    }

    if (t === "UpdateExpression") {
      let isInc: boolean = expr.operator === "++";
      let arg = expr.argument;
      if (arg !== null && arg.type === "Identifier") {
        let sym = this.symbolTable.get(arg.name);
        if (sym !== null) {
          let oldVal = this.builder.load(new SSAValue(sym.ptr, "!llvm.ptr"), sym.type);
          let one = this.builder.createConstant(1, sym.type);
          let newVal = this.builder.createArithmetic(isInc ? "+" : "-", oldVal, one);
          this.builder.store(new SSAValue(sym.ptr, "!llvm.ptr"), newVal);
          return expr.prefix ? newVal : oldVal;
        }
        let g = this.ctx.currentNamespacePrefix.length > 0
          ? this.ctx.globals.get(this.ctx.currentNamespacePrefix + "_" + arg.name)
          : null;
        if (g === null) {
          g = this.ctx.globals.get(arg.name);
        }
        if (g !== null) {
          let addr = this.builder.nextSSA();
          this.builder.emit(addr + " = llvm.mlir.addressof " + g.globalSym + " : !llvm.ptr");
          let oldVal = this.builder.load(new SSAValue(addr, "!llvm.ptr"), g.type);
          let one = this.builder.createConstant(1, g.type);
          let newVal = this.builder.createArithmetic(isInc ? "+" : "-", oldVal, one);
          this.builder.store(new SSAValue(addr, "!llvm.ptr"), newVal);
          return expr.prefix ? newVal : oldVal;
        }
      } else if (arg !== null && arg.type === "MemberExpression") {
        let candidate = this.ctx.extractMemberChainStr(arg);
        if (candidate.length > 0 && strContainsUtil(candidate, "_")) {
          let g = this.ctx.globals.get(candidate);
          if (g === null && this.ctx.currentNamespacePrefix.length > 0) {
            g = this.ctx.globals.get(this.ctx.currentNamespacePrefix + "_" + candidate);
          }
          if (g !== null) {
            let addr = this.builder.nextSSA();
            this.builder.emit(addr + " = llvm.mlir.addressof " + g.globalSym + " : !llvm.ptr");
            let oldVal = this.builder.load(new SSAValue(addr, "!llvm.ptr"), g.type);
            let one = this.builder.createConstant(1, g.type);
            let newVal = this.builder.createArithmetic(isInc ? "+" : "-", oldVal, one);
            this.builder.store(new SSAValue(addr, "!llvm.ptr"), newVal);
            return expr.prefix ? newVal : oldVal;
          }
        }
        let base = this.lowerExpression(arg.object);
        if (arg.computed) {
          let idxVal = this.lowerExpression(arg.property);
          let idxI64 = this.builder.coerceType(idxVal, "i64");
          let c1 = this.builder.createConstant(1, "i64");
          let realIdx = this.builder.createArithmetic("+", idxI64, c1);
          let elemType: string = "f64";
          let elemPtr = this.builder.nextSSA();
          this.builder.emit(elemPtr + " = llvm.getelementptr " + base.ssa + "[" + realIdx.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, " + elemType);
          let oldVal = this.builder.load(new SSAValue(elemPtr, "!llvm.ptr"), elemType);
          let one = this.builder.createConstant(1.0, elemType);
          let newVal = this.builder.createArithmetic(isInc ? "+" : "-", oldVal, one);
          this.builder.store(new SSAValue(elemPtr, "!llvm.ptr"), newVal);
          return expr.prefix ? newVal : oldVal;
        } else {
          let propName: string = arg.property !== null ? arg.property.name : "";
          let clsName: string = base.structName;
          if (clsName.length === 0 && arg.object !== null && arg.object.type === "ThisExpression") {
            clsName = this.ctx.currentClassName;
          }
          let classInfo: ClassInfo = null;
          let field: ClassField = null;
          if (clsName.length > 0) {
            classInfo = this.ctx.classRegistry.get(clsName);
            if (classInfo !== null) field = classInfo.getField(propName);
          }
          if (field === null) {
            classInfo = this.ctx.classRegistry.findClassForField(propName);
            if (classInfo !== null) field = classInfo.getField(propName);
          }
          if (field !== null && classInfo !== null) {
            let fieldPtr = this.builder.nextSSA();
            let fIdx: i64 = field.index as i64;
            this.builder.emit(fieldPtr + " = llvm.getelementptr " + base.ssa + "[0, " + fIdx + "] : (!llvm.ptr) -> !llvm.ptr, " + classInfo.mlirType);
            let oldVal = this.builder.load(new SSAValue(fieldPtr, "!llvm.ptr"), field.type);
            let one = this.builder.createConstant(1, field.type);
            let newVal = this.builder.createArithmetic(isInc ? "+" : "-", oldVal, one);
            this.builder.store(new SSAValue(fieldPtr, "!llvm.ptr"), newVal);
            return expr.prefix ? newVal : oldVal;
          }
        }
      }
      return this.builder.createConstant(0, "i32");
    }

    // Gerçek kısa-devre CFG ConditionalExpression (? :)
    if (t === "ConditionalExpression") {
      let testVal = this.lowerExpression(expr.test);
      let testCond = this.builder.ensureConditionI1(testVal);

      let thenLbl = this.builder.nextBlock("cond_then");
      let elseLbl = this.builder.nextBlock("cond_else");
      let doneLbl = this.builder.nextBlock("cond_done");

      // Tip belirleme için basit öncelik (yalnızca ortak slot için)
      let resSlot: SSAValue = null;
      let thenRes: SSAValue = null;
      let elseRes: SSAValue = null;

      // Güvenli tip kestirimi: AST türüne bakmadan yan etkisiz tek yol yerine önce slot tipini belirlemek gerekir
      let slotType: string = "!llvm.ptr";
      if (expr.consequent !== null && (expr.consequent.isLiteralNumber || expr.alternate !== null && expr.alternate.isLiteralNumber)) {
        if ((expr.consequent.isLiteralString || (expr.alternate !== null && expr.alternate.isLiteralString))) {
          slotType = "!llvm.ptr";
        } else {
          slotType = "f64";
        }
      } else if (expr.consequent !== null && expr.consequent.isLiteralBoolean) {
        slotType = "i1";
      }
      resSlot = this.builder.allocateStack(slotType);

      this.builder.emit("cf.cond_br " + testCond.ssa + ", " + thenLbl + ", " + elseLbl);

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(thenLbl);
      thenRes = this.lowerExpression(expr.consequent);
      let coercedT = this.builder.coerceType(thenRes, slotType);
      this.builder.store(resSlot, coercedT);
      if (!this.builder.hasTerminated) this.builder.emit("cf.br " + doneLbl);

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(elseLbl);
      elseRes = this.lowerExpression(expr.alternate);
      let coercedE = this.builder.coerceType(elseRes, slotType);
      this.builder.store(resSlot, coercedE);
      if (!this.builder.hasTerminated) this.builder.emit("cf.br " + doneLbl);

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(doneLbl);
      let out = this.builder.load(resSlot, slotType);
      if (thenRes !== null && thenRes.structName.length > 0) out.structName = thenRes.structName;
      else if (elseRes !== null && elseRes.structName.length > 0) out.structName = elseRes.structName;
      out.isString = (thenRes !== null && thenRes.isString) || (elseRes !== null && elseRes.isString);
      out.isArray = (thenRes !== null && thenRes.isArray) || (elseRes !== null && elseRes.isArray);
      out.isUnion = (thenRes !== null && thenRes.isUnion) || (elseRes !== null && elseRes.isUnion);
      return out;
    }

    if (t === "AssignmentExpression") {
      let isCompound: boolean = expr.operator !== "=";
      let rawOp: string = expr.operator;
      let op: string = isCompound ? rawOp.slice(0, rawOp.length - 1) : "=";
      let right = this.lowerExpression(expr.right);

      if (expr.left !== null) {
        if (expr.left.type === "Identifier") {
          let sym = this.symbolTable.get(expr.left.name);
          if (sym !== null) {
            if (isCompound) {
              let curVal = this.builder.load(new SSAValue(sym.ptr, "!llvm.ptr"), sym.type);
              if (sym.isString) curVal.isString = true;
              if (op === "+" && (curVal.isString || right.isString)) {
                right = this.builder.createStringConcat(curVal, right);
                sym.isString = true;
              } else if (op === "&" || op === "|" || op === "^" || op === "<<" || op === ">>" || op === ">>>") {
                let lInt = this.builder.coerceType(curVal, "i64");
                let rInt = this.builder.coerceType(right, "i64");
                right = this.builder.coerceType(this.builder.createArithmetic(op, lInt, rInt), sym.type);
              } else {
                right = this.builder.coerceType(this.builder.createArithmetic(op, curVal, right), sym.type);
              }
            } else {
              if (sym.isUnion && !right.isUnion) {
                right = this.ctx.typeLowerer.boxIntoUnion(this.builder, right);
              }
              right = this.builder.coerceType(right, sym.type);
            }
            this.builder.store(new SSAValue(sym.ptr, "!llvm.ptr"), right);
            if (right.isString) sym.isString = true;
            return right;
          }

          let g = this.ctx.currentNamespacePrefix.length > 0
            ? this.ctx.globals.get(this.ctx.currentNamespacePrefix + "_" + expr.left.name)
            : null;
          if (g === null) {
            g = this.ctx.globals.get(expr.left.name);
          }
          if (g !== null) {
            let addr = this.builder.nextSSA();
            this.builder.emit(addr + " = llvm.mlir.addressof " + g.globalSym + " : !llvm.ptr");
            if (isCompound) {
              let curVal = this.builder.load(new SSAValue(addr, "!llvm.ptr"), g.type);
              if (g.isString) curVal.isString = true;
              if (op === "+" && (curVal.isString || right.isString)) {
                right = this.builder.createStringConcat(curVal, right);
                g.isString = true;
              } else if (op === "&" || op === "|" || op === "^" || op === "<<" || op === ">>" || op === ">>>") {
                let lInt = this.builder.coerceType(curVal, "i64");
                let rInt = this.builder.coerceType(right, "i64");
                right = this.builder.coerceType(this.builder.createArithmetic(op, lInt, rInt), g.type);
              } else {
                right = this.builder.coerceType(this.builder.createArithmetic(op, curVal, right), g.type);
              }
            } else {
              if (g.isUnion && !right.isUnion) {
                right = this.ctx.typeLowerer.boxIntoUnion(this.builder, right);
              }
              right = this.builder.coerceType(right, g.type);
            }
            this.builder.store(new SSAValue(addr, "!llvm.ptr"), right);
            if (right.isString) g.isString = true;
            return right;
          }
        } else if (expr.left.type === "MemberExpression") {
          let candidate = this.ctx.extractMemberChainStr(expr.left);
          if (candidate.length > 0 && strContainsUtil(candidate, "_")) {
            let g = this.ctx.globals.get(candidate);
            if (g === null && this.ctx.currentNamespacePrefix.length > 0) {
              g = this.ctx.globals.get(this.ctx.currentNamespacePrefix + "_" + candidate);
            }
            if (g !== null) {
              let addr = this.builder.nextSSA();
              this.builder.emit(addr + " = llvm.mlir.addressof " + g.globalSym + " : !llvm.ptr");
              if (isCompound) {
                let curVal = this.builder.load(new SSAValue(addr, "!llvm.ptr"), g.type);
                if (g.isString) curVal.isString = true;
                if (op === "+" && (curVal.isString || right.isString)) {
                  right = this.builder.createStringConcat(curVal, right);
                  g.isString = true;
                } else {
                  right = this.builder.coerceType(this.builder.createArithmetic(op, curVal, right), g.type);
                }
              } else {
                right = this.builder.coerceType(right, g.type);
              }
              this.builder.store(new SSAValue(addr, "!llvm.ptr"), right);
              if (right.isString) g.isString = true;
              return right;
            }
          }

          let base = this.lowerExpression(expr.left.object);
          let prop = expr.left.property;

          if (expr.left.computed) {
            if (base.isVector || strContainsUtil(base.type, "vector<")) {
              let idxVal = this.lowerExpression(prop);
              let idxI32 = this.builder.coerceType(idxVal, "i32");
              let idxSSA = this.builder.nextSSA();
              this.builder.emit(idxSSA + " = arith.index_cast " + idxI32.ssa + " : i32 to index");
              let elemType: string = "f32";
              if (strContainsUtil(base.type, "f64")) elemType = "f64";
              else if (strContainsUtil(base.type, "i32")) elemType = "i32";
              else if (strContainsUtil(base.type, "i64")) elemType = "i64";
              right = this.builder.coerceType(right, elemType);
              let newVecSSA = this.builder.nextSSA();
              this.builder.emit(newVecSSA + " = vector.insert " + right.ssa + ", " + base.ssa + "[" + idxSSA + "] : " + elemType + " into " + base.type);
              let newVec = new SSAValue(newVecSSA, base.type);
              newVec.isVector = true;
              if (expr.left.object !== null && expr.left.object.type === "Identifier") {
                let sym = this.symbolTable.get(expr.left.object.name);
                if (sym !== null) this.builder.store(new SSAValue(sym.ptr, "!llvm.ptr"), newVec);
              }
              return newVec;
            }
            let elemType: string = base.isString ? "!llvm.ptr" : "f64";
            let idxVal = this.lowerExpression(prop);
            let idxI64 = this.builder.coerceType(idxVal, "i64");
            let c1 = this.builder.createConstant(1, "i64");
            let realIdx = this.builder.createArithmetic("+", idxI64, c1);
            let elemPtr = this.builder.nextSSA();
            this.builder.emit(elemPtr + " = llvm.getelementptr " + base.ssa + "[" + realIdx.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, " + elemType);
            right = this.builder.coerceType(right, elemType);
            this.builder.store(new SSAValue(elemPtr, "!llvm.ptr"), right);
            return right;
          } else {
            let propName: string = prop !== null ? prop.name : "";
            let clsName: string = base.structName;
            if (clsName.length === 0 && expr.left.object !== null && expr.left.object.type === "ThisExpression") {
              clsName = this.ctx.currentClassName;
            }
            let classInfo: ClassInfo = null;
            let field: ClassField = null;
            if (clsName.length > 0) {
              classInfo = this.ctx.classRegistry.get(clsName);
              if (classInfo !== null) field = classInfo.getField(propName);
            }
            if (field === null) {
              classInfo = this.ctx.classRegistry.findClassForField(propName);
              if (classInfo !== null) field = classInfo.getField(propName);
            }
            if (field !== null && classInfo !== null) {
              let fieldPtr = this.builder.nextSSA();
              let fIdx: i64 = field.index as i64;
              this.builder.emit(fieldPtr + " = llvm.getelementptr " + base.ssa + "[0, " + fIdx + "] : (!llvm.ptr) -> !llvm.ptr, " + classInfo.mlirType);
              if (isCompound) {
                let curVal = this.builder.load(new SSAValue(fieldPtr, "!llvm.ptr"), field.type);
                if (field.isString) curVal.isString = true;
                if (op === "+" && (curVal.isString || right.isString)) {
                  right = this.builder.createStringConcat(curVal, right);
                } else {
                  right = this.builder.coerceType(this.builder.createArithmetic(op, curVal, right), field.type);
                }
              } else {
                right = this.builder.coerceType(right, field.type);
              }
              this.builder.store(new SSAValue(fieldPtr, "!llvm.ptr"), right);
              return right;
            }
          }
        }
      }
      return right;
    }

    if (t === "ArrayExpression") {
      let count: number = 0;
      let cNode = expr.firstChild;
      let hasStringElem: boolean = false;
      while (cNode !== null) {
        if (cNode.isLiteralString) hasStringElem = true;
        count = count + 1;
        cNode = cNode.next;
      }

      let elemType: string = hasStringElem ? "!llvm.ptr" : "f64";
      let byteSize: number = 8 + count * 8;
      if (byteSize < 16) byteSize = 16;
      let allocVal = this.builder.allocateHeap(byteSize);
      let lenConst = this.builder.createConstant(count, "i64");
      this.builder.emit("llvm.store " + lenConst.ssa + ", " + allocVal.ptr + " : i64, !llvm.ptr");

      let idx: number = 0;
      let aNode = expr.firstChild;
      while (aNode !== null) {
        let aVal = this.lowerExpression(aNode);
        aVal = this.builder.coerceType(aVal, elemType);
        let idxConst = this.builder.createConstant(idx + 1, "i64");
        let elemPtr = this.builder.nextSSA();
        this.builder.emit(elemPtr + " = llvm.getelementptr " + allocVal.ptr + "[" + idxConst.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, " + elemType);
        this.builder.store(new SSAValue(elemPtr, "!llvm.ptr"), aVal);
        idx = idx + 1;
        aNode = aNode.next;
      }
      allocVal.isArray = true;
      allocVal.isString = hasStringElem;
      return allocVal;
    }

    if (t === "SpreadElement") {
      let inner = expr.argument !== null ? expr.argument : expr.firstChild;
      return this.lowerExpression(inner);
    }

    if (t === "ObjectExpression") {
      return this.lowerObjectExpression(expr, "");
    }

    if (t === "NewExpression") {
      let className: string = "";
      if (expr.callee !== null) {
        if (expr.callee.type === "Identifier") {
          className = expr.callee.name;
        } else if (expr.callee.type === "MemberExpression") {
          let chainStr = this.ctx.extractMemberChainStr(expr.callee);
          if (chainStr.length > 0) className = chainStr;
        }
      }
      return this.ctx.lowerNew(expr, className);
    }

    if (t === "CallExpression") {
      return this.ctx.lowerCallExpression(expr);
    }

    return this.builder.createConstant(0, "i32");
  }

  lowerObjectExpression(expr: ASTNode, targetStructName: string): SSAValue {
    let clsInfo: ClassInfo = null;
    if (targetStructName.length > 0) {
      clsInfo = this.ctx.classRegistry.get(targetStructName);
    }
    let props = expr.get("properties");
    if (clsInfo !== null) {
      let byteSize: number = clsInfo.estimateByteSize();
      let slot = this.builder.allocateHeap(byteSize);
      let tid = this.builder.createConstant(clsInfo.typeId, "i32");
      this.builder.store(slot, tid);
      if (props !== null) {
        let count: number = props.size();
        for (let i: number = 0; i < count; i++) {
          let prop = props.at(i);
          if (prop === null) continue;
          let keyNode = prop.get("key");
          let valNode = prop.get("value");
          let keyName: string = keyNode !== null ? keyNode.getString("name") : "";
          if (keyName.length === 0 || valNode === null) continue;
          let f = clsInfo.getField(keyName);
          if (f !== null && clsInfo !== null) {
            let v: SSAValue = null;
            if (f.type === "!llvm.struct<(!llvm.ptr, !llvm.ptr)>") {
              v = this.lowerExpression(valNode);
            } else if (valNode.type === "Identifier" && this.ctx.funcRegistry.get(valNode.name) !== null && this.symbolTable.get(valNode.name) === null) {
              // Fonksiyon işaretçisi referansı: func.constant -> unrealized_conversion_cast !llvm.ptr
              let fsig = this.ctx.funcRegistry.get(valNode.name);
              let pTypes: string = "";
              for (let pi: number = 0; pi < fsig.paramCount; pi++) {
                if (pi > 0) pTypes = pTypes + ", ";
                pTypes = pTypes + fsig.getParam(pi);
              }
              let rSig: string = fsig.retType === "none" ? "()" : fsig.retType;
              let fnType: string = "(" + pTypes + ") -> " + rSig;
              let fnConst = this.builder.nextSSA();
              this.builder.emit(fnConst + " = func.constant @" + valNode.name + " : " + fnType);
              let fnPtr = this.builder.nextSSA();
              this.builder.emit(fnPtr + " = builtin.unrealized_conversion_cast " + fnConst + " : " + fnType + " to !llvm.ptr");
              v = new SSAValue(fnPtr, "!llvm.ptr");
            } else {
              v = this.lowerExpression(valNode);
            }
            v = this.builder.coerceType(v, f.type);
            let fPtr = this.builder.nextSSA();
            let fIdx: i64 = f.index as i64;
            this.builder.emit(fPtr + " = llvm.getelementptr " + slot.ptr + "[0, " + fIdx + "] : (!llvm.ptr) -> !llvm.ptr, " + clsInfo.mlirType);
            this.builder.store(new SSAValue(fPtr, "!llvm.ptr"), v);
          }
        }
      }
      slot.structName = targetStructName;
      return slot;
    }

    // Fallback: bilinmeyen object literal için sıralı alan düzeninde heap tahsis et
    let count: number = props !== null ? props.size() : 0;
    let byteSize: number = 8 + count * 8;
    if (byteSize < 16) byteSize = 16;
    let slot = this.builder.allocateHeap(byteSize);
    if (props !== null) {
      for (let i: number = 0; i < count; i++) {
        let prop = props.at(i);
        if (prop === null) continue;
        let valNode = prop.get("value");
        if (valNode !== null) {
          let v = this.lowerExpression(valNode);
          let vPtr = this.builder.nextSSA();
          let offC = this.builder.createConstant(i + 1, "i64");
          this.builder.emit(vPtr + " = llvm.getelementptr " + slot.ptr + "[" + offC.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, " + v.type);
          this.builder.store(new SSAValue(vPtr, "!llvm.ptr"), v);
        }
      }
    }
    return slot;
  }
}
