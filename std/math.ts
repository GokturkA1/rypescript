// std/math.ts
// RypeScript Standart Kütüphanesi - Temel Matematik Fonksiyonları (libm / UCRT uyumlu)

export declare function sqrt(x: f64): f64;
export declare function pow(x: f64, y: f64): f64;
export declare function floor(x: f64): f64;
export declare function ceil(x: f64): f64;
export declare function round(x: f64): f64;
export declare function trunc(x: f64): f64;

export const PI: f64 = 3.141592653589793;
export const E: f64 = 2.718281828459045;

export function isNaN(x: f64): boolean {
  return x !== x;
}

export function isFinite(x: f64): boolean {
  if (x !== x) return false;
  let diff: f64 = x - x;
  return diff === 0.0;
}

export function abs(x: f64): f64 {
  if (x < 0.0) return 0.0 - x;
  return x;
}

export function min(a: f64, b: f64): f64 {
  if (a !== a || b !== b) return a + b;
  return a < b ? a : b;
}

export function max(a: f64, b: f64): f64 {
  if (a !== a || b !== b) return a + b;
  return a > b ? a : b;
}

export function clamp(x: f64, lo: f64, hi: f64): f64 {
  if (x < lo) return lo;
  if (x > hi) return hi;
  return x;
}

export class Math {
  static PI: f64 = 3.141592653589793;
  static E: f64 = 2.718281828459045;

  static isNaN(x: f64): boolean { return isNaN(x); }
  static isFinite(x: f64): boolean { return isFinite(x); }
  static abs(x: f64): f64 { return abs(x); }
  static min(a: f64, b: f64): f64 { return min(a, b); }
  static max(a: f64, b: f64): f64 { return max(a, b); }
  static clamp(x: f64, lo: f64, hi: f64): f64 { return clamp(x, lo, hi); }
  static floor(x: f64): f64 { return floor(x); }
  static ceil(x: f64): f64 { return ceil(x); }
  static round(x: f64): f64 { return round(x); }
  static trunc(x: f64): f64 { return trunc(x); }
  static sqrt(x: f64): f64 { return sqrt(x); }
  static pow(x: f64, y: f64): f64 { return pow(x, y); }
}
