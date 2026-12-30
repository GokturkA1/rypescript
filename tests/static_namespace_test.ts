// playground/static_namespace_test.ts
import { console } from "../src/std/index.ts";

class MathOps {
  static count: number = 10;
  static multiplier: number = 2;
  baseVal: number;

  constructor(val: number) {
    this.baseVal = val;
  }

  static add(a: number, b: number): number {
    return a + b;
  }

  static calc(x: number): number {
    return MathOps.add(x, MathOps.count) * MathOps.multiplier;
  }

  getInstanceVal(): number {
    return this.baseVal;
  }
}

namespace Geometry {
  export const PI = 3.14;

  export function circleArea(r: number): number {
    return PI * r * r;
  }
}

namespace Utils {
  export const factor = 3;

  export function multiply(x: number): number {
    return x * factor;
  }

  export function chain(x: number): number {
    return multiply(multiply(x));
  }
}

namespace Outer {
  export namespace Inner {
    export const deepValue = 100;

    export function getDeepValue(): number {
      return deepValue + 1;
    }
  }
}

namespace Tools {
  export class Counter {
    static step: number = 5;
    current: number;

    constructor(initial: number) {
      this.current = initial;
    }

    static getStep(): number {
      return Counter.step;
    }

    increment(): number {
      this.current += Counter.step;
      return this.current;
    }
  }
}

function main(): number {
  console.log("=== Testing Static Class Members ===");

  // 1. Static field read
  console.log("MathOps.count initial:", MathOps.count);
  if (MathOps.count !== 10) {
    console.log("FAIL: MathOps.count !== 10");
    return 1;
  }

  // 2. Static field write & update
  MathOps.count = 20;
  console.log("MathOps.count after assignment:", MathOps.count);
  if (MathOps.count !== 20) {
    console.log("FAIL: MathOps.count !== 20");
    return 2;
  }

  MathOps.count++;
  console.log("MathOps.count after increment:", MathOps.count);
  if (MathOps.count !== 21) {
    console.log("FAIL: MathOps.count !== 21");
    return 3;
  }

  // 3. Static method call
  const sum = MathOps.add(15, 25);
  console.log("MathOps.add(15, 25):", sum);
  if (sum !== 40) {
    console.log("FAIL: MathOps.add !== 40");
    return 4;
  }

  // 4. Static method calling other static methods/fields
  const calcRes = MathOps.calc(9); // (9 + 21) * 2 = 60
  console.log("MathOps.calc(9):", calcRes);
  if (calcRes !== 60) {
    console.log("FAIL: MathOps.calc !== 60");
    return 5;
  }

  // 5. Instance member co-existence
  const inst = new MathOps(99);
  console.log("inst.getInstanceVal():", inst.getInstanceVal());
  if (inst.getInstanceVal() !== 99) {
    console.log("FAIL: inst.getInstanceVal() !== 99");
    return 6;
  }

  console.log("=== Testing Namespaces ===");

  // 6. Namespace variable read
  console.log("Geometry.PI:", Geometry.PI);
  if (Geometry.PI !== 3.14) {
    console.log("FAIL: Geometry.PI !== 3.14");
    return 7;
  }

  // 7. Namespace function call
  const area = Geometry.circleArea(2);
  console.log("Geometry.circleArea(2):", area);
  if (area !== 12.56) {
    console.log("FAIL: Geometry.circleArea !== 12.56");
    return 8;
  }

  // 8. Namespace internal function and variable chaining
  const chainRes = Utils.chain(2); // 2 * 3 * 3 = 18
  console.log("Utils.chain(2):", chainRes);
  if (chainRes !== 18) {
    console.log("FAIL: Utils.chain !== 18");
    return 9;
  }

  console.log("=== Testing Nested Namespaces ===");

  // 9. Nested namespace constant & function
  console.log("Outer.Inner.deepValue:", Outer.Inner.deepValue);
  if (Outer.Inner.deepValue !== 100) {
    console.log("FAIL: Outer.Inner.deepValue !== 100");
    return 10;
  }

  const deepRes = Outer.Inner.getDeepValue();
  console.log("Outer.Inner.getDeepValue():", deepRes);
  if (deepRes !== 101) {
    console.log("FAIL: Outer.Inner.getDeepValue() !== 101");
    return 11;
  }

  console.log("=== Testing Class inside Namespace ===");

  // 10. Class inside namespace static and instance methods
  console.log("Tools.Counter.step:", Tools.Counter.step);
  if (Tools.Counter.step !== 5) {
    console.log("FAIL: Tools.Counter.step !== 5");
    return 12;
  }

  const stepVal = Tools.Counter.getStep();
  console.log("Tools.Counter.getStep():", stepVal);
  if (stepVal !== 5) {
    console.log("FAIL: Tools.Counter.getStep() !== 5");
    return 13;
  }

  const counter = new Tools.Counter(10);
  const incRes = counter.increment();
  console.log("counter.increment():", incRes);
  if (incRes !== 15) {
    console.log("FAIL: counter.increment() !== 15");
    return 14;
  }

  console.log("ALL STATIC & NAMESPACE TESTS PASSED SUCCESSFULLY!");
  return 0;
}
