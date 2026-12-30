// playground/test_wasm_runner.js
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wasmPath = process.env.RYPESCRIPT_TEST_WASM || path.resolve(__dirname, "../bin/math.wasm");

console.log(`[Wasm Test] math.wasm yükleniyor: ${wasmPath}`);
const wasmBytes = fs.readFileSync(wasmPath);
const wasmModule = await WebAssembly.instantiate(wasmBytes, { env: {} });

const { add, multiply } = wasmModule.instance.exports;

console.log(`[Wasm Test] Export edilen semboller:`, Object.keys(wasmModule.instance.exports));

const sum = add(100, 250);
console.log(`[Wasm Test] add(100, 250) = ${sum}`);
if (sum !== 350) throw new Error(`Beklenen 350, alınan: ${sum}`);

const prod = multiply(8, 9);
console.log(`[Wasm Test] multiply(8, 9) = ${prod}`);
if (prod !== 72) throw new Error(`Beklenen 72, alınan: ${prod}`);

console.log("✓ WebAssembly (.wasm) Testi Başarıyla Geçti!\n");
