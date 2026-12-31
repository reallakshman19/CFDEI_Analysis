import {StudioErrorBoundary} from "../ui/StudioErrorBoundary";
import {useSceneStore} from "../state";
import { OcctKernelClient } from "@g3d/kernel-occt";
import { useCallback, useEffect, useMemo, useState } from "react";
import { App } from "../App";
import { loadEngineeringPortsOnDemand, type EngineeringPortBundle } from "./lazyEngineeringPorts";
import { registerOfflineServiceWorker } from "./registerSw";
import { createSimulationBridge } from "./simulationBridge";

export function StudioRoot() {
  const kernel = useMemo(() => new OcctKernelClient(), []);
  const simulationActions = useMemo(() => createSimulationBridge(kernel), [kernel]);
  const [ports, setPorts] = useState<EngineeringPortBundle | null>(null);

  const ensurePorts = useCallback(() => {
    return loadEngineeringPortsOnDemand().then((loaded) => {
      setPorts((prev) => prev ?? loaded);
      return loaded;
    });
  }, []);

  useEffect(() => {
    registerOfflineServiceWorker();
    return () => {
      void kernel.dispose();
    };
  }, [kernel]);

  useEffect(() => {
    return () => {
      ports?.lbmSolver.dispose();
    };
  }, [ports]);

  return (
    <StudioErrorBoundary getEmergencyDocument={()=>useSceneStore.getState().document}><App
      kernel={kernel}
      simulationActions={simulationActions}
      onEnsureEngineeringPorts={ensurePorts}
      pipingEngine={ports?.pipingEngine}
      empiricalEngine={ports?.empiricalEngine}
      dynamicsEngine={ports?.dynamicsEngine}
      fluidEngine={ports?.fluidEngine}
      shellPsdEngine={ports?.shellPsdEngine}
      cfdExporter={ports?.cfdExporter}
      lbmSolver={ports?.lbmSolver}
      teeSubmodelPort={ports?.teeSubmodelPort}
      plasticityPort={ports?.plasticityPort}
      contactPort={ports?.contactPort}
      acousticNetPort={ports?.acousticNetPort}
      surgeNetPort={ports?.surgeNetPort}
      pipeStressPort={ports?.pipeStressPort}
      openFoamDaemonPort={ports?.openFoamDaemonPort}
    /></StudioErrorBoundary>
  );
}
