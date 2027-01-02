// stage1/src/engine/TargetManager.ts
// Hedef mimari çözümleme ve tek doğruluk kaynağı LLD linker argüman üreticisi.

import { extname } from "../../std/path.ts";
import { File } from "../../std/fs.ts";
import { Process } from "../../std/process.ts";

export class ArgNode {
  val: string;
  next: ArgNode;

  constructor(val: string) {
    this.val = val;
    this.next = null;
  }
}

export class ArgList {
  head: ArgNode;
  tail: ArgNode;
  count: number;

  constructor() {
    this.head = null;
    this.tail = null;
    this.count = 0;
  }

  push(val: string): void {
    let node = new ArgNode(val);
    if (this.head === null) {
      this.head = node;
      this.tail = node;
    } else {
      this.tail.next = node;
      this.tail = node;
    }
    this.count = this.count + 1;
  }
}

export class TargetInfo {
  triple: string;
  tripleWithNull: string;
  arch: string;
  vendor: string;
  os: string;
  env: string;
  format: string;
  linkMode: string;
  isWindows: boolean;
  isLinux: boolean;
  isWasm: boolean;
  isDarwin: boolean;
  isShared: boolean;
  relocMode: number;
  dataLayout: string;
  outputExtension: string;
  linkerFlavor: string;

  constructor() {
    this.triple = "x86_64-pc-linux-gnu";
    this.tripleWithNull = "x86_64-pc-linux-gnu\0";
    this.arch = "x86_64";
    this.vendor = "pc";
    this.os = "linux";
    this.env = "gnu";
    this.format = "elf";
    this.linkMode = "dynamic";
    this.isWindows = false;
    this.isLinux = true;
    this.isWasm = false;
    this.isDarwin = false;
    this.isShared = false;
    this.relocMode = 2; // LLVMRelocPIC
    this.dataLayout = "";
    this.outputExtension = "";
    this.linkerFlavor = "link_elf";
  }
}

function strContainsTM(str: string, sub: string): boolean {
  if (str === null || sub === null) return false;
  let sLen: number = str.length;
  let subLen: number = sub.length;
  if (subLen === 0) return true;
  if (sLen < subLen) return false;
  for (let i: number = 0; i <= sLen - subLen; i++) {
    let ok: boolean = true;
    for (let j: number = 0; j < subLen; j++) {
      if (str.charCodeAt(i + j) !== sub.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function detectHostIsWindows(): boolean {
  let osEnv: string = Process.getenv("OS");
  if (osEnv !== null && strContainsTM(osEnv, "Windows")) return true;
  let winDir: string = Process.getenv("WINDIR");
  if (winDir !== null && winDir.length > 0) return true;
  if (File.exists("C:/msys64/ucrt64/lib/crt2.o")) return true;
  return false;
}

function findLinuxGccDir(): string {
  if (File.exists("/usr/lib/gcc/x86_64-pc-linux-gnu/16/crtbeginS.o") || File.exists("/usr/lib/gcc/x86_64-pc-linux-gnu/16/crtbeginT.o")) {
    return "/usr/lib/gcc/x86_64-pc-linux-gnu/16";
  }
  if (File.exists("/usr/lib/gcc/x86_64-pc-linux-gnu/15/crtbeginS.o") || File.exists("/usr/lib/gcc/x86_64-pc-linux-gnu/15/crtbeginT.o")) {
    return "/usr/lib/gcc/x86_64-pc-linux-gnu/15";
  }
  if (File.exists("/usr/lib/gcc/x86_64-pc-linux-gnu/14/crtbeginS.o") || File.exists("/usr/lib/gcc/x86_64-pc-linux-gnu/14/crtbeginT.o")) {
    return "/usr/lib/gcc/x86_64-pc-linux-gnu/14";
  }
  if (File.exists("/usr/lib/gcc/x86_64-pc-linux-gnu/13/crtbeginS.o") || File.exists("/usr/lib/gcc/x86_64-pc-linux-gnu/13/crtbeginT.o")) {
    return "/usr/lib/gcc/x86_64-pc-linux-gnu/13";
  }
  if (File.exists("/usr/lib/gcc/x86_64-linux-gnu/15/crtbeginS.o") || File.exists("/usr/lib/gcc/x86_64-linux-gnu/15/crtbeginT.o")) {
    return "/usr/lib/gcc/x86_64-linux-gnu/15";
  }
  if (File.exists("/usr/lib/gcc/x86_64-linux-gnu/14/crtbeginS.o") || File.exists("/usr/lib/gcc/x86_64-linux-gnu/14/crtbeginT.o")) {
    return "/usr/lib/gcc/x86_64-linux-gnu/14";
  }
  if (File.exists("/usr/lib/gcc/x86_64-linux-gnu/13/crtbeginS.o") || File.exists("/usr/lib/gcc/x86_64-linux-gnu/13/crtbeginT.o")) {
    return "/usr/lib/gcc/x86_64-linux-gnu/13";
  }
  if (File.exists("/usr/lib/gcc/x86_64-linux-gnu/12/crtbeginS.o") || File.exists("/usr/lib/gcc/x86_64-linux-gnu/12/crtbeginT.o")) {
    return "/usr/lib/gcc/x86_64-linux-gnu/12";
  }
  return "";
}

function getMsysRoot(): string {
  let envRoot: string = Process.getenv("MSYS2_UCRT64_ROOT");
  if (envRoot !== null && envRoot.length > 0) {
    return envRoot;
  }
  return "C:/msys64/ucrt64";
}

function findMinGWGccDir(msysRoot: string): string {
  let base: string = msysRoot + "/lib/gcc/x86_64-w64-mingw32/";
  if (File.exists(base + "16.2.0/crtbegin.o")) return base + "16.2.0";
  if (File.exists(base + "16.1.0/crtbegin.o")) return base + "16.1.0";
  if (File.exists(base + "15.2.0/crtbegin.o")) return base + "15.2.0";
  if (File.exists(base + "15.1.0/crtbegin.o")) return base + "15.1.0";
  if (File.exists(base + "14.2.0/crtbegin.o")) return base + "14.2.0";
  if (File.exists(base + "14.1.0/crtbegin.o")) return base + "14.1.0";
  if (File.exists(base + "13.2.0/crtbegin.o")) return base + "13.2.0";
  return "";
}

function resolveWindowsNodeLib(): string {
  let envLib: string = Process.getenv("RYPESCRIPT_NODE_LIB");
  if (envLib !== null && envLib.length > 0 && File.exists(envLib)) {
    return envLib;
  }
  if (File.exists("bin/libnode.a")) {
    return "bin/libnode.a";
  }
  if (File.exists("libnode.a")) {
    return "libnode.a";
  }
  return "";
}

function isLinuxBridgeArtifact(libPath: string): boolean {
  return (
    strContainsTM(libPath, "bridge.o") ||
    strContainsTM(libPath, "libbridge.a") ||
    strContainsTM(libPath, "libbridge.so") ||
    strContainsTM(libPath, "librypescript_bridge.a") ||
    strContainsTM(libPath, "librypescript_bridge.so")
  );
}

function endsWithStr(s: string, suffix: string): boolean {
  let sLen: number = s.length;
  let sufLen: number = suffix.length;
  if (sLen < sufLen) return false;
  for (let i: number = 0; i < sufLen; i++) {
    if (s.charCodeAt(sLen - sufLen + i) !== suffix.charCodeAt(i)) return false;
  }
  return true;
}

export class TargetManager {
  static hostIsWindows(): boolean {
    return detectHostIsWindows();
  }

  static getHostTriple(): string {
    if (detectHostIsWindows()) {
      return "x86_64-w64-windows-gnu";
    }
    return "x86_64-pc-linux-gnu";
  }

  static resolve(rawTarget: string, rawFormat: string, outputFile: string, isJIT: boolean, linkMode: string): TargetInfo {
    let info = new TargetInfo();
    let hostWin: boolean = detectHostIsWindows();
    let hostTriple: string = hostWin ? "x86_64-w64-windows-gnu" : "x86_64-pc-linux-gnu";

    let mode: string = linkMode;
    if (mode.length === 0) {
      mode = "dynamic";
    }

    if (isJIT) {
      info.triple = hostTriple;
      info.tripleWithNull = hostTriple + "\0";
      info.os = hostWin ? "windows" : "linux";
      info.isWindows = hostWin;
      info.isLinux = !hostWin;
      info.format = "jit";
      info.linkerFlavor = "jit";
      info.relocMode = 0;
      info.linkMode = "dynamic";
      return info;
    }

    let format: string = rawFormat;
    let targetTriple: string = rawTarget;

    const outExt: string = extname(outputFile);
    if (format.length === 0) {
      if (outExt === ".wasm") format = "wasm";
      else if (outExt === ".exe") format = "exe";
      else if (outExt === ".dll") format = "dll";
      else if (outExt === ".so") format = "so";
      else if (outExt === ".node") format = "node";
      else if (outExt === ".dylib") format = "dylib";
      else if (hostWin) format = "exe";
      else format = "elf";
    }

    if (targetTriple.length === 0) {
      if (format === "wasm") {
        targetTriple = "wasm32-unknown-unknown";
      } else if (format === "exe" || format === "dll" || format === "mingw") {
        targetTriple = hostWin ? "x86_64-w64-windows-gnu" : "x86_64-pc-windows-gnu";
      } else if (format === "coff") {
        targetTriple = "x86_64-pc-windows-msvc";
      } else if (format === "macho" || format === "dylib") {
        targetTriple = "x86_64-apple-darwin";
      } else if ((format === "node" || format === "napi") && hostWin) {
        targetTriple = "x86_64-w64-windows-gnu";
      } else {
        targetTriple = hostTriple;
      }
    }

    let isWasm: boolean = format === "wasm" || strContainsTM(targetTriple, "wasm");
    let isWindows: boolean = format === "coff" || format === "exe" || format === "dll" || format === "mingw" || strContainsTM(targetTriple, "windows") || strContainsTM(targetTriple, "mingw");
    let isDarwin: boolean = format === "macho" || format === "dylib" || strContainsTM(targetTriple, "darwin") || strContainsTM(targetTriple, "apple");
    let isLinux: boolean = !isWasm && !isWindows && !isDarwin;
    let isShared: boolean = format === "so" || format === "dll" || format === "dylib" || format === "node" || format === "napi";

    let linkerFlavor: string = "link_elf";
    if (isWasm) linkerFlavor = "link_wasm";
    else if (isWindows) {
      if (format === "coff" || strContainsTM(targetTriple, "msvc")) linkerFlavor = "link_coff";
      else linkerFlavor = "link_mingw";
    } else if (isDarwin) linkerFlavor = "link_macho";
    else linkerFlavor = "link_elf";

    let relocMode: number = 2; // LLVMRelocPIC
    if (isWasm || mode === "static" || isWindows) relocMode = 0;

    info.triple = targetTriple;
    info.tripleWithNull = targetTriple + "\0";
    info.os = isWindows ? "windows" : (isDarwin ? "darwin" : (isWasm ? "wasi" : "linux"));
    info.format = format;
    info.linkMode = mode;
    info.isWindows = isWindows;
    info.isLinux = isLinux;
    info.isWasm = isWasm;
    info.isDarwin = isDarwin;
    info.isShared = isShared;
    info.relocMode = relocMode;
    info.linkerFlavor = linkerFlavor;
    info.outputExtension = isWindows ? (isShared ? ".dll" : ".exe") : (isWasm ? ".wasm" : (isShared ? ".so" : ""));

    return info;
  }

  static getLinkerArgs(
    targetInfo: TargetInfo,
    objFile: string,
    outputFile: string,
    nativeLibsHead: ArgNode,
    extraLibDirsHead: ArgNode,
    extraLibsHead: ArgNode
  ): ArgList {
    let args = new ArgList();
    let hostWin: boolean = detectHostIsWindows();

    // 1. Linux/FreeBSD ELF Linker (ld.lld)
    if (targetInfo.linkerFlavor === "link_elf") {
      if (targetInfo.format === "elf") {
        let crtDir: string = "/usr/lib";
        if (File.exists("/usr/lib/crt1.o") || File.exists("/usr/lib/Scrt1.o")) {
          crtDir = "/usr/lib";
        } else if (File.exists("/usr/lib/x86_64-linux-gnu/crt1.o") || File.exists("/usr/lib/x86_64-linux-gnu/Scrt1.o")) {
          crtDir = "/usr/lib/x86_64-linux-gnu";
        }

        let gccDir: string = findLinuxGccDir();
        let crt1: string = crtDir + "/crt1.o";
        let crtbegin: string = gccDir.length > 0 ? (gccDir + "/crtbeginT.o") : "";
        let crtend: string = gccDir.length > 0 ? (gccDir + "/crtend.o") : "";

        if (targetInfo.linkMode !== "static") {
          if (File.exists(crtDir + "/Scrt1.o")) crt1 = crtDir + "/Scrt1.o";
          if (gccDir.length > 0) {
            crtbegin = gccDir + "/crtbeginS.o";
            crtend = gccDir + "/crtendS.o";
          }
        }

        let crti: string = crtDir + "/crti.o";
        let crtn: string = crtDir + "/crtn.o";

        if (targetInfo.linkMode === "static") {
          args.push("-static");
        } else {
          args.push("-pie");
          args.push("-dynamic-linker");
          args.push("/lib64/ld-linux-x86-64.so.2");
        }

        args.push(crt1);
        args.push(crti);
        if (crtbegin.length > 0 && File.exists(crtbegin)) {
          args.push(crtbegin);
        }
        args.push(objFile);

        let nCurr = nativeLibsHead;
        while (nCurr !== null) {
          args.push(nCurr.val);
          nCurr = nCurr.next;
        }

        args.push("-L" + crtDir);
        if (gccDir.length > 0) {
          args.push("-L" + gccDir);
        }
        let dCurr = extraLibDirsHead;
        while (dCurr !== null) {
          args.push("-L" + dCurr.val);
          if (targetInfo.linkMode !== "static") {
            args.push("-rpath=" + dCurr.val);
          }
          dCurr = dCurr.next;
        }
        if (targetInfo.linkMode !== "static") {
          args.push("-rpath=$ORIGIN");
        }

        if (targetInfo.linkMode === "static") {
          args.push("--start-group");
          let lCurr = extraLibsHead;
          while (lCurr !== null) {
            args.push("-l" + lCurr.val);
            lCurr = lCurr.next;
          }
          args.push("-lc");
          args.push("-lm");
          args.push("-lpthread");
          args.push("-ldl");
          args.push("-lgcc");
          args.push("-lgcc_eh");
          args.push("--end-group");
        } else if (targetInfo.linkMode === "standalone") {
          args.push("-Bstatic");
          args.push("-lstdc++");
          args.push("-lgcc");
          args.push("-lgcc_eh");
          args.push("-Bdynamic");
          args.push("-lc");
          args.push("-lm");
          args.push("-lpthread");
          args.push("-ldl");
          let lCurr = extraLibsHead;
          while (lCurr !== null) {
            args.push("-l" + lCurr.val);
            lCurr = lCurr.next;
          }
        } else {
          let lCurr = extraLibsHead;
          while (lCurr !== null) {
            args.push("-l" + lCurr.val);
            lCurr = lCurr.next;
          }
          args.push("-lc");
          args.push("-lm");
          args.push("-lpthread");
        }

        if (crtend.length > 0 && File.exists(crtend)) {
          args.push(crtend);
        }
        args.push(crtn);
        args.push("-o");
        args.push(outputFile);
        return args;
      }

      // Shared Object (.so / .node)
      args.push("-shared");
      args.push(objFile);
      if (File.exists("/usr/lib/libc.so") || File.exists("/usr/lib/crt1.o")) args.push("-L/usr/lib");
      if (File.exists("/usr/lib64/libc.so") || File.exists("/usr/lib64/crt1.o")) args.push("-L/usr/lib64");
      if (File.exists("/usr/lib/x86_64-linux-gnu/libc.so") || File.exists("/usr/lib/x86_64-linux-gnu/crt1.o")) args.push("-L/usr/lib/x86_64-linux-gnu");
      if (File.exists("/lib/x86_64-linux-gnu/libc.so.6")) args.push("-L/lib/x86_64-linux-gnu");
      let dCurr = extraLibDirsHead;
      while (dCurr !== null) {
        args.push("-L" + dCurr.val);
        dCurr = dCurr.next;
      }
      let nCurr = nativeLibsHead;
      while (nCurr !== null) {
        args.push(nCurr.val);
        nCurr = nCurr.next;
      }
      args.push("-lc");
      args.push("-lm");
      args.push("-lpthread");
      let lCurr = extraLibsHead;
      while (lCurr !== null) {
        args.push("-l" + lCurr.val);
        lCurr = lCurr.next;
      }
      args.push("-o");
      args.push(outputFile);
      return args;
    }

    // 2. WebAssembly Linker (wasm-ld)
    if (targetInfo.linkerFlavor === "link_wasm") {
      if (hostWin) {
        args.push("--threads=1");
      }
      args.push(objFile);
      args.push("-o");
      args.push(outputFile);
      args.push("--no-entry");
      args.push("--export-all");
      args.push("--allow-undefined");
      return args;
    }

    // 3. Windows PE/COFF Linker (lld-link)
    if (targetInfo.linkerFlavor === "link_coff") {
      if (hostWin) {
        args.push("/threads:1");
      }
      args.push(objFile);
      args.push("/out:" + outputFile);
      if (targetInfo.isShared || targetInfo.format === "dll") {
        args.push("/dll");
        args.push("/noentry");
      } else {
        args.push("/entry:main");
        args.push("/subsystem:console");
        args.push("/nodefaultlib");
      }
      return args;
    }

    // 4. Windows MinGW Linker (ld.lld -m i386pep)
    if (targetInfo.linkerFlavor === "link_mingw") {
      let msysRoot: string = getMsysRoot();
      let msysLibDir: string = msysRoot + "/lib";
      let msysTargetLibDir: string = msysRoot + "/x86_64-w64-mingw32/lib";
      let msysGccDir: string = findMinGWGccDir(msysRoot);

      let isNapi: boolean = targetInfo.format === "node" || targetInfo.format === "napi";
      let isDllLike: boolean = targetInfo.isShared || targetInfo.format === "dll" || isNapi;
      let crtObj: string = isDllLike ? (msysLibDir + "/dllcrt2.o") : (msysLibDir + "/crt2.o");
      let crtBegin: string = msysGccDir.length > 0 ? (msysGccDir + "/crtbegin.o") : "";
      let crtEnd: string = msysGccDir.length > 0 ? (msysGccDir + "/crtend.o") : "";

      args.push("-m");
      args.push("i386pep");
      if (hostWin) {
        args.push("--threads=1");
      }
      if (isDllLike) {
        args.push("--shared");
        args.push("--export-all-symbols");
      } else {
        args.push("-Bdynamic");
      }
      args.push("-o");
      args.push(outputFile);

      if (File.exists(crtObj)) args.push(crtObj);
      if (crtBegin.length > 0 && File.exists(crtBegin)) args.push(crtBegin);

      let dCurr = extraLibDirsHead;
      while (dCurr !== null) {
        args.push("-L" + dCurr.val);
        dCurr = dCurr.next;
      }
      if (File.exists(msysGccDir + "/crtbegin.o")) args.push("-L" + msysGccDir);
      if (File.exists(msysTargetLibDir + "/libkernel32.a")) args.push("-L" + msysTargetLibDir);
      if (File.exists(msysLibDir + "/crt2.o") || File.exists(msysLibDir + "/libkernel32.a")) args.push("-L" + msysLibDir);

      args.push(objFile);

      let nCurr = nativeLibsHead;
      while (nCurr !== null) {
        if (!isLinuxBridgeArtifact(nCurr.val)) {
          args.push(nCurr.val);
        }
        nCurr = nCurr.next;
      }

      if (isNapi) {
        let nodeLib: string = resolveWindowsNodeLib();
        if (nodeLib.length > 0) {
          args.push(nodeLib);
        }
      }

      // extraLibs: bin/lib<name>.dll.a varsa önceliklendir (root'taki Linux libbridge.a çakışmasını önler)
      let lCurr = extraLibsHead;
      while (lCurr !== null) {
        let impPath: string = "bin/lib" + lCurr.val + ".dll.a";
        if (File.exists(impPath)) {
          args.push(impPath);
        } else {
          args.push("-l" + lCurr.val);
        }
        lCurr = lCurr.next;
      }

      args.push("-lmingw32");
      args.push("-lgcc");
      args.push("-lgcc_eh");
      args.push("-lmoldname");
      args.push("-lmingwex");
      args.push("-lucrt");
      args.push("-lpthread");
      args.push("-ladvapi32");
      args.push("-lshell32");
      args.push("-luser32");
      args.push("-lkernel32");

      if (crtEnd.length > 0 && File.exists(crtEnd)) args.push(crtEnd);
      return args;
    }

    // 5. macOS Mach-O Linker (ld64.lld)
    if (targetInfo.linkerFlavor === "link_macho") {
      if (targetInfo.isShared || targetInfo.format === "dylib") {
        args.push("-dylib");
      }
      args.push("-o");
      args.push(outputFile);
      args.push(objFile);
      args.push("-lSystem");
      return args;
    }

    return args;
  }
}
