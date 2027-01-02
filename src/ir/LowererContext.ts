// stage1/src/ir/LowererContext.ts
// Paylaşılan lowering bağlamı; ASTLowerer <-> lowerers/* import döngülerini kırmak için kullanılır.

import { ASTNode } from "../frontend/ASTNode.ts";
import { MLIRBuilder, SSAValue } from "./MLIRBuilder.ts";
import {
  ClassRegistry,
  SymbolTable,
  GlobalRegistry,
  FunctionRegistry,
  SpawnRunnerInfo,
  VCallRouterRegistry,
  EnumRegistry
} from "./LowererTypes.ts";
import { TypeLowerer } from "./lowerers/TypeLowerer.ts";
import { LambdaLifter } from "../frontend/LambdaLifter.ts";
import { Monomorphizer, TypeSubstMap } from "../frontend/Monomorphizer.ts";
import { DiagnosticReporter } from "../diagnostics.ts";

export class UsingEntry {
  ptrSSA: string;
  structName: string;
  isArena: boolean;
  isPool: boolean;
  isFixedBuffer: boolean;
  next: UsingEntry;

  constructor(ptrSSA: string, structName: string, isArena: boolean, isPool: boolean, isFixedBuffer: boolean) {
    this.ptrSSA = ptrSSA;
    this.structName = structName;
    this.isArena = isArena;
    this.isPool = isPool;
    this.isFixedBuffer = isFixedBuffer;
    this.next = null;
  }
}

export class ScopeFrame {
  prevJmpBufSSA: string;
  hasJmpBufRestore: boolean;
  usingsHead: UsingEntry;
  parent: ScopeFrame;

  constructor(parent: ScopeFrame) {
    this.prevJmpBufSSA = "";
    this.hasJmpBufRestore = false;
    this.usingsHead = null;
    this.parent = parent;
  }

  addUsing(ptrSSA: string, structName: string, isArena: boolean, isPool: boolean, isFixedBuffer: boolean): void {
    let e = new UsingEntry(ptrSSA, structName, isArena, isPool, isFixedBuffer);
    e.next = this.usingsHead; // LIFO sırası için başa ekle
    this.usingsHead = e;
  }
}

export class LowererContext {
  builder: MLIRBuilder;
  symbolTable: SymbolTable;
  globals: GlobalRegistry;
  funcRegistry: FunctionRegistry;
  classRegistry: ClassRegistry;
  vcallRouters: VCallRouterRegistry;
  enums: EnumRegistry;
  typeLowerer: TypeLowerer;
  lambdaLifter: LambdaLifter;
  monomorphizer: Monomorphizer;
  activeTypeSubst: TypeSubstMap;
  currentFunctionRetType: string;
  currentNamespacePrefix: string;
  currentClassName: string;
  isTopLevelMain: boolean;
  firstSpawnRunner: SpawnRunnerInfo;
  scopeTop: ScopeFrame;
  debugReporter: DiagnosticReporter;
  currentFilePath: string;

  constructor(builder: MLIRBuilder) {
    this.builder = builder;
    this.symbolTable = new SymbolTable();
    this.globals = new GlobalRegistry();
    this.funcRegistry = new FunctionRegistry();
    this.classRegistry = new ClassRegistry();
    this.vcallRouters = new VCallRouterRegistry();
    this.enums = new EnumRegistry();
    this.typeLowerer = new TypeLowerer();
    this.lambdaLifter = new LambdaLifter();
    this.monomorphizer = new Monomorphizer();
    this.activeTypeSubst = null;
    this.currentFunctionRetType = "";
    this.currentNamespacePrefix = "";
    this.currentClassName = "";
    this.isTopLevelMain = false;
    this.firstSpawnRunner = null;
    this.scopeTop = null;
    this.debugReporter = null;
    this.currentFilePath = "";
  }

  setNodeLoc(node: ASTNode): void {
    if (!this.builder.debugEnabled || this.debugReporter === null || node === null || this.currentFilePath.length === 0) {
      return;
    }
    let startNode = node.get("start");
    if (startNode === null) return;
    let offset: number = startNode.asNumber();
    let line: i32 = this.debugReporter.computeLineCol(this.currentFilePath, offset) as i32;
    let col: i32 = this.debugReporter.computeCol(this.currentFilePath, offset) as i32;
    this.builder.setDebugLoc(this.currentFilePath, line, col);
  }

  enterScope(): void {
    this.scopeTop = new ScopeFrame(this.scopeTop);
  }

  emitScopeCleanup(frame: ScopeFrame): void {
    if (frame === null) return;
    // Önce rts_current_jmpbuf geri yüklenir (deferral/finally içinde throw olursa dış catch'e gitsin)
    if (frame.hasJmpBufRestore && frame.prevJmpBufSSA.length > 0) {
      let gAddr = this.builder.nextSSA();
      this.builder.emit(gAddr + " = llvm.mlir.addressof @rts_current_jmpbuf : !llvm.ptr");
      this.builder.emit("llvm.store " + frame.prevJmpBufSSA + ", " + gAddr + " : !llvm.ptr, !llvm.ptr");
    }
    // LIFO sırasıyla using kaynaklarını rype.using op'u ile serbest bırak
    // (convert-rype-to-llvm null-guard + func.call @<dispose_fn> olarak indirir)
    let u = frame.usingsHead;
    while (u !== null) {
      let loaded = this.builder.load(new SSAValue(u.ptrSSA, "!llvm.ptr"), "!llvm.ptr");
      if (u.isArena) {
        this.builder.emit('"rype.using"(' + loaded.ssa + ') {dispose_fn = "rts_arena_destroy", class_name = "Arena"} : (!llvm.ptr) -> ()');
      } else if (u.isPool) {
        this.builder.emit('"rype.using"(' + loaded.ssa + ') {dispose_fn = "rts_pool_destroy", class_name = "Pool"} : (!llvm.ptr) -> ()');
      } else if (u.isFixedBuffer) {
        this.builder.emit('"rype.using"(' + loaded.ssa + ') {dispose_fn = "rts_fixed_buffer_destroy", class_name = "FixedBuffer"} : (!llvm.ptr) -> ()');
      } else if (u.structName.length > 0) {
        let dispFn = u.structName + "_dispose";
        let escCls = this.builder.escapeMlirLocPath(u.structName);
        if (this.funcRegistry.get(dispFn) !== null) {
          let escDisp = this.builder.escapeMlirLocPath(dispFn);
          this.builder.emit('"rype.using"(' + loaded.ssa + ') {dispose_fn = "' + escDisp + '", class_name = "' + escCls + '"} : (!llvm.ptr) -> ()');
        } else {
          let destFn = u.structName + "_destroy";
          if (this.funcRegistry.get(destFn) !== null) {
            let escDest = this.builder.escapeMlirLocPath(destFn);
            this.builder.emit('"rype.using"(' + loaded.ssa + ') {dispose_fn = "' + escDest + '", class_name = "' + escCls + '"} : (!llvm.ptr) -> ()');
          }
        }
      }
      u = u.next;
    }
  }

  exitScope(): void {
    if (this.scopeTop === null) return;
    let frame = this.scopeTop;
    this.scopeTop = frame.parent;
    if (!this.builder.hasTerminated) {
      this.emitScopeCleanup(frame);
    }
  }

  cleanupAllScopes(): void {
    let curr = this.scopeTop;
    while (curr !== null) {
      this.emitScopeCleanup(curr);
      curr = curr.parent;
    }
  }

  extractMemberChainStr(node: ASTNode): string {
    if (node === null) return "";
    if (node.type === "Identifier") {
      return node.name;
    }
    if (node.type === "MemberExpression" && !node.computed) {
      let baseStr = this.extractMemberChainStr(node.object);
      if (baseStr.length > 0) {
        let prop = node.property !== null ? node.property.name : "";
        if (prop.length > 0) {
          return baseStr + "_" + prop;
        }
      }
    }
    return "";
  }

  registerSpawnRunner(targetFnName: string, runnerName: string, hasArg: boolean, argType: string): void {
    let curr = this.firstSpawnRunner;
    while (curr !== null) {
      if (curr.targetFnName === targetFnName) return;
      curr = curr.next;
    }
    let node = new SpawnRunnerInfo(targetFnName, runnerName, hasArg, argType);
    node.next = this.firstSpawnRunner;
    this.firstSpawnRunner = node;
  }

  // Alt sınıf (ASTLowering) tarafından override edilen dispatch kancaları
  lowerExpression(expr: ASTNode): SSAValue {
    return null;
  }

  lowerObjectExpression(expr: ASTNode, targetStructName: string): SSAValue {
    return null;
  }

  ensureMonoFunction(fnName: string, typeArgsNode: ASTNode): string {
    return fnName;
  }

  ensureMonoClass(className: string, typeArgsNode: ASTNode): string {
    return className;
  }

  lowerCallExpression(expr: ASTNode): SSAValue {
    return null;
  }

  lowerNew(expr: ASTNode, className: string): SSAValue {
    return null;
  }

  tryLowerSIMDCall(expr: ASTNode): SSAValue {
    return null;
  }
}
