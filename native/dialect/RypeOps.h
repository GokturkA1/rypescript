// native/dialect/RypeOps.h
#ifndef RYPE_OPS_H
#define RYPE_OPS_H

#include "mlir/IR/BuiltinAttributes.h"
#include "mlir/IR/BuiltinTypes.h"
#include "mlir/IR/OpDefinition.h"
#include "mlir/IR/OpImplementation.h"
#include "mlir/Support/LogicalResult.h"
#include "mlir/Support/TypeID.h"
#include "llvm/ADT/StringRef.h"

namespace mlir::rype {

// "rype.new"() {byte_size = 24 : i64, type_id = 2 : i32, class_name = "Dog"} : () -> !llvm.ptr
class NewOp : public ::mlir::Op<
                  NewOp,
                  ::mlir::OpTrait::ZeroRegions,
                  ::mlir::OpTrait::OneResult,
                  ::mlir::OpTrait::ZeroSuccessors,
                  ::mlir::OpTrait::ZeroOperands> {
public:
  using Op::Op;
  static constexpr ::llvm::StringLiteral getOperationName() { return "rype.new"; }
  static ::llvm::ArrayRef<::llvm::StringRef> getAttributeNames() {
    static const ::llvm::StringRef names[] = {
        "byte_size", "type_id", "class_name", "stack_alloc"};
    return names;
  }

  ::mlir::IntegerAttr getByteSizeAttr();
  ::mlir::IntegerAttr getTypeIdAttr();
  ::mlir::StringAttr getClassNameAttr();
  bool isStackAlloc();
  void setStackAlloc(bool value);

  ::mlir::LogicalResult verify();
};

// %r = "rype.vcall"(%obj, %a0, ...) {class_name = "Base", method_name = "foo", router_name = "Base_vcall_foo"} : (!llvm.ptr, ...) -> T
class VCallOp : public ::mlir::Op<
                    VCallOp,
                    ::mlir::OpTrait::ZeroRegions,
                    ::mlir::OpTrait::VariadicResults,
                    ::mlir::OpTrait::ZeroSuccessors,
                    ::mlir::OpTrait::VariadicOperands> {
public:
  using Op::Op;
  static constexpr ::llvm::StringLiteral getOperationName() { return "rype.vcall"; }
  static ::llvm::ArrayRef<::llvm::StringRef> getAttributeNames() {
    static const ::llvm::StringRef names[] = {
        "class_name", "method_name", "router_name", "resolved_fn"};
    return names;
  }

  ::mlir::Value getReceiver() { return getOperation()->getOperand(0); }
  ::mlir::StringAttr getClassNameAttr();
  ::mlir::StringAttr getMethodNameAttr();
  ::mlir::StringAttr getRouterNameAttr();

  ::mlir::LogicalResult verify();
};

// %r = "rype.itable_call"(%obj, %a0, ...) {iface_name = "Speaker", method_name = "speak", router_name = "Speaker_vcall_speak"} : (!llvm.ptr, ...) -> T
class ITableCallOp : public ::mlir::Op<
                         ITableCallOp,
                         ::mlir::OpTrait::ZeroRegions,
                         ::mlir::OpTrait::VariadicResults,
                         ::mlir::OpTrait::ZeroSuccessors,
                         ::mlir::OpTrait::VariadicOperands> {
public:
  using Op::Op;
  static constexpr ::llvm::StringLiteral getOperationName() { return "rype.itable_call"; }
  static ::llvm::ArrayRef<::llvm::StringRef> getAttributeNames() {
    static const ::llvm::StringRef names[] = {
        "iface_name", "method_name", "router_name"};
    return names;
  }

  ::mlir::Value getReceiver() { return getOperation()->getOperand(0); }
  ::mlir::StringAttr getIfaceNameAttr();
  ::mlir::StringAttr getMethodNameAttr();
  ::mlir::StringAttr getRouterNameAttr();

  ::mlir::LogicalResult verify();
};

// %c = "rype.closure_make"(%fn_ptr, %env_ptr) {fn_sym = "__lambda_0"} : (!llvm.ptr, !llvm.ptr) -> !llvm.struct<(!llvm.ptr, !llvm.ptr)>
class ClosureMakeOp : public ::mlir::Op<
                          ClosureMakeOp,
                          ::mlir::OpTrait::ZeroRegions,
                          ::mlir::OpTrait::OneResult,
                          ::mlir::OpTrait::ZeroSuccessors,
                          ::mlir::OpTrait::NOperands<2>::Impl> {
public:
  using Op::Op;
  static constexpr ::llvm::StringLiteral getOperationName() { return "rype.closure_make"; }
  static ::llvm::ArrayRef<::llvm::StringRef> getAttributeNames() {
    static const ::llvm::StringRef names[] = {"fn_sym"};
    return names;
  }

  ::mlir::Value getFnPtr() { return getOperation()->getOperand(0); }
  ::mlir::Value getEnvPtr() { return getOperation()->getOperand(1); }
  ::mlir::StringAttr getFnSymAttr();

  ::mlir::LogicalResult verify();
};

// %r = "rype.closure_call"(%closure, %a0, ...) : (!llvm.struct<(!llvm.ptr, !llvm.ptr)>, ...) -> T
class ClosureCallOp : public ::mlir::Op<
                          ClosureCallOp,
                          ::mlir::OpTrait::ZeroRegions,
                          ::mlir::OpTrait::VariadicResults,
                          ::mlir::OpTrait::ZeroSuccessors,
                          ::mlir::OpTrait::VariadicOperands> {
public:
  using Op::Op;
  static constexpr ::llvm::StringLiteral getOperationName() { return "rype.closure_call"; }
  static ::llvm::ArrayRef<::llvm::StringRef> getAttributeNames() { return {}; }

  ::mlir::Value getClosure() { return getOperation()->getOperand(0); }

  ::mlir::LogicalResult verify();
};

// %m = "rype.move"(%val) {var_name = "x"} : (!llvm.ptr) -> !llvm.ptr
class MoveOp : public ::mlir::Op<
                   MoveOp,
                   ::mlir::OpTrait::ZeroRegions,
                   ::mlir::OpTrait::OneResult,
                   ::mlir::OpTrait::ZeroSuccessors,
                   ::mlir::OpTrait::OneOperand> {
public:
  using Op::Op;
  static constexpr ::llvm::StringLiteral getOperationName() { return "rype.move"; }
  static ::llvm::ArrayRef<::llvm::StringRef> getAttributeNames() {
    static const ::llvm::StringRef names[] = {"var_name"};
    return names;
  }

  ::mlir::Value getValue() { return getOperation()->getOperand(0); }
  ::mlir::StringAttr getVarNameAttr();

  ::mlir::LogicalResult verify();
};

// %b = "rype.borrow"(%val) {var_name = "x"} : (!llvm.ptr) -> !llvm.ptr
class BorrowOp : public ::mlir::Op<
                     BorrowOp,
                     ::mlir::OpTrait::ZeroRegions,
                     ::mlir::OpTrait::OneResult,
                     ::mlir::OpTrait::ZeroSuccessors,
                     ::mlir::OpTrait::OneOperand> {
public:
  using Op::Op;
  static constexpr ::llvm::StringLiteral getOperationName() { return "rype.borrow"; }
  static ::llvm::ArrayRef<::llvm::StringRef> getAttributeNames() {
    static const ::llvm::StringRef names[] = {"var_name"};
    return names;
  }

  ::mlir::Value getValue() { return getOperation()->getOperand(0); }
  ::mlir::StringAttr getVarNameAttr();

  ::mlir::LogicalResult verify();
};

// "rype.using"(%val) {dispose_fn = "MyRes_dispose", class_name = "MyRes"} : (!llvm.ptr) -> ()
class UsingOp : public ::mlir::Op<
                    UsingOp,
                    ::mlir::OpTrait::ZeroRegions,
                    ::mlir::OpTrait::ZeroResults,
                    ::mlir::OpTrait::ZeroSuccessors,
                    ::mlir::OpTrait::OneOperand> {
public:
  using Op::Op;
  static constexpr ::llvm::StringLiteral getOperationName() { return "rype.using"; }
  static ::llvm::ArrayRef<::llvm::StringRef> getAttributeNames() {
    static const ::llvm::StringRef names[] = {"dispose_fn", "class_name"};
    return names;
  }

  ::mlir::Value getValue() { return getOperation()->getOperand(0); }
  ::mlir::StringAttr getDisposeFnAttr();
  ::mlir::StringAttr getClassNameAttr();

  ::mlir::LogicalResult verify();
};

// %u = "rype.union_box"(%val) {tag = 1 : i32} : (T) -> !llvm.ptr | !llvm.struct<(i32, i64)>
class UnionBoxOp : public ::mlir::Op<
                       UnionBoxOp,
                       ::mlir::OpTrait::ZeroRegions,
                       ::mlir::OpTrait::OneResult,
                       ::mlir::OpTrait::ZeroSuccessors,
                       ::mlir::OpTrait::OneOperand> {
public:
  using Op::Op;
  static constexpr ::llvm::StringLiteral getOperationName() { return "rype.union_box"; }
  static ::llvm::ArrayRef<::llvm::StringRef> getAttributeNames() {
    static const ::llvm::StringRef names[] = {"tag"};
    return names;
  }

  ::mlir::IntegerAttr getTagAttr();
  ::mlir::Value getValue() { return getOperation()->getOperand(0); }

  ::mlir::LogicalResult verify();
};

// %v = "rype.union_unbox"(%u) {expected_tag = 1 : i32} : (!llvm.ptr | !llvm.struct<(i32, i64)>) -> T
class UnionUnboxOp : public ::mlir::Op<
                         UnionUnboxOp,
                         ::mlir::OpTrait::ZeroRegions,
                         ::mlir::OpTrait::OneResult,
                         ::mlir::OpTrait::ZeroSuccessors,
                         ::mlir::OpTrait::OneOperand> {
public:
  using Op::Op;
  static constexpr ::llvm::StringLiteral getOperationName() { return "rype.union_unbox"; }
  static ::llvm::ArrayRef<::llvm::StringRef> getAttributeNames() {
    static const ::llvm::StringRef names[] = {"expected_tag"};
    return names;
  }

  ::mlir::IntegerAttr getExpectedTagAttr();
  ::mlir::Value getUnionValue() { return getOperation()->getOperand(0); }

  ::mlir::LogicalResult verify();
};

} // namespace mlir::rype

MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::NewOp)
MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::VCallOp)
MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::ITableCallOp)
MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::ClosureMakeOp)
MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::ClosureCallOp)
MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::MoveOp)
MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::BorrowOp)
MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::UsingOp)
MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::UnionBoxOp)
MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::UnionUnboxOp)

#endif // RYPE_OPS_H
