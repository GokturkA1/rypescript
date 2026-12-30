// playground/test_main_noentry_full.ts
import { console } from "../src/std/index.ts";

@noentry
function main(): number {
  console.log("Called @noentry main as normal function");
  return 100;
}

const v: number = main();
if (v === 100.0) {
  console.log("@noentry test passed!");
}
