// stage1/src/semantics/TypeChecker.ts
// Gerçek tip uyumluluğu ve sayısal/string/pointer/union/interface denetleyicisi.

import { BuiltinRegistry } from "./BuiltinRegistry.ts";
import { ScopeManager } from "./ScopeManager.ts";
import { strEqUtil } from "../ir/LowererTypes.ts";

export class TypeChecker {
  builtins: BuiltinRegistry;
  scopeManager: ScopeManager;

  constructor(builtins: BuiltinRegistry, scopeManager: ScopeManager) {
    this.builtins = builtins;
    this.scopeManager = scopeManager;
  }

  isNumericType(t: string): boolean {
    return t === "number" || t === "i32" || t === "i64" || t === "f64" || t === "f32" ||
           t === "u8" || t === "i8" || t === "i16" || t === "u16" || t === "u32" ||
           t === "u64" || t === "usize" || t === "isize" || t === "int" || t === "float" || t === "double" || t === "byte";
  }

  isBooleanType(t: string): boolean {
    return t === "boolean" || t === "bool";
  }

  isAssignable(srcType: string, destType: string): boolean {
    if (srcType.length === 0 || destType.length === 0) return true;
    if (srcType === "any" || destType === "any" || srcType === "unknown" || destType === "unknown") return true;
    if (srcType === "never" || destType === "never") return true;
    if (srcType === "null" || srcType === "undefined") return true;
    if (strEqUtil(srcType, destType)) return true;
    if (this.isNumericType(srcType) && this.isNumericType(destType)) return true;
    if (this.isBooleanType(srcType) && this.isBooleanType(destType)) return true;
    if ((srcType === "pointer" || srcType === "ptr") && (destType === "pointer" || destType === "ptr" || destType === "string")) return true;
    if ((destType === "pointer" || destType === "ptr") && (srcType === "string" || srcType === "pointer" || srcType === "ptr")) return true;
    if (destType === "union" || srcType === "union") return true;
    if (destType === "Result" && srcType === "Result") return true;
    return false;
  }
}
