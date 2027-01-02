// native/dialect/RypeOps.cpp
#include "RypeOps.h"
#include "mlir/Dialect/LLVMIR/LLVMDialect.h"

MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::NewOp)
MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::VCallOp)
MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::ITableCallOp)
MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::ClosureMakeOp)
MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::ClosureCallOp)
MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::MoveOp)
MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::BorrowOp)
MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::UsingOp)
MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::UnionBoxOp)
MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::UnionUnboxOp)

namespace mlir::rype {

static bool isTaggedUnionStructType(::mlir::Type t) {
  auto st = ::llvm::dyn_cast<::mlir::LLVM::LLVMStructType>(t);
  if (!st || st.isOpaque() || st.isIdentified()) return false;
  auto body = st.getBody();
  if (body.size() != 2) return false;
  auto t0 = ::llvm::dyn_cast<::mlir::IntegerType>(body[0]);
  auto t1 = ::llvm::dyn_cast<::mlir::IntegerType>(body[1]);
  return t0 && t0.getWidth() == 32 && t1 && t1.getWidth() == 64;
}

static bool isUnionContainerType(::mlir::Type t) {
  return ::llvm::isa<::mlir::LLVM::LLVMPointerType>(t) || isTaggedUnionStructType(t);
}

static bool isFatPointerClosureType(::mlir::Type t) {
  auto st = ::llvm::dyn_cast<::mlir::LLVM::LLVMStructType>(t);
  if (!st || st.isOpaque() || st.isIdentified()) return false;
  auto body = st.getBody();
  if (body.size() != 2) return false;
  return ::llvm::isa<::mlir::LLVM::LLVMPointerType>(body[0]) &&
         ::llvm::isa<::mlir::LLVM::LLVMPointerType>(body[1]);
}

static bool isSupportedUnionPayloadType(::mlir::Type t) {
  if (::llvm::isa<::mlir::LLVM::LLVMPointerType>(t)) return true;
  if (auto it = ::llvm::dyn_cast<::mlir::IntegerType>(t)) {
    unsigned w = it.getWidth();
    return w == 1 || w == 8 || w == 16 || w == 32 || w == 64;
  }
  if (::llvm::isa<::mlir::Float32Type, ::mlir::Float64Type>(t)) return true;
  return false;
}

// === NewOp ===

::mlir::IntegerAttr NewOp::getByteSizeAttr() {
  return getOperation()->getAttrOfType<::mlir::IntegerAttr>("byte_size");
}

::mlir::IntegerAttr NewOp::getTypeIdAttr() {
  return getOperation()->getAttrOfType<::mlir::IntegerAttr>("type_id");
}

::mlir::StringAttr NewOp::getClassNameAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("class_name");
}

bool NewOp::isStackAlloc() {
  auto attr = getOperation()->getAttrOfType<::mlir::BoolAttr>("stack_alloc");
  return attr && attr.getValue();
}

void NewOp::setStackAlloc(bool value) {
  getOperation()->setAttr(
      "stack_alloc", ::mlir::BoolAttr::get(getOperation()->getContext(), value));
}

::mlir::LogicalResult NewOp::verify() {
  if (!::llvm::isa<::mlir::LLVM::LLVMPointerType>(getOperation()->getResult(0).getType())) {
    return emitOpError("result type must be !llvm.ptr");
  }
  auto byteSize = getByteSizeAttr();
  if (!byteSize || !byteSize.getType().isInteger(64)) {
    return emitOpError("requires i64 'byte_size' attribute");
  }
  if (byteSize.getInt() < 8) {
    return emitOpError("'byte_size' must be >= 8");
  }
  auto typeId = getTypeIdAttr();
  if (!typeId || !typeId.getType().isInteger(32)) {
    return emitOpError("requires i32 'type_id' attribute");
  }
  if (typeId.getInt() < 0) {
    return emitOpError("'type_id' must be >= 0");
  }
  auto clsName = getClassNameAttr();
  if (!clsName || clsName.getValue().empty()) {
    return emitOpError("requires non-empty string 'class_name' attribute");
  }
  return ::mlir::success();
}

// === VCallOp ===

::mlir::StringAttr VCallOp::getClassNameAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("class_name");
}

::mlir::StringAttr VCallOp::getMethodNameAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("method_name");
}

::mlir::StringAttr VCallOp::getRouterNameAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("router_name");
}

::mlir::LogicalResult VCallOp::verify() {
  if (getOperation()->getNumOperands() < 1) {
    return emitOpError("requires at least 1 operand (object pointer)");
  }
  if (!::llvm::isa<::mlir::LLVM::LLVMPointerType>(getOperation()->getOperand(0).getType())) {
    return emitOpError("first operand (object) must be !llvm.ptr");
  }
  if (getOperation()->getNumResults() > 1) {
    return emitOpError("supports at most 1 result");
  }
  auto clsName = getClassNameAttr();
  auto methodName = getMethodNameAttr();
  auto routerName = getRouterNameAttr();
  if (!clsName || clsName.getValue().empty()) {
    return emitOpError("requires non-empty string 'class_name' attribute");
  }
  if (!methodName || methodName.getValue().empty()) {
    return emitOpError("requires non-empty string 'method_name' attribute");
  }
  if (!routerName || routerName.getValue().empty()) {
    return emitOpError("requires non-empty string 'router_name' attribute");
  }
  return ::mlir::success();
}

// === ITableCallOp ===

::mlir::StringAttr ITableCallOp::getIfaceNameAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("iface_name");
}

::mlir::StringAttr ITableCallOp::getMethodNameAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("method_name");
}

::mlir::StringAttr ITableCallOp::getRouterNameAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("router_name");
}

::mlir::LogicalResult ITableCallOp::verify() {
  if (getOperation()->getNumOperands() < 1) {
    return emitOpError("requires at least 1 operand (object pointer)");
  }
  if (!::llvm::isa<::mlir::LLVM::LLVMPointerType>(getOperation()->getOperand(0).getType())) {
    return emitOpError("first operand (object) must be !llvm.ptr");
  }
  if (getOperation()->getNumResults() > 1) {
    return emitOpError("supports at most 1 result");
  }
  auto ifaceName = getIfaceNameAttr();
  auto methodName = getMethodNameAttr();
  auto routerName = getRouterNameAttr();
  if (!ifaceName || ifaceName.getValue().empty()) {
    return emitOpError("requires non-empty string 'iface_name' attribute");
  }
  if (!methodName || methodName.getValue().empty()) {
    return emitOpError("requires non-empty string 'method_name' attribute");
  }
  if (!routerName || routerName.getValue().empty()) {
    return emitOpError("requires non-empty string 'router_name' attribute");
  }
  return ::mlir::success();
}

// === ClosureMakeOp ===

::mlir::StringAttr ClosureMakeOp::getFnSymAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("fn_sym");
}

::mlir::LogicalResult ClosureMakeOp::verify() {
  if (!::llvm::isa<::mlir::LLVM::LLVMPointerType>(getOperation()->getOperand(0).getType()) ||
      !::llvm::isa<::mlir::LLVM::LLVMPointerType>(getOperation()->getOperand(1).getType())) {
    return emitOpError("operands (fn_ptr, env_ptr) must both be !llvm.ptr");
  }
  if (!isFatPointerClosureType(getOperation()->getResult(0).getType())) {
    return emitOpError("result type must be !llvm.struct<(!llvm.ptr, !llvm.ptr)>");
  }
  return ::mlir::success();
}

// === ClosureCallOp ===

::mlir::LogicalResult ClosureCallOp::verify() {
  if (getOperation()->getNumOperands() < 1) {
    return emitOpError("requires at least 1 operand (closure fat pointer)");
  }
  if (!isFatPointerClosureType(getOperation()->getOperand(0).getType())) {
    return emitOpError("first operand (closure) must be !llvm.struct<(!llvm.ptr, !llvm.ptr)>");
  }
  if (getOperation()->getNumResults() > 1) {
    return emitOpError("supports at most 1 result");
  }
  return ::mlir::success();
}

// === MoveOp ===

::mlir::StringAttr MoveOp::getVarNameAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("var_name");
}

::mlir::LogicalResult MoveOp::verify() {
  if (!::llvm::isa<::mlir::LLVM::LLVMPointerType>(getOperation()->getOperand(0).getType()) ||
      !::llvm::isa<::mlir::LLVM::LLVMPointerType>(getOperation()->getResult(0).getType())) {
    return emitOpError("operand and result must both be !llvm.ptr");
  }
  return ::mlir::success();
}

// === BorrowOp ===

::mlir::StringAttr BorrowOp::getVarNameAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("var_name");
}

::mlir::LogicalResult BorrowOp::verify() {
  if (!::llvm::isa<::mlir::LLVM::LLVMPointerType>(getOperation()->getOperand(0).getType()) ||
      !::llvm::isa<::mlir::LLVM::LLVMPointerType>(getOperation()->getResult(0).getType())) {
    return emitOpError("operand and result must both be !llvm.ptr");
  }
  return ::mlir::success();
}

// === UsingOp ===

::mlir::StringAttr UsingOp::getDisposeFnAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("dispose_fn");
}

::mlir::StringAttr UsingOp::getClassNameAttr() {
  return getOperation()->getAttrOfType<::mlir::StringAttr>("class_name");
}

::mlir::LogicalResult UsingOp::verify() {
  if (!::llvm::isa<::mlir::LLVM::LLVMPointerType>(getOperation()->getOperand(0).getType())) {
    return emitOpError("operand must be !llvm.ptr");
  }
  auto disp = getDisposeFnAttr();
  if (!disp || disp.getValue().empty()) {
    return emitOpError("requires non-empty string 'dispose_fn' attribute");
  }
  return ::mlir::success();
}

// === UnionBoxOp ===

::mlir::IntegerAttr UnionBoxOp::getTagAttr() {
  return getOperation()->getAttrOfType<::mlir::IntegerAttr>("tag");
}

::mlir::LogicalResult UnionBoxOp::verify() {
  auto tag = getTagAttr();
  if (!tag || !tag.getType().isInteger(32)) {
    return emitOpError("requires i32 'tag' attribute");
  }
  int64_t t = tag.getInt();
  if (t < 0 || t > 5) {
    return emitOpError("'tag' must be between 0 and 5");
  }
  if (!isSupportedUnionPayloadType(getOperation()->getOperand(0).getType())) {
    return emitOpError("unsupported payload operand type for union boxing");
  }
  if (!isUnionContainerType(getOperation()->getResult(0).getType())) {
    return emitOpError("result type must be !llvm.ptr or !llvm.struct<(i32, i64)>");
  }
  return ::mlir::success();
}

// === UnionUnboxOp ===

::mlir::IntegerAttr UnionUnboxOp::getExpectedTagAttr() {
  return getOperation()->getAttrOfType<::mlir::IntegerAttr>("expected_tag");
}

::mlir::LogicalResult UnionUnboxOp::verify() {
  auto tag = getExpectedTagAttr();
  if (!tag || !tag.getType().isInteger(32)) {
    return emitOpError("requires i32 'expected_tag' attribute");
  }
  int64_t t = tag.getInt();
  if (t < 0 || t > 5) {
    return emitOpError("'expected_tag' must be between 0 and 5");
  }
  if (!isUnionContainerType(getOperation()->getOperand(0).getType())) {
    return emitOpError("operand type must be !llvm.ptr or !llvm.struct<(i32, i64)>");
  }
  if (!isSupportedUnionPayloadType(getOperation()->getResult(0).getType())) {
    return emitOpError("unsupported target result type for union unboxing");
  }
  return ::mlir::success();
}

} // namespace mlir::rype
