// stage1/src/frontend/LambdaLifter.ts
// Gerçek Closure Conversion & Lambda Lifting (Fat-Pointer: !llvm.struct<(!llvm.ptr, !llvm.ptr)>)
// JSON'ı yeniden yazmadan serbest değişken analizi, capture environment struct ve thunk üretimi.

import { ASTNode } from "./ASTNode.ts";
import { SymbolTable, LowererSymbol, FunctionSignature, strEqUtil } from "../ir/LowererTypes.ts";

export class CapturedVar {
  name: string;
  type: string;
  structName: string;
  isString: boolean;
  isArray: boolean;
  isUnion: boolean;
  index: number;
  next: CapturedVar;

  constructor(name: string, type: string, structName: string, isString: boolean, isArray: boolean, isUnion: boolean, index: number) {
    this.name = name;
    this.type = type;
    this.structName = structName;
    this.isString = isString;
    this.isArray = isArray;
    this.isUnion = isUnion;
    this.index = index;
    this.next = null;
  }
}

export class StringSetNode {
  val: string;
  next: StringSetNode;

  constructor(val: string) {
    this.val = val;
    this.next = null;
  }
}

export class StringSet {
  head: StringSetNode;

  constructor() {
    this.head = null;
  }

  has(val: string): boolean {
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.val, val)) return true;
      curr = curr.next;
    }
    return false;
  }

  add(val: string): void {
    if (val.length === 0 || this.has(val)) return;
    let node = new StringSetNode(val);
    node.next = this.head;
    this.head = node;
  }
}

export class LiftedLambda {
  fnName: string;
  docJson: string;
  lambdaIndex: number;
  paramCount: number;
  retType: string;
  capturesHead: CapturedVar;
  capturesTail: CapturedVar;
  captureCount: number;
  envStructType: string;
  isEmitted: boolean;
  isThunk: boolean;
  thunkTarget: string;
  next: LiftedLambda;

  constructor(fnName: string, docJson: string, lambdaIndex: number, retType: string) {
    this.fnName = fnName;
    this.docJson = docJson;
    this.lambdaIndex = lambdaIndex;
    this.paramCount = 0;
    this.retType = retType;
    this.capturesHead = null;
    this.capturesTail = null;
    this.captureCount = 0;
    this.envStructType = "";
    this.isEmitted = false;
    this.isThunk = false;
    this.thunkTarget = "";
    this.next = null;
  }

  addCapture(sym: LowererSymbol): void {
    let curr = this.capturesHead;
    while (curr !== null) {
      if (strEqUtil(curr.name, sym.name)) return;
      curr = curr.next;
    }
    let cv = new CapturedVar(sym.name, sym.type, sym.structName, sym.isString, sym.isArray, sym.isUnion, this.captureCount);
    this.captureCount = this.captureCount + 1;
    if (this.capturesHead === null) {
      this.capturesHead = cv;
      this.capturesTail = cv;
    } else {
      this.capturesTail.next = cv;
      this.capturesTail = cv;
    }
  }

  buildEnvStructType(): void {
    if (this.captureCount === 0) {
      this.envStructType = "";
      return;
    }
    let s: string = "!llvm.struct<(";
    let curr = this.capturesHead;
    let i: number = 0;
    while (curr !== null) {
      if (i > 0) s = s + ", ";
      s = s + curr.type;
      i = i + 1;
      curr = curr.next;
    }
    s = s + ")>";
    this.envStructType = s;
  }
}

export class LambdaLifter {
  head: LiftedLambda;
  tail: LiftedLambda;
  nextId: i32;
  pendingNodeHead: PendingLambdaNode;
  pendingNodeTail: PendingLambdaNode;

  constructor() {
    this.head = null;
    this.tail = null;
    this.nextId = 0;
    this.pendingNodeHead = null;
    this.pendingNodeTail = null;
  }

  appendPending(lam: LiftedLambda, fnNode: ASTNode): void {
    let pn = new PendingLambdaNode(lam, fnNode);
    if (this.pendingNodeHead === null) {
      this.pendingNodeHead = pn;
      this.pendingNodeTail = pn;
    } else {
      this.pendingNodeTail.next = pn;
      this.pendingNodeTail = pn;
    }
  }

  collectLocals(node: ASTNode, bound: StringSet): void {
    if (node === null) return;
    let t: string = node.type;
    if (t === "VariableDeclaration") {
      let decl = node.firstChild;
      while (decl !== null) {
        if (decl.id !== null && decl.id.name.length > 0) {
          bound.add(decl.id.name);
        }
        decl = decl.next;
      }
      return;
    }
    if (t === "BlockStatement") {
      let ch = node.firstChild;
      while (ch !== null) {
        this.collectLocals(ch, bound);
        ch = ch.next;
      }
      return;
    }
    if (t === "IfStatement") {
      this.collectLocals(node.consequent, bound);
      this.collectLocals(node.alternate, bound);
      return;
    }
    if (t === "ForStatement") {
      this.collectLocals(node.init, bound);
      this.collectLocals(node.body, bound);
      return;
    }
    if (t === "WhileStatement" || t === "DoWhileStatement") {
      this.collectLocals(node.body, bound);
      return;
    }
  }

  collectFreeVars(node: ASTNode, bound: StringSet, outerSymbols: SymbolTable, lambda: LiftedLambda): void {
    if (node === null) return;
    let t: string = node.type;

    if (t === "Identifier") {
      let name: string = node.name;
      if (name.length === 0 || name === "null" || name === "undefined" || name === "this") return;
      if (bound.has(name)) return;
      let sym = outerSymbols.get(name);
      if (sym !== null) {
        lambda.addCapture(sym);
      }
      return;
    }

    if (t === "BinaryExpression" || t === "LogicalExpression" || t === "AssignmentExpression") {
      this.collectFreeVars(node.left, bound, outerSymbols, lambda);
      this.collectFreeVars(node.right, bound, outerSymbols, lambda);
      return;
    }

    if (t === "UnaryExpression" || t === "UpdateExpression" || t === "ReturnStatement" || t === "ThrowStatement" || t === "SpreadElement" || t === "ParenthesizedExpression" || t === "TSAsExpression" || t === "TSTypeAssertion" || t === "NonNullExpression" || t === "TSNonNullExpression" || t === "ChainExpression") {
      let inner = node.argument !== null ? node.argument : (node.expression !== null ? node.expression : node.firstChild);
      this.collectFreeVars(inner, bound, outerSymbols, lambda);
      return;
    }

    if (t === "ExpressionStatement") {
      this.collectFreeVars(node.expression !== null ? node.expression : node.firstChild, bound, outerSymbols, lambda);
      return;
    }

    if (t === "ConditionalExpression") {
      this.collectFreeVars(node.test, bound, outerSymbols, lambda);
      this.collectFreeVars(node.consequent, bound, outerSymbols, lambda);
      this.collectFreeVars(node.alternate, bound, outerSymbols, lambda);
      return;
    }

    if (t === "MemberExpression") {
      this.collectFreeVars(node.object, bound, outerSymbols, lambda);
      if (node.computed) {
        this.collectFreeVars(node.property, bound, outerSymbols, lambda);
      }
      return;
    }

    if (t === "CallExpression" || t === "NewExpression") {
      this.collectFreeVars(node.callee, bound, outerSymbols, lambda);
      let a = node.firstChild;
      while (a !== null) {
        this.collectFreeVars(a, bound, outerSymbols, lambda);
        a = a.next;
      }
      return;
    }

    if (t === "ArrayExpression") {
      let el = node.firstChild;
      while (el !== null) {
        this.collectFreeVars(el, bound, outerSymbols, lambda);
        el = el.next;
      }
      return;
    }

    if (t === "TemplateLiteral") {
      let exprs = node.get("expressions");
      if (exprs !== null) {
        let c: number = exprs.size();
        for (let i: number = 0; i < c; i++) {
          this.collectFreeVars(exprs.at(i), bound, outerSymbols, lambda);
        }
      }
      return;
    }

    if (t === "BlockStatement") {
      let ch = node.firstChild;
      while (ch !== null) {
        this.collectFreeVars(ch, bound, outerSymbols, lambda);
        ch = ch.next;
      }
      return;
    }

    if (t === "VariableDeclaration") {
      let decl = node.firstChild;
      while (decl !== null) {
        this.collectFreeVars(decl.init, bound, outerSymbols, lambda);
        if (decl.id !== null && decl.id.name.length > 0) {
          bound.add(decl.id.name);
        }
        decl = decl.next;
      }
      return;
    }

    if (t === "IfStatement") {
      this.collectFreeVars(node.test, bound, outerSymbols, lambda);
      this.collectFreeVars(node.consequent, bound, outerSymbols, lambda);
      this.collectFreeVars(node.alternate, bound, outerSymbols, lambda);
      return;
    }

    if (t === "ForStatement") {
      this.collectFreeVars(node.init, bound, outerSymbols, lambda);
      this.collectFreeVars(node.test, bound, outerSymbols, lambda);
      this.collectFreeVars(node.update, bound, outerSymbols, lambda);
      this.collectFreeVars(node.body, bound, outerSymbols, lambda);
      return;
    }

    if (t === "WhileStatement" || t === "DoWhileStatement") {
      this.collectFreeVars(node.test, bound, outerSymbols, lambda);
      this.collectFreeVars(node.body, bound, outerSymbols, lambda);
      return;
    }
  }

  registerLambda(fnNode: ASTNode, retType: string, outerSymbols: SymbolTable): LiftedLambda {
    let id: i64 = this.nextId as i64;
    this.nextId = this.nextId + 1;
    let fnName: string = "__lambda_" + id;
    let lam = new LiftedLambda(fnName, "", id as number, retType);

    let bound = new StringSet();
    let p = fnNode.firstChild;
    while (p !== null) {
      let pName: string = p.name;
      if (pName.length === 0 && p.id !== null) pName = p.id.name;
      if (pName.length > 0) bound.add(pName);
      lam.paramCount = lam.paramCount + 1;
      p = p.next;
    }

    let bodyNode = fnNode.body;
    if (bodyNode !== null) {
      this.collectLocals(bodyNode, bound);
      this.collectFreeVars(bodyNode, bound, outerSymbols, lam);
    }
    lam.buildEnvStructType();

    if (this.head === null) {
      this.head = lam;
      this.tail = lam;
    } else {
      this.tail.next = lam;
      this.tail = lam;
    }

    this.appendPending(lam, fnNode);
    return lam;
  }

  getOrRegisterThunk(targetFnName: string, sig: FunctionSignature): LiftedLambda {
    let thunkName: string = "__thunk_" + targetFnName;
    let curr = this.head;
    while (curr !== null) {
      if (strEqUtil(curr.fnName, thunkName)) return curr;
      curr = curr.next;
    }
    let lam = new LiftedLambda(thunkName, "", -1, sig !== null ? sig.retType : "f64");
    lam.isThunk = true;
    lam.thunkTarget = targetFnName;
    lam.paramCount = sig !== null ? sig.paramCount : 0;
    if (this.head === null) {
      this.head = lam;
      this.tail = lam;
    } else {
      this.tail.next = lam;
      this.tail = lam;
    }
    return lam;
  }
}

export class PendingLambdaNode {
  lambda: LiftedLambda;
  node: ASTNode;
  next: PendingLambdaNode;

  constructor(lambda: LiftedLambda, node: ASTNode) {
    this.lambda = lambda;
    this.node = node;
    this.next = null;
  }
}
