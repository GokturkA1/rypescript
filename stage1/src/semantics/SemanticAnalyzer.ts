// stage1/src/semantics/SemanticAnalyzer.ts
// İki geçişli gerçek semantik denetleyici:
//  - Pass 1: sınıf, arayüz, enum, fonksiyon, type alias ve C header prototip toplama
//  - Pass 2: const/readonly/private/protected, abstract/override, super/this/return/break/continue,
//            argüman sayısı/tipi, dönüş tipi, enum üyeleri, instanceof, unwrap/sleep, dizi indeksi.
// Stage 1 ve tüm geçerli 33 test üzerinde yanlış pozitif (false positive) üretmeyecek şekilde tasarlanmıştır.

import { ModuleInfo } from "../frontend/ModuleResolver.ts";
import { ASTDoc, ASTNode } from "../frontend/ASTNode.ts";
import { DiagnosticReporter } from "../diagnostics.ts";
import { ScopeManager } from "./ScopeManager.ts";
import { BuiltinRegistry } from "./BuiltinRegistry.ts";
import { TypeChecker } from "./TypeChecker.ts";
import { strEqUtil } from "../ir/LowererTypes.ts";

class SemMemberNode {
  name: string;
  type: string;
  isMethod: boolean;
  isReadonly: boolean;
  isPrivate: boolean;
  isProtected: boolean;
  isAbstract: boolean;
  isStatic: boolean;
  next: SemMemberNode;

  constructor(name: string, type: string, isMethod: boolean, isReadonly: boolean, isPrivate: boolean, isProtected: boolean, isAbstract: boolean, isStatic: boolean) {
    this.name = name;
    this.type = type;
    this.isMethod = isMethod;
    this.isReadonly = isReadonly;
    this.isPrivate = isPrivate;
    this.isProtected = isProtected;
    this.isAbstract = isAbstract;
    this.isStatic = isStatic;
    this.next = null;
  }
}

class SemClassMeta {
  name: string;
  superClass: string;
  isAbstract: boolean;
  isInterface: boolean;
  membersHead: SemMemberNode;
  next: SemClassMeta;

  constructor(name: string, isAbstract: boolean, isInterface: boolean) {
    this.name = name;
    this.superClass = "";
    this.isAbstract = isAbstract;
    this.isInterface = isInterface;
    this.membersHead = null;
    this.next = null;
  }

  addMember(m: SemMemberNode): void {
    m.next = this.membersHead;
    this.membersHead = m;
  }

  getMemberLocal(name: string): SemMemberNode {
    let curr = this.membersHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }
}

class SemParamNode {
  typeStr: string;
  isOptional: boolean;
  next: SemParamNode;

  constructor(typeStr: string, isOptional: boolean) {
    this.typeStr = typeStr;
    this.isOptional = isOptional;
    this.next = null;
  }
}

class SemFuncMeta {
  name: string;
  retType: string;
  predicateTarget: string;
  paramsHead: SemParamNode;
  paramsTail: SemParamNode;
  paramCount: number;
  minArgs: number;
  hasRest: boolean;
  isGeneric: boolean;
  next: SemFuncMeta;

  constructor(name: string, retType: string) {
    this.name = name;
    this.retType = retType;
    this.predicateTarget = "";
    this.paramsHead = null;
    this.paramsTail = null;
    this.paramCount = 0;
    this.minArgs = 0;
    this.hasRest = false;
    this.isGeneric = false;
    this.next = null;
  }

  addParam(t: string, isOpt: boolean): void {
    let n = new SemParamNode(t, isOpt);
    if (this.paramsHead === null) {
      this.paramsHead = n;
      this.paramsTail = n;
    } else {
      this.paramsTail.next = n;
      this.paramsTail = n;
    }
    this.paramCount = this.paramCount + 1;
    if (!isOpt) this.minArgs = this.minArgs + 1;
  }

  getParam(idx: number): string {
    let curr = this.paramsHead;
    let i: number = 0;
    while (curr !== null && i < idx) {
      curr = curr.next;
      i = i + 1;
    }
    return curr !== null ? curr.typeStr : "any";
  }
}

class SemEnumNode {
  name: string;
  membersHead: SemMemberNode;
  next: SemEnumNode;

  constructor(name: string) {
    this.name = name;
    this.membersHead = null;
    this.next = null;
  }

  addMember(mName: string): void {
    let m = new SemMemberNode(mName, "number", false, true, false, false, false, true);
    m.next = this.membersHead;
    this.membersHead = m;
  }

  hasMember(mName: string): boolean {
    let curr = this.membersHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, mName)) return true;
      curr = curr.next;
    }
    return false;
  }
}

export class SemanticAnalyzer {
  firstModule: ModuleInfo;
  reporter: DiagnosticReporter;
  scopeManager: ScopeManager;
  builtinRegistry: BuiltinRegistry;
  typeChecker: TypeChecker;
  classesHead: SemClassMeta;
  funcsHead: SemFuncMeta;
  enumsHead: SemEnumNode;
  currentFile: string;
  currentNS: string;

  constructor(firstModule: ModuleInfo, reporter?: DiagnosticReporter) {
    this.firstModule = firstModule;
    this.reporter = reporter ? reporter : new DiagnosticReporter();
    this.scopeManager = new ScopeManager();
    this.builtinRegistry = new BuiltinRegistry();
    this.typeChecker = new TypeChecker(this.builtinRegistry, this.scopeManager);
    this.classesHead = null;
    this.funcsHead = null;
    this.enumsHead = null;
    this.currentFile = "";
    this.currentNS = "";
  }

  getClass(name: string): SemClassMeta {
    let curr = this.classesHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }

  getFunc(name: string): SemFuncMeta {
    let curr = this.funcsHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }

  getEnum(name: string): SemEnumNode {
    let curr = this.enumsHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, name)) return curr;
      curr = curr.next;
    }
    return null;
  }

  isSubclassOf(subName: string, baseName: string): boolean {
    let cur = this.getClass(subName);
    let guard: number = 0;
    while (cur !== null && cur.superClass.length > 0 && guard < 32) {
      if (strEqUtil(cur.superClass, baseName)) return true;
      cur = this.getClass(cur.superClass);
      guard = guard + 1;
    }
    return false;
  }

  lookupMemberInHierarchy(cls: SemClassMeta, memberName: string): SemMemberNode {
    let cur = cls;
    let guard: number = 0;
    while (cur !== null && guard < 32) {
      let m = cur.getMemberLocal(memberName);
      if (m !== null) return m;
      if (cur.superClass.length === 0) break;
      cur = this.getClass(cur.superClass);
      guard = guard + 1;
    }
    return null;
  }

  typeNodeToStr(tn: ASTNode): string {
    if (tn === null) return "any";
    if (tn.type === "TSTypeAnnotation" && tn.typeAnnotation !== null) {
      return this.typeNodeToStr(tn.typeAnnotation);
    }
    let t: string = tn.type;
    if (t === "TSNumberKeyword") return "number";
    if (t === "TSStringKeyword") return "string";
    if (t === "TSBooleanKeyword") return "boolean";
    if (t === "TSVoidKeyword") return "void";
    if (t === "TSNeverKeyword") return "never";
    if (t === "TSAnyKeyword") return "any";
    if (t === "TSNullKeyword") return "null";
    if (t === "TSUndefinedKeyword") return "undefined";
    if (t === "TSArrayType") return "array";
    if (t === "TSUnionType") return "union";
    if (t === "TSFunctionType") return "function";
    if (t === "TSTypePredicate") return "boolean";
    if (t === "TSTypeReference") {
      let nm: string = tn.name;
      if (nm.length === 0 && tn.typeName !== null) nm = tn.typeName.name;
      if (nm.length === 0) return "any";
      return nm;
    }
    return "any";
  }

  getNodeOffset(n: ASTNode): number {
    if (n === null) return 0;
    let s = n.get("start");
    if (s !== null) return s.asNumber();
    return 0;
  }

  pass1Node(decl: ASTNode): void {
    if (decl === null) return;
    let t: string = decl.type;
    if (t === "ExportNamedDeclaration" || t === "ExportDefaultDeclaration") {
      if (decl.declaration !== null) this.pass1Node(decl.declaration);
      return;
    }
    if (t === "TSModuleDeclaration") {
      let nsName = decl.id !== null ? decl.id.name : "";
      let prev = this.currentNS;
      this.currentNS = prev.length > 0 ? (prev + "_" + nsName) : nsName;
      if (decl.body !== null) {
        let ch = decl.body.firstChild;
        while (ch !== null) {
          this.pass1Node(ch);
          ch = ch.next;
        }
      }
      this.currentNS = prev;
      return;
    }
    if (t === "TSTypeAliasDeclaration") {
      let aliasName = decl.id !== null ? decl.id.name : "";
      let ta = decl.typeAnnotation;
      if (aliasName.length > 0 && ta !== null) {
        let aType: string = this.typeNodeToStr(ta);
        this.scopeManager.define(aliasName, aType, true);
        let sym = this.scopeManager.lookupLocal(aliasName);
        if (sym !== null) sym.isInterface = (ta.type === "TSFunctionType" || ta.type === "TSUnionType" || ta.type === "TSIntersectionType");
      }
      return;
    }
    if (t === "FunctionDeclaration" || t === "TSDeclareFunction") {
      let nm = decl.id !== null ? decl.id.name : "";
      if (nm.length === 0) return;
      let fullName = this.currentNS.length > 0 ? (this.currentNS + "_" + nm) : nm;
      let retStr = this.typeNodeToStr(decl.returnType);
      let fm = new SemFuncMeta(fullName, retStr);
      let tpNode = decl.get("typeParameters");
      if (tpNode !== null) fm.isGeneric = true;
      let rtInner = decl.returnType;
      if (rtInner !== null && rtInner.type === "TSTypeAnnotation") rtInner = rtInner.typeAnnotation;
      if (rtInner !== null && rtInner.type === "TSTypePredicate") {
        let ptn = rtInner.get("typeAnnotation");
        if (ptn !== null) fm.predicateTarget = this.typeNodeToStr(ptn);
      }
      let p = decl.firstChild;
      while (p !== null) {
        if (p.type === "RestElement") {
          fm.hasRest = true;
          fm.addParam("array", true);
        } else {
          let optNode = p.get("optional");
          let isOpt: boolean = (optNode !== null && optNode.asBoolean()) || p.type === "AssignmentPattern";
          let pta = p.typeAnnotation;
          if (pta === null && p.argument !== null) pta = p.argument.typeAnnotation;
          let ptStr: string = this.typeNodeToStr(pta);
          if (fm.isGeneric && ptStr.length === 1) ptStr = "any";
          fm.addParam(ptStr, isOpt);
        }
        p = p.next;
      }
      if (fm.isGeneric && fm.retType.length === 1) fm.retType = "any";
      fm.next = this.funcsHead;
      this.funcsHead = fm;
      this.scopeManager.define(fullName, "function", true);
      if (this.currentNS.length === 0) this.scopeManager.define(nm, "function", true);
      return;
    }
    if (t === "TSEnumDeclaration") {
      let nm = decl.id !== null ? decl.id.name : "";
      if (nm.length === 0) return;
      let en = new SemEnumNode(nm);
      let members = decl.get("members");
      if (members === null && decl.body !== null) members = decl.body.get("members");
      if (members !== null) {
        let mc: number = members.size();
        for (let i: number = 0; i < mc; i++) {
          let mem = members.at(i);
          if (mem !== null && mem.id !== null) en.addMember(mem.id.name);
        }
      }
      en.next = this.enumsHead;
      this.enumsHead = en;
      let sym = this.scopeManager.define(nm, nm, true);
      if (sym !== null) sym.isEnum = true;
      return;
    }
    if (t === "TSInterfaceDeclaration") {
      let nm = decl.id !== null ? decl.id.name : "";
      if (nm.length === 0) return;
      let isGenIface: boolean = decl.get("typeParameters") !== null;
      let cm = new SemClassMeta(nm, true, true);
      let bodyObj = decl.body;
      let members = bodyObj !== null ? bodyObj.get("body") : null;
      if (members !== null) {
        let mc: number = members.size();
        for (let i: number = 0; i < mc; i++) {
          let mem = members.at(i);
          if (mem === null) continue;
          let key = mem.get("key");
          let mn = key !== null ? key.getString("name") : "";
          if (mn.length === 0) continue;
          let mt = mem.getString("type");
          let isM = mt === "TSMethodSignature";
          let tStr = isM ? this.typeNodeToStr(mem.get("returnType")) : this.typeNodeToStr(mem.get("typeAnnotation"));
          if (isGenIface && tStr.length === 1) tStr = "any";
          let mNode = new SemMemberNode(mn, tStr, isM, false, false, false, true, false);
          cm.addMember(mNode);
        }
      }
      cm.next = this.classesHead;
      this.classesHead = cm;
      let sym = this.scopeManager.define(nm, nm, true);
      if (sym !== null) sym.isInterface = true;
      return;
    }
    if (t === "ClassDeclaration") {
      let nm = decl.id !== null ? decl.id.name : "";
      if (nm.length === 0) return;
      let absNode = decl.get("abstract");
      let isAbs: boolean = absNode !== null && absNode.asBoolean();
      let cm = new SemClassMeta(nm, isAbs, false);
      if (decl.superClass !== null) {
        cm.superClass = decl.superClass.name;
      }
      if (decl.body !== null) {
        let el = decl.body.firstChild;
        while (el !== null) {
          let key = el.key;
          let mn = key !== null ? key.name : el.name;
          let accNode = el.get("accessibility");
          let acc: string = accNode !== null ? accNode.asString() : "";
          let roNode = el.get("readonly");
          let isRo: boolean = roNode !== null && roNode.asBoolean();
          let isPriv: boolean = acc === "private";
          let isProt: boolean = acc === "protected";
          let isSt: boolean = el.isStatic;
          if (el.type === "PropertyDefinition" && mn.length > 0) {
            let pNode = new SemMemberNode(mn, this.typeNodeToStr(el.typeAnnotation), false, isRo, isPriv, isProt, false, isSt);
            cm.addMember(pNode);
          } else if ((el.type === "MethodDefinition" || el.type === "TSAbstractMethodDefinition") && mn.length > 0) {
            let isMabs: boolean = el.type === "TSAbstractMethodDefinition";
            let rType = el.valNode !== null ? this.typeNodeToStr(el.valNode.returnType) : "any";
            let mNode = new SemMemberNode(mn, rType, true, false, isPriv, isProt, isMabs, isSt);
            cm.addMember(mNode);
          }
          el = el.next;
        }
      }
      cm.next = this.classesHead;
      this.classesHead = cm;
      let sym = this.scopeManager.define(nm, nm, true);
      if (sym !== null) sym.isClass = true;
      return;
    }
    if (t === "VariableDeclaration") {
      let isConst: boolean = decl.kind === "const";
      let vd = decl.firstChild;
      while (vd !== null) {
        if (vd.id !== null && vd.id.name.length > 0) {
          if (decl.kind !== "let" || this.scopeManager.lookupLocal(vd.id.name) === null) {
            let vType = vd.id.typeAnnotation !== null ? this.typeNodeToStr(vd.id.typeAnnotation) : "any";
            this.scopeManager.define(vd.id.name, vType, isConst);
          }
        }
        vd = vd.next;
      }
    }
  }

  inferExprType(expr: ASTNode): string {
    if (expr === null) return "any";
    if (expr.isLiteralNumber) return "number";
    if (expr.isLiteralString) return "string";
    if (expr.isLiteralBoolean) return "boolean";
    if (expr.isLiteralNull) return "null";
    let t: string = expr.type;

    if (t === "Identifier") {
      if (expr.name === "null") return "null";
      if (expr.name === "undefined") return "undefined";
      if (expr.name === "this") return this.scopeManager.getCurrentClassName();
      let sym = this.scopeManager.lookup(expr.name);
      if (sym !== null) return sym.type;
      return "any";
    }
    if (t === "ThisExpression") {
      if (!this.scopeManager.isInsideClass()) {
        this.reporter.error("'this' anahtar sözcüğü yalnızca sınıf metotları veya yapıcıları içinde kullanılabilir.", this.currentFile, this.getNodeOffset(expr));
        return "any";
      }
      return this.scopeManager.getCurrentClassName();
    }
    if (t === "ArrayExpression") return "array";
    if (t === "NewExpression") {
      if (expr.callee !== null && expr.callee.type === "Identifier") {
        let cn: string = expr.callee.name;
        if (!this.builtinRegistry.isBuiltinClass(cn)) {
          let cm = this.getClass(cn);
          if (cm === null) {
            this.reporter.error("Tanımsız sınıf veya yapı: '" + cn + "'", this.currentFile, this.getNodeOffset(expr));
            return "any";
          }
          if (cm.isAbstract && !cm.isInterface) {
            this.reporter.error("Soyut sınıf '" + cn + "' doğrudan örneklenemez.", this.currentFile, this.getNodeOffset(expr));
          }
        }
        return cn;
      }
      return "any";
    }
    if (t === "BinaryExpression") {
      let lt = this.inferExprType(expr.left);
      let rt = this.inferExprType(expr.right);
      let op: string = expr.operator;
      if (op === "instanceof") {
        if (expr.right !== null && expr.right.type === "Identifier") {
          let rc = this.getClass(expr.right.name);
          if (rc !== null && rc.isInterface) {
            this.reporter.error("'instanceof' yalnızca sınıflar ile kullanılabilir; arayüz ('" + expr.right.name + "') bir değer olarak kullanılamaz.", this.currentFile, this.getNodeOffset(expr));
          }
        }
        return "boolean";
      }
      if (op === "-" || op === "*" || op === "/" || op === "%") {
        if ((lt === "string" || rt === "string") && lt !== "any" && rt !== "any") {
          this.reporter.error("'" + op + "' aritmetik operatörü yalnızca sayı türleri üzerinde kullanılabilir.", this.currentFile, this.getNodeOffset(expr));
        }
        return "number";
      }
      if (op === "+") {
        if (lt === "string" || rt === "string") return "string";
        if (this.typeChecker.isNumericType(lt) && this.typeChecker.isNumericType(rt)) return "number";
        return "any";
      }
      if (op === "==" || op === "===" || op === "!=" || op === "!==" || op === "<" || op === "<=" || op === ">" || op === ">=" || op === "in") {
        return "boolean";
      }
      return "number";
    }
    if (t === "MemberExpression") {
      let objT: string = this.inferExprType(expr.object);
      if (expr.computed) {
        let idxT: string = this.inferExprType(expr.property);
        if (objT === "array" && idxT !== "any" && !this.typeChecker.isNumericType(idxT)) {
          this.reporter.error("Dizi indeksi sayısal bir tür olmalıdır, '" + idxT + "' verildi.", this.currentFile, this.getNodeOffset(expr));
        }
        return "any";
      }
      let pName: string = expr.property !== null ? expr.property.name : "";
      if (expr.object !== null && expr.object.type === "Identifier") {
        let en = this.getEnum(expr.object.name);
        if (en !== null) {
          if (!en.hasMember(pName)) {
            this.reporter.error("'" + en.name + "' enum'ında '" + pName + "' üyesi bulunamadı.", this.currentFile, this.getNodeOffset(expr));
          }
          return "number";
        }
      }
      if (objT.length > 0 && objT !== "any" && objT !== "string" && objT !== "array" && objT !== "Result" && objT !== "pointer" && objT !== "Map" && objT !== "Set" && objT !== "Arena" && objT !== "Pool" && objT !== "FixedBuffer" && objT !== "Channel") {
        let cm = this.getClass(objT);
        if (cm !== null) {
          let mem = this.lookupMemberInHierarchy(cm, pName);
          if (mem === null) {
            this.reporter.error("'" + objT + "' türünde '" + pName + "' alanı veya metodu bulunamadı.", this.currentFile, this.getNodeOffset(expr));
            return "any";
          }
          let curCls: string = this.scopeManager.getCurrentClassName();
          if (mem.isPrivate && !strEqUtil(curCls, objT)) {
            this.reporter.error("'" + pName + "' alanı private olarak tanımlanmıştır ve yalnızca '" + objT + "' sınıfı içinden erişilebilir.", this.currentFile, this.getNodeOffset(expr));
          } else if (mem.isProtected && !strEqUtil(curCls, objT) && !this.isSubclassOf(curCls, objT)) {
            this.reporter.error("'" + pName + "' alanı protected olarak tanımlanmıştır ve yalnızca '" + objT + "' sınıfı ve alt sınıfları içinden erişilebilir.", this.currentFile, this.getNodeOffset(expr));
          }
          return mem.type;
        }
      }
      return "any";
    }
    if (t === "CallExpression") {
      if (expr.callee !== null && expr.callee.type === "Super") {
        let curCls = this.scopeManager.getCurrentClassName();
        let cm = this.getClass(curCls);
        if (cm === null || cm.superClass.length === 0) {
          this.reporter.error("'" + curCls + "' sınıfı bir üst sınıfa (superClass) sahip değil; 'super()' çağrılamaz.", this.currentFile, this.getNodeOffset(expr));
        }
        return "void";
      }
      if (expr.callee !== null && expr.callee.type === "Identifier") {
        let fnName: string = expr.callee.name;
        if (fnName === "unwrap") {
          let arg0 = expr.firstChild;
          if (arg0 !== null) {
            let at = this.inferExprType(arg0);
            if (at !== "Result" && at !== "any") {
              this.reporter.error("unwrap() yalnızca 'Result' türü üzerinde çağrılabilir.", this.currentFile, this.getNodeOffset(expr));
            }
          }
          return "any";
        }
        if (fnName === "sleep") {
          let arg0 = expr.firstChild;
          if (arg0 !== null) {
            let at = this.inferExprType(arg0);
            if (at !== "any" && !this.typeChecker.isNumericType(at)) {
              this.reporter.error("sleep() fonksiyonu sayısal bir milisaniye değeri bekler.", this.currentFile, this.getNodeOffset(expr));
            }
          }
          return "void";
        }
      if (fnName === "join" && expr.childCount === 1) {
          return "void";
        }
      let fm = this.getFunc(fnName);
        if (fm !== null) {
          let ac: number = expr.childCount;
          if (!fm.hasRest && (ac < fm.minArgs || ac > fm.paramCount)) {
            let expN: i64 = fm.paramCount as i64;
            let gotN: i64 = ac as i64;
            this.reporter.error("Argüman sayısı uyuşmazlığı: '" + fnName + "' " + expN + " argüman beklerken " + gotN + " verildi.", this.currentFile, this.getNodeOffset(expr));
          }
          let a = expr.firstChild;
          let idx: number = 0;
          let maxCheck: number = fm.hasRest ? (fm.paramCount - 1) : fm.paramCount;
          while (a !== null && idx < maxCheck) {
            let at = this.inferExprType(a);
            let pt = fm.getParam(idx);
            let subOk: boolean = this.isSubclassOf(at, pt);
            let destCls = this.getClass(pt);
            let ifaceOk: boolean = destCls !== null && destCls.isInterface && this.getClass(at) !== null;
            let fnAliasSym = this.scopeManager.lookup(pt);
            let fnAliasOk: boolean = fnAliasSym !== null && fnAliasSym.type === "function" && (at === "function" || this.getFunc(at) !== null || at === "any");
            let isTypeParam: boolean = pt.length === 1 || at.length === 1;
            let isEnumOk: boolean = this.getEnum(pt) !== null && this.typeChecker.isNumericType(at);
            if (!subOk && !ifaceOk && !fnAliasOk && !isTypeParam && !isEnumOk && !this.typeChecker.isAssignable(at, pt)) {
              let pIdx1: i64 = (idx + 1) as i64;
              this.reporter.error("'" + fnName + "' için geçersiz argüman türü: Parametre " + pIdx1 + " için '" + pt + "' beklenirken '" + at + "' verildi.", this.currentFile, this.getNodeOffset(a));
            }
            a = a.next;
            idx = idx + 1;
          }
          return fm.retType;
        }
        let b = this.builtinRegistry.getFunction(fnName);
        if (b !== null) return b.returnType;
        let sym = this.scopeManager.lookup(fnName);
        if (sym !== null) return "any";
        this.reporter.error("Tanımsız fonksiyon çağrısı: '" + fnName + "()'", this.currentFile, this.getNodeOffset(expr));
        return "any";
      }
      if (expr.callee !== null && expr.callee.type === "MemberExpression") {
        let objT = this.inferExprType(expr.callee.object);
        let pName = expr.callee.property !== null ? expr.callee.property.name : "";
        if (objT.length > 0 && objT !== "any" && objT !== "string" && objT !== "array" && objT !== "pointer" && objT !== "Map" && objT !== "Set" && objT !== "Arena" && objT !== "Pool" && objT !== "FixedBuffer" && objT !== "Channel") {
          let cm = this.getClass(objT);
          if (cm !== null) {
            let mem = this.lookupMemberInHierarchy(cm, pName);
            if (mem === null) {
              this.reporter.error("'" + objT + "' türünde '" + pName + "' metodu bulunamadı.", this.currentFile, this.getNodeOffset(expr));
              return "any";
            }
            return mem.type;
          }
        }
      }
      return "any";
    }
    if (t === "AssignmentExpression") {
      if (expr.left !== null && expr.left.type === "Identifier") {
        let sym = this.scopeManager.lookup(expr.left.name);
        if (sym === null) {
          this.reporter.error("Atama yapılan tanımsız değişken: '" + expr.left.name + "'", this.currentFile, this.getNodeOffset(expr.left));
        } else if (sym.isConst) {
          this.reporter.error("'" + expr.left.name + "' bir sabittir (const); yeniden değer atanamaz.", this.currentFile, this.getNodeOffset(expr.left));
        }
      } else if (expr.left !== null && expr.left.type === "MemberExpression") {
        let objT = this.inferExprType(expr.left.object);
        let pName = expr.left.property !== null ? expr.left.property.name : "";
        if (objT.length > 0 && objT !== "any") {
          let cm = this.getClass(objT);
          if (cm !== null) {
            let mem = this.lookupMemberInHierarchy(cm, pName);
            if (mem !== null && mem.isReadonly && !this.scopeManager.isInsideConstructor()) {
              this.reporter.error("'" + pName + "' alanı 'readonly' olarak tanımlanmıştır; yapıcı (constructor) dışında atama yapılamaz.", this.currentFile, this.getNodeOffset(expr.left));
            }
          }
        }
      }
      return this.inferExprType(expr.right);
    }
    return "any";
  }

  checkStatement(stmt: ASTNode): void {
    if (stmt === null) return;
    let t: string = stmt.type;
    if (t === "ExportNamedDeclaration" || t === "ExportDefaultDeclaration") {
      if (stmt.declaration !== null) this.checkStatement(stmt.declaration);
      return;
    }
    if (t === "BlockStatement") {
      this.scopeManager.enterScope(false, "");
      let ch = stmt.firstChild;
      while (ch !== null) {
        this.checkStatement(ch);
        ch = ch.next;
      }
      this.scopeManager.exitScope();
      return;
    }
    if (t === "VariableDeclaration") {
      let isConst: boolean = stmt.kind === "const";
      let vd = stmt.firstChild;
      while (vd !== null) {
        if (vd.id !== null && vd.id.name.length > 0) {
          let nm: string = vd.id.name;
          if (this.scopeManager.lookupLocal(nm) !== null) {
            this.reporter.error("'" + nm + "' değişkeni bu kapsamda zaten tanımlanmış.", this.currentFile, this.getNodeOffset(vd.id));
          }
          let initT: string = vd.init !== null ? this.inferExprType(vd.init) : "any";
          let declT: string = vd.id.typeAnnotation !== null ? this.typeNodeToStr(vd.id.typeAnnotation) : initT;
          this.scopeManager.define(nm, declT, isConst);
        }
        vd = vd.next;
      }
      return;
    }
    if (t === "ExpressionStatement") {
      this.inferExprType(stmt.expression !== null ? stmt.expression : stmt.firstChild);
      return;
    }
    if (t === "BreakStatement") {
      if (!this.scopeManager.isInsideLoop()) {
        this.reporter.error("'break' ifadesi yalnızca bir döngü veya switch içinde kullanılabilir.", this.currentFile, this.getNodeOffset(stmt));
      }
      return;
    }
    if (t === "ContinueStatement") {
      if (!this.scopeManager.isInsideLoop()) {
        this.reporter.error("'continue' ifadesi yalnızca bir döngü içinde kullanılabilir.", this.currentFile, this.getNodeOffset(stmt));
      }
      return;
    }
    if (t === "ReturnStatement") {
      if (!this.scopeManager.isInsideFunction()) {
        this.reporter.error("'return' ifadesi yalnızca bir fonksiyon veya metot gövdesi içinde kullanılabilir.", this.currentFile, this.getNodeOffset(stmt));
        return;
      }
      let expRet: string = this.scopeManager.getExpectedReturnType();
      let gotRet: string = stmt.argument !== null ? this.inferExprType(stmt.argument) : "void";
      let isEnumOk: boolean = this.getEnum(expRet) !== null && (this.typeChecker.isNumericType(gotRet) || gotRet === "string");
      let isPromiseOk: boolean = expRet === "Promise";
      let isAliasOk: boolean = expRet.length === 1 || gotRet.length === 1;
      let retSym = this.scopeManager.lookup(expRet);
      if (!isAliasOk && retSym !== null && retSym.type === "function") isAliasOk = true;
      let gotSym = this.scopeManager.lookup(gotRet);
      if (!isAliasOk && gotSym !== null && gotSym.type === "function") isAliasOk = true;
      if (!isEnumOk && !isPromiseOk && !isAliasOk && !this.typeChecker.isAssignable(gotRet, expRet)) {
        this.reporter.error("Dönüş türü uyuşmazlığı: Fonksiyon '" + expRet + "' döndürmeli, ancak '" + gotRet + "' döndürüldü.", this.currentFile, this.getNodeOffset(stmt));
      }
      return;
    }
    if (t === "IfStatement") {
      this.inferExprType(stmt.test);
      let nName: string = "";
      let prevT: string = "";
      if (stmt.test !== null) {
        if (stmt.test.type === "BinaryExpression" && stmt.test.operator === "instanceof" && stmt.test.left !== null && stmt.test.left.type === "Identifier" && stmt.test.right !== null && stmt.test.right.type === "Identifier") {
          let ns = this.scopeManager.lookup(stmt.test.left.name);
          if (ns !== null && this.getClass(stmt.test.right.name) !== null) {
            nName = stmt.test.left.name;
            prevT = ns.type;
            ns.type = stmt.test.right.name;
          }
        } else if (stmt.test.type === "CallExpression" && stmt.test.callee !== null && stmt.test.callee.type === "Identifier" && stmt.test.firstChild !== null && stmt.test.firstChild.type === "Identifier") {
          let pfm = this.getFunc(stmt.test.callee.name);
          if (pfm !== null && pfm.predicateTarget.length > 0) {
            let ns = this.scopeManager.lookup(stmt.test.firstChild.name);
            if (ns !== null) {
              nName = stmt.test.firstChild.name;
              prevT = ns.type;
              ns.type = pfm.predicateTarget;
            }
          }
        }
      }
      this.checkStatement(stmt.consequent);
      if (nName.length > 0) {
        let nr = this.scopeManager.lookup(nName);
        if (nr !== null) nr.type = prevT;
      }
      this.checkStatement(stmt.alternate);
      return;
    }
    if (t === "ForStatement") {
      this.scopeManager.enterScope(false, "");
      this.scopeManager.currentScope().isLoop = true;
      if (stmt.init !== null) {
        if (stmt.init.type === "VariableDeclaration") this.checkStatement(stmt.init);
        else this.inferExprType(stmt.init);
      }
      this.inferExprType(stmt.test);
      this.inferExprType(stmt.update);
      this.checkStatement(stmt.body);
      this.scopeManager.exitScope();
      return;
    }
    if (t === "WhileStatement" || t === "DoWhileStatement" || t === "ForOfStatement" || t === "ForInStatement") {
      this.scopeManager.enterScope(false, "");
      this.scopeManager.currentScope().isLoop = true;
      this.inferExprType(stmt.test);
      this.checkStatement(stmt.body);
      this.scopeManager.exitScope();
      return;
    }
    if (t === "FunctionDeclaration") {
      if (stmt.body === null) return;
      let retStr = this.typeNodeToStr(stmt.returnType);
      this.scopeManager.enterScope(true, retStr);
      let p = stmt.firstChild;
      while (p !== null) {
        let pn = p.name;
        if (pn.length === 0 && p.id !== null) pn = p.id.name;
        if (pn.length === 0 && p.argument !== null) pn = p.argument.name;
        if (pn.length > 0) {
          let pt = this.typeNodeToStr(p.typeAnnotation);
          this.scopeManager.define(pn, pt, false);
        }
        p = p.next;
      }
      this.checkStatement(stmt.body);
      this.scopeManager.exitScope();
      return;
    }
    if (t === "ClassDeclaration") {
      let nm = stmt.id !== null ? stmt.id.name : "";
      let cm = this.getClass(nm);
      if (cm !== null && !cm.isAbstract && cm.superClass.length > 0) {
        let parent = this.getClass(cm.superClass);
        if (parent !== null) {
          let pm = parent.membersHead;
          while (pm !== null) {
            if (pm.isAbstract && cm.getMemberLocal(pm.name) === null) {
              this.reporter.error("Somut sınıf '" + nm + "', üst sınıftaki soyut metot '" + pm.name + "' metodunu uygulamalıdır.", this.currentFile, this.getNodeOffset(stmt));
            }
            pm = pm.next;
          }
        }
      }
      if (stmt.body !== null) {
        this.scopeManager.enterScope(false, "");
        this.scopeManager.currentScope().isClass = true;
        this.scopeManager.currentScope().currentClassName = nm;
        let el = stmt.body.firstChild;
        while (el !== null) {
          if (el.type === "MethodDefinition" && el.valNode !== null && el.valNode.body !== null) {
            let ovNode = el.get("override");
            let isOv: boolean = ovNode !== null && ovNode.asBoolean();
            let mn = el.key !== null ? el.key.name : el.name;
            if (isOv && cm !== null) {
              let parent = cm.superClass.length > 0 ? this.getClass(cm.superClass) : null;
              if (parent === null || this.lookupMemberInHierarchy(parent, mn) === null) {
                this.reporter.error("'" + mn + "' metodu 'override' olarak işaretlenmiş ancak üst sınıfta ezilecek bir metot bulunamadı.", this.currentFile, this.getNodeOffset(el));
              }
            }
            let rType = el.kind === "constructor" ? "void" : this.typeNodeToStr(el.valNode.returnType);
            this.scopeManager.enterScope(true, rType);
            if (el.kind === "constructor") this.scopeManager.currentScope().isConstructor = true;
            this.scopeManager.currentScope().currentClassName = nm;
            let p = el.valNode.firstChild;
            while (p !== null) {
              let pn = p.name;
              if (pn.length === 0 && p.id !== null) pn = p.id.name;
              if (pn.length > 0) this.scopeManager.define(pn, this.typeNodeToStr(p.typeAnnotation), false);
              p = p.next;
            }
            this.checkStatement(el.valNode.body);
            this.scopeManager.exitScope();
          }
          el = el.next;
        }
        this.scopeManager.exitScope();
      }
    }
  }

  analyze(): boolean {
    if (this.firstModule === null) return true;
    this.scopeManager.enterScope(false, "");

    // PASS 1: Bildirimleri topla
      let m = this.firstModule;
    while (m !== null) {
      this.currentFile = m.filePath;
      if (m.astJson.length > 0) {
        let doc = new ASTDoc(m.astJson);
        if (doc.root !== null) {
          let prog = doc.root.get("program");
          if (prog !== null) {
            let n = prog.firstChild;
            while (n !== null) {
              this.pass1Node(n);
              n = n.next;
            }
          }
          doc.dispose();
        }
      }
      m = m.next;
    }

    // PASS 2: Gövde denetimi (top-level let için yeni child scope açarak mükerrer let yakala)
    this.scopeManager.enterScope(false, "");
    m = this.firstModule;
    while (m !== null) {
      this.currentFile = m.filePath;
      if (m.astJson.length > 0) {
        let doc = new ASTDoc(m.astJson);
        if (doc.root !== null) {
          let prog = doc.root.get("program");
          if (prog !== null) {
            let n = prog.firstChild;
            while (n !== null) {
              this.checkStatement(n);
              n = n.next;
            }
          }
          doc.dispose();
        }
      }
      m = m.next;
    }
    this.scopeManager.exitScope();

    this.scopeManager.exitScope();
    return !this.reporter.hasErrors();
  }
}
