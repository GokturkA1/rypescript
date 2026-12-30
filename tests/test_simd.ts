// playground/test_simd.ts
// SIMD Donanım Vektörizasyonu ve Donanım Hızlandırma Testi

import { console } from "../src/std/index.ts";

function testSIMDFloat() {
  console.log("=== 1. f32x4 SIMD Temel İşlemler ===");
  let a: f32x4 = f32x4(1.0, 2.0, 3.0, 4.0);
  let b: f32x4 = f32x4(10.0, 20.0, 30.0, 40.0);

  // Vektör yazdırma
  console.log("Vektor a:");
  console.log(a);
  console.log("Vektor b:");
  console.log(b);

  // Aritmetik operatörler (+, -, *)
  let sum: f32x4 = a + b;
  console.log("a + b:");
  console.log(sum);

  let diff: f32x4 = b - a;
  console.log("b - a:");
  console.log(diff);

  let prod: f32x4 = a * b;
  console.log("a * b:");
  console.log(prod);

  // Splat (Broadcast)
  let s: f32x4 = f32x4.splat(2.5);
  console.log("splat(2.5):");
  console.log(s);

  // FMA (Fused Multiply-Add: a * s + b)
  let fmaRes: f32x4 = simd.fma(a, s, b);
  console.log("fma(a, splat(2.5), b):");
  console.log(fmaRes);

  // Redüksiyon (Toplam)
  let total: number = simd.reduce_add(a);
  console.log("sum(a) reduce_add: [beklenen: 10]");
  console.log(total);

  // Lane erişimi (a[0], a[1], ...)
  console.log("Lane okuma a[0], a[3]:");
  let first: number = a[0];
  let last: number = a[3];
  console.log(first);
  console.log(last);

  // Lane atama (a[1] = 99.0)
  a[1] = 99.0;
  console.log("a[1] = 99.0 sonrasi a:");
  console.log(a);

  // Unary eksi (-a)
  let neg: f32x4 = -a;
  console.log("-a:");
  console.log(neg);

  // Math fonksiyonları (sqrt, abs)
  let v4: f32x4 = f32x4(4.0, 9.0, 16.0, 25.0);
  let sq: f32x4 = simd.sqrt(v4);
  console.log("sqrt([4, 9, 16, 25]):");
  console.log(sq);
}

function testSIMDInt() {
  console.log("=== 2. i32x4 SIMD Tamsayı İşlemleri ===");
  let x: i32x4 = i32x4(10, 20, 30, 40);
  let y: i32x4 = i32x4(1, 2, 3, 4);

  console.log("Vektor x:");
  console.log(x);
  console.log("Vektor y:");
  console.log(y);

  let z: i32x4 = x + y;
  console.log("x + y:");
  console.log(z);

  let intSum: number = simd.reduce_add(z);
  console.log("sum(x + y) [beklenen: 110]:");
  console.log(intSum);
}

function testSIMDMemoryAndF64() {
  console.log("=== 3. f64x2 ve Bellek (Load/Store) İşlemleri ===");
  let d1: f64x2 = f64x2(100.5, 200.5);
  let d2: f64x2 = f64x2.splat(10.0);
  let dSum: f64x2 = d1 + d2;
  console.log("f64x2 sum:");
  console.log(dSum);

  let maxVal: number = simd.reduce_max(d1);
  console.log("reduce_max(d1) [beklenen: 200.5]:");
  console.log(maxVal);

  let minVal: number = simd.reduce_min(d1);
  console.log("reduce_min(d1) [beklenen: 100.5]:");
  console.log(minVal);

  // Bellek Load / Store Testi
  let ptr = malloc(16);
  let toStore: f32x4 = f32x4(7.0, 14.0, 21.0, 28.0);
  f32x4.store(ptr, toStore);

  let loaded: f32x4 = f32x4.load(ptr);
  console.log("Bellekten yuklenen vektor:");
  console.log(loaded);
  free(ptr);

  // Vektor esitlik karsilastirmasi
  let eq1: f32x4 = f32x4(5.0, 5.0, 5.0, 5.0);
  let eq2: f32x4 = f32x4.splat(5.0);
  let isEq: boolean = eq1 === eq2;
  console.log("eq1 === eq2 (beklenen: true):");
  console.log(isEq);
}

testSIMDFloat();
testSIMDInt();
testSIMDMemoryAndF64();
console.log("=== SIMD Testleri Basariyla Tamamlandi ===");

