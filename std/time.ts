// std/time.ts
// RypeScript Standart Kütüphanesi - Zaman ve Bekleme (Linux libc + Windows winpthread)

export declare function clock_gettime(clockId: i32, tp: pointer): i32;
export declare function nanosleep(req: pointer, rem: pointer): i32;

// Linux glibc ve Windows winpthread üzerinde ortak değerler
export const CLOCK_REALTIME: i32 = 0;
export const CLOCK_MONOTONIC: i32 = 1;

function readTimespecMs(clockId: i32): i64 {
  let ts: pointer = malloc(16);
  if (ts === null) return 0;
  ptr_write_i32(ts, 0, 0);
  ptr_write_i32(ts, 1, 0);
  ptr_write_i32(ts, 2, 0);
  ptr_write_i32(ts, 3, 0);

  let rc: i32 = clock_gettime(clockId, ts);
  let ms: i64 = 0;
  if (rc === 0) {
    let secLo: i64 = (ptr_read_i32(ts, 0) as i64) & 0xFFFFFFFF;
    let secHi: i64 = ptr_read_i32(ts, 1) as i64;
    let sec: i64 = secLo | (secHi << 32);
    // LP64 (i64) ve LLP64 (i32 + padding) little-endian düzeninde tv_nsec alt 32 bit [0..999_999_999]
    let nsec: i64 = (ptr_read_i32(ts, 2) as i64) & 0xFFFFFFFF;
    ms = sec * 1000 + nsec / 1000000;
  }
  free(ts);
  return ms;
}

export function nowUnixMs(): i64 {
  return readTimespecMs(CLOCK_REALTIME);
}

export function nowUnixSec(): i64 {
  return nowUnixMs() / 1000;
}

export function monotonicMs(): i64 {
  return readTimespecMs(CLOCK_MONOTONIC);
}

export function sleepMs(ms: i64): void {
  if (ms <= 0) return;
  let req: pointer = malloc(16);
  if (req === null) return;
  let sec: i64 = ms / 1000;
  let remMs: i64 = ms - sec * 1000;
  let nsec: i32 = (remMs * 1000000) as i32;

  ptr_write_i32(req, 0, sec as i32);
  ptr_write_i32(req, 1, (sec >> 32) as i32);
  ptr_write_i32(req, 2, nsec);
  ptr_write_i32(req, 3, 0);

  nanosleep(req, null);
  free(req);
}

export class Time {
  static nowUnixMs(): i64 { return nowUnixMs(); }
  static nowUnixSec(): i64 { return nowUnixSec(); }
  static monotonicMs(): i64 { return monotonicMs(); }
  static sleepMs(ms: i64): void { sleepMs(ms); }
}
