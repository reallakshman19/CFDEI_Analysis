import type { PipingNetworkSpec } from "@g3d/core-contracts";
import type { PipingPickHit, PipingToolMode } from "@g3d/viewport-gpu";

export interface ViewportPipingHudProps {
  network: PipingNetworkSpec;
  selection: PipingPickHit | null;
  toolMode: PipingToolMode;
  onStartDrawFrom: (nodeId: string) => void;
  onDragNode: (nodeId: string) => void;
  onToggleKind: (kind: "anchor" | "guide" | "valve" | "flange") => void;
  onFocusSelected: () => void;
  onDeleteSelected: () => void;
}

export function ViewportPipingHud(p: ViewportPipingHudProps) {
  if (!p.selection || p.toolMode === "draw") return null;

  const node = p.selection.kind === "node" ? p.network.nodes.find((n) => n.id === p.selection!.id) : undefined;
  const seg = p.selection.kind === "segment" ? p.network.segments.find((s) => s.id === p.selection!.id) : undefined;
  if (!node && !seg) return null;

  return (
    <div className="piping-actions pointer-events-auto absolute bottom-10 left-1/2 z-20 flex max-w-[94%] -translate-x-1/2 flex-wrap items-center gap-1 rounded-lg border border-sky-600/60 bg-slate-950/92 px-2 py-1 font-mono text-[10px] text-slate-100 shadow-xl backdrop-blur">
      {node && (
        <>
          <span className="max-w-[140px] truncate font-semibold text-sky-300" title={node.label}>{node.label}</span>
          <span className="text-slate-400">({node.kind})</span>
          <span className="mx-0.5 h-3 w-px bg-slate-700" />
          <button type="button" onClick={() => p.onStartDrawFrom(node.id)}
            className="rounded bg-amber-600 px-2 py-0.5 font-semibold text-white hover:bg-amber-500">+ Route Here</button>
          <button type="button" onClick={() => p.onDragNode(node.id)}
            className={`rounded px-2 py-0.5 ${p.toolMode === "move_node" ? "bg-emerald-600 text-white" : "bg-slate-800 hover:bg-slate-700"}`}>Drag XYZ</button>
          {(["valve", "flange", "anchor", "guide"] as const).map((k) => (
            <button key={k} type="button" onClick={() => p.onToggleKind(k)}
              className={`rounded px-1.5 py-0.5 capitalize ${node.kind === k ? "bg-cyan-700 text-white" : "bg-slate-800/90 text-slate-300 hover:bg-slate-700"}`}>
              +{k}
            </button>
          ))}
        </>
      )}

      {seg && (
        <>
          <span className="max-w-[160px] truncate font-semibold text-sky-300" title={seg.label}>{seg.npsLabel} · OD {seg.outerDiameterMm}mm</span>
          <span className="mx-0.5 h-3 w-px bg-slate-700" />
          <button type="button" onClick={() => p.onStartDrawFrom(seg.endNodeId)}
            className="rounded bg-amber-600 px-2 py-0.5 font-semibold text-white hover:bg-amber-500">+ Continue End</button>
        </>
      )}

      <button type="button" onClick={p.onFocusSelected} className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-200 hover:bg-slate-700">Focus</button>
      <button type="button" onClick={p.onDeleteSelected} className="rounded bg-rose-900/80 px-1.5 py-0.5 text-rose-200 hover:bg-rose-800">Del</button>
    </div>
  );
}
