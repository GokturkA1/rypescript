// native/dialect/RypeCAPI.cpp
#include "RypeCAPI.h"
#include "RypeDialect.h"
#include "RypePasses.h"

#include "mlir/CAPI/IR.h"

extern "C" {

RYPE_CAPI_EXPORT void mlirRegisterRypeDialect(MlirDialectRegistry registry) {
  unwrap(registry)->insert<::mlir::rype::RypeDialect>();
}

RYPE_CAPI_EXPORT void mlirRegisterRypePasses(void) {
  ::mlir::rype::registerRypePasses();
}

} // extern "C"
