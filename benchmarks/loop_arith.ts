// benchmarks/loop_arith.ts
// Sayısal döngü, döngü-değişmezi (LICM), CSE ve fonksiyon inlining benchmark'ı.

import { console } from "../src/std/index.ts";

@inline
function mix(x: number, k: number): number {
  let a: number = x * 1.000001 + k;
  let b: number = k * 3.0 + 7.0;
  return a + b * 0.5 - k * 1.5;
}

function runKernel(iters: number, seed: number): number {
  let acc: number = 0.0;
  let base: number = seed * 17.0 + 3.0;
  for (let i: number = 0; i < iters; i++) {
    let inv: number = (base * 2.5 + 11.0) / 3.0;
    acc = acc + mix(i as number, inv) * 0.000001;
    if (acc > 1000000.0) {
      acc = acc - 1000000.0;
    }
  }
  return acc;
}

function main(): i32 {
  let total: number = runKernel(20000000, 13.0);
  let check: i64 = (total * 100.0) as i64;
  console.log(check);
  return 0;
}
