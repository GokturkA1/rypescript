// playground/estree_features_test.ts
// Yeni eklenen ESTree ifade ve deyimlerinin (Statements & Expressions) kapsamlı doğrulama testi

import { console, exit } from "../src/std/index.ts";

function assert(condition: bool, msg: string): void {
  if (!condition) {
    console.log("[FAIL]", msg);
    exit(1);
  }
}

class Sample {
  value: number;
  constructor(v: number) {
    this.value = v;
  }
}

export function main(): i32 {
  console.log("==================================================");
  console.log(" ESTREE YENİ İFADE VE DEYİM DOĞRULAMA TESTLERİ    ");
  console.log("==================================================");

  // 1. EmptyStatement (Boş deyim / Fazladan noktalı virgül)
  ;
  ;;
  console.log("  ✓ 1. EmptyStatement başarılı.");

  // 2. SequenceExpression (Virgül operatörü)
  let a = 1;
  let b = (a = a + 1, a * 2);
  assert(a === 2, "SequenceExpression sol taraf yürütülmeli");
  assert(b === 4, "SequenceExpression son ifade değerini döndürmeli");

  let seqCounter = 0;
  for (let i = 0, j = 10; i < 5; i++, j--) {
    seqCounter = seqCounter + 1;
  }
  assert(seqCounter === 5, "SequenceExpression döngü adımında (i++, j--) çalışmalı");
  console.log("  ✓ 2. SequenceExpression başarılı.");

  // 3. TSNonNullExpression (x!) ve TSTypeAssertion (<Type>x)
  let rawStr: string = "Hello AST";
  let nonNullStr = rawStr!;
  assert(nonNullStr === "Hello AST", "TSNonNullExpression (x!) başarılı");

  let castedPtr = <pointer>rawStr;
  assert((castedPtr as i64) !== 0, "TSTypeAssertion (<Type>x) başarılı");
  console.log("  ✓ 3. TSNonNullExpression ve TSTypeAssertion başarılı.");

  // 4. ChainExpression & OptionalMemberExpression (a?.b)
  let sample = new Sample(42);
  let valOpt = sample?.value;
  assert(valOpt === 42, "OptionalMemberExpression (sample?.value) başarılı");
  console.log("  ✓ 4. ChainExpression ve OptionalMemberExpression başarılı.");

  // 5. UnaryExpression ile void operatörü (void 0, void expr)
  void 0;
  void (a = 99);
  assert(a === 99, "void expr içindeki yan etkiyi çalıştırmalı");
  console.log("  ✓ 5. void operatörü başarılı.");

  // 6. ForOfStatement (for (const item of array))
  let numbers: number[] = [10, 20, 30, 40, 50];
  let sum = 0;
  for (const n of numbers) {
    sum = sum + n;
  }
  assert(sum === 150, "for..of dizinin tüm elemanlarını toplamalı (150)");

  let words: string[] = ["Rype", "Script", "Compiler"];
  let joined = "";
  for (const w of words) {
    joined = joined + w;
  }
  assert(joined === "RypeScriptCompiler", "for..of string dizisi üzerinde çalışmalı");
  console.log("  ✓ 6. ForOfStatement başarılı.");

  // 7. ForInStatement (for (const idx in array))
  let inSum = 0;
  for (const idx in numbers) {
    inSum = inSum + idx;
  }
  // 0 + 1 + 2 + 3 + 4 = 10
  assert(inSum === 10, "for..in dizi indeksleri üzerinde dolaşmalı (0..4 toplamı 10)");
  console.log("  ✓ 7. ForInStatement başarılı.");

  // 8. LabeledStatement ve Labeled Break / Continue
  let matrixSum = 0;
  outerLoop: for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      if (i === 2 && j === 2) {
        break outerLoop;
      }
      matrixSum = matrixSum + 1;
    }
  }
  // i=0 (5 kez), i=1 (5 kez), i=2 (j=0, j=1 -> 2 kez) => 12
  assert(matrixSum === 12, "break outerLoop dış döngüyü sonlandırmalı");

  let contSum = 0;
  outerLoop2: for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (j === 1) {
        continue outerLoop2;
      }
      contSum = contSum + 1;
    }
  }
  // Her i adımında j=0 çalışır, j=1'de outerLoop2'ye continue eder => 3 kez 1 = 3
  assert(contSum === 3, "continue outerLoop2 dış döngünün sonraki adımına dallanmalı");
  console.log("  ✓ 8. LabeledStatement ile Labeled Break/Continue başarılı.");

  console.log("\n==================================================");
  console.log("✓ TÜM YENİ ESTREE ÖZELLİK TESTLERİ BAŞARIYLA GEÇTİ!");
  console.log("==================================================");
  return 0;
}
