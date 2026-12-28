import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { APP_VERSION } from "@g3d/core-contracts";

const REPO_ROOT = resolve(__dirname, "../../..");

const NODE_BUILTINS = new Set([
  "assert", "buffer", "child_process", "cluster", "crypto", "dgram", "dns",
  "events", "fs", "http", "http2", "https", "net", "os", "path", "perf_hooks",
  "process", "querystring", "readline", "stream", "string_decoder", "timers",
  "tls", "tty", "url", "util", "v8", "vm", "worker_threads", "zlib",
]);

function toPosix(absPath: string): string {
  return relative(REPO_ROOT, absPath).split("\\").join("/");
}

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  let entries: string[];
  try { entries = readdirSync(dir); } catch { return out; }
  for (const entry of entries) {
    if (entry === "node_modules" || entry === "dist" || entry === "wasm-pkg" || entry === "wasm-pkg-seq") continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkSourceFiles(full));
    else if ((entry.endsWith(".ts") || entry.endsWith(".tsx")) && !entry.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

function readImportSpecifiers(absPath: string): Array<{ spec: string; line: number }> {
  const sourceText = readFileSync(absPath, "utf-8");
  const sf = ts.createSourceFile(absPath, sourceText, ts.ScriptTarget.ES2022, true);
  const specs: Array<{ spec: string; line: number }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      specs.push({ spec: node.moduleSpecifier.text, line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specs.push({ spec: node.moduleSpecifier.text, line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return specs;
}

function getLayer(relPath: string): number | null {
  if (relPath.startsWith("packages/core-contracts/src/")) return 0;
  if (/^apps\/[^/]+\/src\/state\//.test(relPath)) return 1;
  if (relPath.startsWith("packages/kernel-") || relPath.startsWith("packages/mesher-") || relPath.startsWith("packages/solver-") || relPath.startsWith("packages/ei-")) return 2;
  if (relPath.startsWith("packages/exporter-")) return 3;
  if (relPath.startsWith("packages/viewport-gpu/src/") || /^apps\/[^/]+\/src\/viewport\//.test(relPath)) return 4;
  if (/^apps\/[^/]+\/src\/ui\//.test(relPath)) return 5;
  if (/^apps\/[^/]+\/src\/app\//.test(relPath)) return 6;
  if (/^apps\/[^/]+\/src\//.test(relPath)) return 5;
  return null;
}

describe("M38 Architecture & Governance Boundaries", () => {
  const appDirs = readdirSync(join(REPO_ROOT, "apps"));
  const prodFiles = [
    ...walkSourceFiles(join(REPO_ROOT, "packages")),
    ...appDirs.flatMap((a) => walkSourceFiles(join(REPO_ROOT, "apps", a, "src"))),
  ];

  it("enforces <= 450 LOC per production source file", () => {
    const oversized: string[] = [];
    for (const file of prodFiles) {
      const loc = readFileSync(file, "utf-8").split("\n").length;
      if (loc > 450) oversized.push(`${toPosix(file)} (${loc} LOC)`);
    }
    expect(oversized).toEqual([]);
  });

  it("forbids Node.js built-in imports anywhere in production src/", () => {
    const violations: string[] = [];
    for (const file of prodFiles) {
      const rel = toPosix(file);
      for (const { spec, line } of readImportSpecifiers(file)) {
        const bare = spec.startsWith("node:") ? spec.slice(5) : spec;
        if (spec.startsWith("node:") || NODE_BUILTINS.has(bare)) {
          violations.push(`${rel}:${line} imports Node built-in "${spec}"`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("enforces strict downward DAG, port inversion, and zero circular imports", () => {
    const fileSet = new Set(prodFiles.map(toPosix));
    const graph = new Map<string, string[]>();
    const violations: string[] = [];

    for (const file of prodFiles) {
      const rel = toPosix(file);
      const fromLayer = getLayer(rel);
      const deps: string[] = [];

      for (const { spec, line } of readImportSpecifiers(file)) {
        if (
          !/^apps\/[^/]+\/src\/app\//.test(rel) &&
          (spec.startsWith("@g3d/kernel-") || spec.startsWith("@g3d/exporter-") ||
            spec.startsWith("@g3d/mesher-") || spec.startsWith("@g3d/solver-") || spec.startsWith("@g3d/ei-"))
        ) {
          violations.push(`${rel}:${line} violates Port Inversion by importing "${spec}"`);
        }
        if (rel.startsWith("packages/core-contracts/src/") && !spec.startsWith(".")) {
          violations.push(`${rel}:${line} Layer 0 core-contracts must have zero external deps ("${spec}")`);
        }
        if (!spec.startsWith(".")) continue;
        const base = posix.normalize(posix.join(toPosix(dirname(file)), spec));
        const hit = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((c) => fileSet.has(c));
        if (!hit) continue;
        deps.push(hit);
        const toLayer = getLayer(hit);
        if (fromLayer !== null && toLayer !== null && toLayer > fromLayer) {
          violations.push(`${rel}:${line} (L${fromLayer}) imports higher layer ${hit} (L${toLayer})`);
        }
      }
      graph.set(rel, deps);
    }

    const color = new Map<string, number>();
    const cycles: string[] = [];
    const dfs = (u: string, stack: string[]): void => {
      color.set(u, 1);
      for (const v of graph.get(u) ?? []) {
        const c = color.get(v) ?? 0;
        if (c === 1) cycles.push([...stack.slice(stack.indexOf(v)), v].join(" -> "));
        else if (c === 0) dfs(v, [...stack, v]);
      }
      color.set(u, 2);
    };
    for (const node of graph.keys()) if ((color.get(node) ?? 0) === 0) dfs(node, [node]);

    expect(violations).toEqual([]);
    expect(cycles).toEqual([]);
  });

  it("keeps APP_VERSION synchronized with root package.json", () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf-8")) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
  });

  it("forbids skipped test blocks across tests/", () => {
    const testFiles = appDirs.flatMap((a) => walkSourceFiles(join(REPO_ROOT, "apps", a, "tests")));
    const skipped: string[] = [];
    const skipRe = /\b(?:it|test|describe)\.skip\s*\(|\b(?:xit|xdescribe)\s*\(/;
    for (const file of testFiles) {
      if (skipRe.test(readFileSync(file, "utf-8"))) skipped.push(toPosix(file));
    }
    expect(skipped).toEqual([]);
  });
});
