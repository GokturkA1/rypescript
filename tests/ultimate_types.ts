// playground/ultimate_types.ts

// 1. Packed Struct / Interface (Padding dolgusu olmadan sıkıştırılmış bellek)
@packed
export interface SystemHeader {
  id: number;
  flags: number;
}

// 2. Bitwise Bitflags Enum
export enum Permission {
  Read = 1 << 0,    // 1
  Write = 1 << 1,   // 2
  Execute = 1 << 3  // 8
}

// 3. String Enum
export enum LogLevel {
  Info = "INFO",
  Error = "ERROR"
}

// 4. Type Alias & Intersection (Kesişim Tipleri)
export type ID = number;

export interface Named {
  name: string;
}

export interface Versioned {
  version: number;
}

export type ComponentMeta = Named & Versioned;

// 5. Tagged & Untagged Union Tipleri
export type Payload = string | number;

// 6. Fonksiyon Göstericisi Tipi
export type Transformer = (val: number) => number;