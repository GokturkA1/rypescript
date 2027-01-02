// stage1/main.ts
// RypeScript Compiler (Stage 1) - Native Binary CLI & Orchestrator

import { CommandLine } from "../std/process.ts";
import { File } from "../std/fs.ts";
import { println, print, eprintln } from "../std/io.ts";
import { TargetManager, TargetInfo, ArgNode, ArgList } from "./engine/TargetManager.ts";
import { CompilerEngine } from "./engine/CompilerEngine.ts";
import { ModuleResolver, ResolveResult, StringNode } from "./frontend/ModuleResolver.ts";
import { SemanticAnalyzer } from "./semantics/SemanticAnalyzer.ts";
import { DiagnosticReporter } from "./diagnostics.ts";
import { MLIRBuilder } from "./ir/MLIRBuilder.ts";
import { ASTLowering } from "./ir/ASTLowerer.ts";
import { HeaderGenerator } from "./runtime/HeaderGenerator.ts";

export function printHelp(): void {
  println("RypeScript Native Compiler (Stage 1)");
  println("Kullanım: rypec <giris_dosyasi.ts> [-o <cikti>] [-O0|-O1|-O2|-O3|-Os|-Oz] [-g|--debug] [--target <triple>] [--format <format>] [-L <dir>] [-l <lib>] [--standalone] [--static] [--dynamic] [--dump-mlir] [--dump-llvm] [--jit] [--header [dosya]]");
  println("");
  println("Seçenekler:");
  println("  -o <dosya>         Çıktı dosyasının adı (Varsayılan: app_native)");
  println("  -O0..-O3,-Os,-Oz   Optimizasyon seviyesi (Varsayılan: -O0; MLIR/LLVM opt -O1+)");
  println("  -g, --debug        Kaynak satır debug bilgisi üret (Linux DWARF / Windows CodeView)");
  println("  -t, --target <tr.> Hedef mimari triple (ör: x86_64-pc-linux-gnu, x86_64-w64-windows-gnu, wasm32-unknown-unknown)");
  println("  -f, --format <fmt> Çıktı formatı (elf, so, node, coff, exe, dll, mingw, wasm, macho, dylib)");
  println("  -L <dizin>         Ek linker kütüphane arama dizini (-Ldir veya -L dir)");
  println("  -l <kutuphane>     Bağlanacak ek kütüphane (-llib veya -l lib)");
  println("  --standalone       Taşınabilir mod");
  println("  --static           Tam bağımsız mod");
  println("  --dynamic          Dinamik mod (Varsayılan)");
  println("  --dump-mlir        Üretilen MLIR kodunu ekrana bas");
  println("  --dump-llvm        Üretilen LLVM IR kodunu <cikti>.ll dosyasına yaz");
  println("  --jit              MCJIT modunda bellekte çalıştır");
  println("  --header [dosya]   C başlık (.h) dosyası üret");
  println("  -h, --help         Bu yardım iletisini göster");
}

function toArgNodeList(head: StringNode): ArgList {
  let list = new ArgList();
  let curr = head;
  while (curr !== null) {
    list.push(curr.val);
    curr = curr.next;
  }
  return list;
}

export function main(args: string[]): i32 {
  let cli = CommandLine.parse(args);

  if (cli.hasFlag("--help") || cli.hasFlag("-h")) {
    printHelp();
    return 0;
  }

  let inputFile: string = "";
  let outputFile: string = "app_native";
  let rawTarget: string = "";
  let rawFormat: string = "";
  let linkMode: string = "dynamic";
  let optLevel: string = "O0";
  let debugInfo: boolean = false;
  let dumpMLIR: boolean = false;
  let dumpLLVM: boolean = false;
  let isJIT: boolean = false;
  let genHeader: boolean = false;
  let explicitHeaderFile: string = "";
  let extraLibDirs = new ArgList();
  let extraLibs = new ArgList();

  let count: number = args.length;
  for (let i: number = 1; i < count; i++) {
    let arg: string = args[i];
    if (arg === "-o" && i + 1 < count) {
      outputFile = args[i + 1];
      i = i + 1;
    } else if ((arg === "--target" || arg === "-t") && i + 1 < count) {
      rawTarget = args[i + 1];
      i = i + 1;
    } else if ((arg === "--format" || arg === "-f") && i + 1 < count) {
      rawFormat = args[i + 1];
      i = i + 1;
    } else if (arg === "--standalone") {
      linkMode = "standalone";
    } else if (arg === "--static") {
      linkMode = "static";
    } else if (arg === "--dynamic") {
      linkMode = "dynamic";
    } else if (arg === "--dump-mlir") {
      dumpMLIR = true;
    } else if (arg === "--dump-llvm") {
      dumpLLVM = true;
    } else if (arg === "--jit") {
      isJIT = true;
    } else if (arg === "-g" || arg === "--debug") {
      debugInfo = true;
    } else if (arg === "-O0" || arg === "-O1" || arg === "-O2" || arg === "-O3" || arg === "-Os" || arg === "-Oz") {
      optLevel = arg.slice(1, arg.length);
    } else if (arg.length >= 2 && arg.charCodeAt(0) === 45 && arg.charCodeAt(1) === 79) { // "-O*"
      eprintln("Hata: Geçersiz optimizasyon seviyesi: " + arg + " (desteklenen: -O0, -O1, -O2, -O3, -Os, -Oz)");
      return 1;
    } else if (arg === "--header") {
      genHeader = true;
      if (i + 1 < count && args[i + 1].length > 0 && args[i + 1].charCodeAt(0) !== 45) {
        explicitHeaderFile = args[i + 1];
        i = i + 1;
      }
    } else if (arg.length >= 2 && arg.charCodeAt(0) === 45 && arg.charCodeAt(1) === 76) { // "-L"
      if (arg.length > 2) {
        extraLibDirs.push(arg.slice(2, arg.length));
      } else if (i + 1 < count) {
        extraLibDirs.push(args[i + 1]);
        i = i + 1;
      }
    } else if (arg.length >= 2 && arg.charCodeAt(0) === 45 && arg.charCodeAt(1) === 108) { // "-l"
      if (arg.length > 2) {
        extraLibs.push(arg.slice(2, arg.length));
      } else if (i + 1 < count) {
        extraLibs.push(args[i + 1]);
        i = i + 1;
      }
    } else if (arg.length > 0 && arg.charCodeAt(0) !== 45 && inputFile.length === 0) {
      inputFile = arg;
    }
  }

  if (inputFile.length === 0) {
    printHelp();
    return 1;
  }

  if (!File.exists(inputFile)) {
    eprintln("Hata: Giriş dosyası bulunamadı: " + inputFile);
    return 1;
  }

  let targetInfo: TargetInfo = TargetManager.resolve(rawTarget, rawFormat, outputFile, isJIT, linkMode);
  println("[RTS] Giriş noktası: " + inputFile);
  println("[RTS] Hedef Triplet: " + targetInfo.triple + " [Format: " + targetInfo.format + ", Linker: " + targetInfo.linkerFlavor + ", Mod: " + targetInfo.linkMode + ", Opt: -" + optLevel + "]");

  let res: ResolveResult = ModuleResolver.resolve(inputFile);
  if (res.lastModule !== null) {
    res.lastModule.isEntry = true;
  }

  print("[RTS] Bulunan modüller (" + res.moduleCount + "): ");
  let currMod = res.firstModule;
  while (currMod !== null) {
    print(currMod.fileName);
    currMod = currMod.next;
    if (currMod !== null) {
      print(" -> ");
    }
  }
  println("");

  if (res.nativeLibCount > 0) {
    print("[RTS] Bağlanacak Native Kütüphaneler (" + res.nativeLibCount + "): ");
    let currLib = res.firstNativeLib;
    while (currLib !== null) {
      print(currLib.val);
      currLib = currLib.next;
      if (currLib !== null) print(", ");
    }
    println("");
  }

  if (res.headerCount > 0) {
    print("[RTS] Bulunan C Başlıkları (" + res.headerCount + "): ");
    let currH = res.firstHeader;
    while (currH !== null) {
      print(currH.val);
      currH = currH.next;
      if (currH !== null) print(", ");
    }
    println("");
  }

  let reporter = new DiagnosticReporter();
  let analyzer = new SemanticAnalyzer(res.firstModule, reporter);
  let semOk: boolean = analyzer.analyze();
  if (!semOk) {
    reporter.printAll();
    eprintln("Derleme Hatası: Semantik analiz başarısız.");
    return 1;
  }

  let builder = new MLIRBuilder(targetInfo);
  builder.debugEnabled = debugInfo;
  // Harici C başlık prototiplerini (LP64/LLP64 duyarlı) MLIR'a ekle
  let hdrNode = res.firstHeader;
  while (hdrNode !== null) {
    let proto = HeaderGenerator.scrapeHeaderFile(hdrNode.val, targetInfo);
    while (proto !== null) {
      if (proto.retMlir === "none") {
        builder.emitRaw("  func.func private @" + proto.name + "(" + proto.paramsMlir + ")");
      } else {
        builder.emitRaw("  func.func private @" + proto.name + "(" + proto.paramsMlir + ") -> " + proto.retMlir);
      }
      proto = proto.next;
    }
    hdrNode = hdrNode.next;
  }
  let lowerer = new ASTLowering(builder);
  if (debugInfo) {
    let dbgMod = res.firstModule;
    while (dbgMod !== null) {
      if (File.exists(dbgMod.filePath)) {
        let srcRes = File.readText(dbgMod.filePath);
        if (srcRes.ok) {
          reporter.registerSource(dbgMod.filePath, srcRes.value);
        }
      }
      dbgMod = dbgMod.next;
    }
    lowerer.debugReporter = reporter;
  }
  let mlirSource: string = lowerer.lowerModules(res.firstModule);
  if (dumpMLIR) {
    println("\n=== Üretilen MLIR (ham) ===\n" + mlirSource);
  }

  let nativeLibsList: ArgList = toArgNodeList(res.firstNativeLib);
  let ok: boolean = CompilerEngine.compile(
    mlirSource,
    outputFile,
    targetInfo,
    nativeLibsList.head,
    extraLibDirs.head,
    extraLibs.head,
    dumpLLVM,
    isJIT,
    optLevel,
    inputFile,
    debugInfo
  );
  if (!ok) {
    return 1;
  }

  if (!isJIT) {
    println("✓ Başarılı: ./" + outputFile + " [Format: " + targetInfo.format + ", Hedef: " + targetInfo.triple + "]");
    if (genHeader || targetInfo.isShared) {
      let headerPath: string = explicitHeaderFile;
      if (headerPath.length === 0) {
        headerPath = outputFile + ".h";
      }
      let hContent: string = HeaderGenerator.generate("RYPESCRIPT_EXPORT_H", lowerer.classRegistry, lowerer.enums, lowerer.funcRegistry);
      File.writeText(headerPath, hContent);
      println("✓ C Header üretildi: ./" + headerPath);
    }
  }
  return 0;
}
