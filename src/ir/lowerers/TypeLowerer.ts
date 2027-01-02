// stage1/src/ir/lowerers/TypeLowerer.ts
// Tip çözümleme, i16/u16/usize, Tagged Union boxing/unboxing ve primitive kontrolleri.

import { ASTNode } from "../../frontend/ASTNode.ts";
import { MLIRBuilder, SSAValue } from "../MLIRBuilder.ts";
import { TypeSubstMap, Monomorphizer } from "../../frontend/Monomorphizer.ts";
import { EnumRegistry } from "../LowererTypes.ts";

export class TypeLowerer {
  activeSubst: TypeSubstMap;
  monomorphizer: Monomorphizer;
  enums: EnumRegistry;

  constructor() {
    this.activeSubst = null;
    this.monomorphizer = null;
    this.enums = null;
  }
  toMLIRType(tsType: string): string {
    if (this.enums !== null) {
      let en = this.enums.get(tsType);
      if (en !== null) {
        return en.isStringEnum() ? "!llvm.ptr" : "i32";
      }
    }
    if (this.monomorphizer !== null) {
      let alias = this.monomorphizer.getTypeAlias(tsType);
      if (alias !== null && alias.mlirType.length > 0) {
        return alias.mlirType;
      }
    }
    if (tsType === "number") return "f64";
    if (tsType === "f64" || tsType === "double") return "f64";
    if (tsType === "f32" || tsType === "float") return "f32";
    if (tsType === "i32" || tsType === "int" || tsType === "u32") return "i32";
    if (tsType === "i64" || tsType === "u64" || tsType === "usize" || tsType === "isize") return "i64";
    if (tsType === "i16" || tsType === "u16") return "i16";
    if (tsType === "u8" || tsType === "byte" || tsType === "i8") return "i8";
    if (tsType === "boolean" || tsType === "bool") return "i1";
    if (tsType === "string") return "!llvm.ptr";
    if (tsType === "pointer" || tsType === "ptr") return "!llvm.ptr";
    if (tsType === "void" || tsType === "never") return "none";
    if (tsType === "any") return "!llvm.ptr";
    if (tsType === "f32x4") return "vector<4xf32>";
    if (tsType === "f64x2") return "vector<2xf64>";
    if (tsType === "i32x4") return "vector<4xi32>";
    if (tsType === "i64x2") return "vector<2xi64>";
    if (tsType === "f64x4") return "vector<4xf64>";
    if (tsType === "f32x8") return "vector<8xf32>";
    if (tsType === "i32x8") return "vector<8xi32>";
    if (tsType === "Channel" || tsType === "Arena" || tsType === "Pool" || tsType === "FixedBuffer" || tsType === "Map" || tsType === "Set") return "!llvm.ptr";
    return "!llvm.ptr";
  }

  resolveType(typeNode: ASTNode): string {
    if (typeNode === null) return "f64";
    if (typeNode.type === "TSTypeAnnotation") {
      if (typeNode.typeAnnotation !== null) {
        return this.resolveType(typeNode.typeAnnotation);
      }
    }
    if (typeNode.type === "TSNumberKeyword") return "f64";
    if (typeNode.type === "TSBooleanKeyword") return "i1";
    if (typeNode.type === "TSStringKeyword") return "!llvm.ptr";
    if (typeNode.type === "TSVoidKeyword") return "none";
    if (typeNode.type === "TSNeverKeyword") return "none";
    if (typeNode.type === "TSArrayType") return "!llvm.ptr";
    if (typeNode.type === "TSAnyKeyword") return "!llvm.ptr";
    if (typeNode.type === "TSNullKeyword" || typeNode.type === "TSUndefinedKeyword") return "!llvm.ptr";
    if (typeNode.type === "TSUnionType") return "!llvm.ptr";
    if (typeNode.type === "TSTypePredicate") return "i1";
    if (typeNode.type === "TSFunctionType") return "!llvm.struct<(!llvm.ptr, !llvm.ptr)>";
    if (typeNode.type === "TSTypeReference") {
      let name: string = typeNode.name;
      if (name.length === 0 && typeNode.typeName !== null) {
        name = typeNode.typeName.name;
      }
      if (this.activeSubst !== null) {
        let sub = this.activeSubst.get(name);
        if (sub !== null) return sub.concreteMlirType;
      }
      if (name === "Untagged") {
        let tParams = typeNode.get("typeParameters");
        if (tParams !== null) {
          let pArr = tParams.get("params");
          if (pArr !== null && pArr.size() > 0) {
            return this.resolveType(pArr.at(0));
          }
        }
      }
      return this.toMLIRType(name);
    }
    return "f64";
  }

  isUnsignedType(typeNode: ASTNode): boolean {
    if (typeNode === null) return false;
    if (typeNode.type === "TSTypeAnnotation" && typeNode.typeAnnotation !== null) {
      return this.isUnsignedType(typeNode.typeAnnotation);
    }
    if (typeNode.type === "TSTypeReference") {
      let name: string = typeNode.name;
      if (name.length === 0 && typeNode.typeName !== null) {
        name = typeNode.typeName.name;
      }
      return name === "u8" || name === "byte" || name === "u16" || name === "u32" || name === "u64" || name === "usize";
    }
    return false;
  }

  isUnionType(typeNode: ASTNode): boolean {
    if (typeNode === null) return false;
    if (typeNode.type === "TSTypeAnnotation" && typeNode.typeAnnotation !== null) {
      return this.isUnionType(typeNode.typeAnnotation);
    }
    if (typeNode.type === "TSTypeReference" && this.monomorphizer !== null) {
      let name: string = typeNode.name;
      if (name.length === 0 && typeNode.typeName !== null) name = typeNode.typeName.name;
      let alias = this.monomorphizer.getTypeAlias(name);
      if (alias !== null && alias.isUnionType) return true;
    }
    return typeNode.type === "TSUnionType";
  }

  isFunctionType(typeNode: ASTNode): boolean {
    if (typeNode === null) return false;
    if (typeNode.type === "TSTypeAnnotation" && typeNode.typeAnnotation !== null) {
      return this.isFunctionType(typeNode.typeAnnotation);
    }
    if (typeNode.type === "TSTypeReference" && this.monomorphizer !== null) {
      let name: string = typeNode.name;
      if (name.length === 0 && typeNode.typeName !== null) name = typeNode.typeName.name;
      let alias = this.monomorphizer.getTypeAlias(name);
      if (alias !== null && alias.isFunctionType) return true;
    }
    return typeNode.type === "TSFunctionType";
  }

  getStructName(typeNode: ASTNode): string {
    if (typeNode === null) return "";
    if (typeNode.type === "TSTypeAnnotation" && typeNode.typeAnnotation !== null) {
      return this.getStructName(typeNode.typeAnnotation);
    }
    if (typeNode.type === "TSTypeReference") {
      let name: string = typeNode.name;
      if (name.length === 0 && typeNode.typeName !== null) {
        name = typeNode.typeName.name;
      }
      if (this.activeSubst !== null) {
        let sub = this.activeSubst.get(name);
        if (sub !== null) return sub.concreteStructName;
      }
      if (this.enums !== null && this.enums.get(name) !== null) {
        return "";
      }
      if (name === "pointer" || name === "ptr" || name === "number" || name === "string" ||
          name === "boolean" || name === "bool" || name === "any" || name === "void" ||
          name === "i32" || name === "i64" || name === "f64" || name === "u8" || name === "i8" ||
          name === "i16" || name === "u16" || name === "usize" || name === "isize" ||
          name === "u32" || name === "u64" || name === "f32" || name === "never") {
        return "";
      }
      return name;
    }
    return "";
  }

  extractResultValueStruct(typeNode: ASTNode): string {
    if (typeNode === null) return "";
    if (typeNode.type === "TSTypeAnnotation" && typeNode.typeAnnotation !== null) {
      return this.extractResultValueStruct(typeNode.typeAnnotation);
    }
    if (typeNode.type === "TSTypeReference") {
      let name: string = typeNode.name;
      if (name.length === 0 && typeNode.typeName !== null) {
        name = typeNode.typeName.name;
      }
      if (name === "Result") {
        let tArgs = typeNode.get("typeArguments");
        if (tArgs === null) tArgs = typeNode.get("typeParameters");
        if (tArgs !== null) {
          let params = tArgs.get("params");
          if (params !== null && params.size() > 0) {
            return this.getStructName(params.at(0));
          }
        }
      }
    }
    return "";
  }

  isArrayType(typeNode: ASTNode): boolean {
    if (typeNode === null) return false;
    if (typeNode.type === "TSTypeAnnotation" && typeNode.typeAnnotation !== null) {
      return this.isArrayType(typeNode.typeAnnotation);
    }
    if (typeNode.type === "TSArrayType") return true;
    if (typeNode.type === "TSTypeReference") {
      let name: string = typeNode.name;
      if (name.length === 0 && typeNode.typeName !== null) {
        name = typeNode.typeName.name;
      }
      if (name === "Array") return true;
    }
    return false;
  }

  isStringType(typeNode: ASTNode): boolean {
    if (typeNode === null) return false;
    if (typeNode.type === "TSTypeAnnotation" && typeNode.typeAnnotation !== null) {
      return this.isStringType(typeNode.typeAnnotation);
    }
    if (typeNode.type === "TSStringKeyword") return true;
    if (typeNode.type === "TSTypeReference") {
      let name: string = typeNode.name;
      if (name.length === 0 && typeNode.typeName !== null) {
        name = typeNode.typeName.name;
      }
      if (this.activeSubst !== null) {
        let sub = this.activeSubst.get(name);
        if (sub !== null) return sub.isString;
      }
      if (this.enums !== null) {
        let en = this.enums.get(name);
        if (en !== null && en.isStringEnum()) return true;
      }
      if (name === "string") return true;
    }
    return false;
  }

  isStringArrayType(typeNode: ASTNode): boolean {
    if (typeNode === null) return false;
    if (typeNode.type === "TSTypeAnnotation" && typeNode.typeAnnotation !== null) {
      return this.isStringArrayType(typeNode.typeAnnotation);
    }
    if (typeNode.type === "TSArrayType") {
      let elem = typeNode.get("elementType");
      if (elem !== null) {
        return this.isStringType(elem);
      }
    }
    if (typeNode.type === "TSTypeReference") {
      let name: string = typeNode.name;
      if (name.length === 0 && typeNode.typeName !== null) {
        name = typeNode.typeName.name;
      }
      if (name === "Array") {
        let params = typeNode.get("typeParameters");
        if (params !== null && params.firstChild !== null) {
          return this.isStringType(params.firstChild);
        }
      }
    }
    return false;
  }

  // Tagged Union kutulama: !llvm.struct<(i32, i64)> (16 bayt heap)
  // tag: 0 = null, 1 = i64/int, 2 = f64, 3 = string, 4 = bool, 5 = ptr
  boxIntoUnion(builder: MLIRBuilder, val: SSAValue): SSAValue {
    let slot = builder.allocateHeap(16);
    let tag: number = 0;
    let payloadSSA: string = "";
    let payloadType: string = "i64";

    if (val === null) {
      tag = 0;
      let z = builder.createConstant(0, "i64");
      payloadSSA = z.ssa;
    } else if (val.isString) {
      tag = 3;
      payloadSSA = val.ssa.length > 0 ? val.ssa : val.ptr;
      payloadType = "!llvm.ptr";
    } else if (val.type === "i1") {
      tag = 4;
      let ext = builder.nextSSA();
      builder.emit(ext + " = arith.extui " + val.ssa + " : i1 to i64");
      payloadSSA = ext;
    } else if (val.type === "i32" || val.type === "i16" || val.type === "i8") {
      tag = 1;
      let ext = builder.nextSSA();
      builder.emit(ext + " = arith.extui " + val.ssa + " : " + val.type + " to i64");
      payloadSSA = ext;
    } else if (val.type === "i64") {
      tag = 1;
      payloadSSA = val.ssa;
    } else if (val.type === "f32") {
      tag = 2;
      let ext = builder.nextSSA();
      builder.emit(ext + " = arith.extf " + val.ssa + " : f32 to f64");
      payloadSSA = ext;
      payloadType = "f64";
    } else if (val.type === "f64") {
      tag = 2;
      payloadSSA = val.ssa;
      payloadType = "f64";
    } else {
      tag = 5;
      payloadSSA = val.ssa.length > 0 ? val.ssa : val.ptr;
      payloadType = "!llvm.ptr";
    }

    let tagConst = builder.createConstant(tag, "i32");
    let tagPtr = builder.nextSSA();
    builder.emit(tagPtr + " = llvm.getelementptr " + slot.ptr + "[0, 0] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i32, i64)>");
    builder.store(new SSAValue(tagPtr, "!llvm.ptr"), tagConst);

    let payPtr = builder.nextSSA();
    builder.emit(payPtr + " = llvm.getelementptr " + slot.ptr + "[0, 1] : (!llvm.ptr) -> !llvm.ptr, !llvm.struct<(i32, i64)>");
    builder.store(new SSAValue(payPtr, "!llvm.ptr"), new SSAValue(payloadSSA, payloadType));

    slot.isUnion = true;
    return slot;
  }
}
