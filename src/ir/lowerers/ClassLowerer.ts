// stage1/src/ir/lowerers/ClassLowerer.ts
// Sınıf kalıtım alan birleştirme, vcall router ön-kaydı ve dinamik dispatch üretimi.

import { ClassInfo, ClassRegistry, FunctionSignature } from "../LowererTypes.ts";
import { LowererContext } from "../LowererContext.ts";
import { SSAValue } from "../MLIRBuilder.ts";

export class ClassLowerer {
  ctx: LowererContext;

  constructor(ctx: LowererContext) {
    this.ctx = ctx;
  }

  get registry(): ClassRegistry {
    return this.ctx.classRegistry;
  }

  implementsOrExtendsInterface(ifaceName: string, targetIface: string): boolean {
    let curName: string = ifaceName;
    let guard: number = 0;
    while (curName.length > 0 && guard < 32) {
      if (curName === targetIface) return true;
      let ifaceInfo = this.ctx.classRegistry.get(curName);
      if (ifaceInfo === null || ifaceInfo.superClass.length === 0) break;
      curName = ifaceInfo.superClass;
      guard = guard + 1;
    }
    return false;
  }

  hasMethodInHierarchy(cls: ClassInfo, methodName: string): boolean {
    let curr = cls;
    let guard: number = 0;
    while (curr !== null && guard < 32) {
      if (curr.getMethod(methodName) !== null) return true;
      if (curr.superClass.length === 0) break;
      curr = this.ctx.classRegistry.get(curr.superClass);
      guard = guard + 1;
    }
    return false;
  }

  structurallySatisfiesInterface(subCls: ClassInfo, ifaceCls: ClassInfo): boolean {
    if (subCls === null || ifaceCls === null || subCls.isInterface) return false;
    let hasAnyMember: boolean = false;
    let curIface = ifaceCls;
    let guard: number = 0;
    while (curIface !== null && guard < 32) {
      let m = curIface.methodsHead;
      while (m !== null) {
        if (!m.isConstructor && !m.isStatic) {
          hasAnyMember = true;
          if (!this.hasMethodInHierarchy(subCls, m.name)) return false;
        }
        m = m.next;
      }
      if (curIface.superClass.length === 0) break;
      curIface = this.ctx.classRegistry.get(curIface.superClass);
      guard = guard + 1;
    }
    return hasAnyMember;
  }

  isSubtypeOrImplements(subCls: ClassInfo, baseCls: ClassInfo): boolean {
    if (subCls === null || baseCls === null || subCls.name === baseCls.name) return false;
    if (baseCls.isInterface) {
      let curr = subCls;
      let guard: number = 0;
      while (curr !== null && guard < 32) {
        let im = curr.implementsHead;
        while (im !== null) {
          if (this.implementsOrExtendsInterface(im.val, baseCls.name)) return true;
          im = im.next;
        }
        if (curr.superClass.length === 0) break;
        curr = this.ctx.classRegistry.get(curr.superClass);
        guard = guard + 1;
      }
      // Yapısal alt tipleme (duck typing): implements yazılmamış ama tüm arayüz metotlarını içeren sınıf
      return this.structurallySatisfiesInterface(subCls, baseCls);
    }
    let curr = subCls;
    let guard: number = 0;
    while (curr !== null && curr.superClass.length > 0 && guard < 32) {
      if (curr.superClass === baseCls.name) {
        return true;
      }
      curr = this.ctx.classRegistry.get(curr.superClass);
      guard = guard + 1;
    }
    return false;
  }

  hasOverrideFor(baseCls: ClassInfo, methodName: string): boolean {
    let subCls = this.ctx.classRegistry.head;
    while (subCls !== null) {
      if (!subCls.isInterface && this.isSubtypeOrImplements(subCls, baseCls)) {
        if (subCls.getMethod(methodName) !== null) {
          return true;
        }
      }
      subCls = subCls.next;
    }
    return false;
  }

  // Pass 2 öncesi tüm vcall/interface router adlarını ön-kaydeder (CallLowerer'ın doğru router'a yönlendirmesi için).
  registerVCallRouters(): void {
    let baseCls = this.ctx.classRegistry.head;
    while (baseCls !== null) {
      let m = baseCls.methodsHead;
      while (m !== null) {
        if (!m.isConstructor && !m.isStatic) {
          if (baseCls.isInterface || this.hasOverrideFor(baseCls, m.name)) {
            this.ctx.vcallRouters.add(baseCls.name + "_vcall_" + m.name);
          }
        }
        m = m.next;
      }
      baseCls = baseCls.next;
    }
  }

  emitVCallRouters(): void {
    let builder = this.ctx.builder;
    let baseCls = this.ctx.classRegistry.head;
    while (baseCls !== null) {
      let m = baseCls.methodsHead;
      while (m !== null) {
        if (!m.isConstructor && !m.isStatic) {
          let routerName: string = baseCls.name + "_vcall_" + m.name;
          if (this.ctx.vcallRouters.has(routerName)) {
            let baseSig: FunctionSignature = this.ctx.funcRegistry.get(m.fnName);
            if (baseSig !== null) {
              let retType: string = baseSig.retType;
              let sigStr: string = retType === "none" ? "" : (" -> " + retType);

              let paramDefs: string = "%arg_this: !llvm.ptr";
              let callArgs: string = "%arg_this";
              let callTypes: string = "!llvm.ptr";
              for (let i: number = 1; i < baseSig.paramCount; i++) {
                let pType: string = baseSig.getParam(i);
                paramDefs = paramDefs + ", %arg_" + i + ": " + pType;
                callArgs = callArgs + ", %arg_" + i;
                callTypes = callTypes + ", " + pType;
              }

              builder.beginFunction("func.func @" + routerName + "(" + paramDefs + ")" + sigStr);
              let typeIdSSA = builder.nextSSA();
              builder.emit(typeIdSSA + " = llvm.load %arg_this : !llvm.ptr -> i32");

              let resSlot: SSAValue = null;
              if (retType !== "none") {
                resSlot = builder.allocateStack(retType);
                if (!m.isAbstract && !baseCls.isInterface) {
                  let defVal = builder.nextSSA();
                  builder.emit(defVal + " = func.call @" + m.fnName + "(" + callArgs + ") : (" + callTypes + ") -> " + retType);
                  builder.store(resSlot, new SSAValue(defVal, retType));
                } else {
                  // Soyut / interface metot fallback: başlatılmamış stack okumasını (UB) önlemek için sıfırla
                  let zInit = builder.nextSSA();
                  builder.emit(zInit + " = llvm.mlir.zero : " + retType);
                  builder.store(resSlot, new SSAValue(zInit, retType));
                }
              } else if (!m.isAbstract && !baseCls.isInterface) {
                builder.emit("func.call @" + m.fnName + "(" + callArgs + ") : (" + callTypes + ") -> ()");
              }

              // Alt sınıf / implements yönlendirmeleri
              let subCls = this.ctx.classRegistry.head;
              while (subCls !== null) {
                if (!subCls.isInterface && this.isSubtypeOrImplements(subCls, baseCls)) {
                  let subM = subCls.getMethod(m.name);
                  if (subM !== null && !subM.isAbstract) {
                    let cId = builder.createConstant(subCls.typeId, "i32");
                    let cmp = builder.nextSSA();
                    builder.emit(cmp + " = arith.cmpi eq, " + typeIdSSA + ", " + cId.ssa + " : i32");
                    builder.emit("scf.if " + cmp + " {");
                    if (retType !== "none") {
                      let subVal = builder.nextSSA();
                      builder.emit("  " + subVal + " = func.call @" + subM.fnName + "(" + callArgs + ") : (" + callTypes + ") -> " + retType);
                      builder.emit("  llvm.store " + subVal + ", " + resSlot.ptr + " : " + retType + ", !llvm.ptr");
                    } else {
                      builder.emit("  func.call @" + subM.fnName + "(" + callArgs + ") : (" + callTypes + ") -> ()");
                    }
                    builder.emit("  scf.yield");
                    builder.emit("}");
                  }
                }
                subCls = subCls.next;
              }

              if (retType !== "none") {
                let finalVal = builder.load(resSlot, retType);
                builder.createReturn(finalVal);
              } else {
                builder.createReturn(null);
              }
              builder.endFunction();
            }
          }
        }
        m = m.next;
      }
      baseCls = baseCls.next;
    }
  }
}
