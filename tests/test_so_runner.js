// playground/test_so_runner.js
import { dlopen } from "node:ffi";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const soPath = process.env.RYPESCRIPT_TEST_SO || path.resolve(__dirname, "../bin/libmath.so");

console.log(`[SO Test] libmath.so yükleniyor: ${soPath}`);
const { functions } = dlopen(soPath, {
  add: { arguments: ["f64", "f64"], return: "f64" },
  multiply: { arguments: ["f64", "f64"], return: "f64" },
});

const sum = functions.add(15.5, 24.5);
console.log(`[SO Test] add(15.5, 24.5) = ${sum}`);
if (sum !== 40) throw new Error(`Beklenen 40, alınan: ${sum}`);

const prod = functions.multiply(6, 7);
console.log(`[SO Test] multiply(6, 7) = ${prod}`);
if (prod !== 42) throw new Error(`Beklenen 42, alınan: ${prod}`);

console.log("✓ Shared Object (.so) FFI Testi Başarıyla Geçti!\n");
