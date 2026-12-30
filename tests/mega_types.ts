// mega_types.ts - Tipler, Enum'lar ve İmzalar

// 1. Sayısal Enum (Auto-increment)
export enum Priority {
  Low,      // 0
  Medium,   // 1
  High      // 2
}

// 2. Özel Değerli Sayısal Enum & Reverse Mapping
export enum HttpCode {
  Success = 200,
  BadRequest = 400,
  NotFound = 404
}

// 3. String Enum
export enum ServerState {
  Running = "RUNNING",
  Stopped = "STOPPED"
}

// 4. Type Alias & Intersection
export type EntityID = number;

export interface Identifiable {
  id: number;
}

export interface Named {
  name: string;
}

export type EntityHeader = Identifiable & Named;

// 5. Union Tipleri
export type FlexibleData = string | number;

// 6. Birinci Sınıf Fonksiyon Göstericisi Tipi
export type NumberTransformer = (val: number) => number;