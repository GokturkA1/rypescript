// std/json.ts
// RypeScript Standart Kütüphanesi - Gerçek Recursive-Descent JSON Parser & RFC 8259 Serializer
// DynContext / DynValue / DynObject / DynArray entegreli.

import { StringBuilder } from "./stringbuilder.ts";
import { isFinite, pow } from "./math.ts";
import {
  DYN_UNDEFINED,
  DYN_NULL,
  DYN_BOOL,
  DYN_NUMBER,
  DYN_STRING,
  DYN_OBJECT,
  DYN_ARRAY,
  DynContext,
  DynShape,
  DynValue,
  DynObject,
  DynArray,
  dynNull,
  dynBool,
  dynNumber,
  dynString,
  dynObject,
  dynArray,
} from "./dyn.ts";

export const JSON_MAX_DEPTH: i32 = 64;

function hexDigitVal(ch: i32): i32 {
  if (ch >= 48 && ch <= 57) return ch - 48; // '0'..'9'
  if (ch >= 65 && ch <= 70) return ch - 55; // 'A'..'F'
  if (ch >= 97 && ch <= 102) return ch - 87; // 'a'..'f'
  return -1;
}

function appendUtf8CodePoint(sb: StringBuilder, cp: i32): void {
  if (cp <= 0x7F) {
    sb.appendChar(cp);
  } else if (cp <= 0x7FF) {
    sb.appendChar(0xC0 | (cp >> 6));
    sb.appendChar(0x80 | (cp & 0x3F));
  } else if (cp <= 0xFFFF) {
    sb.appendChar(0xE0 | (cp >> 12));
    sb.appendChar(0x80 | ((cp >> 6) & 0x3F));
    sb.appendChar(0x80 | (cp & 0x3F));
  } else if (cp <= 0x10FFFF) {
    sb.appendChar(0xF0 | (cp >> 18));
    sb.appendChar(0x80 | ((cp >> 12) & 0x3F));
    sb.appendChar(0x80 | ((cp >> 6) & 0x3F));
    sb.appendChar(0x80 | (cp & 0x3F));
  }
}

class JsonParser {
  ctx: DynContext;
  src: string;
  len: i64;
  pos: i64;
  depth: i32;
  hasErr: boolean;
  errMsg: string;

  constructor(ctx: DynContext, src: string) {
    this.ctx = ctx;
    this.src = src;
    this.len = src.length;
    this.pos = 0;
    this.depth = 0;
    this.hasErr = false;
    this.errMsg = "";
  }

  fail(msg: string): DynValue {
    if (!this.hasErr) {
      this.hasErr = true;
      this.errMsg = msg;
    }
    return dynNull();
  }

  peek(): i32 {
    if (this.pos >= this.len) return -1;
    return this.src.charCodeAt(this.pos as number) as i32;
  }

  skipWs(): void {
    while (this.pos < this.len) {
      let ch: i32 = this.src.charCodeAt(this.pos as number) as i32;
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13) {
        this.pos = this.pos + 1;
      } else {
        break;
      }
    }
  }

  matchLiteral(lit: string): boolean {
    let lLen: i64 = lit.length;
    if (this.pos + lLen > this.len) return false;
    for (let i: i64 = 0; i < lLen; i = i + 1) {
      if (this.src.charCodeAt((this.pos + i) as number) !== lit.charCodeAt(i as number)) {
        return false;
      }
    }
    this.pos = this.pos + lLen;
    return true;
  }

  readHex4(): i32 {
    if (this.pos + 4 > this.len) return -1;
    let val: i32 = 0;
    for (let i: i64 = 0; i < 4; i = i + 1) {
      let d: i32 = hexDigitVal(this.src.charCodeAt((this.pos + i) as number) as i32);
      if (d < 0) return -1;
      val = (val << 4) | d;
    }
    this.pos = this.pos + 4;
    return val;
  }

  parseRawString(): string {
    if (this.peek() !== 34) {
      this.fail("JSON: '\"' bekleniyordu");
      return "";
    }
    this.pos = this.pos + 1;
    let sb = new StringBuilder(32);
    while (this.pos < this.len) {
      let ch: i32 = this.src.charCodeAt(this.pos as number) as i32;
      this.pos = this.pos + 1;
      if (ch === 34) {
        let out: string = sb.toString();
        sb.dispose();
        return out;
      }
      if (ch >= 0 && ch < 0x20) {
        sb.dispose();
        this.fail("JSON: string içinde kaçışsız kontrol karakteri");
        return "";
      }
      if (ch === 92) { // '\\'
        if (this.pos >= this.len) {
          sb.dispose();
          this.fail("JSON: tamamlanmamış kaçış dizisi");
          return "";
        }
        let esc: i32 = this.src.charCodeAt(this.pos as number) as i32;
        this.pos = this.pos + 1;
        if (esc === 34) sb.appendChar(34);
        else if (esc === 92) sb.appendChar(92);
        else if (esc === 47) sb.appendChar(47);
        else if (esc === 98) sb.appendChar(8);   // \b
        else if (esc === 102) sb.appendChar(12); // \f
        else if (esc === 110) sb.appendChar(10); // \n
        else if (esc === 114) sb.appendChar(13); // \r
        else if (esc === 116) sb.appendChar(9);  // \t
        else if (esc === 117) {                  // \uXXXX
          let code: i32 = this.readHex4();
          if (code < 0) {
            sb.dispose();
            this.fail("JSON: geçersiz \\uXXXX kaçış dizisi");
            return "";
          }
          // UTF-16 surrogate pair desteği
          if (code >= 0xD800 && code <= 0xDBFF) {
            if (this.pos + 2 <= this.len &&
                this.src.charCodeAt(this.pos as number) === 92 &&
                this.src.charCodeAt((this.pos + 1) as number) === 117) {
              this.pos = this.pos + 2;
              let low: i32 = this.readHex4();
              if (low >= 0xDC00 && low <= 0xDFFF) {
                let fullCp: i32 = 0x10000 + (((code - 0xD800) << 10) | (low - 0xDC00));
                appendUtf8CodePoint(sb, fullCp);
              } else {
                sb.dispose();
                this.fail("JSON: geçersiz alt surrogate");
                return "";
              }
            } else {
              sb.dispose();
              this.fail("JSON: eksik alt surrogate");
              return "";
            }
          } else {
            appendUtf8CodePoint(sb, code);
          }
        } else {
          sb.dispose();
          this.fail("JSON: geçersiz kaçış karakteri");
          return "";
        }
      } else {
        sb.appendChar(ch);
      }
    }
    sb.dispose();
    this.fail("JSON: kapatılmamış string");
    return "";
  }

  parseNumber(): DynValue {
    let neg: boolean = false;
    if (this.peek() === 45) { // '-'
      neg = true;
      this.pos = this.pos + 1;
    }
    let first: i32 = this.peek();
    if (first < 48 || first > 57) {
      return this.fail("JSON: geçersiz sayı");
    }
    let intPart: f64 = 0.0;
    if (first === 48) {
      this.pos = this.pos + 1;
      let nxt: i32 = this.peek();
      if (nxt >= 48 && nxt <= 57) {
        return this.fail("JSON: başında gereksiz sıfır içeren sayı");
      }
    } else {
      while (this.pos < this.len) {
        let d: i32 = this.peek();
        if (d < 48 || d > 57) break;
        intPart = intPart * 10.0 + ((d - 48) as f64);
        this.pos = this.pos + 1;
      }
    }

    let fracPart: f64 = 0.0;
    let fracScale: f64 = 0.1;
    if (this.peek() === 46) { // '.'
      this.pos = this.pos + 1;
      let fd: i32 = this.peek();
      if (fd < 48 || fd > 57) {
        return this.fail("JSON: ondalık noktadan sonra rakam bekleniyordu");
      }
      while (this.pos < this.len) {
        let d: i32 = this.peek();
        if (d < 48 || d > 57) break;
        fracPart = fracPart + ((d - 48) as f64) * fracScale;
        fracScale = fracScale * 0.1;
        this.pos = this.pos + 1;
      }
    }

    let val: f64 = intPart + fracPart;
    let eCh: i32 = this.peek();
    if (eCh === 101 || eCh === 69) { // 'e' or 'E'
      this.pos = this.pos + 1;
      let expNeg: boolean = false;
      let signCh: i32 = this.peek();
      if (signCh === 45) {
        expNeg = true;
        this.pos = this.pos + 1;
      } else if (signCh === 43) {
        this.pos = this.pos + 1;
      }
      let ed: i32 = this.peek();
      if (ed < 48 || ed > 57) {
        return this.fail("JSON: üs değeri eksik");
      }
      let expVal: i32 = 0;
      while (this.pos < this.len) {
        let d: i32 = this.peek();
        if (d < 48 || d > 57) break;
        if (expVal < 400) expVal = expVal * 10 + (d - 48);
        this.pos = this.pos + 1;
      }
      let expSigned: f64 = expNeg ? (0.0 - (expVal as f64)) : (expVal as f64);
      val = val * pow(10.0, expSigned);
    }

    if (neg) val = 0.0 - val;
    return dynNumber(val);
  }

  parseArray(): DynValue {
    this.pos = this.pos + 1; // '['
    let arr = new DynArray(8);
    this.skipWs();
    if (this.peek() === 93) { // ']'
      this.pos = this.pos + 1;
      return dynArray(arr);
    }
    while (true) {
      this.skipWs();
      let elem = this.parseValue();
      if (this.hasErr) {
        arr.dispose();
        return dynNull();
      }
      arr.push(elem);
      this.skipWs();
      let ch: i32 = this.peek();
      if (ch === 44) { // ','
        this.pos = this.pos + 1;
      } else if (ch === 93) { // ']'
        this.pos = this.pos + 1;
        return dynArray(arr);
      } else {
        arr.dispose();
        return this.fail("JSON: dizi içinde ',' veya ']' bekleniyordu");
      }
    }
    return dynArray(arr);
  }

  parseObject(): DynValue {
    this.pos = this.pos + 1; // '{'
    let obj = DynObject.create(this.ctx, null);
    this.skipWs();
    if (this.peek() === 125) { // '}'
      this.pos = this.pos + 1;
      return dynObject(obj);
    }
    while (true) {
      this.skipWs();
      if (this.peek() !== 34) {
        obj.dispose();
        return this.fail("JSON: nesne anahtarı string olmalıdır");
      }
      let key: string = this.parseRawString();
      if (this.hasErr) {
        obj.dispose();
        return dynNull();
      }
      this.skipWs();
      if (this.peek() !== 58) { // ':'
        obj.dispose();
        return this.fail("JSON: nesne anahtarından sonra ':' bekleniyordu");
      }
      this.pos = this.pos + 1;
      this.skipWs();
      let val = this.parseValue();
      if (this.hasErr) {
        obj.dispose();
        return dynNull();
      }
      obj.set(key, val);
      this.skipWs();
      let ch: i32 = this.peek();
      if (ch === 44) { // ','
        this.pos = this.pos + 1;
      } else if (ch === 125) { // '}'
        this.pos = this.pos + 1;
        return dynObject(obj);
      } else {
        obj.dispose();
        return this.fail("JSON: nesne içinde ',' veya '}' bekleniyordu");
      }
    }
    return dynObject(obj);
  }

  parseValue(): DynValue {
    if (this.depth >= JSON_MAX_DEPTH) {
      return this.fail("JSON: maksimum iç içe derinlik (64) aşıldı");
    }
    this.skipWs();
    let ch: i32 = this.peek();
    if (ch < 0) return this.fail("JSON: beklenmeyen girdi sonu");
    if (ch === 123) { // '{'
      this.depth = this.depth + 1;
      let v = this.parseObject();
      this.depth = this.depth - 1;
      return v;
    }
    if (ch === 91) { // '['
      this.depth = this.depth + 1;
      let v = this.parseArray();
      this.depth = this.depth - 1;
      return v;
    }
    if (ch === 34) { // '"'
      let s: string = this.parseRawString();
      if (this.hasErr) return dynNull();
      return dynString(s);
    }
    if (ch === 116) { // 't'
      if (this.matchLiteral("true")) return dynBool(true);
      return this.fail("JSON: geçersiz literal ('true' bekleniyordu)");
    }
    if (ch === 102) { // 'f'
      if (this.matchLiteral("false")) return dynBool(false);
      return this.fail("JSON: geçersiz literal ('false' bekleniyordu)");
    }
    if (ch === 110) { // 'n'
      if (this.matchLiteral("null")) return dynNull();
      return this.fail("JSON: geçersiz literal ('null' bekleniyordu)");
    }
    if (ch === 45 || (ch >= 48 && ch <= 57)) {
      return this.parseNumber();
    }
    return this.fail("JSON: beklenmeyen karakter");
  }
}

export function parseJson(ctx: DynContext, input: string): Result<DynValue, string> {
  if (ctx === null) {
    return Err("JSON: geçersiz DynContext");
  }
  let p = new JsonParser(ctx, input);
  let val = p.parseValue();
  if (p.hasErr) {
    return Err(p.errMsg);
  }
  p.skipWs();
  if (p.pos < p.len) {
    return Err("JSON: sonunda beklenmeyen karakterler");
  }
  return Ok(val);
}

function appendEscapedJsonString(sb: StringBuilder, s: string): void {
  let hex: string = "0123456789abcdef";
  sb.appendChar(34);
  let len: i64 = s.length;
  for (let i: i64 = 0; i < len; i = i + 1) {
    let ch: i32 = s.charCodeAt(i as number) as i32;
    if (ch === 34) {
      sb.append('\\"');
    } else if (ch === 92) {
      sb.append("\\\\");
    } else if (ch === 8) {
      sb.append("\\b");
    } else if (ch === 12) {
      sb.append("\\f");
    } else if (ch === 10) {
      sb.append("\\n");
    } else if (ch === 13) {
      sb.append("\\r");
    } else if (ch === 9) {
      sb.append("\\t");
    } else if (ch >= 0 && ch < 0x20) {
      sb.append("\\u00");
      sb.appendChar(hex.charCodeAt(((ch >> 4) & 15) as number) as i32);
      sb.appendChar(hex.charCodeAt((ch & 15) as number) as i32);
    } else {
      sb.appendChar(ch);
    }
  }
  sb.appendChar(34);
}

class JsonKeyOrderNode {
  key: string;
  slotIndex: i32;
  next: JsonKeyOrderNode;

  constructor(key: string, slotIndex: i32, next: JsonKeyOrderNode) {
    this.key = key;
    this.slotIndex = slotIndex;
    this.next = next;
  }
}

function writeJsonValue(sb: StringBuilder, val: DynValue, depth: i32): void {
  if (val === null || val.tag === DYN_UNDEFINED || val.tag === DYN_NULL || depth >= JSON_MAX_DEPTH) {
    sb.append("null");
    return;
  }
  if (val.tag === DYN_BOOL) {
    sb.append(val.boolVal ? "true" : "false");
    return;
  }
  if (val.tag === DYN_NUMBER) {
    let n: f64 = val.numVal;
    if (!isFinite(n)) {
      sb.append("null");
      return;
    }
    let asI64: i64 = n as i64;
    if ((asI64 as f64) === n && n > -9007199254740992.0 && n < 9007199254740992.0) {
      sb.append("" + asI64);
    } else {
      sb.append("" + n);
    }
    return;
  }
  if (val.tag === DYN_STRING) {
    appendEscapedJsonString(sb, val.strVal);
    return;
  }
  if (val.tag === DYN_ARRAY) {
    let arr = val.arrVal;
    if (arr === null) {
      sb.append("null");
      return;
    }
    sb.appendChar(91);
    let n: i32 = arr.len();
    for (let i: i32 = 0; i < n; i = i + 1) {
      if (i > 0) sb.appendChar(44);
      writeJsonValue(sb, arr.get(i), depth + 1);
    }
    sb.appendChar(93);
    return;
  }
  if (val.tag === DYN_OBJECT) {
    let obj = val.objVal;
    if (obj === null || obj.shape === null) {
      sb.append("null");
      return;
    }
    // Insertion order için shape zincirini tersine çevir
    let head: JsonKeyOrderNode = null;
    let s: DynShape = obj.shape;
    while (s !== null && s.slotIndex >= 0) {
      head = new JsonKeyOrderNode(s.key, s.slotIndex, head);
      s = s.parent;
    }
    sb.appendChar(123);
    let first: boolean = true;
    let kn = head;
    while (kn !== null) {
      if (!first) sb.appendChar(44);
      first = false;
      appendEscapedJsonString(sb, kn.key);
      sb.appendChar(58);
      writeJsonValue(sb, obj.readSlot(kn.slotIndex), depth + 1);
      let nxt = kn.next;
      free(kn as pointer);
      kn = nxt;
    }
    sb.appendChar(125);
    return;
  }
  sb.append("null");
}

export function stringifyJson(val: DynValue): string {
  let sb = new StringBuilder(128);
  writeJsonValue(sb, val, 0);
  let out: string = sb.toString();
  sb.dispose();
  return out;
}
