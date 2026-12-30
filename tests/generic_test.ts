// playground/generic_test.ts

// 1. Çoklu Tip Parametreli Generic Interface
interface Pair<T, U> {
  first: T;
  second: U;
}

// 2. Generic Fonksiyon
export function makePair(a: number, b: number): number {
  const p: Pair<number, number> = { first: a, second: b };
  return p.first + p.second;
}

// 3. Farklı Tiplerle Monomorfize Edilen Generic Fonksiyon
export function getFirstDouble(val: number): number {
  const p: Pair<number, string> = { first: val, second: "RTS" };
  return p.first;
}

// 4. Generic Fonksiyon Şablonu
export function identity<T>(x: T): T {
  return x;
}

export function testIdentity(n: number): number {
  return identity<number>(n);
}