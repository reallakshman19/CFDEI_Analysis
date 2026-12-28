import type { FeaSolverPort } from "@g3d/core-contracts";

let cachedSolver: Promise<FeaSolverPort> | null = null;

export function loadSolverOnDemand(): Promise<FeaSolverPort> {
  if (!cachedSolver) {
    cachedSolver = import("@g3d/solver-fea").then(async ({ FeaSolverClient }) => {
      const client = new FeaSolverClient();
      await client.init();
      return client;
    });
  }
  return cachedSolver;
}
