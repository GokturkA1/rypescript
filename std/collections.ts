// std/collections.ts
// RypeScript Standart Kütüphanesi - Dinamik Koleksiyonlar (RAII `using` uyumlu)

function writeI64Slot(base: pointer, idx: i64, val: i64): void {
  let i32Idx: i32 = (idx * 2) as i32;
  let low: i32 = val as i32;
  let high: i32 = (val >> 32) as i32;
  ptr_write_i32(base, i32Idx, low);
  ptr_write_i32(base, i32Idx + 1, high);
}

function readI64Slot(base: pointer, idx: i64): i64 {
  let i32Idx: i32 = (idx * 2) as i32;
  let low: i64 = (ptr_read_i32(base, i32Idx) as i64) & 0xFFFFFFFF;
  let high: i64 = ptr_read_i32(base, i32Idx + 1) as i64;
  return low | (high << 32);
}

export class IntVec {
  data: pointer;
  length: i64;
  capacity: i64;

  constructor(initialCapacity?: i64) {
    let cap: i64 = initialCapacity;
    if (cap <= 0) cap = 8;
    let mem: pointer = malloc(cap * 8);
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

  ensureCapacity(needed: i64): boolean {
    if (this.data === null || needed <= this.capacity) return this.data !== null;
    let newCap: i64 = this.capacity * 2;
    if (newCap < needed) newCap = needed;
    let newMem: pointer = malloc(newCap * 8);
    if (newMem === null) return false;
    for (let i: i64 = 0; i < this.length; i = i + 1) {
      writeI64Slot(newMem, i, readI64Slot(this.data, i));
    }
    free(this.data);
    this.data = newMem;
    this.capacity = newCap;
    return true;
  }

  push(val: i64): boolean {
    if (!this.ensureCapacity(this.length + 1)) return false;
    writeI64Slot(this.data, this.length, val);
    this.length = this.length + 1;
    return true;
  }

  pop(): i64 {
    if (this.data === null || this.length <= 0) return 0;
    this.length = this.length - 1;
    return readI64Slot(this.data, this.length);
  }

  get(index: i64): i64 {
    if (this.data === null || index < 0 || index >= this.length) return 0;
    return readI64Slot(this.data, index);
  }

  set(index: i64, val: i64): boolean {
    if (this.data === null || index < 0 || index >= this.length) return false;
    writeI64Slot(this.data, index, val);
    return true;
  }

  len(): i64 {
    return this.length;
  }

  clear(): void {
    this.length = 0;
  }

  dispose(): void {
    if (this.data !== null) {
      free(this.data);
      this.data = null;
      this.length = 0;
      this.capacity = 0;
    }
  }
}

export class F64Vec {
  data: pointer;
  length: i64;
  capacity: i64;

  constructor(initialCapacity?: i64) {
    let cap: i64 = initialCapacity;
    if (cap <= 0) cap = 8;
    let mem: pointer = malloc(cap * 8);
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

  ensureCapacity(needed: i64): boolean {
    if (this.data === null || needed <= this.capacity) return this.data !== null;
    let newCap: i64 = this.capacity * 2;
    if (newCap < needed) newCap = needed;
    let newMem: pointer = malloc(newCap * 8);
    if (newMem === null) return false;
    for (let i: i64 = 0; i < this.length; i = i + 1) {
      ptr_write_f64(newMem, i as i32, ptr_read_f64(this.data, i as i32));
    }
    free(this.data);
    this.data = newMem;
    this.capacity = newCap;
    return true;
  }

  push(val: f64): boolean {
    if (!this.ensureCapacity(this.length + 1)) return false;
    ptr_write_f64(this.data, this.length as i32, val);
    this.length = this.length + 1;
    return true;
  }

  pop(): f64 {
    if (this.data === null || this.length <= 0) return 0.0;
    this.length = this.length - 1;
    return ptr_read_f64(this.data, this.length as i32);
  }

  get(index: i64): f64 {
    if (this.data === null || index < 0 || index >= this.length) return 0.0;
    return ptr_read_f64(this.data, index as i32);
  }

  set(index: i64, val: f64): boolean {
    if (this.data === null || index < 0 || index >= this.length) return false;
    ptr_write_f64(this.data, index as i32, val);
    return true;
  }

  len(): i64 {
    return this.length;
  }

  clear(): void {
    this.length = 0;
  }

  dispose(): void {
    if (this.data !== null) {
      free(this.data);
      this.data = null;
      this.length = 0;
      this.capacity = 0;
    }
  }
}

export class StringVec {
  data: pointer;
  length: i64;
  capacity: i64;

  constructor(initialCapacity?: i64) {
    let cap: i64 = initialCapacity;
    if (cap <= 0) cap = 8;
    let mem: pointer = malloc(cap * 8);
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

  ensureCapacity(needed: i64): boolean {
    if (this.data === null || needed <= this.capacity) return this.data !== null;
    let newCap: i64 = this.capacity * 2;
    if (newCap < needed) newCap = needed;
    let newMem: pointer = malloc(newCap * 8);
    if (newMem === null) return false;
    for (let i: i64 = 0; i < this.length; i = i + 1) {
      writeI64Slot(newMem, i, readI64Slot(this.data, i));
    }
    free(this.data);
    this.data = newMem;
    this.capacity = newCap;
    return true;
  }

  push(val: string): boolean {
    if (!this.ensureCapacity(this.length + 1)) return false;
    writeI64Slot(this.data, this.length, val as i64);
    this.length = this.length + 1;
    return true;
  }

  pop(): string {
    if (this.data === null || this.length <= 0) return "";
    this.length = this.length - 1;
    let p: pointer = readI64Slot(this.data, this.length) as pointer;
    if (p === null) return "";
    return p as string;
  }

  get(index: i64): string {
    if (this.data === null || index < 0 || index >= this.length) return "";
    let p: pointer = readI64Slot(this.data, index) as pointer;
    if (p === null) return "";
    return p as string;
  }

  set(index: i64, val: string): boolean {
    if (this.data === null || index < 0 || index >= this.length) return false;
    writeI64Slot(this.data, index, val as i64);
    return true;
  }

  len(): i64 {
    return this.length;
  }

  clear(): void {
    this.length = 0;
  }

  dispose(): void {
    if (this.data !== null) {
      free(this.data);
      this.data = null;
      this.length = 0;
      this.capacity = 0;
    }
  }
}
