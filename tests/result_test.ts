// playground/result_test.ts

// 1. Result<number> dönen güvenli bölme fonksiyonu
export function safeDivide(a: number, b: number): Result<number> {
  if (b === 0) {
    return Err("Sıfıra bölme hatası (Division by zero)!");
  }
  return Ok(a / b);
}

// 2. Başarılı unwrap testi
export function testSuccessfulUnwrap(a: number, b: number): number {
  const res = safeDivide(a, b);
  assert(res.ok, "Bölme işlemi başarılı olmalıydı!");
  return unwrap(res);
}

// 3. Hata durumunu manuel inceleme testi (ok, value, error alanlarına doğrudan erişim)
export function testErrorInspection(a: number, b: number): string {
  const res = safeDivide(a, b);
  if (!res.ok) {
    return res.error;
  }
  return "İşlem başarılı";
}