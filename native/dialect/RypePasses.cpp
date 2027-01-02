// native/dialect/RypePasses.cpp
#include "RypePasses.h"
#include "RypeOps.h"

#include "mlir/Dialect/Arith/IR/Arith.h"
#include "mlir/Dialect/Func/IR/FuncOps.h"
#include "mlir/Dialect/LLVMIR/LLVMDialect.h"
#include "mlir/Dialect/SCF/IR/SCF.h"
#include "mlir/IR/Builders.h"
#include "mlir/IR/BuiltinOps.h"
#include "mlir/IR/Dominance.h"
#include "mlir/IR/SymbolTable.h"
#include "mlir/Pass/Pass.h"
#include "mlir/Pass/PassRegistry.h"
#include "llvm/ADT/DenseMap.h"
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

static ::mlir::Value convertUnionValueDirect(::mlir::OpBuilder &builder,
                                             ::mlir::Location loc,
                                             ::mlir::Value val,
                                             ::mlir::Type targetTy) {
  ::mlir::Type srcTy = val.getType();
  if (srcTy == targetTy) return val;
  if (auto srcInt = ::llvm::dyn_cast<::mlir::IntegerType>(srcTy)) {
    if (auto dstInt = ::llvm::dyn_cast<::mlir::IntegerType>(targetTy)) {
      if (dstInt.getWidth() > srcInt.getWidth()) {
        return ::mlir::arith::ExtUIOp::create(builder, loc, targetTy, val);
      }
      return ::mlir::arith::TruncIOp::create(builder, loc, targetTy, val);
    }
  }
  if (::llvm::isa<::mlir::Float32Type>(srcTy) &&
      ::llvm::isa<::mlir::Float64Type>(targetTy)) {
    return ::mlir::arith::ExtFOp::create(builder, loc, targetTy, val);
  }
  if (::llvm::isa<::mlir::Float64Type>(srcTy) &&
      ::llvm::isa<::mlir::Float32Type>(targetTy)) {
    return ::mlir::arith::TruncFOp::create(builder, loc, targetTy, val);
  }
  return ::mlir::Value();
}

static bool tryDevirtualizeMethodCall(::mlir::Operation *callOp,
                                      ::mlir::Value receiver,
                                      ::mlir::StringAttr methodAttr,
                                      ::mlir::SymbolTable &symTable) {
  if (!methodAttr) return false;
  ::llvm::StringRef concreteCls = resolveSingleClassFromValue(receiver);
  if (concreteCls.empty()) return false;

  std::string directName = (concreteCls + "_" + methodAttr.getValue()).str();
  auto callee = symTable.lookup<::mlir::func::FuncOp>(directName);
  if (!callee || callee.isDeclaration()) return false;
  if (callee.getNumArguments() != callOp->getNumOperands()) return false;
  if (callee.getNumResults() != callOp->getNumResults()) return false;

  auto fnType = callee.getFunctionType();
  for (unsigned i = 0; i < fnType.getNumInputs(); ++i) {
    if (fnType.getInput(i) != callOp->getOperand(i).getType()) return false;
  }
  for (unsigned i = 0; i < fnType.getNumResults(); ++i) {
    if (fnType.getResult(i) != callOp->getResult(i).getType()) return false;
  }

  ::mlir::OpBuilder builder(callOp);
  auto directCall = ::mlir::func::CallOp::create(
      builder, callOp->getLoc(), callee, callOp->getOperands());
  if (callOp->getNumResults() == 1) {
    callOp->getResult(0).replaceAllUsesWith(directCall.getResult(0));
  }
  callOp->erase();
  return true;
}

template <typename OpTy>
static OpTy resolveDominatingSingleDef(::mlir::Value val,
                                       ::mlir::Operation *useOp,
                                       ::mlir::DominanceInfo &domInfo,
                                       ::mlir::LLVM::LoadOp *outLoad = nullptr) {
  if (auto direct = val.getDefiningOp<OpTy>()) {
    if (outLoad) *outLoad = nullptr;
    return direct;
  }
  if (auto loadOp = val.getDefiningOp<::mlir::LLVM::LoadOp>()) {
    auto slot = loadOp.getAddr().getDefiningOp<::mlir::LLVM::AllocaOp>();
    if (!slot || !isLocalNonEscapingAlloca(slot)) return OpTy();
    OpTy uniqueDef = OpTy();
    for (::mlir::Operation *user : slot.getRes().getUsers()) {
      if (::llvm::isa<::mlir::LLVM::LoadOp>(user)) continue;
      if (auto storeOp = ::llvm::dyn_cast<::mlir::LLVM::StoreOp>(user)) {
        if (storeOp.getAddr() != slot.getRes()) return OpTy();
        auto srcDef = storeOp.getValue().getDefiningOp<OpTy>();
        if (!srcDef) return OpTy();
        if (uniqueDef && uniqueDef != srcDef) return OpTy();
        uniqueDef = srcDef;
        continue;
      }
      return OpTy();
    }
    if (uniqueDef && domInfo.dominates(uniqueDef.getOperation(), useOp)) {
      if (outLoad) *outLoad = loadOp;
      return uniqueDef;
    }
  }
  return OpTy();
}

static bool cleanupDeadProducerOp(::mlir::Operation *op) {
  if (!op || !op->use_empty()) return false;
  ::llvm::SmallVector<::mlir::Operation *, 4> operandsToCheck;
  for (::mlir::Value operand : op->getOperands()) {
    if (auto *def = operand.getDefiningOp()) {
      operandsToCheck.push_back(def);
    }
  }
  op->erase();
  for (::mlir::Operation *def : operandsToCheck) {
    if (def->use_empty() &&
        ::llvm::isa<::mlir::UnrealizedConversionCastOp,
                    ::mlir::func::ConstantOp, ::mlir::LLVM::ZeroOp>(def)) {
      cleanupDeadProducerOp(def);
    }
  }
  return true;
}

static bool tryCleanupDeadAllocaStores(::mlir::Operation *producerOp) {
  if (!producerOp) return false;
  if (producerOp->use_empty()) {
    return cleanupDeadProducerOp(producerOp);
  }
  // Yalnızca yerel, kaçmayan ve hiçbir load'u kalmamış alloca store'ları varsa temizle
  ::llvm::SmallVector<::mlir::LLVM::StoreOp, 4> deadStores;
  for (::mlir::Operation *user : producerOp->getUsers()) {
    auto st = ::llvm::dyn_cast<::mlir::LLVM::StoreOp>(user);
    if (!st || st.getValue() != producerOp->getResult(0)) return false;
    auto slot = st.getAddr().getDefiningOp<::mlir::LLVM::AllocaOp>();
    if (!slot || !isLocalNonEscapingAlloca(slot)) return false;
    for (::mlir::Operation *slotUser : slot.getRes().getUsers()) {
      if (auto ld = ::llvm::dyn_cast<::mlir::LLVM::LoadOp>(slotUser)) {
        if (!ld->use_empty()) return false;
      } else if (slotUser != st.getOperation()) {
        return false;
      }
    }
    deadStores.push_back(st);
  }
  for (auto st : deadStores) {
    auto slot = st.getAddr().getDefiningOp<::mlir::LLVM::AllocaOp>();
    ::llvm::SmallVector<::mlir::Operation *, 4> deadLoads;
    for (::mlir::Operation *slotUser : slot.getRes().getUsers()) {
      if (auto ld = ::llvm::dyn_cast<::mlir::LLVM::LoadOp>(slotUser)) {
        deadLoads.push_back(ld);
      }
    }
    for (auto *ld : deadLoads) ld->erase();
    st->erase();
  }
  return producerOp->use_empty() && cleanupDeadProducerOp(producerOp);
}

// === PASS 0: rype-ownership-verify ===

enum SlotOwnershipState : uint8_t {
  kOwnClean = 0,
  kOwnMoved = 1,
  kOwnDisposed = 2,
};

static ::mlir::LLVM::AllocaOp traceSourcePtrSlot(::mlir::Value val,
                                                 unsigned depth = 0) {
  if (!val || depth > 8) return nullptr;
  if (auto castOp = val.getDefiningOp<::mlir::LLVM::BitcastOp>()) {
    return traceSourcePtrSlot(castOp.getArg(), depth + 1);
  }
  if (auto loadOp = val.getDefiningOp<::mlir::LLVM::LoadOp>()) {
    return loadOp.getAddr().getDefiningOp<::mlir::LLVM::AllocaOp>();
  }
  return nullptr;
}

static bool isOnlyConsumedByMove(::mlir::LLVM::LoadOp loadOp) {
  bool sawMove = false;
  for (::mlir::Operation *user : loadOp->getUsers()) {
    if (::llvm::isa<MoveOp>(user)) {
      sawMove = true;
    } else {
      return false;
    }
  }
  return sawMove;
}

static bool isOnlyConsumedByDispose(::mlir::LLVM::LoadOp loadOp) {
  bool sawDispose = false;
  for (::mlir::Operation *user : loadOp->getUsers()) {
    if (::llvm::isa<UsingOp>(user)) {
      sawDispose = true;
    } else if (auto c = ::llvm::dyn_cast<::mlir::func::CallOp>(user)) {
      if (c.getCallee() == "free") sawDispose = true;
      else return false;
    } else if (auto lc = ::llvm::dyn_cast<::mlir::LLVM::CallOp>(user)) {
      if (lc.getCallee() && *lc.getCallee() == "free") sawDispose = true;
      else return false;
    } else {
      return false;
    }
  }
  return sawDispose;
}

static bool isBorrowedValue(::mlir::Value val,
                            const ::llvm::DenseSet<::mlir::LLVM::AllocaOp> &borrowedSlots,
                            unsigned depth = 0) {
  if (!val || depth > 8) return false;
  if (val.getDefiningOp<BorrowOp>()) return true;
  if (auto castOp = val.getDefiningOp<::mlir::LLVM::BitcastOp>()) {
    return isBorrowedValue(castOp.getArg(), borrowedSlots, depth + 1);
  }
  if (auto loadOp = val.getDefiningOp<::mlir::LLVM::LoadOp>()) {
    if (auto slot = loadOp.getAddr().getDefiningOp<::mlir::LLVM::AllocaOp>()) {
      if (borrowedSlots.contains(slot)) return true;
    }
  }
  return false;
}

static bool isDisposeCallOp(::mlir::Operation *op) {
  if (::llvm::isa<UsingOp>(op)) return true;
  if (auto c = ::llvm::dyn_cast<::mlir::func::CallOp>(op)) {
    return c.getCallee() == "free";
  }
  if (auto lc = ::llvm::dyn_cast<::mlir::LLVM::CallOp>(op)) {
    return lc.getCallee() && *lc.getCallee() == "free";
  }
  return false;
}

static std::string getSlotDisplayName(::mlir::Operation *op,
                                      ::llvm::StringRef attrName) {
  if (auto attr = op->getAttrOfType<::mlir::StringAttr>(attrName)) {
    if (!attr.getValue().empty()) return attr.getValue().str();
  }
  return "<value>";
}

struct OwnershipState {
  ::llvm::DenseMap<::mlir::LLVM::AllocaOp, uint8_t> slotState;
  ::llvm::DenseSet<::mlir::LLVM::AllocaOp> borrowedSlots;

  bool mergeFrom(const OwnershipState &other) {
    bool changed = false;
    for (const auto &kv : other.slotState) {
      if (kv.second == 0) continue;
      uint8_t &cur = slotState[kv.first];
      uint8_t next = static_cast<uint8_t>(cur | kv.second);
      if (next != cur) {
        cur = next;
        changed = true;
      }
    }
    for (auto slot : other.borrowedSlots) {
      if (borrowedSlots.insert(slot).second) changed = true;
    }
    return changed;
  }
};

struct RypeOwnershipVerifyPass
    : public ::mlir::PassWrapper<RypeOwnershipVerifyPass,
                                 ::mlir::OperationPass<::mlir::ModuleOp>> {
  MLIR_DEFINE_EXPLICIT_INTERNAL_INLINE_TYPE_ID(RypeOwnershipVerifyPass)

  ::llvm::StringRef getArgument() const final { return "rype-ownership-verify"; }
  ::llvm::StringRef getDescription() const final {
    return "Verify ownership invariants (use-after-move, double-move, borrowed move/dispose, double-dispose)";
  }

  bool stepOp(::mlir::Operation &op, OwnershipState &st, bool emitDiag) {
    bool ok = true;
    if (auto loadOp = ::llvm::dyn_cast<::mlir::LLVM::LoadOp>(&op)) {
      if (auto slot = loadOp.getAddr().getDefiningOp<::mlir::LLVM::AllocaOp>()) {
        uint8_t s = st.slotState.lookup(slot);
        if (s != kOwnClean && emitDiag) {
          if ((s & kOwnMoved) && !isOnlyConsumedByMove(loadOp)) {
            op.emitError("use-after-move: value was moved and not reassigned before use");
            ok = false;
          } else if ((s & kOwnDisposed) && !isOnlyConsumedByDispose(loadOp)) {
            op.emitError("use-after-dispose: value was disposed and not reassigned before use");
            ok = false;
          }
        }
      }
    } else if (auto storeOp = ::llvm::dyn_cast<::mlir::LLVM::StoreOp>(&op)) {
      if (auto slot = storeOp.getAddr().getDefiningOp<::mlir::LLVM::AllocaOp>()) {
        // Yeniden atama moved/disposed durumunu sıfırlar
        st.slotState[slot] = kOwnClean;
        if (isBorrowedValue(storeOp.getValue(), st.borrowedSlots)) {
          st.borrowedSlots.insert(slot);
        } else {
          st.borrowedSlots.erase(slot);
        }
      }
    } else if (auto moveOp = ::llvm::dyn_cast<MoveOp>(&op)) {
      if (isBorrowedValue(moveOp.getValue(), st.borrowedSlots) && emitDiag) {
        std::string nm = getSlotDisplayName(moveOp.getOperation(), "var_name");
        op.emitError("cannot move/dispose borrowed value: '" + nm + "'");
        ok = false;
      }
      if (auto slot = traceSourcePtrSlot(moveOp.getValue())) {
        uint8_t s = st.slotState.lookup(slot);
        if (emitDiag) {
          std::string nm = getSlotDisplayName(moveOp.getOperation(), "var_name");
          if (s & kOwnMoved) {
            op.emitError("double-move: value '" + nm + "' moved more than once without reassignment");
            ok = false;
          } else if (s & kOwnDisposed) {
            op.emitError("use-after-dispose: cannot move disposed value '" + nm + "'");
            ok = false;
          }
        }
        st.slotState[slot] = static_cast<uint8_t>(s | kOwnMoved);
      }
    } else if (isDisposeCallOp(&op) && op.getNumOperands() >= 1) {
      ::mlir::Value targetVal = op.getOperand(0);
      if (isBorrowedValue(targetVal, st.borrowedSlots) && emitDiag) {
        op.emitError("cannot move/dispose borrowed value");
        ok = false;
      }
      if (auto slot = traceSourcePtrSlot(targetVal)) {
        uint8_t s = st.slotState.lookup(slot);
        if ((s & kOwnDisposed) && emitDiag) {
          op.emitError("double-dispose: resource disposed more than once without reassignment");
          ok = false;
        }
        st.slotState[slot] = static_cast<uint8_t>(s | kOwnDisposed);
      }
    } else if (auto ifOp = ::llvm::dyn_cast<::mlir::scf::IfOp>(&op)) {
      OwnershipState thenSt = st;
      if (!verifyRegion(ifOp.getThenRegion(), thenSt, emitDiag)) ok = false;
      if (!ifOp.getElseRegion().empty()) {
        OwnershipState elseSt = st;
        if (!verifyRegion(ifOp.getElseRegion(), elseSt, emitDiag)) ok = false;
        thenSt.mergeFrom(elseSt);
      }
      st = thenSt;
    } else if (auto whileOp = ::llvm::dyn_cast<::mlir::scf::WhileOp>(&op)) {
      OwnershipState loopSt = st;
      if (!verifyRegion(whileOp.getBefore(), loopSt, emitDiag)) ok = false;
      if (!verifyRegion(whileOp.getAfter(), loopSt, emitDiag)) ok = false;
      st.mergeFrom(loopSt);
    } else if (auto forOp = ::llvm::dyn_cast<::mlir::scf::ForOp>(&op)) {
      OwnershipState loopSt = st;
      if (!verifyRegion(forOp.getRegion(), loopSt, emitDiag)) ok = false;
      st.mergeFrom(loopSt);
    }
    return ok;
  }

  bool verifyRegion(::mlir::Region &region, OwnershipState &entryOut, bool emitDiag) {
    if (region.empty()) return true;
    ::llvm::DenseMap<::mlir::Block *, OwnershipState> inStates;
    ::llvm::SmallVector<::mlir::Block *, 16> worklist;
    ::llvm::DenseSet<::mlir::Block *> inWorklist;

    ::mlir::Block *entry = &region.front();
    inStates[entry] = entryOut;
    worklist.push_back(entry);
    inWorklist.insert(entry);

    // 1. Fixpoint dataflow (diagnostik üretmeden yakınsat)
    unsigned iter = 0;
    const unsigned maxIter = 512;
    while (!worklist.empty() && iter < maxIter) {
      ++iter;
      ::mlir::Block *blk = worklist.front();
      worklist.erase(worklist.begin());
      inWorklist.erase(blk);

      OwnershipState st = inStates[blk];
      for (::mlir::Operation &op : *blk) {
        stepOp(op, st, /*emitDiag=*/false);
      }
      entryOut = st;
      for (::mlir::Block *succ : blk->getSuccessors()) {
        auto it = inStates.find(succ);
        if (it == inStates.end()) {
          inStates[succ] = st;
          worklist.push_back(succ);
          inWorklist.insert(succ);
        } else if (it->second.mergeFrom(st)) {
          if (inWorklist.insert(succ).second) {
            worklist.push_back(succ);
          }
        }
      }
    }

    if (!emitDiag) return true;

    // 2. Yakınsamış blok giriş durumlarıyla tek geçişte denetle (mükerrer diagnostic yok!)
    bool ok = true;
    for (::mlir::Block &blk : region) {
      auto it = inStates.find(&blk);
      if (it == inStates.end()) continue;
      OwnershipState st = it->second;
      for (::mlir::Operation &op : blk) {
        if (!stepOp(op, st, /*emitDiag=*/true)) ok = false;
      }
    }
    return ok;
  }

  void runOnOperation() override {
    ::mlir::ModuleOp module = getOperation();
    bool allOk = true;
    module.walk([&](::mlir::func::FuncOp fn) {
      if (fn.isDeclaration()) return;
      OwnershipState entryState;
      if (!verifyRegion(fn.getBody(), entryState, /*emitDiag=*/true)) {
        allOk = false;
      }
    });
    if (!allOk) {
      signalPassFailure();
    }
  }
};

// === PASS 1: rype-devirtualize ===

struct RypeDevirtualizePass
    : public ::mlir::PassWrapper<RypeDevirtualizePass,
                                 ::mlir::OperationPass<::mlir::ModuleOp>> {
  MLIR_DEFINE_EXPLICIT_INTERNAL_INLINE_TYPE_ID(RypeDevirtualizePass)

  ::llvm::StringRef getArgument() const final { return "rype-devirtualize"; }
  ::llvm::StringRef getDescription() const final {
    return "Devirtualize rype.vcall and rype.itable_call ops whose receiver resolves to a unique concrete class";
  }

  void runOnOperation() override {
    ::mlir::ModuleOp module = getOperation();
    ::mlir::SymbolTable symTable(module);

    ::llvm::SmallVector<VCallOp, 32> vcalls;
    ::llvm::SmallVector<ITableCallOp, 32> itableCalls;
    module.walk([&](::mlir::Operation *op) {
      if (auto v = ::llvm::dyn_cast<VCallOp>(op)) vcalls.push_back(v);
      else if (auto ic = ::llvm::dyn_cast<ITableCallOp>(op)) itableCalls.push_back(ic);
    });

    for (VCallOp vcall : vcalls) {
      tryDevirtualizeMethodCall(
          vcall.getOperation(), vcall.getReceiver(), vcall.getMethodNameAttr(), symTable);
    }
    for (ITableCallOp icall : itableCalls) {
      tryDevirtualizeMethodCall(
          icall.getOperation(), icall.getReceiver(), icall.getMethodNameAttr(), symTable);
    }
  }
};

// === PASS 2: rype-closure-opt ===

struct RypeClosureOptPass
    : public ::mlir::PassWrapper<RypeClosureOptPass,
                                 ::mlir::OperationPass<::mlir::ModuleOp>> {
  MLIR_DEFINE_EXPLICIT_INTERNAL_INLINE_TYPE_ID(RypeClosureOptPass)

  ::llvm::StringRef getArgument() const final { return "rype-closure-opt"; }
  ::llvm::StringRef getDescription() const final {
    return "Devirtualize rype.closure_call from known rype.closure_make and mark dead capture envs for escape analysis";
  }

  void runOnOperation() override {
    ::mlir::ModuleOp module = getOperation();
    ::mlir::SymbolTable symTable(module);
    ::mlir::DominanceInfo domInfo(module);

    ::llvm::SmallVector<ClosureCallOp, 32> calls;
    module.walk([&](ClosureCallOp op) { calls.push_back(op); });

    ::llvm::SmallVector<ClosureMakeOp, 32> touchedMakes;
    for (ClosureCallOp ccall : calls) {
      ::mlir::LLVM::LoadOp loadOp = nullptr;
      ClosureMakeOp makeOp = resolveDominatingSingleDef<ClosureMakeOp>(
          ccall.getClosure(), ccall.getOperation(), domInfo, &loadOp);
      if (!makeOp) continue;

      auto fnSymAttr = makeOp.getFnSymAttr();
      if (!fnSymAttr || fnSymAttr.getValue().empty()) continue;
      auto callee = symTable.lookup<::mlir::func::FuncOp>(fnSymAttr.getValue());
      if (!callee || callee.isDeclaration()) continue;

      unsigned userArgCount = ccall->getNumOperands() - 1;
      auto fnType = callee.getFunctionType();
      if (fnType.getNumResults() != ccall->getNumResults()) continue;

      bool passEnv = false;
      if (fnType.getNumInputs() == userArgCount + 1 &&
          ::llvm::isa<::mlir::LLVM::LLVMPointerType>(fnType.getInput(0))) {
        bool match = true;
        for (unsigned i = 0; i < userArgCount; ++i) {
          if (fnType.getInput(i + 1) != ccall->getOperand(i + 1).getType()) {
            match = false;
            break;
          }
        }
        if (match) passEnv = true;
        else continue;
      } else if (fnType.getNumInputs() == userArgCount) {
        bool match = true;
        for (unsigned i = 0; i < userArgCount; ++i) {
          if (fnType.getInput(i) != ccall->getOperand(i + 1).getType()) {
            match = false;
            break;
          }
        }
        if (!match) continue;
      } else {
        continue;
      }

      bool resMatch = true;
      for (unsigned i = 0; i < fnType.getNumResults(); ++i) {
        if (fnType.getResult(i) != ccall->getResult(i).getType()) {
          resMatch = false;
          break;
        }
      }
      if (!resMatch) continue;

      ::llvm::SmallVector<::mlir::Value, 8> directArgs;
      if (passEnv) directArgs.push_back(makeOp.getEnvPtr());
      for (unsigned i = 1; i < ccall->getNumOperands(); ++i) {
        directArgs.push_back(ccall->getOperand(i));
      }

      ::mlir::OpBuilder builder(ccall);
      auto directCall = ::mlir::func::CallOp::create(
          builder, ccall.getLoc(), callee, directArgs);
      if (ccall->getNumResults() == 1) {
        ccall->getResult(0).replaceAllUsesWith(directCall.getResult(0));
      }
      ccall->erase();
      if (loadOp && loadOp->use_empty()) {
        loadOp->erase();
      }
      touchedMakes.push_back(makeOp);
    }

    // Ölü closure_make düğümlerini temizle ve capture-env malloc'larını escape analysis için işaretle
    ::llvm::DenseSet<::mlir::Operation *> seenMakes;
    for (ClosureMakeOp makeOp : touchedMakes) {
      if (!seenMakes.insert(makeOp.getOperation()).second) continue;
      ::mlir::Value envVal = makeOp.getEnvPtr();
      if (tryCleanupDeadAllocaStores(makeOp.getOperation())) {
        if (auto envCall = envVal.getDefiningOp<::mlir::LLVM::CallOp>()) {
          if (envCall.getCallee() && *envCall.getCallee() == "malloc") {
            envCall->setAttr(
                "rype_env_alloc",
                ::mlir::BoolAttr::get(module.getContext(), true));
          }
        }
      }
    }
  }
};

// === PASS 3: rype-union-opt ===

struct RypeUnionOptPass
    : public ::mlir::PassWrapper<RypeUnionOptPass,
                                 ::mlir::OperationPass<::mlir::ModuleOp>> {
  MLIR_DEFINE_EXPLICIT_INTERNAL_INLINE_TYPE_ID(RypeUnionOptPass)

  ::llvm::StringRef getArgument() const final { return "rype-union-opt"; }
  ::llvm::StringRef getDescription() const final {
    return "Fold matching rype.union_unbox(rype.union_box(tag, val), tag) pairs directly to val";
  }

  void runOnOperation() override {
    ::mlir::ModuleOp module = getOperation();
    ::mlir::DominanceInfo domInfo(module);

    ::llvm::SmallVector<UnionUnboxOp, 32> unboxes;
    module.walk([&](UnionUnboxOp op) { unboxes.push_back(op); });

    ::llvm::SmallVector<UnionBoxOp, 32> touchedBoxes;
    for (UnionUnboxOp unbox : unboxes) {
      ::mlir::LLVM::LoadOp loadOp = nullptr;
      UnionBoxOp box = resolveDominatingSingleDef<UnionBoxOp>(
          unbox.getUnionValue(), unbox.getOperation(), domInfo, &loadOp);
      if (!box) continue;

      auto boxTag = box.getTagAttr();
      auto expTag = unbox.getExpectedTagAttr();
      if (!boxTag || !expTag || boxTag.getInt() != expTag.getInt()) {
        // Farklı tag: asla yanlış katlama yapma!
        continue;
      }

      ::mlir::OpBuilder builder(unbox);
      ::mlir::Value folded = convertUnionValueDirect(
          builder, unbox.getLoc(), box.getValue(), unbox->getResult(0).getType());
      if (!folded) continue;

      unbox->getResult(0).replaceAllUsesWith(folded);
      unbox->erase();
      if (loadOp && loadOp->use_empty()) {
        loadOp->erase();
      }
      touchedBoxes.push_back(box);
    }

    ::llvm::DenseSet<::mlir::Operation *> seenBoxes;
    for (UnionBoxOp box : touchedBoxes) {
      if (!seenBoxes.insert(box.getOperation()).second) continue;
      tryCleanupDeadAllocaStores(box.getOperation());
    }
  }
};

// === PASS 4: rype-escape-analysis ===

struct RypeEscapeAnalysisPass
    : public ::mlir::PassWrapper<RypeEscapeAnalysisPass,
                                 ::mlir::OperationPass<::mlir::ModuleOp>> {
  MLIR_DEFINE_EXPLICIT_INTERNAL_INLINE_TYPE_ID(RypeEscapeAnalysisPass)

  ::llvm::StringRef getArgument() const final { return "rype-escape-analysis"; }
  ::llvm::StringRef getDescription() const final {
    return "Mark non-escaping, non-loop rype.new and dead-closure capture-env allocations for stack alloca";
  }

  void runOnOperation() override {
    ::mlir::ModuleOp module = getOperation();
    ::mlir::SymbolTable symTable(module);

    ::llvm::SmallVector<NewOp, 32> news;
    ::llvm::SmallVector<::mlir::LLVM::CallOp, 16> envMallocs;
    module.walk([&](::mlir::Operation *op) {
      if (auto n = ::llvm::dyn_cast<NewOp>(op)) {
        news.push_back(n);
      } else if (auto c = ::llvm::dyn_cast<::mlir::LLVM::CallOp>(op)) {
        auto attr = c->getAttrOfType<::mlir::BoolAttr>("rype_env_alloc");
        if (attr && attr.getValue()) envMallocs.push_back(c);
      }
    });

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

    auto *ctx = module.getContext();
    auto ptrTy = ::mlir::LLVM::LLVMPointerType::get(ctx);
    auto i8Ty = ::mlir::IntegerType::get(ctx, 8);
    auto i64Ty = ::mlir::IntegerType::get(ctx, 64);

    for (::mlir::LLVM::CallOp envCall : envMallocs) {
      if (envCall.getNumOperands() != 1) continue;
      if (isInsideLoop(envCall.getOperation())) continue;
      auto szConstOp =
          envCall.getOperand(0).getDefiningOp<::mlir::LLVM::ConstantOp>();
      if (!szConstOp) continue;
      auto szAttr = ::llvm::dyn_cast<::mlir::IntegerAttr>(szConstOp.getValue());
      if (!szAttr || szAttr.getInt() <= 0 || szAttr.getInt() > 4096) continue;

      ::llvm::DenseSet<::mlir::Operation *> activeFns;
      auto parentFn = envCall->getParentOfType<::mlir::func::FuncOp>();
      if (!parentFn) continue;
      activeFns.insert(parentFn.getOperation());

      if (doesValueEscape(envCall.getResult(), symTable, activeFns, 0)) continue;

      ::mlir::Block *entryBlock = &parentFn.getBody().front();
      ::mlir::OpBuilder entryBuilder(entryBlock, entryBlock->begin());
      ::mlir::Value szVal = ::mlir::LLVM::ConstantOp::create(
          entryBuilder, envCall.getLoc(), i64Ty,
          entryBuilder.getI64IntegerAttr(szAttr.getInt()));
      ::mlir::Value allocaPtr = ::mlir::LLVM::AllocaOp::create(
          entryBuilder, envCall.getLoc(), ptrTy, i8Ty, szVal, /*alignment=*/16);
      envCall.getResult().replaceAllUsesWith(allocaPtr);
      envCall->erase();
    }
  }
};

// === PASS 5: convert-rype-to-llvm ===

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
    ::llvm::SmallVector<ITableCallOp, 32> itableCallOps;
    ::llvm::SmallVector<ClosureMakeOp, 32> closureMakeOps;
    ::llvm::SmallVector<ClosureCallOp, 32> closureCallOps;
    ::llvm::SmallVector<MoveOp, 32> moveOps;
    ::llvm::SmallVector<BorrowOp, 32> borrowOps;
    ::llvm::SmallVector<UsingOp, 32> usingOps;
    ::llvm::SmallVector<UnionBoxOp, 32> boxOps;
    ::llvm::SmallVector<UnionUnboxOp, 32> unboxOps;

    module.walk([&](::mlir::Operation *op) {
      if (auto n = ::llvm::dyn_cast<NewOp>(op)) newOps.push_back(n);
      else if (auto v = ::llvm::dyn_cast<VCallOp>(op)) vcallOps.push_back(v);
      else if (auto ic = ::llvm::dyn_cast<ITableCallOp>(op)) itableCallOps.push_back(ic);
      else if (auto cm = ::llvm::dyn_cast<ClosureMakeOp>(op)) closureMakeOps.push_back(cm);
      else if (auto cc = ::llvm::dyn_cast<ClosureCallOp>(op)) closureCallOps.push_back(cc);
      else if (auto m = ::llvm::dyn_cast<MoveOp>(op)) moveOps.push_back(m);
      else if (auto br = ::llvm::dyn_cast<BorrowOp>(op)) borrowOps.push_back(br);
      else if (auto us = ::llvm::dyn_cast<UsingOp>(op)) usingOps.push_back(us);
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

    // 2. rype.vcall & rype.itable_call -> func.call @<router_name>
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

    for (ITableCallOp icall : itableCallOps) {
      ::mlir::Location loc = icall.getLoc();
      ::mlir::OpBuilder builder(icall);
      auto routerName = icall.getRouterNameAttr();
      auto callOp = ::mlir::func::CallOp::create(
          builder, loc, routerName, icall->getResultTypes(),
          icall->getOperands());
      if (icall->getNumResults() == 1) {
        icall->getResult(0).replaceAllUsesWith(callOp.getResult(0));
      }
      icall->erase();
    }

    // 2b. rype.closure_make -> llvm.mlir.undef + insertvalue[0,1]
    auto closureStructTy =
        ::mlir::LLVM::LLVMStructType::getLiteral(ctx, {ptrTy, ptrTy});
    for (ClosureMakeOp cm : closureMakeOps) {
      ::mlir::Location loc = cm.getLoc();
      ::mlir::OpBuilder builder(cm);
      ::mlir::Value agg =
          ::mlir::LLVM::UndefOp::create(builder, loc, closureStructTy);
      agg = ::mlir::LLVM::InsertValueOp::create(
          builder, loc, agg, cm.getFnPtr(), ::llvm::ArrayRef<int64_t>{0});
      agg = ::mlir::LLVM::InsertValueOp::create(
          builder, loc, agg, cm.getEnvPtr(), ::llvm::ArrayRef<int64_t>{1});
      cm->getResult(0).replaceAllUsesWith(agg);
      cm->erase();
    }

    // 2c. rype.closure_call -> extractvalue[0,1] + unrealized_conversion_cast + func.call_indirect
    for (ClosureCallOp cc : closureCallOps) {
      ::mlir::Location loc = cc.getLoc();
      ::mlir::OpBuilder builder(cc);
      ::mlir::Value closure = cc.getClosure();
      ::mlir::Value fnPtr = ::mlir::LLVM::ExtractValueOp::create(
          builder, loc, closure, ::llvm::ArrayRef<int64_t>{0});
      ::mlir::Value envPtr = ::mlir::LLVM::ExtractValueOp::create(
          builder, loc, closure, ::llvm::ArrayRef<int64_t>{1});

      ::llvm::SmallVector<::mlir::Value, 8> indArgs;
      ::llvm::SmallVector<::mlir::Type, 8> indArgTypes;
      indArgs.push_back(envPtr);
      indArgTypes.push_back(ptrTy);
      for (unsigned i = 1; i < cc->getNumOperands(); ++i) {
        indArgs.push_back(cc->getOperand(i));
        indArgTypes.push_back(cc->getOperand(i).getType());
      }
      auto fnType = builder.getFunctionType(indArgTypes, cc->getResultTypes());
      auto castOp = ::mlir::UnrealizedConversionCastOp::create(
          builder, loc, fnType, fnPtr);
      auto indCall = ::mlir::func::CallIndirectOp::create(
          builder, loc, castOp.getResult(0), indArgs);
      if (cc->getNumResults() == 1) {
        cc->getResult(0).replaceAllUsesWith(indCall.getResult(0));
      }
      cc->erase();
    }

    // 2d. rype.move & rype.borrow -> sıfır çalışma zamanı maliyeti (doğrudan operand)
    for (MoveOp m : moveOps) {
      m->getResult(0).replaceAllUsesWith(m.getValue());
      m->erase();
    }
    for (BorrowOp br : borrowOps) {
      br->getResult(0).replaceAllUsesWith(br.getValue());
      br->erase();
    }

    // 2e. rype.using -> null-guard + func.call @<dispose_fn>(val) (loc korunur)
    for (UsingOp us : usingOps) {
      ::mlir::Location loc = us.getLoc();
      ::mlir::OpBuilder builder(us);
      ::mlir::Value val = us.getValue();
      ::mlir::Value nullPtr =
          ::mlir::LLVM::ZeroOp::create(builder, loc, ptrTy);
      ::mlir::Value isNonNull = ::mlir::LLVM::ICmpOp::create(
          builder, loc, ::mlir::LLVM::ICmpPredicate::ne, val, nullPtr);
      auto ifOp = ::mlir::scf::IfOp::create(
          builder, loc, isNonNull, /*withElseRegion=*/false);
      ::mlir::OpBuilder thenBuilder = ifOp.getThenBodyBuilder();
      ::mlir::func::CallOp::create(
          thenBuilder, loc, us.getDisposeFnAttr(), ::mlir::TypeRange{},
          ::mlir::ValueRange{val});
      us->erase();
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
    return std::make_unique<RypeOwnershipVerifyPass>();
  });
  ::mlir::registerPass([]() -> std::unique_ptr<::mlir::Pass> {
    return std::make_unique<RypeDevirtualizePass>();
  });
  ::mlir::registerPass([]() -> std::unique_ptr<::mlir::Pass> {
    return std::make_unique<RypeClosureOptPass>();
  });
  ::mlir::registerPass([]() -> std::unique_ptr<::mlir::Pass> {
    return std::make_unique<RypeUnionOptPass>();
  });
  ::mlir::registerPass([]() -> std::unique_ptr<::mlir::Pass> {
    return std::make_unique<RypeEscapeAnalysisPass>();
  });
  ::mlir::registerPass([]() -> std::unique_ptr<::mlir::Pass> {
    return std::make_unique<ConvertRypeToLLVMPass>();
  });
}

} // namespace mlir::rype
