// tests/std_modules_test.ts
// Yerleşik "std/..." ve "std:..." çözümleme + std Faz 1 modüllerinin gerçek doğrulama testi.

import { console, exit } from "std/io";
import { PI, E, abs, min, max, clamp, floor, ceil, round, trunc, sqrt, pow, isNaN, isFinite } from "std:math";
import { equals, contains, indexOf, startsWith, endsWith, trim, trimStart, trimEnd, slice, toUpperCase, toLowerCase, replace, utf8Length, repeat } from "std:string";
import { File } from "std:fs";
import { Path, isAbsolute, basename, dirname, extname, normalize, join } from "std/path";
import { get, has, getOr } from "std:env";
import { nowUnixMs, nowUnixSec, monotonicMs, sleepMs } from "std:time";
import { IntVec, F64Vec, StringVec } from "std:collections";

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    console.log("[FAIL]", msg);
    exit(1);
  }
}

export function main(args: string[]): i32 {
  console.log("=== STD FAZ 1 TEST SUITE ===");

  // 1. std:math
  assert(PI > 3.14 && PI < 3.15, "PI aralığı");
  assert(E > 2.71 && E < 2.72, "E aralığı");
  assert(abs(-42.5) === 42.5, "abs negatif");
  assert(abs(7.0) === 7.0, "abs pozitif");
  assert(min(3.0, 9.0) === 3.0, "min");
  assert(max(3.0, 9.0) === 9.0, "max");
  assert(clamp(-5.0, 0.0, 10.0) === 0.0, "clamp alt");
  assert(clamp(25.0, 0.0, 10.0) === 10.0, "clamp üst");
  assert(clamp(4.0, 0.0, 10.0) === 4.0, "clamp orta");
  assert(floor(3.9) === 3.0, "floor pozitif");
  assert(floor(-3.1) === -4.0, "floor negatif");
  assert(ceil(3.1) === 4.0, "ceil pozitif");
  assert(round(3.6) === 4.0, "round yukarı");
  assert(trunc(-3.9) === -3.0, "trunc negatif");
  assert(sqrt(81.0) === 9.0, "sqrt");
  assert(pow(2.0, 10.0) === 1024.0, "pow");
  assert(isNaN(0.0 / 0.0), "isNaN(NaN)");
  assert(!isNaN(1.0), "!isNaN(1.0)");
  assert(isFinite(123.45), "isFinite(123.45)");
  assert(!isFinite(1.0 / 0.0), "!isFinite(Inf)");
  let hexVal: i32 = 0xFE;
  assert((hexVal & 0xE0) === 0xE0, "hex literal i32 bitwise 0xE0");
  assert((0xF0 & 0xE0) === 0xE0, "hex literal bitwise 0xF0 & 0xE0");
  console.log("  ✓ std:math geçti");

  // 2. std:string
  let sample: string = "  Hello RypeScript  ";
  assert(equals(trim(sample), "Hello RypeScript"), "trim");
  assert(equals(trimStart(sample), "Hello RypeScript  "), "trimStart");
  assert(equals(trimEnd(sample), "  Hello RypeScript"), "trimEnd");
  assert(contains("RypeScript", "Script"), "contains");
  assert(!contains("RypeScript", "Rust"), "!contains");
  assert(indexOf("abracadabra", "cada", 0) === 4, "indexOf");
  assert(indexOf("abracadabra", "xyz", 0) === -1, "indexOf -1");
  assert(startsWith("hello.ts", "hello"), "startsWith");
  assert(endsWith("hello.ts", ".ts"), "endsWith");
  assert(equals(slice("abcdef", 2, 5), "cde"), "slice");
  assert(equals(toUpperCase("abC123"), "ABC123"), "toUpperCase");
  assert(equals(toLowerCase("ABc123"), "abc123"), "toLowerCase");
  assert(equals(replace("foo bar baz", "bar", "RYPE"), "foo RYPE baz"), "replace");
  assert(equals(repeat("ab", 3), "ababab"), "repeat");
  assert(equals(repeat("ab", 0), ""), "repeat 0");
  // UTF-8 code point sayımı: "Türkçe" = 6 code point (8 byte)
  assert(utf8Length("abc") === 3, "utf8Length ASCII");
  assert(utf8Length("Türkçe") === 6, "utf8Length UTF-8 Türkçe");
  assert(utf8Length("merhaba 🌍") === 9, "utf8Length emoji");
  console.log("  ✓ std:string geçti");

  // 3. std/path (POSIX + Windows sürücü harfi & ters bölü)
  assert(isAbsolute("/usr/local/bin"), "isAbsolute POSIX");
  assert(isAbsolute("C:\\Windows\\System32"), "isAbsolute Win backslash");
  assert(isAbsolute("D:/projects/rype"), "isAbsolute Win slash");
  assert(!isAbsolute("src/main.ts"), "!isAbsolute relative");
  assert(equals(basename("C:\\dir\\file.ts"), "file.ts"), "basename Win");
  assert(equals(dirname("C:\\dir\\sub\\file.ts"), "C:\\dir\\sub"), "dirname Win");
  assert(equals(dirname("C:\\file.ts"), "C:/"), "dirname Win root");
  assert(equals(extname("C:\\dir\\archive.tar.gz"), ".gz"), "extname");
  assert(equals(normalize("C:\\a\\b\\..\\..\\..\\c"), "C:/c"), "normalize Win clamp");
  assert(equals(join("C:\\foo\\bar", "../baz.ts"), "C:/foo/baz.ts"), "join Win");
  assert(Path.isAbsolute("/tmp/test"), "Path.isAbsolute");
  console.log("  ✓ std/path geçti");

  // 4. std:env
  assert(has("PATH") || has("Path"), "env has PATH");
  assert(!has("RYPESCRIPT_DEFINITELY_MISSING_ENV_XYZ987"), "env !has missing");
  assert(equals(getOr("RYPESCRIPT_DEFINITELY_MISSING_ENV_XYZ987", "fallback_val"), "fallback_val"), "env getOr fallback");
  let pathVal: string = get("PATH");
  if (pathVal.length === 0) pathVal = get("Path");
  assert(pathVal.length > 0, "env get PATH non-empty");
  console.log("  ✓ std:env geçti");

  // 5. std:fs (mkdir, fileSize, readText, writeText, RAII FileHandle)
  let tmpDir: string = "bin/tmp_std_mod_dir";
  let tmpFile: string = tmpDir + "/sample.txt";
  File.mkdir(tmpDir);
  let wRes = File.writeText(tmpFile, "Hello STD!");
  assert(wRes.ok, "File.writeText ok");
  assert(File.exists(tmpFile), "File.exists");
  assert(File.fileSize(tmpFile) === 10, "File.fileSize === 10");
  let rRes = File.readText(tmpFile);
  assert(rRes.ok && equals(rRes.value, "Hello STD!"), "File.readText");
  {
    let openRes = File.open(tmpFile, "rb");
    assert(openRes.ok, "File.open ok");
    using fh = openRes.value;
    assert(fh.isOpen(), "FileHandle isOpen");
    assert(fh.size() === 10, "FileHandle size");
    let allRes = fh.readAll();
    assert(allRes.ok && equals(allRes.value, "Hello STD!"), "FileHandle readAll");
  }
  assert(File.remove(tmpFile), "File.remove");
  console.log("  ✓ std:fs geçti");

  // 6. std:time
  let uSec: i64 = nowUnixSec();
  let uMs: i64 = nowUnixMs();
  assert(uSec > 1700000000, "nowUnixSec reasonable epoch");
  assert(uMs >= uSec * 1000, "nowUnixMs >= sec*1000");
  let t0: i64 = monotonicMs();
  sleepMs(25);
  let t1: i64 = monotonicMs();
  assert(t1 - t0 >= 10, "monotonicMs advanced after sleepMs(25)");
  console.log("  ✓ std:time geçti");

  // 7. std:collections (IntVec, F64Vec, StringVec + RAII using)
  {
    using iv = new IntVec(2);
    for (let i: i64 = 0; i < 20; i = i + 1) {
      assert(iv.push(i * 10), "IntVec push");
    }
    assert(iv.len() === 20, "IntVec len");
    assert(iv.get(0) === 0, "IntVec get 0");
    assert(iv.get(19) === 190, "IntVec get 19");
    assert(iv.set(5, 999), "IntVec set");
    assert(iv.get(5) === 999, "IntVec get updated");
    assert(iv.pop() === 190, "IntVec pop");
    assert(iv.len() === 19, "IntVec len after pop");
    iv.clear();
    assert(iv.len() === 0, "IntVec clear");
  }
  {
    using fv = new F64Vec(2);
    assert(fv.push(1.5), "F64Vec push 1");
    assert(fv.push(2.5), "F64Vec push 2");
    assert(fv.push(3.5), "F64Vec push 3");
    assert(fv.len() === 3, "F64Vec len");
    assert(fv.get(2) === 3.5, "F64Vec get");
    assert(fv.pop() === 3.5, "F64Vec pop");
  }
  {
    using sv = new StringVec(2);
    assert(sv.push("bir"), "StringVec push 1");
    assert(sv.push("iki"), "StringVec push 2");
    assert(sv.push("uc"), "StringVec push 3");
    assert(sv.len() === 3, "StringVec len");
    assert(equals(sv.get(1), "iki"), "StringVec get");
    assert(equals(sv.pop(), "uc"), "StringVec pop");
  }
  console.log("  ✓ std:collections geçti");

  console.log("✓ TÜM STD FAZ 1 TESTLERİ BAŞARIYLA GEÇTİ!");
  return 0;
}
