import type { AcousticNetworkSpec } from "@g3d/core-contracts";
const positive = (v: number) => Number.isFinite(v) && v > 0;
const nonnegative = (v: number) => Number.isFinite(v) && v >= 0;
export function terminationDiameterMm(s: AcousticNetworkSpec, i: number): number {
  return s.nodes[i].anechoicIdMm ?? s.pipes.find(p => p.startNode === i || p.endNode === i)!.innerDiameterMm;
}
export function validateAcousticInput(s: AcousticNetworkSpec): void {
  const n = s.nodes.length;
  const fail = (message: string): never => { throw new Error(message); };
  if (n < 2 || !s.pipes.length || !s.sources.length || !positive(s.fluidDensityKgM3) ||
      !Number.isFinite(s.speedOfSoundMs) || s.speedOfSoundMs <= 10 || !positive(s.linePressurePa) ||
      !nonnegative(s.kinematicViscosityM2s ?? 1.2e-5) || !positive(s.freqMinHz) ||
      !positive(s.freqMaxHz) || s.freqMaxHz <= s.freqMinHz || !Number.isInteger(s.numFreqSteps) ||
      s.numFreqSteps < 1 || s.numFreqSteps > 2000 || (s.discreteFreqsHz ?? []).some(v => !positive(v)))
    fail("Invalid acoustic fluid properties, positive frequency sweep, source or topology.");
  const ids = new Set<string>();
  const unique = (id: string) => { if (!id.trim() || ids.has(id)) fail(`Invalid/duplicate ID ${id}`); ids.add(id); };
  const validIndex = (i: number) => Number.isInteger(i) && i >= 0 && i < n;
  const graph: number[][] = Array.from({length: n}, () => []);
  for (const node of s.nodes) {
    unique(node.id);
    if (node.positionM.length !== 3 || node.positionM.some(v => !Number.isFinite(v)) ||
        !["internal","open","closed","anechoic"].includes(node.bcKind) ||
        (node.anechoicIdMm !== undefined && !positive(node.anechoicIdMm)) ||
        (node.bottleVolumeM3 !== undefined && !nonnegative(node.bottleVolumeM3)) ||
        (node.deadLeg !== undefined && (node.deadLeg.length !== 2 || node.deadLeg.some(v => !positive(v)))))
      fail(`Invalid acoustic node ${node.id}`);
  }
  ids.clear();
  for (const p of s.pipes) {
    unique(p.id);
    const a = p.startNode, b = p.endNode;
    if (!validIndex(a) || !validIndex(b) || a === b || !positive(p.innerDiameterMm) ||
        !nonnegative(p.dampingFactor ?? 0.012) || (p.lengthOverrideM !== undefined && !positive(p.lengthOverrideM)))
      fail(`Invalid acoustic pipe ${p.id}`);
    const len = Math.hypot(...s.nodes[a].positionM.map((v,k) => v - s.nodes[b].positionM[k]));
    if (len <= 1e-6 || (p.lengthOverrideM !== undefined && p.lengthOverrideM + 1e-9 < len))
      fail(`Pipe ${p.id} has coincident endpoints or impossible override length.`);
    graph[a].push(b); graph[b].push(a);
  }
  for (const o of s.orifices ?? []) {
    unique(o.id);
    const a = o.startNode, b = o.endNode, inertance = o.inertanceKgM4 ?? 0;
    if (!validIndex(a) || !validIndex(b) || a === b || !nonnegative(o.resistancePaSM3) ||
        !nonnegative(inertance) || (o.resistancePaSM3 === 0 && inertance === 0))
      fail(`Invalid acoustic orifice ${o.id}`);
    graph[a].push(b); graph[b].push(a);
  }
  const seen = new Set([0]), queue = [0];
  for (let i = 0; i < queue.length; i++) for (const j of graph[queue[i]]) if (!seen.has(j)) {seen.add(j); queue.push(j);}
  if (seen.size !== n) fail("Acoustic network is disconnected; separate or repair components.");
  for (const src of s.sources) if (!validIndex(src.nodeIndex) || !Number.isFinite(src.qReM3s) ||
      !Number.isFinite(src.qImM3s) || s.nodes[src.nodeIndex].bcKind === "open")
    fail("Invalid acoustic source or incompatible prescribed-pressure injection node.");
  s.nodes.forEach((node,i) => {
    if (node.bcKind !== "anechoic" || node.anechoicIdMm !== undefined) return;
    const d = s.pipes.filter(p => p.startNode === i || p.endNode === i).map(p => p.innerDiameterMm);
    if (!d.length || d.some(v => Math.abs(v-d[0]) > 1e-8)) fail(`Anechoic impedance for ${node.id} requires explicit diameter.`);
  });
}
