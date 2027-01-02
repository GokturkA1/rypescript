// stage1/src/semantics/ScopeManager.ts
// Dinamik bağlı liste tabanlı kapsam ve sembol yöneticisi (sabit 32 sınırı kaldırıldı).

import { strEqUtil } from "../ir/LowererTypes.ts";

export class SymbolInfo {
  name: string;
  type: string;
  isConst: boolean;
  isReadonly: boolean;
  isMoved: boolean;
  isBorrowed: boolean;
  isClass: boolean;
  isInterface: boolean;
  isEnum: boolean;
  next: SymbolInfo;

  constructor(name: string, type: string, isConst: boolean) {
    this.name = name;
    this.type = type;
    this.isConst = isConst;
    this.isReadonly = false;
    this.isMoved = false;
    this.isBorrowed = false;
    this.isClass = false;
    this.isInterface = false;
    this.isEnum = false;
    this.next = null;
  }
}

export class Scope {
  parent: Scope;
  symbolsHead: SymbolInfo;
  isFunction: boolean;
  isLoop: boolean;
  isClass: boolean;
  isConstructor: boolean;
  currentClassName: string;
  expectedReturnType: string;

  constructor(parent: Scope, isFunction: boolean, expectedReturnType: string) {
    this.parent = parent;
    this.symbolsHead = null;
    this.isFunction = isFunction;
    this.isLoop = false;
    this.isClass = false;
    this.isConstructor = false;
    this.currentClassName = "";
    this.expectedReturnType = expectedReturnType;
  }

  define(name: string, type: string, isConst: boolean): SymbolInfo {
    let sym = new SymbolInfo(name, type, isConst);
    sym.next = this.symbolsHead;
    this.symbolsHead = sym;
    return sym;
  }

  lookupLocal(name: string): SymbolInfo {
    let curr = this.symbolsHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }

  lookup(name: string): SymbolInfo {
    return this.lookupLocal(name);
  }
}

export class ScopeManager {
  current: Scope;

  constructor() {
    this.current = null;
  }

  enterScope(isFunction: boolean, expectedReturnType: string): Scope {
    let s = new Scope(this.current, isFunction, expectedReturnType);
    if (this.current !== null) {
      s.currentClassName = this.current.currentClassName;
      s.isClass = this.current.isClass;
      s.isConstructor = this.current.isConstructor;
    }
    this.current = s;
    return s;
  }

  exitScope(): Scope {
    let old = this.current;
    if (this.current !== null) {
      this.current = this.current.parent;
    }
    return old;
  }

  currentScope(): Scope {
    return this.current;
  }

  lookupLocal(name: string): SymbolInfo {
    if (this.current === null) return null;
    return this.current.lookupLocal(name);
  }

  lookup(name: string): SymbolInfo {
    let curr = this.current;
    while (curr !== null) {
      let sym = curr.lookupLocal(name);
      if (sym !== null) return sym;
      curr = curr.parent;
    }
    return null;
  }

  isInsideFunction(): boolean {
    let curr = this.current;
    while (curr !== null) {
      if (curr.isFunction) return true;
      curr = curr.parent;
    }
    return false;
  }

  isInsideLoop(): boolean {
    let curr = this.current;
    while (curr !== null) {
      if (curr.isLoop) return true;
      if (curr.isFunction) return false;
      curr = curr.parent;
    }
    return false;
  }

  getExpectedReturnType(): string {
    let curr = this.current;
    while (curr !== null) {
      if (curr.isFunction) return curr.expectedReturnType;
      curr = curr.parent;
    }
    return "any";
  }

  isInsideClass(): boolean {
    let curr = this.current;
    while (curr !== null) {
      if (curr.isClass) return true;
      curr = curr.parent;
    }
    return false;
  }

  isInsideConstructor(): boolean {
    let curr = this.current;
    while (curr !== null) {
      if (curr.isConstructor) return true;
      if (curr.isFunction) return false;
      curr = curr.parent;
    }
    return false;
  }

  getCurrentClassName(): string {
    if (this.current === null) return "";
    return this.current.currentClassName;
  }

  define(name: string, type: string, isConst: boolean): SymbolInfo {
    if (this.current !== null) {
      return this.current.define(name, type, isConst);
    }
    return null;
  }
}
