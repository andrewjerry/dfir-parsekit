import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const failures = [];

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) files.push(...walk(fullPath));
    else files.push(fullPath);
  }
  return files;
}

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
  failures.push(`package.json must have zero runtime dependencies (found: ${Object.keys(pkg.dependencies).join(", ")})`);
}

const forbiddenSourcePatterns = [
  { name: "innerHTML", pattern: /\.innerHTML\b/ },
  { name: "outerHTML", pattern: /\.outerHTML\b/ },
  { name: "document.write", pattern: /\bdocument\.write\s*\(/ },
  { name: "eval", pattern: /\beval\s*\(/ },
  { name: "new Function", pattern: /\bnew\s+Function\s*\(/ },
  { name: "external scoped import", pattern: /\bfrom\s+["']@[^"']+["']/ },
];

for (const dir of ["src", "web"]) {
  for (const file of walk(dir)) {
    if (!/\.(?:ts|js|mjs|html|css)$/.test(file)) continue;
    const content = readFileSync(file, "utf8");
    for (const rule of forbiddenSourcePatterns) {
      if (rule.pattern.test(content)) {
        failures.push(`${file}: forbidden pattern "${rule.name}"`);
      }
    }
    if (dir === "web" && /https?:\/\//i.test(content)) {
      failures.push(`${file}: web utility must not reference external URLs or CDNs`);
    }
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  process.exit(1);
}

console.log("lint: OK (zero runtime deps, no unsafe DOM sinks, no external web URLs)");
