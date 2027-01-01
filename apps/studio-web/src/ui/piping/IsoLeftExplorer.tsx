import type { PipingNetworkSpec } from "@g3d/core-contracts";
import type { PipingPickHit } from "@g3d/viewport-gpu";
import { useMemo, useState } from "react";
import type { IsoContextTarget } from "./IsoContextMenu";
import { inspectPipingContinuity } from "./topoFixEngine";

type ExplorerFilter = "all" | "spans" | "fittings" | "supports" | "issues";

interface Props {
  net: PipingNetworkSpec;
  selection: PipingPickHit | null;
  onSelect: (hit: PipingPickHit) => void;
  onOpenContext: (target: IsoContextTarget) => void;
  onOpenCheckTab: () => void;
}

export function IsoLeftExplorer({ net, selection, onSelect, onOpenContext, onOpenCheckTab }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ExplorerFilter>("all");

  const continuity = useMemo(() => inspectPipingContinuity(net), [net]);
  const nodeMap = useMemo(() => new Map(net.nodes.map((n) => [n.id, n])), [net.nodes]);
  const q = query.trim().toLowerCase();

  const spanRows = useMemo(
    () =>
      net.segments
        .map((seg) => {
          const a = nodeMap.get(seg.startNodeId);
          const b = nodeMap.get(seg.endNodeId);
          const lenM =
            a && b
              ? Math.hypot(
                  b.positionM[0] - a.positionM[0],
                  b.positionM[1] - a.positionM[1],
                  b.positionM[2] - a.positionM[2]
                )
              : 0;
          return { seg, lenM };
        })
        .filter(({ seg }) => !q || `${seg.label} ${seg.npsLabel} ${seg.schedule} ${seg.id}`.toLowerCase().includes(q)),
    [net.segments, nodeMap, q]
  );

  const fittingNodes = useMemo(
    () =>
      net.nodes
        .filter((n) => Boolean(n.installed) || (n.kind !== "free" && n.kind !== "anchor" && n.kind !== "guide"))
        .filter((n) => !q || `${n.label} ${n.kind} ${n.installed?.reference ?? ""} ${n.id}`.toLowerCase().includes(q)),
    [net.nodes, q]
  );

  const supportNodes = useMemo(
    () =>
      net.nodes
        .filter((n) => Boolean(n.supports?.length || n.kind === "anchor" || n.kind === "guide"))
        .filter((n) => !q || `${n.label} ${n.supports?.[0]?.family ?? n.kind} ${n.id}`.toLowerCase().includes(q)),
    [net.nodes, q]
  );

  const terminalNodes = useMemo(
    () =>
      net.nodes
        .filter((n) => !n.installed && n.kind === "free" && !n.supports?.length)
        .filter((n) => !q || `${n.label} ${n.id}`.toLowerCase().includes(q)),
    [net.nodes, q]
  );

  const lineSummary = net.lineClass
    ? `${net.lineClass.nps ?? "8"}" Sch ${net.lineClass.schedule ?? "40"} · CL ${net.lineClass.ratingClass ?? 300}#`
    : `${net.segments[0]?.npsLabel ?? '8"'} Sch ${net.segments[0]?.schedule ?? "40"} · Default`;

  return (
    <aside className="iso-left-col" aria-label="Model & property explorer" data-iso-left-explorer>
      <div className="iso-exp-head">
        <strong>Property Explorer</strong>
        <span className="iso-pill">{net.nodes.length}N · {net.segments.length}S</span>
      </div>

      <div className="iso-exp-line-card" title="Active project line class">
        <span>Line Class</span>
        <strong>{lineSummary}</strong>
      </div>

      <input
        type="search"
        className="iso-exp-search"
        placeholder="Filter tag, NPS, fitting..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Filter piping explorer"
      />

      <div className="iso-exp-filters" role="group" aria-label="Explorer category">
        {(
          [
            ["all", "All"],
            ["spans", "Spans"],
            ["fittings", "Fittings"],
            ["supports", "Supports"],
            ["issues", continuity.blockerCount ? `!${continuity.blockerCount}` : "Checks"],
          ] as Array<[ExplorerFilter, string]>
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            className={`iso-ax-btn ${filter === k ? "active" : ""}`}
            onClick={() => setFilter(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      <div className="iso-exp-scroll">
        {(filter === "all" || filter === "spans") && (
          <details open className="iso-exp-group">
            <summary>Pipe Spans ({spanRows.length})</summary>
            {spanRows.map(({ seg, lenM }) => {
              const sel = selection?.kind === "segment" && selection.id === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  data-iso-exp-seg={seg.id}
                  className={`iso-exp-row ${sel ? "is-sel" : ""}`}
                  onClick={() => onSelect({ kind: "segment", id: seg.id })}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onSelect({ kind: "segment", id: seg.id });
                    onOpenContext({ kind: "segment", segment: seg, stationT: 0.5, x: e.clientX, y: e.clientY });
                  }}
                >
                  <span>{seg.label}</span>
                  <small>{seg.npsLabel}/{seg.schedule} · {lenM.toFixed(2)}m</small>
                </button>
              );
            })}
          </details>
        )}

        {(filter === "all" || filter === "fittings") && (
          <details open className="iso-exp-group">
            <summary>Valves &amp; Fittings ({fittingNodes.length})</summary>
            {fittingNodes.map((node) => {
              const sel = selection?.kind === "node" && selection.id === node.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  data-iso-exp-node={node.id}
                  className={`iso-exp-row ${sel ? "is-sel" : ""}`}
                  onClick={() => onSelect({ kind: "node", id: node.id })}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onSelect({ kind: "node", id: node.id });
                    onOpenContext({ kind: "node", node, x: e.clientX, y: e.clientY });
                  }}
                >
                  <span>{node.label} · {node.kind.toUpperCase()}</span>
                  <small>{node.installed?.reference ?? "Needs dimensions"}</small>
                </button>
              );
            })}
          </details>
        )}

        {(filter === "all" || filter === "supports") && (
          <details open className="iso-exp-group">
            <summary>Supports ({supportNodes.length})</summary>
            {supportNodes.map((node) => {
              const sel = selection?.kind === "node" && selection.id === node.id;
              const sup = node.supports?.[0];
              const sourceLawSummary = net.structuralSource&&node.supports?.length ? node.supports.map(law=>{
                const direction=law.axis?`${law.sign??""}${law.axis}`:"";
                const rate=law.sourceAttrs?.nativeSpringRateNPerMm;
                return [direction,typeof rate==="number"?`${rate} N/mm`:law.gapMm===undefined?"Gap not supplied":`${law.gapMm} mm`].filter(Boolean).join(" ");
              }).join(" · ") : undefined;
              return (
                <button
                  key={node.id}
                  type="button"
                  data-iso-exp-sup={node.id}
                  className={`iso-exp-row ${sel ? "is-sel" : ""}`}
                  onClick={() => onSelect({ kind: "node", id: node.id })}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onSelect({ kind: "node", id: node.id });
                    onOpenContext({ kind: "node", node, x: e.clientX, y: e.clientY });
                  }}
                >
                  <span>{node.label} · {sup?.family ?? node.kind.toUpperCase()}</span>
                  <small>{sourceLawSummary??(sup?.gapMm ? `Gap ${sup.gapMm} mm` : "Zero clearance")}</small>
                </button>
              );
            })}
          </details>
        )}

        {filter === "all" && terminalNodes.length > 0 && (
          <details open className="iso-exp-group">
            <summary>Nodes &amp; Terminals ({terminalNodes.length})</summary>
            {terminalNodes.map((node) => {
              const sel = selection?.kind === "node" && selection.id === node.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  data-iso-exp-term={node.id}
                  className={`iso-exp-row ${sel ? "is-sel" : ""}`}
                  onClick={() => onSelect({ kind: "node", id: node.id })}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onSelect({ kind: "node", id: node.id });
                    onOpenContext({ kind: "node", node, x: e.clientX, y: e.clientY });
                  }}
                >
                  <span>{node.label} · TERMINAL</span>
                  <small>({node.positionM.map((v) => v.toFixed(2)).join(", ")}) m</small>
                </button>
              );
            })}
          </details>
        )}

        {(filter === "all" || filter === "issues") && (
          <details open={continuity.issues.length > 0} className="iso-exp-group">
            <summary>Continuity Audit ({continuity.issues.length})</summary>
            {continuity.issues.length === 0 ? (
              <div className="iso-exp-ok">No topology or dimension warnings.</div>
            ) : (
              continuity.issues.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  className="iso-exp-row is-warn"
                  onClick={() => {
                    if (it.targetKind !== "network") onSelect({ kind: it.targetKind, id: it.targetId });
                    onOpenCheckTab();
                  }}
                >
                  <span>{it.plainTitle}</span>
                  <small>{it.category}</small>
                </button>
              ))
            )}
          </details>
        )}
      </div>
    </aside>
  );
}
