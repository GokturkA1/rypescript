// playground/test_main_override.ts
import { console } from "../src/std/index.ts";

interface Calculator {
  add(a: number, b: number): number;
}

class FastCalc implements Calculator {
  add(a: number, b: number): number {
    return a + b;
  }
}

function computeSum(calc: Calculator, x: number, y: number): number {
  return calc.add(x, y);
}

// User-defined main entry point (Scenario A: overrides compiler auto wrapper)
function main(): number {
  console.log("=== RTS Main Function Entry Override Test ===");
  const c: Calculator = new FastCalc();
  const sum: number = computeSum(c, 25.0, 17.0);
  console.log("Polymorphic sum in custom main:");
  console.log(sum);

  if (sum === 42.0) {
    console.log("Main override test passed!");
    return 0;
  } else {
    console.log("Main override test failed!");
    return 1;
  }
}
