import { cpSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const distDir = "dist";
const webDir = "web";
const outDir = "dist-web";
const libDir = join(outDir, "lib");

rmSync(outDir, { recursive: true, force: true });
mkdirSync(libDir, { recursive: true });

function copyJs(src, dest) {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const srcPath = join(src, entry);
    const destPath = join(dest, entry);
    if (statSync(srcPath).isDirectory()) {
      copyJs(srcPath, destPath);
    } else if (entry.endsWith(".js")) {
      cpSync(srcPath, destPath);
    }
  }
}

copyJs(distDir, libDir);
for (const file of ["index.html", "styles.css", "app.js"]) {
  cpSync(join(webDir, file), join(outDir, file));
}

console.log(`build:web: wrote self-contained static site to ${outDir}/`);
