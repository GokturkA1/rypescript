// playground/control_flow_edge_test.ts
import { console, process } from "../src/std/index.ts";

// 1. RAII Disposable Takip
let disposedCount: number = 0;

class ScopedResource {
  id: number;
  constructor(id: number) {
    this.id = id;
  }
  dispose(): void {
    disposedCount = disposedCount + 1;
  }
}

// 2. Namespace İçi Sınıf ve Instanceof
namespace Domain {
  export class Service {
    name: string = "Service";
  }

  export class Handler {
    name: string = "Handler";
  }

  export function checkInside(obj: Service): boolean {
    return obj instanceof Service;
  }
}

function testForContinue(): void {
  let oddSum: number = 0;
  for (let i: number = 0; i < 10; i++) {
    if (i % 2 === 0) {
      continue;
    }
    oddSum = oddSum + i;
  }
  // 1 + 3 + 5 + 7 + 9 = 25
  assert(oddSum === 25, "For continue step atlamamalı");
}

function testWhileContinue(): void {
  let count: number = 0;
  let idx: number = 0;
  while (idx < 6) {
    idx++;
    if (idx % 2 === 0) {
      continue;
    }
    count++;
  }
  // idx: 1, 3, 5 -> count = 3
  assert(count === 3, "While continue dogru calismali");
}

function testDoWhile(): void {
  // 1. Koşul en başta false olsa bile en az bir kez çalışmalı
  let onceRun: boolean = false;
  do {
    onceRun = true;
  } while (false);
  assert(onceRun, "Do-While govdesi en az bir kez calismali");

  // 2. Normal do-while döngüsü
  let k: number = 0;
  do {
    k++;
  } while (k < 5);
  assert(k === 5, "Do-While 5'e kadar saymali");

  // 3. Do-While içinde break
  let b: number = 0;
  do {
    b++;
    if (b === 3) {
      break;
    }
  } while (b < 10);
  assert(b === 3, "Do-While break calismali");

  // 4. Do-While içinde continue
  let d: number = 0;
  let sum: number = 0;
  do {
    d++;
    if (d === 2) {
      continue;
    }
    sum = sum + d;
  } while (d < 4);
  // d=1 (sum=1), d=2 (continue), d=3 (sum=4), d=4 (sum=8)
  assert(sum === 8, "Do-While continue calismali");
}

function testRAIIBreakCleanup(): void {
  disposedCount = 0;
  for (let i: number = 0; i < 5; i++) {
    using res = new ScopedResource(i);
    if (i === 2) {
      break; // Döngüden erken çıkarken res dispose edilmeli!
    }
  }
  // i=0 dispose edildi, i=1 dispose edildi, i=2 break anında dispose edildi -> toplam 3
  assert(disposedCount === 3, "Break aninda using RAII temizligi calismali");
}

function testRAIIContinueCleanup(): void {
  disposedCount = 0;
  for (let i: number = 0; i < 4; i++) {
    using res = new ScopedResource(i);
    if (i === 1) {
      continue; // İterasyondan çıkarken res dispose edilmeli!
    }
  }
  // i=0, 1, 2, 3 her biri kapsam çıkışında dispose edildi -> toplam 4
  assert(disposedCount === 4, "Continue aninda using RAII temizligi calismali");
}

function testU8AndI8Types(): void {
  let u: u8 = 250;
  let s: i8 = -10;
  let res: number = u + s;
  assert(res === 240, "u8 ve i8 skalar sayi turleri dogru hesaplanmali");
}

function testCharCodeAtDefault(): void {
  let text: string = "RypeScript";
  // 0 argümanlı charCodeAt() varsayılan olarak index 0 almalıdır
  let code0: number = text.charCodeAt();
  let codeExplicit: number = text.charCodeAt(0);
  assert(code0 === codeExplicit, "charCodeAt() argumansiz cagirildiginda index 0 dondurmeli");
  assert(code0 === 82, "R harfinin ASCII kodu 82 olmali");
}

function testNamespaceInstanceof(): void {
  let s = new Domain.Service();
  let h = new Domain.Handler();

  assert(s instanceof Domain.Service, "s instanceof Domain.Service true olmali");
  assert(!(h instanceof Domain.Service), "h instanceof Domain.Service false olmali");
  assert(Domain.checkInside(s), "Namespace icinden doğrudan Service instanceof dogrulanmali");
}

function main(args: string[]): number {
  console.log("[*] Test 1: For loop ile continue ve step calismasi test ediliyor...");
  testForContinue();
  console.log("    -> Basarili!");

  console.log("[*] Test 2: While loop ile continue test ediliyor...");
  testWhileContinue();
  console.log("    -> Basarili!");

  console.log("[*] Test 3: Do-While govdesi, dongusu, break ve continue test ediliyor...");
  testDoWhile();
  console.log("    -> Basarili!");

  console.log("[*] Test 4: Break aninda RAII using temizligi test ediliyor...");
  testRAIIBreakCleanup();
  console.log("    -> Basarili!");

  console.log("[*] Test 5: Continue aninda RAII using temizligi test ediliyor...");
  testRAIIContinueCleanup();
  console.log("    -> Basarili!");

  console.log("[*] Test 6: u8 ve i8 skalar turler test ediliyor...");
  testU8AndI8Types();
  console.log("    -> Basarili!");

  console.log("[*] Test 7: str.charCodeAt() argumansiz index 0 varsayilani test ediliyor...");
  testCharCodeAtDefault();
  console.log("    -> Basarili!");

  console.log("[*] Test 8: Namespace ici ve disi instanceof cozumlemesi test ediliyor...");
  testNamespaceInstanceof();
  console.log("    -> Basarili!");

  console.log("[*] Test 9: process.argv ve process.argc erisimi test ediliyor...");
  assert(process.argc >= 1, "process.argc en az 1 olmali");
  assert(process.argv.length === process.argc, "process.argv.length process.argc ile esit olmali");
  console.log("    process.argc: " + process.argc);
  console.log("    process.argv[0]: " + process.argv[0]);

  if (process.argc >= 2) {
    let secondArg: string = process.argv[1];
    console.log("    process.argv[1]: " + secondArg);
    assert(secondArg === "test_arg", "Komut satiri argumani test_arg ile eslesmeli");
  }

  console.log("\n>>> TUM KONTROL AKISI VE KENAR DURUM TESTLERI BASARIYLA TAMAMLANDI! <<<");
  return 0;
}
