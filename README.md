# RypeScript

RypeScript, TypeScript sözlüksel yapısını temel alarak statik tipli sistem programlama yaklaşımını inceleyen, MLIR ve LLVM altyapısı üzerinde doğrudan yerel makine koduna (native binary) derlenen **saf self-hosting** deneysel bir dildir.

Bu proje bir Proof of Concept (PoC) ve kişisel hobi çalışmasıdır. Endüstriyel üretim ortamları için tasarlanmamıştır; ticari, kararlılık veya güvenlik garantisi sunmaz.

> **Arşivlenmiş Stage 0 (JS / `node:ffi`):** Eski JavaScript referans derleyicisi `0.1.2` sürümüyle birlikte kalıcı olarak **`legacy/stage0-js`** dalında arşivlenmiştir. `main` dalı yalnızca saf self-hosting RypeScript derleyicisini barındırır ve sabitlenmiş `0.2.0` Release ikilisi (`bootstrap.json`) üzerinden bootstrap edilir.

---

## 1. Mimari Genel Bakış

1. **Ayrıştırma (Frontend - `oxc-parser`):** Rust tabanlı OXC ayrıştırıcısı C-FFI (`oxc_parse_with_options`) üzerinden AST üretir.
2. **Semantik Analiz ve Tip Denetimi (`src/semantics`, `src/diagnostics.ts`):** İki geçişli imza/gövde denetimi ve C `.h` prototip kaydı yapılır.
3. **MLIR Ara Temsili (Lowering - `src/ir`):** AST düğümleri MLIR lehçelerine (`func`, `arith`, `vector`, `llvm`, `cf`, `scf`) bellek üzerinde dönüştürülür.
4. **Optimizasyon ve LLVM Kod Üretimi (`src/engine`):** `-O0`, `-O1`, `-O2`, `-O3`, `-Os`, `-Oz` seviyelerinde MLIR pass'leri (`inline`, `sccp`, `canonicalize`, `cse`, `loop-invariant-code-motion`, `symbol-dce`) ve LLVM New Pass Manager (`LLVMRunPasses`) çalışır; `--jit` modu MCJIT ile doğrudan bellekte yürütür.
5. **Bağlama (`native/bridge/rypescript_bridge.cpp`):** Entegre LLD sürücüleri (`elf`, `coff`, `macho`, `wasm`, `mingw`) doğrudan nesne dosyalarını bağlar.

---

## 2. Dizin Yapısı

```text
rypescript/
├── src/                # Saf self-hosting RypeScript derleyicisi (src/main.ts giriş)
├── std/                # Tek kök standart kütüphane (buffer, fs, io, path, process, stringbuilder)
├── native/bridge/      # LLD + JSON C-ABI köprüsü (rypescript_bridge.cpp)
├── oxc-parser/         # Rust tabanlı C-FFI AST ayrıştırıcı
├── scripts/            # Seed indirme, native derleme, döngü kontrolü, bootstrap, benchmark
├── tests/              # Birleşik 33'lü test matrisi (tests/run.mjs)
├── benchmarks/         # -O0/-O2/-O3/-Os performans testleri
├── bin/                # Yerel derleme ve seed çıktıları (git dışı)
├── docs/               # Teknik şartname ve dil dokümantasyonu
├── bootstrap.json      # Sabitlenmiş seed sürümü ve SHA-256 doğrulama manifestosu
├── rypescript.d.ts     # IDE ve dil sunucusu için ortam tip bildirimleri
├── tsconfig.json       # TypeScript yapılandırması
└── LICENSE             # GNU General Public License v3.0
```

---

## 3. Staged Bootstrapping Kuralı

Derleyici kendi kaynak kodunu (`src/`) sabitlenmiş **`0.2.0`** seed ikilisi (`bootstrap.json`) ile derler:
- **`src/`** içinde yalnızca sabitlenmiş seed derleyicisinin desteklediği dil özellikleri kullanılabilir (yeni bir dil özelliği eklendiğinde önce derleyici onu derleyecek yeteneği kazanıp yeni bir release'le seed olarak sabitlenir, ardından `src/` içinde kullanılır).
- `npm run bootstrap`, **`Seed (0.2.0) → Stage 1 → Stage 2 → Stage 3`** zincirini çalıştırır ve **`S1 == S2 == S3` saf MLIR SHA-256** ile **`S2.o == S3.o` SHA-256** sabit nokta eşitliğini doğrular.
- Seed ikilisi `bin/seed/` altında kendi native kütüphaneleriyle izole tutulur; derlenen yeni `Stage 1/2/3` her zaman taze üretilmiş `bin/` native kütüphanelerine bağlanır.

---

## 4. Kurulum, Derleme ve Test (Linux + Windows)

### Gereksinimler

* **Node.js `>= 26.0.0`** (build/bootstrap/test yardımcı scriptleri ve Windows `.dll` testindeki `node:ffi` için; npm çalışma zamanı bağımlılığı yoktur)
* **Rust / Cargo** (`oxc-parser` için)
* **Linux:** Clang++, LLVM, MLIR (`libMLIR-C.so`), LLD
* **Windows:** MSYS2 UCRT64 (`clang`, `llvm`, `mlir`, `lld`, `winpthreads`)

Ortam değişkeni override'ları: `RYPESCRIPT_SEED`, `RYPESCRIPT_MLIR_LIB`, `RYPESCRIPT_LLVM_LIB`, `RYPESCRIPT_BRIDGE_LIB`, `RYPESCRIPT_NODE_LIB`, `MSYS2_UCRT64_ROOT`, `MSYS2_UCRT64_BIN`.

### Adımlar

```bash
npm run build:oxc        # Linux: bin/liboxc_parser.{so,a} | Windows: bin/oxc_parser.dll + .dll.a
npm run build:bridge     # Linux: bin/librypescript_bridge.so | Windows: bin/rypescript_bridge.dll + .dll.a
npm run build:mlir-win   # Yalnızca Windows: MSYS2 libMLIR-C.dll doğrulama / fallback derleme
npm run fetch:seed       # Sabitlenmiş 0.2.0 seed ikilisini bin/seed/ altına indirir (SHA-256 doğrular)
npm run check:cycles     # src/ + std/ import grafiğinde 0 döngü kontrolü
npm run bootstrap        # Seed -> Stage 1 -> Stage 2 -> Stage 3 + sabit nokta + 33'lü testler
```

### Testler ve Benchmark

```bash
npm run test:s1                            # Stage 1 test suite (33 senaryo)
npm run test:s2                            # Stage 2 test suite (33 senaryo)
node tests/run.mjs --stage 1 --opt O3      # Optimizasyonlu Stage 1 testleri
npm run bench                              # -O0 / -O2 / -O3 / -Os benchmark (Stage 1)
```

---

## 5. Komut Satırı Kullanımı

```bash
./bin/rypec <giris.ts> [-o <cikti>] [-O0|-O1|-O2|-O3|-Os|-Oz] [-t <triple>] [-f <format>] [-L <dir>] [-l <lib>] [--dump-mlir] [--dump-llvm] [--jit] [--header [dosya]]
```

---

## 6. Lisans

Bu proje [GNU General Public License v3.0 (GPLv3)](LICENSE) ile lisanslanmıştır.
