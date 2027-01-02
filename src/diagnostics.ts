// stage1/src/diagnostics.ts
// Kaynak satır/sütun konumu, kod kesiti ve '^' işaretçisi ile temiz teşhis raporlayıcı.

import { eprintln } from "../std/io.ts";
import { strEqUtil } from "./ir/LowererTypes.ts";

export class SourceEntry {
  filePath: string;
  source: string;
  next: SourceEntry;

  constructor(filePath: string, source: string) {
    this.filePath = filePath;
    this.source = source;
    this.next = null;
  }
}

export class DiagnosticEntry {
  severity: string; // "error" | "warning"
  message: string;
  filePath: string;
  line: number;
  column: number;
  next: DiagnosticEntry;

  constructor(severity: string, message: string, filePath: string, line: number, column: number) {
    this.severity = severity;
    this.message = message;
    this.filePath = filePath;
    this.line = line;
    this.column = column;
    this.next = null;
  }
}

export class DiagnosticReporter {
  sourcesHead: SourceEntry;
  errorsHead: DiagnosticEntry;
  errorsTail: DiagnosticEntry;
  errorCount: number;
  warningCount: number;

  constructor() {
    this.sourcesHead = null;
    this.errorsHead = null;
    this.errorsTail = null;
    this.errorCount = 0;
    this.warningCount = 0;
  }

  registerSource(filePath: string, source: string): void {
    let curr = this.sourcesHead;
    while (curr !== null) {
      if (strEqUtil(curr.filePath, filePath)) {
        curr.source = source;
        return;
      }
      curr = curr.next;
    }
    let e = new SourceEntry(filePath, source);
    e.next = this.sourcesHead;
    this.sourcesHead = e;
  }

  getSource(filePath: string): string {
    let curr = this.sourcesHead;
    while (curr !== null) {
      if (strEqUtil(curr.filePath, filePath)) return curr.source;
      curr = curr.next;
    }
    return "";
  }

  getLineText(source: string, targetLine: number): string {
    if (source.length === 0 || targetLine < 1) return "";
    let curLine: number = 1;
    let start: number = 0;
    let len: number = source.length;
    for (let i: number = 0; i <= len; i++) {
      if (i === len || source.charCodeAt(i) === 10) {
        if (curLine === targetLine) {
          let end: number = i;
          if (end > start && source.charCodeAt(end - 1) === 13) end = end - 1;
          return source.slice(start, end);
        }
        curLine = curLine + 1;
        start = i + 1;
      }
    }
    return "";
  }

  // oxc_parser AST ofsetleri UTF-16 kod birimi (ESTree) olarak döner; RypeScript stringleri ise UTF-8 bayttır.
  computeLineCol(filePath: string, offset: number): number {
    let src: string = this.getSource(filePath);
    if (src.length === 0 || offset <= 0) return 1;
    let line: number = 1;
    let u16Pos: number = 0;
    let i: number = 0;
    let len: number = src.length;
    while (i < len && u16Pos < offset) {
      let b: i32 = src.charCodeAt(i) as i32;
      if (b === 10) {
        line = line + 1;
        i = i + 1;
        u16Pos = u16Pos + 1;
      } else if ((b & 0x80) === 0) {
        i = i + 1;
        u16Pos = u16Pos + 1;
      } else if ((b & 0xE0) === 0xC0) {
        i = i + 2;
        u16Pos = u16Pos + 1;
      } else if ((b & 0xF0) === 0xE0) {
        i = i + 3;
        u16Pos = u16Pos + 1;
      } else if ((b & 0xF8) === 0xF0) {
        i = i + 4;
        u16Pos = u16Pos + 2; // UTF-16 surrogate pair
      } else {
        i = i + 1;
        u16Pos = u16Pos + 1;
      }
    }
    return line;
  }

  computeCol(filePath: string, offset: number): number {
    let src: string = this.getSource(filePath);
    if (src.length === 0 || offset <= 0) return 1;
    let col: number = 1;
    let u16Pos: number = 0;
    let i: number = 0;
    let len: number = src.length;
    while (i < len && u16Pos < offset) {
      let b: i32 = src.charCodeAt(i) as i32;
      if (b === 10) {
        col = 1;
        i = i + 1;
        u16Pos = u16Pos + 1;
      } else if ((b & 0x80) === 0) {
        col = col + 1;
        i = i + 1;
        u16Pos = u16Pos + 1;
      } else if ((b & 0xE0) === 0xC0) {
        col = col + 1;
        i = i + 2;
        u16Pos = u16Pos + 1;
      } else if ((b & 0xF0) === 0xE0) {
        col = col + 1;
        i = i + 3;
        u16Pos = u16Pos + 1;
      } else if ((b & 0xF8) === 0xF0) {
        col = col + 1;
        i = i + 4;
        u16Pos = u16Pos + 2; // UTF-16 surrogate pair
      } else {
        i = i + 1;
        u16Pos = u16Pos + 1;
      }
    }
    return col;
  }

  report(severity: string, message: string, filePath: string, line: number, col: number): void {
    let entry = new DiagnosticEntry(severity, message, filePath, line, col);
    if (this.errorsHead === null) {
      this.errorsHead = entry;
      this.errorsTail = entry;
    } else {
      this.errorsTail.next = entry;
      this.errorsTail = entry;
    }
    if (severity === "error") this.errorCount = this.errorCount + 1;
    else this.warningCount = this.warningCount + 1;
  }

  error(message: string, filePath: string, offset: number): void {
    let line: number = this.computeLineCol(filePath, offset);
    let col: number = this.computeCol(filePath, offset);
    this.report("error", message, filePath, line, col);
  }

  hasErrors(): boolean {
    return this.errorCount > 0;
  }

  printAll(): void {
    let curr = this.errorsHead;
    while (curr !== null) {
      let tag: string = curr.severity === "error" ? "error[E]" : "warning[W]";
      let lInt: i64 = curr.line as i64;
      let cInt: i64 = curr.column as i64;
      eprintln(tag + ": " + curr.message);
      if (curr.filePath.length > 0) {
        eprintln("  --> " + curr.filePath + ":" + lInt + ":" + cInt);
        let src: string = this.getSource(curr.filePath);
        let lineText: string = this.getLineText(src, curr.line);
        if (lineText.length > 0) {
          eprintln("   |");
          eprintln(" " + lInt + " | " + lineText);
          let pad: string = "   | ";
          for (let k: number = 1; k < curr.column && k < 120; k++) {
            pad = pad + " ";
          }
          eprintln(pad + "^");
        }
      }
      eprintln("");
      curr = curr.next;
    }
  }
}
