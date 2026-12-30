# RypeScript

RypeScript, TypeScript sözlüksel yapısını temel alarak statik tipli sistem programlama yaklaşımını inceleyen, MLIR ve LLVM altyapısı üzerinde doğrudan yerel makine koduna (native binary) derlenen deneysel bir dildir.

Bu proje bir Proof of Concept (PoC) ve kişisel hobi çalışmasıdır. Endüstriyel üretim ortamları için tasarlanmamıştır; ticari, kararlılık veya güvenlik garantisi sunmaz.

---

## 1. Mimari Genel Bakış

Derleyici, kaynak koddan çalıştırılabilir ikiliye kadar olan süreci aşağıdaki aşamalarla yürütür:

1. **Ayrıştırma (Frontend - `oxc-parser`):**
   TypeScript kaynak dosyaları, Rust tabanlı OXC ayrıştırıcı motoru kullanılarak ayrıştırılır. C-FFI arayüzü (`oxc_parse_with_options`) üzerinden JSON/AST formatı derleyiciye aktarılır.
2. **Semantik Analiz ve Tip Denetimi (`src/semantics`, `stage1/src/semantics`):**
   Modül bağımlılıkları topolojik sıra ile taranır. C başlık dosyaları (`.h`) taranarak fonksiyon prototipleri çözülür. İki geçişli semantik analiz mekanizması (imza toplama ve gövde denetimi) çalıştırılarak statik tip doğrulaması yapılır.
3. **MLIR Ara Temsili (Lowering - `src/ir`, `stage1/src/ir`):**
   Tip denetiminden geçen AST düğümleri MLIR (Multi-Level Intermediate Representation) lehçelerine (`func`, `arith`, `vector`, `llvm`, `cf`, `scf`) dönüştürülür. MLIR kodu diskte geçici dosya oluşturulmadan bellek (RAM) üzerinde doğrudan inşa edilir.
4. **LLVM Kod Üretimi ve Optimizasyon (`src/engine`, `stage1/src/engine`):**
   MLIR modülü LLVM C-API aracılığıyla LLVM IR seviyesine indirgenir. LLVM TargetMachine ile hedef işlemci mimarisine uygun makine koduna (`.o`) derlenir.
5. **Bağlama (Linker Bridge - `native/bridge/rypescript_bridge.cpp`):**
   Entegre LLD sürücüleri (ELF, COFF, Mach-O, Wasm, MinGW) kullanılarak nesne dosyaları, belirtilen arama dizinleri (`-L`) ve kütüphaneler (`-l`) ile bağlanarak nihai çalıştırılabilir dosya üretilir.

---

## 2. Dizin Yapısı

```text
rypescript/
├── src/                # Stage 0: Node.js (>=26, node:ffi) referans derleyicisi
├── stage1/             # Stage 1: Saf RypeScript ile yazılmış self-hosting derleyici
├── native/bridge/      # LLD + JSON C-ABI köprüsü (rypescript_bridge.cpp)
├── oxc-parser/         # Rust tabanlı C-FFI AST ayrıştırıcı kütüphanesi
├── scripts/            # Çapraz platform derleme, doğrulama ve bootstrap scriptleri
├── tests/              # Birleşik 33'lü test matrisi ve koşucu (tests/run.mjs)
├── bin/                # Yerel derleme çıktıları (git dışı)
├── docs/               # Teknik şartname ve dil dokümantasyonu
├── .github/workflows/  # Linux + Windows GitHub Actions CI
├── index.js            # Stage 0 CLI giriş noktası
├── rypescript.d.ts     # IDE ve dil sunucusu için ortam tip bildirimleri
├── tsconfig.json       # TypeScript yapılandırması
└── LICENSE             # GNU General Public License v3.0
```

---

## 3. Dil Yetenekleri ve Özellikleri

Dilin tüm kuralları, sözdizimi ve örnekleri [docs/SPECIFICATION.md](docs/SPECIFICATION.md) dosyasında detaylandırılmıştır. Temel yetenekler:

* **Statik Sayısal Tipler:** `i8`, `u8`, `i16`, `u16`, `i32`, `u32`, `i64`, `u64`, `f32`, `f64`, `usize`, `isize`, `bool`.
* **İşaretçi Yönetimi:** `pointer` / `ptr` ile ham LLVM bellek erişimi ve adres aritmetiği.
* **Nesne Yönelimi:** Sınıflar (`class`), tekli kalıtım (`extends`), sanal metot tablosu (`vtable dynamic dispatch`), soyut sınıflar (`abstract`).
* **Arayüzler (Interfaces):** Yapısal alt tipleme (duck typing) ve `itable` tabanlı fat-pointer sanal çağrıları.
* **Birlikler (Unions):** Tagged Unions ve C-style sıfır ek yüklü `Untagged<T>` (type-punning).
* **Generics ve Closures:** Gerçek monomorphization ve fat-pointer closure conversion (`{ fn_ptr, env_ptr }`).
* **Bellek Modeli ve RAII:** `move()`, `borrow()`, `using`, `Arena`, `Pool`, `FixedBuffer`, ham bellek intrinsics.
* **Hata Yönetimi:** `Result<T, E>` (`Ok`, `Err`, `unwrap`), `assert`, `panic`, `try`/`catch`/`finally`.
* **Derleyici Pragmatikleri:** `@inline`, `@noinline`, `@packed`, `@export_name`, `@napi`, `@noentry`, `@standalone`.
* **Eşzamanlılık & SIMD:** `spawn`/`join`, thread-safe `Channel<T>`, `async`/`await`, MLIR Vector Dialect (`f32x4`, `f64x2`, `i32x4`, `i64x2`).
* **C-FFI ve Çıktı Formatları:** ELF/EXE, `.so`/`.dll`, Node-API (`.node`), WebAssembly (`.wasm`), otomatik C `.h` üretici ve LP64/LLP64 duyarlı header scraper.

---

## 4. Kurulum, Derleme ve Test (Linux + Windows)

### Gereksinimler

* **Node.js `>= 26.0.0`** (`node:ffi` desteği)
* **Rust / Cargo** (`oxc-parser` için)
* **Linux:** Clang++, LLVM, MLIR (`libMLIR-C.so`), LLD
* **Windows:** MSYS2 UCRT64 (`clang`, `llvm`, `mlir`, `lld`, `winpthreads`)

Ortam değişkeni override'ları: `RYPESCRIPT_MLIR_LIB`, `RYPESCRIPT_LLVM_LIB`, `RYPESCRIPT_BRIDGE_LIB`, `RYPESCRIPT_NODE_LIB`, `MSYS2_UCRT64_ROOT`, `MSYS2_UCRT64_BIN`.

### Tekrar Üretilebilir Derleme Scriptleri

```bash
npm install
npm run build:oxc        # Linux: bin/liboxc_parser.{so,a} | Windows: bin/oxc_parser.dll + .dll.a
npm run build:bridge     # Linux: bin/librypescript_bridge.so | Windows: bin/rypescript_bridge.dll + .dll.a
npm run build:mlir-win   # Yalnızca Windows: MSYS2 libMLIR-C.dll doğrulama / fallback derleme
```

### Kontroller ve Test Matrisi

```bash
npm run check:cycles      # stage1/ import grafiğinde 0 döngü kontrolü
npm run check:std-parity  # src/std/ ↔ stage1/src/std/ SHA-256 parite kontrolü
npm run test:s0           # Stage 0 test suite (33 senaryo)
npm run test:s1           # Stage 1 (bin/rypec) test suite (33 senaryo)
npm run test:s2           # Stage 2 (bin/rypec_stage2) test suite (33 senaryo)
npm test                  # check:cycles + check:std-parity + test:s0
```

### Self-Hosting & Sabit Nokta (Fixed-Point) Bootstrap

```bash
npm run bootstrap
```

`scripts/bootstrap.mjs`, `Stage 0 → Stage 1 → Stage 2 → Stage 3` zincirini derler; **`S1 == S2 == S3` saf MLIR SHA-256** ve **`S2.o == S3.o` SHA-256** sabit nokta eşitliğini doğrular, ardından `test:s1` ve `test:s2` koşularını yürütür.

---

## 5. Komut Satırı Kullanımı

```bash
# Stage 0
node index.js <giris.ts> [-o <cikti>] [-t <triple>] [-f <format>] [-L <dir>] [-l <lib>] [--dump-mlir] [--dump-llvm] [--jit] [--header [dosya]]

# Stage 1 / Stage 2
./bin/rypec <giris.ts> [-o <cikti>] [-t <triple>] [-f <format>] [-L <dir>] [-l <lib>] [--dump-mlir] [--dump-llvm] [--jit] [--header [dosya]]
```

---

## 6. Lisans

Bu proje [GNU General Public License v3.0 (GPLv3)](LICENSE) ile lisanslanmıştır.
