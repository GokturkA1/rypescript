// stage1/src/runtime/HeaderGenerator.ts
// Gerçek C Header (.h) Üretici ve LP64/LLP64 Duyarlı C Header Scraper

import { StringBuilder } from "../../std/stringbuilder.ts";
import { TargetInfo } from "../engine/TargetManager.ts";
import { File } from "../../std/fs.ts";
import { ClassRegistry, EnumRegistry, FunctionRegistry, strEqUtil } from "../ir/LowererTypes.ts";

export class CHeaderProto {
  name: string;
  retMlir: string;
  paramsMlir: string;
  next: CHeaderProto;

  constructor(name: string, retMlir: string, paramsMlir: string) {
    this.name = name;
    this.retMlir = retMlir;
    this.paramsMlir = paramsMlir;
    this.next = null;
  }
}

function isIdentChar(ch: number): boolean {
  return (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || (ch >= 48 && ch <= 57) || ch === 95;
}

function trimStr(s: string): string {
  let start: number = 0;
  let end: number = s.length;
  while (start < end && (s.charCodeAt(start) === 32 || s.charCodeAt(start) === 9 || s.charCodeAt(start) === 13 || s.charCodeAt(start) === 10)) start = start + 1;
  while (end > start && (s.charCodeAt(end - 1) === 32 || s.charCodeAt(end - 1) === 9 || s.charCodeAt(end - 1) === 13 || s.charCodeAt(end - 1) === 10)) end = end - 1;
  return s.slice(start, end);
}

function containsToken(haystack: string, needle: string): boolean {
  let hl: number = haystack.length;
  let nl: number = needle.length;
  if (nl === 0 || hl < nl) return false;
  for (let i: number = 0; i <= hl - nl; i++) {
    let ok: boolean = true;
    for (let j: number = 0; j < nl; j++) {
      if (haystack.charCodeAt(i + j) !== needle.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    let leftOk: boolean = i === 0 || !isIdentChar(haystack.charCodeAt(i - 1));
    let rightOk: boolean = i + nl === hl || !isIdentChar(haystack.charCodeAt(i + nl));
    if (leftOk && rightOk) return true;
  }
  return false;
}

export class HeaderGenerator {
  static mlirToCType(mlirType: string, isString: boolean): string {
    if (isString) return "const char*";
    if (mlirType === "none") return "void";
    if (mlirType === "f64") return "double";
    if (mlirType === "f32") return "float";
    if (mlirType === "i64") return "int64_t";
    if (mlirType === "i32") return "int32_t";
    if (mlirType === "i16") return "int16_t";
    if (mlirType === "i8") return "int8_t";
    if (mlirType === "i1") return "bool";
    if (mlirType === "!llvm.ptr") return "void*";
    return "double";
  }

  // Linux LP64 (long -> i64) vs Windows LLP64 (long -> i32)
  static cTypeToMlir(rawCType: string, targetInfo: TargetInfo): string {
    let c: string = trimStr(rawCType);
    for (let i: number = 0; i < c.length; i++) {
      if (c.charCodeAt(i) === 42) return "!llvm.ptr"; // '*'
    }
    if (containsToken(c, "void")) return "none";
    if (containsToken(c, "double")) return "f64";
    if (containsToken(c, "float")) return "f32";
    if (containsToken(c, "bool") || containsToken(c, "_Bool")) return "i1";
    if (containsToken(c, "int64_t") || containsToken(c, "uint64_t") || containsToken(c, "size_t") || containsToken(c, "ssize_t")) return "i64";
    if (containsToken(c, "int32_t") || containsToken(c, "uint32_t")) return "i32";
    if (containsToken(c, "int16_t") || containsToken(c, "uint16_t") || containsToken(c, "short")) return "i16";
    if (containsToken(c, "int8_t") || containsToken(c, "uint8_t") || containsToken(c, "char")) return "i8";
    if (containsToken(c, "long")) {
      if (containsToken(c, "long long")) return "i64";
      let isWin: boolean = targetInfo !== null && targetInfo.isWindows;
      return isWin ? "i32" : "i64";
    }
    if (containsToken(c, "int") || containsToken(c, "unsigned")) return "i32";
    return "i64";
  }

  // Basit, güvenli C header prototip scraper (harici C fonksiyonlarını okur)
  static scrapeHeaderFile(headerPath: string, targetInfo: TargetInfo): CHeaderProto {
    if (!File.exists(headerPath)) return null;
    let readRes = File.readText(headerPath);
    if (!readRes.ok) return null;
    let src: string = readRes.value;
    let len: number = src.length;
    let head: CHeaderProto = null;

    let i: number = 0;
    while (i < len) {
      // Satır başı veya ';' sonrası
      let lineStart: number = i;
      while (i < len && src.charCodeAt(i) !== 10 && src.charCodeAt(i) !== 59) i = i + 1;
      let line: string = trimStr(src.slice(lineStart, i));
      if (i < len) i = i + 1;

      if (line.length === 0) continue;
      if (line.charCodeAt(0) === 35 || line.charCodeAt(0) === 47) continue; // '#' or '/'

      let openP: number = -1;
      let closeP: number = -1;
      for (let k: number = 0; k < line.length; k++) {
        let ch = line.charCodeAt(k);
        if (ch === 40 && openP === -1) openP = k;
        else if (ch === 41) closeP = k;
      }
      if (openP <= 0 || closeP <= openP) continue;

      let beforeP: string = trimStr(line.slice(0, openP));
      let argsPart: string = trimStr(line.slice(openP + 1, closeP));

      let splitIdx: number = beforeP.length - 1;
      while (splitIdx >= 0 && isIdentChar(beforeP.charCodeAt(splitIdx))) splitIdx = splitIdx - 1;
      let fnName: string = trimStr(beforeP.slice(splitIdx + 1, beforeP.length));
      let retPart: string = trimStr(beforeP.slice(0, splitIdx + 1));

      if (fnName.length === 0 || retPart.length === 0) continue;
      if (fnName === "if" || fnName === "for" || fnName === "while" || fnName === "switch" || fnName === "sizeof") continue;

      let retMlir: string = HeaderGenerator.cTypeToMlir(retPart, targetInfo);
      let paramsMlir: string = "";
      if (argsPart.length > 0 && argsPart !== "void") {
        let pStart: number = 0;
        let pCount: number = 0;
        for (let k: number = 0; k <= argsPart.length; k++) {
          if (k === argsPart.length || argsPart.charCodeAt(k) === 44) {
            let pSeg: string = trimStr(argsPart.slice(pStart, k));
            pStart = k + 1;
            if (pSeg.length === 0 || pSeg === "...") continue;
            let pMlir: string = HeaderGenerator.cTypeToMlir(pSeg, targetInfo);
            if (pCount > 0) paramsMlir = paramsMlir + ", ";
            paramsMlir = paramsMlir + pMlir;
            pCount = pCount + 1;
          }
        }
      }

      let node = new CHeaderProto(fnName, retMlir, paramsMlir);
      node.next = head;
      head = node;
    }
    return head;
  }

  static generate(guardName: string, classReg?: ClassRegistry, enumReg?: EnumRegistry, funcReg?: FunctionRegistry): string {
    let sb = new StringBuilder(1024);
    let guard: string = guardName.length > 0 ? guardName : "RYPESCRIPT_EXPORT_H";
    sb.appendLine("#ifndef " + guard);
    sb.appendLine("#define " + guard);
    sb.appendLine("");
    sb.appendLine("#include <stdint.h>");
    sb.appendLine("#include <stdbool.h>");
    sb.appendLine("");
    sb.appendLine("#ifdef __cplusplus");
    sb.appendLine("extern \"C\" {");
    sb.appendLine("#endif");
    sb.appendLine("");

    // Enum bildirimleri (boş enumları atla)
    if (enumReg !== null && enumReg !== undefined) {
      let en = enumReg.head;
      while (en !== null) {
        if (en.membersHead !== null) {
          let hasNum: boolean = false;
          let m = en.membersHead;
          while (m !== null) {
            if (!m.isString) { hasNum = true; break; }
            m = m.next;
          }
          if (hasNum) {
            sb.appendLine("typedef enum {");
            m = en.membersHead;
            while (m !== null) {
              if (!m.isString) {
                sb.appendLine("    " + en.name + "_" + m.name + " = " + m.val + ",");
              }
              m = m.next;
            }
            sb.appendLine("} " + en.name + ";");
            sb.appendLine("");
          }
        }
        en = en.next;
      }
    }

    // Struct / Class bildirimleri
    if (classReg !== null && classReg !== undefined) {
      let cls = classReg.head;
      while (cls !== null) {
        if (!cls.isInterface && cls.fieldsHead !== null) {
          sb.appendLine("typedef struct " + cls.name + " {");
          sb.appendLine("    int32_t _type_id;");
          let f = cls.fieldsHead;
          while (f !== null) {
            sb.appendLine("    " + HeaderGenerator.mlirToCType(f.type, f.isString) + " " + f.name + ";");
            f = f.next;
          }
          sb.appendLine("} " + cls.name + ";");
          sb.appendLine("");
        }
        cls = cls.next;
      }
    }

    // Export edilen C fonksiyon imzaları
    if (funcReg !== null && funcReg !== undefined) {
      let fn = funcReg.head;
      while (fn !== null) {
        let name: string = fn.name;
        if (!fn.isAbstract && name.length > 0 && name !== "main" && name !== "user_main_entry" && name !== "__anon_call") {
          let skip: boolean = false;
          if (name.length >= 4 && name.slice(0, 4) === "rts_") skip = true;
          if (name.length >= 2 && name.slice(0, 2) === "__") skip = true;
          if (!skip) {
            let retC: string = HeaderGenerator.mlirToCType(fn.retType, fn.isRetString);
            let pList: string = "";
            for (let i: number = 0; i < fn.paramCount; i++) {
              if (i > 0) pList = pList + ", ";
              pList = pList + HeaderGenerator.mlirToCType(fn.getParam(i), false) + " arg" + i;
            }
            if (pList.length === 0) pList = "void";
            sb.appendLine(retC + " " + name + "(" + pList + ");");
          }
        }
        fn = fn.next;
      }
    }

    sb.appendLine("");
    sb.appendLine("#ifdef __cplusplus");
    sb.appendLine("}");
    sb.appendLine("#endif");
    sb.appendLine("");
    sb.appendLine("#endif // " + guard);
    return sb.toString();
  }
}
