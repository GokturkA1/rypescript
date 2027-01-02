// stage1/src/ir/MLIRBuilder.ts
// Entry-block alloca hoisting, bilimsel gösterim float, shift maskeleme ve güvenli fptosi destekli MLIR üretici.

import { StringBuilder } from "../../std/stringbuilder.ts";
import { TargetInfo } from "../engine/TargetManager.ts";
import { RuntimeEmitters } from "../runtime/RuntimeEmitters.ts";

export class SSAValue {
  ssa: string;
  type: string;
  ptr: string;
  isRef: boolean;
  isString: boolean;
  isArray: boolean;
  structName: string;
  resultValueStruct: string;
  isArena: boolean;
  isPool: boolean;
  isFixedBuffer: boolean;
  isChannel: boolean;
  isVector: boolean;
  isThread: boolean;
  isHeap: boolean;
  isMap: boolean;
  isUnion: boolean;
  isBorrowed: boolean;
  isUnsigned: boolean;

  constructor(ssa: string, type: string) {
    this.ssa = ssa;
    this.type = type;
    this.ptr = ssa;
    this.isRef = false;
    this.isString = false;
    this.isArray = false;
    this.structName = "";
    this.resultValueStruct = "";
    this.isArena = false;
    this.isPool = false;
    this.isFixedBuffer = false;
    this.isChannel = false;
    this.isVector = false;
    this.isThread = false;
    this.isHeap = false;
    this.isMap = false;
    this.isUnion = false;
    this.isBorrowed = false;
    this.isUnsigned = false;
  }
}

export class GlobalStringNode {
  sym: string;
  text: string;
  next: GlobalStringNode;

  constructor(sym: string, text: string) {
    this.sym = sym;
    this.text = text;
    this.next = null;
  }
}

export class GlobalVarNode {
  sym: string;
  type: string;
  initVal: i32;
  next: GlobalVarNode;

  constructor(sym: string, type: string, initVal?: i32) {
    this.sym = sym;
    this.type = type;
    this.initVal = initVal ? initVal : 0;
    this.next = null;
  }
}

function strEqBuilder(a: string, b: string): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  let len: number = a.length;
  if (len !== b.length) return false;
  let i: number = 0;
  while (i < len) {
    if (a.charCodeAt(i) !== b.charCodeAt(i)) return false;
    i = i + 1;
  }
  return true;
}

function strContains(str: string, substr: string): boolean {
  if (str === null || substr === null) return false;
  let sLen: number = str.length;
  let subLen: number = substr.length;
  if (subLen === 0) return true;
  if (sLen < subLen) return false;
  for (let i: number = 0; i <= sLen - subLen; i++) {
    let match: boolean = true;
    for (let j: number = 0; j < subLen; j++) {
      if (str.charCodeAt(i + j) !== substr.charCodeAt(j)) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

function formatF64Hex(val: number): string {
  let buf: pointer = malloc(8);
  if (buf === null) return "0.0";
  ptr_write_f64(buf, 0, val);
  let hexDigits: string = "0123456789ABCDEF";
  let sb = new StringBuilder(32);
  sb.append("0x");
  for (let i: i32 = 7; i >= 0; i = i - 1) {
    let b: i32 = ptr_read_u8(buf, i) as i32;
    let hi: i32 = (b >> 4) & 15;
    let lo: i32 = b & 15;
    sb.appendChar(hexDigits.charCodeAt(hi));
    sb.appendChar(hexDigits.charCodeAt(lo));
  }
  free(buf);
  return sb.toString();
}

function formatFloatStr(val: number): string {
  let s: string = "" + val;
  let len: number = s.length;
  let hasDot: boolean = false;
  let eIdx: number = -1;
  for (let i: number = 0; i < len; i++) {
    let ch: number = s.charCodeAt(i);
    if (ch === 46) hasDot = true; // '.'
    if ((ch === 101 || ch === 69) && eIdx === -1) eIdx = i; // 'e' or 'E'
  }
  if (hasDot) return s;
  if (eIdx !== -1) {
    return s.slice(0, eIdx) + ".0" + s.slice(eIdx, len);
  }
  return s + ".0";
}

function startsWithAt(s: string, pos: number, prefix: string): boolean {
  let pLen: number = prefix.length;
  if (pos + pLen > s.length) return false;
  for (let i: number = 0; i < pLen; i++) {
    if (s.charCodeAt(pos + i) !== prefix.charCodeAt(i)) return false;
  }
  return true;
}

function getIntBitWidth(t: string): number {
  if (t === "i64") return 64;
  if (t === "i32") return 32;
  if (t === "i16") return 16;
  if (t === "i8") return 8;
  if (t === "i1") return 1;
  return 0;
}

export class MLIRBuilder {
  targetInfo: TargetInfo;
  ssaCount: i32;
  strCount: i32;
  indent: i32;
  sb: StringBuilder;
  funcAllocaSb: StringBuilder;
  funcBodySb: StringBuilder;
  funcHeaderLine: string;
  inFunction: boolean;
  hasTerminated: boolean;

  globalStringsHead: GlobalStringNode;
  globalStringsTail: GlobalStringNode;
  globalVarsHead: GlobalVarNode;
  globalVarsTail: GlobalVarNode;
  debugEnabled: boolean;
  locFile: string;
  locLine: i32;
  locCol: i32;
  funcLocFile: string;
  funcLocLine: i32;
  funcLocCol: i32;

  constructor(targetInfo: TargetInfo) {
    this.targetInfo = targetInfo;
    this.ssaCount = 0;
    this.strCount = 0;
    this.indent = 2;
    this.sb = new StringBuilder(16384);
    this.funcAllocaSb = null;
    this.funcBodySb = null;
    this.funcHeaderLine = "";
    this.inFunction = false;
    this.hasTerminated = false;
    this.globalStringsHead = null;
    this.globalStringsTail = null;
    this.globalVarsHead = null;
    this.globalVarsTail = null;
    this.debugEnabled = false;
    this.locFile = "";
    this.locLine = 0;
    this.locCol = 0;
    this.funcLocFile = "";
    this.funcLocLine = 0;
    this.funcLocCol = 0;
  }

  setDebugLoc(file: string, line: i32, col: i32): void {
    if (!this.debugEnabled) return;
    this.locFile = file;
    this.locLine = line;
    this.locCol = col > 0 ? col : 1;
  }

  saveFuncDebugLoc(): void {
    if (!this.debugEnabled) return;
    this.funcLocFile = this.locFile;
    this.funcLocLine = this.locLine;
    this.funcLocCol = this.locCol;
  }

  formatLoc(file: string, line: i32, col: i32): string {
    if (!this.debugEnabled || file.length === 0 || line <= 0) return "";
    let esc: string = this.escapeMlirLocPath(file);
    let l: i64 = line as i64;
    let c: i64 = (col > 0 ? col : 1) as i64;
    return ' loc("' + esc + '":' + l + ":" + c + ")";
  }

  shouldAttachLoc(line: string): boolean {
    if (!this.debugEnabled || !this.inFunction) return false;
    let len: number = line.length;
    if (len === 0) return false;
    let i: number = 0;
    while (i < len && line.charCodeAt(i) === 32) i = i + 1;
    if (i >= len) return false;
    let c0: number = line.charCodeAt(i);
    if (c0 === 94 || c0 === 125 || c0 === 47) return false; // '^', '}', '/'
    let lastCh: number = line.charCodeAt(len - 1);
    if (lastCh === 123 || lastCh === 58) return false; // '{', ':'
    if (startsWithAt(line, i, "func.func") || startsWithAt(line, i, "llvm.func") || startsWithAt(line, i, "llvm.mlir.global")) {
      return false;
    }
    return true;
  }

  registerGlobal(sym: string, type: string, initVal?: i32): void {
    let curr = this.globalVarsHead;
    while (curr !== null) {
      if (strEqBuilder(curr.sym, sym)) return;
      curr = curr.next;
    }
    let node = new GlobalVarNode(sym, type, initVal);
    if (this.globalVarsHead === null) {
      this.globalVarsHead = node;
      this.globalVarsTail = node;
    } else {
      this.globalVarsTail.next = node;
      this.globalVarsTail = node;
    }
  }

  updateGlobalType(sym: string, type: string): void {
    let curr = this.globalVarsHead;
    while (curr !== null) {
      if (strEqBuilder(curr.sym, sym)) {
        curr.type = type;
        return;
      }
      curr = curr.next;
    }
  }

  nextSSA(): string {
    let id: i64 = this.ssaCount as i64;
    let ssa: string = "%v" + id;
    this.ssaCount = this.ssaCount + 1;
    return ssa;
  }

  nextBlock(prefix: string): string {
    let id: i64 = this.ssaCount as i64;
    this.ssaCount = this.ssaCount + 1;
    return "^" + prefix + "_" + id;
  }

  beginFunction(headerLine: string): void {
    this.inFunction = true;
    this.funcHeaderLine = headerLine;
    this.saveFuncDebugLoc();
    this.funcAllocaSb = new StringBuilder(256);
    this.funcBodySb = new StringBuilder(1024);
    this.indent = this.indent + 2;
    this.hasTerminated = false;
  }

  endFunction(): void {
    this.indent = this.indent - 2;
    let pad: string = "";
    let i: number = 0;
    while (i < this.indent) {
      pad = pad + " ";
      i = i + 1;
    }
    this.sb.appendLine(pad + this.funcHeaderLine + " {");
    if (this.funcAllocaSb !== null && this.funcAllocaSb.length > 0) {
      this.sb.append(this.funcAllocaSb.toString());
    }
    if (this.funcBodySb !== null && this.funcBodySb.length > 0) {
      this.sb.append(this.funcBodySb.toString());
    }
    let fLoc: string = this.formatLoc(this.funcLocFile, this.funcLocLine, this.funcLocCol);
    this.sb.appendLine(pad + "}" + fLoc);
    this.sb.appendLine("");
    if (this.funcAllocaSb !== null) {
      this.funcAllocaSb.dispose();
      this.funcAllocaSb = null;
    }
    if (this.funcBodySb !== null) {
      this.funcBodySb.dispose();
      this.funcBodySb = null;
    }
    this.funcHeaderLine = "";
    this.funcLocFile = "";
    this.funcLocLine = 0;
    this.funcLocCol = 0;
    this.inFunction = false;
  }

  emit(line: string): void {
    let target = this.inFunction && this.funcBodySb !== null ? this.funcBodySb : this.sb;
    let i: number = 0;
    while (i < this.indent) {
      target.append(" ");
      i = i + 1;
    }
    if (this.shouldAttachLoc(line)) {
      let locStr: string = this.formatLoc(this.locFile, this.locLine, this.locCol);
      target.appendLine(line + locStr);
    } else {
      target.appendLine(line);
    }
  }

  emitRaw(line: string): void {
    let target = this.inFunction && this.funcBodySb !== null ? this.funcBodySb : this.sb;
    target.appendLine(line);
  }

  emitBlockLabel(label: string): void {
    let target = this.inFunction && this.funcBodySb !== null ? this.funcBodySb : this.sb;
    if (label.length > 0 && label.charCodeAt(0) === 94) { // '^'
      target.appendLine("  " + label + ":");
    } else {
      target.appendLine("  ^" + label + ":");
    }
  }

  getOrRegisterString(text: string): string {
    let curr = this.globalStringsHead;
    while (curr !== null) {
      if (strEqBuilder(curr.text, text)) {
        return curr.sym;
      }
      curr = curr.next;
    }
    let id: i64 = this.strCount as i64;
    let sym: string = "@str_" + id;
    this.strCount = this.strCount + 1;
    let node = new GlobalStringNode(sym, text);
    if (this.globalStringsHead === null) {
      this.globalStringsHead = node;
      this.globalStringsTail = node;
    } else {
      this.globalStringsTail.next = node;
      this.globalStringsTail = node;
    }
    return sym;
  }

  createConstant(val: number, type: string): SSAValue {
    let ssa: string = this.nextSSA();
    if (type === "!llvm.ptr") {
      this.emit(ssa + " = llvm.mlir.zero : !llvm.ptr");
      return new SSAValue(ssa, "!llvm.ptr");
    }
    if (type.length > 7 && type.charCodeAt(0) === 118 && type.charCodeAt(1) === 101 && type.charCodeAt(2) === 99) {
      let isFloat: boolean = strContains(type, "f32") || strContains(type, "f64");
      let denseVal: string = isFloat ? formatFloatStr(val) : ("" + (val as i64));
      this.emit(ssa + " = arith.constant dense<" + denseVal + "> : " + type);
      let vRes = new SSAValue(ssa, type);
      vRes.isVector = true;
      return vRes;
    }
    let formattedVal: string = "";
    if (type === "f64") {
      formattedVal = formatF64Hex(val);
    } else if (type === "f32") {
      formattedVal = formatFloatStr(val);
    } else if (type === "i1") {
      formattedVal = val !== 0 ? "1" : "0";
    } else {
      let intVal: i64 = val as i64;
      formattedVal = "" + intVal;
    }
    this.emit(ssa + " = arith.constant " + formattedVal + " : " + type);
    return new SSAValue(ssa, type);
  }

  createStringConstant(text: string): SSAValue {
    let sym: string = this.getOrRegisterString(text);
    let ssa: string = this.nextSSA();
    this.emit(ssa + " = llvm.mlir.addressof " + sym + " : !llvm.ptr");
    let res = new SSAValue(ssa, "!llvm.ptr");
    res.isString = true;
    return res;
  }

  convertToString(val: SSAValue): SSAValue {
    if (val === null) {
      return this.createStringConstant("");
    }
    if (val.isString) return val;
    if (val.isUnion) {
      let uSSA = val.ssa.length > 0 ? val.ssa : val.ptr;
      let resSSA = this.nextSSA();
      this.emit(resSSA + " = func.call @rts_union_to_string(" + uSSA + ") : (!llvm.ptr) -> !llvm.ptr");
      let uRes = new SSAValue(resSSA, "!llvm.ptr");
      uRes.isString = true;
      return uRes;
    }
    if (val.type === "!llvm.ptr") {
      let s = val.ssa.length > 0 ? val.ssa : val.ptr;
      let res = new SSAValue(s, "!llvm.ptr");
      res.isString = true;
      return res;
    }
    if (val.type === "i64" || val.type === "i32" || val.type === "i16" || val.type === "i8") {
      let intVal = val;
      if (val.type !== "i64") {
        intVal = this.coerceType(val, "i64");
      }
      let ssa = this.nextSSA();
      let srcSSA = intVal.ssa.length > 0 ? intVal.ssa : intVal.ptr;
      this.emit(ssa + " = func.call @rts_i64_to_str(" + srcSSA + ") : (i64) -> !llvm.ptr");
      let res = new SSAValue(ssa, "!llvm.ptr");
      res.isString = true;
      return res;
    }
    if (val.type === "f64" || val.type === "f32") {
      let floatVal = val;
      if (val.type === "f32") {
        let ssa = this.nextSSA();
        this.emit(ssa + " = arith.extf " + val.ssa + " : f32 to f64");
        floatVal = new SSAValue(ssa, "f64");
      }
      let ssa = this.nextSSA();
      let srcSSA = floatVal.ssa.length > 0 ? floatVal.ssa : floatVal.ptr;
      this.emit(ssa + " = func.call @rts_f64_to_str(" + srcSSA + ") : (f64) -> !llvm.ptr");
      let res = new SSAValue(ssa, "!llvm.ptr");
      res.isString = true;
      return res;
    }
    if (val.type === "i1") {
      let strT = this.getOrRegisterString("true");
      let strF = this.getOrRegisterString("false");
      let tPtr = this.nextSSA();
      let fPtr = this.nextSSA();
      this.emit(tPtr + " = llvm.mlir.addressof " + strT + " : !llvm.ptr");
      this.emit(fPtr + " = llvm.mlir.addressof " + strF + " : !llvm.ptr");
      let ssa = this.nextSSA();
      let condSSA = val.ssa.length > 0 ? val.ssa : val.ptr;
      this.emit(ssa + " = arith.select " + condSSA + ", " + tPtr + ", " + fPtr + " : !llvm.ptr");
      let res = new SSAValue(ssa, "!llvm.ptr");
      res.isString = true;
      return res;
    }
    if (val.type.length > 7 && val.type.charCodeAt(0) === 118 && val.type.charCodeAt(1) === 101 && val.type.charCodeAt(2) === 99) {
      let len: number = 4;
      let elemType: string = "f32";
      if (strContains(val.type, "<2x")) len = 2;
      else if (strContains(val.type, "<8x")) len = 8;
      if (strContains(val.type, "f64")) elemType = "f64";
      else if (strContains(val.type, "i32")) elemType = "i32";
      else if (strContains(val.type, "i64")) elemType = "i64";

      let cur = this.createStringConstant("[");
      let comma = this.createStringConstant(", ");
      for (let i: i32 = 0; i < (len as i32); i++) {
        if (i > 0) cur = this.createStringConcat(cur, comma);
        let idxSSA = this.nextSSA();
        this.emit(idxSSA + " = arith.constant " + i + " : index");
        let elemSSA = this.nextSSA();
        let srcV = val.ssa.length > 0 ? val.ssa : val.ptr;
        this.emit(elemSSA + " = vector.extract " + srcV + "[" + idxSSA + "] : " + elemType + " from " + val.type);
        let elemVal = new SSAValue(elemSSA, elemType);
        let elemStr = this.convertToString(elemVal);
        cur = this.createStringConcat(cur, elemStr);
      }
      let rb = this.createStringConstant("]");
      return this.createStringConcat(cur, rb);
    }
    return val;
  }

  createStringConcat(left: SSAValue, right: SSAValue): SSAValue {
    let l = this.convertToString(left);
    let r = this.convertToString(right);
    let ssa = this.nextSSA();
    let lSSA = l.ssa.length > 0 ? l.ssa : l.ptr;
    let rSSA = r.ssa.length > 0 ? r.ssa : r.ptr;
    this.emit(ssa + " = func.call @rts_str_concat(" + lSSA + ", " + rSSA + ") : (!llvm.ptr, !llvm.ptr) -> !llvm.ptr");
    let res = new SSAValue(ssa, "!llvm.ptr");
    res.isString = true;
    return res;
  }

  // Sabit boyutlu yerel değişken slotlarını fonksiyon giriş bloğuna (entry block) hoist eder.
  // Döngü içi stack overflow (Win64 ___chkstk_ms) riskini ortadan kaldırır.
  allocateStack(type: string): SSAValue {
    let oneSSA: string = this.nextSSA();
    let ptr: string = this.nextSSA();
    if (this.inFunction && this.funcAllocaSb !== null) {
      let fLoc: string = this.formatLoc(this.funcLocFile, this.funcLocLine, this.funcLocCol);
      this.funcAllocaSb.appendLine("    " + oneSSA + " = arith.constant 1 : i32" + fLoc);
      this.funcAllocaSb.appendLine("    " + ptr + " = llvm.alloca " + oneSSA + " x " + type + " : (i32) -> !llvm.ptr" + fLoc);
    } else {
      this.emit(oneSSA + " = arith.constant 1 : i32");
      this.emit(ptr + " = llvm.alloca " + oneSSA + " x " + type + " : (i32) -> !llvm.ptr");
    }
    let val = new SSAValue(ptr, type);
    val.isRef = true;
    return val;
  }

  allocateHeap(byteSize: number): SSAValue {
    let ptr: string = this.nextSSA();
    let szSSA: string = this.nextSSA();
    let sz64: i64 = byteSize as i64;
    this.emit(szSSA + " = llvm.mlir.constant(" + sz64 + " : i64) : i64");
    this.emit(ptr + " = llvm.call @malloc(" + szSSA + ") : (i64) -> !llvm.ptr");
    let val = new SSAValue(ptr, "!llvm.ptr");
    val.isRef = true;
    val.isHeap = true;
    return val;
  }

  emitFree(ptrVal: SSAValue): void {
    let p = ptrVal.ptr.length > 0 ? ptrVal.ptr : ptrVal.ssa;
    this.emit("llvm.call @free(" + p + ") : (!llvm.ptr) -> ()");
  }

  emitSleep(msI32: SSAValue): void {
    if (this.targetInfo !== null && this.targetInfo.isWindows) {
      this.emit("llvm.call @Sleep(" + msI32.ssa + ") : (i32) -> ()");
    } else if (this.targetInfo !== null && this.targetInfo.isWasm) {
      // Freestanding Wasm: no-op
    } else {
      let c1000 = this.createConstant(1000, "i32");
      let usec = this.createArithmetic("*", msI32, c1000);
      let sleepRes = this.nextSSA();
      this.emit(sleepRes + " = llvm.call @usleep(" + usec.ssa + ") : (i32) -> i32");
    }
  }

  store(ptrVal: SSAValue, val: SSAValue): void {
    let srcSSA: string = val.ssa;
    if (srcSSA.length === 0) srcSSA = val.ptr;
    this.emit("llvm.store " + srcSSA + ", " + ptrVal.ptr + " : " + val.type + ", !llvm.ptr");
  }

  load(ptrVal: SSAValue, type: string): SSAValue {
    let ssa: string = this.nextSSA();
    this.emit(ssa + " = llvm.load " + ptrVal.ptr + " : !llvm.ptr -> " + type);
    return new SSAValue(ssa, type);
  }

  emitSafeFloatToInt(val: SSAValue, targetType: string): SSAValue {
    let fType: string = val.type;
    let srcSSA: string = val.ssa.length > 0 ? val.ssa : val.ptr;

    let zeroF = this.nextSSA();
    this.emit(zeroF + " = arith.constant 0.0 : " + fType);
    let isNan = this.nextSSA();
    this.emit(isNan + " = arith.cmpf uno, " + srcSSA + ", " + srcSSA + " : " + fType);
    let safe0 = this.nextSSA();
    this.emit(safe0 + " = arith.select " + isNan + ", " + zeroF + ", " + srcSSA + " : " + fType);

    let minStr: string = "-2147483648.0";
    let maxStr: string = "2147483647.0";
    if (targetType === "i64") {
      minStr = "-9223372036854775808.0";
      maxStr = "9223372036854774784.0";
    } else if (targetType === "i16") {
      minStr = "-32768.0";
      maxStr = "32767.0";
    } else if (targetType === "i8") {
      minStr = "-128.0";
      maxStr = "127.0";
    }

    let minF = this.nextSSA();
    let maxF = this.nextSSA();
    this.emit(minF + " = arith.constant " + minStr + " : " + fType);
    this.emit(maxF + " = arith.constant " + maxStr + " : " + fType);

    let ltMin = this.nextSSA();
    this.emit(ltMin + " = arith.cmpf olt, " + safe0 + ", " + minF + " : " + fType);
    let cMin = this.nextSSA();
    this.emit(cMin + " = arith.select " + ltMin + ", " + minF + ", " + safe0 + " : " + fType);

    let gtMax = this.nextSSA();
    this.emit(gtMax + " = arith.cmpf ogt, " + cMin + ", " + maxF + " : " + fType);
    let clamped = this.nextSSA();
    this.emit(clamped + " = arith.select " + gtMax + ", " + maxF + ", " + cMin + " : " + fType);

    let outSSA = this.nextSSA();
    this.emit(outSSA + " = arith.fptosi " + clamped + " : " + fType + " to " + targetType);
    return new SSAValue(outSSA, targetType);
  }

  ensureConditionI1(val: SSAValue): SSAValue {
    if (val === null) {
      return this.createConstant(0, "i1");
    }
    if (val.type === "i1") return val;
    let ssa = this.nextSSA();
    let srcSSA = val.ssa.length > 0 ? val.ssa : val.ptr;
    if (val.type === "!llvm.ptr") {
      let nullSSA = this.nextSSA();
      this.emit(nullSSA + " = llvm.mlir.zero : !llvm.ptr");
      this.emit(ssa + ' = llvm.icmp "ne" ' + srcSSA + ", " + nullSSA + " : !llvm.ptr");
      return new SSAValue(ssa, "i1");
    }
    if (val.type === "i32" || val.type === "i64" || val.type === "i16" || val.type === "i8") {
      let c0 = this.nextSSA();
      this.emit(c0 + " = arith.constant 0 : " + val.type);
      this.emit(ssa + " = arith.cmpi ne, " + srcSSA + ", " + c0 + " : " + val.type);
      return new SSAValue(ssa, "i1");
    }
    if (val.type === "f64" || val.type === "f32") {
      let c0 = this.nextSSA();
      let fZero = val.type === "f64" ? "0.0 : f64" : "0.0 : f32";
      this.emit(c0 + " = arith.constant " + fZero);
      this.emit(ssa + " = arith.cmpf one, " + srcSSA + ", " + c0 + " : " + val.type);
      return new SSAValue(ssa, "i1");
    }
    return val;
  }

  coerceType(val: SSAValue, targetType: string): SSAValue {
    if (val === null) return this.createConstant(0, targetType);
    if (val.type === targetType) return val;
    if (val.type.length > 7 && val.type.charCodeAt(0) === 118 && val.type.charCodeAt(1) === 101 && val.type.charCodeAt(2) === 99) return val;
    if (targetType.length > 7 && targetType.charCodeAt(0) === 118 && targetType.charCodeAt(1) === 101 && targetType.charCodeAt(2) === 99) return val;

    let srcSSA: string = val.ssa.length > 0 ? val.ssa : val.ptr;

    if (targetType === "!llvm.ptr") {
      if (val.type === "i64") {
        let ssa = this.nextSSA();
        this.emit(ssa + " = llvm.inttoptr " + srcSSA + " : i64 to !llvm.ptr");
        return new SSAValue(ssa, "!llvm.ptr");
      }
      if (val.type === "i32" || val.type === "i16" || val.type === "i8") {
        let ext = this.coerceType(val, "i64");
        let ssa = this.nextSSA();
        this.emit(ssa + " = llvm.inttoptr " + ext.ssa + " : i64 to !llvm.ptr");
        return new SSAValue(ssa, "!llvm.ptr");
      }
      if (val.type === "f64" || val.type === "f32") {
        let asI64 = this.emitSafeFloatToInt(val, "i64");
        let ptr = this.nextSSA();
        this.emit(ptr + " = llvm.inttoptr " + asI64.ssa + " : i64 to !llvm.ptr");
        return new SSAValue(ptr, "!llvm.ptr");
      }
      if (val.type === "i1") {
        let ext = this.nextSSA();
        this.emit(ext + " = arith.extui " + srcSSA + " : i1 to i64");
        let ptr = this.nextSSA();
        this.emit(ptr + " = llvm.inttoptr " + ext + " : i64 to !llvm.ptr");
        return new SSAValue(ptr, "!llvm.ptr");
      }
      return this.convertToString(val);
    }

    if (val.type === "!llvm.ptr") {
      if (targetType === "i64") {
        let ssa = this.nextSSA();
        this.emit(ssa + " = llvm.ptrtoint " + srcSSA + " : !llvm.ptr to i64");
        return new SSAValue(ssa, "i64");
      }
      if (targetType === "i32" || targetType === "i16" || targetType === "i8") {
        let p2i = this.nextSSA();
        this.emit(p2i + " = llvm.ptrtoint " + srcSSA + " : !llvm.ptr to i64");
        let tr = this.nextSSA();
        this.emit(tr + " = arith.trunci " + p2i + " : i64 to " + targetType);
        return new SSAValue(tr, targetType);
      }
      if (targetType === "f64" || targetType === "f32") {
        let p2i = this.nextSSA();
        this.emit(p2i + " = llvm.ptrtoint " + srcSSA + " : !llvm.ptr to i64");
        let fp = this.nextSSA();
        this.emit(fp + " = arith.sitofp " + p2i + " : i64 to " + targetType);
        return new SSAValue(fp, targetType);
      }
      if (targetType === "i1") {
        let nullPtr = this.nextSSA();
        this.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
        let cmp = this.nextSSA();
        this.emit(cmp + ' = llvm.icmp "ne" ' + srcSSA + ", " + nullPtr + " : !llvm.ptr");
        return new SSAValue(cmp, "i1");
      }
    }

    let srcW: number = getIntBitWidth(val.type);
    let dstW: number = getIntBitWidth(targetType);

    if (srcW > 0 && dstW > 0) {
      if (targetType === "i1") {
        let zero = this.createConstant(0, val.type);
        let cmp = this.nextSSA();
        this.emit(cmp + " = arith.cmpi ne, " + srcSSA + ", " + zero.ssa + " : " + val.type);
        return new SSAValue(cmp, "i1");
      }
      let outSSA = this.nextSSA();
      if (srcW < dstW) {
        let extOp: string = (val.type === "i1" || val.isUnsigned) ? "arith.extui" : "arith.extsi";
        this.emit(outSSA + " = " + extOp + " " + srcSSA + " : " + val.type + " to " + targetType);
      } else {
        this.emit(outSSA + " = arith.trunci " + srcSSA + " : " + val.type + " to " + targetType);
      }
      return new SSAValue(outSSA, targetType);
    }

    if (srcW > 0 && (targetType === "f64" || targetType === "f32")) {
      let intVal = val;
      if (val.type === "i1") {
        let ext = this.nextSSA();
        this.emit(ext + " = arith.extui " + srcSSA + " : i1 to i32");
        intVal = new SSAValue(ext, "i32");
      }
      let fp = this.nextSSA();
      this.emit(fp + " = arith.sitofp " + intVal.ssa + " : " + intVal.type + " to " + targetType);
      return new SSAValue(fp, targetType);
    }

    if ((val.type === "f64" || val.type === "f32") && dstW > 0) {
      if (targetType === "i1") {
        let zero = this.createConstant(0.0, val.type);
        let cmp = this.nextSSA();
        this.emit(cmp + " = arith.cmpf one, " + srcSSA + ", " + zero.ssa + " : " + val.type);
        return new SSAValue(cmp, "i1");
      }
      return this.emitSafeFloatToInt(val, targetType);
    }

    if (val.type === "f32" && targetType === "f64") {
      let ext = this.nextSSA();
      this.emit(ext + " = arith.extf " + srcSSA + " : f32 to f64");
      return new SSAValue(ext, "f64");
    }
    if (val.type === "f64" && targetType === "f32") {
      let tr = this.nextSSA();
      this.emit(tr + " = arith.truncf " + srcSSA + " : f64 to f32");
      return new SSAValue(tr, "f32");
    }

    return val;
  }

  createArithmetic(op: string, left: SSAValue, right: SSAValue): SSAValue {
    let commonType: string = left.type;
    let isVec: boolean = left.isVector || (left.type.length > 7 && left.type.charCodeAt(0) === 118 && left.type.charCodeAt(1) === 101 && left.type.charCodeAt(2) === 99);
    let l = left;
    let r = right;
    if (!isVec) {
      if (left.type === "f64" || right.type === "f64") commonType = "f64";
      else if (left.type === "f32" || right.type === "f32") commonType = "f32";
      else if (left.type === "i64" || right.type === "i64") commonType = "i64";
      else if (left.type === "i32" || right.type === "i32") commonType = "i32";
      l = this.coerceType(left, commonType);
      r = this.coerceType(right, commonType);
    }

    let isFloat: boolean = strContains(commonType, "f32") || strContains(commonType, "f64");
    let mlirOp: string = "arith.addi";

    if (isFloat) {
      if (op === "+") mlirOp = "arith.addf";
      else if (op === "-") mlirOp = "arith.subf";
      else if (op === "*") mlirOp = "arith.mulf";
      else if (op === "/") mlirOp = "arith.divf";
      else if (op === "%") mlirOp = "arith.remf";
    } else {
      if (op === "+") mlirOp = "arith.addi";
      else if (op === "-") mlirOp = "arith.subi";
      else if (op === "*") mlirOp = "arith.muli";
      else if (op === "/") mlirOp = "arith.divsi";
      else if (op === "%") mlirOp = "arith.remsi";
      else if (op === "&") mlirOp = "arith.andi";
      else if (op === "|") mlirOp = "arith.ori";
      else if (op === "^") mlirOp = "arith.xori";
      else if (op === "<<") mlirOp = "arith.shli";
      else if (op === ">>") mlirOp = "arith.shrsi";
      else if (op === ">>>") mlirOp = "arith.shrui";
    }

    // Shift miktarı maskeleme (shift >= bitwidth UB'sini önler)
    let rhsSSA: string = r.ssa;
    if (!isVec && !isFloat && (op === "<<" || op === ">>" || op === ">>>")) {
      let bw: number = getIntBitWidth(commonType);
      if (bw > 0) {
        let maskVal = this.createConstant(bw - 1, commonType);
        let maskedSSA = this.nextSSA();
        this.emit(maskedSSA + " = arith.andi " + r.ssa + ", " + maskVal.ssa + " : " + commonType);
        rhsSSA = maskedSSA;
      }
    }

    let ssa: string = this.nextSSA();
    this.emit(ssa + " = " + mlirOp + " " + l.ssa + ", " + rhsSSA + " : " + commonType);
    let res = new SSAValue(ssa, commonType);
    if (isVec) res.isVector = true;
    return res;
  }

  createBitwiseNot(val: SSAValue): SSAValue {
    let ssa: string = this.nextSSA();
    let minusOne: string = this.nextSSA();
    this.emit(minusOne + " = arith.constant -1 : " + val.type);
    let srcSSA = val.ssa.length > 0 ? val.ssa : val.ptr;
    this.emit(ssa + " = arith.xori " + srcSSA + ", " + minusOne + " : " + val.type);
    return new SSAValue(ssa, val.type);
  }

  createComparison(op: string, left: SSAValue, right: SSAValue): SSAValue {
    // 0. Vektörler
    if (left.type.length > 7 && left.type.charCodeAt(0) === 118 && left.type.charCodeAt(1) === 101 && left.type.charCodeAt(2) === 99) {
      let isFloat: boolean = strContains(left.type, "f32") || strContains(left.type, "f64");
      let pred: string = (op === "==" || op === "===") ? (isFloat ? "oeq" : "eq") : (isFloat ? "one" : "ne");
      let cmpSSA: string = this.nextSSA();
      let lSSA = left.ssa.length > 0 ? left.ssa : left.ptr;
      let rSSA = right.ssa.length > 0 ? right.ssa : right.ptr;
      if (isFloat) {
        this.emit(cmpSSA + " = arith.cmpf " + pred + ", " + lSSA + ", " + rSSA + " : " + left.type);
      } else {
        this.emit(cmpSSA + " = arith.cmpi " + pred + ", " + lSSA + ", " + rSSA + " : " + left.type);
      }
      let redSSA: string = this.nextSSA();
      let redOp: string = (op === "==" || op === "===") ? "<and>" : "<or>";
      let lenStr: string = "4";
      if (strContains(left.type, "<2x")) lenStr = "2";
      else if (strContains(left.type, "<8x")) lenStr = "8";
      this.emit(redSSA + " = vector.reduction " + redOp + ", " + cmpSSA + " : vector<" + lenStr + "xi1> into i1");
      return new SSAValue(redSSA, "i1");
    }

    // 1. String karşılaştırma (null korumalı)
    if (left.isString && right.isString) {
      let lSSA = left.ssa.length > 0 ? left.ssa : left.ptr;
      let rSSA = right.ssa.length > 0 ? right.ssa : right.ptr;
      let nullPtr = this.nextSSA();
      this.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
      let lIsNull = this.nextSSA();
      let rIsNull = this.nextSSA();
      this.emit(lIsNull + ' = llvm.icmp "eq" ' + lSSA + ", " + nullPtr + " : !llvm.ptr");
      this.emit(rIsNull + ' = llvm.icmp "eq" ' + rSSA + ", " + nullPtr + " : !llvm.ptr");
      let empty = this.createStringConstant("");
      let lSafe = this.nextSSA();
      let rSafe = this.nextSSA();
      this.emit(lSafe + " = arith.select " + lIsNull + ", " + empty.ssa + ", " + lSSA + " : !llvm.ptr");
      this.emit(rSafe + " = arith.select " + rIsNull + ", " + empty.ssa + ", " + rSSA + " : !llvm.ptr");

      let cmpRes = this.nextSSA();
      this.emit(cmpRes + " = llvm.call @strcmp(" + lSafe + ", " + rSafe + ") : (!llvm.ptr, !llvm.ptr) -> i32");
      let zero = this.createConstant(0, "i32");
      let pred = "eq";
      if (op === "!=" || op === "!==") pred = "ne";
      else if (op === "<") pred = "slt";
      else if (op === "<=") pred = "sle";
      else if (op === ">") pred = "sgt";
      else if (op === ">=") pred = "sge";
      let ssa = this.nextSSA();
      this.emit(ssa + " = arith.cmpi " + pred + ", " + cmpRes + ", " + zero.ssa + " : i32");
      return new SSAValue(ssa, "i1");
    }

    // 2. Pointer karşılaştırma
    if (left.type === "!llvm.ptr" || right.type === "!llvm.ptr") {
      let lVal = left;
      let rVal = right;
      if (lVal.type === "!llvm.ptr" && rVal.type !== "!llvm.ptr") {
        let nullPtr = this.nextSSA();
        this.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
        rVal = new SSAValue(nullPtr, "!llvm.ptr");
      } else if (rVal.type === "!llvm.ptr" && lVal.type !== "!llvm.ptr") {
        let nullPtr = this.nextSSA();
        this.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
        lVal = new SSAValue(nullPtr, "!llvm.ptr");
      }
      let pred = "eq";
      if (op === "!=" || op === "!==") pred = "ne";
      else if (op === "<") pred = "ult";
      else if (op === "<=") pred = "ule";
      else if (op === ">") pred = "ugt";
      else if (op === ">=") pred = "uge";

      let lSSA = lVal.ssa.length > 0 ? lVal.ssa : lVal.ptr;
      let rSSA = rVal.ssa.length > 0 ? rVal.ssa : rVal.ptr;
      let ssa = this.nextSSA();
      this.emit(ssa + ' = llvm.icmp "' + pred + '" ' + lSSA + ", " + rSSA + " : !llvm.ptr");
      return new SSAValue(ssa, "i1");
    }

    // 3. Boolean
    if (left.type === "i1" || right.type === "i1") {
      let lCond = this.ensureConditionI1(left);
      let rCond = this.ensureConditionI1(right);
      let pred = (op === "!=" || op === "!==") ? "ne" : "eq";
      let ssa = this.nextSSA();
      this.emit(ssa + " = arith.cmpi " + pred + ", " + lCond.ssa + ", " + rCond.ssa + " : i1");
      return new SSAValue(ssa, "i1");
    }

    let commonType: string = left.type;
    if (left.type === "f64" || right.type === "f64") commonType = "f64";
    else if (left.type === "f32" || right.type === "f32") commonType = "f32";
    else if (left.type === "i64" || right.type === "i64") commonType = "i64";
    else if (left.type === "i32" || right.type === "i32") commonType = "i32";

    let l = this.coerceType(left, commonType);
    let r = this.coerceType(right, commonType);

    let ssa: string = this.nextSSA();
    let isFloat: boolean = commonType === "f64" || commonType === "f32";

    if (isFloat) {
      let pred: string = "oeq";
      if (op === "==" || op === "===") pred = "oeq";
      else if (op === "!=" || op === "!==") pred = "une";
      else if (op === "<") pred = "olt";
      else if (op === "<=") pred = "ole";
      else if (op === ">") pred = "ogt";
      else if (op === ">=") pred = "oge";
      this.emit(ssa + " = arith.cmpf " + pred + ", " + l.ssa + ", " + r.ssa + " : " + commonType);
    } else {
      let pred: string = "eq";
      if (op === "==" || op === "===") pred = "eq";
      else if (op === "!=" || op === "!==") pred = "ne";
      else if (op === "<") pred = "slt";
      else if (op === "<=") pred = "sle";
      else if (op === ">") pred = "sgt";
      else if (op === ">=") pred = "sge";
      this.emit(ssa + " = arith.cmpi " + pred + ", " + l.ssa + ", " + r.ssa + " : " + commonType);
    }

    return new SSAValue(ssa, "i1");
  }

  escapeMlirLocPath(text: string): string {
    let resSb = new StringBuilder(text.length + 16);
    let len: number = text.length;
    for (let i: number = 0; i < len; i++) {
      let c: number = text.charCodeAt(i);
      if (c === 92) { // '\' -> '/'
        resSb.appendChar(47);
      } else if (c === 34) { // '"' -> '\"'
        resSb.appendChar(92);
        resSb.appendChar(34);
      } else if (c !== 0) {
        resSb.appendChar(c);
      }
    }
    let out: string = resSb.toString();
    resSb.dispose();
    return out;
  }

  escapeMlirString(text: string): string {
    let resSb = new StringBuilder(text.length * 2 + 16);
    let len: number = text.length;
    let i: number = 0;
    while (i < len) {
      let c: number = text.charCodeAt(i);
      if (c === 92) { // '\' -> '\\'
        resSb.appendChar(92);
        resSb.appendChar(92);
      } else if (c === 34) { // '"' -> '\"'
        resSb.appendChar(92);
        resSb.appendChar(34);
      } else if (c === 0) { // '\0' -> '\00'
        resSb.appendChar(92);
        resSb.appendChar(48);
        resSb.appendChar(48);
      } else if (c === 10) { // '\n' -> '\0A'
        resSb.appendChar(92);
        resSb.appendChar(48);
        resSb.appendChar(65);
      } else if (c === 13) { // '\r' -> '\0D'
        resSb.appendChar(92);
        resSb.appendChar(48);
        resSb.appendChar(68);
      } else if (c === 9) { // '\t' -> '\09'
        resSb.appendChar(92);
        resSb.appendChar(48);
        resSb.appendChar(57);
      } else {
        resSb.appendChar(c);
      }
      i = i + 1;
    }
    resSb.appendChar(92);
    resSb.appendChar(48);
    resSb.appendChar(48);
    return resSb.toString();
  }

  createReturn(val?: SSAValue): void {
    if (this.hasTerminated) return;
    this.hasTerminated = true;
    if (val !== null && val !== undefined) {
      if (val.ssa.length > 0 && val.type !== "none") {
        this.emit("func.return " + val.ssa + " : " + val.type);
        return;
      }
    }
    this.emit("func.return");
  }

  buildFullModule(): string {
    let moduleSb = new StringBuilder(this.sb.length + 4096);
    moduleSb.appendLine("module {");

    let curr = this.globalStringsHead;
    while (curr !== null) {
      let escaped: string = this.escapeMlirString(curr.text);
      moduleSb.appendLine('  llvm.mlir.global internal constant ' + curr.sym + '("' + escaped + '")');
      curr = curr.next;
    }
    if (this.globalStringsHead !== null) {
      moduleSb.appendLine("");
    }

    let gVar = this.globalVarsHead;
    while (gVar !== null) {
      let gType = gVar.type;
      if (gType === "i1") {
        moduleSb.appendLine("  llvm.mlir.global internal " + gVar.sym + "() : i1 {");
        let v: string = gVar.initVal !== 0 ? "1" : "0";
        moduleSb.appendLine("    %0 = llvm.mlir.constant(" + v + " : i1) : i1");
        moduleSb.appendLine("    llvm.return %0 : i1");
        moduleSb.appendLine("  }");
        moduleSb.appendLine("");
      } else if (gType === "i32" || gType === "i64" || gType === "i16" || gType === "i8") {
        moduleSb.appendLine("  llvm.mlir.global internal " + gVar.sym + "() : " + gType + " {");
        let vI64: i64 = gVar.initVal as i64;
        moduleSb.appendLine("    %0 = llvm.mlir.constant(" + vI64 + " : " + gType + ") : " + gType);
        moduleSb.appendLine("    llvm.return %0 : " + gType);
        moduleSb.appendLine("  }");
        moduleSb.appendLine("");
      } else {
        moduleSb.appendLine("  llvm.mlir.global internal " + gVar.sym + "() : " + gType + " {");
        moduleSb.appendLine("    %0 = llvm.mlir.zero : " + gType);
        moduleSb.appendLine("    llvm.return %0 : " + gType);
        moduleSb.appendLine("  }");
        moduleSb.appendLine("");
      }
      gVar = gVar.next;
    }

    RuntimeEmitters.emitStandardRuntime(moduleSb, this.targetInfo);
    moduleSb.append(this.sb.toString());
    moduleSb.appendLine("}");
    return moduleSb.toString();
  }
}
