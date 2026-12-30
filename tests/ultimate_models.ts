// playground/ultimate_models.ts
import { console } from "../src/std/index.ts";

// 1. Taban Sınıf (Base Class)
export class Resource {
  id: number;

  constructor(id: number) {
    this.id = id;
  }

  acquire(): void {
    console.log("[Resource] Kaynak tahsis edildi:", this.id);
  }

  describe(): string {
    return "Temel Kaynak";
  }
}

// 2. Türetilmiş Sınıf (Inheritance, Super & VTable Override)
export class FileResource extends Resource {
  path: string;

  constructor(id: number, path: string) {
    super(id);
    this.path = path;
  }

  acquire(): void {
    console.log(`[FileResource] Dosya açıldı (ID: ${this.id}, Yol: ${this.path})`);
  }

  describe(): string {
    return "Dosya Kaynağı";
  }
}

// 3. Generic Sınıf Şablonu (Monomorphization)
export class ArenaBuffer<T> {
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

// 4. Inline Optimizasyonlu Generic Fonksiyon
@inline
export function mirror<T>(item: T): T {
  return item;
}