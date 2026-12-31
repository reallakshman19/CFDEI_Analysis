import { useState } from "react";
import type { AsmeFlangeClass, InstalledPart, PipingNetworkSpec as Net } from "@g3d/core-contracts";
import {
  applyInstalledDimension,
  connectDetachedNodes,
  fixAnchorRestraint,
  inspectPipingContinuity,
  mergeCoincidentNodes,
  promoteJunctionNode,
  suggestCatalogPart,
  type ContinuityIssueItem,
} from "./topoFixEngine";
import type { ElbowRadiusType, ValveStyle } from "./pipingSpecCatalog";

interface Props {
  net: Net;
  commit: (net: Net, label: string) => void;
  focus: (kind: "node" | "segment", id: string) => void;
  compact?: boolean;
}

export function ValidateFixPanel({ net, commit, focus, compact = false }: Props) {
  const report = inspectPipingContinuity(net);
  const [clsMap, setClsMap] = useState<Record<string, AsmeFlangeClass>>({});
  const [styleMap, setStyleMap] = useState<Record<string, ValveStyle>>({});
  const [elbMap, setElbMap] = useState<Record<string, ElbowRadiusType>>({});
  const [draftMap, setDraftMap] = useState<Record<string, InstalledPart>>({});
  const [status, setStatus] = useState("");

  const getDraft = (it: ContinuityIssueItem): InstalledPart | undefined => {
    if (draftMap[it.id]) return draftMap[it.id];
    const node = net.nodes.find((n) => n.id === it.targetId);
    if (!node) return it.suggestedPart;
    const targetNode = it.actionKind === "promote_tee" ? { ...node, kind: "tee" as const } : node;
    return suggestCatalogPart(net, targetNode, {
      ratingClass: clsMap[it.id] ?? net.lineClass?.ratingClass,
      valveStyle: styleMap[it.id] ?? "globe_control",
      elbowType: elbMap[it.id] ?? "LR_1_5D",
    });
  };

  const applyDraft = (it: ContinuityIssueItem, part: InstalledPart) => {
    if (it.actionKind === "promote_tee") {
      commit(promoteJunctionNode(net, it.targetId, part), `Convert ${it.targetId} to Tee`);
      setStatus(`Converted ${it.targetId} to dimensioned Tee (${part.reference}).`);
    } else {
      commit(applyInstalledDimension(net, it.targetId, part), `Dimension ${part.kind}`);
      setStatus(`Applied ${part.reference} to node.`);
    }
  };

  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-700 bg-slate-900/90 px-2.5 py-1.5">
        <div>
          <span className={report.blockerCount ? "font-semibold text-amber-300" : "font-semibold text-emerald-300"}>
            {report.blockerCount ? `${report.blockerCount} Required Fix${report.blockerCount > 1 ? "es" : ""}` : "Continuity & Dimensions Ready"}
          </span>
          {report.advisoryCount > 0 && <span className="ml-2 text-slate-400">· {report.advisoryCount} Advisory Checks</span>}
        </div>
        {status && <span className="text-[11px] text-sky-300">{status}</span>}
      </div>

      {report.issues.length === 0 && (
        <div className="rounded border border-emerald-800/70 bg-emerald-950/30 p-2 text-emerald-200">
          All pipe connections, fittings, pressure ratings, and wall thicknesses pass continuity checks.
        </div>
      )}

      {(compact ? report.issues.slice(0, 6) : report.issues).map((it) => {
        const node = it.targetKind === "node" ? net.nodes.find((n) => n.id === it.targetId) : undefined;
        const draft = (it.actionKind === "dimension_marker" || it.actionKind === "promote_tee") ? getDraft(it) : undefined;
        return (
          <div key={it.id} className={`rounded border p-2 space-y-1.5 ${it.severity === "blocker" ? "border-amber-700/80 bg-amber-950/25" : "border-slate-700 bg-slate-900/70"}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${it.severity === "blocker" ? "bg-amber-600 text-slate-950" : "bg-slate-700 text-slate-200"}`}>
                  {it.category}
                </span>
                <span className="font-semibold text-slate-100">{it.plainTitle}</span>
              </div>
              {it.targetKind !== "network" && (
                <button type="button" onClick={() => focus(it.targetKind === "node" ? "node" : "segment", it.targetId)}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-sky-300 hover:bg-slate-800">
                  Focus 3D
                </button>
              )}
            </div>

            <p className="text-[11px] text-slate-300">{it.guidance}</p>

            {(it.actionKind === "dimension_marker" || it.actionKind === "promote_tee") && node && draft && (
              <div className="space-y-1.5 rounded border border-slate-800 bg-slate-950/75 p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <select aria-label="Rating class" value={clsMap[it.id] ?? net.lineClass?.ratingClass ?? 300}
                    onChange={(e) => {
                      const c = Number(e.target.value) as AsmeFlangeClass;
                      setClsMap((m) => ({ ...m, [it.id]: c }));
                      setDraftMap((dm) => { const copy = { ...dm }; delete copy[it.id]; return copy; });
                    }}
                    className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px]">
                    <option value={150}>Class 150#</option><option value={300}>Class 300#</option>
                    <option value={600}>Class 600#</option><option value={900}>Class 900#</option>
                  </select>
                  {node.kind === "valve" && (
                    <select aria-label="Valve style" value={styleMap[it.id] ?? "globe_control"}
                      onChange={(e) => {
                        setStyleMap((m) => ({ ...m, [it.id]: e.target.value as ValveStyle }));
                        setDraftMap((dm) => { const copy = { ...dm }; delete copy[it.id]; return copy; });
                      }}
                      className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px]">
                      <option value="globe_control">Globe / Control Valve</option>
                      <option value="gate">Gate Valve</option>
                      <option value="ball">Ball Valve</option>
                      <option value="check">Check Valve</option>
                    </select>
                  )}
                  {node.kind === "elbow" && (
                    <select aria-label="Elbow type" value={elbMap[it.id] ?? "LR_1_5D"}
                      onChange={(e) => {
                        setElbMap((m) => ({ ...m, [it.id]: e.target.value as ElbowRadiusType }));
                        setDraftMap((dm) => { const copy = { ...dm }; delete copy[it.id]; return copy; });
                      }}
                      className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px]">
                      <option value="LR_1_5D">1.5D Long Radius</option>
                      <option value="SR_1_0D">1.0D Short Radius</option>
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  <label className="flex flex-col text-[10px] text-slate-400">
                    {draft.kind === "elbow" ? "Bend Radius (mm)" : draft.kind === "tee" ? "Run Takeout (mm)" : "Face-to-Face (mm)"}
                    <input type="number" step="any" min={0.1} value={draft.sizeMm}
                      onChange={(e) => setDraftMap((m) => ({ ...m, [it.id]: { ...draft, sizeMm: Number(e.target.value) } }))}
                      className="mt-0.5 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-xs text-white" />
                  </label>
                  {(draft.kind === "valve" || draft.kind === "flange") && (
                    <label className="flex flex-col text-[10px] text-slate-400">
                      Body / Flange OD (mm)
                      <input type="number" step="any" min={1} value={draft.bodyOdMm ?? ""}
                        onChange={(e) => setDraftMap((m) => ({ ...m, [it.id]: { ...draft, bodyOdMm: Number(e.target.value) } }))}
                        className="mt-0.5 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-xs text-white" />
                    </label>
                  )}
                  {draft.kind === "tee" && (
                    <label className="flex flex-col text-[10px] text-slate-400">
                      Branch Takeout (mm)
                      <input type="number" step="any" min={1} value={draft.branchMm ?? ""}
                        onChange={(e) => setDraftMap((m) => ({ ...m, [it.id]: { ...draft, branchMm: Number(e.target.value) } }))}
                        className="mt-0.5 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-xs text-white" />
                    </label>
                  )}
                  <label className="col-span-2 flex flex-col text-[10px] text-slate-400 sm:col-span-3">
                    Catalog Source
                    <input type="text" value={draft.reference}
                      onChange={(e) => setDraftMap((m) => ({ ...m, [it.id]: { ...draft, reference: e.target.value } }))}
                      className="mt-0.5 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-xs text-white" />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] text-slate-400">Review catalog values before applying</span>
                  <button type="button" data-testid={`fix-${it.targetId}`}
                    disabled={!(draft.sizeMm > 0) || !draft.reference.trim()}
                    onClick={() => applyDraft(it, draft)}
                    className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-40">
                    Confirm &amp; Apply Dimensions
                  </button>
                </div>
              </div>
            )}

            {it.actionKind === "fix_restraint" && (
              <button type="button" onClick={() => { commit(fixAnchorRestraint(net, it.targetId), "TopoFix: Add anchor restraint"); setStatus("Added ANCHOR restraint record."); }}
                className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500">
                TopoFix: Add Anchor Restraint Record
              </button>
            )}

            {it.actionKind === "merge_coincident" && it.peerNodeId && (
              <button type="button" onClick={() => { commit(mergeCoincidentNodes(net, it.targetId, it.peerNodeId!), "TopoFix: Merge coincident ports"); setStatus("Merged duplicate joint."); }}
                className="rounded bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-500">
                TopoFix: Merge Coincident Ports
              </button>
            )}

            {it.actionKind === "connect_island" && it.peerNodeId && (
              <button type="button" onClick={() => { commit(connectDetachedNodes(net, it.targetId, it.peerNodeId!), "TopoFix: Connect detached run"); setStatus("Connected detached pipe island."); }}
                className="rounded bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-500">
                TopoFix: Bridge Disconnected Island
              </button>
            )}

            {it.actionKind === "review_spec_rating" && it.specReport && !it.specReport.ratingOk && net.lineClass && (
              <button type="button" onClick={() => {
                const nextClass: AsmeFlangeClass = it.specReport!.ratingClass === 150 ? 300 : it.specReport!.ratingClass === 300 ? 600 : 900;
                commit({ ...net, lineClass: { ...net.lineClass!, ratingClass: nextClass } }, `Upgrade Line Spec to Class ${nextClass}#`);
                setStatus(`Upgraded project rating to Class ${nextClass}#`);
              }}
                className="rounded border border-amber-600 bg-amber-900/50 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-800/70">
                Upgrade Line Spec Class
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
