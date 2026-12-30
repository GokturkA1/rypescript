// playground/napi_test.ts

// 1. Ağır hesaplama fonksiyonu (Doğrudan Node.js'e bağlanacak)
@napi
export function fib(n: number): number {
  if (n <= 1) return n;
  return fib(n - 1) + fib(n - 2);
}

// 2. Hızlı Toplama
@napi
export function add(a: number, b: number): number {
  return a + b;
}

// 3. String İşleme
@napi
export function greet(name: string): string {
  return "Merhaba " + name;
}