// std/dyn.ts
// RypeScript Opt-in Kısmi Dinamik Çalışma Ortamı:
//   - Tagged DynValue (undefined, null, bool, number, string, object, array)
//   - Hidden Classes / Shapes (DynShape transition tree, paylaşımlı shapeId)
//   - Prototip Zinciri (döngü korumalı setProto, shadowing, deleteOwn, freeze)
//   - Monomorphic Inline Cache (DynIC: hits/misses sayaçlı, protoEpoch güvenli)
//
// SAHİPLİK VE BELLEK KURALLARI:
//   1. DynContext tüm DynShape ve DynShapeTransition düğümlerinin sahibidir;
//      kapsam sonunda ctx.dispose() (veya `using ctx = new DynContext()`) çağrılmalıdır.
//   2. Her DynObject kendi 16-baytlık slot tamponunun sahibidir; nesne işi bitince
//      obj.dispose() çağrılmalıdır (prototipi serbest bırakmaz!).
//   3. Her DynArray kendi 16-baytlık eleman tamponunun sahibidir; arr.dispose()
//      çağrılmalıdır.
//   4. Statik class/struct/interface bellek düzenine ve rype.* lowering yoluna
//      hiçbir ek yük bindirmez (tamamen opt-in).

import { equals } from "./string.ts";

export const DYN_UNDEFINED: i32 = 0;
export const DYN_NULL: i32 = 1;
export const DYN_BOOL: i32 = 2;
export const DYN_NUMBER: i32 = 3;
export const DYN_STRING: i32 = 4;
export const DYN_OBJECT: i32 = 5;
export const DYN_ARRAY: i32 = 6;

const MAX_PROTO_DEPTH: i32 = 1024;

function writeI64At(base: pointer, i64Idx: i32, val: i64): void {
  let i32Idx: i32 = i64Idx * 2;
  let low: i32 = val as i32;
  let high: i32 = (val >> 32) as i32;
  ptr_write_i32(base, i32Idx, low);
  ptr_write_i32(base, i32Idx + 1, high);
}

function readI64At(base: pointer, i64Idx: i32): i64 {
  let i32Idx: i32 = i64Idx * 2;
  let low: i64 = (ptr_read_i32(base, i32Idx) as i64) & 0xFFFFFFFF;
  let high: i64 = ptr_read_i32(base, i32Idx + 1) as i64;
  return low | (high << 32);
}

// 16 baytlık slot düzeni:
//   bytes [0..3]  : tag (i32)
//   bytes [4..7]  : padding (0)
//   bytes [8..15] : payload (f64 / i64 / pointer)
function writeSlotValue(buf: pointer, slotIdx: i32, val: DynValue): void {
  let i32Base: i32 = slotIdx * 4;
  let i64Base: i32 = slotIdx * 2 + 1;
  if (val === null) {
    ptr_write_i32(buf, i32Base, DYN_UNDEFINED);
    ptr_write_i32(buf, i32Base + 1, 0);
    writeI64At(buf, i64Base, 0);
    return;
  }
  let t: i32 = val.tag;
  ptr_write_i32(buf, i32Base, t);
  ptr_write_i32(buf, i32Base + 1, 0);
  if (t === DYN_BOOL) {
    writeI64At(buf, i64Base, val.boolVal ? 1 : 0);
  } else if (t === DYN_NUMBER) {
    ptr_write_f64(buf, i64Base, val.numVal);
  } else if (t === DYN_STRING) {
    writeI64At(buf, i64Base, (val.strVal as pointer) as i64);
  } else if (t === DYN_OBJECT) {
    writeI64At(buf, i64Base, (val.objVal as pointer) as i64);
  } else if (t === DYN_ARRAY) {
    writeI64At(buf, i64Base, (val.arrVal as pointer) as i64);
  } else {
    writeI64At(buf, i64Base, 0);
  }
}

function readSlotValue(buf: pointer, slotIdx: i32): DynValue {
  let i32Base: i32 = slotIdx * 4;
  let i64Base: i32 = slotIdx * 2 + 1;
  let t: i32 = ptr_read_i32(buf, i32Base);
  if (t === DYN_NULL) return dynNull();
  if (t === DYN_BOOL) return dynBool(readI64At(buf, i64Base) !== 0);
  if (t === DYN_NUMBER) return dynNumber(ptr_read_f64(buf, i64Base));
  if (t === DYN_STRING) {
    let p: pointer = readI64At(buf, i64Base) as pointer;
    return dynString(p !== null ? (p as string) : "");
  }
  if (t === DYN_OBJECT) {
    let p: pointer = readI64At(buf, i64Base) as pointer;
    return dynObject(p as DynObject);
  }
  if (t === DYN_ARRAY) {
    let p: pointer = readI64At(buf, i64Base) as pointer;
    return dynArray(p as DynArray);
  }
  return dynUndefined();
}

function copySlotRaw(dst: pointer, dstIdx: i32, src: pointer, srcIdx: i32): void {
  let d32: i32 = dstIdx * 4;
  let s32: i32 = srcIdx * 4;
  ptr_write_i32(dst, d32, ptr_read_i32(src, s32));
  ptr_write_i32(dst, d32 + 1, 0);
  writeI64At(dst, dstIdx * 2 + 1, readI64At(src, srcIdx * 2 + 1));
}

export class DynShapeTransition {
  key: string;
  target: DynShape;
  next: DynShapeTransition;

  constructor(key: string, target: DynShape, next: DynShapeTransition) {
    this.key = key;
    this.target = target;
    this.next = next;
  }
}

export class DynShape {
  id: i32;
  parentId: i32;
  parent: DynShape;
  key: string;
  slotIndex: i32;
  fieldCount: i32;
  transitionsHead: DynShapeTransition;
  nextOwned: DynShape;

  constructor(id: i32, parent: DynShape, key: string, slotIndex: i32, fieldCount: i32) {
    this.id = id;
    this.parentId = parent !== null ? parent.id : -1;
    this.parent = parent;
    this.key = key;
    this.slotIndex = slotIndex;
    this.fieldCount = fieldCount;
    this.transitionsHead = null;
    this.nextOwned = null;
  }

  findTransition(key: string): DynShape {
    let curr = this.transitionsHead;
    while (curr !== null) {
      if (equals(curr.key, key)) {
        return curr.target;
      }
      curr = curr.next;
    }
    return null;
  }

  findSlot(key: string): i32 {
    let curr = this;
    while (curr !== null && curr.slotIndex >= 0) {
      if (equals(curr.key, key)) {
        return curr.slotIndex;
      }
      curr = curr.parent;
    }
    return -1;
  }

  disposeTransitions(): void {
    let curr = this.transitionsHead;
    while (curr !== null) {
      let nxt = curr.next;
      free(curr as pointer);
      curr = nxt;
    }
    this.transitionsHead = null;
  }
}

export class DynContext {
  rootShape: DynShape;
  allShapesHead: DynShape;
  nextShapeId: i32;
  protoEpoch: i32;

  constructor() {
    let root = new DynShape(0, null, "", -1, 0);
    this.rootShape = root;
    this.allShapesHead = root;
    this.nextShapeId = 1;
    this.protoEpoch = 1;
  }

  getOrAddTransition(shape: DynShape, key: string): DynShape {
    if (shape === null) return null;
    let existing = shape.findTransition(key);
    if (existing !== null) {
      return existing;
    }
    let newId: i32 = this.nextShapeId;
    this.nextShapeId = newId + 1;
    let child = new DynShape(newId, shape, key, shape.fieldCount, shape.fieldCount + 1);
    let tr = new DynShapeTransition(key, child, shape.transitionsHead);
    shape.transitionsHead = tr;
    child.nextOwned = this.allShapesHead;
    this.allShapesHead = child;
    return child;
  }

  bumpProtoEpoch(): void {
    this.protoEpoch = this.protoEpoch + 1;
  }

  // Tüm shape ve transition düğümlerini serbest bırakır (RAII `using` uyumlu).
  dispose(): void {
    let curr = this.allShapesHead;
    while (curr !== null) {
      let nxt = curr.nextOwned;
      curr.disposeTransitions();
      free(curr as pointer);
      curr = nxt;
    }
    this.allShapesHead = null;
    this.rootShape = null;
  }
}

export class DynValue {
  tag: i32;
  boolVal: boolean;
  numVal: f64;
  strVal: string;
  objVal: DynObject;
  arrVal: DynArray;

  constructor(tag: i32) {
    this.tag = tag;
    this.boolVal = false;
    this.numVal = 0.0;
    this.strVal = "";
    this.objVal = null;
    this.arrVal = null;
  }

  isUndefined(): boolean { return this.tag === DYN_UNDEFINED; }
  isNull(): boolean { return this.tag === DYN_NULL; }
  isBool(): boolean { return this.tag === DYN_BOOL; }
  isNumber(): boolean { return this.tag === DYN_NUMBER; }
  isString(): boolean { return this.tag === DYN_STRING; }
  isObject(): boolean { return this.tag === DYN_OBJECT; }
  isArray(): boolean { return this.tag === DYN_ARRAY; }

  asBool(): boolean { return this.tag === DYN_BOOL ? this.boolVal : false; }
  asNumber(): f64 { return this.tag === DYN_NUMBER ? this.numVal : 0.0; }
  asString(): string { return this.tag === DYN_STRING ? this.strVal : ""; }
  asObject(): DynObject { return this.tag === DYN_OBJECT ? this.objVal : null; }
  asArray(): DynArray { return this.tag === DYN_ARRAY ? this.arrVal : null; }
}

export function dynUndefined(): DynValue {
  return new DynValue(DYN_UNDEFINED);
}

export function dynNull(): DynValue {
  return new DynValue(DYN_NULL);
}

export function dynBool(v: boolean): DynValue {
  let dv = new DynValue(DYN_BOOL);
  dv.boolVal = v;
  return dv;
}

export function dynNumber(v: f64): DynValue {
  let dv = new DynValue(DYN_NUMBER);
  dv.numVal = v;
  return dv;
}

export function dynString(v: string): DynValue {
  let dv = new DynValue(DYN_STRING);
  dv.strVal = v;
  return dv;
}

export function dynObject(v: DynObject): DynValue {
  if (v === null) return dynNull();
  let dv = new DynValue(DYN_OBJECT);
  dv.objVal = v;
  return dv;
}

export function dynArray(v: DynArray): DynValue {
  if (v === null) return dynNull();
  let dv = new DynValue(DYN_ARRAY);
  dv.arrVal = v;
  return dv;
}

class DynKeyNode {
  key: string;
  slotIndex: i32;
  next: DynKeyNode;

  constructor(key: string, slotIndex: i32, next: DynKeyNode) {
    this.key = key;
    this.slotIndex = slotIndex;
    this.next = next;
  }
}

export class DynObject {
  ctx: DynContext;
  shape: DynShape;
  proto: DynObject;
  slots: pointer;
  slotCount: i32;
  slotCap: i32;
  frozen: boolean;
  isProto: boolean;

  constructor(ctx: DynContext, proto: DynObject) {
    this.ctx = ctx;
    this.shape = ctx !== null ? ctx.rootShape : null;
    this.proto = proto;
    if (proto !== null) {
      proto.isProto = true;
    }
    this.slots = null;
    this.slotCount = 0;
    this.slotCap = 0;
    this.frozen = false;
    this.isProto = false;
  }

  static create(ctx: DynContext, proto: DynObject): DynObject {
    return new DynObject(ctx, proto);
  }

  shapeId(): i32 {
    return this.shape !== null ? this.shape.id : -1;
  }

  isFrozen(): boolean {
    return this.frozen;
  }

  freeze(): void {
    this.frozen = true;
  }

  ensureSlotCap(needed: i32): boolean {
    if (needed <= this.slotCap && this.slots !== null) return true;
    let newCap: i32 = this.slotCap <= 0 ? 4 : this.slotCap * 2;
    if (newCap < needed) newCap = needed;
    let newBuf: pointer = malloc((newCap as i64) * 16);
    if (newBuf === null) return false;
    if (this.slots !== null) {
      for (let i: i32 = 0; i < this.slotCount; i = i + 1) {
        copySlotRaw(newBuf, i, this.slots, i);
      }
      free(this.slots);
    }
    this.slots = newBuf;
    this.slotCap = newCap;
    return true;
  }

  readSlot(slotIdx: i32): DynValue {
    if (this.slots === null || slotIdx < 0 || slotIdx >= this.slotCount) {
      return dynUndefined();
    }
    return readSlotValue(this.slots, slotIdx);
  }

  writeSlot(slotIdx: i32, val: DynValue): boolean {
    if (this.slots === null || slotIdx < 0 || slotIdx >= this.slotCount) {
      return false;
    }
    writeSlotValue(this.slots, slotIdx, val);
    return true;
  }

  hasOwn(key: string): boolean {
    if (this.shape === null) return false;
    return this.shape.findSlot(key) >= 0;
  }

  has(key: string): boolean {
    let curr = this;
    let depth: i32 = 0;
    while (curr !== null && depth < MAX_PROTO_DEPTH) {
      if (curr.hasOwn(key)) return true;
      curr = curr.proto;
      depth = depth + 1;
    }
    return false;
  }

  get(key: string): DynValue {
    let curr = this;
    let depth: i32 = 0;
    while (curr !== null && depth < MAX_PROTO_DEPTH) {
      if (curr.shape !== null) {
        let slotIdx: i32 = curr.shape.findSlot(key);
        if (slotIdx >= 0) {
          return curr.readSlot(slotIdx);
        }
      }
      curr = curr.proto;
      depth = depth + 1;
    }
    return dynUndefined();
  }

  // Kendi slotuna yazar veya shape transition yapar; prototipi mutasyona uğratmaz (shadowing).
  set(key: string, val: DynValue): boolean {
    if (this.frozen || this.ctx === null || this.shape === null) {
      return false;
    }
    let slotIdx: i32 = this.shape.findSlot(key);
    if (slotIdx >= 0) {
      return this.writeSlot(slotIdx, val);
    }
    let nextShape = this.ctx.getOrAddTransition(this.shape, key);
    if (nextShape === null) return false;
    if (!this.ensureSlotCap(nextShape.fieldCount)) return false;
    this.shape = nextShape;
    this.slotCount = nextShape.fieldCount;
    writeSlotValue(this.slots, nextShape.slotIndex, val);
    if (this.isProto) {
      this.ctx.bumpProtoEpoch();
    }
    return true;
  }

  // Döngüsel prototip zincirini reddeder; geçerliyse protoEpoch artırır.
  setProto(proto: DynObject): boolean {
    if (this.frozen || this.ctx === null) return false;
    let curr = proto;
    let depth: i32 = 0;
    while (curr !== null && depth < MAX_PROTO_DEPTH) {
      if (curr === this) return false;
      curr = curr.proto;
      depth = depth + 1;
    }
    if (depth >= MAX_PROTO_DEPTH) return false;
    this.proto = proto;
    if (proto !== null) {
      proto.isProto = true;
    }
    this.ctx.bumpProtoEpoch();
    return true;
  }

  // Kendi alanını kaldırır ve nesneyi yeni shape üzerine taşır (IC'ler otomatik geçersizleşir).
  deleteOwn(key: string): boolean {
    if (this.frozen || this.ctx === null || this.shape === null) return false;
    let oldSlot: i32 = this.shape.findSlot(key);
    if (oldSlot < 0) return false;

    // Insertion order korumak için tersine bağlı liste oluştur
    let listHead: DynKeyNode = null;
    let s = this.shape;
    while (s !== null && s.slotIndex >= 0) {
      if (!equals(s.key, key)) {
        listHead = new DynKeyNode(s.key, s.slotIndex, listHead);
      }
      s = s.parent;
    }

    let newShape = this.ctx.rootShape;
    let newCount: i32 = 0;
    let kn = listHead;
    while (kn !== null) {
      newShape = this.ctx.getOrAddTransition(newShape, kn.key);
      newCount = newCount + 1;
      kn = kn.next;
    }

    let newBuf: pointer = null;
    if (newCount > 0) {
      newBuf = malloc((newCount as i64) * 16);
      if (newBuf === null) {
        kn = listHead;
        while (kn !== null) {
          let nxt = kn.next;
          free(kn as pointer);
          kn = nxt;
        }
        return false;
      }
      let dstIdx: i32 = 0;
      kn = listHead;
      while (kn !== null) {
        copySlotRaw(newBuf, dstIdx, this.slots, kn.slotIndex);
        dstIdx = dstIdx + 1;
        kn = kn.next;
      }
    }

    kn = listHead;
    while (kn !== null) {
      let nxt = kn.next;
      free(kn as pointer);
      kn = nxt;
    }

    if (this.slots !== null) free(this.slots);
    this.slots = newBuf;
    this.slotCount = newCount;
    this.slotCap = newCount;
    this.shape = newShape;
    if (this.isProto) {
      this.ctx.bumpProtoEpoch();
    }
    return true;
  }

  dispose(): void {
    if (this.slots !== null) {
      free(this.slots);
      this.slots = null;
    }
    this.slotCount = 0;
    this.slotCap = 0;
  }
}

export class DynArray {
  data: pointer;
  length: i32;
  capacity: i32;

  constructor(initialCapacity?: i32) {
    let cap: i32 = initialCapacity;
    if (cap <= 0) cap = 8;
    let mem: pointer = malloc((cap as i64) * 16);
    if (mem === null) {
      this.data = null;
      this.length = 0;
      this.capacity = 0;
      return;
    }
    this.data = mem;
    this.length = 0;
    this.capacity = cap;
  }

  ensureCap(needed: i32): boolean {
    if (this.data !== null && needed <= this.capacity) return true;
    let newCap: i32 = this.capacity <= 0 ? 8 : this.capacity * 2;
    if (newCap < needed) newCap = needed;
    let newMem: pointer = malloc((newCap as i64) * 16);
    if (newMem === null) return false;
    if (this.data !== null) {
      for (let i: i32 = 0; i < this.length; i = i + 1) {
        copySlotRaw(newMem, i, this.data, i);
      }
      free(this.data);
    }
    this.data = newMem;
    this.capacity = newCap;
    return true;
  }

  push(val: DynValue): boolean {
    if (!this.ensureCap(this.length + 1)) return false;
    writeSlotValue(this.data, this.length, val);
    this.length = this.length + 1;
    return true;
  }

  pop(): DynValue {
    if (this.data === null || this.length <= 0) return dynUndefined();
    this.length = this.length - 1;
    return readSlotValue(this.data, this.length);
  }

  get(index: i32): DynValue {
    if (this.data === null || index < 0 || index >= this.length) return dynUndefined();
    return readSlotValue(this.data, index);
  }

  set(index: i32, val: DynValue): boolean {
    if (this.data === null || index < 0 || index >= this.length) return false;
    writeSlotValue(this.data, index, val);
    return true;
  }

  len(): i32 {
    return this.length;
  }

  dispose(): void {
    if (this.data !== null) {
      free(this.data);
      this.data = null;
    }
    this.length = 0;
    this.capacity = 0;
  }
}

// Monomorphic Inline Cache (O(1) slot erişimi, shapeId + protoEpoch guard'lı)
export class DynIC {
  valid: boolean;
  cachedKey: string;
  cachedShapeId: i32;
  cachedSlot: i32;
  cachedProtoEpoch: i32;
  cachedIsOwn: boolean;
  cachedOwner: DynObject;
  cachedOwnerShapeId: i32;
  hits: i64;
  misses: i64;

  constructor() {
    this.valid = false;
    this.cachedKey = "";
    this.cachedShapeId = -1;
    this.cachedSlot = -1;
    this.cachedProtoEpoch = -1;
    this.cachedIsOwn = false;
    this.cachedOwner = null;
    this.cachedOwnerShapeId = -1;
    this.hits = 0;
    this.misses = 0;
  }

  resetStats(): void {
    this.hits = 0;
    this.misses = 0;
  }

  get(obj: DynObject, key: string): DynValue {
    if (obj === null || obj.ctx === null || obj.shape === null) {
      this.misses = this.misses + 1;
      return dynUndefined();
    }
    let sid: i32 = obj.shape.id;
    let pe: i32 = obj.ctx.protoEpoch;
    if (this.valid && sid === this.cachedShapeId && equals(this.cachedKey, key)) {
      if (this.cachedIsOwn) {
        this.hits = this.hits + 1;
        return obj.readSlot(this.cachedSlot);
      }
      if (pe === this.cachedProtoEpoch && this.cachedOwner !== null && this.cachedOwner.shape !== null && this.cachedOwner.shape.id === this.cachedOwnerShapeId) {
        this.hits = this.hits + 1;
        return this.cachedOwner.readSlot(this.cachedSlot);
      }
    }

    // Slow path: prototip zincirini tara ve cache'i güncelle
    this.misses = this.misses + 1;
    let curr = obj;
    let depth: i32 = 0;
    while (curr !== null && depth < MAX_PROTO_DEPTH) {
      if (curr.shape !== null) {
        let slotIdx: i32 = curr.shape.findSlot(key);
        if (slotIdx >= 0) {
          this.valid = true;
          this.cachedKey = key;
          this.cachedShapeId = sid;
          this.cachedSlot = slotIdx;
          this.cachedProtoEpoch = pe;
          this.cachedIsOwn = depth === 0;
          this.cachedOwner = curr;
          this.cachedOwnerShapeId = curr.shape.id;
          return curr.readSlot(slotIdx);
        }
      }
      curr = curr.proto;
      depth = depth + 1;
    }
    this.valid = false;
    return dynUndefined();
  }

  set(obj: DynObject, key: string, val: DynValue): boolean {
    if (obj === null || obj.ctx === null || obj.shape === null || obj.frozen) {
      this.misses = this.misses + 1;
      return false;
    }
    if (this.valid && this.cachedIsOwn && obj.shape.id === this.cachedShapeId && equals(this.cachedKey, key)) {
      this.hits = this.hits + 1;
      return obj.writeSlot(this.cachedSlot, val);
    }

    this.misses = this.misses + 1;
    let ok: boolean = obj.set(key, val);
    if (ok && obj.shape !== null) {
      let slotIdx: i32 = obj.shape.findSlot(key);
      if (slotIdx >= 0) {
        this.valid = true;
        this.cachedKey = key;
        this.cachedShapeId = obj.shape.id;
        this.cachedSlot = slotIdx;
        this.cachedProtoEpoch = obj.ctx.protoEpoch;
        this.cachedIsOwn = true;
        this.cachedOwner = obj;
        this.cachedOwnerShapeId = obj.shape.id;
      }
    }
    return ok;
  }
}
