// std/string.ts
// RypeScript Standart Kütüphanesi - Metin İşleme ve UTF-8 Yardımcıları
//
// Bellek / Sahiplik Kuralı:
// - Girdi dizeleri değiştirilmez (salt okunur).
// - Yeni dize döndüren fonksiyonlar (trim*, slice, toUpperCase, toLowerCase, replace, repeat)
//   heap üzerinde `malloc` ile yeni NUL-sonlandırmalı C string ayırır ve çağıran tarafa aittir.
// - Boş veya OOM durumunda güvenli olarak `""` döndürülür.

function isAsciiSpace(ch: i32): boolean {
  return ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 11 || ch === 12;
}

export function equals(a: string, b: string): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  let len: number = a.length;
  if (len !== b.length) return false;
  for (let i: number = 0; i < len; i++) {
    if (a.charCodeAt(i) !== b.charCodeAt(i)) return false;
  }
  return true;
}

export function indexOf(haystack: string, needle: string, fromIndex?: number): i32 {
  if (haystack === null || needle === null) return -1;
  let hLen: i32 = haystack.length as i32;
  let nLen: i32 = needle.length as i32;
  let start: i32 = fromIndex as i32;
  if (start < 0) start = 0;
  if (nLen === 0) {
    return start <= hLen ? start : hLen;
  }
  if (nLen > hLen || start > hLen - nLen) return -1;
  let limit: i32 = hLen - nLen;
  for (let i: i32 = start; i <= limit; i = i + 1) {
    let matched: boolean = true;
    for (let j: i32 = 0; j < nLen; j = j + 1) {
      if (haystack.charCodeAt(i + j) !== needle.charCodeAt(j)) {
        matched = false;
        break;
      }
    }
    if (matched) return i;
  }
  return -1;
}

export function contains(haystack: string, needle: string): boolean {
  return indexOf(haystack, needle, 0) >= 0;
}

export function startsWith(s: string, prefix: string): boolean {
  if (s === null || prefix === null) return false;
  let pLen: number = prefix.length;
  if (s.length < pLen) return false;
  for (let i: number = 0; i < pLen; i++) {
    if (s.charCodeAt(i) !== prefix.charCodeAt(i)) return false;
  }
  return true;
}

export function endsWith(s: string, suffix: string): boolean {
  if (s === null || suffix === null) return false;
  let sLen: number = s.length;
  let sufLen: number = suffix.length;
  if (sLen < sufLen) return false;
  let offset: number = sLen - sufLen;
  for (let i: number = 0; i < sufLen; i++) {
    if (s.charCodeAt(offset + i) !== suffix.charCodeAt(i)) return false;
  }
  return true;
}

export function slice(s: string, start: number, end: number): string {
  if (s === null) return "";
  let len: number = s.length;
  let a: number = start;
  let b: number = end;
  if (a < 0) a = 0;
  if (b > len) b = len;
  if (a >= b) return "";
  let outLen: number = b - a;
  let buf: pointer = malloc(outLen + 1);
  if (buf === null) return "";
  let srcPtr: pointer = s as pointer;
  for (let i: number = 0; i < outLen; i++) {
    ptr_write_u8(buf, i, ptr_read_u8(srcPtr, a + i));
  }
  ptr_write_u8(buf, outLen, 0);
  return buf as string;
}

export function trimStart(s: string): string {
  if (s === null) return "";
  let len: number = s.length;
  let i: number = 0;
  while (i < len && isAsciiSpace(s.charCodeAt(i) as i32)) {
    i = i + 1;
  }
  return slice(s, i, len);
}

export function trimEnd(s: string): string {
  if (s === null) return "";
  let end: number = s.length;
  while (end > 0 && isAsciiSpace(s.charCodeAt(end - 1) as i32)) {
    end = end - 1;
  }
  return slice(s, 0, end);
}

export function trim(s: string): string {
  if (s === null) return "";
  let len: number = s.length;
  let start: number = 0;
  while (start < len && isAsciiSpace(s.charCodeAt(start) as i32)) {
    start = start + 1;
  }
  let end: number = len;
  while (end > start && isAsciiSpace(s.charCodeAt(end - 1) as i32)) {
    end = end - 1;
  }
  return slice(s, start, end);
}

export function toUpperCase(s: string): string {
  if (s === null) return "";
  let len: number = s.length;
  if (len === 0) return "";
  let buf: pointer = malloc(len + 1);
  if (buf === null) return "";
  let srcPtr: pointer = s as pointer;
  for (let i: number = 0; i < len; i++) {
    let b: i32 = ptr_read_u8(srcPtr, i);
    if (b >= 97 && b <= 122) b = b - 32;
    ptr_write_u8(buf, i, b);
  }
  ptr_write_u8(buf, len, 0);
  return buf as string;
}

export function toLowerCase(s: string): string {
  if (s === null) return "";
  let len: number = s.length;
  if (len === 0) return "";
  let buf: pointer = malloc(len + 1);
  if (buf === null) return "";
  let srcPtr: pointer = s as pointer;
  for (let i: number = 0; i < len; i++) {
    let b: i32 = ptr_read_u8(srcPtr, i);
    if (b >= 65 && b <= 90) b = b + 32;
    ptr_write_u8(buf, i, b);
  }
  ptr_write_u8(buf, len, 0);
  return buf as string;
}

export function replace(s: string, search: string, replacement: string): string {
  if (s === null) return "";
  if (search === null || search.length === 0) return slice(s, 0, s.length);
  let repl: string = replacement === null ? "" : replacement;
  let pos: i32 = indexOf(s, search, 0);
  if (pos < 0) return slice(s, 0, s.length);

  let sLen: number = s.length;
  let searchLen: number = search.length;
  let replLen: number = repl.length;
  let outLen: number = sLen - searchLen + replLen;
  let buf: pointer = malloc(outLen + 1);
  if (buf === null) return "";

  let srcPtr: pointer = s as pointer;
  let replPtr: pointer = repl as pointer;
  let outIdx: number = 0;
  for (let i: number = 0; i < (pos as number); i++) {
    ptr_write_u8(buf, outIdx, ptr_read_u8(srcPtr, i));
    outIdx = outIdx + 1;
  }
  for (let i: number = 0; i < replLen; i++) {
    ptr_write_u8(buf, outIdx, ptr_read_u8(replPtr, i));
    outIdx = outIdx + 1;
  }
  for (let i: number = (pos as number) + searchLen; i < sLen; i++) {
    ptr_write_u8(buf, outIdx, ptr_read_u8(srcPtr, i));
    outIdx = outIdx + 1;
  }
  ptr_write_u8(buf, outIdx, 0);
  return buf as string;
}

export function utf8Length(s: string): i32 {
  if (s === null) return 0;
  let byteLen: number = s.length;
  let srcPtr: pointer = s as pointer;
  let count: i32 = 0;
  for (let i: number = 0; i < byteLen; i++) {
    let b: i32 = ptr_read_u8(srcPtr, i);
    // UTF-8 devam baytlarını (10xxxxxx = 0x80..0xBF) sayma
    if ((b & 0xC0) !== 0x80) {
      count = count + 1;
    }
  }
  return count;
}

export function repeat(s: string, count: number): string {
  if (s === null || count <= 0 || s.length === 0) return "";
  let sLen: number = s.length;
  let c: number = count;
  let total: number = sLen * c;
  if (total <= 0) return "";
  let buf: pointer = malloc(total + 1);
  if (buf === null) return "";
  let srcPtr: pointer = s as pointer;
  let outIdx: number = 0;
  for (let n: number = 0; n < c; n++) {
    for (let i: number = 0; i < sLen; i++) {
      ptr_write_u8(buf, outIdx, ptr_read_u8(srcPtr, i));
      outIdx = outIdx + 1;
    }
  }
  ptr_write_u8(buf, total, 0);
  return buf as string;
}

export class Str {
  static equals(a: string, b: string): boolean { return equals(a, b); }
  static contains(haystack: string, needle: string): boolean { return contains(haystack, needle); }
  static indexOf(haystack: string, needle: string, fromIndex?: number): i32 { return indexOf(haystack, needle, fromIndex); }
  static startsWith(s: string, prefix: string): boolean { return startsWith(s, prefix); }
  static endsWith(s: string, suffix: string): boolean { return endsWith(s, suffix); }
  static trim(s: string): string { return trim(s); }
  static trimStart(s: string): string { return trimStart(s); }
  static trimEnd(s: string): string { return trimEnd(s); }
  static slice(s: string, start: number, end: number): string { return slice(s, start, end); }
  static toUpperCase(s: string): string { return toUpperCase(s); }
  static toLowerCase(s: string): string { return toLowerCase(s); }
  static replace(s: string, search: string, replacement: string): string { return replace(s, search, replacement); }
  static utf8Length(s: string): i32 { return utf8Length(s); }
  static repeat(s: string, count: number): string { return repeat(s, count); }
}
