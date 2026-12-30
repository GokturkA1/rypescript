// playground/std_test.ts
// RypeScript Standart Kütüphanesi (std/) Kapsamlı Entegrasyon ve Doğrulama Testi

import { Buffer, File, Path, basename, dirname, extname, join, CommandLine, getenv, Process, exit, console } from "../src/std/index.ts";

function assert(condition: bool, message: string): void {
  if (!condition) {
    console.log("[FAIL] Assert failed:", message);
    exit(1);
  }
}

export function main(args: string[]): i32 {
  console.log("==================================================");
  console.log("   RYPESCRIPT STANDART KÜTÜPHANE DOĞRULAMA TESTİ  ");
  console.log("==================================================");

  // -----------------------------------------------------------------
  // 1. BUFFER TESTLERİ (std/buffer.ts)
  // -----------------------------------------------------------------
  console.log("\n[1/4] std/buffer.ts testleri yürütülüyor...");
  {
    let buf = new Buffer(32);
    assert((buf.ptr as i64) !== 0, "Buffer ptr geçerli bir adrese sahip olmalı");
    assert(buf.capacity === 32, "Buffer kapasitesi 32 olmalı");

    // Byte (U8) testi
    buf.writeU8(0, 65); // 'A'
    buf.writeU8(1, 66); // 'B'
    buf.writeU8(2, 67); // 'C'
    assert(buf.readU8(0) === 65, "buf.readU8(0) === 65 ('A')");
    assert(buf.readU8(1) === 66, "buf.readU8(1) === 66 ('B')");
    assert(buf.readU8(2) === 67, "buf.readU8(2) === 67 ('C')");

    // Int32 testi
    buf.writeI32(4, 12345678);
    assert(buf.readI32(4) === 12345678, "buf.readI32(4) === 12345678");

    // Float64 testi
    buf.writeF64(8, 2.7182818284);
    let valF64 = buf.readF64(8);
    assert(valF64 > 2.71 && valF64 < 2.72, "buf.readF64(8) ~= 2.71828");

    buf.dispose();
    assert(buf.ptr === null, "buf.dispose() sonrası ptr null olmalı");
    console.log("  ✓ Buffer read/write ve dispose başarılı.");

    // String dönüşüm ve dilimleme (slice) testi
    let strOriginal = "Hello RypeScript!";
    let strBuf = Buffer.fromString(strOriginal);
    assert(strBuf.length === strOriginal.length, "strBuf.length metin uzunluğuna eşit olmalı");

    let converted = strBuf.toString();
    assert(converted === strOriginal, "strBuf.toString() orijinal metne eşit olmalı");

    let sliced = strBuf.slice(0, 5);
    let slicedStr = sliced.toString();
    assert(slicedStr === "Hello", "strBuf.slice(0, 5).toString() === 'Hello'");

    strBuf.dispose();
    sliced.dispose();
    console.log("  ✓ Buffer.fromString, toString ve slice başarılı.");

    // RAII (using) testi
    {
      using raiiBuf = new Buffer(16);
      raiiBuf.writeU8(0, 99);
      assert(raiiBuf.readU8(0) === 99, "raiiBuf.readU8(0) === 99");
    }
    console.log("  ✓ using Buffer (RAII otomatik temizlik) başarılı.");
  }

  // -----------------------------------------------------------------
  // 2. DOSYA SİSTEMİ TESTLERİ (std/fs.ts)
  // -----------------------------------------------------------------
  console.log("\n[2/4] std/fs.ts testleri yürütülüyor...");
  {
    let testFilePath = "playground/tmp_std_test.txt";
    let fileContent = "RypeScript Standart Kütüphane FS Modülü\nİkinci Satır: Başarıyla Yazıldı.\n";

    // Dosyaya yazma
    let writeRes = File.writeText(testFilePath, fileContent);
    assert(writeRes.ok === true, "File.writeText başarılı olmalı");

    // Varlık kontrolü
    assert(File.exists(testFilePath) === true, "File.exists mevcut dosya için true dönmeli");
    assert(File.exists("playground/kesinlikle_yok_olan_dosya_xyz123.tmp") === false, "File.exists var olmayan dosya için false dönmeli");

    // Dosyadan okuma
    let readRes = File.readText(testFilePath);
    assert(readRes.ok === true, "File.readText başarılı olmalı");
    assert(readRes.value === fileContent, "Okunan içerik yazılan içerikle birebir aynı olmalı");

    // Dosyayı silme ve temizleme
    let removeOk = File.remove(testFilePath);
    assert(removeOk === true, "File.remove dosyayı başarıyla silmeli");
    assert(File.exists(testFilePath) === false, "Silinen dosya artık mevcut olmamalı");

    console.log("  ✓ File.writeText, File.exists, File.readText ve File.remove başarılı.");
  }

  // -----------------------------------------------------------------
  // 3. DOSYA YOLU TESTLERİ (std/path.ts)
  // -----------------------------------------------------------------
  console.log("\n[3/4] std/path.ts testleri yürütülüyor...");
  {
    // Path sınıfı statik metotları
    assert(Path.basename("std/buffer.ts") === "buffer.ts", "Path.basename('std/buffer.ts') === 'buffer.ts'");
    assert(Path.basename("/var/log/syslog") === "syslog", "Path.basename('/var/log/syslog') === 'syslog'");
    assert(Path.dirname("std/buffer.ts") === "std", "Path.dirname('std/buffer.ts') === 'std'");
    assert(Path.dirname("/usr/local/bin") === "/usr/local", "Path.dirname('/usr/local/bin') === '/usr/local'");
    assert(Path.extname("std/buffer.ts") === ".ts", "Path.extname('std/buffer.ts') === '.ts'");
    assert(Path.extname("archive.tar.gz") === ".gz", "Path.extname('archive.tar.gz') === '.gz'");
    assert(Path.extname("README") === "", "Path.extname('README') === ''");
    assert(Path.join("std", "buffer.ts") === "std/buffer.ts", "Path.join('std', 'buffer.ts') === 'std/buffer.ts'");
    assert(Path.join("std/", "/buffer.ts") === "std/buffer.ts", "Path.join('std/', '/buffer.ts') === 'std/buffer.ts'");

    // Serbest fonksiyonlar (standalone functions)
    assert(basename("a/b/c.txt") === "c.txt", "basename('a/b/c.txt') === 'c.txt'");
    assert(dirname("a/b/c.txt") === "a/b", "dirname('a/b/c.txt') === 'a/b'");
    assert(extname("a/b/c.txt") === ".txt", "extname('a/b/c.txt') === '.txt'");
    assert(join("folder", "subfolder") === "folder/subfolder", "join('folder', 'subfolder') === 'folder/subfolder'");

    console.log("  ✓ Path.basename, Path.dirname, Path.extname ve Path.join başarılı.");
  }

  // -----------------------------------------------------------------
  // 4. SÜREÇ VE KOMUT SATIRI TESTLERİ (std/process.ts)
  // -----------------------------------------------------------------
  console.log("\n[4/4] std/process.ts testleri yürütülüyor...");
  {
    // getenv testi
    let pathEnv = getenv("PATH");
    assert(pathEnv !== null, "getenv('PATH') null olmamalı");
    console.log("  PATH ortam değişkeni tespit edildi (uzunluk:", pathEnv.length, ")");

    let nonExistentEnv = getenv("RYPESCRIPT_NON_EXISTENT_ENV_KEY_XYZ");
    assert(nonExistentEnv === null, "Var olmayan ortam değişkeni null dönmeli");

    // CommandLine ayrıştırıcı testi
    let fakeArgs: string[] = ["rype", "--verbose", "-o", "bin/output", "--mode=release", "entry.ts"];
    let cli = CommandLine.parse(fakeArgs);

    assert(cli.hasFlag("--verbose") === true, "cli.hasFlag('--verbose') === true");
    assert(cli.hasFlag("--debug") === false, "cli.hasFlag('--debug') === false");
    assert(cli.getOption("-o") === "bin/output", "cli.getOption('-o') === 'bin/output'");
    assert(cli.getOption("--mode") === "release", "cli.getOption('--mode') === 'release'");
    assert(cli.get(0) === "rype", "cli.get(0) === 'rype'");
    assert(cli.get(5) === "entry.ts", "cli.get(5) === 'entry.ts'");

    console.log("  ✓ getenv ve CommandLine bayrak/seçenek ayrıştırması başarılı.");
  }

  console.log("\n==================================================");
  console.log("✓ TÜM STANDART KÜTÜPHANE TESTLERİ BAŞARIYLA GEÇTİ!");
  console.log("==================================================");
  return 0;
}
