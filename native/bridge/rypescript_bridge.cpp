// native/bridge/rypescript_bridge.cpp
#define LLVM_DISABLE_ABI_BREAKING_CHECKS_ENFORCING 1
#include "lld/Common/Driver.h"
#include "llvm/Support/raw_ostream.h"
#include <vector>

#ifdef _WIN32
#define RTS_EXPORT __declspec(dllexport)
#else
#define RTS_EXPORT
#endif

// 1. ADIM: Sistemdeki LLD makrolarının arkasında kalan tüm gizli mimari 
// linkleme fonksiyonlarını derleyiciye tek tek bildiriyoruz (Forward Declaration)
namespace lld {
    namespace elf {
        bool link(llvm::ArrayRef<const char *> args, llvm::raw_ostream &stdoutOS, llvm::raw_ostream &stderrOS, bool exitEarly, bool disableOutput);
    }
    namespace coff {
        bool link(llvm::ArrayRef<const char *> args, llvm::raw_ostream &stdoutOS, llvm::raw_ostream &stderrOS, bool exitEarly, bool disableOutput);
    }
    namespace macho {
        bool link(llvm::ArrayRef<const char *> args, llvm::raw_ostream &stdoutOS, llvm::raw_ostream &stderrOS, bool exitEarly, bool disableOutput);
    }
    namespace wasm {
        bool link(llvm::ArrayRef<const char *> args, llvm::raw_ostream &stdoutOS, llvm::raw_ostream &stderrOS, bool exitEarly, bool disableOutput);
    }
    namespace mingw {
        bool link(llvm::ArrayRef<const char *> args, llvm::raw_ostream &stdoutOS, llvm::raw_ostream &stderrOS, bool exitEarly, bool disableOutput);
    }
}

// Argüman dizisini (char**) C++ vector yapısına dönüştüren yardımcı iç fonksiyon
std::vector<const char*> prepare_args(int argc, const char** argv, const char* flavor) {
    std::vector<const char*> args;
    args.push_back(flavor); // LLD sürücüleri ilk parametre olarak program adını/flavor'ı bekler
    for (int i = 0; i < argc; i++) {
        args.push_back(argv[i]);
    }
    return args;
}

extern "C" {
    // === 1. LINUX/FREEBSD ELF LINKER ===
    RTS_EXPORT bool link_elf(int argc, const char** argv) {
        auto args = prepare_args(argc, argv, "ld.lld");
        return lld::elf::link(args, llvm::outs(), llvm::errs(), false, false);
    }

    // === 2. WINDOWS COFF LINKER (.exe/.dll) ===
    RTS_EXPORT bool link_coff(int argc, const char** argv) {
        auto args = prepare_args(argc, argv, "lld-link");
        return lld::coff::link(args, llvm::outs(), llvm::errs(), false, false);
    }

    // === 3. macOS Mach-O LINKER ===
    RTS_EXPORT bool link_macho(int argc, const char** argv) {
        auto args = prepare_args(argc, argv, "ld64.lld");
        return lld::macho::link(args, llvm::outs(), llvm::errs(), false, false);
    }

    // === 4. WebAssembly LINKER (.wasm) ===
    RTS_EXPORT bool link_wasm(int argc, const char** argv) {
        auto args = prepare_args(argc, argv, "wasm-ld");
        return lld::wasm::link(args, llvm::outs(), llvm::errs(), false, false);
    }

    // === 5. MinGW WINDOWS LINKER ===
    RTS_EXPORT bool link_mingw(int argc, const char** argv) {
        auto args = prepare_args(argc, argv, "ld.lld");
        return lld::mingw::link(args, llvm::outs(), llvm::errs(), false, false);
    }
}

// === 6. LLVM JSON AST C-ABI BRIDGE ===
#include "llvm/Support/JSON.h"
#include "llvm/Support/Allocator.h"
#include "llvm/Support/StringSaver.h"
#include <memory>

struct RtsJsonDoc {
    std::unique_ptr<llvm::json::Value> root;
    llvm::BumpPtrAllocator str_alloc;
    llvm::StringSaver str_saver;

    RtsJsonDoc() : str_saver(str_alloc) {}
};

extern "C" {
    RTS_EXPORT void* rts_json_parse(const char* json_str) {
        if (!json_str) return nullptr;
        auto expected = llvm::json::parse(json_str);
        if (!expected) return nullptr;
        auto* doc = new RtsJsonDoc();
        doc->root = std::make_unique<llvm::json::Value>(std::move(*expected));
        return doc;
    }

    RTS_EXPORT void rts_json_free(void* doc_handle) {
        if (doc_handle) {
            delete static_cast<RtsJsonDoc*>(doc_handle);
        }
    }

    RTS_EXPORT void* rts_json_get_root(void* doc_handle) {
        if (!doc_handle) return nullptr;
        return static_cast<RtsJsonDoc*>(doc_handle)->root.get();
    }

    RTS_EXPORT int rts_json_get_kind(void* node) {
        if (!node) return 0;
        auto* v = static_cast<const llvm::json::Value*>(node);
        switch (v->kind()) {
            case llvm::json::Value::Null: return 0;
            case llvm::json::Value::Boolean: return 1;
            case llvm::json::Value::Number: return 2;
            case llvm::json::Value::String: return 3;
            case llvm::json::Value::Array: return 4;
            case llvm::json::Value::Object: return 5;
        }
        return 0;
    }

    RTS_EXPORT bool rts_json_get_bool(void* node) {
        if (!node) return false;
        auto* v = static_cast<const llvm::json::Value*>(node);
        return v->getAsBoolean().value_or(false);
    }

    RTS_EXPORT double rts_json_get_number(void* node) {
        if (!node) return 0.0;
        auto* v = static_cast<const llvm::json::Value*>(node);
        return v->getAsNumber().value_or(0.0);
    }

    RTS_EXPORT const char* rts_json_get_string(void* doc_handle, void* node) {
        if (!doc_handle || !node) return "";
        auto* v = static_cast<const llvm::json::Value*>(node);
        auto s = v->getAsString();
        if (!s) return "";
        return static_cast<RtsJsonDoc*>(doc_handle)->str_saver.save(*s).data();
    }

    RTS_EXPORT void* rts_json_object_get(void* node, const char* key) {
        if (!node || !key) return nullptr;
        auto* v = static_cast<const llvm::json::Value*>(node);
        auto* obj = v->getAsObject();
        if (!obj) return nullptr;
        auto* val = obj->get(key);
        if (!val || val->kind() == llvm::json::Value::Null) return nullptr;
        return const_cast<llvm::json::Value*>(val);
    }

    RTS_EXPORT int rts_json_array_size(void* node) {
        if (!node) return 0;
        auto* v = static_cast<const llvm::json::Value*>(node);
        auto* arr = v->getAsArray();
        if (!arr) return 0;
        return static_cast<int>(arr->size());
    }

    RTS_EXPORT void* rts_json_array_get(void* node, int index) {
        if (!node || index < 0) return nullptr;
        auto* v = static_cast<const llvm::json::Value*>(node);
        auto* arr = v->getAsArray();
        if (!arr || static_cast<size_t>(index) >= arr->size()) return nullptr;
        return const_cast<llvm::json::Value*>(&(*arr)[index]);
    }
}

