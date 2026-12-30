// playground/test_napi_runner.js
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const addonPath = process.env.RYPESCRIPT_TEST_NODE || path.resolve(__dirname, "../bin/napi_addon.node");

const require = createRequire(import.meta.url);
console.log(`[N-API Test] Modül yükleniyor: ${addonPath}`);

try {
  const addon = require(addonPath);
  console.log("[N-API Test] Yüklenen addon metotları:", Object.keys(addon));

  const sum = addon.add(10, 20);
  console.log(`[N-API Test] add(10, 20) = ${sum}`);
  if (sum !== 30) throw new Error(`Beklenen 30, alınan: ${sum}`);

  const f10 = addon.fib(10);
  console.log(`[N-API Test] fib(10) = ${f10}`);
  if (f10 !== 55) throw new Error(`Beklenen 55, alınan: ${f10}`);

  const greeting = addon.greet("Dünya");
  console.log(`[N-API Test] greet('Dünya') = "${greeting}"`);
  if (!greeting.includes("Dünya")) throw new Error(`Beklenen "Merhaba Dünya", alınan: ${greeting}`);

  console.log("✓ Node.js N-API (.node) Testi Başarıyla Geçti!\n");
} catch (err) {
  console.error("[N-API Test Hatası]:", err);
  process.exit(1);
}
