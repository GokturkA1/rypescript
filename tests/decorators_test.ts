// playground/decorators_test.ts

// 1. PACKED STRUCT DECORATOR
@packed
export interface PacketHeader {
  flag: number;
  code: number;
}

// 2. ALWAYS INLINE FONKSİYON DECORATOR
@inline
function fastAdd(a: number, b: number): number {
  return a + b;
}

// 3. NO INLINE FONKSİYON DECORATOR
@noinline
function heavyComputation(n: number): number {
  return n * 2;
}

// 4. ÖZEL C SEMBOL ADI DECORATOR
@export_name("rype_native_entry")
export function myEntryPoint(): number {
  const sum = fastAdd(10, 20);
  const result = heavyComputation(sum);
  return result; // (10 + 20) * 2 = 60
}