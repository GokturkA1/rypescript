// stage1/src/frontend/ModuleResolver.ts
// Platform-bağımsız bağlantı: liboxc_parser (.so / .dll) -L/-l veya hedef bağlayıcı ile bağlanır.

import { File } from "../../std/fs.ts";
import { isAbsolute, dirname, basename, extname, join, normalize } from "../../std/path.ts";
import { eprintln } from "../../std/io.ts";
import { Process } from "../../std/process.ts";
import { DecoratorParser, ParseDecoratorsResult } from "./DecoratorParser.ts";
import { ASTDoc } from "./ASTNode.ts";

export declare function oxc_parse(filePath: pointer, sourceText: pointer): pointer;
export declare function oxc_free_string(ptr: pointer): void;

export class StringNode {
  val: string;
  next: StringNode;

  constructor(val: string) {
    this.val = val;
    this.next = null;
  }
}

function strEquals(a: string, b: string): boolean {
  if (a === b) return true;
  let len: number = a.length;
  if (len !== b.length) return false;
  for (let i: number = 0; i < len; i++) {
    if (a.charCodeAt(i) !== b.charCodeAt(i)) return false;
  }
  return true;
}

function copyCString(ptr: pointer): string {
  if (ptr === null) return "";
  let len: number = 0;
  while (ptr_read_u8(ptr, len) !== 0) {
    len = len + 1;
  }
  if (len === 0) return "";
  let buf: pointer = malloc(len + 1);
  if (buf === null) return "";
  for (let i: number = 0; i < len; i++) {
    ptr_write_u8(buf, i, ptr_read_u8(ptr, i));
  }
  ptr_write_u8(buf, len, 0);
  return buf as string;
}

function toPosixSlashes(p: string): string {
  let len: number = p.length;
  let hasBack: boolean = false;
  for (let i: number = 0; i < len; i++) {
    if (p.charCodeAt(i) === 92) { // '\\'
      hasBack = true;
      break;
    }
  }
  if (!hasBack) return p;
  let buf: pointer = malloc(len + 1);
  if (buf === null) return p;
  for (let i: number = 0; i < len; i++) {
    let ch: i32 = ptr_read_u8(p as pointer, i);
    if (ch === 92) ch = 47;
    ptr_write_u8(buf, i, ch);
  }
  ptr_write_u8(buf, len, 0);
  return buf as string;
}

function endsWithExt(pathStr: string, ext: string): boolean {
  let pLen: number = pathStr.length;
  let eLen: number = ext.length;
  if (pLen <= eLen) return false;
  for (let i: number = 0; i < eLen; i++) {
    if (pathStr.charCodeAt(pLen - eLen + i) !== ext.charCodeAt(i)) return false;
  }
  return true;
}

function startsWithPrefix(s: string, prefix: string): boolean {
  let sLen: number = s.length;
  let pLen: number = prefix.length;
  if (sLen < pLen) return false;
  for (let i: number = 0; i < pLen; i++) {
    if (s.charCodeAt(i) !== prefix.charCodeAt(i)) return false;
  }
  return true;
}

function extractStdSubpath(specifier: string): string {
  if (strEquals(specifier, "std")) return "index";
  if (startsWithPrefix(specifier, "std/")) return specifier.slice(4, specifier.length);
  if (startsWithPrefix(specifier, "std:")) {
    let sub: string = specifier.slice(4, specifier.length);
    if (sub.length === 0) return "index";
    return sub;
  }
  return "";
}

function tryResolveStdFile(stdDir: string, subPath: string): string {
  if (stdDir.length === 0) return "";
  let base: string = normalize(toPosixSlashes(join(stdDir, subPath)));
  if (File.exists(base)) return base;
  if (extname(base) !== ".ts") {
    let withTs: string = base + ".ts";
    if (File.exists(withTs)) return withTs;
  }
  let idxTs: string = normalize(toPosixSlashes(join(base, "index.ts")));
  if (File.exists(idxTs)) return idxTs;
  return "";
}

function resolveStdSpecifier(specifier: string): string {
  let subPath: string = extractStdSubpath(specifier);
  if (subPath.length === 0) return "";

  // 1. RYPESCRIPT_STD_DIR env var
  let envStd: string = Process.getenv("RYPESCRIPT_STD_DIR");
  if (envStd !== null && envStd.length > 0) {
    let foundEnv: string = tryResolveStdFile(envStd, subPath);
    if (foundEnv.length > 0) return foundEnv;
  }

  // 2. Çalışan rypec ikilisinin yanındaki std/ veya üst dizindeki ../std/
  if (Process.argc > 0 && Process.argv !== null) {
    let exePath: string = toPosixSlashes(Process.argv[0]);
    if (exePath.length > 0) {
      let exeDir: string = dirname(exePath);
      let nearStd: string = join(exeDir, "std");
      let foundNear: string = tryResolveStdFile(nearStd, subPath);
      if (foundNear.length > 0) return foundNear;

      let parentStd: string = join(join(exeDir, ".."), "std");
      let foundParent: string = tryResolveStdFile(parentStd, subPath);
      if (foundParent.length > 0) return foundParent;
    }
  }

  // 3. Mevcut çalışma dizinindeki ./std/
  let foundCwd: string = tryResolveStdFile("std", subPath);
  if (foundCwd.length > 0) return foundCwd;

  eprintln("[ModuleResolver] Yerleşik std modülü bulunamadı: " + specifier + " (aranan: RYPESCRIPT_STD_DIR, <exe>/std, <exe>/../std, ./std)");
  Process.exit(1);
  return "";
}

function replaceExtWithH(libPath: string, extLen: number): string {
  return libPath.slice(0, libPath.length - extLen) + ".h";
}

export class ModuleInfo {
  filePath: string;
  fileName: string;
  astJson: string;
  isEntry: boolean;
  decorators: ParseDecoratorsResult;
  next: ModuleInfo;

  constructor(filePath: string, fileName: string, astJson: string, isEntry: boolean, decorators: ParseDecoratorsResult) {
    this.filePath = filePath;
    this.fileName = fileName;
    this.astJson = astJson;
    this.isEntry = isEntry;
    this.decorators = decorators;
    this.next = null;
  }
}

export class ResolveResult {
  firstModule: ModuleInfo;
  lastModule: ModuleInfo;
  moduleCount: number;

  firstNativeLib: StringNode;
  lastNativeLib: StringNode;
  nativeLibCount: number;

  firstHeader: StringNode;
  lastHeader: StringNode;
  headerCount: number;

  visitedHead: StringNode;

  constructor() {
    this.firstModule = null;
    this.lastModule = null;
    this.moduleCount = 0;

    this.firstNativeLib = null;
    this.lastNativeLib = null;
    this.nativeLibCount = 0;

    this.firstHeader = null;
    this.lastHeader = null;
    this.headerCount = 0;

    this.visitedHead = null;
  }

  isVisited(path: string): boolean {
    let curr = this.visitedHead;
    while (curr !== null) {
      if (strEquals(curr.val, path)) {
        return true;
      }
      curr = curr.next;
    }
    return false;
  }

  addVisited(path: string): void {
    let node = new StringNode(path);
    node.next = this.visitedHead;
    this.visitedHead = node;
  }

  addModule(m: ModuleInfo): void {
    if (this.firstModule === null) {
      this.firstModule = m;
      this.lastModule = m;
    } else {
      this.lastModule.next = m;
      this.lastModule = m;
    }
    this.moduleCount = this.moduleCount + 1;
  }

  addNativeLib(l: string): void {
    let curr = this.firstNativeLib;
    while (curr !== null) {
      if (strEquals(curr.val, l)) return;
      curr = curr.next;
    }
    let node = new StringNode(l);
    if (this.firstNativeLib === null) {
      this.firstNativeLib = node;
      this.lastNativeLib = node;
    } else {
      this.lastNativeLib.next = node;
      this.lastNativeLib = node;
    }
    this.nativeLibCount = this.nativeLibCount + 1;
  }

  addHeaderFile(h: string): void {
    let curr = this.firstHeader;
    while (curr !== null) {
      if (strEquals(curr.val, h)) return;
      curr = curr.next;
    }
    let node = new StringNode(h);
    if (this.firstHeader === null) {
      this.firstHeader = node;
      this.lastHeader = node;
    } else {
      this.lastHeader.next = node;
      this.lastHeader = node;
    }
    this.headerCount = this.headerCount + 1;
  }
}

export class ModuleResolver {
  static resolve(entryFile: string): ResolveResult {
    let result = new ResolveResult();
    let normalizedEntry: string = normalize(toPosixSlashes(entryFile));
    ModuleResolver.visit(normalizedEntry, normalizedEntry, result);
    if (result.lastModule !== null) {
      result.lastModule.isEntry = true;
    }
    return result;
  }

  static visit(currentPath: string, entryFile: string, result: ResolveResult): void {
    let normPath: string = normalize(toPosixSlashes(currentPath));
    if (result.isVisited(normPath)) return;
    result.addVisited(normPath);

    if (!File.exists(normPath)) {
      eprintln("[ModuleResolver] Modül dosyası bulunamadı: " + normPath);
      Process.exit(1);
    }

    let readRes = File.readText(normPath);
    if (!readRes.ok) {
      eprintln("[ModuleResolver] Dosya okuma hatası: " + normPath);
      Process.exit(1);
    }
    let rawSource: string = readRes.value;

    let decRes = DecoratorParser.parseTopLevelDecorators(rawSource);
    let maskedSource: string = decRes.maskedSource;

    let resPtr: pointer = oxc_parse(normPath as pointer, maskedSource as pointer);
    if (resPtr === null) {
      eprintln("[ModuleResolver] oxc_parse null döndürdü: " + normPath);
      Process.exit(1);
    }

    // JSON string'i RypeScript heap'ine kopyala ve oxc tarafındaki belleği hemen serbest bırak
    let jsonStr: string = copyCString(resPtr);
    oxc_free_string(resPtr);

    if (jsonStr.length === 0) {
      eprintln("[ModuleResolver] oxc_parse boş JSON döndürdü: " + normPath);
      Process.exit(1);
    }

    let astDoc = new ASTDoc(jsonStr);
    if (astDoc.root === null) {
      eprintln("[ModuleResolver] JSON ayrıştırma hatası: " + normPath);
      Process.exit(1);
    }

    let errs = astDoc.root.get("errors");
    if (errs !== null && errs.size() > 0) {
      eprintln("[ModuleResolver] Syntax Hatası: " + basename(normPath));
      astDoc.dispose();
      Process.exit(1);
    }

    let prog = astDoc.root.get("program");
    if (prog !== null) {
      let body = prog.get("body");
      if (body !== null) {
        let count: number = body.size();
        let dir: string = dirname(normPath);

        for (let i: number = 0; i < count; i++) {
          let stmt = body.at(i);
          if (stmt === null) continue;
          let t: string = stmt.getString("type");
          if (t === "ImportDeclaration") {
            let srcNode = stmt.get("source");
            if (srcNode === null) continue;
            let specifier: string = toPosixSlashes(srcNode.getString("value"));
            let stdSub: string = extractStdSubpath(specifier);
            if (stdSub.length > 0) {
              let stdFile: string = resolveStdSpecifier(specifier);
              ModuleResolver.visit(stdFile, entryFile, result);
              continue;
            }

            let targetFile: string = isAbsolute(specifier)
              ? normalize(specifier)
              : join(dir, specifier);

            if (endsWithExt(specifier, ".h")) {
              result.addHeaderFile(targetFile);
              continue;
            }

            let extLen: number = 0;
            if (endsWithExt(specifier, ".so")) extLen = 3;
            else if (endsWithExt(specifier, ".a")) extLen = 2;
            else if (endsWithExt(specifier, ".dylib")) extLen = 6;
            else if (endsWithExt(specifier, ".dll")) extLen = 4;
            else if (endsWithExt(specifier, ".lib")) extLen = 4;

            if (extLen > 0) {
              result.addNativeLib(targetFile);
              let companionH: string = replaceExtWithH(targetFile, extLen);
              if (File.exists(companionH)) {
                result.addHeaderFile(companionH);
              }
              continue;
            }

            let ext: string = extname(targetFile);
            if (ext !== ".ts" && ext !== ".js") {
              if (File.exists(targetFile + ".ts")) {
                targetFile = targetFile + ".ts";
              } else if (File.exists(targetFile + ".js")) {
                targetFile = targetFile + ".js";
              }
            }

            ModuleResolver.visit(targetFile, entryFile, result);
          }
        }
      }
    }

    astDoc.dispose();

    let baseName: string = basename(normPath);
    let isEntry: boolean = strEquals(normPath, entryFile);
    let mod = new ModuleInfo(normPath, baseName, jsonStr, isEntry, decRes);
    result.addModule(mod);
  }
}
