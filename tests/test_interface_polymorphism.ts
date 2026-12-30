// playground/test_interface_polymorphism.ts
import { console } from "../src/std/index.ts";

// 1. Metotsuz Saf Veri Arayüzü (Geriye Dönük Uyumluluk: Düz Struct)
interface Point {
  x: number;
  y: number;
}

// 2. Tek Metotlu Polimorfik Arayüz
interface Speaker {
  speak(): string;
}

// 3. Çok Metotlu ve Parametreli Polimorfik Arayüz
interface Calculator {
  add(a: number, b: number): number;
  multiply(a: number, b: number): number;
}

// 4. Kalıtımlı Arayüz (Interface Inheritance)
interface Animal extends Speaker {
  getAge(): number;
}

// 5. Açıkça 'implements Speaker' Belirten Sınıf
class Dog implements Speaker {
  name: string;

  constructor(name: string) {
    this.name = name;
  }

  speak(): string {
    return "Woof";
  }
}

// 6. Yapısal Alt Tip (Structural Duck Typing): 'implements' KULLANMAYAN Sınıf
class Cat {
  name: string;

  constructor(name: string) {
    this.name = name;
  }

  speak(): string {
    return "Meow";
  }
}

// 7. Çok Metotlu Arayüzü Gerçekleyen Sınıf
class SimpleCalculator implements Calculator {
  add(a: number, b: number): number {
    return a + b;
  }

  multiply(a: number, b: number): number {
    return a * b;
  }
}

// 8. Kalıtımlı Arayüzü Gerçekleyen Sınıf
class RobotDog implements Animal {
  model: string;
  age: number;

  constructor(model: string, age: number) {
    this.model = model;
    this.age = age;
  }

  speak(): string {
    return "Beep-Woof";
  }

  getAge(): number {
    return this.age;
  }
}

// Arayüz Parametreli Yardımcı Fonksiyonlar
function invokeSpeaker(s: Speaker): string {
  return s.speak();
}

function calculateExpression(calc: Calculator, x: number, y: number): number {
  const sum: number = calc.add(x, y);
  const prod: number = calc.multiply(x, y);
  return sum + prod;
}

function runInterfacePolymorphismTests(): number {
  console.log("=== STEP 4: Interface-Based Dynamic Polymorphism & Itables ===");

  // Test 1: Saf Veri Arayüzü (Struct Geriye Dönük Uyumluluk)
  const pt: Point = { x: 10, y: 25 };
  console.log("Point x:", pt.x);
  console.log("Point y:", pt.y);
  if (pt.x != 10 || pt.y != 25) {
    console.log("HATA: Point struct uyumluluğu bozuldu!");
    return 1;
  }

  // Test 2: Açık 'implements' ile Polimorfik Atama ve Çağrı
  const dog: Dog = new Dog("Karabaş");
  const sDog: Speaker = dog;
  const sound1: string = sDog.speak();
  console.log("Dog says:", sound1);
  if (sound1 != "Woof") {
    console.log("HATA: Dog.speak() != Woof");
    return 1;
  }

  // Test 3: Duck Typing / Structural Typing (implements yazılmadan Speaker kabul edilmeli)
  const cat: Cat = new Cat("Tekir");
  const sCat: Speaker = cat;
  const sound2: string = sCat.speak();
  console.log("Cat says:", sound2);
  if (sound2 != "Meow") {
    console.log("HATA: Cat.speak() != Meow");
    return 1;
  }

  // Test 4: Fonksiyon Argümanı Olarak Polimorfik Aktarım
  const fSound1: string = invokeSpeaker(dog);
  const fSound2: string = invokeSpeaker(cat);
  console.log("invokeSpeaker(dog):", fSound1);
  console.log("invokeSpeaker(cat):", fSound2);
  if (fSound1 != "Woof" || fSound2 != "Meow") {
    console.log("HATA: invokeSpeaker polimorfizmi başarısız!");
    return 1;
  }

  // Test 5: Aynı Değişkene Farklı Sınıf Örnekleri Atama (Reassignment)
  let polySpeaker: Speaker = new Dog("Çomar");
  console.log("polySpeaker (Dog):", polySpeaker.speak());
  if (polySpeaker.speak() != "Woof") {
    console.log("HATA: polySpeaker Dog çağrısı başarısız!");
    return 1;
  }

  polySpeaker = new Cat("Mırmır");
  console.log("polySpeaker (Cat):", polySpeaker.speak());
  if (polySpeaker.speak() != "Meow") {
    console.log("HATA: polySpeaker Cat çağrısı başarısız!");
    return 1;
  }

  // Test 6: Parametreli Metotlar ve Birden Fazla Slotlu Itable
  const calcInstance: SimpleCalculator = new SimpleCalculator();
  const iCalc: Calculator = calcInstance;
  const addRes: number = iCalc.add(15, 30);
  const mulRes: number = iCalc.multiply(6, 7);
  console.log("iCalc.add(15, 30):", addRes);
  console.log("iCalc.multiply(6, 7):", mulRes);
  if (addRes != 45 || mulRes != 42) {
    console.log("HATA: Calculator itable slot çağrıları başarısız!");
    return 1;
  }

  const exprRes: number = calculateExpression(calcInstance, 4, 5); // (4+5) + (4*5) = 9 + 20 = 29
  console.log("calculateExpression(4, 5):", exprRes);
  if (exprRes != 29) {
    console.log("HATA: calculateExpression != 29");
    return 1;
  }

  // Test 7: Arayüz Kalıtımı (Animal extends Speaker)
  const bot: RobotDog = new RobotDog("CyberHound", 3);
  const iAnimal: Animal = bot;
  console.log("iAnimal.speak():", iAnimal.speak());
  console.log("iAnimal.getAge():", iAnimal.getAge());
  if (iAnimal.speak() != "Beep-Woof" || iAnimal.getAge() != 3) {
    console.log("HATA: Arayüz kalıtımı (Animal) başarısız!");
    return 1;
  }

  // Kalıtımlı Arayüzün Üst Arayüz Tipine Atanması
  const animalSpeaker: Speaker = bot;
  console.log("animalSpeaker.speak():", animalSpeaker.speak());
  if (animalSpeaker.speak() != "Beep-Woof") {
    console.log("HATA: Kalıtımlı arayüz üst tipe atanırken itable başarısız!");
    return 1;
  }

  // Test 8: Arayüz Dizisi (Array of Interface Fat Pointers) ve Döngü İçinde Dinamik Dağıtım
  const speakers: Speaker[] = [new Dog("D1"), new Cat("C1"), new RobotDog("R1", 1)];
  const expectedSounds: string[] = ["Woof", "Meow", "Beep-Woof"];

  for (let i: number = 0; i < 3; i = i + 1) {
    const sItem: Speaker = speakers[i];
    const sOut: string = sItem.speak();
    console.log("speakers[", i, "] says:", sOut);
    if (sOut != expectedSounds[i]) {
      console.log("HATA: Arayüz dizisi eleman çağrısı eşleşmedi!");
      return 1;
    }
  }

  console.log("=== ALL INTERFACE POLYMORPHISM & ITABLE TESTS PASSED! ===");
  return 0;
}

runInterfacePolymorphismTests();
