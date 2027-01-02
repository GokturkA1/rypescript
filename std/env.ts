// std/env.ts
// RypeScript Standart Kütüphanesi - Ortam Değişkenleri (Environment)

import { getenv } from "./process.ts";

export function get(name: string): string {
  if (name === null || name.length === 0) return "";
  let val: string = getenv(name);
  if (val === null) return "";
  return val;
}

export function has(name: string): boolean {
  if (name === null || name.length === 0) return false;
  let val: string = getenv(name);
  return val !== null;
}

export function getOr(name: string, fallback: string): string {
  if (name === null || name.length === 0) return fallback;
  let val: string = getenv(name);
  if (val === null || val.length === 0) return fallback;
  return val;
}

export class Env {
  static get(name: string): string { return get(name); }
  static has(name: string): boolean { return has(name); }
  static getOr(name: string, fallback: string): string { return getOr(name, fallback); }
}
