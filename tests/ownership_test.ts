// playground/ownership_test.ts

interface Resource {
  data: number;
}

// 1. Sahipliği Devralan (Consume) Fonksiyon
function consumeResource(r: Resource): number {
  return r.data * 2;
}

// 2. Sadece Ödünç Alan (Borrow) Fonksiyon
function inspectResource(r: Resource): number {
  return r.data;
}

export function testMoveAndBorrow(): number {
  const r1: Resource = { data: 50 };

  // r1'i ödünç veriyoruz (Sahiplik r1'de kalmaya devam eder)
  const val1 = inspectResource(borrow(r1));

  // r1'in sahipliğini r2'ye taşıyoruz (r1 artık geçersizdir)
  const r2 = r1;

  // r2'yi consume fonksiyonuna devrediyoruz (r2'nin sahipliği fonksiyona taşınır)
  const val2 = consumeResource(r2);

  return val1 + val2; // 50 + 100 = 150
}