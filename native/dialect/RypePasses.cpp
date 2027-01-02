// native/dialect/RypePasses.cpp
#include "RypePasses.h"
#include "RypeOps.h"

#include "mlir/Dialect/Arith/IR/Arith.h"
#include "mlir/Dialect/Func/IR/FuncOps.h"
#include "mlir/Dialect/LLVMIR/LLVMDialect.h"
#include "mlir/Dialect/SCF/IR/SCF.h"
#include "mlir/IR/Builders.h"
#include "mlir/IR/BuiltinOps.h"
#include "mlir/IR/SymbolTable.h"
#include "mlir/Pass/Pass.h"
#include "mlir/Pass/PassRegistry.h"
#include "llvm/ADT/DenseSet.h"
#include "llvm/ADT/SmallVector.h"
#include "llvm/ADT/StringRef.h"

#include <string>

namespace mlir::rype {

namespace {

// === Ortak Yardımcılar ===

static ::llvm::StringRef resolveSingleClassFromValue(::mlir::Value val,
                                                     unsigned depth = 0) {
  if (!val || depth > 8) return "";

  if (auto newOp = val.getDefiningOp<NewOp>()) {
    if (auto cls = newOp.getClassNameAttr()) return cls.getValue();
    return "";
  }

  if (auto castOp = val.getDefiningOp<::mlir::LLVM::BitcastOp>()) {
    return resolveSingleClassFromValue(castOp.getArg(), depth + 1);
  }

  if (auto loadOp = val.getDefiningOp<::mlir::LLVM::LoadOp>()) {
    ::mlir::Value addr = loadOp.getAddr();
    auto allocaOp = addr.getDefiningOp<::mlir::LLVM::AllocaOp>();
    if (!allocaOp) return "";

    ::llvm::StringRef uniqueClass = "";
    bool sawStore = false;
    for (::mlir::Operation *user : allocaOp.getRes().getUsers()) {
      if (::llvm::isa<::mlir::LLVM::LoadOp>(user)) continue;
      if (auto storeOp = ::llvm::dyn_cast<::mlir::LLVM::StoreOp>(user)) {
        if (storeOp.getAddr() != allocaOp.getRes()) return "";
        ::llvm::StringRef srcCls =
            resolveSingleClassFromValue(storeOp.getValue(), depth + 1);
        if (srcCls.empty()) return "";
        if (!sawStore) {
          uniqueClass = srcCls;
          sawStore = true;
        } else if (uniqueClass != srcCls) {
          return "";
        }
        continue;
      }
      // Alloca adresi başka bir işleme gidiyorsa güvenli değil.
      return "";
    }
    return sawStore ? uniqueClass : ::llvm::StringRef("");
  }

  return "";
}

static bool canBlockReachSelf(::mlir::Block *target) {
  if (!target) return false;
  ::llvm::SmallVector<::mlir::Block *, 16> worklist;
  ::llvm::DenseSet<::mlir::Block *> visited;
  for (::mlir::Block *succ : target->getSuccessors()) {
    worklist.push_back(succ);
  }
  while (!worklist.empty()) {
    ::mlir::Block *curr = worklist.pop_back_val();
    if (curr == target) return true;
    if (!visited.insert(curr).second) continue;
    for (::mlir::Block *succ : curr->getSuccessors()) {
      worklist.push_back(succ);
    }
  }
  return false;
}

static bool isInsideLoop(::mlir::Operation *op) {
  ::mlir::Operation *curr = op->getParentOp();
  while (curr && !::llvm::isa<::mlir::func::FuncOp, ::mlir::LLVM::LLVMFuncOp,
                              ::mlir::ModuleOp>(curr)) {
    if (::llvm::isa<::mlir::scf::WhileOp, ::mlir::scf::ForOp,
                    ::mlir::scf::ParallelOp>(curr)) {
      return true;
    }
    curr = curr->getParentOp();
  }
  // CFG (cf.br / cf.cond_br) döngü kontrolü
  if (canBlockReachSelf(op->getBlock())) {
    return true;
  }
  return false;
}

// Yerel bir llvm.alloca yuvasının adresinin kaçıp kaçmadığını kontrol eder.
static bool isLocalNonEscapingAlloca(::mlir::LLVM::AllocaOp allocaOp) {
  if (!allocaOp) return false;
  for (::mlir::Operation *user : allocaOp.getRes().getUsers()) {
    if (::llvm::isa<::mlir::LLVM::LoadOp>(user)) continue;
    if (auto storeOp = ::llvm::dyn_cast<::mlir::LLVM::StoreOp>(user)) {
      // Yuvanın içine yazmak güvenlidir; yuvanın adresini başka yere yazmak kaçıştır.
      if (storeOp.getAddr() == allocaOp.getRes() &&
          storeOp.getValue() != allocaOp.getRes()) {
        continue;
      }
      return false;
    }
    return false;
  }
  return true;
}

static bool doesValueEscape(::mlir::Value root,
                            ::mlir::SymbolTable &symTable,
                            ::llvm::DenseSet<::mlir::Operation *> &activeFns,
                            unsigned depth) {
  ::llvm::SmallVector<::mlir::Value, 16> worklist;
  ::llvm::DenseSet<::mlir::Value> visitedVals;
  worklist.push_back(root);

  while (!worklist.empty()) {
    ::mlir::Value val = worklist.pop_back_val();
    if (!visitedVals.insert(val).second) continue;

    for (::mlir::OpOperand &use : val.getUses()) {
      ::mlir::Operation *user = use.getOwner();

      if (::llvm::isa<::mlir::LLVM::LoadOp>(user)) {
        continue;
      }

      if (auto gep = ::llvm::dyn_cast<::mlir::LLVM::GEPOp>(user)) {
        if (use.getOperandNumber() == 0) {
          worklist.push_back(gep.getResult());
          continue;
        }
        return true;
      }

      if (auto cast = ::llvm::dyn_cast<::mlir::LLVM::BitcastOp>(user)) {
        worklist.push_back(cast.getResult());
        continue;
      }

      if (auto store = ::llvm::dyn_cast<::mlir::LLVM::StoreOp>(user)) {
        // Nesnenin içine yazmak (dest operand == 1) güvenli.
        if (use.getOperandNumber() == 1) {
          continue;
        }
        // Yerel, adresi kaçmayan bir pointer slotuna yazılıyorsa tüm yüklemelerini izle.
        if (auto slot = store.getAddr().getDefiningOp<::mlir::LLVM::AllocaOp>()) {
          if (isLocalNonEscapingAlloca(slot)) {
            for (::mlir::Operation *slotUser : slot.getRes().getUsers()) {
              if (auto ld = ::llvm::dyn_cast<::mlir::LLVM::LoadOp>(slotUser)) {
                worklist.push_back(ld.getRes());
              }
            }
            continue;
          }
        }
        // Global, struct alanı veya bilinmeyen bir adrese yazılıyor -> kaçar.
        return true;
      }

      if (::llvm::isa<::mlir::func::ReturnOp, ::mlir::LLVM::ReturnOp>(user)) {
        return true;
      }

      if (auto call = ::llvm::dyn_cast<::mlir::func::CallOp>(user)) {
        if (depth >= 4) return true;
        auto calleeName = call.getCallee();
        if (calleeName == "free" || calleeName == "rts_chan_send" ||
            calleeName == "pthread_create") {
          return true;
        }
        auto calleeFn = symTable.lookup<::mlir::func::FuncOp>(calleeName);
        if (!calleeFn || calleeFn.isDeclaration()) return true;
        if (activeFns.contains(calleeFn.getOperation())) return true;
        unsigned argIdx = use.getOperandNumber();
        if (argIdx >= calleeFn.getNumArguments()) return true;

        activeFns.insert(calleeFn.getOperation());
        bool escapesInCallee = doesValueEscape(
            calleeFn.getArgument(argIdx), symTable, activeFns, depth + 1);
        activeFns.erase(calleeFn.getOperation());
        if (escapesInCallee) return true;
        continue;
      }

      // Bilinmeyen tüm kullanımlar (rype.vcall, llvm.call, scf.yield, cf.br vb.) muhafazakar olarak kaçış sayılır.
      return true;
    }
  }

  return false;
}

static ::mlir::LLVM::LLVMFuncOp ensureMallocDecl(::mlir::ModuleOp module,
                                                 ::mlir::Location loc) {
  if (auto existing =
          module.lookupSymbol<::mlir::LLVM::LLVMFuncOp>("malloc")) {
    return existing;
  }
  ::mlir::OpBuilder builder(module.getBody(), module.getBody()->begin());
  auto i64Ty = builder.getI64Type();
  auto ptrTy = ::mlir::LLVM::LLVMPointerType::get(builder.getContext());
  auto fnTy = ::mlir::LLVM::LLVMFunctionType::get(ptrTy, {i64Ty}, false);
  auto fn = ::mlir::LLVM::LLVMFuncOp::create(builder, loc, "malloc", fnTy);
  fn.setLinkage(::mlir::LLVM::Linkage::External);
  return fn;
}

static ::mlir::Value convertPayloadToI64(::mlir::OpBuilder &builder,
                                         ::mlir::Location loc,
                                         ::mlir::Value val) {
  ::mlir::Type ty = val.getType();
  auto i64Ty = builder.getI64Type();
  if (auto it = ::llvm::dyn_cast<::mlir::IntegerType>(ty)) {
    if (it.getWidth() == 64) return val;
    return ::mlir::arith::ExtUIOp::create(builder, loc, i64Ty, val);
  }
  if (::llvm::isa<::mlir::Float32Type>(ty)) {
    auto f64Ty = builder.getF64Type();
    ::mlir::Value ext = ::mlir::arith::ExtFOp::create(builder, loc, f64Ty, val);
    return ::mlir::LLVM::BitcastOp::create(builder, loc, i64Ty, ext);
  }
  if (::llvm::isa<::mlir::Float64Type>(ty)) {
    return ::mlir::LLVM::BitcastOp::create(builder, loc, i64Ty, val);
  }
  if (::llvm::isa<::mlir::LLVM::LLVMPointerType>(ty)) {
    return ::mlir::LLVM::PtrToIntOp::create(builder, loc, i64Ty, val);
  }
  return val;
}

static ::mlir::Value convertI64ToPayload(::mlir::OpBuilder &builder,
                                         ::mlir::Location loc,
                                         ::mlir::Value i64Val,
                                         ::mlir::Type targetTy) {
  if (auto it = ::llvm::dyn_cast<::mlir::IntegerType>(targetTy)) {
    if (it.getWidth() == 64) return i64Val;
    return ::mlir::arith::TruncIOp::create(builder, loc, targetTy, i64Val);
  }
  if (::llvm::isa<::mlir::Float64Type>(targetTy)) {
    return ::mlir::LLVM::BitcastOp::create(builder, loc, targetTy, i64Val);
  }
  if (::llvm::isa<::mlir::Float32Type>(targetTy)) {
    auto f64Ty = builder.getF64Type();
    ::mlir::Value f64Val =
        ::mlir::LLVM::BitcastOp::create(builder, loc, f64Ty, i64Val);
    return ::mlir::arith::TruncFOp::create(builder, loc, targetTy, f64Val);
  }
  if (::llvm::isa<::mlir::LLVM::LLVMPointerType>(targetTy)) {
    return ::mlir::LLVM::IntToPtrOp::create(builder, loc, targetTy, i64Val);
  }
  return i64Val;
}

// === PASS 1: rype-devirtualize ===

struct RypeDevirtualizePass
    : public ::mlir::PassWrapper<RypeDevirtualizePass,
                                 ::mlir::OperationPass<::mlir::ModuleOp>> {
  MLIR_DEFINE_EXPLICIT_INTERNAL_INLINE_TYPE_ID(RypeDevirtualizePass)

  ::llvm::StringRef getArgument() const final { return "rype-devirtualize"; }
  ::llvm::StringRef getDescription() const final {
    return "Devirtualize rype.vcall ops whose receiver resolves to a unique concrete class";
  }

  void runOnOperation() override {
    ::mlir::ModuleOp module = getOperation();
    ::mlir::SymbolTable symTable(module);

    ::llvm::SmallVector<VCallOp, 32> vcalls;
    module.walk([&](VCallOp op) { vcalls.push_back(op); });

    for (VCallOp vcall : vcalls) {
      ::llvm::StringRef concreteCls =
          resolveSingleClassFromValue(vcall.getReceiver());
      if (concreteCls.empty()) continue;

      auto methodAttr = vcall.getMethodNameAttr();
      if (!methodAttr) continue;
      std::string directName =
          (concreteCls + "_" + methodAttr.getValue()).str();

      auto callee = symTable.lookup<::mlir::func::FuncOp>(directName);
      if (!callee || callee.isDeclaration()) continue;
      if (callee.getNumArguments() != vcall->getNumOperands()) continue;
      if (callee.getNumResults() != vcall->getNumResults()) continue;

      bool typesMatch = true;
      auto fnType = callee.getFunctionType();
      for (unsigned i = 0; i < fnType.getNumInputs(); ++i) {
        if (fnType.getInput(i) != vcall->getOperand(i).getType()) {
          typesMatch = false;
          break;
        }
      }
      if (typesMatch) {
        for (unsigned i = 0; i < fnType.getNumResults(); ++i) {
          if (fnType.getResult(i) != vcall->getResult(i).getType()) {
            typesMatch = false;
            break;
          }
        }
      }
      if (!typesMatch) continue;

      ::mlir::OpBuilder builder(vcall);
      auto callOp = ::mlir::func::CallOp::create(
          builder, vcall.getLoc(), callee, vcall->getOperands());
      if (vcall->getNumResults() == 1) {
        vcall->getResult(0).replaceAllUsesWith(callOp.getResult(0));
      }
      vcall->erase();
    }
  }
};

// === PASS 2: rype-escape-analysis ===

struct RypeEscapeAnalysisPass
    : public ::mlir::PassWrapper<RypeEscapeAnalysisPass,
                                 ::mlir::OperationPass<::mlir::ModuleOp>> {
  MLIR_DEFINE_EXPLICIT_INTERNAL_INLINE_TYPE_ID(RypeEscapeAnalysisPass)

  ::llvm::StringRef getArgument() const final { return "rype-escape-analysis"; }
  ::llvm::StringRef getDescription() const final {
    return "Mark non-escaping, non-loop rype.new allocations for stack alloca lowering";
  }

  void runOnOperation() override {
    ::mlir::ModuleOp module = getOperation();
    ::mlir::SymbolTable symTable(module);

    ::llvm::SmallVector<NewOp, 32> news;
    module.walk([&](NewOp op) { news.push_back(op); });

    for (NewOp newOp : news) {
      auto byteSizeAttr = newOp.getByteSizeAttr();
      if (!byteSizeAttr || byteSizeAttr.getInt() > 4096) continue;
      if (isInsideLoop(newOp.getOperation())) continue;

      ::llvm::DenseSet<::mlir::Operation *> activeFns;
      if (auto parentFn = newOp->getParentOfType<::mlir::func::FuncOp>()) {
        activeFns.insert(parentFn.getOperation());
      }
      if (!doesValueEscape(newOp->getResult(0), symTable, activeFns, 0)) {
        newOp.setStackAlloc(true);
      }
    }
  }
};

// === PASS 3: convert-rype-to-llvm ===

struct ConvertRypeToLLVMPass
    : public ::mlir::PassWrapper<ConvertRypeToLLVMPass,
                                 ::mlir::OperationPass<::mlir::ModuleOp>> {
  MLIR_DEFINE_EXPLICIT_INTERNAL_INLINE_TYPE_ID(ConvertRypeToLLVMPass)

  ::llvm::StringRef getArgument() const final { return "convert-rype-to-llvm"; }
  ::llvm::StringRef getDescription() const final {
    return "Lower rype.* dialect operations to LLVM/func operations while preserving locations";
  }

  void runOnOperation() override {
    ::mlir::ModuleOp module = getOperation();

    ::llvm::SmallVector<NewOp, 32> newOps;
    ::llvm::SmallVector<VCallOp, 32> vcallOps;
    ::llvm::SmallVector<UnionBoxOp, 32> boxOps;
    ::llvm::SmallVector<UnionUnboxOp, 32> unboxOps;

    module.walk([&](::mlir::Operation *op) {
      if (auto n = ::llvm::dyn_cast<NewOp>(op)) newOps.push_back(n);
      else if (auto v = ::llvm::dyn_cast<VCallOp>(op)) vcallOps.push_back(v);
      else if (auto b = ::llvm::dyn_cast<UnionBoxOp>(op)) boxOps.push_back(b);
      else if (auto u = ::llvm::dyn_cast<UnionUnboxOp>(op)) unboxOps.push_back(u);
    });

    auto *ctx = module.getContext();
    auto ptrTy = ::mlir::LLVM::LLVMPointerType::get(ctx);
    auto i8Ty = ::mlir::IntegerType::get(ctx, 8);
    auto i32Ty = ::mlir::IntegerType::get(ctx, 32);
    auto i64Ty = ::mlir::IntegerType::get(ctx, 64);
    auto unionStructTy =
        ::mlir::LLVM::LLVMStructType::getLiteral(ctx, {i32Ty, i64Ty});

    // 1. rype.new -> entry-block llvm.alloca (stack_alloc) veya llvm.call @malloc
    for (NewOp newOp : newOps) {
      ::mlir::Location loc = newOp.getLoc();
      int64_t byteSize = newOp.getByteSizeAttr().getInt();
      int32_t typeId = static_cast<int32_t>(newOp.getTypeIdAttr().getInt());
      bool onStack = newOp.isStackAlloc();

      ::mlir::Value objPtr;
      if (onStack) {
        ::mlir::Block *entryBlock = nullptr;
        if (auto fn = newOp->getParentOfType<::mlir::func::FuncOp>()) {
          entryBlock = &fn.getBody().front();
        } else if (auto lfn =
                       newOp->getParentOfType<::mlir::LLVM::LLVMFuncOp>()) {
          entryBlock = &lfn.getBody().front();
        }
        if (entryBlock) {
          ::mlir::OpBuilder entryBuilder(entryBlock, entryBlock->begin());
          ::mlir::Value szConst = ::mlir::LLVM::ConstantOp::create(
              entryBuilder, loc, i64Ty, entryBuilder.getI64IntegerAttr(byteSize));
          objPtr = ::mlir::LLVM::AllocaOp::create(
              entryBuilder, loc, ptrTy, i8Ty, szConst, /*alignment=*/16);
        } else {
          onStack = false;
        }
      }

      ::mlir::OpBuilder builder(newOp);
      if (!onStack) {
        auto mallocFn = ensureMallocDecl(module, loc);
        ::mlir::Value szConst = ::mlir::LLVM::ConstantOp::create(
            builder, loc, i64Ty, builder.getI64IntegerAttr(byteSize));
        auto callOp = ::mlir::LLVM::CallOp::create(
            builder, loc, mallocFn, ::mlir::ValueRange{szConst});
        objPtr = callOp.getResult();
      }

      ::mlir::Value tidConst = ::mlir::LLVM::ConstantOp::create(
          builder, loc, i32Ty, builder.getI32IntegerAttr(typeId));
      ::mlir::LLVM::StoreOp::create(builder, loc, tidConst, objPtr);

      newOp->getResult(0).replaceAllUsesWith(objPtr);
      newOp->erase();
    }

    // 2. rype.vcall -> func.call @<router_name>
    for (VCallOp vcall : vcallOps) {
      ::mlir::Location loc = vcall.getLoc();
      ::mlir::OpBuilder builder(vcall);
      auto routerName = vcall.getRouterNameAttr();
      auto callOp = ::mlir::func::CallOp::create(
          builder, loc, routerName, vcall->getResultTypes(),
          vcall->getOperands());
      if (vcall->getNumResults() == 1) {
        vcall->getResult(0).replaceAllUsesWith(callOp.getResult(0));
      }
      vcall->erase();
    }

    // 3. rype.union_box -> !llvm.struct<(i32, i64)> veya heap 16B !llvm.ptr
    for (UnionBoxOp box : boxOps) {
      ::mlir::Location loc = box.getLoc();
      ::mlir::OpBuilder builder(box);
      int32_t tag = static_cast<int32_t>(box.getTagAttr().getInt());
      ::mlir::Value tagConst = ::mlir::LLVM::ConstantOp::create(
          builder, loc, i32Ty, builder.getI32IntegerAttr(tag));
      ::mlir::Value payloadI64 = convertPayloadToI64(builder, loc, box.getValue());
      ::mlir::Type resTy = box->getResult(0).getType();

      ::mlir::Value result;
      if (::llvm::isa<::mlir::LLVM::LLVMStructType>(resTy)) {
        ::mlir::Value agg =
            ::mlir::LLVM::UndefOp::create(builder, loc, unionStructTy);
        agg = ::mlir::LLVM::InsertValueOp::create(
            builder, loc, agg, tagConst, ::llvm::ArrayRef<int64_t>{0});
        agg = ::mlir::LLVM::InsertValueOp::create(
            builder, loc, agg, payloadI64, ::llvm::ArrayRef<int64_t>{1});
        result = agg;
      } else {
        auto mallocFn = ensureMallocDecl(module, loc);
        ::mlir::Value sz16 = ::mlir::LLVM::ConstantOp::create(
            builder, loc, i64Ty, builder.getI64IntegerAttr(16));
        auto callOp = ::mlir::LLVM::CallOp::create(
            builder, loc, mallocFn, ::mlir::ValueRange{sz16});
        ::mlir::Value heapPtr = callOp.getResult();
        ::mlir::Value tagPtr = ::mlir::LLVM::GEPOp::create(
            builder, loc, ptrTy, unionStructTy, heapPtr,
            ::llvm::ArrayRef<::mlir::LLVM::GEPArg>{0, 0});
        ::mlir::LLVM::StoreOp::create(builder, loc, tagConst, tagPtr);
        ::mlir::Value payPtr = ::mlir::LLVM::GEPOp::create(
            builder, loc, ptrTy, unionStructTy, heapPtr,
            ::llvm::ArrayRef<::mlir::LLVM::GEPArg>{0, 1});
        ::mlir::LLVM::StoreOp::create(builder, loc, payloadI64, payPtr);
        result = heapPtr;
      }

      box->getResult(0).replaceAllUsesWith(result);
      box->erase();
    }

    // 4. rype.union_unbox -> skaler / !llvm.ptr
    for (UnionUnboxOp unbox : unboxOps) {
      ::mlir::Location loc = unbox.getLoc();
      ::mlir::OpBuilder builder(unbox);
      ::mlir::Value uVal = unbox.getUnionValue();
      ::mlir::Value payloadI64;

      if (::llvm::isa<::mlir::LLVM::LLVMStructType>(uVal.getType())) {
        payloadI64 = ::mlir::LLVM::ExtractValueOp::create(
            builder, loc, uVal, ::llvm::ArrayRef<int64_t>{1});
      } else {
        ::mlir::Value payPtr = ::mlir::LLVM::GEPOp::create(
            builder, loc, ptrTy, unionStructTy, uVal,
            ::llvm::ArrayRef<::mlir::LLVM::GEPArg>{0, 1});
        payloadI64 =
            ::mlir::LLVM::LoadOp::create(builder, loc, i64Ty, payPtr);
      }

      ::mlir::Value targetVal = convertI64ToPayload(
          builder, loc, payloadI64, unbox->getResult(0).getType());
      unbox->getResult(0).replaceAllUsesWith(targetVal);
      unbox->erase();
    }
  }
};

} // namespace

void registerRypePasses() {
  static bool registered = false;
  if (registered) return;
  registered = true;
  ::mlir::registerPass([]() -> std::unique_ptr<::mlir::Pass> {
    return std::make_unique<RypeDevirtualizePass>();
  });
  ::mlir::registerPass([]() -> std::unique_ptr<::mlir::Pass> {
    return std::make_unique<RypeEscapeAnalysisPass>();
  });
  ::mlir::registerPass([]() -> std::unique_ptr<::mlir::Pass> {
    return std::make_unique<ConvertRypeToLLVMPass>();
  });
}

} // namespace mlir::rype
