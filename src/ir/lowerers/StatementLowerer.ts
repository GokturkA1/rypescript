// stage1/src/ir/lowerers/StatementLowerer.ts
// Control flow, try/catch/finally (Win64 256B _setjmp / Linux setjmp), throw,
// using (RAII LIFO), for..of, for..in, do..while, switch, labeled statement desteği.

import { ASTNode } from "../../frontend/ASTNode.ts";
import { MLIRBuilder, SSAValue } from "../MLIRBuilder.ts";
import { LowererContext, ScopeFrame } from "../LowererContext.ts";

export class LoopContext {
  exitLabel: string;
  updateLabel: string;
  labelName: string;
  scopeMark: ScopeFrame;
  prev: LoopContext;

  constructor(exitLabel: string, updateLabel: string, prev: LoopContext, labelName?: string, scopeMark?: ScopeFrame) {
    this.exitLabel = exitLabel;
    this.updateLabel = updateLabel;
    this.labelName = labelName ? labelName : "";
    this.scopeMark = scopeMark ? scopeMark : null;
    this.prev = prev;
  }
}

function blockContainsThrow(node: ASTNode): boolean {
  if (node === null) return false;
  let t: string = node.type;
  if (t === "ThrowStatement") return true;
  if (t === "FunctionDeclaration" || t === "FunctionExpression" || t === "ArrowFunctionExpression" || t === "ClassDeclaration") {
    return false;
  }
  if (t === "BlockStatement") {
    let ch = node.firstChild;
    while (ch !== null) {
      if (blockContainsThrow(ch)) return true;
      ch = ch.next;
    }
    return false;
  }
  if (t === "IfStatement") {
    if (blockContainsThrow(node.consequent)) return true;
    if (blockContainsThrow(node.alternate)) return true;
    return false;
  }
  if (t === "WhileStatement" || t === "ForStatement" || t === "DoWhileStatement") {
    return blockContainsThrow(node.body);
  }
  return false;
}

export class StatementLowerer {
  ctx: LowererContext;
  builder: MLIRBuilder;
  currentLoop: LoopContext;
  pendingLoopLabel: string;

  constructor(ctx: LowererContext) {
    this.ctx = ctx;
    this.builder = ctx.builder;
    this.currentLoop = null;
    this.pendingLoopLabel = "";
  }

  findLoopByLabel(labelName: string): LoopContext {
    let curr = this.currentLoop;
    while (curr !== null) {
      if (curr.labelName === labelName) return curr;
      curr = curr.prev;
    }
    return this.currentLoop;
  }

  emitSetjmpBufAlloc(): SSAValue {
    let isWin: boolean = this.builder.targetInfo !== null && this.builder.targetInfo.isWindows;
    let bufSize: i32 = isWin ? 256 : 200;
    let szConst = this.builder.nextSSA();
    let ptr = this.builder.nextSSA();
    this.builder.emit(szConst + " = arith.constant " + bufSize + " : i32");
    if (isWin) {
      // Win64 _setjmp 16-bayt hizalı 256 bayt jmp_buf gerektirir
      this.builder.emit(ptr + " = llvm.alloca " + szConst + " x i8 {alignment = 16 : i64} : (i32) -> !llvm.ptr");
    } else {
      this.builder.emit(ptr + " = llvm.alloca " + szConst + " x i8 : (i32) -> !llvm.ptr");
    }
    return new SSAValue(ptr, "!llvm.ptr");
  }

  emitSetjmpCall(jmpBuf: SSAValue): SSAValue {
    let isWin: boolean = this.builder.targetInfo !== null && this.builder.targetInfo.isWindows;
    let resSSA = this.builder.nextSSA();
    if (isWin) {
      let nullFrame = this.builder.nextSSA();
      this.builder.emit(nullFrame + " = llvm.mlir.zero : !llvm.ptr");
      this.builder.emit(resSSA + " = llvm.call @_setjmp(" + jmpBuf.ptr + ", " + nullFrame + ") : (!llvm.ptr, !llvm.ptr) -> i32");
    } else {
      this.builder.emit(resSSA + " = llvm.call @setjmp(" + jmpBuf.ptr + ") : (!llvm.ptr) -> i32");
    }
    return new SSAValue(resSSA, "i32");
  }

  emitRethrow(excVal: SSAValue): void {
    let isWasm: boolean = this.builder.targetInfo !== null && this.builder.targetInfo.isWasm;
    if (isWasm) {
      this.builder.emit("llvm.call @abort() : () -> ()");
      return;
    }
    let excAddr = this.builder.nextSSA();
    this.builder.emit(excAddr + " = llvm.mlir.addressof @rts_current_exception : !llvm.ptr");
    this.builder.emit("llvm.store " + excVal.ssa + ", " + excAddr + " : !llvm.ptr, !llvm.ptr");

    let jbAddr = this.builder.nextSSA();
    this.builder.emit(jbAddr + " = llvm.mlir.addressof @rts_current_jmpbuf : !llvm.ptr");
    let jb = this.builder.load(new SSAValue(jbAddr, "!llvm.ptr"), "!llvm.ptr");
    let nullPtr = this.builder.nextSSA();
    this.builder.emit(nullPtr + " = llvm.mlir.zero : !llvm.ptr");
    let hasJb = this.builder.nextSSA();
    this.builder.emit(hasJb + ' = llvm.icmp "ne" ' + jb.ssa + ", " + nullPtr + " : !llvm.ptr");
    this.builder.emit("scf.if " + hasJb + " {");
    let c1 = this.builder.createConstant(1, "i32");
    this.builder.emit("  llvm.call @longjmp(" + jb.ssa + ", " + c1.ssa + ") : (!llvm.ptr, i32) -> ()");
    this.builder.emit("  scf.yield");
    this.builder.emit("} else {");
    this.builder.emit("  llvm.call @abort() : () -> ()");
    this.builder.emit("  scf.yield");
    this.builder.emit("}");
  }

  lowerStatement(stmt: ASTNode): void {
    if (stmt === null || this.builder.hasTerminated) return;
    this.ctx.setNodeLoc(stmt);

    let t: string = stmt.type;

    if (t === "EmptyStatement" || t === "TSTypeAliasDeclaration" || t === "TSInterfaceDeclaration" || t === "TSEnumDeclaration" || t === "ImportDeclaration" || t === "ExportNamedDeclaration" || t === "ExportDefaultDeclaration") {
      return;
    }

    if (t === "BlockStatement") {
      this.ctx.enterScope();
      let child = stmt.firstChild;
      if (child === null && stmt.body !== null) {
        child = stmt.body.firstChild;
      }
      while (child !== null) {
        if (this.builder.hasTerminated) break;
        this.lowerStatement(child);
        child = child.next;
      }
      this.ctx.exitScope();
      return;
    }

    if (t === "ExpressionStatement") {
      let expr = stmt.expression !== null ? stmt.expression : stmt.firstChild;
      this.ctx.lowerExpression(expr);
      return;
    }

    if (t === "VariableDeclaration") {
      let isUsing: boolean = stmt.kind === "using";
      let decl = stmt.firstChild;

      while (decl !== null) {
        let name: string = "";
        let typeStr: string = "i32";
        let structName: string = "";
        let isUnion: boolean = false;
        let isMap: boolean = false;

        if (decl.id !== null) {
          name = decl.id.name;
          if (decl.id.typeAnnotation !== null) {
            typeStr = this.ctx.typeLowerer.resolveType(decl.id.typeAnnotation);
            structName = this.ctx.typeLowerer.getStructName(decl.id.typeAnnotation);
            isUnion = this.ctx.typeLowerer.isUnionType(decl.id.typeAnnotation);
            if (structName === "Map" || structName === "Set") isMap = true;
            if (structName.length > 0 && this.ctx.monomorphizer.getTemplate(structName) !== null) {
              let tAnnotInner = decl.id.typeAnnotation.type === "TSTypeAnnotation" ? decl.id.typeAnnotation.typeAnnotation : decl.id.typeAnnotation;
              let tArgs = tAnnotInner !== null ? tAnnotInner.get("typeArguments") : null;
              if (tArgs === null && tAnnotInner !== null) tArgs = tAnnotInner.get("typeParameters");
              structName = this.ctx.ensureMonoClass(structName, tArgs);
            }
          }
        }

        let initVal: SSAValue = null;
        if (decl.init !== null) {
          if (decl.init.type === "ObjectExpression" && structName.length > 0) {
            initVal = this.ctx.lowerObjectExpression(decl.init, structName);
          } else {
            initVal = this.ctx.lowerExpression(decl.init);
          }
          if (structName.length === 0 && initVal !== null && initVal.structName.length > 0) {
            structName = initVal.structName;
          }
          if (initVal !== null && initVal.isUnion) isUnion = true;
          if (initVal !== null && initVal.isMap) isMap = true;
          if (decl.id !== null && decl.id.typeAnnotation === null) {
            if (decl.init.type === "BooleanLiteral" || (decl.init.type === "Literal" && decl.init.isLiteralBoolean)) {
              typeStr = "i1";
            } else if (initVal !== null && initVal.type.length > 0 && initVal.type !== "none") {
              typeStr = initVal.type;
            }
          }
          if (isUnion && initVal !== null && !initVal.isUnion) {
            initVal = this.ctx.typeLowerer.boxIntoUnion(this.builder, initVal);
            typeStr = "!llvm.ptr";
          }
        }

        let isArray: boolean = false;
        let isString: boolean = false;
        let isUnsigned: boolean = false;
        if (decl.id !== null && decl.id.typeAnnotation !== null) {
          isArray = this.ctx.typeLowerer.isArrayType(decl.id.typeAnnotation);
          isString = this.ctx.typeLowerer.isStringType(decl.id.typeAnnotation) || this.ctx.typeLowerer.isStringArrayType(decl.id.typeAnnotation);
          isUnsigned = this.ctx.typeLowerer.isUnsignedType(decl.id.typeAnnotation);
        }
        if (!isArray && initVal !== null && initVal.isArray) isArray = true;
        if (!isString && initVal !== null && initVal.isString) isString = true;
        let isArena: boolean = (initVal !== null && initVal.isArena) || structName === "Arena";
        let isPool: boolean = (initVal !== null && initVal.isPool) || structName === "Pool";
        let isFixedBuffer: boolean = (initVal !== null && initVal.isFixedBuffer) || structName === "FixedBuffer";
        let isChannel: boolean = (initVal !== null && initVal.isChannel) || structName === "Channel";
        if (structName === "Map" || structName === "Set") isMap = true;

        let gName = name;
        if (this.ctx.currentNamespacePrefix.length > 0 && this.ctx.globals.has(this.ctx.currentNamespacePrefix + "_" + name)) {
          gName = this.ctx.currentNamespacePrefix + "_" + name;
        }
        let resValStruct: string = "";
        if (initVal !== null && initVal.resultValueStruct.length > 0) {
          resValStruct = initVal.resultValueStruct;
        }
        let g = this.ctx.isTopLevelMain ? this.ctx.globals.get(gName) : null;
        if (g !== null && this.ctx.symbolTable.get(name) === null) {
          if (initVal !== null) {
            let addr = this.builder.nextSSA();
            this.builder.emit(addr + " = llvm.mlir.addressof " + g.globalSym + " : !llvm.ptr");
            let coerced = this.builder.coerceType(initVal, g.type);
            this.builder.store(new SSAValue(addr, "!llvm.ptr"), coerced);
            if (structName.length > 0) g.structName = structName;
            if (resValStruct.length > 0) g.resultValueStruct = resValStruct;
            if (isArray) g.isArray = true;
            if (isString) g.isString = true;
            if (isArena) g.isArena = true;
            if (isPool) g.isPool = true;
            if (isFixedBuffer) g.isFixedBuffer = true;
            if (isChannel) g.isChannel = true;
            if (isUnion) g.isUnion = true;
            if (isMap) g.isMap = true;
          }
        } else {
          let slot = this.builder.allocateStack(typeStr);
          this.ctx.symbolTable.set(name, slot.ptr, typeStr, structName, isArray, isString, isArena, isPool, isFixedBuffer, isChannel, isUnion, isMap, isUnsigned);
          if (resValStruct.length > 0) {
            let savedSym = this.ctx.symbolTable.get(name);
            if (savedSym !== null) savedSym.resultValueStruct = resValStruct;
          }
          if (initVal !== null) {
            let coerced = this.builder.coerceType(initVal, typeStr);
            this.builder.store(slot, coerced);
          }
          if (isUsing && typeStr === "!llvm.ptr" && this.ctx.scopeTop !== null) {
            this.ctx.scopeTop.addUsing(slot.ptr, structName, isArena, isPool, isFixedBuffer);
          }
        }

        decl = decl.next;
      }
      return;
    }

    if (t === "ReturnStatement") {
      let expectedRet: string = this.ctx.currentFunctionRetType;
      let retVal: SSAValue = null;
      if (stmt.argument !== null) {
        retVal = this.ctx.lowerExpression(stmt.argument);
        if (expectedRet.length > 0 && expectedRet !== "none" && retVal !== null) {
          if (retVal.type === "none" || retVal.ssa.length === 0) {
            retVal = this.builder.createConstant(0, expectedRet);
          } else if (retVal.type !== expectedRet) {
            retVal = this.builder.coerceType(retVal, expectedRet);
          }
        }
      } else if (expectedRet.length > 0 && expectedRet !== "none") {
        retVal = this.builder.createConstant(0, expectedRet);
      }
      this.ctx.cleanupAllScopes();
      if (!this.builder.hasTerminated) {
        if (expectedRet === "none") {
          this.builder.createReturn(null);
        } else {
          this.builder.createReturn(retVal);
        }
      }
      return;
    }

    if (t === "ThrowStatement") {
      let argVal: SSAValue = null;
      if (stmt.argument !== null) {
        argVal = this.ctx.lowerExpression(stmt.argument);
      } else {
        argVal = this.builder.createStringConstant("Error");
      }
      let excPtr = this.builder.coerceType(argVal, "!llvm.ptr");
      this.emitRethrow(excPtr);
      this.builder.emit("llvm.unreachable");
      this.builder.hasTerminated = true;
      return;
    }

    if (t === "TryStatement") {
      let isWasm: boolean = this.builder.targetInfo !== null && this.builder.targetInfo.isWasm;
      let tryBlock = stmt.get("block");
      let handler = stmt.get("handler");
      let finalizer = stmt.get("finalizer");
      let hasHandler: boolean = handler !== null;
      let hasFinally: boolean = finalizer !== null;

      if (isWasm) {
        if (tryBlock !== null) this.lowerStatement(tryBlock);
        if (hasFinally && !this.builder.hasTerminated) this.lowerStatement(finalizer);
        return;
      }

      let needSetjmp: boolean = hasHandler || (hasFinally && blockContainsThrow(tryBlock));
      if (!needSetjmp) {
        if (tryBlock !== null) this.lowerStatement(tryBlock);
        if (hasFinally && !this.builder.hasTerminated) this.lowerStatement(finalizer);
        return;
      }

      let jbAddr = this.builder.nextSSA();
      this.builder.emit(jbAddr + " = llvm.mlir.addressof @rts_current_jmpbuf : !llvm.ptr");
      let prevJb = this.builder.load(new SSAValue(jbAddr, "!llvm.ptr"), "!llvm.ptr");

      let curJb = this.emitSetjmpBufAlloc();
      this.builder.emit("llvm.store " + curJb.ptr + ", " + jbAddr + " : !llvm.ptr, !llvm.ptr");

      let sjRes = this.emitSetjmpCall(curJb);
      let c0 = this.builder.createConstant(0, "i32");
      let isNormal = this.builder.nextSSA();
      this.builder.emit(isNormal + " = arith.cmpi eq, " + sjRes.ssa + ", " + c0.ssa + " : i32");

      let tryLabel = this.builder.nextBlock("try_body");
      let catchLabel = this.builder.nextBlock("try_catch");
      let finallyLabel = this.builder.nextBlock("try_finally");
      let doneLabel = this.builder.nextBlock("try_done");

      let rethrowSlot = this.builder.allocateStack("i1");
      let excSlot = this.builder.allocateStack("!llvm.ptr");
      let falseC = this.builder.createConstant(0, "i1");
      let nullC = this.builder.createConstant(0, "!llvm.ptr");
      this.builder.store(rethrowSlot, falseC);
      this.builder.store(excSlot, nullC);

      this.builder.emit("cf.cond_br " + isNormal + ", " + tryLabel + ", " + catchLabel);

      // Try gövdesi
      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(tryLabel);
      this.ctx.enterScope();
      if (tryBlock !== null) this.lowerStatement(tryBlock);
      this.ctx.exitScope();
      // Normal çıkışta jmpbuf'ı finally'den önce geri yükle
      let jbRestore1 = this.builder.nextSSA();
      this.builder.emit(jbRestore1 + " = llvm.mlir.addressof @rts_current_jmpbuf : !llvm.ptr");
      this.builder.emit("llvm.store " + prevJb.ssa + ", " + jbRestore1 + " : !llvm.ptr, !llvm.ptr");
      if (!this.builder.hasTerminated) {
        this.builder.emit("cf.br " + (hasFinally ? finallyLabel : doneLabel));
      }

      // Catch (veya catch'siz throw-finally yakalayıcı)
      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(catchLabel);
      // Hata yolunda da jmpbuf'ı catch/finally gövdesinden önce geri yükle!
      let jbRestore2 = this.builder.nextSSA();
      this.builder.emit(jbRestore2 + " = llvm.mlir.addressof @rts_current_jmpbuf : !llvm.ptr");
      this.builder.emit("llvm.store " + prevJb.ssa + ", " + jbRestore2 + " : !llvm.ptr, !llvm.ptr");

      let excGlobal = this.builder.nextSSA();
      this.builder.emit(excGlobal + " = llvm.mlir.addressof @rts_current_exception : !llvm.ptr");
      let caughtExc = this.builder.load(new SSAValue(excGlobal, "!llvm.ptr"), "!llvm.ptr");

      if (hasHandler) {
        this.ctx.enterScope();
        let param = handler.get("param");
        if (param !== null && param.name.length > 0) {
          let eSlot = this.builder.allocateStack("!llvm.ptr");
          this.builder.store(eSlot, caughtExc);
          this.ctx.symbolTable.set(param.name, eSlot.ptr, "!llvm.ptr", "", false, true, false, false, false, false, false, false, false);
        }
        let hBody = handler.get("body");
        if (hBody !== null) this.lowerStatement(hBody);
        this.ctx.exitScope();
      } else {
        let trueC = this.builder.createConstant(1, "i1");
        this.builder.store(rethrowSlot, trueC);
        this.builder.store(excSlot, caughtExc);
      }

      if (!this.builder.hasTerminated) {
        this.builder.emit("cf.br " + (hasFinally ? finallyLabel : doneLabel));
      }

      if (hasFinally) {
        this.builder.hasTerminated = false;
        this.builder.emitBlockLabel(finallyLabel);
        this.lowerStatement(finalizer);
        if (!this.builder.hasTerminated) {
          let shouldRethrow = this.builder.load(rethrowSlot, "i1");
          let rethrowLbl = this.builder.nextBlock("finally_rethrow");
          this.builder.emit("cf.cond_br " + shouldRethrow.ssa + ", " + rethrowLbl + ", " + doneLabel);
          this.builder.emitBlockLabel(rethrowLbl);
          let savedExc = this.builder.load(excSlot, "!llvm.ptr");
          this.emitRethrow(savedExc);
          this.builder.emit("llvm.unreachable");
        }
      }

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(doneLabel);
      return;
    }

    if (t === "BreakStatement") {
      let targetLoop: LoopContext = this.currentLoop;
      if (stmt.get("label") !== null) {
        let lbl: string = stmt.get("label").name;
        if (lbl.length > 0) targetLoop = this.findLoopByLabel(lbl);
      }
      if (targetLoop !== null) {
        let sc = this.ctx.scopeTop;
        while (sc !== null && sc !== targetLoop.scopeMark) {
          this.ctx.emitScopeCleanup(sc);
          sc = sc.parent;
        }
        this.builder.emit("cf.br " + targetLoop.exitLabel);
        this.builder.hasTerminated = true;
      }
      return;
    }

    if (t === "ContinueStatement") {
      let targetLoop: LoopContext = this.currentLoop;
      if (stmt.get("label") !== null) {
        let lbl: string = stmt.get("label").name;
        if (lbl.length > 0) targetLoop = this.findLoopByLabel(lbl);
      }
      if (targetLoop !== null) {
        let sc = this.ctx.scopeTop;
        while (sc !== null && sc !== targetLoop.scopeMark) {
          this.ctx.emitScopeCleanup(sc);
          sc = sc.parent;
        }
        this.builder.emit("cf.br " + targetLoop.updateLabel);
        this.builder.hasTerminated = true;
      }
      return;
    }

    if (t === "LabeledStatement") {
      let lblNode = stmt.get("label");
      let lblName: string = lblNode !== null ? lblNode.name : "";
      let inner = stmt.body;
      if (inner !== null && (inner.type === "ForStatement" || inner.type === "WhileStatement" || inner.type === "DoWhileStatement" || inner.type === "ForOfStatement" || inner.type === "ForInStatement")) {
        let prevPending: string = this.pendingLoopLabel;
        this.pendingLoopLabel = lblName;
        this.lowerStatement(inner);
        this.pendingLoopLabel = prevPending;
      } else if (inner !== null) {
        let exitLabel = this.builder.nextBlock("lbl_exit");
        this.currentLoop = new LoopContext(exitLabel, exitLabel, this.currentLoop, lblName, this.ctx.scopeTop);
        this.lowerStatement(inner);
        this.currentLoop = this.currentLoop.prev;
        if (!this.builder.hasTerminated) {
          this.builder.emit("cf.br " + exitLabel);
        }
        this.builder.hasTerminated = false;
        this.builder.emitBlockLabel(exitLabel);
      }
      return;
    }

    if (t === "IfStatement") {
      let testVal = this.ctx.lowerExpression(stmt.test);
      let testCond = this.builder.ensureConditionI1(testVal);
      let thenLabel = this.builder.nextBlock("then");
      let elseLabel = this.builder.nextBlock("else");
      let mergeLabel = this.builder.nextBlock("merge");

      let hasElse: boolean = stmt.alternate !== null;
      let targetElse: string = hasElse ? elseLabel : mergeLabel;

      this.builder.emit("cf.cond_br " + testCond.ssa + ", " + thenLabel + ", " + targetElse);

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(thenLabel);
      // instanceof ve type predicate tip daraltma (narrowing):
      // if (x instanceof Sub) { x.subMethod(); } veya if (isPaladin(x)) { x.smite(); }
      let narrowedName: string = "";
      let prevStructName: string = "";
      if (stmt.test !== null) {
        if (stmt.test.type === "BinaryExpression" && stmt.test.operator === "instanceof") {
          if (stmt.test.left !== null && stmt.test.left.type === "Identifier" && stmt.test.right !== null) {
            let tName: string = stmt.test.right.type === "Identifier" ? stmt.test.right.name : this.ctx.extractMemberChainStr(stmt.test.right);
            if (!this.ctx.classRegistry.has(tName) && this.ctx.currentNamespacePrefix.length > 0) {
              tName = this.ctx.currentNamespacePrefix + "_" + tName;
            }
            let nSym = this.ctx.symbolTable.get(stmt.test.left.name);
            if (nSym !== null && this.ctx.classRegistry.has(tName)) {
              narrowedName = stmt.test.left.name;
              prevStructName = nSym.structName;
              nSym.structName = tName;
            }
          }
        } else if (stmt.test.type === "CallExpression" && stmt.test.callee !== null && stmt.test.callee.type === "Identifier" && stmt.test.firstChild !== null && stmt.test.firstChild.type === "Identifier") {
          let predSig = this.ctx.funcRegistry.get(stmt.test.callee.name);
          if (predSig !== null && predSig.predicateTargetClass.length > 0) {
            let nSym = this.ctx.symbolTable.get(stmt.test.firstChild.name);
            if (nSym !== null) {
              narrowedName = stmt.test.firstChild.name;
              prevStructName = nSym.structName;
              nSym.structName = predSig.predicateTargetClass;
            }
          }
        }
      }
      this.lowerStatement(stmt.consequent);
      if (narrowedName.length > 0) {
        let nSymRestore = this.ctx.symbolTable.get(narrowedName);
        if (nSymRestore !== null) nSymRestore.structName = prevStructName;
      }
      if (!this.builder.hasTerminated) {
        this.builder.emit("cf.br " + mergeLabel);
      }

      if (hasElse) {
        this.builder.hasTerminated = false;
        this.builder.emitBlockLabel(elseLabel);
        this.lowerStatement(stmt.alternate);
        if (!this.builder.hasTerminated) {
          this.builder.emit("cf.br " + mergeLabel);
        }
      }

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(mergeLabel);
      return;
    }

    if (t === "WhileStatement") {
      let condLabel = this.builder.nextBlock("while_cond");
      let bodyLabel = this.builder.nextBlock("while_body");
      let exitLabel = this.builder.nextBlock("while_exit");

      let lbl: string = this.pendingLoopLabel;
      this.pendingLoopLabel = "";
      this.currentLoop = new LoopContext(exitLabel, condLabel, this.currentLoop, lbl, this.ctx.scopeTop);

      this.builder.emit("cf.br " + condLabel);
      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(condLabel);

      let testVal = this.ctx.lowerExpression(stmt.test);
      let testCond = this.builder.ensureConditionI1(testVal);
      this.builder.emit("cf.cond_br " + testCond.ssa + ", " + bodyLabel + ", " + exitLabel);

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(bodyLabel);
      this.lowerStatement(stmt.body);
      if (!this.builder.hasTerminated) {
        this.builder.emit("cf.br " + condLabel);
      }

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(exitLabel);
      this.currentLoop = this.currentLoop.prev;
      return;
    }

    if (t === "DoWhileStatement") {
      let bodyLabel = this.builder.nextBlock("do_body");
      let condLabel = this.builder.nextBlock("do_cond");
      let exitLabel = this.builder.nextBlock("do_exit");

      let lbl: string = this.pendingLoopLabel;
      this.pendingLoopLabel = "";
      this.currentLoop = new LoopContext(exitLabel, condLabel, this.currentLoop, lbl, this.ctx.scopeTop);

      this.builder.emit("cf.br " + bodyLabel);
      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(bodyLabel);
      this.lowerStatement(stmt.body);
      if (!this.builder.hasTerminated) {
        this.builder.emit("cf.br " + condLabel);
      }

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(condLabel);
      let testVal = this.ctx.lowerExpression(stmt.test);
      let testCond = this.builder.ensureConditionI1(testVal);
      this.builder.emit("cf.cond_br " + testCond.ssa + ", " + bodyLabel + ", " + exitLabel);

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(exitLabel);
      this.currentLoop = this.currentLoop.prev;
      return;
    }

    if (t === "ForStatement") {
      if (stmt.init !== null) {
        if (stmt.init.type === "VariableDeclaration") {
          this.lowerStatement(stmt.init);
        } else {
          this.ctx.lowerExpression(stmt.init);
        }
      }

      let condLabel = this.builder.nextBlock("for_cond");
      let bodyLabel = this.builder.nextBlock("for_body");
      let updateLabel = this.builder.nextBlock("for_update");
      let exitLabel = this.builder.nextBlock("for_exit");

      let lbl: string = this.pendingLoopLabel;
      this.pendingLoopLabel = "";
      this.currentLoop = new LoopContext(exitLabel, updateLabel, this.currentLoop, lbl, this.ctx.scopeTop);

      this.builder.emit("cf.br " + condLabel);
      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(condLabel);

      if (stmt.test !== null) {
        let testVal = this.ctx.lowerExpression(stmt.test);
        let testCond = this.builder.ensureConditionI1(testVal);
        this.builder.emit("cf.cond_br " + testCond.ssa + ", " + bodyLabel + ", " + exitLabel);
      } else {
        this.builder.emit("cf.br " + bodyLabel);
      }

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(bodyLabel);
      this.lowerStatement(stmt.body);
      if (!this.builder.hasTerminated) {
        this.builder.emit("cf.br " + updateLabel);
      }

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(updateLabel);
      if (stmt.update !== null) {
        this.ctx.lowerExpression(stmt.update);
      }
      this.builder.emit("cf.br " + condLabel);

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(exitLabel);
      this.currentLoop = this.currentLoop.prev;
      return;
    }

    if (t === "ForOfStatement" || t === "ForInStatement") {
      let arrVal = this.ctx.lowerExpression(stmt.right);
      let isForIn: boolean = t === "ForInStatement";
      let arrLen = this.builder.nextSSA();
      this.builder.emit(arrLen + " = llvm.load " + arrVal.ssa + " : !llvm.ptr -> i64");

      let idxSlot = this.builder.allocateStack("i64");
      let c0 = this.builder.createConstant(0, "i64");
      let c1 = this.builder.createConstant(1, "i64");
      this.builder.store(idxSlot, c0);

      let varName: string = "";
      let left = stmt.left;
      if (left !== null) {
        if (left.type === "VariableDeclaration" && left.firstChild !== null && left.firstChild.id !== null) {
          varName = left.firstChild.id.name;
        } else if (left.type === "Identifier") {
          varName = left.name;
        }
      }

      let elemType: string = isForIn ? "i64" : (arrVal.isString ? "!llvm.ptr" : "f64");
      let varSlot = this.builder.allocateStack(elemType);
      if (varName.length > 0) {
        this.ctx.symbolTable.set(varName, varSlot.ptr, elemType, "", false, !isForIn && arrVal.isString, false, false, false, false, false, false, false);
      }

      let condLabel = this.builder.nextBlock("forof_cond");
      let bodyLabel = this.builder.nextBlock("forof_body");
      let updateLabel = this.builder.nextBlock("forof_upd");
      let exitLabel = this.builder.nextBlock("forof_exit");

      let lbl: string = this.pendingLoopLabel;
      this.pendingLoopLabel = "";
      this.currentLoop = new LoopContext(exitLabel, updateLabel, this.currentLoop, lbl, this.ctx.scopeTop);

      this.builder.emit("cf.br " + condLabel);
      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(condLabel);
      let curIdx = this.builder.load(idxSlot, "i64");
      let cmp = this.builder.nextSSA();
      this.builder.emit(cmp + " = arith.cmpi slt, " + curIdx.ssa + ", " + arrLen + " : i64");
      this.builder.emit("cf.cond_br " + cmp + ", " + bodyLabel + ", " + exitLabel);

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(bodyLabel);
      if (isForIn) {
        this.builder.store(varSlot, curIdx);
      } else {
        let realIdx = this.builder.createArithmetic("+", curIdx, c1);
        let elemPtr = this.builder.nextSSA();
        this.builder.emit(elemPtr + " = llvm.getelementptr " + arrVal.ssa + "[" + realIdx.ssa + "] : (!llvm.ptr, i64) -> !llvm.ptr, " + elemType);
        let elem = this.builder.load(new SSAValue(elemPtr, "!llvm.ptr"), elemType);
        this.builder.store(varSlot, elem);
      }
      this.lowerStatement(stmt.body);
      if (!this.builder.hasTerminated) {
        this.builder.emit("cf.br " + updateLabel);
      }

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(updateLabel);
      let curIdx2 = this.builder.load(idxSlot, "i64");
      let nextIdx = this.builder.createArithmetic("+", curIdx2, c1);
      this.builder.store(idxSlot, nextIdx);
      this.builder.emit("cf.br " + condLabel);

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(exitLabel);
      this.currentLoop = this.currentLoop.prev;
      return;
    }

    if (t === "SwitchStatement") {
      let disc = this.ctx.lowerExpression(stmt.get("discriminant"));
      let cases = stmt.get("cases");
      let exitLabel = this.builder.nextBlock("sw_exit");
      let prevLoop = this.currentLoop;
      this.currentLoop = new LoopContext(exitLabel, prevLoop !== null ? prevLoop.updateLabel : exitLabel, prevLoop, "", this.ctx.scopeTop);

      if (cases !== null) {
        let count: number = cases.size();
        let defaultIdx: number = -1;
        for (let i: number = 0; i < count; i++) {
          let c = cases.at(i);
          if (c !== null && c.test === null) {
            defaultIdx = i;
          }
        }

        let matchedSlot = this.builder.allocateStack("i1");
        let falseC = this.builder.createConstant(0, "i1");
        this.builder.store(matchedSlot, falseC);

        for (let i: number = 0; i < count; i++) {
          if (this.builder.hasTerminated) break;
          let c = cases.at(i);
          if (c === null || c.test === null) continue;
          let testVal = this.ctx.lowerExpression(c.test);
          let eq = this.builder.createComparison("===", disc, testVal);
          let already = this.builder.load(matchedSlot, "i1");
          let shouldRun = this.builder.nextSSA();
          this.builder.emit(shouldRun + " = arith.ori " + already.ssa + ", " + eq.ssa + " : i1");
          let bodyLbl = this.builder.nextBlock("sw_case");
          let nextLbl = this.builder.nextBlock("sw_next");
          this.builder.emit("cf.cond_br " + shouldRun + ", " + bodyLbl + ", " + nextLbl);
          this.builder.hasTerminated = false;
          this.builder.emitBlockLabel(bodyLbl);
          let trueC = this.builder.createConstant(1, "i1");
          this.builder.store(matchedSlot, trueC);
          let consArr = c.get("consequent");
          if (consArr !== null) {
            let cs = consArr.size();
            for (let k: number = 0; k < cs; k++) {
              if (this.builder.hasTerminated) break;
              this.lowerStatement(consArr.at(k));
            }
          }
          if (!this.builder.hasTerminated) {
            this.builder.emit("cf.br " + nextLbl);
          }
          this.builder.hasTerminated = false;
          this.builder.emitBlockLabel(nextLbl);
        }

        if (defaultIdx >= 0 && !this.builder.hasTerminated) {
          let defCase = cases.at(defaultIdx);
          let already = this.builder.load(matchedSlot, "i1");
          let defLbl = this.builder.nextBlock("sw_default");
          this.builder.emit("cf.cond_br " + already.ssa + ", " + exitLabel + ", " + defLbl);
          this.builder.hasTerminated = false;
          this.builder.emitBlockLabel(defLbl);
          let consArr = defCase.get("consequent");
          if (consArr !== null) {
            let cs = consArr.size();
            for (let k: number = 0; k < cs; k++) {
              if (this.builder.hasTerminated) break;
              this.lowerStatement(consArr.at(k));
            }
          }
          if (!this.builder.hasTerminated) {
            this.builder.emit("cf.br " + exitLabel);
          }
        } else if (!this.builder.hasTerminated) {
          this.builder.emit("cf.br " + exitLabel);
        }
      } else {
        this.builder.emit("cf.br " + exitLabel);
      }

      this.builder.hasTerminated = false;
      this.builder.emitBlockLabel(exitLabel);
      this.currentLoop = prevLoop;
      return;
    }
  }
}
