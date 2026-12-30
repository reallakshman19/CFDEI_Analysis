import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const crossOriginIsolation: Plugin = {
  name: "g3d-cross-origin-isolation",
  configureServer(server) {
    server.middlewares.use((_req, res, next) => {
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
      next();
    });
  },
  configurePreviewServer(server) {
    server.middlewares.use((_req, res, next) => {
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
      next();
    });
  },
};

const versionedServiceWorker: Plugin = {
  name: "cfdei-versioned-service-worker",
  apply: "build",
  closeBundle() {
    const dist = resolve(__dirname, "dist");
    const hash = createHash("sha256");
    const visit = (dir: string, path = "") => {
      for (const entry of readdirSync(dir, {withFileTypes:true}).sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
        const full = resolve(dir,entry.name), rel = path + entry.name;
        if (entry.isDirectory()) visit(full,rel + "/");
        else if (entry.isFile()) {
          const bytes = readFileSync(full);
          hash.update(JSON.stringify([rel,bytes.length])+"\\n");
          hash.update(bytes);
        }
      }
    };
    visit(dist);
    const worker = resolve(dist,"sw.js"), source = readFileSync(worker,"utf8");
    if (!source.includes("__CFDEI_DIST_VERSION__")) throw new Error("Missing CFDEI worker build placeholder");
    writeFileSync(worker, source.replace("__CFDEI_DIST_VERSION__",hash.digest("hex")));
  },
};

export default defineConfig({
  base: "./",
  plugins: [react(), crossOriginIsolation, versionedServiceWorker],
  resolve: {
    alias: {
      "@g3d/core-contracts": resolve(__dirname, "../../packages/core-contracts/src/index.ts"),
      "@g3d/viewport-gpu": resolve(__dirname, "../../packages/viewport-gpu/src/index.ts"),
      "@g3d/kernel-occt": resolve(__dirname, "../../packages/kernel-occt/src/index.ts"),
      "@g3d/mesher-gmsh": resolve(__dirname, "../../packages/mesher-gmsh/src/index.ts"),
      "@g3d/solver-fea": resolve(__dirname, "../../packages/solver-fea/src/index.ts"),
      "@g3d/exporter-fea": resolve(__dirname, "../../packages/exporter-fea/src/index.ts"),
      "@g3d/ei-aviff": resolve(__dirname, "../../packages/ei-aviff/src/index.ts"),
      "@g3d/ei-empirical": resolve(__dirname, "../../packages/ei-empirical/src/index.ts"),
      "@g3d/exporter-cfd": resolve(__dirname, "../../packages/exporter-cfd/src/index.ts"),
      "@g3d/solver-cfd-lbm": resolve(__dirname, "../../packages/solver-cfd-lbm/src/index.ts"),
    },
  },
  optimizeDeps: {
    exclude: ["replicad-opencascadejs", "@loumalouomega/gmsh-wasm"],
  },
  worker: { format: "es" },
  build: {
    target: "es2022",
    outDir: "dist",
    assetsDir: "assets",
    assetsInlineLimit: 0,
  },
});
