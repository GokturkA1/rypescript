// scripts/fetch-seed.mjs
// Sabitlenmiş RypeScript seed ikilisini (bootstrap.json) bin/seed/ altına indirir ve SHA-256 doğrular.
// RYPESCRIPT_SEED ortam değişkeni verilirse doğrudan onu kullanır.

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const binDir = path.join(rootDir, "bin");
const seedRoot = path.join(binDir, "seed");
const manifestPath = path.join(rootDir, "bootstrap.json");

if (process.env.RYPESCRIPT_SEED) {
  const overridePath = path.resolve(rootDir, process.env.RYPESCRIPT_SEED);
  if (!fs.existsSync(overridePath)) {
    console.error(`Hata: RYPESCRIPT_SEED dosyası bulunamadı: ${overridePath}`);
    process.exit(1);
  }
  console.log(`[fetch-seed] RYPESCRIPT_SEED kullanılıyor: ${overridePath}`);
  process.exit(0);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const platKey = `${process.platform}-${process.arch}`;
const spec = manifest.platforms[platKey];
if (!spec) {
  console.error(`Hata: Desteklenmeyen seed platformu: ${platKey} (desteklenen: ${Object.keys(manifest.platforms).join(", ")})`);
  process.exit(1);
}

const extractedDir = path.join(seedRoot, spec.dir);
const seedBin = path.join(extractedDir, spec.binary);
const metaPath = path.join(seedRoot, ".seed-meta.json");
const archivePath = path.join(seedRoot, spec.asset);

function sha256File(filePath) {
  const h = crypto.createHash("sha256");
  h.update(fs.readFileSync(filePath));
  return h.digest("hex");
}

function isAlreadyValid() {
  if (!fs.existsSync(seedBin) || !fs.existsSync(metaPath)) return false;
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    return (
      meta.version === manifest.version &&
      meta.asset === spec.asset &&
      meta.sha256 === spec.sha256
    );
  } catch {
    return false;
  }
}

if (isAlreadyValid()) {
  console.log(`✓ [fetch-seed] Hazır seed doğrulandı: ${seedBin} (${manifest.version})`);
  process.exit(0);
}

fs.mkdirSync(seedRoot, { recursive: true });
const baseUrl = `https://github.com/${manifest.repository}/releases/download/${manifest.version}`;

async function downloadTo(url, destPath) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`İndirme başarısız (${res.status} ${res.statusText}): ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
}

function parseChecksumForAsset(sumsText, assetName) {
  for (const line of sumsText.split(/\r?\n/)) {
    const m = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (m && m[2].trim() === assetName) {
      return m[1].toLowerCase();
    }
  }
  return null;
}

console.log(`[fetch-seed] ${manifest.version} (${platKey}) indiriliyor...`);
const sumsPath = path.join(seedRoot, manifest.checksumsAsset);
await downloadTo(`${baseUrl}/${manifest.checksumsAsset}`, sumsPath);
const sumsText = fs.readFileSync(sumsPath, "utf8");
const expectedFromSums = parseChecksumForAsset(sumsText, spec.asset);
if (!expectedFromSums) {
  throw new Error(`SHA256SUMS.txt içinde '${spec.asset}' kaydı bulunamadı!`);
}
if (expectedFromSums !== spec.sha256.toLowerCase()) {
  throw new Error(
    `SHA-256 uyuşmazlığı (bootstrap.json vs SHA256SUMS.txt): ${spec.sha256} != ${expectedFromSums}`
  );
}

if (!fs.existsSync(archivePath) || sha256File(archivePath) !== expectedFromSums) {
  await downloadTo(`${baseUrl}/${spec.asset}`, archivePath);
}

const actualHash = sha256File(archivePath);
if (actualHash !== expectedFromSums) {
  fs.unlinkSync(archivePath);
  throw new Error(`SHA-256 doğrulaması başarısız (${spec.asset}): beklenen ${expectedFromSums}, alınan ${actualHash}`);
}
console.log(`✓ [fetch-seed] SHA-256 doğrulandı: ${actualHash}`);

if (fs.existsSync(extractedDir)) {
  fs.rmSync(extractedDir, { recursive: true, force: true });
}

if (spec.asset.endsWith(".tar.gz")) {
  execFileSync("tar", ["-xzf", archivePath, "-C", seedRoot], { stdio: "inherit" });
} else if (spec.asset.endsWith(".zip")) {
  execFileSync(
    process.platform === "win32" ? "powershell.exe" : "unzip",
    process.platform === "win32"
      ? ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${archivePath}' -DestinationPath '${seedRoot}' -Force`]
      : ["-o", archivePath, "-d", seedRoot],
    { stdio: "inherit" }
  );
} else {
  throw new Error(`Desteklenmeyen arşiv formatı: ${spec.asset}`);
}

if (!fs.existsSync(seedBin)) {
  throw new Error(`Arşiv içinde beklenen seed ikilisi bulunamadı: ${seedBin}`);
}

if (process.platform !== "win32") {
  fs.chmodSync(seedBin, 0o755);
  for (const name of fs.readdirSync(extractedDir)) {
    if (name.endsWith(".so") || name.includes(".so.")) {
      try { fs.chmodSync(path.join(extractedDir, name), 0o755); } catch {}
    }
  }
}

fs.writeFileSync(
  metaPath,
  JSON.stringify(
    {
      version: manifest.version,
      platform: platKey,
      asset: spec.asset,
      sha256: actualHash,
      dir: spec.dir,
      binary: spec.binary,
    },
    null,
    2
  ) + "\n",
  "utf8"
);

try { fs.unlinkSync(archivePath); } catch {}
console.log(`✓ [fetch-seed] Seed hazır: ${seedBin}`);
