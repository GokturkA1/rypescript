// playground/fn_ptr_test.ts

// 1. Fonksiyon Göstericisi Tipi
type BinaryOp = (a: number, b: number) => number;

// 2. Standart Fonksiyonlar
export function add(a: number, b: number): number {
  return a + b;
}

export function multiply(a: number, b: number): number {
  return a * b;
}

// 3. Higher-Order Function: Fonksiyon göstericisini argüman olarak alma (C callback mantığı)
export function executeCallback(op: BinaryOp, x: number, y: number): number {
  return op(x, y);
}

// 4. Struct İçinde Fonksiyon Göstericisi Saklama
interface MathEngine {
  compute: BinaryOp;
}

export function testStructFunctionPointer(x: number, y: number): number {
  const engine: MathEngine = { compute: multiply };
  return engine.compute(x, y);
}