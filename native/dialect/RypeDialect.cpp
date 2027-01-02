// native/dialect/RypeDialect.cpp
#include "RypeDialect.h"
#include "RypeOps.h"

MLIR_DEFINE_EXPLICIT_TYPE_ID(::mlir::rype::RypeDialect)

namespace mlir::rype {

RypeDialect::RypeDialect(::mlir::MLIRContext *context)
    : ::mlir::Dialect(getDialectNamespace(), context,
                      ::mlir::TypeID::get<RypeDialect>()) {
  initialize();
}

void RypeDialect::initialize() {
  addOperations<
      NewOp,
      VCallOp,
      ITableCallOp,
      ClosureMakeOp,
      ClosureCallOp,
      MoveOp,
      BorrowOp,
      UsingOp,
      UnionBoxOp,
      UnionUnboxOp>();
}

} // namespace mlir::rype
