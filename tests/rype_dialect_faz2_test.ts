// tests/rype_dialect_faz2_test.ts
// RypeScript Custom MLIR Dialect (rype.*) Faz 2 doğrulama testi:
//  - rype.itable_call + devirtualization (somut interface + duck typing + polimorfik)
//  - rype.closure_make / rype.closure_call + rype-closure-opt (capture'sız, capture'lı, escaping)
//  - capture-env escape analysis (non-escaping env malloc -> alloca)
//  - rype-union-opt (union_unbox(union_box(tag, val), tag) katlama; farklı tag korunur)

import { console } from "std/io";
import { exit } from "std/process";

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    console.log("[FAIL]", msg);
    exit(1);
  }
}

interface Measurable {
  measure(): i32;
}

class Box implements Measurable {
  w: i32;
  h: i32;
  constructor(w: i32, h: i32) {
    this.w = w;
    this.h = h;
  }
  measure(): i32 {
    return this.w * this.h;
  }
}

// Yapısal alt tipleme (duck typing): implements yazılmadan Measurable sağlar
class Square {
  side: i32;
  constructor(s: i32) {
    this.side = s;
  }
  measure(): i32 {
    return this.side * this.side;
  }
}

// 1. Somut sınıfta interface çağrısı -> rype-devirtualize doğrudan Box_measure çağırır
function testDirectIfaceCall(): i32 {
  let m: Measurable = new Box(6, 7);
  return m.measure();
}

// 2. Duck-typed interface çağrısı -> rype-devirtualize doğrudan Square_measure çağırır
function testDuckIfaceCall(): i32 {
  let m: Measurable = new Square(5);
  return m.measure();
}

// 3. Gerçek polimorfik interface çağrısı -> Speaker_vcall_measure router korunur
function callPolyIface(m: Measurable): i32 {
  return m.measure();
}

// 4. Capture'sız closure -> rype-closure-opt doğrudan func.call @__lambda_* üretir
function testDirectNoCaptureClosure(): number {
  let dbl = (x: number): number => x * 2.0;
  return dbl(21.0);
}

// 5. Capture'lı closure (non-escaping) -> rype-closure-opt direct call + capture-env alloca!
function testDirectCaptureClosure(base: number): number {
  let factor: number = base;
  let mul = (x: number): number => x * factor;
  return mul(4.0);
}

// 6. Escaping closure -> fat-pointer ve heap capture-env korunur (use-after-return yok!)
function makeAdder(offset: number): (x: number) => number {
  let off: number = offset;
  return (x: number): number => x + off;
}

// 7. Union box/unbox katlama (i1, i32, f32, f64, ptr)
function testUnionFold(): i32 {
  let ub: boolean | string = true;
  assert((ub as boolean) === true, "union fold i1");

  let ui: i32 | string = 77;
  assert((ui as i32) === 77, "union fold i32");

  let f32In: f32 = 2.5 as f32;
  let uf32: f32 | string = f32In;
  assert(((uf32 as f32) as f64) === 2.5, "union fold f32");

  let uf64: f64 | string = 99.75;
  assert((uf64 as f64) === 99.75, "union fold f64");

  let us: i32 | string = "hello";
  assert((us as string).length === 5, "union fold string/ptr");
  return 0;
}

// 8. Farklı tag durumunda dynamic typeof / sayı dönüşümü bozulmamalı
function testUnionMismatchSafe(flag: boolean): number {
  let u: number | string = "metin";
  if (flag) {
    u = 12;
  }
  if (typeof u === "number") {
    return u + 30;
  }
  return 99;
}

export function main(): i32 {
  console.log("=== RYPE DIALECT FAZ 2 TEST SUITE ===");

  assert(testDirectIfaceCall() === 42, "direct iface call");
  assert(testDuckIfaceCall() === 25, "duck iface call");

  let b = new Box(3, 4);
  let s = new Square(6);
  assert(callPolyIface(b) === 12, "poly iface Box");
  assert(callPolyIface(s) === 36, "poly iface Square");

  assert(testDirectNoCaptureClosure() === 42.0, "direct no-capture closure");
  assert(testDirectCaptureClosure(10.5) === 42.0, "direct capture closure");

  let add10 = makeAdder(10.0);
  assert(add10(32.0) === 42.0, "escaping closure");

  testUnionFold();
  assert(testUnionMismatchSafe(true) === 42, "union dynamic number");
  assert(testUnionMismatchSafe(false) === 99, "union dynamic string");

  console.log("✓ TÜM RYPE DIALECT FAZ 2 TESTLERİ BAŞARIYLA GEÇTİ!");
  return 0;
}
