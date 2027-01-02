// native/dialect/RypeDialect.h
#ifndef RYPE_DIALECT_H
#define RYPE_DIALECT_H

#include "mlir/IR/Dialect.h"
#include "mlir/Support/TypeID.h"

namespace mlir::rype {

class RypeDialect : public ::mlir::Dialect {
public:
  explicit RypeDialect(::mlir::MLIRContext *context);
  static constexpr ::llvm::StringLiteral getDialectNamespace() { return "rype"; }

private:
  void initialize();
};

} // namespace mlir::rype

MLIR_DECLARE_EXPLICIT_TYPE_ID(::mlir::rype::RypeDialect)

#endif // RYPE_DIALECT_H
