// tests/rype_dialect_faz3_test.ts
// RypeScript Custom MLIR Dialect (rype.*) Faz 3 pozitif doğrulama testi:
//  - rype.move / rype.borrow (sıfır çalışma zamanı maliyeti)
//  - move(x) sonrası yeniden atama (geçerli)
//  - karşılıklı dışlayan if/else dallarında ayrı ayrı move (yanlış pozitif yok)
//  - rype.using (erken return ve blok çıkışında tam olarak 1 kez dispose)

import { console } from "std/io";
import { exit } from "std/process";

let gDisposeCount: i32 = 0;

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    console.log("[FAIL]", msg);
    exit(1);
  }
}

class Token {
  val: i32;
  constructor(v: i32) {
    this.val = v;
  }
  dispose(): void {
    gDisposeCount = gDisposeCount + 1;
  }
}

function readToken(t: Token): i32 {
  return t.val;
}

function consumeToken(t: Token): i32 {
  return t.val * 2;
}

// 1. Geçerli borrow + move
function testBorrowThenMove(): i32 {
  let t = new Token(21);
  let b = readToken(borrow(t));
  let m = consumeToken(move(t));
  return b + m; // 21 + 42 = 63
}

// 2. move(x) sonrası yeniden atama -> moved durumu sıfırlanır
function testReassignAfterMove(): i32 {
  let t = new Token(10);
  let first = consumeToken(move(t)); // 20
  t = new Token(11);
  let second = consumeToken(move(t)); // 22
  return first + second; // 42
}

// 3. Karşılıklı dışlayan if/else dallarında ayrı ayrı move -> yanlış pozitif yok!
function testBranchMove(flag: boolean): i32 {
  let t = new Token(7);
  if (flag) {
    return consumeToken(move(t)); // 14
  } else {
    return readToken(move(t)); // 7
  }
}

// 4. using RAII erken return ve normal çıkışta tam olarak 1 kez dispose
function testUsingEarlyReturn(early: boolean): i32 {
  using t = new Token(99);
  if (early) {
    return 11;
  }
  return t.val;
}

function testUsingBlockScope(): i32 {
  {
    using t = new Token(5);
    if (t.val !== 5) return 0;
  }
  return 1;
}

export function main(): i32 {
  console.log("=== RYPE DIALECT FAZ 3 TEST SUITE ===");

  assert(testBorrowThenMove() === 63, "borrow then move");
  assert(testReassignAfterMove() === 42, "reassign after move");
  assert(testBranchMove(true) === 14, "branch move true");
  assert(testBranchMove(false) === 7, "branch move false");

  gDisposeCount = 0;
  assert(testUsingEarlyReturn(true) === 11, "using early return value");
  assert(gDisposeCount === 1, "using early return disposed once");

  gDisposeCount = 0;
  assert(testUsingEarlyReturn(false) === 99, "using normal return value");
  assert(gDisposeCount === 1, "using normal return disposed once");

  gDisposeCount = 0;
  assert(testUsingBlockScope() === 1, "using block scope ok");
  assert(gDisposeCount === 1, "using block scope disposed once");

  console.log("✓ TÜM RYPE DIALECT FAZ 3 TESTLERİ BAŞARIYLA GEÇTİ!");
  return 0;
}
