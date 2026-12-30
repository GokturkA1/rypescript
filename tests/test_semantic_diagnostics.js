// playground/test_semantic_diagnostics.js
import fs from "node:fs";
import path from "node:path";
import { parseSync } from "oxc-parser";
import { SemanticAnalyzer } from "../src/semantics/SemanticAnalyzer.js";
import { DiagnosticReporter } from "../src/diagnostics.js";

const testCases = [
  {
    name: "Const yeniden atama hatası",
    code: `
      const maxUsers: number = 100;
      maxUsers = 200;
    `,
    expectedError: "bir sabittir (const); yeniden değer atanamaz",
  },
  {
    name: "Aynı kapsamda mükerrer let tanımlama hatası",
    code: `
      let count = 10;
      let count = 20;
    `,
    expectedError: "değişkeni bu kapsamda zaten tanımlanmış",
  },
  {
    name: "Tanımsız değişkene atama hatası",
    code: `
      undeclaredVar = 42;
    `,
    expectedError: "Atama yapılan tanımsız değişken: 'undeclaredVar'",
  },
  {
    name: "Fonksiyon argüman sayısı uyuşmazlığı",
    code: `
      function add(a: number, b: number): number {
        return a + b;
      }
      add(10);
    `,
    expectedError: "Argüman sayısı uyuşmazlığı: 'add' 2 argüman beklerken 1 verildi",
  },
  {
    name: "Fonksiyon argüman tipi uyuşmazlığı",
    code: `
      function multiply(a: number, b: number): number {
        return a * b;
      }
      multiply(10, "gecersiz");
    `,
    expectedError: "için geçersiz argüman türü: Parametre 2 için 'number' beklenirken 'string' verildi",
  },
  {
    name: "Fonksiyon dönüş tipi uyuşmazlığı",
    code: `
      function getAge(): number {
        return "otuz";
      }
    `,
    expectedError: "Dönüş türü uyuşmazlığı: Fonksiyon 'number' döndürmeli, ancak 'string' döndürüldü",
  },
  {
    name: "Döngü dışında break kullanımı",
    code: `
      let x = 10;
      break;
    `,
    expectedError: "'break' ifadesi yalnızca bir döngü",
  },
  {
    name: "Döngü dışında continue kullanımı",
    code: `
      let y = 20;
      continue;
    `,
    expectedError: "'continue' ifadesi yalnızca bir döngü",
  },
  {
    name: "Fonksiyon dışında return kullanımı",
    code: `
      return 100;
    `,
    expectedError: "'return' ifadesi yalnızca bir fonksiyon veya metot gövdesi içinde kullanılabilir",
  },
  {
    name: "Sınıf dışında this kullanımı",
    code: `
      let x = this;
    `,
    expectedError: "'this' anahtar sözcüğü yalnızca sınıf metotları veya yapıcıları içinde kullanılabilir",
  },
  {
    name: "Üst sınıfı olmayan sınıfta super() çağrısı",
    code: `
      class StandaloneClass {
        constructor() {
          super();
        }
      }
    `,
    expectedError: "bir üst sınıfa (superClass) sahip değil; 'super()' çağrılamaz",
  },
  {
    name: "Tanımsız sınıf için new çağrısı",
    code: `
      const obj = new UnknownEntity();
    `,
    expectedError: "Tanımsız sınıf veya yapı: 'UnknownEntity'",
  },
  {
    name: "Interface üzerinde var olmayan alana erişim",
    code: `
      interface Point {
        x: number;
        y: number;
      }
      const p: Point = { x: 10, y: 20 };
      let val = p.z;
    `,
    expectedError: "'Point' türünde 'z' alanı veya metodu bulunamadı",
  },
  {
    name: "Sınıf üzerinde var olmayan metoda erişim",
    code: `
      class Engine {
        start(): void {}
      }
      const e = new Engine();
      e.fly();
    `,
    expectedError: "'Engine' türünde 'fly' metodu bulunamadı",
  },
  {
    name: "Uyumsuz tiplerde çıkarma (-) işlemi",
    code: `
      const res = "merhaba" - 5;
    `,
    expectedError: "'-' aritmetik operatörü yalnızca sayı türleri üzerinde kullanılabilir",
  },
  {
    name: "Enum içinde tanımlı olmayan üye",
    code: `
      enum Status {
        Active = 1,
        Inactive = 2
      }
      const s = Status.Pending;
    `,
    expectedError: "'Status' enum'ında 'Pending' üyesi bulunamadı",
  },
  {
    name: "Diziye sayısal olmayan indeks ile erişim",
    code: `
      const numbers: number[] = [1, 2, 3];
      const val = numbers["bir"];
    `,
    expectedError: "Dizi indeksi sayısal bir tür olmalıdır, 'string' verildi",
  },
  {
    name: "Tanımsız fonksiyon çağrısı",
    code: `
      nonExistentFunction(1, 2);
    `,
    expectedError: "Tanımsız fonksiyon çağrısı: 'nonExistentFunction()'",
  },
  {
    name: "unwrap() fonksiyonunun Result harici tipte çağrılması",
    code: `
      unwrap("hatali_parametre");
    `,
    expectedError: "unwrap() yalnızca 'Result' türü üzerinde çağrılabilir",
  },
  {
    name: "sleep() fonksiyonuna string verilmesi",
    code: `
      sleep("5000");
    `,
    expectedError: "sleep() fonksiyonu sayısal bir milisaniye değeri bekler",
  },
  {
    name: "Readonly alana yapıcı dışında değer atama hatası",
    code: `
      class User {
        readonly id: number;
        constructor(id: number) {
          this.id = id;
        }
        updateId(newId: number): void {
          this.id = newId;
        }
      }
    `,
    expectedError: "alanı 'readonly' olarak tanımlanmıştır",
  },
  {
    name: "Soyut sınıfın doğrudan örneklenmesi hatası",
    code: `
      abstract class Shape {
        abstract area(): number;
      }
      const s = new Shape();
    `,
    expectedError: "Soyut sınıf 'Shape' doğrudan örneklenemez",
  },
  {
    name: "Somut sınıfın soyut metodu override etmemesi hatası",
    code: `
      abstract class Animal {
        abstract speak(): string;
      }
      class Dog extends Animal {
      }
    `,
    expectedError: "Somut sınıf 'Dog', üst sınıftaki soyut metot 'speak' metodunu uygulamalıdır",
  },
  {
    name: "Override işaretli metodun üst sınıfta bulunamaması hatası",
    code: `
      class Base {
      }
      class Derived extends Base {
        override nonexistent(): void {}
      }
    `,
    expectedError: "override' olarak işaretlenmiş ancak üst sınıfta ezilecek bir metot bulunamadı",
  },
  {
    name: "Private üyeye dışarıdan erişim hatası",
    code: `
      class Account {
        private balance: number = 100;
      }
      const a = new Account();
      const b = a.balance;
    `,
    expectedError: "alanı private olarak tanımlanmıştır ve yalnızca 'Account' sınıfı içinden erişilebilir",
  },
  {
    name: "Protected üyeye ilgisiz sınıftan erişim hatası",
    code: `
      class Base {
        protected token: string = "secret";
      }
      class Other {
        test(b: Base): string {
          return b.token;
        }
      }
    `,
    expectedError: "alanı protected olarak tanımlanmıştır ve yalnızca 'Base' sınıfı ve alt sınıfları içinden erişilebilir",
  },
  {
    name: "instanceof arayüz (interface) üzerinde kullanılamaz hatası",
    code: `
      interface Disposable {
        dispose(): void;
      }
      class MyRes implements Disposable {
        dispose(): void {}
      }
      const r = new MyRes();
      const isD = r instanceof Disposable;
    `,
    expectedError: "'instanceof' yalnızca sınıflar ile kullanılabilir; arayüz ('Disposable') bir değer olarak kullanılamaz",
  },
];

console.log("==================================================");
console.log("    RYPESCRIPT GÜÇLENDİRİLMİŞ SEMANTİK ANALİZ TESTİ");
console.log("==================================================\n");

let passedCount = 0;

for (const t of testCases) {
  const reporter = new DiagnosticReporter();
  const filePath = `virtual_${t.name.replace(/[^a-zA-Z0-9]/g, "_")}.ts`;
  reporter.registerSource(filePath, t.code);

  const parsed = parseSync(filePath, t.code);
  const moduleObj = {
    filePath,
    fileName: path.basename(filePath),
    program: parsed.program,
  };

  const analyzer = new SemanticAnalyzer([moduleObj], reporter);
  analyzer.analyze();

  const errors = reporter.errors;
  const matched = errors.some((e) => e.message.includes(t.expectedError));

  if (matched) {
    console.log(`✓ [BAŞARILI] ${t.name}`);
    console.log(`   Yakalanan Hata: ${errors[0].message}`);
    passedCount++;
  } else {
    console.error(`✗ [BAŞARISIZ] ${t.name}`);
    console.error(`   Beklenen Hata Deseni: "${t.expectedError}"`);
    if (errors.length > 0) {
      console.error(`   Oluşan Hatalar:`, errors.map((e) => e.message));
    } else {
      console.error(`   HİÇ HATA OLUŞMADI (Analizör bu hatayı kaçırdı!)`);
    }
  }
}

console.log("\n--------------------------------------------------");
console.log(`Sonuç: ${passedCount} / ${testCases.length} semantik hata başarıyla yakalandı.`);
console.log("--------------------------------------------------");

if (passedCount === testCases.length) {
  console.log("\n>>> TÜM SEMANTİK DENETİM SENARYOLARI %100 BAŞARILI! <<<");
  process.exit(0);
} else {
  process.exit(1);
}
