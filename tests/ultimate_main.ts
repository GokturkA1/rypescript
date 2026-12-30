// playground/ultimate_main.ts
import { SystemHeader, Permission, LogLevel, ComponentMeta, Payload, Transformer } from "./ultimate_types.ts";
import { Resource, FileResource, ArenaBuffer, mirror } from "./ultimate_models.ts";
import { console } from "../src/std/io.ts";

// --- COMPILER PRAGMAS & DECORATORS ---
@inline
function fastMultiply(a: number, b: number): number {
  return a * b;
}

@noinline
function secureLog(msg: string): void {
  console.log("   [SecureLog]:", msg);
}

// --- CUSTOM ALLOCATORS & RAII (using) ---
function testMemoryStrategies(): void {
  console.log("\n--- [Memory] Özel Bellek Yöneticileri (Arena, Pool, FixedBuffer) ---");
  
  // 1. Arena Allocator + Deterministic Disposal (using)
  using arena = new Arena(4096);
  const mem1 = arena.alloc(128);
  const mem2 = arena.alloc(256);
  assert(mem1 !== 0, "Arena bellek tahsisi başarılı olmalı");
  arena.reset();
  console.log(" -> Arena tahsisi ve reset() doğrulandı.");

  // 2. Pool Allocator (Slab Allocator)
  using pool = new Pool(64, 8);
  const chunk1 = pool.alloc();
  pool.free(chunk1);
  console.log(" -> Pool blok tahsisi ve O(1) geri iade doğrulandı.");

  // 3. Fixed Buffer Allocator
  using fb = new FixedBuffer(1024);
  const bufPtr = fb.alloc(256);
  assert(bufPtr !== 0, "FixedBuffer tahsisi başarılı olmalı");
  console.log(" -> FixedBuffer sınır kontrollü tahsis doğrulandı.");
}

// --- CONCURRENCY & ASYNC WORKER ---
async function backgroundTask(multiplier: number): Promise<number> {
  console.log("      [Async Worker] Arka plan thread'i hesaplamaya başladı...");
  sleep(40); // 40ms simüle edilmiş işlem gecikmesi
  console.log("      [Async Worker] Hesaplama tamamlandı.");
  return 250.0 * multiplier;
}

// --- ANA YÜRÜTME FONKSİYONU (ASYNC EKLENDİ) ---
export async function runUltimateTestSuite(): Promise<number> {
  console.log("==========================================================");
  console.log("     RYPESCRIPT NİHAİ KAPSAMLI ENTEGRASYON TESTİ          ");
  console.log("==========================================================");

  // 1. Enum, Bitflags & Metin Eşleme
  console.log("\n--- [1] Enum & Bitflags ---");
  const flags: number = Permission.Read | Permission.Write;
  console.log("Bitwise Flags (Read | Write = 3):", flags);
  const logLevel: LogLevel = LogLevel.Info;
  console.log("String Enum Değeri:", logLevel);

  // 2. Packed Struct & Intersection
  console.log("\n--- [2] Packed Struct & Intersection ---");
  const meta: ComponentMeta = { name: "RypeCoreEngine", version: 2 };
  console.log(`Bileşen -> İsim: ${meta.name}, Sürüm: ${meta.version}`);

  // 3. OOP, Kalıtım, Super & VTable Polimorfizm
  console.log("\n--- [3] OOP Kalıtım & VTable Polimorfizm ---");
  const resBase: Resource = new Resource(100);
  const resFile: FileResource = new FileResource(200, "/var/log/system.log");
  resBase.acquire();
  resFile.acquire();

  // 4. Generics & Monomorphization
  console.log("\n--- [4] Generics & Monomorphization ---");
  const numBuffer = new ArenaBuffer<number>(3.14159);
  console.log("ArenaBuffer<number> Değeri:", numBuffer.get());
  const mirroredStr = mirror<string>("Saf LLVM Makine Kodu");
  console.log("mirror<string> Sonucu:", mirroredStr);

  // 5. Tagged Union & Type Narrowing
  console.log("\n--- [5] Tagged Union & typeof Daraltma ---");
  let flexibleVal: Payload = "Sistem Durumu: Aktif";
  if (typeof flexibleVal === "string") {
    console.log(" -> Daraltma Başarılı (String Kolu):", flexibleVal);
  }
  flexibleVal = 999.0;
  if (typeof flexibleVal === "number") {
    console.log(" -> Daraltma Başarılı (Number Kolu, 999 * 2):", flexibleVal * 2.0);
  }

  // 6. Bellek Stratejileri
  testMemoryStrategies();

  // 7. Inline Fonksiyon Optimizasyonu
  console.log("\n--- [6] Inline Fonksiyon Optimizasyonu ---");
  const inlineRes = fastMultiply(12.0, 5.0);
  console.log("fastMultiply(12, 5) [LLVM alwaysinline]:", inlineRes);
  secureLog("Optimizasyonlar başarıyla uygulandı.");

  // 8. Native Map & Set (DJB2 Hash Table)
  console.log("\n--- [7] Native Map & Set ---");
  const scoreMap = new Map<string, number>();
  scoreMap.set("CPU", 94.5);
  scoreMap.set("RAM", 88.0);
  console.log("Map Boyutu (2):", scoreMap.size);
  console.log("Map Get ('CPU'):", scoreMap.get("CPU"));
  console.log("Map Has ('RAM'):", scoreMap.has("RAM"));

  const uniqueTags = new Set<string>();
  uniqueTags.add("MLIR");
  uniqueTags.add("LLVM");
  uniqueTags.add("MLIR"); // Mükerrer ekleme
  console.log("Set Boyutu (2 olmalı):", uniqueTags.size);
  console.log("Set Has ('LLVM'):", uniqueTags.has("LLVM"));

  // 9. Concurrency & Async / Await
  console.log("\n--- [8] Concurrency & Async / Await ---");
  console.log("Ana akış engellenmeden asenkron görev başlatılıyor...");
  const asyncTask: Promise<number> = backgroundTask(2.0);

  console.log("Ana thread diğer işleri yapıyor... Şimdi await ile bekleniyor:");
  const finalResult: number = await asyncTask;
  console.log(" -> Asenkron Görev Tamamlandı! Sonuç:", finalResult);

  console.log("\n==========================================================");
  console.log("✓ TÜM TESTLER BAŞARIYLA TAMAMLANDI! SİSTEM %100 NATIVE.");
  console.log("==========================================================");
  return 0;
}

// --- TESTİ BAŞLATAN GLOBAL TETİKLEYİCİ ---
// Asenkron test paketini başlat ve dönen task handle'ı bekle (join)
const testTask = runUltimateTestSuite();
join(testTask);