// scripts/check-std-parity.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const dirA = "src/std";
const dirB = "stage1/src/std";

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const listTs = (dir) =>
  fs.readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .sort();

const filesA = listTs(dirA);
const filesB = listTs(dirB);
const all = Array.from(new Set([...filesA, ...filesB])).sort();

let okCount = 0;
const diffs = [];

for (const name of all) {
  const pA = path.join(dirA, name);
  const pB = path.join(dirB, name);
  if (!fs.existsSync(pA) || !fs.existsSync(pB)) {
    diffs.push(`Eksik dosya: ${name} (${dirA}: ${fs.existsSync(pA)}, ${dirB}: ${fs.existsSync(pB)})`);
    continue;
  }
  const hA = sha(fs.readFileSync(pA));
  const hB = sha(fs.readFileSync(pB));
  if (hA === hB) {
    console.log(`  ✓ ${name.padEnd(20)} ${hA.slice(0, 16)}`);
    okCount++;
  } else {
    diffs.push(`Hash farkı: ${name} (${hA} != ${hB})`);
  }
}

console.log(`[check-std-parity] ${okCount}/${all.length} dosya birebir aynı.`);
if (diffs.length > 0) {
  for (const d of diffs) console.error(`  ✗ ${d}`);
  process.exit(1);
}
