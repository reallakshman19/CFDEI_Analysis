import type { MesherPort } from "@g3d/core-contracts";

let cachedMesher: Promise<MesherPort> | null = null;

export function loadMesherOnDemand(): Promise<MesherPort> {
  if (!cachedMesher) {
    cachedMesher = import("@g3d/mesher-gmsh").then(async ({ GmshMesherClient }) => {
      const client = new GmshMesherClient();
      await client.init();
      return client;
    });
  }
  return cachedMesher;
}
