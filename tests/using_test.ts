import { console } from "../src/std/index.ts";

function js_log(code: number): void {
  console.log("LOG:", code);
}

class DatabaseConnection {
  id: number;

  constructor(id: number) {
    this.id = id;
    js_log(100); // 100: Bağlantı açıldı
  }

  dispose(): void {
    js_log(200); // 200: Bağlantı temizlendi / Disposed!
  }
}

export function testScope(): number {
  js_log(1); // 1: Fonksiyon başladı

  {
    using conn = new DatabaseConnection(42);
    js_log(2); // 2: Süslü parantez (scope) içi çalışma
  } // <-- Scope kapandı! Burada otomatik conn.dispose() ve free(conn) çalışmalı.

  js_log(3); // 3: Scope kapandıktan sonrası
  return 0;
}

testScope();