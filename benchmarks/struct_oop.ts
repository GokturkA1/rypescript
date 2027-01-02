// benchmarks/struct_oop.ts
// Sınıf, kalıtım, sanal metot çağrısı (vtable) ve nesne erişimi benchmark'ı.

import { console } from "../src/std/index.ts";

class Accumulator {
  factor: i64;

  constructor(factor: i64) {
    this.factor = factor;
  }

  step(x: i64): i64 {
    return x * this.factor;
  }
}

class BiasedAccumulator extends Accumulator {
  bias: i64;

  constructor(factor: i64, bias: i64) {
    super(factor);
    this.bias = bias;
  }

  override step(x: i64): i64 {
    return (x * this.factor + this.bias) & 0xFFFFF;
  }
}

function compute(acc: Accumulator, n: i64): i64 {
  let sum: i64 = 0;
  for (let i: i64 = 0; i < n; i++) {
    sum = sum + acc.step(i);
  }
  return sum;
}

function main(): i32 {
  let a = new BiasedAccumulator(31, 17);
  let res: i64 = compute(a, 20000000);
  console.log(res);
  return 0;
}
