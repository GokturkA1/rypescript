// playground/oop_flow_test.ts
// Comprehensive AOT test for Enterprise OOP, Safe Downcasting, Type Narrowing, Switch, and Control Flow

import { console } from "../src/std/index.ts";

// 1. Abstract Class & Inheritance
abstract class Character {
  readonly id: number;
  protected honor: number;

  constructor(id: number, honor: number) {
    this.id = id;
    this.honor = honor;
  }

  abstract attack(): number;

  getHonor(): number {
    return this.honor;
  }
}

class Paladin extends Character {
  private holyPower: number;

  constructor(id: number, honor: number, power: number) {
    super(id, honor);
    this.holyPower = power;
  }

  override attack(): number {
    return 100 + this.holyPower;
  }

  smite(): number {
    return this.holyPower * 2;
  }

  getHolyPower(): number {
    return this.holyPower;
  }
}

class Mage extends Character {
  private mana: number;

  constructor(id: number, honor: number, mana: number) {
    super(id, honor);
    this.mana = mana;
  }

  override attack(): number {
    return 50 + this.mana;
  }

  castSpell(): number {
    return this.mana * 3;
  }
}

// 2. Custom Type Predicate
function isPaladin(c: Character): c is Paladin {
  return c instanceof Paladin;
}

// 3. Module Syntax (identical to namespace)
module HeroGuild {
  export const guildId: number = 777;

  export function getGuildBonus(): number {
    return 25;
  }
}

function evaluateRole(roleCode: number): number {
  let score = 0;
  switch (roleCode) {
    case 1:
      score = 100;
      break;
    case 2:
      score = 200;
      break;
    case 3:
      score = 300;
      break;
    default:
      score = 999;
      break;
  }
  return score;
}

function testSwitchFallthrough(code: number): number {
  let val = 0;
  switch (code) {
    case 10:
      val += 1;
    case 20:
      val += 2;
      break;
    default:
      val = 50;
      break;
  }
  return val;
}

function main(): number {
  console.log("=== Testing Enterprise OOP & Flow Control ===");

  // --- 1. Sınıf Örnekleme & Readonly Alanlar ---
  const p = new Paladin(1, 50, 40);
  const m = new Mage(2, 30, 80);

  console.log("Paladin ID:", p.id);
  if (p.id !== 1) {
    console.log("FAIL: Paladin id !== 1");
    return 1;
  }

  if (p.getHonor() !== 50) {
    console.log("FAIL: Paladin honor !== 50");
    return 2;
  }

  if (p.attack() !== 140) {
    console.log("FAIL: Paladin attack !== 140");
    return 3;
  }

  // --- 2. Dynamic Type Verification (instanceof) ---
  console.log("=== Testing instanceof ===");
  const pIsPaladin = p instanceof Paladin;
  const pIsChar = p instanceof Character;
  const pIsMage = p instanceof Mage;

  console.log("p instanceof Paladin:", pIsPaladin);
  console.log("p instanceof Character:", pIsChar);
  console.log("p instanceof Mage:", pIsMage);

  if (!pIsPaladin) {
    console.log("FAIL: p should be instance of Paladin");
    return 4;
  }
  if (!pIsChar) {
    console.log("FAIL: p should be instance of Character");
    return 5;
  }
  if (pIsMage) {
    console.log("FAIL: p should NOT be instance of Mage");
    return 6;
  }

  const nullChar: Character = null;
  const nullIsChar = nullChar instanceof Character;
  console.log("null instanceof Character:", nullIsChar);
  if (nullIsChar) {
    console.log("FAIL: null instanceof Character should be false");
    return 7;
  }

  // --- 3. Type Narrowing with instanceof & Type Predicate ---
  console.log("=== Testing Type Narrowing ===");
  const hero: Character = p;
  let narrowedSmite = 0;

  if (hero instanceof Paladin) {
    // hero Paladin'e daraltıldı (downcasted), smite() metodu çağrılabilir
    narrowedSmite = hero.smite();
    console.log("Narrowed hero.smite():", narrowedSmite);
  }
  if (narrowedSmite !== 80) {
    console.log("FAIL: narrowedSmite !== 80");
    return 8;
  }

  let predSmite = 0;
  if (isPaladin(hero)) {
    // Type predicate ile daraltma
    predSmite = hero.smite();
    console.log("Predicate narrowed hero.smite():", predSmite);
  }
  if (predSmite !== 80) {
    console.log("FAIL: predSmite !== 80");
    return 9;
  }

  // --- 4. Switch-Case-Default-Break Akış Kontrolü ---
  console.log("=== Testing Switch-Case-Break ===");
  const r1 = evaluateRole(1);
  const r2 = evaluateRole(2);
  const r3 = evaluateRole(3);
  const rDef = evaluateRole(99);

  console.log("Role 1 score:", r1);
  console.log("Role 2 score:", r2);
  console.log("Role 3 score:", r3);
  console.log("Role def score:", rDef);

  if (r1 !== 100 || r2 !== 200 || r3 !== 300 || rDef !== 999) {
    console.log("FAIL: switch evaluateRole");
    return 10;
  }

  const ft10 = testSwitchFallthrough(10);
  const ft20 = testSwitchFallthrough(20);
  const ftDef = testSwitchFallthrough(30);

  console.log("Fallthrough 10:", ft10);
  console.log("Fallthrough 20:", ft20);
  console.log("Fallthrough def:", ftDef);

  if (ft10 !== 3 || ft20 !== 2 || ftDef !== 50) {
    console.log("FAIL: switch fallthrough");
    return 11;
  }

  // Loop içinde break testi
  let loopCount = 0;
  for (let i = 0; i < 10; i++) {
    if (i === 5) {
      break;
    }
    loopCount++;
  }
  console.log("Loop count after break at 5:", loopCount);
  if (loopCount !== 5) {
    console.log("FAIL: loop break at 5");
    return 12;
  }

  // --- 5. in Operatörü ---
  console.log("=== Testing 'in' operator ===");
  const hasId = "id" in p;
  const hasSmite = "smite" in p;
  const hasHonor = "honor" in p;
  const hasUnknown = "nonExistent" in p;

  console.log("'id' in p:", hasId);
  console.log("'smite' in p:", hasSmite);
  console.log("'honor' in p:", hasHonor);
  console.log("'nonExistent' in p:", hasUnknown);

  if (!hasId || !hasSmite || !hasHonor) {
    console.log("FAIL: 'in' operator should find id, smite, honor");
    return 13;
  }
  if (hasUnknown) {
    console.log("FAIL: 'in' operator should not find nonExistent");
    return 14;
  }

  // in operator with Map
  const map = new Map<string, number>();
  map.set("active", 1);
  const hasActive = "active" in map;
  const hasMissing = "missing" in map;
  console.log("'active' in map:", hasActive);
  console.log("'missing' in map:", hasMissing);

  if (!hasActive || hasMissing) {
    console.log("FAIL: 'in' operator on Map");
    return 15;
  }

  // --- 6. Module Syntax ---
  console.log("=== Testing Module syntax ===");
  console.log("HeroGuild ID:", HeroGuild.guildId);
  console.log("HeroGuild Bonus:", HeroGuild.getGuildBonus());

  if (HeroGuild.guildId !== 777 || HeroGuild.getGuildBonus() !== 25) {
    console.log("FAIL: HeroGuild module members");
    return 16;
  }

  console.log(">>> ALL OOP & FLOW TESTS PASSED! <<<");
  return 0;
}
