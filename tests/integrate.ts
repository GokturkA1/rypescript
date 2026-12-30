// test.ts - Rypescript All-in-One Comprehensive Test Suite
import { console } from "../src/std/index.ts";

// ==========================================
// 1. BÖLÜM: INTERFACE VE STRUCT İŞLEMLERİ
// ==========================================
interface Vector2D {
  x: number;
  y: number;
}

interface ItemStats {
  damage: number;
  durability: number;
}

function upgradeWeapon(base: ItemStats, bonusDmg: number): ItemStats {
  return {
    damage: base.damage + bonusDmg,
    durability: base.durability - 5.0,
  };
}

// ==========================================
// 2. BÖLÜM: KALITIM, SUPER VE VTABLE
// ==========================================
class Character {
  name: string;
  hp: number;
  pos: Vector2D;

  constructor(name: string, hp: number, posX: number, posY: number) {
    this.name = name;
    this.hp = hp;
    this.pos = { x: posX, y: posY };
  }

  takeDamage(amount: number): void {
    this.hp = this.hp - amount;
    if (this.hp < 0.0) {
      this.hp = 0.0;
    }
  }

  isAlive(): boolean {
    return this.hp > 0.0;
  }

  // Sanal metot (Virtual Method)
  getBattleCry(): string {
    return "Savas baslasin!";
  }

  // Sanal metot (Virtual Method)
  attack(): number {
    return 10.0;
  }
}

class Paladin extends Character {
  armor: number;

  constructor(name: string, hp: number, posX: number, posY: number, armor: number) {
    super(name, hp, posX, posY);
    this.armor = armor;
  }

  // super.method() kullanımı ve hasar azaltma
  takeDamage(amount: number): void {
    const reduced: number = amount - this.armor;
    if (reduced > 0.0) {
      super.takeDamage(reduced);
    }
  }

  // Override
  getBattleCry(): string {
    return "Isigin gucu adina zafere!";
  }

  // Override
  attack(): number {
    return 25.0;
  }
}

class Necromancer extends Character {
  mana: number;

  constructor(name: string, hp: number, posX: number, posY: number, mana: number) {
    super(name, hp, posX, posY);
    this.mana = mana;
  }

  // Override
  getBattleCry(): string {
    return "Karanlik ruhlar uyanin!";
  }

  // Override
  attack(): number {
    this.mana = this.mana - 10.0;
    return 35.0;
  }
}

// POLİMORFİZM TESTİ: Parametre Character türündedir,
// ancak çalışma anında VTable üzerinden alt sınıfın metotları tetiklenir!
function executeHeroAction(c: Character): void {
  console.log(`[Karakter: ${c.name}] HP: ${c.hp}`);
  console.log(` -> Savas Narasi: ${c.getBattleCry()}`);
  const dmg: number = c.attack();
  console.log(` -> Vurulan Hasar: ${dmg}`);
}

// ==========================================
// 3. BÖLÜM: ANA SENARYO VE DÖNGÜLER (@main)
// ==========================================
console.log("=================================================");
console.log("   RYPESCRIPT AOT DERLEYİCİ BUYUK ENTEGRE TESTI  ");
console.log("=================================================");

// A. Struct ve Fonksiyon Pass-by-Reference Testi
console.log("\n--- [1] Struct ve Pass-by-Reference Testi ---");
const sword: ItemStats = { damage: 50.0, durability: 100.0 };
const enhancedSword: ItemStats = upgradeWeapon(sword, 20.0);
console.log(`Gelistirilmis Silah -> Hasar: ${enhancedSword.damage}, Dayaniklilik: ${enhancedSword.durability}`);

// B. Nesneler, Kalıtım ve Polimorfizm Testi
console.log("\n--- [2] OOP, Kalitim ve VTable Testi ---");
const p: Paladin = new Paladin("Uther", 120.0, 5.0, 10.0, 10.0);
const n: Necromancer = new Necromancer("KelThuzad", 80.0, 20.0, 30.0, 50.0);

executeHeroAction(p);
executeHeroAction(n);

// C. Karşılıklı Hasar Alma ve super.takeDamage Testi
console.log("\n--- [3] Hasar Hesaplama ve Super Metot Testi ---");
console.log(`Paladin Darbe Aliyor (Zirh: ${p.armor})...`);
p.takeDamage(30.0); // 30 - 10 zırh = 20 hasar, HP: 100 olmalı
console.log(`Paladin Kalan HP: ${p.hp}`);

// D. Diziler, Dinamik GEP ve Klasik 'for' Döngüsü Testi
console.log("\n--- [4] Diziler, GEP ve For Dongusu Testi ---");
const damages: number[] = [15.0, 25.0, 40.0, 10.0, 30.0];
console.log("Dizideki Eleman Sayisi:", damages.length);

let totalDamage: number = 0.0;
for (let i: number = 0.0; i < damages.length; i++) {
  const currentDmg: number = damages[i];
  totalDamage = totalDamage + currentDmg;
  console.log(` -> Tur ${i}: ${currentDmg} hasar islendi.`);
}

// E. Dinamik Dizi Mutasyonu Testi
damages[2] = 100.0;
console.log(`Dizi Guncellendi (damages[2] artik ${damages[2]})`);

// F. While Döngüsü ve Mantıksal Koşullar Testi
console.log("\n--- [5] While Dongusu ve Durum Kontrolu ---");
let roundCounter: number = 1.0;
while (n.isAlive() && roundCounter <= 3.0) {
  console.log(`[Savas Turu ${roundCounter}] Necromancer 25 hasar aliyor...`);
  n.takeDamage(25.0);
  console.log(` -> Necromancer HP: ${n.hp}`);
  roundCounter++;
}

if (n.isAlive()) {
  console.log("Necromancer hayatta kalmayi basardi!");
} else {
  console.log("Necromancer yenildi!");
}

// G. String Concatenation (+) ve Final Raporu
console.log("\n--- [6] String Birlestirme ve Final Raporu ---");
const finalReport: string = "Simulasyon Tamamlandi! Toplam Hesaplanan Hasar: " + totalDamage;
console.log(finalReport);
console.log("=================================================");