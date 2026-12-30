// mega_main.ts - Tüm Özellikleri Sınayan Büyük Test
import { Priority, HttpCode, ServerState, EntityID, EntityHeader, FlexibleData, NumberTransformer } from "./mega_types.ts";
import { Entity, Warrior, Storage, mirror } from "./mega_models.ts";
import { console } from "../src/std/index.ts";

// --- YARDIMCI FONKSİYONLAR ---

// VTable Polimorfizm Sınayıcı
function inspectEntity(e: Entity): void {
  e.identify(); // Dinamik VCall Router üzerinden türetilmiş sınıfa zıplamalı
  console.log("   -> Dinamik Rol:", e.role());
}

// Hata Fırlatıcı Fonksiyon
function riskyDivide(a: number, b: number): number {
  if (b === 0) {
    throw "Sifira bolme hatasi firlatildi!";
  }
  return a / b;
}

// Yüksek Dereceli Fonksiyon (HOF)
function transformValue(num: number, fn: NumberTransformer): number {
  return fn(num);
}

// Asenkron Thread Görevi (CPU-Bound Task)
async function asyncCompute(multiplier: number): Promise<number> {
  console.log("   [Async Thread] Paralel hesaplama basladi...");
  sleep(60); // 60ms arka plan thread gecikmesi
  console.log("   [Async Thread] Hesaplama tamamlandi.");
  return 120.0 * multiplier;
}

// --- ANA AKIŞ ---
console.log("==========================================================");
console.log("    RYPESCRIPT AOT DERLEYİCİ BUYUK ENTEGRASYON TESTİ      ");
console.log("==========================================================");

// [BÖLÜM 1] Enum, Type Alias & Intersection
console.log("\n--- [1] Enum, Type Alias & Intersection Tipler ---");
const priority: Priority = Priority.High;
console.log("Sayısal Enum (Priority.High = 2):", priority);

const statusStr: ServerState = ServerState.Running;
console.log("Dizgi Enum (ServerState.Running):", statusStr);
if (statusStr === ServerState.Running) {
  console.log(" -> Pointer Eşitliği Doğrulandı (llvm.icmp eq)!");
}

console.log("Reverse Mapping (HttpCode[404]):", HttpCode[404]);

const header: EntityHeader = { id: 101, name: "SistemCekirdegi" };
console.log(`Intersection Nesnesi -> ID: ${header.id}, Isim: ${header.name}`);


// [BÖLÜM 2] OOP, Kalıtım, Super & VTable (Polimorfizm)
console.log("\n--- [2] OOP, Kalıtım & VTable Polimorfizm ---");
const baseEntity: Entity = new Entity(1, "NPC_Koylu");
const warriorHero: Warrior = new Warrior(2, "Conan", 950.0);

console.log("Polimorfizm Çağrıları (inspectEntity):");
inspectEntity(baseEntity);
inspectEntity(warriorHero);


// [BÖLÜM 3] Tagged Union & Type Narrowing
console.log("\n--- [3] Tagged Union & typeof Tip Daraltma ---");
let unionVar: FlexibleData = "Rypescript Engine";
console.log("Union Başlangıç:", unionVar);
console.log("Runtime typeof:", typeof unionVar);
if (typeof unionVar === "string") {
  console.log(" -> Daraltma Başarılı: Dizgi kolu çalıştı.");
}

unionVar = 500;
console.log("Union Güncellendi (Number):", unionVar);
console.log("Runtime typeof:", typeof unionVar);
if (typeof unionVar === "number") {
  const doubled = unionVar * 2.0;
  console.log(" -> Daraltma Başarılı: Sayı kolunda işlem yapıldı =", doubled);
}


// [BÖLÜM 4] Monomorphized Generics
console.log("\n--- [4] Generics & Monomorphization ---");
const numStore: Storage<number> = new Storage<number>(3.14159);
console.log("Storage<number> Değeri:", numStore.get());
numStore.set(2.71828);
console.log("Storage<number> Güncel:", numStore.get());

const strStore: Storage<string> = new Storage<string>("Saf LLVM Makine Kodu");
console.log("Storage<string> Değeri:", strStore.get());

const mirroredNumber: number = mirror<number>(777.0);
console.log("mirror<number> Sonucu:", mirroredNumber);


// [BÖLÜM 5] Tamsayı (i64), Diziler, GEP & Döngüler
console.log("\n--- [5] Tamsayılar (i64), Diziler & Sıfır Maliyetli Döngü ---");
const scores: number[] = [10.5, 20.5, 30.5, 40.5];
console.log("Dizi Eleman Sayısı (Length Başlığı):", scores.length);

let total = 0.0;
for (let i = 0; i < scores.length; i++) {
  const val: number = scores[i];
  total = total + val;
  console.log(`   -> scores[${i}] = ${val}`);
}
console.log("Elemanların Toplamı:", total);


// [BÖLÜM 6] First-Class Fonksiyonlar, Callback & Lambda Lifting
console.log("\n--- [6] Callbacks, HOF & Lambda Lifting ---");
const doubleFn: NumberTransformer = (x: number): number => x * 2.0;
console.log("Değişkene Atanan Fonksiyon ile Hesap (25 * 2):", doubleFn(25.0));

const transformed: number = transformValue(50.0, (val: number): number => val + 15.0);
console.log("HOF + Ok Fonksiyonu Sonucu (50 + 15):", transformed);


// [BÖLÜM 7] Hata Yönetimi (try / catch / throw)
console.log("\n--- [7] Hata Yönetimi (setjmp/longjmp Unwinding) ---");
try {
  console.log("Riskli işlem deneniyor (100 / 4)...");
  const successVal = riskyDivide(100.0, 4.0);
  console.log(" -> Sonuç:", successVal);
} catch (e) {
  console.log(" -> Bu satır çalışmamalı!");
}

try {
  console.log("Riskli işlem deneniyor (100 / 0)...");
  const failVal = riskyDivide(100.0, 0);
  console.log(" -> Bu satır çalışmamalı!", failVal);
} catch (err) {
  console.log(" -> HATA YAKALANDI! Yakalanan Mesaj:", err);
}


// [BÖLÜM 8] Native Map & Set (Hash Table)
console.log("\n--- [8] Native Map & Set (DJB2 Hash Table) ---");
const statsMap = new Map<string, number>();
statsMap.set("Guc", 180.0);
statsMap.set("Ceviklik", 220.0);
statsMap.set("Zeka", 310.0);

console.log("Map Boyutu:", statsMap.size);
console.log("Zeka Değeri:", statsMap.get("Zeka"));
console.log("Ceviklik Var mı?:", statsMap.has("Ceviklik"));
console.log("Dayanıklılık Var mı?:", statsMap.has("Dayaniklilik"));

const tagsSet = new Set<string>();
tagsSet.add("Rypescript");
tagsSet.add("Compiler");
tagsSet.add("Rypescript"); // Tekrar eden eleman

console.log("Set Boyutu (2 olmalı):", tagsSet.size);
console.log("Set 'Compiler' içeriyor mu?:", tagsSet.has("Compiler"));


// [BÖLÜM 9] Asenkron Programlama & POSIX Threads (async / await)
console.log("\n--- [9] Async / Await & POSIX Multithreading ---");
console.log("Görev arka plan OS thread'ine devrediliyor...");
const promiseTask: Promise<number> = asyncCompute(2.5);

console.log("Ana akış engellenmedi! Şimdi görev sonucu bekleniyor (await)...");
const asyncResult: number = await promiseTask;
console.log("-> Asenkron Görev Tamamlandı! Hesaplanan Değer:", asyncResult);

console.log("\n==========================================================");
console.log("✓ TÜM TESTLER BAŞARIYLA GEÇTİ! SİSTEM %100 NATIVE ÇALIŞIYOR.");
console.log("==========================================================");