// mega_models.ts - OOP, Kalıtım, VTable ve Generic Sınıflar
import { EntityHeader } from "./mega_types.ts";
import { console } from "../src/std/index.ts";

// 1. Taban Sınıf (Base Class)
export class Entity {
  id: number;
  name: string;

  constructor(id: number, name: string) {
    this.id = id;
    this.name = name;
  }

  identify(): void {
    console.log(`[Entity] ID: ${this.id}, Isim: ${this.name}`);
  }

  role(): string {
    return "Standart Varlik";
  }
}

// 2. Türetilmiş Sınıf (Inheritance, Super & VTable Override)
export class Warrior extends Entity {
  power: number;

  constructor(id: number, name: string, power: number) {
    super(id, name);
    this.power = power;
  }

  identify(): void {
    console.log(`[Warrior] ID: ${this.id}, Isim: ${this.name}, Guc: ${this.power}`);
  }

  role(): string {
    return "On Cephe Savascisi";
  }
}

// 3. Generic Sınıf Şablonu (Monomorphization)
export class Storage<T> {
  slot: T;

  constructor(initial: T) {
    this.slot = initial;
  }

  get(): T {
    return this.slot;
  }

  set(val: T): void {
    this.slot = val;
  }
}

// 4. Generic Fonksiyon Şablonu
export function mirror<T>(item: T): T {
  return item;
}