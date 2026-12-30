// playground/test_closures.ts
import { console } from "../src/std/index.ts";

type UnaryFn = (x: number) => number;
type BinaryFn = (a: number, b: number) => number;

function makeAdder(x: number): (y: number) => number {
  return (y: number) => x + y;
}

function makeMultiplier(factor: number): (val: number) => number {
  return (val: number) => val * factor;
}

function makeLinear(m: number, b: number): (x: number) => number {
  return (x: number) => m * x + b;
}

function applyUnary(fn: UnaryFn, val: number): number {
  return fn(val);
}

function applyBinary(fn: BinaryFn, a: number, b: number): number {
  return fn(a, b);
}

function topLevelSquare(x: number): number {
  return x * x;
}

function topLevelAdd(a: number, b: number): number {
  return a + b;
}

interface Worker {
  transform: UnaryFn;
}

function runClosureTests(): number {
  console.log("=== STEP 3 TEST: Capture-Supported Real Closures (Fat Pointer Architecture) ===");

  // 1. Temel Tek Değişken Kapsayan Closure (Currying: makeAdder)
  const add5 = makeAdder(5);
  const r1 = add5(10);
  console.log("add5(10):", r1);
  if (r1 != 15) {
    console.log("HATA: add5(10) != 15");
    return 1;
  }

  const add100 = makeAdder(100);
  const r2 = add100(25);
  console.log("add100(25):", r2);
  if (r2 != 125) {
    console.log("HATA: add100(25) != 125");
    return 1;
  }

  // 2. Çarpan Closure'ı
  const triple = makeMultiplier(3);
  const r3 = triple(7);
  console.log("triple(7):", r3);
  if (r3 != 21) {
    console.log("HATA: triple(7) != 21");
    return 1;
  }

  // 3. Çoklu Serbest Değişken Kapsama (m * x + b)
  const line = makeLinear(4, 10);
  const r4 = line(5); // 4 * 5 + 10 = 30
  console.log("line(5) [4*5 + 10]:", r4);
  if (r4 != 30) {
    console.log("HATA: line(5) != 30");
    return 1;
  }

  // 4. Higher-Order Fonksiyonuna Closure Gönderme
  const r5 = applyUnary(add5, 20); // 20 + 5 = 25
  console.log("applyUnary(add5, 20):", r5);
  if (r5 != 25) {
    console.log("HATA: applyUnary(add5, 20) != 25");
    return 1;
  }

  // 5. Higher-Order Fonksiyona Stateless Lambda Gönderme
  const r6 = applyUnary((x: number) => x * 4, 8); // 8 * 4 = 32
  console.log("applyUnary((x) => x * 4, 8):", r6);
  if (r6 != 32) {
    console.log("HATA: applyUnary((x) => x * 4, 8) != 32");
    return 1;
  }

  // 6. Higher-Order Fonksiyona Top-Level Fonksiyon Gönderme (Thunk ile Fat Pointer Sarmalama)
  const r7 = applyUnary(topLevelSquare, 6); // 6 * 6 = 36
  console.log("applyUnary(topLevelSquare, 6):", r7);
  if (r7 != 36) {
    console.log("HATA: applyUnary(topLevelSquare, 6) != 36");
    return 1;
  }

  const r8 = applyBinary(topLevelAdd, 40, 2); // 42
  console.log("applyBinary(topLevelAdd, 40, 2):", r8);
  if (r8 != 42) {
    console.log("HATA: applyBinary(topLevelAdd, 40, 2) != 42");
    return 1;
  }

  // 7. Doğrudan Çağrı (Currying zinciri: makeAdder(20)(30))
  const r9 = makeAdder(20)(30); // 50
  console.log("makeAdder(20)(30):", r9);
  if (r9 != 50) {
    console.log("HATA: makeAdder(20)(30) != 50");
    return 1;
  }

  // 8. Struct / Interface İçinde Closure Saklama ve Çağırma
  const w: Worker = { transform: triple };
  const r10 = w.transform(9); // 9 * 3 = 27
  console.log("w.transform(9):", r10);
  if (r10 != 27) {
    console.log("HATA: w.transform(9) != 27");
    return 1;
  }

  console.log("=== ALL CLOSURE TESTS PASSED SUCCESSFULLY! ===");
  return 0;
}

runClosureTests();
