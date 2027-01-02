// native/dialect/RypeCAPI.h
#ifndef RYPE_CAPI_H
#define RYPE_CAPI_H

#include "mlir-c/IR.h"

#ifdef _WIN32
#define RYPE_CAPI_EXPORT __declspec(dllexport)
#else
#define RYPE_CAPI_EXPORT __attribute__((visibility("default")))
#endif

#ifdef __cplusplus
extern "C" {
#endif

RYPE_CAPI_EXPORT void mlirRegisterRypeDialect(MlirDialectRegistry registry);
RYPE_CAPI_EXPORT void mlirRegisterRypePasses(void);

#ifdef __cplusplus
}
#endif

#endif // RYPE_CAPI_H
