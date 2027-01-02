// stage1/src/semantics/BuiltinRegistry.ts
// Dinamik bağlı liste tabanlı yerleşik fonksiyon/sınıf kayıt defteri (sabit 32 sınırı kaldırıldı).

import { strEqUtil } from "../ir/LowererTypes.ts";

export class ParamListNode {
  typeStr: string;
  next: ParamListNode;

  constructor(typeStr: string) {
    this.typeStr = typeStr;
    this.next = null;
  }
}

export class BuiltinFuncSig {
  name: string;
  paramsHead: ParamListNode;
  paramsTail: ParamListNode;
  paramCount: number;
  minArgs: number;
  isVariadic: boolean;
  returnType: string;
  next: BuiltinFuncSig;

  constructor(name: string, returnType: string, minArgs: number, isVariadic: boolean) {
    this.name = name;
    this.paramsHead = null;
    this.paramsTail = null;
    this.paramCount = 0;
    this.minArgs = minArgs;
    this.isVariadic = isVariadic;
    this.returnType = returnType;
    this.next = null;
  }

  addParam(t: string): void {
    let n = new ParamListNode(t);
    if (this.paramsHead === null) {
      this.paramsHead = n;
      this.paramsTail = n;
    } else {
      this.paramsTail.next = n;
      this.paramsTail = n;
    }
    this.paramCount = this.paramCount + 1;
  }

  getParam(idx: number): string {
    let curr = this.paramsHead;
    let i: number = 0;
    while (curr !== null && i < idx) {
      curr = curr.next;
      i = i + 1;
    }
    return curr !== null ? curr.typeStr : "any";
  }
}

export class BuiltinRegistry {
  head: BuiltinFuncSig;

  constructor() {
    this.head = null;
    this.registerDefaults();
  }

  add1(name: string, p0: string, ret: string): void {
    let s = new BuiltinFuncSig(name, ret, 1, false);
    s.addParam(p0);
    s.next = this.head;
    this.head = s;
  }

  add2(name: string, p0: string, p1: string, ret: string): void {
    let s = new BuiltinFuncSig(name, ret, 2, false);
    s.addParam(p0);
    s.addParam(p1);
    s.next = this.head;
    this.head = s;
  }

  add3(name: string, p0: string, p1: string, p2: string, ret: string): void {
    let s = new BuiltinFuncSig(name, ret, 3, false);
    s.addParam(p0);
    s.addParam(p1);
    s.addParam(p2);
    s.next = this.head;
    this.head = s;
  }

  addVar(name: string, minArgs: number, ret: string): void {
    let s = new BuiltinFuncSig(name, ret, minArgs, true);
    s.next = this.head;
    this.head = s;
  }

  registerDefaults(): void {
    // Bellek & Pointer intrinsics
    this.add1("malloc", "number", "pointer");
    this.add1("alloca", "number", "pointer");
    this.add1("free", "pointer", "void");
    this.add3("memcpy", "pointer", "pointer", "number", "pointer");
    this.addVar("ptr_read_u8", 1, "number");
    this.addVar("ptr_read_i32", 1, "number");
    this.addVar("ptr_read_f64", 1, "number");
    this.add3("ptr_write_u8", "pointer", "number", "number", "void");
    this.add3("ptr_write_i32", "pointer", "number", "number", "void");
    this.add3("ptr_write_f64", "pointer", "number", "number", "void");
    this.add2("ptr_add", "pointer", "number", "pointer");

    // Sistem, kontrol & concurrency
    this.add1("sleep", "number", "void");
    this.addVar("panic", 0, "never");
    this.addVar("assert", 1, "void");
    this.addVar("spawn", 1, "pointer");
    this.add1("join", "any", "void");
    this.add1("move", "any", "any");
    this.add1("borrow", "any", "any");
    this.addVar("exit", 0, "never");

    // Result
    this.add1("Ok", "any", "Result");
    this.add1("Err", "any", "Result");
    this.add1("unwrap", "Result", "any");

    // I/O
    this.addVar("print", 1, "void");
    this.addVar("println", 0, "void");
    this.addVar("eprint", 1, "void");
    this.addVar("eprintln", 0, "void");

    // SIMD
    this.addVar("f32x4", 0, "f32x4");
    this.addVar("f64x2", 0, "f64x2");
    this.addVar("i32x4", 0, "i32x4");
    this.addVar("i64x2", 0, "i64x2");
    this.addVar("f64x4", 0, "f64x4");
    this.addVar("f32x8", 0, "f32x8");
    this.addVar("i32x8", 0, "i32x8");
  }

  hasFunction(name: string): boolean {
    return this.getFunction(name) !== null;
  }

  getFunction(name: string): BuiltinFuncSig {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }

  isBuiltinClass(name: string): boolean {
    return name === "Arena" || name === "Pool" || name === "FixedBuffer" || name === "Channel" || name === "Map" || name === "Set" || name === "String" || name === "Math" || name === "Array" || name === "Promise" || name === "Result";
  }
}
