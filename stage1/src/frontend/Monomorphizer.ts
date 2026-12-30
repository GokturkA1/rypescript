// stage1/src/frontend/Monomorphizer.ts
// Gerçek Generics Monomorphization + Type Alias & Intersection Kayıt Katmanı
// ASTNode şablonlarını kopyalamadan somut tip bağlamları (TypeSubstMap) ile örnekler.

import { ASTNode } from "./ASTNode.ts";
import { strEqUtil } from "../ir/LowererTypes.ts";

export class TypeSubstNode {
  paramName: string;
  concreteMlirType: string;
  concreteStructName: string;
  isString: boolean;
  isArray: boolean;
  next: TypeSubstNode;

  constructor(paramName: string, concreteMlirType: string, concreteStructName: string, isString: boolean, isArray: boolean) {
    this.paramName = paramName;
    this.concreteMlirType = concreteMlirType;
    this.concreteStructName = concreteStructName;
    this.isString = isString;
    this.isArray = isArray;
    this.next = null;
  }
}

export class TypeSubstMap {
  head: TypeSubstNode;

  constructor() {
    this.head = null;
  }

  add(paramName: string, concreteMlirType: string, concreteStructName: string, isString: boolean, isArray: boolean): void {
    if (paramName.length === 0) return;
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.paramName, paramName)) {
        curr.concreteMlirType = concreteMlirType;
        curr.concreteStructName = concreteStructName;
        curr.isString = isString;
        curr.isArray = isArray;
        return;
      }
      curr = curr.next;
    }
    let n = new TypeSubstNode(paramName, concreteMlirType, concreteStructName, isString, isArray);
    n.next = this.head;
    this.head = n;
  }

  get(paramName: string): TypeSubstNode {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.paramName, paramName)) return curr;
      curr = curr.next;
    }
    return null;
  }
}

export class GenericParamNode {
  name: string;
  next: GenericParamNode;

  constructor(name: string) {
    this.name = name;
    this.next = null;
  }
}

export class GenericTemplate {
  name: string;
  kind: string; // "function" | "class" | "interface"
  astJson: string;
  paramsHead: GenericParamNode;
  paramsTail: GenericParamNode;
  paramCount: number;
  next: GenericTemplate;

  constructor(name: string, kind: string, astJson: string) {
    this.name = name;
    this.kind = kind;
    this.astJson = astJson;
    this.paramsHead = null;
    this.paramsTail = null;
    this.paramCount = 0;
    this.next = null;
  }

  addParam(paramName: string): void {
    if (paramName.length === 0) return;
    let n = new GenericParamNode(paramName);
    if (this.paramsHead === null) {
      this.paramsHead = n;
      this.paramsTail = n;
    } else {
      this.paramsTail.next = n;
      this.paramsTail = n;
    }
    this.paramCount = this.paramCount + 1;
  }

  getParam(idx: number): string {
    let curr = this.paramsHead;
    let i: number = 0;
    while (curr !== null && i < idx) {
      curr = curr.next;
      i = i + 1;
    }
    return curr !== null ? curr.name : "";
  }
}

export class MonoInstance {
  mangledName: string;
  templateName: string;
  kind: string; // "function" | "class" | "interface"
  subst: TypeSubstMap;
  isEmitted: boolean;
  next: MonoInstance;

  constructor(mangledName: string, templateName: string, kind: string, subst: TypeSubstMap) {
    this.mangledName = mangledName;
    this.templateName = templateName;
    this.kind = kind;
    this.subst = subst;
    this.isEmitted = false;
    this.next = null;
  }
}

export class TypeAliasNode {
  name: string;
  mlirType: string;
  isFunctionType: boolean;
  isUnionType: boolean;
  isString: boolean;
  isIntersection: boolean;
  next: TypeAliasNode;

  constructor(name: string, mlirType: string, isFunctionType: boolean, isUnionType: boolean, isString: boolean, isIntersection: boolean) {
    this.name = name;
    this.mlirType = mlirType;
    this.isFunctionType = isFunctionType;
    this.isUnionType = isUnionType;
    this.isString = isString;
    this.isIntersection = isIntersection;
    this.next = null;
  }
}

export function sanitizeTypeKey(mlirType: string): string {
  if (mlirType === "f64") return "f64";
  if (mlirType === "f32") return "f32";
  if (mlirType === "i64") return "i64";
  if (mlirType === "i32") return "i32";
  if (mlirType === "i16") return "i16";
  if (mlirType === "i8") return "i8";
  if (mlirType === "i1") return "i1";
  if (mlirType === "!llvm.ptr") return "ptr";
  return "any";
}

export class Monomorphizer {
  templatesHead: GenericTemplate;
  instancesHead: MonoInstance;
  instancesTail: MonoInstance;
  aliasesHead: TypeAliasNode;

  constructor() {
    this.templatesHead = null;
    this.instancesHead = null;
    this.instancesTail = null;
    this.aliasesHead = null;
  }

  registerTypeAlias(name: string, mlirType: string, isFunctionType: boolean, isUnionType: boolean, isString: boolean, isIntersection: boolean): void {
    if (name.length === 0) return;
    let existing = this.getTypeAlias(name);
    if (existing !== null) {
      existing.mlirType = mlirType;
      existing.isFunctionType = isFunctionType;
      existing.isUnionType = isUnionType;
      existing.isString = isString;
      existing.isIntersection = isIntersection;
      return;
    }
    let n = new TypeAliasNode(name, mlirType, isFunctionType, isUnionType, isString, isIntersection);
    n.next = this.aliasesHead;
    this.aliasesHead = n;
  }

  getTypeAlias(name: string): TypeAliasNode {
    let curr = this.aliasesHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }

  registerTemplate(name: string, kind: string, astJson: string, declNode: ASTNode): GenericTemplate {
    let typeParamsNode = declNode.get("typeParameters");
    if (typeParamsNode === null) return null;
    let paramsArr = typeParamsNode.get("params");
    if (paramsArr === null || paramsArr.size() === 0) return null;

    let existing = this.getTemplate(name);
    if (existing !== null) return existing;

    let tpl = new GenericTemplate(name, kind, astJson);
    let c: number = paramsArr.size();
    for (let i: number = 0; i < c; i++) {
      let tp = paramsArr.at(i);
      if (tp !== null) {
        let pNameNode = tp.get("name");
        let pName: string = "";
        if (pNameNode !== null) {
          pName = pNameNode.kindInt() === 3 ? pNameNode.asString() : pNameNode.getString("name");
        }
        if (pName.length === 0) pName = tp.getString("name");
        if (pName.length > 0) tpl.addParam(pName);
      }
    }
    if (tpl.paramCount === 0) return null;
    tpl.next = this.templatesHead;
    this.templatesHead = tpl;
    return tpl;
  }

  getTemplate(name: string): GenericTemplate {
    let curr = this.templatesHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }

  hasInstance(mangledName: string): boolean {
    let curr = this.instancesHead;
    while (curr !== null) {
      if (strEqUtil(curr.mangledName, mangledName)) return true;
      curr = curr.next;
    }
    return false;
  }

  getInstance(mangledName: string): MonoInstance {
    let curr = this.instancesHead;
    while (curr !== null) {
      if (strEqUtil(curr.mangledName, mangledName)) return curr;
      curr = curr.next;
    }
    return null;
  }

  registerInstance(templateName: string, kind: string, mangledName: string, subst: TypeSubstMap): MonoInstance {
    let existing = this.getInstance(mangledName);
    if (existing !== null) return existing;
    let inst = new MonoInstance(mangledName, templateName, kind, subst);
    if (this.instancesHead === null) {
      this.instancesHead = inst;
      this.instancesTail = inst;
    } else {
      this.instancesTail.next = inst;
      this.instancesTail = inst;
    }
    return inst;
  }
}
