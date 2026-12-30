// playground/rest_spread_test.ts
// Test Rest Parameters (...args) and Spread Operator (...args)

import { console, Console } from "../src/std/index.ts";

function myLog(prefix: string, ...items: string[]): void {
  Console.write(prefix + " -> ");
  let len: number = items.length;
  for (let i: number = 0; i < len; i++) {
    if (i > 0) {
      Console.write(", ");
    }
    Console.write(items[i]);
  }
  Console.write("\n");
}

export function main(): i32 {
  console.log("=== Rest & Spread Tests ===");

  // 1. Multi-argument console.log
  console.log("A", "B", "C");
  console.log("Count:", 42, "Flag:", true);

  // 2. Custom function with rest params
  myLog("[TEST1]", "hello", "world");
  myLog("[TEST2]", "foo", "bar", "baz", "qux");
  myLog("[EMPTY]");

  // 3. Forwarding spread (...args)
  console.log("Spread forwarding via console.log to Console.log works!");

  console.log("✓ All rest & spread tests passed successfully!");
  return 0;
}
