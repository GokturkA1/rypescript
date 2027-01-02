// tests/rype_dialect_test.ts
// RypeScript Custom MLIR Dialect (rype.*) Faz 1 doğrulama testi:
//  - rype.new + rype-escape-analysis (non-escaping -> alloca, escaping -> malloc, döngü içi -> malloc)
//  - rype.vcall + rype-devirtualize (somut sınıf -> doğrudan çağrı, polimorfik -> router)
//  - rype.union_box / rype.union_unbox (i1, i32, f32, f64, string/ptr)

import { console } from "std/io";
import { exit } from "std/process";

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    console.log("[FAIL]", msg);
    exit(1);
  }
}

class Animal {
  tag: i32;
  constructor(t: i32) {
    this.tag = t;
  }
  speak(): i32 {
    return this.tag;
  }
}

class Dog extends Animal {
  bonus: i32;
  constructor(t: i32, b: i32) {
    super(t);
    this.bonus = b;
  }
  override speak(): i32 {
    return this.tag + this.bonus;
  }
}

class Cat extends Animal {
  constructor(t: i32) {
    super(t);
  }
  override speak(): i32 {
    return this.tag * 10;
  }
}

// 1. Non-escaping nesne + monomorphic sanal çağrı:
//    rype-devirtualize: Dog_speak doğrudan çağrıya dönüşmeli
//    rype-escape-analysis: rype.new -> entry-block llvm.alloca (malloc yok!)
function testNonEscapingDevirt(): i32 {
  let d: Animal = new Dog(10, 32);
  return d.speak();
}

// 2. Escaping nesne: return edildiği için heap (malloc) üzerinde kalmalı (use-after-return yok!)
function makeEscapingDog(t: i32, b: i32): Dog {
  let d = new Dog(t, b);
  return d;
}

// 3. Gerçek polimorfik sanal çağrı: taban sınıf parametresi -> vcall router kullanmalı
function callPolymorphic(a: Animal): i32 {
  return a.speak();
}

// 4. Döngü içi tahsis: stack overflow olmamalı (loop guard ile malloc korunur)
function testLoopAlloc(n: i32): i32 {
  let total: i32 = 0;
  let i: i32 = 0;
  while (i < n) {
    let tmp = new Dog(1, 2);
    total = total + tmp.bonus;
    i = i + 1;
  }
  return total;
}

// 5. Tagged Union box / unbox (i1, i32, f32, f64, string)
function testUnionRoundtrip(): i32 {
  let ub: boolean | string = true;
  let bVal: boolean = ub as boolean;
  assert(bVal === true, "union i1 unbox");

  let ui: i32 | string = 42;
  let iVal: i32 = ui as i32;
  assert(iVal === 42, "union i32 unbox");

  let f32In: f32 = 3.5 as f32;
  let uf32: f32 | string = f32In;
  let f32Out: f32 = uf32 as f32;
  assert((f32Out as f64) === 3.5, "union f32 unbox");

  let uf64: f64 | string = 123.25;
  let f64Out: f64 = uf64 as f64;
  assert(f64Out === 123.25, "union f64 unbox");

  let us: i32 | string = "rype";
  let sOut: string = us as string;
  assert(sOut.length === 4, "union string/ptr unbox");
  return 0;
}

export function main(): i32 {
  console.log("=== RYPE DIALECT TEST SUITE ===");

  assert(testNonEscapingDevirt() === 42, "non-escaping devirt");

  let esc = makeEscapingDog(5, 7);
  assert(esc.speak() === 12, "escaping Dog");

  let cat = new Cat(4);
  assert(callPolymorphic(esc) === 12, "polymorphic Dog");
  assert(callPolymorphic(cat) === 40, "polymorphic Cat");

  assert(testLoopAlloc(20000) === 40000, "loop allocation no stack overflow");

  testUnionRoundtrip();

  console.log("✓ TÜM RYPE DIALECT TESTLERİ BAŞARIYLA GEÇTİ!");
  return 0;
}
