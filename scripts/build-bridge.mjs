// scripts/build-bridge.mjs
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const binDir = path.join(rootDir, "bin");
const bridgeSrc = path.join(rootDir, "native", "bridge", "rypescript_bridge.cpp");

if (!fs.existsSync(bridgeSrc)) {
  console.error(`Hata: Bridge kaynak dosyası bulunamadı: ${bridgeSrc}`);
  process.exit(1);
}
fs.mkdirSync(binDir, { recursive: true });

if (process.platform === "win32") {
  const msysRoot = (process.env.MSYS2_UCRT64_ROOT || "C:\\msys64\\ucrt64").replace(/\//g, "\\");
  const msysBin = path.join(msysRoot, "bin");
  const msysLib = path.join(msysRoot, "lib");
  const clangxx = path.join(msysBin, "clang++.exe");
  const dlltool = path.join(msysBin, "llvm-dlltool.exe");
  const readobj = path.join(msysBin, "llvm-readobj.exe");

  if (!fs.existsSync(clangxx)) {
    console.error(`Hata: MSYS2 UCRT64 clang++.exe bulunamadı: ${clangxx}`);
    process.exit(1);
  }

  // Locate libLLVM import lib dynamically (e.g. libLLVM-23.dll.a)
  let llvmImp = null;
  if (fs.existsSync(msysLib)) {
    const matches = fs.readdirSync(msysLib)
      .filter((f) => /^libLLVM(-\d+)?\.dll\.a$/i.test(f))
      .sort()
      .reverse();
    if (matches.length > 0) llvmImp = path.join(msysLib, matches[0]);
  }
  if (!llvmImp) {
    console.error(`Hata: ${msysLib} altında libLLVM-*.dll.a bulunamadı.`);
    process.exit(1);
  }

  const outDll = path.join(binDir, "rypescript_bridge.dll");
  const outImp = path.join(binDir, "librypescript_bridge.dll.a");
  const defPath = path.join(binDir, "rypescript_bridge.def");

  const args = [
    "-O3",
    "-std=c++17",
    "-shared",
    "-fuse-ld=lld",
    `-I${path.join(msysRoot, "include")}`,
    bridgeSrc,
    "-o", outDll,
    `-L${msysLib}`,
    "-Wl,--start-group",
    "-llldMinGW",
    "-llldCOFF",
    "-llldELF",
    "-llldMachO",
    "-llldWasm",
    "-llldCommon",
    "-Wl,--end-group",
    llvmImp,
    "-lz",
    "-lzstd",
    "-lws2_32",
    "-lole32",
    "-luuid",
    "-lntdll",
  ];

  console.log(`[build-bridge] Derleniyor (Windows UCRT64): ${outDll}`);
  const env = { ...process.env, PATH: `${msysBin};${process.env.PATH || ""}` };
  execFileSync(clangxx, args, { stdio: "inherit", env });

  // Export tablosundan import kütüphanesi üret
  const dump = execFileSync(readobj, ["--coff-exports", outDll], { encoding: "utf8", env });
  const exports = [];
  for (const line of dump.split(/\r?\n/)) {
    const m = line.match(/Name:\s+(\S+)/);
    if (m && (m[1].startsWith("link_") || m[1].startsWith("rts_json_"))) {
      exports.push(m[1]);
    }
  }
  if (exports.length === 0) {
    console.error("Hata: rypescript_bridge.dll içinden export bulunamadı.");
    process.exit(1);
  }
  const defContent = [
    "LIBRARY rypescript_bridge.dll",
    "EXPORTS",
    ...exports.sort().map((s) => `  ${s}`),
    "",
  ].join("\n");
  fs.writeFileSync(defPath, defContent, "utf8");
  execFileSync(dlltool, ["-d", defPath, "-l", outImp, "-m", "i386:x86-64"], { stdio: "inherit", env });
  fs.unlinkSync(defPath);

  console.log(`✓ [build-bridge] ${outDll} (${fs.statSync(outDll).size} B)`);
  console.log(`✓ [build-bridge] ${outImp} (${fs.statSync(outImp).size} B, ${exports.length} exports)`);
} else {
  const outSo = path.join(binDir, "librypescript_bridge.so");
  const llvmConfig = process.env.LLVM_CONFIG || "llvm-config";
  const cxx = process.env.CXX || "clang++";

  const cxxFlagsRaw = execFileSync(llvmConfig, ["--cxxflags"], { encoding: "utf8" }).trim();
  const ldFlagsRaw = execFileSync(llvmConfig, ["--ldflags"], { encoding: "utf8" }).trim();
  const sysLibsRaw = execFileSync(llvmConfig, ["--system-libs"], { encoding: "utf8" }).trim();
  const libsRaw = execFileSync(llvmConfig, ["--libs"], { encoding: "utf8" }).trim();

  const splitFlags = (s) => s.split(/\s+/).filter(Boolean);
  const args = [
    "-O3",
    "-shared",
    "-fPIC",
    bridgeSrc,
    "-o", outSo,
    ...splitFlags(cxxFlagsRaw),
    ...splitFlags(ldFlagsRaw),
    "-Wl,--start-group",
    "-llldMinGW",
    "-llldCOFF",
    "-llldELF",
    "-llldMachO",
    "-llldWasm",
    "-llldCommon",
    ...splitFlags(libsRaw),
    "-Wl,--end-group",
    ...splitFlags(sysLibsRaw),
    "-Wl,-rpath,$ORIGIN",
  ];

  console.log(`[build-bridge] Derleniyor (Linux): ${outSo}`);
  execFileSync(cxx, args, { stdio: "inherit" });
  console.log(`✓ [build-bridge] ${outSo} (${fs.statSync(outSo).size} B)`);
}
