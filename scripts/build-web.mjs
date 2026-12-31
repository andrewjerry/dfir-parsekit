import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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
for (const file of [
  "aj.svg",
  "styles.css",
  "app.js",
  "parse.js",
  "fonts/archivo.woff2",
  "fonts/plex-mono.woff2",
  "fonts/archivo.txt",
  "fonts/plex-mono.txt",
]) {
  cpSync(join(webDir, file), join(outDir, file));
}

// Extend the portfolio's demo wave across the wider drawing at build time.
const wave = Array.from({ length: 21 }, (_, i) => {
  const start = 42 + i * 5;
  const end = 118 - i * 4;
  return `<path d="M20 ${start}C143 ${start} 131 ${-48 + i * 8} 206 ${44 + i * 4}S284 ${end} 380 ${end}"/>`;
});

// Only these navigation links leave the site. All resources remain local.
const html = readFileSync(join(webDir, "index.html"), "utf8")
  .replaceAll("{{home}}", "https://andrewjerry.github.io/")
  .replace("{{repo}}", "https://github.com/andrewjerry/dfir-parsekit")
  .replace("{{wave}}", wave.join("\n          "));
writeFileSync(join(outDir, "index.html"), html);

console.log(`build:web: wrote self-contained static site to ${outDir}/`);
