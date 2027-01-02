// scripts/check-cycles.mjs
import fs from "node:fs";
import path from "node:path";

const targetRoots = process.argv.slice(2);
if (targetRoots.length === 0) {
  targetRoots.push("src", "std");
}
const files = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full);
    else if (ent.name.endsWith(".ts")) files.push(full.replace(/\\/g, "/"));
  }
}

for (const root of targetRoots) walk(root);
const targetLabel = targetRoots.join(" + ");
const fileSet = new Set(files);
const graph = new Map();

for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const deps = [];
  const re = /from\s+["']([^"']+\.ts)["']/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const dep = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1]));
    if (fileSet.has(dep)) deps.push(dep);
  }
  graph.set(f, deps);
}

const visited = new Set();
const stack = new Set();
const cycles = [];

function dfs(node, trail) {
  visited.add(node);
  stack.add(node);
  for (const dep of graph.get(node) || []) {
    if (!visited.has(dep)) {
      dfs(dep, [...trail, dep]);
    } else if (stack.has(dep)) {
      cycles.push([...trail.slice(trail.indexOf(dep)), dep].join(" -> "));
    }
  }
  stack.delete(node);
}

for (const f of files) {
  if (!visited.has(f)) dfs(f, [f]);
}

console.log(`[check-cycles] ${targetLabel}: ${files.length} TS dosyası, ${cycles.length} döngü`);
if (cycles.length > 0) {
  for (const c of cycles) console.error(`  CYCLE: ${c}`);
  process.exit(1);
}
console.log("✓ Import grafiğinde 0 döngü.");
