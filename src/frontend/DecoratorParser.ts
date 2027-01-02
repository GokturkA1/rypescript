// stage1/src/frontend/DecoratorParser.ts
// Top-level function ve interface decorator'larını satır/ofset düzenini bozmadan
// maskeleyen ve dinamik bağlı liste olarak toplayan katman.

import { StringBuilder } from "../../std/stringbuilder.ts";

export class DecoratorInfo {
  name: string;
  arg: string;
  next: DecoratorInfo;

  constructor(name: string, arg: string) {
    this.name = name;
    this.arg = arg;
    this.next = null;
  }
}

export class DecoratorTargetNode {
  targetName: string;
  listHead: DecoratorInfo;
  listTail: DecoratorInfo;
  next: DecoratorTargetNode;

  constructor(targetName: string) {
    this.targetName = targetName;
    this.listHead = null;
    this.listTail = null;
    this.next = null;
  }

  append(info: DecoratorInfo): void {
    if (this.listHead === null) {
      this.listHead = info;
      this.listTail = info;
    } else {
      this.listTail.next = info;
      this.listTail = info;
    }
  }
}

export class ParseDecoratorsResult {
  maskedSource: string;
  targetsHead: DecoratorTargetNode;
  targetsTail: DecoratorTargetNode;
  count: number;

  constructor(maskedSource: string) {
    this.maskedSource = maskedSource;
    this.targetsHead = null;
    this.targetsTail = null;
    this.count = 0;
  }

  findTarget(target: string): DecoratorTargetNode {
    let curr = this.targetsHead;
    while (curr !== null) {
      if (curr.targetName === target) return curr;
      curr = curr.next;
    }
    return null;
  }

  add(target: string, listHead: DecoratorInfo): void {
    if (target.length === 0 || listHead === null) return;
    let node = this.findTarget(target);
    if (node === null) {
      node = new DecoratorTargetNode(target);
      if (this.targetsHead === null) {
        this.targetsHead = node;
        this.targetsTail = node;
      } else {
        this.targetsTail.next = node;
        this.targetsTail = node;
      }
      this.count = this.count + 1;
    }
    let curr = listHead;
    while (curr !== null) {
      let nextDec = curr.next;
      curr.next = null;
      node.append(curr);
      curr = nextDec;
    }
  }

  addSingle(target: string, name: string, arg: string): void {
    if (target.length === 0 || name.length === 0) return;
    let info = new DecoratorInfo(name, arg);
    this.add(target, info);
  }

  getDecorators(target: string): DecoratorInfo {
    let node = this.findTarget(target);
    if (node === null) return null;
    return node.listHead;
  }

  hasDecorator(target: string, name: string): boolean {
    let curr = this.getDecorators(target);
    while (curr !== null) {
      if (curr.name === name) return true;
      curr = curr.next;
    }
    return false;
  }

  getDecoratorArg(target: string, name: string): string {
    let curr = this.getDecorators(target);
    while (curr !== null) {
      if (curr.name === name) return curr.arg;
      curr = curr.next;
    }
    return "";
  }
}

function isIdentStart(ch: number): boolean {
  return (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || ch === 95 || ch === 36;
}

function isIdentPart(ch: number): boolean {
  return isIdentStart(ch) || (ch >= 48 && ch <= 57);
}

function isWhitespace(ch: number): boolean {
  return ch === 32 || ch === 9 || ch === 13 || ch === 10;
}

function skipWs(src: string, pos: number, len: number): number {
  let i: number = pos;
  while (i < len && isWhitespace(src.charCodeAt(i))) {
    i = i + 1;
  }
  return i;
}

function matchKeyword(src: string, pos: number, len: number, kw: string): boolean {
  let kwLen: number = kw.length;
  if (pos + kwLen > len) return false;
  for (let i: number = 0; i < kwLen; i++) {
    if (src.charCodeAt(pos + i) !== kw.charCodeAt(i)) return false;
  }
  if (pos + kwLen < len && isIdentPart(src.charCodeAt(pos + kwLen))) return false;
  return true;
}

function parseTargetNameAfterDecorators(src: string, pos: number, len: number): string {
  let i: number = skipWs(src, pos, len);
  if (matchKeyword(src, i, len, "export")) {
    i = skipWs(src, i + 6, len);
  }
  if (matchKeyword(src, i, len, "default")) {
    i = skipWs(src, i + 7, len);
  }
  if (matchKeyword(src, i, len, "async")) {
    i = skipWs(src, i + 5, len);
  }
  if (matchKeyword(src, i, len, "function")) {
    i = skipWs(src, i + 8, len);
    if (i < len && src.charCodeAt(i) === 42) { // '*'
      i = skipWs(src, i + 1, len);
    }
    let start: number = i;
    if (i < len && isIdentStart(src.charCodeAt(i))) {
      while (i < len && isIdentPart(src.charCodeAt(i))) {
        i = i + 1;
      }
      return src.slice(start, i);
    }
    return "";
  }
  if (matchKeyword(src, i, len, "interface")) {
    i = skipWs(src, i + 9, len);
    let start: number = i;
    if (i < len && isIdentStart(src.charCodeAt(i))) {
      while (i < len && isIdentPart(src.charCodeAt(i))) {
        i = i + 1;
      }
      return src.slice(start, i);
    }
    return "";
  }
  return "";
}

export class DecoratorParser {
  static parseTopLevelDecorators(rawSource: string): ParseDecoratorsResult {
    let result = new ParseDecoratorsResult(rawSource);
    let len: number = rawSource.length;
    let sb = new StringBuilder(len + 16);

    let inString: number = 0; // 0: none, 34: ", 39: ', 96: `
    let isLineStart: boolean = true;
    let braceDepth: number = 0;
    let i: number = 0;

    while (i < len) {
      let ch: number = rawSource.charCodeAt(i);

      // Line comment //
      if (inString === 0 && ch === 47 && i + 1 < len && rawSource.charCodeAt(i + 1) === 47) {
        while (i < len && rawSource.charCodeAt(i) !== 10) {
          sb.appendChar(rawSource.charCodeAt(i));
          i = i + 1;
        }
        continue;
      }

      // Block comment /* */
      if (inString === 0 && ch === 47 && i + 1 < len && rawSource.charCodeAt(i + 1) === 42) {
        sb.appendChar(rawSource.charCodeAt(i));
        i = i + 1;
        sb.appendChar(rawSource.charCodeAt(i));
        i = i + 1;
        while (i < len - 1 && !(rawSource.charCodeAt(i) === 42 && rawSource.charCodeAt(i + 1) === 47)) {
          if (rawSource.charCodeAt(i) === 10) isLineStart = true;
          sb.appendChar(rawSource.charCodeAt(i));
          i = i + 1;
        }
        if (i < len) {
          sb.appendChar(rawSource.charCodeAt(i));
          i = i + 1;
        }
        if (i < len) {
          sb.appendChar(rawSource.charCodeAt(i));
          i = i + 1;
        }
        continue;
      }

      if (inString !== 0) {
        if (ch === 92) { // '\'
          sb.appendChar(ch);
          i = i + 1;
          if (i < len) {
            sb.appendChar(rawSource.charCodeAt(i));
            i = i + 1;
          }
          continue;
        }
        if (ch === inString) {
          inString = 0;
        }
        sb.appendChar(ch);
        i = i + 1;
        continue;
      }

      if (ch === 34 || ch === 39 || ch === 96) {
        inString = ch;
        isLineStart = false;
        sb.appendChar(ch);
        i = i + 1;
        continue;
      }

      if (ch === 10) {
        isLineStart = true;
        sb.appendChar(ch);
        i = i + 1;
        continue;
      }

      if (ch === 32 || ch === 9 || ch === 13) {
        sb.appendChar(ch);
        i = i + 1;
        continue;
      }

      if (ch === 123) { // '{'
        braceDepth = braceDepth + 1;
        isLineStart = false;
        sb.appendChar(ch);
        i = i + 1;
        continue;
      }

      if (ch === 125) { // '}'
        if (braceDepth > 0) braceDepth = braceDepth - 1;
        isLineStart = false;
        sb.appendChar(ch);
        i = i + 1;
        continue;
      }

      // Top-level decorator bloğu: @name veya @name("arg") / @name(arg)
      if (ch === 64 && isLineStart && braceDepth === 0) {
        let blockStart: number = i;
        let scan: number = i;
        let listHead: DecoratorInfo = null;
        let listTail: DecoratorInfo = null;

        while (scan < len && rawSource.charCodeAt(scan) === 64) {
          let decNameStart: number = scan + 1;
          let decNameEnd: number = decNameStart;
          if (decNameEnd < len && isIdentStart(rawSource.charCodeAt(decNameEnd))) {
            while (decNameEnd < len && isIdentPart(rawSource.charCodeAt(decNameEnd))) {
              decNameEnd = decNameEnd + 1;
            }
          }
          let decName: string = rawSource.slice(decNameStart, decNameEnd);
          let decArg: string = "";
          scan = skipWs(rawSource, decNameEnd, len);

          // Opsiyonel (...) argümanı
          if (scan < len && rawSource.charCodeAt(scan) === 40) { // '('
            let argStart: number = scan + 1;
            let parenDepth: number = 1;
            let argScan: number = argStart;
            while (argScan < len && parenDepth > 0) {
              let ach: number = rawSource.charCodeAt(argScan);
              if (ach === 40) parenDepth = parenDepth + 1;
              else if (ach === 41) parenDepth = parenDepth - 1;
              if (parenDepth > 0) argScan = argScan + 1;
            }
            if (parenDepth === 0) {
              let rawArgStart: number = argStart;
              let rawArgEnd: number = argScan;
              while (rawArgStart < rawArgEnd && isWhitespace(rawSource.charCodeAt(rawArgStart))) {
                rawArgStart = rawArgStart + 1;
              }
              while (rawArgEnd > rawArgStart && isWhitespace(rawSource.charCodeAt(rawArgEnd - 1))) {
                rawArgEnd = rawArgEnd - 1;
              }
              if (rawArgEnd - rawArgStart >= 2) {
                let firstQ: number = rawSource.charCodeAt(rawArgStart);
                let lastQ: number = rawSource.charCodeAt(rawArgEnd - 1);
                if ((firstQ === 34 && lastQ === 34) || (firstQ === 39 && lastQ === 39)) {
                  rawArgStart = rawArgStart + 1;
                  rawArgEnd = rawArgEnd - 1;
                }
              }
              if (rawArgEnd > rawArgStart) {
                decArg = rawSource.slice(rawArgStart, rawArgEnd);
              }
              scan = argScan + 1;
            }
          }

          if (decName.length > 0) {
            let info = new DecoratorInfo(decName, decArg);
            if (listHead === null) {
              listHead = info;
              listTail = info;
            } else {
              listTail.next = info;
              listTail = info;
            }
          }

          scan = skipWs(rawSource, scan, len);
        }

        let targetName: string = parseTargetNameAfterDecorators(rawSource, scan, len);
        if (targetName.length > 0 && listHead !== null) {
          result.add(targetName, listHead);
        }

        // Maskele: satır numaralarını korumak için '\n' hariç tüm karakterleri boşluğa çevir
        for (let k: number = blockStart; k < scan; k++) {
          let mch: number = rawSource.charCodeAt(k);
          if (mch === 10) {
            sb.appendChar(10);
            isLineStart = true;
          } else {
            sb.appendChar(32);
            if (mch !== 32 && mch !== 9 && mch !== 13) isLineStart = false;
          }
        }
        i = scan;
        continue;
      }

      isLineStart = false;
      sb.appendChar(ch);
      i = i + 1;
    }

    result.maskedSource = sb.toString();
    return result;
  }
}
