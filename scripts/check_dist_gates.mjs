import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { brotliCompressSync } from "node:zlib";

const APPS = ["apps/studio-web"];
const MAX_EAGER_BROTLI_BYTES = 250 * 1024;

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const failures = [];
const nodeBuiltinRe = /["']node:(fs|path|crypto|os|url|stream|buffer|http|https|net|child_process|worker_threads)["']/;

for (const appRel of APPS) {
  const distDir = resolve(appRel, "dist");
  let allFiles = [];
  try { allFiles = walk(distDir); } catch {
    failures.push(`${appRel}: dist directory not found. Run "npm run build" first.`);
    continue;
  }

  const indexHtml = readFileSync(join(distDir, "index.html"), "utf-8");
  if (/["']\/assets\//.test(indexHtml)) failures.push(`${appRel}/dist/index.html contains root-relative '/assets/' URLs.`);

  const headersPath = join(distDir, "_headers");
  if (!existsSync(headersPath)) {
    failures.push(`${appRel}/dist/_headers is missing.`);
  } else {
    const headersText = readFileSync(headersPath, "utf-8");
    if (!/Cross-Origin-Opener-Policy:\s*same-origin/i.test(headersText)) failures.push(`${appRel}/dist/_headers missing COOP.`);
    if (!/Cross-Origin-Embedder-Policy:\s*require-corp/i.test(headersText)) failures.push(`${appRel}/dist/_headers missing COEP.`);
  }

  for (const reqFile of ["manifest.webmanifest", "sw.js"]) {
    if (!existsSync(join(distDir, reqFile))) failures.push(`${appRel}/dist/${reqFile} is missing.`);
  }

  const workerPath = join(distDir,"sw.js");
  if (existsSync(workerPath) && !/const version = "[a-f0-9]{64}";/.test(readFileSync(workerPath,"utf8"))) {
    failures.push(`${appRel}/dist/sw.js is not build-versioned.`);
  }

  const eagerRefs = [...indexHtml.matchAll(/(?:src|href)=["'](\.\/assets\/[^"']+)["']/g)].map((m) => m[1]);
  let eagerBrotliBytes = 0;
  for (const ref of eagerRefs) {
    if (/(\.wasm|mesher-gmsh|solver-fea)/i.test(ref)) failures.push(`${appRel} eagerly references lazy-only asset: ${ref}`);
    const abs = resolve(distDir, ref);
    if (existsSync(abs) && (ref.endsWith(".js") || ref.endsWith(".css"))) {
      eagerBrotliBytes += brotliCompressSync(readFileSync(abs)).byteLength;
    }
  }
  if (eagerBrotliBytes > MAX_EAGER_BROTLI_BYTES) {
    failures.push(`${appRel} eager JS+CSS Brotli ${(eagerBrotliBytes / 1024).toFixed(1)} KB exceeds ${(MAX_EAGER_BROTLI_BYTES / 1024).toFixed(0)} KB budget.`);
  }

  for (const file of allFiles) {
    if (!file.endsWith(".js") && !file.endsWith(".mjs") && !file.endsWith(".html")) continue;
    const text = readFileSync(file, "utf-8");
    const rel = file.slice(distDir.length + 1).replaceAll("\\", "/");
    if (file.endsWith(".js") || file.endsWith(".mjs")) {
      const m = text.match(nodeBuiltinRe);
      if (m) failures.push(`${appRel}/dist/${rel} contains Node.js built-in: ${m[0]}`);
      if (/["']\/assets\//.test(text)) failures.push(`${appRel}/dist/${rel} contains root-relative '/assets/' leak.`);
    }
  }
  console.log(`Checked ${appRel}: ${allFiles.length} files, eager ${(eagerBrotliBytes / 1024).toFixed(1)} KB brotli`);
}

if (failures.length > 0) {
  console.error("Static dist gate FAILED:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("Static dist gate PASSED.");
