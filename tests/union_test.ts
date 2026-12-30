// playground/union_test.ts
type Untagged<T> = T;
type i64 = number;

// 1. C-Style Untagged Union: f ve i aynı 64-bit bellek adresini paylaşır
type FloatInt = Untagged<{
  f: number;
  i: i64;
}>;

export function inspectDoubleBits(val: number): i64 {
  const u: FloatInt = { f: val, i: 0 };
  // f64 yazıldı, aynı bellek adresi i64 tamsayısı olarak okunur
  return u.i;
}

export function testTaggedUnion(x: number | string): number {
  if (typeof x === "number") {
    return x * 2;
  }
  return 0;
}