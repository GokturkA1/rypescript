// benchmarks/fib_recursion.ts
// Özyinelemeli Fibonacci çağrı ve dal tahmini benchmark'ı.

import { console } from "../src/std/index.ts";

function fib(n: i32): i32 {
  if (n <= 1) return n;
  return fib(n - 1) + fib(n - 2);
}

function main(): i32 {
  let res: i32 = fib(38);
  console.log(res);
  return 0;
}
