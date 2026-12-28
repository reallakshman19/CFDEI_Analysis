import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@g3d/core-contracts": resolve(__dirname, "packages/core-contracts/src/index.ts"),
      "@g3d/viewport-gpu": resolve(__dirname, "packages/viewport-gpu/src/index.ts"),
      "@g3d/kernel-occt": resolve(__dirname, "packages/kernel-occt/src/index.ts"),
      "@g3d/mesher-gmsh": resolve(__dirname, "packages/mesher-gmsh/src/index.ts"),
      "@g3d/solver-fea": resolve(__dirname, "packages/solver-fea/src/index.ts"),
      "@g3d/exporter-fea": resolve(__dirname, "packages/exporter-fea/src/index.ts"),
      "@g3d/ei-aviff": resolve(__dirname, "packages/ei-aviff/src/index.ts"),
      "@g3d/ei-empirical": resolve(__dirname, "packages/ei-empirical/src/index.ts"),
      "@g3d/exporter-cfd": resolve(__dirname, "packages/exporter-cfd/src/index.ts"),
      "@g3d/solver-cfd-lbm": resolve(__dirname, "packages/solver-cfd-lbm/src/index.ts"),
    },
  },
  test: {
    globals: true,
    environment: "node",
    include: ["apps/*/tests/**/*.test.ts", "packages/*/tests/**/*.test.ts"],
  },
});
