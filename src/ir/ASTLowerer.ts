// stage1/src/ir/ASTLowerer.ts
// Çoklu modül lowering koordinatörü: entry-block alloca hoisting, kalıtım birleştirme,
// vcallRouters ön-kaydı, getter/abstract/enum/packed ve platforma duyarlı @main.

import { MLIRBuilder, SSAValue } from "./MLIRBuilder.ts";
import { ModuleInfo } from "../frontend/ModuleResolver.ts";
import { ASTNode, ASTDoc } from "../frontend/ASTNode.ts";
import { LowererContext } from "./LowererContext.ts";
import { StatementLowerer } from "./lowerers/StatementLowerer.ts";
import { ExpressionLowerer } from "./lowerers/ExpressionLowerer.ts";
import { CallLowerer } from "./lowerers/CallLowerer.ts";
import { ClassLowerer } from "./lowerers/ClassLowerer.ts";
import { SimdLowerer } from "./lowerers/SimdLowerer.ts";
import { MemoryLowerer } from "./lowerers/MemoryLowerer.ts";
import { NapiLowerer } from "./lowerers/NapiLowerer.ts";
import { TypeSubstMap, sanitizeTypeKey } from "../frontend/Monomorphizer.ts";
import { PendingLambdaNode, LiftedLambda } from "../frontend/LambdaLifter.ts";

function getNodeFirstChild(n: ASTNode): ASTNode {
  if (n === null) return null;
  if (n.firstChild !== null) return n.firstChild;
  if (n.body !== null && n.body.firstChild !== null) return n.body.firstChild;
  return null;
}

function getClassBodyElements(classNode: ASTNode): ASTNode {
  if (classNode === null || classNode.body === null) return null;
  if (classNode.body.firstChild !== null) return classNode.body.firstChild;
  if (classNode.body.body !== null && classNode.body.body.firstChild !== null) return classNode.body.body.firstChild;
  return null;
}

function getParamName(p: ASTNode): string {
  if (p === null) return "";
  if (p.name.length > 0) return p.name;
  if (p.id !== null && p.id.name.length > 0) return p.id.name;
  if (p.argument !== null) {
    if (p.argument.name.length > 0) return p.argument.name;
    if (p.argument.id !== null && p.argument.id.name.length > 0) return p.argument.id.name;
  }
  return "";
}

function getParamTypeNode(p: ASTNode): ASTNode {
  if (p === null) return null;
  if (p.typeAnnotation !== null) return p.typeAnnotation;
  if (p.argument !== null && p.argument.typeAnnotation !== null) return p.argument.typeAnnotation;
  return null;
}

function hasNoEntryDecorator(mod: ModuleInfo, targetName: string): boolean {
  if (mod === null || mod.decorators === null) return false;
  if (mod.decorators.hasDecorator(targetName, "noentry")) return true;
  if (mod.decorators.hasDecorator(targetName, "standalone")) return true;
  if (mod.decorators.getDecoratorArg(targetName, "entry") === "false") return true;
  return false;
}

function isDirectMainCallStatement(node: ASTNode): boolean {
  if (node === null || node.type !== "ExpressionStatement") return false;
  let expr = node.expression !== null ? node.expression : node.firstChild;
  if (expr === null || expr.type !== "CallExpression") return false;
  if (expr.callee === null || expr.callee.type !== "Identifier") return false;
  return expr.callee.name === "main";
}

function getEffectiveFnName(fullName: string, isEntryMain: boolean): string {
  if (fullName === "main") {
    return isEntryMain ? "user_main_entry" : "rts_fn_main";
  }
  return fullName;
}

function evalConstEnumExpr(node: ASTNode): i64 {
  if (node === null) return 0;
  if (node.isLiteralNumber) return node.numVal as i64;
  if (node.type === "UnaryExpression") {
    let v: i64 = evalConstEnumExpr(node.argument);
    if (node.operator === "-") return 0 - v;
    if (node.operator === "~") return ~v;
    return v;
  }
  if (node.type === "BinaryExpression") {
    let l: i64 = evalConstEnumExpr(node.left);
    let r: i64 = evalConstEnumExpr(node.right);
    let op: string = node.operator;
    if (op === "<<") return l << r;
    if (op === ">>") return l >> r;
    if (op === "|") return l | r;
    if (op === "&") return l & r;
    if (op === "^") return l ^ r;
    if (op === "+") return l + r;
    if (op === "-") return l - r;
    if (op === "*") return l * r;
    if (op === "/" && r !== 0) return l / r;
  }
  return 0;
}

class OpenDocNode {
  doc: ASTDoc;
  next: OpenDocNode;

  constructor(doc: ASTDoc) {
    this.doc = doc;
    this.next = null;
  }
}

export class ASTLowering extends LowererContext {
  statementLowerer: StatementLowerer;
  expressionLowerer: ExpressionLowerer;
  callLowerer: CallLowerer;
  classLowerer: ClassLowerer;
  simdLowerer: SimdLowerer;
  memoryLowerer: MemoryLowerer;
  napiLowerer: NapiLowerer;
  hasUserMain: boolean;
  userMainTakesArgs: boolean;
  userMainRetType: string;
  openDocsHead: OpenDocNode;

  constructor(builder: MLIRBuilder) {
    super(builder);
    this.typeLowerer.monomorphizer = this.monomorphizer;
    this.typeLowerer.enums = this.enums;
    this.statementLowerer = new StatementLowerer(this);
    this.expressionLowerer = new ExpressionLowerer(this);
    this.callLowerer = new CallLowerer(this);
    this.classLowerer = new ClassLowerer(this);
    this.simdLowerer = new SimdLowerer(this);
    this.memoryLowerer = new MemoryLowerer(this);
    this.napiLowerer = new NapiLowerer(this);
    this.hasUserMain = false;
    this.userMainTakesArgs = false;
    this.userMainRetType = "i32";
    this.openDocsHead = null;
  }

  trackDoc(doc: ASTDoc): void {
    let n = new OpenDocNode(doc);
    n.next = this.openDocsHead;
    this.openDocsHead = n;
  }

  disposeTrackedDocs(): void {
    let curr = this.openDocsHead;
    while (curr !== null) {
      if (curr.doc !== null) curr.doc.dispose();
      curr = curr.next;
    }
    this.openDocsHead = null;
  }

  lowerExpression(expr: ASTNode): SSAValue {
    return this.expressionLowerer.lowerExpression(expr);
  }

  lowerObjectExpression(expr: ASTNode, targetStructName: string): SSAValue {
    return this.expressionLowerer.lowerObjectExpression(expr, targetStructName);
  }

  lowerCallExpression(expr: ASTNode): SSAValue {
    return this.callLowerer.lowerCallExpression(expr);
  }

  lowerNew(expr: ASTNode, className: string): SSAValue {
    return this.memoryLowerer.lowerNew(expr, className);
  }

  tryLowerSIMDCall(expr: ASTNode): SSAValue {
    return this.simdLowerer.tryLowerSIMDCall(expr);
  }

  ensureMonoFunction(fnName: string, typeArgsNode: ASTNode): string {
    let tpl = this.monomorphizer.getTemplate(fnName);
    if (tpl === null) return fnName;
    let subst = new TypeSubstMap();
    let mangled: string = fnName;
    let paramsArr = typeArgsNode !== null ? typeArgsNode.get("params") : null;
    for (let i: number = 0; i < tpl.paramCount; i++) {
      let tpName: string = tpl.getParam(i);
      let argNode: ASTNode = (paramsArr !== null && i < paramsArr.size()) ? paramsArr.at(i) : null;
      let cMlir: string = argNode !== null ? this.typeLowerer.resolveType(argNode) : "f64";
      let cStruct: string = argNode !== null ? this.typeLowerer.getStructName(argNode) : "";
      let cStr: boolean = argNode !== null ? this.typeLowerer.isStringType(argNode) : false;
      let cArr: boolean = argNode !== null ? this.typeLowerer.isArrayType(argNode) : false;
      subst.add(tpName, cMlir, cStruct, cStr, cArr);
      mangled = mangled + "_" + (cStr ? "string" : sanitizeTypeKey(cMlir));
    }
    if (!this.monomorphizer.hasInstance(mangled)) {
      this.monomorphizer.registerInstance(fnName, "function", mangled, subst);
      let doc = new ASTDoc(tpl.astJson);
      if (doc.root !== null) {
        let prog = doc.root.get("program");
        if (prog !== null) {
          let decl = this.findDeclByName(prog, fnName);
          if (decl !== null) {
            let prevSubst = this.typeLowerer.activeSubst;
            this.typeLowerer.activeSubst = subst;
            let retType: string = this.typeLowerer.resolveType(decl.returnType);
            let retStruct: string = this.typeLowerer.getStructName(decl.returnType);
            let sig = this.funcRegistry.register(mangled, retType, retStruct);
            if (sig !== null) {
              sig.isRetString = this.typeLowerer.isStringType(decl.returnType);
              let p = decl.firstChild;
              while (p !== null) {
                sig.addParam(this.typeLowerer.resolveType(getParamTypeNode(p)));
                p = p.next;
              }
            }
            this.typeLowerer.activeSubst = prevSubst;
          }
        }
        doc.dispose();
      }
    }
    return mangled;
  }

  ensureMonoClass(className: string, typeArgsNode: ASTNode): string {
    let tpl = this.monomorphizer.getTemplate(className);
    if (tpl === null) return className;
    let subst = new TypeSubstMap();
    let mangled: string = className;
    let paramsArr = typeArgsNode !== null ? typeArgsNode.get("params") : null;
    for (let i: number = 0; i < tpl.paramCount; i++) {
      let tpName: string = tpl.getParam(i);
      let argNode: ASTNode = (paramsArr !== null && i < paramsArr.size()) ? paramsArr.at(i) : null;
      let cMlir: string = argNode !== null ? this.typeLowerer.resolveType(argNode) : "f64";
      let cStruct: string = argNode !== null ? this.typeLowerer.getStructName(argNode) : "";
      let cStr: boolean = argNode !== null ? this.typeLowerer.isStringType(argNode) : false;
      let cArr: boolean = argNode !== null ? this.typeLowerer.isArrayType(argNode) : false;
      subst.add(tpName, cMlir, cStruct, cStr, cArr);
      mangled = mangled + "_" + (cStr ? "string" : sanitizeTypeKey(cMlir));
    }
    if (!this.monomorphizer.hasInstance(mangled)) {
      this.monomorphizer.registerInstance(className, tpl.kind, mangled, subst);
      let doc = new ASTDoc(tpl.astJson);
      if (doc.root !== null) {
        let prog = doc.root.get("program");
        if (prog !== null) {
          let decl = this.findDeclByName(prog, className);
          if (decl !== null) {
            let prevSubst = this.typeLowerer.activeSubst;
            this.typeLowerer.activeSubst = subst;
            let clsInfo = this.classRegistry.register(mangled);
            if (decl.type === "TSInterfaceDeclaration") {
              clsInfo.isInterface = true;
              let bodyObj = decl.body;
              let members = bodyObj !== null ? bodyObj.get("body") : null;
              if (members !== null) {
                let mc: number = members.size();
                for (let mi: number = 0; mi < mc; mi++) {
                  let mem = members.at(mi);
                  if (mem === null) continue;
                  if (mem.getString("type") === "TSPropertySignature") {
                    let k = mem.get("key");
                    let fn: string = k !== null ? k.getString("name") : "";
                    let ta = mem.get("typeAnnotation");
                    if (fn.length > 0) {
                      clsInfo.addField(fn, this.typeLowerer.resolveType(ta), this.typeLowerer.getStructName(ta), this.typeLowerer.isStringType(ta), this.typeLowerer.isArrayType(ta), this.typeLowerer.isUnionType(ta));
                    }
                  }
                }
              }
            } else {
              let elem = getClassBodyElements(decl);
              while (elem !== null) {
                if (elem.type === "PropertyDefinition" && !elem.isStatic) {
                  let pName = elem.key !== null ? elem.key.name : elem.name;
                  let pType = this.typeLowerer.resolveType(elem.typeAnnotation);
                  let pStruct = this.typeLowerer.getStructName(elem.typeAnnotation);
                  clsInfo.addField(pName, pType, pStruct, this.typeLowerer.isStringType(elem.typeAnnotation), this.typeLowerer.isArrayType(elem.typeAnnotation), this.typeLowerer.isUnionType(elem.typeAnnotation));
                } else if (elem.type === "MethodDefinition") {
                  let isCtor: boolean = elem.kind === "constructor";
                  let mName = elem.key !== null ? elem.key.name : elem.name;
                  let fullFn = isCtor ? (mangled + "_constructor") : (mangled + "_" + mName);
                  let fnExpr = elem.valNode;
                  let rType = isCtor ? "none" : this.typeLowerer.resolveType(fnExpr !== null ? fnExpr.returnType : null);
                  let rStruct = isCtor ? "" : this.typeLowerer.getStructName(fnExpr !== null ? fnExpr.returnType : null);
                  let sig = this.funcRegistry.register(fullFn, rType, rStruct);
                  if (sig !== null) {
                    sig.isRetString = !isCtor && this.typeLowerer.isStringType(fnExpr !== null ? fnExpr.returnType : null);
                    sig.addParam("!llvm.ptr");
                    if (fnExpr !== null) {
                      let p = fnExpr.firstChild;
                      while (p !== null) {
                        sig.addParam(this.typeLowerer.resolveType(getParamTypeNode(p)));
                        p = p.next;
                      }
                    }
                  }
                  clsInfo.addMethod(mName, fullFn, isCtor, elem.isStatic, false, elem.kind === "get");
                }
                elem = elem.next;
              }
            }
            clsInfo.buildMlirType();
            this.typeLowerer.activeSubst = prevSubst;
          }
        }
        doc.dispose();
      }
    }
    return mangled;
  }

  findDeclByName(program: ASTNode, targetName: string): ASTNode {
    let n = getNodeFirstChild(program);
    while (n !== null) {
      let d = n;
      if (n.type === "ExportNamedDeclaration" || n.type === "ExportDefaultDeclaration") {
        if (n.declaration !== null) d = n.declaration;
      }
      if (d.id !== null && d.id.name === targetName) {
        if (d.type === "FunctionDeclaration" || d.type === "ClassDeclaration" || d.type === "TSInterfaceDeclaration") {
          return d;
        }
      }
      n = n.next;
    }
    return null;
  }

  emitMonomorphizedInstances(): void {
    let inst = this.monomorphizer.instancesHead;
    while (inst !== null) {
      if (!inst.isEmitted && inst.kind !== "interface") {
        inst.isEmitted = true;
        let tpl = this.monomorphizer.getTemplate(inst.templateName);
        if (tpl !== null) {
          let doc = new ASTDoc(tpl.astJson);
          if (doc.root !== null) {
            let prog = doc.root.get("program");
            if (prog !== null) {
              let decl = this.findDeclByName(prog, inst.templateName);
              if (decl !== null) {
                let prevSubst = this.typeLowerer.activeSubst;
                this.typeLowerer.activeSubst = inst.subst;
                if (inst.kind === "function" && decl.body !== null) {
                  let retType = this.typeLowerer.resolveType(decl.returnType);
                  this.currentFunctionRetType = retType;
                  let paramDefs: string = "";
                  let p = decl.firstChild;
                  let pi: number = 0;
                  while (p !== null) {
                    let pName = getParamName(p);
                    let pType = this.typeLowerer.resolveType(getParamTypeNode(p));
                    if (pi > 0) paramDefs = paramDefs + ", ";
                    paramDefs = paramDefs + "%arg_" + pName + ": " + pType;
                    pi = pi + 1;
                    p = p.next;
                  }
                  let hdr: string = "func.func @" + inst.mangledName + "(" + paramDefs + ")";
                  if (retType !== "none") hdr = hdr + " -> " + retType;
                  this.builder.beginFunction(hdr);
                  this.symbolTable.clear();
                  this.scopeTop = null;
                  this.enterScope();
                  p = decl.firstChild;
                  while (p !== null) {
                    let pName = getParamName(p);
                    let pAnnot = getParamTypeNode(p);
                    let pType = this.typeLowerer.resolveType(pAnnot);
                    let pStruct = this.typeLowerer.getStructName(pAnnot);
                    let pIsStr = this.typeLowerer.isStringType(pAnnot);
                    let pIsArr = this.typeLowerer.isArrayType(pAnnot);
                    let slot = this.builder.allocateStack(pType);
                    this.symbolTable.set(pName, slot.ptr, pType, pStruct, pIsArr, pIsStr, false, false, false, false, false, false, false);
                    this.builder.store(slot, new SSAValue("%arg_" + pName, pType));
                    p = p.next;
                  }
                  this.statementLowerer.lowerStatement(decl.body);
                  if (!this.builder.hasTerminated) {
                    this.exitScope();
                    if (retType === "none") this.builder.createReturn(null);
                    else this.builder.createReturn(this.builder.createConstant(0, retType));
                  }
                  this.builder.endFunction();
                } else if (inst.kind === "class") {
                  this.currentClassName = inst.mangledName;
                  let elem = getClassBodyElements(decl);
                  while (elem !== null) {
                    if (elem.type === "MethodDefinition") {
                      let isCtor: boolean = elem.kind === "constructor";
                      let mName = elem.key !== null ? elem.key.name : elem.name;
                      let fullFn = isCtor ? (inst.mangledName + "_constructor") : (inst.mangledName + "_" + mName);
                      let fnExpr = elem.valNode;
                      if (fnExpr !== null && fnExpr.body !== null) {
                        let rType = isCtor ? "none" : this.typeLowerer.resolveType(fnExpr.returnType);
                        this.currentFunctionRetType = rType;
                        let paramDefs: string = "%arg_this: !llvm.ptr";
                        let p = fnExpr.firstChild;
                        while (p !== null) {
                          let pName = getParamName(p);
                          let pType = this.typeLowerer.resolveType(getParamTypeNode(p));
                          paramDefs = paramDefs + ", %arg_" + pName + ": " + pType;
                          p = p.next;
                        }
                        let hdr: string = "func.func @" + fullFn + "(" + paramDefs + ")";
                        if (rType !== "none") hdr = hdr + " -> " + rType;
                        this.builder.beginFunction(hdr);
                        this.symbolTable.clear();
                        this.scopeTop = null;
                        this.enterScope();
                        let thisSlot = this.builder.allocateStack("!llvm.ptr");
                        this.symbolTable.set("this", thisSlot.ptr, "!llvm.ptr", inst.mangledName, false, false, false, false, false, false, false, false, false);
                        this.builder.store(thisSlot, new SSAValue("%arg_this", "!llvm.ptr"));
                        p = fnExpr.firstChild;
                        while (p !== null) {
                          let pName = getParamName(p);
                          let pAnnot = getParamTypeNode(p);
                          let pType = this.typeLowerer.resolveType(pAnnot);
                          let pStruct = this.typeLowerer.getStructName(pAnnot);
                          let pIsStr = this.typeLowerer.isStringType(pAnnot);
                          let pIsArr = this.typeLowerer.isArrayType(pAnnot);
                          let slot = this.builder.allocateStack(pType);
                          this.symbolTable.set(pName, slot.ptr, pType, pStruct, pIsArr, pIsStr, false, false, false, false, false, false, false);
                          this.builder.store(slot, new SSAValue("%arg_" + pName, pType));
                          p = p.next;
                        }
                        this.statementLowerer.lowerStatement(fnExpr.body);
                        if (!this.builder.hasTerminated) {
                          this.exitScope();
                          if (rType === "none") this.builder.createReturn(null);
                          else this.builder.createReturn(this.builder.createConstant(0, rType));
                        }
                        this.builder.endFunction();
                      }
                    }
                    elem = elem.next;
                  }
                  this.currentClassName = "";
                }
                this.typeLowerer.activeSubst = prevSubst;
              }
            }
            doc.dispose();
          }
        }
      }
      inst = inst.next;
    }
  }

  emitLiftedLambdas(): void {
    let emittedAny: boolean = true;
    while (emittedAny) {
      emittedAny = false;
      let pn = this.lambdaLifter.pendingNodeHead;
      while (pn !== null) {
        let lam = pn.lambda;
        if (!lam.isEmitted && !lam.isThunk) {
          lam.isEmitted = true;
          emittedAny = true;
          let fnNode = pn.node;
          let retType: string = lam.retType.length > 0 ? lam.retType : "f64";
          this.currentFunctionRetType = retType;

          let paramDefs: string = "%arg_env: !llvm.ptr";
          let p = fnNode.firstChild;
          while (p !== null) {
            let pName = getParamName(p);
            let pType = getParamTypeNode(p) !== null ? this.typeLowerer.resolveType(getParamTypeNode(p)) : "f64";
            paramDefs = paramDefs + ", %arg_" + pName + ": " + pType;
            p = p.next;
          }
          let hdr: string = "func.func @" + lam.fnName + "(" + paramDefs + ")";
          if (retType !== "none") hdr = hdr + " -> " + retType;

          this.builder.beginFunction(hdr);
          this.symbolTable.clear();
          this.scopeTop = null;
          this.enterScope();

          if (lam.captureCount > 0) {
            let cv = lam.capturesHead;
            while (cv !== null) {
              let fPtr = this.builder.nextSSA();
              let cIdx: i64 = cv.index as i64;
              this.builder.emit(fPtr + " = llvm.getelementptr %arg_env[0, " + cIdx + "] : (!llvm.ptr) -> !llvm.ptr, " + lam.envStructType);
              let loaded = this.builder.load(new SSAValue(fPtr, "!llvm.ptr"), cv.type);
              let slot = this.builder.allocateStack(cv.type);
              this.symbolTable.set(cv.name, slot.ptr, cv.type, cv.structName, cv.isArray, cv.isString, false, false, false, false, cv.isUnion, false, false);
              this.builder.store(slot, loaded);
              cv = cv.next;
            }
          }

          p = fnNode.firstChild;
          while (p !== null) {
            let pName = getParamName(p);
            let pAnnot = getParamTypeNode(p);
            let pType = pAnnot !== null ? this.typeLowerer.resolveType(pAnnot) : "f64";
            let pStruct = pAnnot !== null ? this.typeLowerer.getStructName(pAnnot) : "";
            let pIsStr = pAnnot !== null ? this.typeLowerer.isStringType(pAnnot) : false;
            let pIsArr = pAnnot !== null ? this.typeLowerer.isArrayType(pAnnot) : false;
            let slot = this.builder.allocateStack(pType);
            this.symbolTable.set(pName, slot.ptr, pType, pStruct, pIsArr, pIsStr, false, false, false, false, false, false, false);
            this.builder.store(slot, new SSAValue("%arg_" + pName, pType));
            p = p.next;
          }

          let bodyNode = fnNode.body;
          if (bodyNode !== null) {
            if (bodyNode.type === "BlockStatement") {
              this.statementLowerer.lowerStatement(bodyNode);
            } else {
              let exprVal = this.expressionLowerer.lowerExpression(bodyNode);
              if (retType === "none") {
                this.builder.createReturn(null);
              } else {
                let coerced = this.builder.coerceType(exprVal, retType);
                this.builder.createReturn(coerced);
              }
            }
          }

          if (!this.builder.hasTerminated) {
            this.exitScope();
            if (retType === "none") this.builder.createReturn(null);
            else this.builder.createReturn(this.builder.createConstant(0, retType));
          }
          this.builder.endFunction();
        }
        pn = pn.next;
      }
    }

    let lam = this.lambdaLifter.head;
    while (lam !== null) {
      if (lam.isThunk && !lam.isEmitted) {
        lam.isEmitted = true;
        let sig = this.funcRegistry.get(lam.thunkTarget);
        if (sig !== null) {
          let paramDefs: string = "%arg_env: !llvm.ptr";
          let callArgs: string = "";
          let callTypes: string = "";
          for (let i: number = 0; i < sig.paramCount; i++) {
            let pt = sig.getParam(i);
            paramDefs = paramDefs + ", %arg_" + i + ": " + pt;
            if (i > 0) {
              callArgs = callArgs + ", ";
              callTypes = callTypes + ", ";
            }
            callArgs = callArgs + "%arg_" + i;
            callTypes = callTypes + pt;
          }
          let hdr: string = "func.func @" + lam.fnName + "(" + paramDefs + ")";
          if (sig.retType !== "none") hdr = hdr + " -> " + sig.retType;
          this.builder.beginFunction(hdr);
          if (sig.retType === "none") {
            this.builder.emit("func.call @" + lam.thunkTarget + "(" + callArgs + ") : (" + callTypes + ") -> ()");
            this.builder.createReturn(null);
          } else {
            let rSSA = this.builder.nextSSA();
            this.builder.emit(rSSA + " = func.call @" + lam.thunkTarget + "(" + callArgs + ") : (" + callTypes + ") -> " + sig.retType);
            this.builder.createReturn(new SSAValue(rSSA, sig.retType));
          }
          this.builder.endFunction();
        }
      }
      lam = lam.next;
    }
  }

  emitSpawnRunners(): void {
    let info = this.firstSpawnRunner;
    while (info !== null) {
      this.builder.beginFunction("func.func @" + info.runnerName + "(%arg_raw: !llvm.ptr) -> !llvm.ptr");
      let sig = this.funcRegistry.get(info.targetFnName);
      let targetRet: string = (sig !== null && sig.retType.length > 0) ? sig.retType : "none";
      if (targetRet === "none") {
        if (info.hasArg) {
          this.builder.emit("func.call @" + info.targetFnName + "(%arg_raw) : (!llvm.ptr) -> ()");
        } else {
          this.builder.emit("func.call @" + info.targetFnName + "() : () -> ()");
        }
      } else {
        let callRes = this.builder.nextSSA();
        if (info.hasArg) {
          this.builder.emit(callRes + " = func.call @" + info.targetFnName + "(%arg_raw) : (!llvm.ptr) -> " + targetRet);
        } else {
          this.builder.emit(callRes + " = func.call @" + info.targetFnName + "() : () -> " + targetRet);
        }
      }
      let nullRet = this.builder.nextSSA();
      this.builder.emit(nullRet + " = llvm.mlir.zero : !llvm.ptr");
      this.builder.createReturn(new SSAValue(nullRet, "!llvm.ptr"));
      this.builder.endFunction();
      info = info.next;
    }
  }

  pass1Statement(declNode: ASTNode, currMod: ModuleInfo): void {
    if (declNode === null) return;

    if (declNode.type === "TSModuleDeclaration") {
      let nsName = declNode.id !== null ? declNode.id.name : "";
      let prevPrefix = this.currentNamespacePrefix;
      this.currentNamespacePrefix = prevPrefix.length > 0 ? (prevPrefix + "_" + nsName) : nsName;
      let bodyNode = declNode.body;
      let child = bodyNode !== null ? bodyNode.firstChild : null;
      while (child !== null) {
        let innerDecl = child;
        if (child.type === "ExportNamedDeclaration" || child.type === "ExportDefaultDeclaration") {
          if (child.declaration !== null) innerDecl = child.declaration;
        }
        this.pass1Statement(innerDecl, currMod);
        child = child.next;
      }
      this.currentNamespacePrefix = prevPrefix;
      return;
    }

    if (declNode.type === "TSTypeAliasDeclaration") {
      let aliasName: string = declNode.id !== null ? declNode.id.name : "";
      let ta = declNode.typeAnnotation;
      if (aliasName.length > 0 && ta !== null) {
        if (ta.type === "TSFunctionType") {
          this.monomorphizer.registerTypeAlias(aliasName, "!llvm.struct<(!llvm.ptr, !llvm.ptr)>", true, false, false, false);
        } else if (ta.type === "TSUnionType") {
          this.monomorphizer.registerTypeAlias(aliasName, "!llvm.ptr", false, true, false, false);
        } else if (ta.type === "TSIntersectionType") {
          this.monomorphizer.registerTypeAlias(aliasName, "!llvm.ptr", false, false, false, true);
          let intInfo = this.classRegistry.register(aliasName);
          intInfo.isInterface = true;
          let typesArr = ta.get("types");
          if (typesArr !== null) {
            let tc: number = typesArr.size();
            for (let ti: number = 0; ti < tc; ti++) {
              let tItem = typesArr.at(ti);
              if (tItem !== null && tItem.type === "TSTypeReference") {
                let refName: string = tItem.name;
                if (refName.length === 0 && tItem.typeName !== null) refName = tItem.typeName.name;
                let refCls = this.classRegistry.get(refName);
                if (refCls !== null) {
                  let rf = refCls.fieldsHead;
                  while (rf !== null) {
                    intInfo.addField(rf.name, rf.type, rf.structName, rf.isString, rf.isArray, rf.isUnion);
                    rf = rf.next;
                  }
                }
              }
            }
          }
          intInfo.buildMlirType();
        } else {
          let rMlir: string = this.typeLowerer.resolveType(ta);
          let rStr: boolean = this.typeLowerer.isStringType(ta);
          this.monomorphizer.registerTypeAlias(aliasName, rMlir, false, false, rStr, false);
        }
      }
      return;
    }

    if (declNode.type === "TSEnumDeclaration") {
      let enumName: string = declNode.id !== null ? declNode.id.name : "";
      if (enumName.length > 0) {
        let info = this.enums.register(enumName);
        let members = declNode.get("members");
        if (members === null && declNode.body !== null) members = declNode.body.get("members");
        if (members !== null) {
          let mCount: number = members.size();
          let nextVal: i64 = 0;
          for (let i: number = 0; i < mCount; i++) {
            let mem = members.at(i);
            if (mem === null) continue;
            let mName: string = mem.id !== null ? mem.id.name : "";
            let initNode = mem.get("initializer");
            if (initNode !== null && initNode.isLiteralString) {
              if (mName.length > 0) info.addMember(mName, 0, initNode.strVal, true);
              continue;
            }
            if (initNode !== null) {
              nextVal = evalConstEnumExpr(initNode);
            }
            if (mName.length > 0) {
              info.addMember(mName, nextVal, "", false);
              nextVal = nextVal + 1;
            }
          }
        }
      }
      return;
    }

    if (declNode.type === "FunctionDeclaration" || declNode.type === "TSDeclareFunction") {
      let baseName = declNode.id !== null ? declNode.id.name : "";
      let fullName = this.currentNamespacePrefix.length > 0 ? (this.currentNamespacePrefix + "_" + baseName) : baseName;
      if (this.monomorphizer.registerTemplate(fullName, "function", currMod.astJson, declNode) !== null) {
        return;
      }
      let isEntryMain: boolean = currMod.isEntry && fullName === "main" && !hasNoEntryDecorator(currMod, "main");
      if (isEntryMain) {
        this.hasUserMain = true;
        this.userMainRetType = this.typeLowerer.resolveType(declNode.returnType);
        if (declNode.childCount > 0) this.userMainTakesArgs = true;
      }
      let effectiveName: string = getEffectiveFnName(fullName, isEntryMain);
      let retType = this.typeLowerer.resolveType(declNode.returnType);
      let retStruct = this.typeLowerer.getStructName(declNode.returnType);
      let sig = this.funcRegistry.register(effectiveName, retType, retStruct);
      if (sig !== null) {
        sig.resultValueStruct = this.typeLowerer.extractResultValueStruct(declNode.returnType);
        sig.isRetString = this.typeLowerer.isStringType(declNode.returnType);
        sig.isRetUnion = this.typeLowerer.isUnionType(declNode.returnType);
        let rtInner = declNode.returnType;
        if (rtInner !== null && rtInner.type === "TSTypeAnnotation") rtInner = rtInner.typeAnnotation;
        if (rtInner !== null && rtInner.type === "TSTypePredicate") {
          let predType = rtInner.get("typeAnnotation");
          let predCls = this.typeLowerer.getStructName(predType);
          if (predCls.length > 0) sig.predicateTargetClass = predCls;
        }
      }

      let p = declNode.firstChild;
      while (p !== null) {
        let pType: string = "";
        if (p.type === "RestElement") {
          if (sig !== null) {
            sig.hasRest = true;
            if (this.typeLowerer.isStringArrayType(getParamTypeNode(p))) {
              sig.hasStringRest = true;
            }
          }
          pType = "!llvm.ptr";
        } else {
          pType = this.typeLowerer.resolveType(getParamTypeNode(p));
        }
        if (sig !== null) sig.addParam(pType);
        p = p.next;
      }
      return;
    }

    if (declNode.type === "TSInterfaceDeclaration") {
      let baseIfaceName = declNode.id !== null ? declNode.id.name : "";
      let fullIfaceName = this.currentNamespacePrefix.length > 0 ? (this.currentNamespacePrefix + "_" + baseIfaceName) : baseIfaceName;
      if (fullIfaceName.length === 0) return;
      if (this.monomorphizer.registerTemplate(fullIfaceName, "interface", currMod.astJson, declNode) !== null) {
        return;
      }
      let ifaceInfo = this.classRegistry.register(fullIfaceName);
      ifaceInfo.isInterface = true;
      let extArr = declNode.get("extends");
      if (extArr !== null && extArr.size() > 0) {
        let firstExt = extArr.at(0);
        if (firstExt !== null) {
          let extExpr = firstExt.get("expression");
          let extName: string = extExpr !== null ? extExpr.getString("name") : firstExt.getString("name");
          if (extName.length > 0) {
            ifaceInfo.superClass = extName;
          }
        }
      }
      let bodyObj = declNode.body;
      let members = bodyObj !== null ? bodyObj.get("body") : null;
      if (members !== null) {
        let mCount: number = members.size();
        for (let i: number = 0; i < mCount; i++) {
          let mem = members.at(i);
          if (mem === null) continue;
          let mt: string = mem.getString("type");
          let keyNode = mem.get("key");
          let memName: string = keyNode !== null ? keyNode.getString("name") : "";
          if (memName.length === 0) continue;
          if (mt === "TSMethodSignature") {
            let fnName: string = fullIfaceName + "_" + memName;
            let retNode = mem.get("returnType");
            let retType: string = this.typeLowerer.resolveType(retNode);
            let retStruct: string = this.typeLowerer.getStructName(retNode);
            let sig = this.funcRegistry.register(fnName, retType, retStruct);
            if (sig !== null) {
              sig.isAbstract = true;
              sig.isRetString = this.typeLowerer.isStringType(retNode);
              sig.isRetUnion = this.typeLowerer.isUnionType(retNode);
              sig.addParam("!llvm.ptr"); // %arg_this
              let params = mem.get("params");
              if (params !== null) {
                let pc: number = params.size();
                for (let pi: number = 0; pi < pc; pi++) {
                  let pn = params.at(pi);
                  if (pn !== null) {
                    if (pn.getString("type") === "RestElement") {
                      sig.hasRest = true;
                      if (this.typeLowerer.isStringArrayType(getParamTypeNode(pn))) sig.hasStringRest = true;
                      sig.addParam("!llvm.ptr");
                    } else {
                      sig.addParam(this.typeLowerer.resolveType(getParamTypeNode(pn)));
                    }
                  }
                }
              }
            }
            ifaceInfo.addMethod(memName, fnName, false, false, true, false);
          } else if (mt === "TSPropertySignature") {
            let tAnnot = mem.get("typeAnnotation");
            let fType: string = this.typeLowerer.resolveType(tAnnot);
            let fStruct: string = this.typeLowerer.getStructName(tAnnot);
            let isStr: boolean = this.typeLowerer.isStringType(tAnnot) || this.typeLowerer.isStringArrayType(tAnnot);
            let isArr: boolean = this.typeLowerer.isArrayType(tAnnot);
            let isUni: boolean = this.typeLowerer.isUnionType(tAnnot);
            ifaceInfo.addField(memName, fType, fStruct, isStr, isArr, isUni);
          }
        }
      }
      ifaceInfo.buildMlirType();
      return;
    }

    if (declNode.type === "ClassDeclaration") {
      let baseClsName = declNode.id !== null ? declNode.id.name : "";
      let fullClsName = this.currentNamespacePrefix.length > 0 ? (this.currentNamespacePrefix + "_" + baseClsName) : baseClsName;
      if (this.monomorphizer.registerTemplate(fullClsName, "class", currMod.astJson, declNode) !== null) {
        return;
      }
      let classInfo = this.classRegistry.register(fullClsName);
      if (currMod.decorators !== null && currMod.decorators.hasDecorator(baseClsName, "packed")) {
        classInfo.isPacked = true;
      }
      let sc1 = declNode.superClass;
      if (sc1 !== null) {
        let scName1 = sc1.name;
        if (scName1.length === 0) scName1 = sc1.getString("name");
        classInfo.superClass = scName1;
      }
      let implArr = declNode.get("implements");
      if (implArr !== null) {
        let ic: number = implArr.size();
        for (let ii: number = 0; ii < ic; ii++) {
          let implNode = implArr.at(ii);
          if (implNode === null) continue;
          let exprNode = implNode.get("expression");
          let iName: string = exprNode !== null ? exprNode.getString("name") : implNode.getString("name");
          if (iName.length > 0) {
            classInfo.addImplements(iName);
          }
        }
      }

      let elem = getClassBodyElements(declNode);
      while (elem !== null) {
        if (elem.type === "PropertyDefinition") {
          let pName = elem.key !== null ? elem.key.name : elem.name;
          let pType = this.typeLowerer.resolveType(elem.typeAnnotation);
          let pStruct = this.typeLowerer.getStructName(elem.typeAnnotation);
          let isFieldStr = this.typeLowerer.isStringType(elem.typeAnnotation) || this.typeLowerer.isStringArrayType(elem.typeAnnotation);
          let isFieldArr = this.typeLowerer.isArrayType(elem.typeAnnotation);
          let isFieldUnion = this.typeLowerer.isUnionType(elem.typeAnnotation);
          if (!elem.isStatic) {
            classInfo.addField(pName, pType, pStruct, isFieldStr, isFieldArr, isFieldUnion);
          } else {
            let fullStaticName = fullClsName + "_" + pName;
            let gSym = "@g_" + fullStaticName;
            let gInitVal: i32 = 0;
            let hasInit: boolean = false;
            let floatVal: number = 0.0;
            let hasFloat: boolean = false;
            if (elem.valNode !== null && elem.valNode.isLiteralNumber) {
              floatVal = elem.valNode.numVal;
              gInitVal = elem.valNode.numVal as i32;
              hasInit = true;
              hasFloat = true;
            }
            this.globals.set(fullStaticName, gSym, pType, isFieldStr, isFieldArr, pStruct, gInitVal, hasInit, floatVal, hasFloat);
            this.builder.registerGlobal(gSym, pType, gInitVal);
          }
        } else if (elem.type === "MethodDefinition" || elem.type === "TSAbstractMethodDefinition") {
          let isCtor: boolean = elem.kind === "constructor";
          let isGetter: boolean = elem.kind === "get";
          let isStatic: boolean = elem.isStatic;
          let isAbstract: boolean = elem.type === "TSAbstractMethodDefinition";
          let methodName = elem.key !== null ? elem.key.name : elem.name;
          let fnName = isCtor ? (fullClsName + "_constructor") : (fullClsName + "_" + methodName);
          let fnExpr = elem.valNode;
          let retType = isCtor ? "none" : this.typeLowerer.resolveType(fnExpr !== null ? fnExpr.returnType : null);
          let retStruct = isCtor ? "" : this.typeLowerer.getStructName(fnExpr !== null ? fnExpr.returnType : null);
          let sig = this.funcRegistry.register(fnName, retType, retStruct);
          if (sig !== null) {
            if (!isCtor && fnExpr !== null) {
              sig.resultValueStruct = this.typeLowerer.extractResultValueStruct(fnExpr.returnType);
            }
            sig.isAbstract = isAbstract;
            sig.isStatic = isStatic;
            sig.isRetString = !isCtor && this.typeLowerer.isStringType(fnExpr !== null ? fnExpr.returnType : null);
            sig.isRetUnion = !isCtor && this.typeLowerer.isUnionType(fnExpr !== null ? fnExpr.returnType : null);
          }
          classInfo.addMethod(methodName, fnName, isCtor, isStatic, isAbstract, isGetter);

          if (!isStatic) {
            sig.addParam("!llvm.ptr"); // %arg_this
          }

            if (fnExpr !== null) {
              let p = fnExpr.firstChild;
              while (p !== null) {
                let pType: string = "";
                if (p.type === "RestElement") {
                  if (sig !== null) {
                    sig.hasRest = true;
                    if (this.typeLowerer.isStringArrayType(getParamTypeNode(p))) sig.hasStringRest = true;
                  }
                  pType = "!llvm.ptr";
                } else {
                  pType = this.typeLowerer.resolveType(getParamTypeNode(p));
                }
                sig.addParam(pType);
                p = p.next;
              }
            }
        }
        elem = elem.next;
      }
      classInfo.buildMlirType();
      return;
    }

    if (declNode.type === "VariableDeclaration") {
      let vDecl = declNode.firstChild;
      while (vDecl !== null) {
        if (vDecl.id !== null) {
          let vName = vDecl.id.name;
          let fullVName = this.currentNamespacePrefix.length > 0 ? (this.currentNamespacePrefix + "_" + vName) : vName;
          let vSym = "@g_" + fullVName;
          let vType = this.typeLowerer.resolveType(vDecl.id.typeAnnotation);
          let vIsStr = this.typeLowerer.isStringType(vDecl.id.typeAnnotation);
          let vIsArr = this.typeLowerer.isArrayType(vDecl.id.typeAnnotation);
          let vStruct = this.typeLowerer.getStructName(vDecl.id.typeAnnotation);
          let vInitVal: i32 = 0;
          let hasInit: boolean = false;
          let floatVal: number = 0.0;
          let hasFloat: boolean = false;
          if (vDecl.init !== null && vDecl.init.isLiteralNumber) {
            floatVal = vDecl.init.numVal;
            vInitVal = vDecl.init.numVal as i32;
            hasInit = true;
            hasFloat = true;
          }
          this.globals.set(fullVName, vSym, vType, vIsStr, vIsArr, vStruct, vInitVal, hasInit, floatVal, hasFloat);
          this.builder.registerGlobal(vSym, vType, vInitVal);
        }
        vDecl = vDecl.next;
      }
      return;
    }
  }

  pass2Statement(declNode: ASTNode, currMod: ModuleInfo): void {
    if (declNode === null) return;

    if (declNode.type === "TSModuleDeclaration") {
      let nsName = declNode.id !== null ? declNode.id.name : "";
      let prevPrefix = this.currentNamespacePrefix;
      this.currentNamespacePrefix = prevPrefix.length > 0 ? (prevPrefix + "_" + nsName) : nsName;
      let bodyNode = declNode.body;
      let child = bodyNode !== null ? bodyNode.firstChild : null;
      while (child !== null) {
        let innerDecl = child;
        if (child.type === "ExportNamedDeclaration" || child.type === "ExportDefaultDeclaration") {
          if (child.declaration !== null) innerDecl = child.declaration;
        }
        this.pass2Statement(innerDecl, currMod);
        child = child.next;
      }
      this.currentNamespacePrefix = prevPrefix;
      return;
    }

    if (declNode.type === "FunctionDeclaration" || declNode.type === "TSDeclareFunction") {
      let baseName = declNode.id !== null ? declNode.id.name : "";
      let fullName = this.currentNamespacePrefix.length > 0 ? (this.currentNamespacePrefix + "_" + baseName) : baseName;
      if (this.monomorphizer.getTemplate(fullName) !== null) return;
      let isEntryMain: boolean = currMod.isEntry && fullName === "main" && !hasNoEntryDecorator(currMod, "main");
      let effectiveName: string = getEffectiveFnName(fullName, isEntryMain);
      if (effectiveName.length === 0) effectiveName = "__anon_fn";
      let retType = this.typeLowerer.resolveType(declNode.returnType);
      this.currentFunctionRetType = retType;

      if (declNode.isDeclare || declNode.body === null) {
        let sig = this.funcRegistry.get(effectiveName);
        if (sig !== null && !sig.isEmitted) {
          sig.isEmitted = true;
          let paramTypes: string = "";
          let p = declNode.firstChild;
          let pIdx: number = 0;
          while (p !== null) {
            let pType = this.typeLowerer.resolveType(getParamTypeNode(p));
            if (pIdx > 0) paramTypes = paramTypes + ", ";
            paramTypes = paramTypes + pType;
            pIdx = pIdx + 1;
            p = p.next;
          }
          if (retType === "none") {
            this.builder.emit("func.func private @" + effectiveName + "(" + paramTypes + ")");
          } else {
            this.builder.emit("func.func private @" + effectiveName + "(" + paramTypes + ") -> " + retType);
          }
        }
      } else {
        let paramDefs: string = "";
        let p = declNode.firstChild;
        let pIdx: number = 0;
        while (p !== null) {
          let pName = getParamName(p);
          let pType = p.type === "RestElement" ? "!llvm.ptr" : this.typeLowerer.resolveType(getParamTypeNode(p));
          if (pIdx > 0) paramDefs = paramDefs + ", ";
          paramDefs = paramDefs + "%arg_" + pName + ": " + pType;
          pIdx = pIdx + 1;
          p = p.next;
        }

        let header: string = "func.func @" + effectiveName + "(" + paramDefs + ")";
        if (retType !== "none") header = header + " -> " + retType;
        if (currMod.decorators !== null) {
          if (currMod.decorators.hasDecorator(fullName, "inline") || currMod.decorators.hasDecorator(baseName, "inline")) {
            header = header + " attributes {llvm.passthrough = [\"alwaysinline\"]}";
          } else if (currMod.decorators.hasDecorator(fullName, "noinline") || currMod.decorators.hasDecorator(baseName, "noinline")) {
            header = header + " attributes {no_inline, llvm.passthrough = [\"noinline\"]}";
          }
        }

        this.setNodeLoc(declNode);
        this.builder.beginFunction(header);
        this.symbolTable.clear();
        this.scopeTop = null;
        this.enterScope();

        p = declNode.firstChild;
        while (p !== null) {
          let pName = getParamName(p);
          let pAnnot = getParamTypeNode(p);
          let pIsArray: boolean = false;
          let pIsString: boolean = false;
          let pIsUnion: boolean = false;
          let pType: string = "";
          let pStruct: string = "";
          if (p.type === "RestElement") {
            pType = "!llvm.ptr";
            pIsArray = true;
            pIsString = this.typeLowerer.isStringArrayType(pAnnot);
          } else {
            pType = this.typeLowerer.resolveType(pAnnot);
            pStruct = this.typeLowerer.getStructName(pAnnot);
            pIsArray = this.typeLowerer.isArrayType(pAnnot);
            pIsString = this.typeLowerer.isStringType(pAnnot) || this.typeLowerer.isStringArrayType(pAnnot);
            pIsUnion = this.typeLowerer.isUnionType(pAnnot);
          }
          let pIsArena: boolean = pStruct === "Arena";
          let pIsPool: boolean = pStruct === "Pool";
          let pIsFB: boolean = pStruct === "FixedBuffer";
          let pIsCh: boolean = pStruct === "Channel";
          let pIsMap: boolean = pStruct === "Map" || pStruct === "Set";
          let pIsUnsigned: boolean = this.typeLowerer.isUnsignedType(pAnnot);
          let slot = this.builder.allocateStack(pType);
          this.symbolTable.set(pName, slot.ptr, pType, pStruct, pIsArray, pIsString, pIsArena, pIsPool, pIsFB, pIsCh, pIsUnion, pIsMap, pIsUnsigned);
          this.builder.store(slot, new SSAValue("%arg_" + pName, pType));
          p = p.next;
        }

        this.statementLowerer.lowerStatement(declNode.body);

        if (!this.builder.hasTerminated) {
          this.exitScope();
          if (retType === "none") {
            this.builder.createReturn(null);
          } else {
            let zero = this.builder.createConstant(0, retType);
            this.builder.createReturn(zero);
          }
        }
        this.builder.endFunction();
      }
      return;
    }

    if (declNode.type === "ClassDeclaration") {
      let baseClsName = declNode.id !== null ? declNode.id.name : "";
      let fullClsName = this.currentNamespacePrefix.length > 0 ? (this.currentNamespacePrefix + "_" + baseClsName) : baseClsName;
      if (this.monomorphizer.getTemplate(fullClsName) !== null) return;
      this.currentClassName = fullClsName;

      let elem = getClassBodyElements(declNode);
      while (elem !== null) {
        if (elem.type === "MethodDefinition") {
          let isCtor: boolean = elem.kind === "constructor";
          let isStatic: boolean = elem.isStatic;
          let methodName = elem.key !== null ? elem.key.name : elem.name;
          let fnName = isCtor ? (fullClsName + "_constructor") : (fullClsName + "_" + methodName);
          let fnExpr = elem.valNode;

          if (fnExpr !== null && fnExpr.body !== null) {
            let retType = isCtor ? "none" : this.typeLowerer.resolveType(fnExpr.returnType);
            this.currentFunctionRetType = retType;
            let paramDefs: string = isStatic ? "" : "%arg_this: !llvm.ptr";
            let pIdx: number = isStatic ? 0 : 1;

            let p = fnExpr.firstChild;
            while (p !== null) {
              let pName = getParamName(p);
              let pType = p.type === "RestElement" ? "!llvm.ptr" : this.typeLowerer.resolveType(getParamTypeNode(p));
              if (pIdx > 0) paramDefs = paramDefs + ", ";
              paramDefs = paramDefs + "%arg_" + pName + ": " + pType;
              pIdx = pIdx + 1;
              p = p.next;
            }

            let header: string = "func.func @" + fnName + "(" + paramDefs + ")";
            if (retType !== "none") header = header + " -> " + retType;

            this.setNodeLoc(elem);
            this.builder.beginFunction(header);
            this.symbolTable.clear();
            this.scopeTop = null;
            this.enterScope();

            if (!isStatic) {
              let thisSlot = this.builder.allocateStack("!llvm.ptr");
              this.symbolTable.set("this", thisSlot.ptr, "!llvm.ptr", fullClsName, false, false, false, false, false, false, false, false, false);
              this.builder.store(thisSlot, new SSAValue("%arg_this", "!llvm.ptr"));
            }

            p = fnExpr.firstChild;
            while (p !== null) {
              let pName = getParamName(p);
              let pAnnot = getParamTypeNode(p);
              let pIsArray: boolean = false;
              let pIsString: boolean = false;
              let pIsUnion: boolean = false;
              let pType: string = "";
              let pStruct: string = "";
              if (p.type === "RestElement") {
                pType = "!llvm.ptr";
                pIsArray = true;
                pIsString = this.typeLowerer.isStringArrayType(pAnnot);
              } else {
                pType = this.typeLowerer.resolveType(pAnnot);
                pStruct = this.typeLowerer.getStructName(pAnnot);
                pIsArray = this.typeLowerer.isArrayType(pAnnot);
                pIsString = this.typeLowerer.isStringType(pAnnot) || this.typeLowerer.isStringArrayType(pAnnot);
                pIsUnion = this.typeLowerer.isUnionType(pAnnot);
              }
              let pIsArena: boolean = pStruct === "Arena";
              let pIsPool: boolean = pStruct === "Pool";
              let pIsFB: boolean = pStruct === "FixedBuffer";
              let pIsCh: boolean = pStruct === "Channel";
              let pIsMap: boolean = pStruct === "Map" || pStruct === "Set";
              let pIsUnsigned: boolean = this.typeLowerer.isUnsignedType(pAnnot);
              let slot = this.builder.allocateStack(pType);
              this.symbolTable.set(pName, slot.ptr, pType, pStruct, pIsArray, pIsString, pIsArena, pIsPool, pIsFB, pIsCh, pIsUnion, pIsMap, pIsUnsigned);
              this.builder.store(slot, new SSAValue("%arg_" + pName, pType));
              p = p.next;
            }

            this.statementLowerer.lowerStatement(fnExpr.body);

            if (!this.builder.hasTerminated) {
              this.exitScope();
              if (retType === "none") {
                this.builder.createReturn(null);
              } else {
                let zero = this.builder.createConstant(0, retType);
                this.builder.createReturn(zero);
              }
            }
            this.builder.endFunction();
          }
        }
        elem = elem.next;
      }

      this.currentClassName = "";
      return;
    }
  }

  lowerModules(firstModule: ModuleInfo): string {
    if (firstModule === null) return "";

    this.hasUserMain = false;
    this.userMainTakesArgs = false;
    this.userMainRetType = "i32";

    // PASS 1: Sınıf, enum, fonksiyon ve globallerin keşfi
    let currMod: ModuleInfo = firstModule;
    while (currMod !== null) {
      let jsonStr = currMod.astJson;
      if (jsonStr !== null && jsonStr.length > 0) {
        let doc1 = new ASTDoc(jsonStr);
        if (doc1.root !== null) {
          let program = doc1.root.get("program");
          if (program !== null) {
            let node = getNodeFirstChild(program);
            while (node !== null) {
              let declNode = node;
              if (node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration") {
                if (node.declaration !== null) declNode = node.declaration;
              }
              this.pass1Statement(declNode, currMod);
              node = node.next;
            }
          }
          doc1.dispose();
        }
      }
      currMod = currMod.next;
    }

    // PASS 1.5: Tip anotasyonsuz top-level globallerin tipini funcRegistry/classRegistry'den çıkar
    currMod = firstModule;
    while (currMod !== null) {
      let jsonStr = currMod.astJson;
      if (jsonStr !== null && jsonStr.length > 0) {
        let doc1b = new ASTDoc(jsonStr);
        if (doc1b.root !== null) {
          let program = doc1b.root.get("program");
          if (program !== null) {
            let node = getNodeFirstChild(program);
            while (node !== null) {
              let declNode = node;
              if (node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration") {
                if (node.declaration !== null) declNode = node.declaration;
              }
              if (declNode.type === "VariableDeclaration") {
                let vDecl = declNode.firstChild;
                while (vDecl !== null) {
                  if (vDecl.id !== null && vDecl.id.typeAnnotation === null && vDecl.init !== null) {
                    let g = this.globals.get(vDecl.id.name);
                    if (g !== null) {
                      let initT: string = vDecl.init.type;
                      if (initT === "CallExpression" && vDecl.init.callee !== null && vDecl.init.callee.type === "Identifier") {
                        let cName = vDecl.init.callee.name;
                        if (cName === "spawn" || cName === "malloc" || cName === "alloca") {
                          g.type = "!llvm.ptr";
                          this.builder.updateGlobalType(g.globalSym, "!llvm.ptr");
                        } else {
                          let fsig = this.funcRegistry.get(cName);
                          if (fsig !== null && fsig.retType !== "none") {
                            g.type = fsig.retType;
                            g.isString = fsig.isRetString;
                            g.isUnion = fsig.isRetUnion;
                            if (fsig.structRetName.length > 0) g.structName = fsig.structRetName;
                            this.builder.updateGlobalType(g.globalSym, fsig.retType);
                          }
                        }
                      } else if (initT === "NewExpression" && vDecl.init.callee !== null && vDecl.init.callee.type === "Identifier") {
                        g.type = "!llvm.ptr";
                        g.structName = vDecl.init.callee.name;
                        this.builder.updateGlobalType(g.globalSym, "!llvm.ptr");
                      } else if (vDecl.init.isLiteralString) {
                        g.type = "!llvm.ptr";
                        g.isString = true;
                        this.builder.updateGlobalType(g.globalSym, "!llvm.ptr");
                      } else if (vDecl.init.isLiteralBoolean) {
                        g.type = "i1";
                        this.builder.updateGlobalType(g.globalSym, "i1");
                      } else if (vDecl.init.isLiteralNull) {
                        g.type = "!llvm.ptr";
                        this.builder.updateGlobalType(g.globalSym, "!llvm.ptr");
                      } else if (initT === "ArrayExpression") {
                        g.type = "!llvm.ptr";
                        g.isArray = true;
                        this.builder.updateGlobalType(g.globalSym, "!llvm.ptr");
                      }
                    }
                  }
                  vDecl = vDecl.next;
                }
              }
              node = node.next;
            }
          }
          doc1b.dispose();
        }
      }
      currMod = currMod.next;
    }

    // Kalıtım alanlarını birleştir ve Pass 2 ÖNCESİNDE vcallRouters ön-kaydı yap!
    this.classRegistry.mergeAllInheritance();
    this.classLowerer.registerVCallRouters();

    // PASS 2: Fonksiyon ve metot gövdelerini MLIR'a dönüştür
    // (Lambda düğümleri emitLiftedLambdas bitene kadar geçerli kalsın diye doc2'leri sakla)
    currMod = firstModule;
    while (currMod !== null) {
      this.currentFilePath = currMod.filePath;
      let jsonStr = currMod.astJson;
      if (jsonStr !== null && jsonStr.length > 0) {
        let doc2 = new ASTDoc(jsonStr);
        if (doc2.root !== null) {
          this.trackDoc(doc2);
          let program = doc2.root.get("program");
          if (program !== null) {
            let node = getNodeFirstChild(program);
            while (node !== null) {
              let declNode = node;
              if (node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration") {
                if (node.declaration !== null) declNode = node.declaration;
              }
              this.pass2Statement(declNode, currMod);
              node = node.next;
            }
          }
        }
      }
      currMod = currMod.next;
    }

    // VCall router'ları, monomorphized şablonları, lifted lambdaları, N-API ve yardımcı thunk'ları üret
    this.classLowerer.emitVCallRouters();
    this.emitMonomorphizedInstances();
    this.emitLiftedLambdas();

    this.builder.beginFunction("func.func @__anon_call() -> i32");
    let c0_anon = this.builder.createConstant(0, "i32");
    this.builder.createReturn(c0_anon);
    this.builder.endFunction();

    this.emitSpawnRunners();

    if (this.builder.targetInfo !== null && (this.builder.targetInfo.format === "node" || this.builder.targetInfo.format === "napi")) {
      this.napiLowerer.emitNapiWrappers(firstModule);
    }

    // PASS 3: Platforma duyarlı @main giriş fonksiyonu
    let isWasm: boolean = this.builder.targetInfo !== null && this.builder.targetInfo.isWasm;
    let isWin: boolean = this.builder.targetInfo !== null && this.builder.targetInfo.isWindows;
    let takesNoArgs: boolean = isWasm || (isWin && this.builder.targetInfo.linkerFlavor === "link_coff");
    let mainHeader: string = takesNoArgs ? "func.func @main() -> i32" : "func.func @main(%argc: i32, %argv: !llvm.ptr) -> i32";

    this.builder.registerGlobal("@rts_process_argc", "i32", 0);
    this.builder.registerGlobal("@rts_process_argv", "!llvm.ptr", 0);

    let entryMod = firstModule;
    while (entryMod !== null) {
      if (entryMod.isEntry) break;
      entryMod = entryMod.next;
    }
    if (entryMod !== null) {
      this.currentFilePath = entryMod.filePath;
      this.builder.setDebugLoc(entryMod.filePath, 1, 1);
    }
    this.builder.beginFunction(mainHeader);
    this.currentFunctionRetType = "i32";
    this.currentClassName = "";
    this.scopeTop = null;
    this.enterScope();

    // process.argc / process.argv globallerini ilklendir
    let procArgsPtr: string = "";
    if (!takesNoArgs) {
      let paAddr = this.builder.nextSSA();
      this.builder.emit(paAddr + " = llvm.mlir.addressof @rts_process_argc : !llvm.ptr");
      this.builder.emit("llvm.store %argc, " + paAddr + " : i32, !llvm.ptr");
      this.builder.emit("%p_argc_i64 = arith.extsi %argc : i32 to i64");
      this.builder.emit("%p_c8 = llvm.mlir.constant(8 : i64) : i64");
      this.builder.emit("%p_c1 = llvm.mlir.constant(1 : i64) : i64");
      this.builder.emit("%p_len_p1 = arith.addi %p_argc_i64, %p_c1 : i64");
      this.builder.emit("%p_tot = arith.muli %p_len_p1, %p_c8 : i64");
      this.builder.emit("%p_arr = llvm.call @malloc(%p_tot) : (i64) -> !llvm.ptr");
      this.builder.emit("llvm.store %p_argc_i64, %p_arr : i64, !llvm.ptr");
      let pLoopI = this.builder.allocateStack("i64");
      let pZero = this.builder.createConstant(0, "i64");
      this.builder.store(pLoopI, pZero);
      this.builder.emit("scf.while : () -> () {");
      this.builder.emit("  %pi = llvm.load " + pLoopI.ptr + " : !llvm.ptr -> i64");
      this.builder.emit("  %pc = arith.cmpi slt, %pi, %p_argc_i64 : i64");
      this.builder.emit("  scf.condition(%pc)");
      this.builder.emit("} do {");
      this.builder.emit("^bb0:");
      this.builder.emit("  %pi = llvm.load " + pLoopI.ptr + " : !llvm.ptr -> i64");
      this.builder.emit("  %ps = llvm.getelementptr %argv[%pi] : (!llvm.ptr, i64) -> !llvm.ptr, !llvm.ptr");
      this.builder.emit("  %pstr = llvm.load %ps : !llvm.ptr -> !llvm.ptr");
      this.builder.emit("  %pd_idx = arith.addi %pi, %p_c1 : i64");
      this.builder.emit("  %pd = llvm.getelementptr %p_arr[%pd_idx] : (!llvm.ptr, i64) -> !llvm.ptr, !llvm.ptr");
      this.builder.emit("  llvm.store %pstr, %pd : !llvm.ptr, !llvm.ptr");
      this.builder.emit("  %pn = arith.addi %pi, %p_c1 : i64");
      this.builder.emit("  llvm.store %pn, " + pLoopI.ptr + " : i64, !llvm.ptr");
      this.builder.emit("  scf.yield");
      this.builder.emit("}");
      let pvAddr = this.builder.nextSSA();
      this.builder.emit(pvAddr + " = llvm.mlir.addressof @rts_process_argv : !llvm.ptr");
      this.builder.emit("llvm.store %p_arr, " + pvAddr + " : !llvm.ptr, !llvm.ptr");
      procArgsPtr = "%p_arr";
    }

    // Global ilk değer atamaları
    let gNode = this.globals.head;
    while (gNode !== null) {
      if (gNode.hasFloatInit) {
        let gAddr = this.builder.nextSSA();
        this.builder.emit(gAddr + " = llvm.mlir.addressof " + gNode.globalSym + " : !llvm.ptr");
        let valConst = this.builder.createConstant(gNode.floatInitVal, gNode.type);
        this.builder.store(new SSAValue(gAddr, "!llvm.ptr"), valConst);
      } else if (gNode.hasInitVal) {
        let gAddr = this.builder.nextSSA();
        this.builder.emit(gAddr + " = llvm.mlir.addressof " + gNode.globalSym + " : !llvm.ptr");
        let valConst = this.builder.createConstant(gNode.initVal, gNode.type);
        this.builder.store(new SSAValue(gAddr, "!llvm.ptr"), valConst);
      }
      gNode = gNode.next;
    }

    // Top-level ifadeleri çalıştır
    this.isTopLevelMain = true;
    currMod = firstModule;
    while (currMod !== null) {
      this.currentFilePath = currMod.filePath;
      let jsonStr = currMod.astJson;
      if (jsonStr !== null && jsonStr.length > 0) {
        let doc3 = new ASTDoc(jsonStr);
        if (doc3.root !== null) {
          this.trackDoc(doc3);
          let program = doc3.root.get("program");
          if (program !== null) {
            let node = getNodeFirstChild(program);
            while (node !== null) {
              let declNode = node;
              if (node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration") {
                if (node.declaration !== null) declNode = node.declaration;
              }
              if (declNode.type !== "FunctionDeclaration" &&
                  declNode.type !== "TSDeclareFunction" &&
                  declNode.type !== "ClassDeclaration" &&
                  declNode.type !== "TSModuleDeclaration" &&
                  declNode.type !== "TSInterfaceDeclaration" &&
                  declNode.type !== "TSTypeAliasDeclaration" &&
                  declNode.type !== "TSEnumDeclaration") {
                if (!(this.hasUserMain && isDirectMainCallStatement(declNode))) {
                  this.statementLowerer.lowerStatement(declNode);
                }
              }
              node = node.next;
            }
          }
        }
      }
      currMod = currMod.next;
    }
    this.isTopLevelMain = false;

    if (this.hasUserMain) {
      let argsPtr: string = "%argv";
      if (this.userMainTakesArgs) {
        if (takesNoArgs) {
          let emptyBuf = this.builder.allocateHeap(8);
          let z64 = this.builder.createConstant(0, "i64");
          this.builder.emit("llvm.store " + z64.ssa + ", " + emptyBuf.ptr + " : i64, !llvm.ptr");
          argsPtr = emptyBuf.ptr;
        } else {
          this.builder.emit("%argc_i64 = arith.extsi %argc : i32 to i64");
          this.builder.emit("%c8_m = llvm.mlir.constant(8 : i64) : i64");
          this.builder.emit("%c1_i64_m = llvm.mlir.constant(1 : i64) : i64");
          this.builder.emit("%arr_len_plus_1 = arith.addi %argc_i64, %c1_i64_m : i64");
          this.builder.emit("%total_bytes = arith.muli %arr_len_plus_1, %c8_m : i64");
          this.builder.emit("%arrPtr = llvm.call @malloc(%total_bytes) : (i64) -> !llvm.ptr");
          this.builder.emit("llvm.store %argc_i64, %arrPtr : i64, !llvm.ptr");
          let loopISlot = this.builder.allocateStack("i64");
          let c0_i64 = this.builder.createConstant(0, "i64");
          this.builder.store(loopISlot, c0_i64);
          this.builder.emit("scf.while : () -> () {");
          this.builder.emit("  %cur_i = llvm.load " + loopISlot.ptr + " : !llvm.ptr -> i64");
          this.builder.emit("  %cond = arith.cmpi slt, %cur_i, %argc_i64 : i64");
          this.builder.emit("  scf.condition(%cond)");
          this.builder.emit("} do {");
          this.builder.emit("^bb0:");
          this.builder.emit("  %cur_i = llvm.load " + loopISlot.ptr + " : !llvm.ptr -> i64");
          this.builder.emit("  %argv_elem_ptr = llvm.getelementptr %argv[%cur_i] : (!llvm.ptr, i64) -> !llvm.ptr, !llvm.ptr");
          this.builder.emit("  %str_ptr = llvm.load %argv_elem_ptr : !llvm.ptr -> !llvm.ptr");
          this.builder.emit("  %dst_idx = arith.addi %cur_i, %c1_i64_m : i64");
          this.builder.emit("  %dst_elem_ptr = llvm.getelementptr %arrPtr[%dst_idx] : (!llvm.ptr, i64) -> !llvm.ptr, !llvm.ptr");
          this.builder.emit("  llvm.store %str_ptr, %dst_elem_ptr : !llvm.ptr, !llvm.ptr");
          this.builder.emit("  %next_i = arith.addi %cur_i, %c1_i64_m : i64");
          this.builder.emit("  llvm.store %next_i, " + loopISlot.ptr + " : i64, !llvm.ptr");
          this.builder.emit("  scf.yield");
          this.builder.emit("}");
          argsPtr = "%arrPtr";
        }
      }

      if (this.userMainRetType === "none") {
        if (this.userMainTakesArgs) {
          this.builder.emit("func.call @user_main_entry(" + argsPtr + ") : (!llvm.ptr) -> ()");
        } else {
          this.builder.emit("func.call @user_main_entry() : () -> ()");
        }
        let c0 = this.builder.createConstant(0, "i32");
        this.builder.createReturn(c0);
      } else {
        let callRes = this.builder.nextSSA();
        if (this.userMainTakesArgs) {
          this.builder.emit(callRes + " = func.call @user_main_entry(" + argsPtr + ") : (!llvm.ptr) -> " + this.userMainRetType);
        } else {
          this.builder.emit(callRes + " = func.call @user_main_entry() : () -> " + this.userMainRetType);
        }
        let coercedExit = this.builder.coerceType(new SSAValue(callRes, this.userMainRetType), "i32");
        this.builder.createReturn(coercedExit);
      }
    } else if (!this.builder.hasTerminated) {
      this.exitScope();
      let c0 = this.builder.createConstant(0, "i32");
      this.builder.createReturn(c0);
    }

    this.builder.endFunction();
    // PASS 3 (top-level script ifadeleri) sırasında keşfedilen yeni generic instance ve lambdaları da emit et!
    this.emitMonomorphizedInstances();
    this.emitLiftedLambdas();
    this.disposeTrackedDocs();
    return this.builder.buildFullModule();
  }
}
