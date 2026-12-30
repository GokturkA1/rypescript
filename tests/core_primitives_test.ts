// playground/core_primitives_test.ts
// RypeScript Çekirdek Primitifleri Doğrulama Testi:
// 1. main(args: string[]) CLI argümanları
// 2. pointer <-> integer (i64 / usize) dönüşümleri
// 3. Ham bellek okuma/yazma (ptr_read_*, ptr_write_*, ptr_add)
// 4. Karakter bayt dönüşümleri (str.charCodeAt, String.fromCharCode)
// 5. exit(code) / process.exit(code)

import { console, exit } from "../src/std/index.ts";

function assert(condition: bool, message: string): void {
  if (!condition) {
    console.log("[FAIL] Assert failed:", message);
    exit(1);
  }
}

export function main(args: string[]): i32 {
  console.log("=== 1. CLI ARGÜMAN TESTİ ===");
  console.log("Argüman sayısı (argc):", args.length);
  assert(args.length >= 1, "args.length en az 1 (program adı) olmalıdır");
  console.log("Program adı (args[0]):", args[0]);

  for (let i = 0; i < args.length; i++) {
    console.log(`  arg[${i}] =`, args[i]);
  }

  console.log("\n=== 2. POINTER <-> INTEGER DÖNÜŞÜM TESTİ ===");
  let raw: pointer = malloc(32);
  assert((raw as i64) !== 0, "malloc başarısız olmamalı");

  let addr: i64 = raw as i64;
  let rawAgain: pointer = addr as pointer;
  let addrAgain: i64 = rawAgain as i64;
  assert(addr === addrAgain, "Pointer <-> i64 roundtrip eşit olmalı");

  let addrUsize: usize = raw as usize;
  let rawUsize: pointer = addrUsize as pointer;
  assert((rawUsize as i64) === addr, "Pointer <-> usize roundtrip eşit olmalı");
  console.log("[OK] Pointer <-> Integer dönüşümleri başarılı. Adres:", addr);

  console.log("\n=== 3. HAM BELLEK VE POINTER ARİTMETİĞİ TESTİ ===");
  // Byte testleri
  ptr_write_u8(raw, 0, 72);  // 'H'
  ptr_write_u8(raw, 1, 105); // 'i'
  ptr_write_u8(raw, 2, 0);   // null terminator
  let b0 = ptr_read_u8(raw, 0);
  let b1 = ptr_read_u8(raw, 1);
  let b2 = ptr_read_u8(raw, 2);
  assert(b0 === 72, "b0 === 72 ('H')");
  assert(b1 === 105, "b1 === 105 ('i')");
  assert(b2 === 0, "b2 === 0 ('\\0')");

  // ptr_add testi
  let rawPlus1: pointer = ptr_add(raw, 1);
  let bPlus1 = ptr_read_u8(rawPlus1, 0);
  assert(bPlus1 === 105, "ptr_add(raw, 1) üzerinden okunan bayt 105 ('i') olmalı");

  // i32 testleri
  ptr_write_i32(raw, 4, 987654);
  let readI32 = ptr_read_i32(raw, 4);
  assert(readI32 === 987654, "readI32 === 987654");

  // f64 testleri
  ptr_write_f64(raw, 8, 3.1415926535);
  let readF64 = ptr_read_f64(raw, 8);
  assert(readF64 > 3.14 && readF64 < 3.15, "readF64 ~= 3.1415926535");

  free(raw);
  console.log("[OK] Ham bellek okuma/yazma ve ptr_add başarılı.");

  console.log("\n=== 4. KARAKTER VE BAYT DÖNÜŞÜM TESTİ (charCodeAt, fromCharCode) ===");
  let hello = "Hello, World!";
  let code0 = hello.charCodeAt(0);
  let code1 = hello.charCodeAt(1);
  let codeComma = hello.charCodeAt(5);
  assert(code0 === 72, "hello.charCodeAt(0) === 72 ('H')");
  assert(code1 === 101, "hello.charCodeAt(1) === 101 ('e')");
  assert(codeComma === 44, "hello.charCodeAt(5) === 44 (',')");
  console.log(`charCodeAt(0)='${code0}', charCodeAt(1)='${code1}', charCodeAt(5)='${codeComma}'`);

  let reconstructedA = String.fromCharCode(65);
  assert(reconstructedA.length === 1, "String.fromCharCode(65).length === 1");
  assert(reconstructedA.charCodeAt(0) === 65, "reconstructedA.charCodeAt(0) === 65");
  console.log("String.fromCharCode(65) =", reconstructedA);

  let reconstructedZ = String.fromCharCode(90);
  assert(reconstructedZ.charCodeAt(0) === 90, "reconstructedZ.charCodeAt(0) === 90");
  console.log("String.fromCharCode(90) =", reconstructedZ);
  console.log("[OK] charCodeAt ve String.fromCharCode testleri başarılı.");

  console.log("\n=== 5. EXIT KONTROLÜ TESTİ ===");
  console.log("[OK] Tüm çekirdek primitif testleri başarıyla tamamlandı!");
  return 0;
}
