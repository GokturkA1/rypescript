// stage1/src/ir/LowererTypes.ts
// Paylaşılan IR/Lowerer kayıt ve veri yapıları (döngüsüz yaprak modül).
// Sabit boyutlu dizi sınırı yoktur; tüm listeler dinamik bağlı listedir.

export function strEqUtil(a: string, b: string): boolean {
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

export function strContainsUtil(str: string, substr: string): boolean {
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

export function strStartsWithUtil(str: string, prefix: string): boolean {
  if (str === null || prefix === null) return false;
  if (prefix.length > str.length) return false;
  let i: number = 0;
  while (i < prefix.length) {
    if (str.charCodeAt(i) !== prefix.charCodeAt(i)) return false;
    i = i + 1;
  }
  return true;
}

// --- Hizalama ve Struct Boyut Hesabı (tail padding + SIMD 16/32B) ---

export class SizeAlign {
  size: number;
  align: number;

  constructor(size: number, align: number) {
    this.size = size;
    this.align = align;
  }
}

export function getTypeSizeAlign(mlirType: string): SizeAlign {
  if (mlirType === "i1" || mlirType === "i8") return new SizeAlign(1, 1);
  if (mlirType === "i16") return new SizeAlign(2, 2);
  if (mlirType === "i32" || mlirType === "f32") return new SizeAlign(4, 4);
  if (mlirType === "i64" || mlirType === "f64" || mlirType === "!llvm.ptr") return new SizeAlign(8, 8);
  if (mlirType === "!llvm.struct<(!llvm.ptr, !llvm.ptr)>") return new SizeAlign(16, 8);
  if (mlirType === "!llvm.struct<(i32, i64)>") return new SizeAlign(16, 8);
  if (mlirType === "!llvm.struct<(i1, !llvm.ptr, !llvm.ptr)>") return new SizeAlign(24, 8);
  if (mlirType === "vector<4xf32>" || mlirType === "vector<4xi32>" || mlirType === "vector<2xf64>" || mlirType === "vector<2xi64>") {
    return new SizeAlign(16, 16);
  }
  if (mlirType === "vector<8xf32>" || mlirType === "vector<8xi32>" || mlirType === "vector<4xf64>" || mlirType === "vector<4xi64>") {
    return new SizeAlign(32, 32);
  }
  return new SizeAlign(8, 8);
}

export function alignUp(val: number, align: number): number {
  if (align <= 1) return val;
  let rem: number = val % align;
  if (rem === 0) return val;
  return val + (align - rem);
}

// --- Sınıf / Struct Kayıtları ---

export class ClassField {
  name: string;
  index: number;
  type: string;
  structName: string;
  isString: boolean;
  isArray: boolean;
  isUnion: boolean;
  isStatic: boolean;
  next: ClassField;

  constructor(name: string, index: number, type: string, structName: string, isString?: boolean, isArray?: boolean, isUnion?: boolean) {
    this.name = name;
    this.index = index;
    this.type = type;
    this.structName = structName;
    this.isString = isString ? true : false;
    this.isArray = isArray ? true : false;
    this.isUnion = isUnion ? true : false;
    this.isStatic = false;
    this.next = null;
  }
}

export class ClassMethodEntry {
  name: string;
  fnName: string;
  isConstructor: boolean;
  isStatic: boolean;
  isAbstract: boolean;
  isGetter: boolean;
  next: ClassMethodEntry;

  constructor(name: string, fnName: string, isConstructor: boolean, isStatic: boolean, isAbstract: boolean, isGetter: boolean) {
    this.name = name;
    this.fnName = fnName;
    this.isConstructor = isConstructor;
    this.isStatic = isStatic;
    this.isAbstract = isAbstract;
    this.isGetter = isGetter;
    this.next = null;
  }
}

export class StringListNode {
  val: string;
  next: StringListNode;

  constructor(val: string) {
    this.val = val;
    this.next = null;
  }
}

export class ClassInfo {
  name: string;
  superClass: string;
  typeId: number;
  isPacked: boolean;
  isInterface: boolean;
  implementsHead: StringListNode;
  fieldsHead: ClassField;
  fieldCount: number;
  methodsHead: ClassMethodEntry;
  mlirType: string;
  hasMergedSuper: boolean;
  next: ClassInfo;

  constructor(name: string) {
    this.name = name;
    this.superClass = "";
    this.typeId = 0;
    this.isPacked = false;
    this.isInterface = false;
    this.implementsHead = null;
    this.fieldsHead = null;
    this.fieldCount = 0;
    this.methodsHead = null;
    this.mlirType = "!llvm.struct<(i32)>";
    this.hasMergedSuper = false;
    this.next = null;
  }

  addImplements(ifaceName: string): void {
    if (ifaceName.length === 0 || this.implementsInterface(ifaceName)) return;
    let node = new StringListNode(ifaceName);
    node.next = this.implementsHead;
    this.implementsHead = node;
  }

  implementsInterface(ifaceName: string): boolean {
    let curr = this.implementsHead;
    while (curr !== null) {
      if (strEqUtil(curr.val, ifaceName)) return true;
      curr = curr.next;
    }
    return false;
  }

  // Slot 0 her zaman dynamic dispatch (vcall) için i32 typeId'dir; alanlar 1'den başlar.
  addField(name: string, type: string, structName: string, isString?: boolean, isArray?: boolean, isUnion?: boolean): ClassField {
    let existing = this.getField(name);
    if (existing !== null) return existing;
    let f = new ClassField(name, this.fieldCount + 1, type, structName, isString, isArray, isUnion);
    this.fieldCount = this.fieldCount + 1;
    if (this.fieldsHead === null) {
      this.fieldsHead = f;
    } else {
      let curr = this.fieldsHead;
      while (curr.next !== null) {
        curr = curr.next;
      }
      curr.next = f;
    }
    return f;
  }

  prependInheritedField(name: string, type: string, structName: string, isString: boolean, isArray: boolean, isUnion: boolean): void {
    if (this.getField(name) !== null) return;
    let f = new ClassField(name, 1, type, structName, isString, isArray, isUnion);
    f.next = this.fieldsHead;
    this.fieldsHead = f;
    this.fieldCount = this.fieldCount + 1;
    this.reindexFields();
  }

  reindexFields(): void {
    let idx: number = 1;
    let curr = this.fieldsHead;
    while (curr !== null) {
      curr.index = idx;
      idx = idx + 1;
      curr = curr.next;
    }
  }

  getField(name: string): ClassField {
    let curr = this.fieldsHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) {
        return curr;
      }
      curr = curr.next;
    }
    return null;
  }

  addMethod(name: string, fnName: string, isConstructor: boolean, isStatic: boolean, isAbstract: boolean, isGetter: boolean): void {
    let existing = this.getMethod(name);
    if (existing !== null) {
      existing.fnName = fnName;
      existing.isAbstract = isAbstract;
      existing.isGetter = isGetter;
      return;
    }
    let m = new ClassMethodEntry(name, fnName, isConstructor, isStatic, isAbstract, isGetter);
    m.next = this.methodsHead;
    this.methodsHead = m;
  }

  getMethod(name: string): ClassMethodEntry {
    let curr = this.methodsHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }

  buildMlirType(): void {
    let res: string = this.isPacked ? "!llvm.struct<packed (i32" : "!llvm.struct<(i32";
    let curr = this.fieldsHead;
    while (curr !== null) {
      res = res + ", " + curr.type;
      curr = curr.next;
    }
    res = res + ")>";
    this.mlirType = res;
  }

  estimateByteSize(): number {
    let offset: number = 4; // slot 0: i32 typeId
    let maxAlign: number = this.isPacked ? 1 : 4;
    let curr = this.fieldsHead;
    while (curr !== null) {
      let sa = getTypeSizeAlign(curr.type);
      let fieldAlign: number = this.isPacked ? 1 : sa.align;
      if (fieldAlign > maxAlign) maxAlign = fieldAlign;
      offset = alignUp(offset, fieldAlign);
      offset = offset + sa.size;
      curr = curr.next;
    }
    if (!this.isPacked) {
      offset = alignUp(offset, maxAlign);
    }
    if (offset < 8) offset = 8;
    return offset;
  }
}

export class ClassRegistry {
  head: ClassInfo;
  nextTypeId: number;

  constructor() {
    this.head = null;
    this.nextTypeId = 1;
  }

  register(name: string): ClassInfo {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) {
        return curr;
      }
      curr = curr.next;
    }
    let info = new ClassInfo(name);
    info.typeId = this.nextTypeId;
    this.nextTypeId = this.nextTypeId + 1;
    info.next = this.head;
    this.head = info;
    return info;
  }

  get(name: string): ClassInfo {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) {
        return curr;
      }
      curr = curr.next;
    }
    return null;
  }

  has(name: string): boolean {
    return this.get(name) !== null;
  }

  mergeAllInheritance(): void {
    let cls = this.head;
    while (cls !== null) {
      if (cls.superClass.length > 0 && !cls.hasMergedSuper) {
        cls.hasMergedSuper = true;
        // Üst sınıf alanlarını doğru sırada (ata -> çocuk) başa ekle
        let parent = this.get(cls.superClass);
        if (parent !== null) {
          let guard: number = 0;
          let chainHead: ClassInfo = null;
          let tmp = parent;
          while (tmp !== null && guard < 32) {
            // Alt sınıf alanlarıyla çakışmayan ata alanlarını ekle
            let count: number = 0;
            let pf = tmp.fieldsHead;
            while (pf !== null) {
              count = count + 1;
              pf = pf.next;
            }
            // Sondan başa prepend etmek için her adımda mevcut son alanı bul
            for (let idx: number = count - 1; idx >= 0; idx--) {
              let f = tmp.fieldsHead;
              for (let k: number = 0; k < idx && f !== null; k++) {
                f = f.next;
              }
              if (f !== null) {
                cls.prependInheritedField(f.name, f.type, f.structName, f.isString, f.isArray, f.isUnion);
              }
            }
            if (tmp.superClass.length === 0) break;
            tmp = this.get(tmp.superClass);
            guard = guard + 1;
          }
        }
        cls.reindexFields();
      }
      cls.buildMlirType();
      cls = cls.next;
    }
  }

  findField(name: string): ClassField {
    let curr = this.head;
    while (curr !== null) {
      let f = curr.getField(name);
      if (f !== null) return f;
      curr = curr.next;
    }
    return null;
  }

  findClassForField(name: string): ClassInfo {
    let curr = this.head;
    while (curr !== null) {
      let f = curr.getField(name);
      if (f !== null) return curr;
      curr = curr.next;
    }
    return null;
  }
}

// --- VCall Router Kayıtları ---

export class VCallRouterNode {
  name: string;
  next: VCallRouterNode;

  constructor(name: string) {
    this.name = name;
    this.next = null;
  }
}

export class VCallRouterRegistry {
  head: VCallRouterNode;

  constructor() {
    this.head = null;
  }

  add(name: string): void {
    if (this.has(name)) return;
    let node = new VCallRouterNode(name);
    node.next = this.head;
    this.head = node;
  }

  has(name: string): boolean {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return true;
      curr = curr.next;
    }
    return false;
  }
}

// --- Enum Kayıtları ---

export class EnumMemberNode {
  name: string;
  val: i64;
  strVal: string;
  isString: boolean;
  next: EnumMemberNode;

  constructor(name: string, val: i64, strVal?: string, isString?: boolean) {
    this.name = name;
    this.val = val;
    this.strVal = strVal ? strVal : "";
    this.isString = isString ? true : false;
    this.next = null;
  }
}

export class EnumInfo {
  name: string;
  membersHead: EnumMemberNode;
  next: EnumInfo;

  constructor(name: string) {
    this.name = name;
    this.membersHead = null;
    this.next = null;
  }

  addMember(name: string, val: i64, strVal?: string, isString?: boolean): void {
    let m = new EnumMemberNode(name, val, strVal, isString);
    m.next = this.membersHead;
    this.membersHead = m;
  }

  getMember(name: string): EnumMemberNode {
    let curr = this.membersHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }

  getMemberByValue(val: i64): EnumMemberNode {
    let curr = this.membersHead;
    while (curr !== null) {
      if (curr.val === val) return curr;
      curr = curr.next;
    }
    return null;
  }

  isStringEnum(): boolean {
    let curr = this.membersHead;
    while (curr !== null) {
      if (curr.isString) return true;
      curr = curr.next;
    }
    return false;
  }
}

export class EnumRegistry {
  head: EnumInfo;

  constructor() {
    this.head = null;
  }

  register(name: string): EnumInfo {
    let existing = this.get(name);
    if (existing !== null) return existing;
    let info = new EnumInfo(name);
    info.next = this.head;
    this.head = info;
    return info;
  }

  get(name: string): EnumInfo {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }
}

// --- Sembol ve Global Kayıtları ---

export class LowererSymbol {
  name: string;
  ptr: string;
  type: string;
  structName: string;
  resultValueStruct: string;
  isArray: boolean;
  isString: boolean;
  isArena: boolean;
  isPool: boolean;
  isFixedBuffer: boolean;
  isChannel: boolean;
  isUnion: boolean;
  isMap: boolean;
  isUnsigned: boolean;
  depth: number;
  next: LowererSymbol;

  constructor(name: string, ptr: string, type: string, structName?: string, isArray?: boolean, isString?: boolean, isArena?: boolean, isPool?: boolean, isFixedBuffer?: boolean, isChannel?: boolean, isUnion?: boolean, isMap?: boolean, isUnsigned?: boolean) {
    this.name = name;
    this.ptr = ptr;
    this.type = type;
    this.structName = structName ? structName : "";
    this.resultValueStruct = "";
    this.isArray = isArray ? true : false;
    this.isString = isString ? true : false;
    this.isArena = isArena ? true : false;
    this.isPool = isPool ? true : false;
    this.isFixedBuffer = isFixedBuffer ? true : false;
    this.isChannel = isChannel ? true : false;
    this.isUnion = isUnion ? true : false;
    this.isMap = isMap ? true : false;
    this.isUnsigned = isUnsigned ? true : false;
    this.depth = 0;
    this.next = null;
  }
}

export class GlobalInfoNode {
  name: string;
  globalSym: string;
  type: string;
  isString: boolean;
  isArray: boolean;
  isUnion: boolean;
  isArena: boolean;
  isPool: boolean;
  isFixedBuffer: boolean;
  isChannel: boolean;
  isMap: boolean;
  structName: string;
  resultValueStruct: string;
  initVal: i32;
  hasInitVal: boolean;
  floatInitVal: number;
  hasFloatInit: boolean;
  next: GlobalInfoNode;

  constructor(name: string, globalSym: string, type: string, isString?: boolean, isArray?: boolean, structName?: string, initVal?: i32, hasInitVal?: boolean, floatInitVal?: number, hasFloatInit?: boolean) {
    this.name = name;
    this.globalSym = globalSym;
    this.type = type;
    this.isString = isString ? true : false;
    this.isArray = isArray ? true : false;
    this.isUnion = false;
    this.isArena = false;
    this.isPool = false;
    this.isFixedBuffer = false;
    this.isChannel = false;
    this.isMap = false;
    this.structName = structName ? structName : "";
    this.resultValueStruct = "";
    this.initVal = initVal ? initVal : 0;
    this.hasInitVal = hasInitVal ? true : false;
    this.floatInitVal = floatInitVal ? floatInitVal : 0.0;
    this.hasFloatInit = hasFloatInit ? true : false;
    this.next = null;
  }
}

export class GlobalRegistry {
  head: GlobalInfoNode;

  constructor() {
    this.head = null;
  }

  set(name: string, globalSym: string, type: string, isString?: boolean, isArray?: boolean, structName?: string, initVal?: i32, hasInitVal?: boolean, floatInitVal?: number, hasFloatInit?: boolean): void {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) {
        curr.globalSym = globalSym;
        curr.type = type;
        if (isString !== null && isString !== undefined) curr.isString = isString;
        if (isArray !== null && isArray !== undefined) curr.isArray = isArray;
        if (structName !== null && structName !== undefined) curr.structName = structName;
        if (hasInitVal) {
          curr.initVal = initVal;
          curr.hasInitVal = true;
        }
        if (hasFloatInit) {
          curr.floatInitVal = floatInitVal;
          curr.hasFloatInit = true;
        }
        return;
      }
      curr = curr.next;
    }
    let node = new GlobalInfoNode(name, globalSym, type, isString, isArray, structName, initVal, hasInitVal, floatInitVal, hasFloatInit);
    node.next = this.head;
    this.head = node;
  }

  has(name: string): boolean {
    return this.get(name) !== null;
  }

  get(name: string): GlobalInfoNode {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) {
        return curr;
      }
      curr = curr.next;
    }
    return null;
  }
}

export class SymbolTable {
  head: LowererSymbol;

  constructor() {
    this.head = null;
  }

  clear(): void {
    this.head = null;
  }

  set(name: string, ptr: string, type: string, structName?: string, isArray?: boolean, isString?: boolean, isArena?: boolean, isPool?: boolean, isFixedBuffer?: boolean, isChannel?: boolean, isUnion?: boolean, isMap?: boolean, isUnsigned?: boolean): void {
    let curr = this.head;
    let arrFlag: boolean = isArray ? true : false;
    let strFlag: boolean = isString ? true : false;
    let arenaFlag: boolean = isArena ? true : false;
    let poolFlag: boolean = isPool ? true : false;
    let fbFlag: boolean = isFixedBuffer ? true : false;
    let chFlag: boolean = isChannel ? true : false;
    let uFlag: boolean = isUnion ? true : false;
    let mFlag: boolean = isMap ? true : false;
    let unsFlag: boolean = isUnsigned ? true : false;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) {
        curr.ptr = ptr;
        curr.type = type;
        if (structName !== null && structName !== undefined) curr.structName = structName;
        if (isArray !== null && isArray !== undefined) curr.isArray = arrFlag;
        if (isString !== null && isString !== undefined) curr.isString = strFlag;
        if (isArena !== null && isArena !== undefined) curr.isArena = arenaFlag;
        if (isPool !== null && isPool !== undefined) curr.isPool = poolFlag;
        if (isFixedBuffer !== null && isFixedBuffer !== undefined) curr.isFixedBuffer = fbFlag;
        if (isChannel !== null && isChannel !== undefined) curr.isChannel = chFlag;
        if (isUnion !== null && isUnion !== undefined) curr.isUnion = uFlag;
        if (isMap !== null && isMap !== undefined) curr.isMap = mFlag;
        if (isUnsigned !== null && isUnsigned !== undefined) curr.isUnsigned = unsFlag;
        return;
      }
      curr = curr.next;
    }
    let sym = new LowererSymbol(name, ptr, type, structName, isArray, isString, isArena, isPool, isFixedBuffer, isChannel, isUnion, isMap, isUnsigned);
    sym.next = this.head;
    this.head = sym;
  }

  get(name: string): LowererSymbol {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) {
        return curr;
      }
      curr = curr.next;
    }
    return null;
  }
}

// --- Fonksiyon İmzaları (Dinamik parametre listesi - 8 parametre sınırı yok) ---

export class ParamTypeNode {
  typeStr: string;
  next: ParamTypeNode;

  constructor(typeStr: string) {
    this.typeStr = typeStr;
    this.next = null;
  }
}

export class FunctionSignature {
  name: string;
  paramHead: ParamTypeNode;
  paramTail: ParamTypeNode;
  paramCount: number;
  retType: string;
  structRetName: string;
  resultValueStruct: string;
  predicateTargetClass: string;
  isRetString: boolean;
  isRetUnion: boolean;
  isAbstract: boolean;
  isStatic: boolean;
  hasRest: boolean;
  hasStringRest: boolean;
  isEmitted: boolean;
  next: FunctionSignature;

  constructor(name: string, retType: string, structRetName?: string) {
    this.name = name;
    this.paramHead = null;
    this.paramTail = null;
    this.paramCount = 0;
    this.retType = retType;
    this.structRetName = structRetName ? structRetName : "";
    this.resultValueStruct = "";
    this.predicateTargetClass = "";
    this.isRetString = false;
    this.isRetUnion = false;
    this.isAbstract = false;
    this.isStatic = false;
    this.hasRest = false;
    this.hasStringRest = false;
    this.isEmitted = false;
    this.next = null;
  }

  addParam(typeStr: string): void {
    let node = new ParamTypeNode(typeStr);
    if (this.paramHead === null) {
      this.paramHead = node;
      this.paramTail = node;
    } else {
      this.paramTail.next = node;
      this.paramTail = node;
    }
    this.paramCount = this.paramCount + 1;
  }

  getParam(idx: number): string {
    if (idx < 0 || idx >= this.paramCount) return "";
    let curr = this.paramHead;
    let i: number = 0;
    while (curr !== null && i < idx) {
      curr = curr.next;
      i = i + 1;
    }
    return curr !== null ? curr.typeStr : "";
  }
}

export class FunctionRegistry {
  head: FunctionSignature;

  constructor() {
    this.head = null;
  }

  register(name: string, retType: string, structRetName?: string): FunctionSignature {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) {
        curr.retType = retType;
        if (structRetName !== null && structRetName !== undefined && structRetName.length > 0) {
          curr.structRetName = structRetName;
        }
        return curr;
      }
      curr = curr.next;
    }
    let sig = new FunctionSignature(name, retType, structRetName);
    sig.next = this.head;
    this.head = sig;
    return sig;
  }

  get(name: string): FunctionSignature {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) {
        return curr;
      }
      curr = curr.next;
    }
    return null;
  }

  findMethod(methodName: string): FunctionSignature {
    let curr = this.head;
    let mLen: number = methodName.length;
    while (curr !== null) {
      let len: number = curr.name.length;
      if (len > mLen + 1 && curr.name.charCodeAt(len - mLen - 1) === 95) { // '_'
        let matches: boolean = true;
        for (let i: number = 0; i < mLen; i++) {
          if (curr.name.charCodeAt(len - mLen + i) !== methodName.charCodeAt(i)) {
            matches = false;
            break;
          }
        }
        if (matches) return curr;
      }
      curr = curr.next;
    }
    return null;
  }
}

export class SpawnRunnerInfo {
  targetFnName: string;
  runnerName: string;
  hasArg: boolean;
  argType: string;
  next: SpawnRunnerInfo;

  constructor(targetFnName: string, runnerName: string, hasArg: boolean, argType: string) {
    this.targetFnName = targetFnName;
    this.runnerName = runnerName;
    this.hasArg = hasArg;
    this.argType = argType;
    this.next = null;
  }
}
