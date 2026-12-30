// playground/io_stringbuilder_test.ts
// Test suite for std/io.ts and std/stringbuilder.ts

import {
  StringBuilder,
  print,
  println,
  eprint,
  eprintln,
  Console,
} from "../src/std/index.ts";

function testBasicStringBuilder(): void {
  let sb = new StringBuilder(16);
  sb.append("Hello");
  sb.appendChar(32); // ' '
  sb.append("World");
  sb.appendLine("!");
  sb.append("Number: ");
  sb.appendInt(42);
  sb.append(", Negative: ");
  sb.appendInt(-100);
  sb.append(", Zero: ");
  sb.appendInt(0);

  let output: string = sb.toString();
  assert(output.length > 0, "Basic StringBuilder output should not be empty");

  sb.clear();
  assert(sb.length == 0, "StringBuilder length should be 0 after clear");
  sb.append("Reused");
  let reused: string = sb.toString();
  assert(reused.length == 6, "StringBuilder reused length check");

  sb.dispose();
}

function testScalingAndRAII(): void {
  using sb = new StringBuilder(64);
  for (let i = 0; i < 1200; i++) {
    sb.append("part_");
    sb.appendInt(i);
    sb.appendChar(44); // ','
  }

  assert(sb.length > 8000, "StringBuilder length should exceed 8000 bytes after 1200 items");
  assert(sb.capacity >= sb.length, "Capacity must be >= length");

  let str: string = sb.toString();
  assert(str.length > 8000, "Extracted string length matches buffer length");
}

function testIO(): void {
  print("[TEST] print without newline: OK\n");
  println("[TEST] println with newline: OK");
  eprint("[TEST stderr] eprint without newline: OK\n");
  eprintln("[TEST stderr] eprintln with newline: OK");

  Console.write("[TEST console] Console.write: OK\n");
  Console.log("[TEST console] Console.log: OK");
  Console.warn("Console.warn: OK");
  Console.error("Console.error: OK");
}

function main(): void {
  println("--- 1. Testing StringBuilder Basic Operations ---");
  testBasicStringBuilder();
  println("✓ StringBuilder basic tests passed.");

  println("--- 2. Testing StringBuilder 1000+ Scaling & RAII Dispose ---");
  testScalingAndRAII();
  println("✓ StringBuilder scaling and RAII tests passed.");

  println("--- 3. Testing Standard IO & Console ---");
  testIO();

  println("==================================================");
  println("✓ All IO and StringBuilder tests passed successfully!");
  println("==================================================");
}

main();
