import type { DisplayUnit, Generic3dDocument, ModifierOp, PrimitiveNode, SolidNode } from "@g3d/core-contracts";
import { MATERIAL_PRESETS } from "./materialLibrary";
import { displayToMeters, metersToDisplay } from "./units";

export interface PropertiesInspectorProps {
  doc: Generic3dDocument;
  selectedNodeId: string | null;
  selectedFaceId: number;
  selectedEdgeId: number;
  onUpdateNode: (nextNode: SolidNode, label: string) => void;
  onAssignMaterialToNode: (nodeId: string, materialId: string) => void;
}

function NumField({
  label, value, step = 1, onCommit,
}: { label: string; value: number; step?: number; onCommit: (v: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 text-[11px]">
      <span className="text-slate-400">{label}</span>
      <input
        type="number"
        step={step}
        value={Number(value.toFixed(3))}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onCommit(n);
        }}
        className="w-24 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono text-[11px] text-slate-100"
      />
    </label>
  );
}

export function PropertiesInspector({
  doc, selectedNodeId, selectedFaceId, selectedEdgeId, onUpdateNode, onAssignMaterialToNode,
}: PropertiesInspectorProps) {
  const unit: DisplayUnit = doc.displayUnit;
  const node = selectedNodeId ? doc.nodes[selectedNodeId] : undefined;

  if (!node) {
    return (
      <div className="p-3 text-xs text-slate-500">
        Select a solid body, face, or edge to inspect and edit its parametric dimensions, transform, material, and modifier stack.
      </div>
    );
  }

  const toDisp = (m: number) => metersToDisplay(m, unit);
  const fromDisp = (d: number) => displayToMeters(d, unit);
  const step = unit === "m" ? 0.01 : unit === "cm" ? 0.5 : unit === "in" ? 0.1 : 1;

  const updatePrimitiveOp = (pNode: PrimitiveNode, nextOp: PrimitiveNode["op"]) => {
    onUpdateNode({ ...pNode, op: nextOp }, `Edit ${pNode.name}`);
  };

  const updateModifier = (idx: number, nextMod: ModifierOp) => {
    if (node.type !== "primitive" && node.type !== "boolean") return;
    const modifiers = node.modifiers.map((m, i) => (i === idx ? nextMod : m));
    onUpdateNode({ ...node, modifiers }, `Update modifier on ${node.name}`);
  };

  const removeModifier = (idx: number) => {
    if (node.type !== "primitive" && node.type !== "boolean") return;
    const modifiers = node.modifiers.filter((_, i) => i !== idx);
    onUpdateNode({ ...node, modifiers }, `Remove modifier on ${node.name}`);
  };

  return (
    <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3 text-xs">
      <div className="border-b border-slate-800 pb-2">
        <input
          type="text"
          value={node.name}
          onChange={(e) => onUpdateNode({ ...node, name: e.target.value }, `Rename ${node.name}`)}
          className="w-full rounded border border-transparent bg-transparent text-sm font-semibold text-white focus:border-slate-700 focus:bg-slate-950 focus:px-1.5 focus:outline-none"
        />
        <div className="mt-1 font-mono text-[10px] text-slate-400">
          ID: {node.id} · {selectedFaceId > 0 ? `Face #${selectedFaceId}` : selectedEdgeId > 0 ? `Edge #${selectedEdgeId}` : "Body"}
        </div>
      </div>

      {/* Parametric Primitive Dimensions */}
      {node.type === "primitive" && (
        <section className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            Dimensions ({unit})
          </div>
          {node.op.kind === "box" && (() => {
            const box = node.op;
            return (
              <>
                <NumField label="Size X" value={toDisp(box.size[0])} step={step} onCommit={(v) => v > 0 && updatePrimitiveOp(node, { ...box, size: [fromDisp(v), box.size[1], box.size[2]] })} />
                <NumField label="Size Y" value={toDisp(box.size[1])} step={step} onCommit={(v) => v > 0 && updatePrimitiveOp(node, { ...box, size: [box.size[0], fromDisp(v), box.size[2]] })} />
                <NumField label="Size Z" value={toDisp(box.size[2])} step={step} onCommit={(v) => v > 0 && updatePrimitiveOp(node, { ...box, size: [box.size[0], box.size[1], fromDisp(v)] })} />
              </>
            );
          })()}
          {node.op.kind === "cylinder" && (() => {
            const cyl = node.op;
            return (
              <>
                <NumField label="Radius" value={toDisp(cyl.radiusBottom)} step={step} onCommit={(v) => v > 0 && updatePrimitiveOp(node, { ...cyl, radiusTop: fromDisp(v), radiusBottom: fromDisp(v) })} />
                <NumField label="Height" value={toDisp(cyl.height)} step={step} onCommit={(v) => v > 0 && updatePrimitiveOp(node, { ...cyl, height: fromDisp(v) })} />
              </>
            );
          })()}
          {node.op.kind === "sphere" && (() => {
            const sph = node.op;
            return <NumField label="Radius" value={toDisp(sph.radius)} step={step} onCommit={(v) => v > 0 && updatePrimitiveOp(node, { ...sph, radius: fromDisp(v) })} />;
          })()}
          {node.op.kind === "cone" && (() => {
            const cone = node.op;
            return (
              <>
                <NumField label="Radius" value={toDisp(cone.radius)} step={step} onCommit={(v) => v > 0 && updatePrimitiveOp(node, { ...cone, radius: fromDisp(v) })} />
                <NumField label="Height" value={toDisp(cone.height)} step={step} onCommit={(v) => v > 0 && updatePrimitiveOp(node, { ...cone, height: fromDisp(v) })} />
              </>
            );
          })()}
          {node.op.kind === "torus" && (() => {
            const tor = node.op;
            return (
              <>
                <NumField label="Major R" value={toDisp(tor.majorRadius)} step={step} onCommit={(v) => v > 0 && updatePrimitiveOp(node, { ...tor, majorRadius: fromDisp(v) })} />
                <NumField label="Minor r" value={toDisp(tor.minorRadius)} step={step} onCommit={(v) => v > 0 && updatePrimitiveOp(node, { ...tor, minorRadius: fromDisp(v) })} />
              </>
            );
          })()}
        </section>
      )}

      {/* Transform Position */}
      <section className="space-y-1.5 border-t border-slate-800 pt-2.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          Position ({unit})
        </div>
        {(["X", "Y", "Z"] as const).map((axis, idx) => (
          <NumField
            key={axis}
            label={`Pos ${axis}`}
            value={toDisp(node.transform.position[idx])}
            step={step}
            onCommit={(v) => {
              const pos: [number, number, number] = [...node.transform.position];
              pos[idx] = fromDisp(v);
              onUpdateNode({ ...node, transform: { ...node.transform, position: pos } }, `Move ${node.name}`);
            }}
          />
        ))}
      </section>

      {/* Material Assignment */}
      {"materialId" in node && (
        <section className="space-y-1.5 border-t border-slate-800 pt-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Material</div>
          <select
            value={node.materialId}
            onChange={(e) => onAssignMaterialToNode(node.id, e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
          >
            {Object.values(doc.materials).map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
            {MATERIAL_PRESETS.filter((p) => !(p.id in doc.materials)).map((p) => (
              <option key={p.id} value={p.id}>+ {p.name}</option>
            ))}
          </select>
        </section>
      )}

      {/* Modifier Stack */}
      {(node.type === "primitive" || node.type === "boolean") && (
        <section className="space-y-2 border-t border-slate-800 pt-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            Modifiers ({node.modifiers.length})
          </div>
          {node.modifiers.length === 0 && <div className="text-[11px] text-slate-500">Add Fillet, Chamfer, Shell, or Pattern from the top ribbon.</div>}
          {node.modifiers.map((mod, idx) => (
            <div key={`${mod.kind}_${idx}`} className="space-y-1.5 rounded border border-slate-800 bg-slate-950/70 p-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-semibold capitalize text-sky-300">{mod.kind}</span>
                <button type="button" onClick={() => removeModifier(idx)} className="text-slate-500 hover:text-rose-400">×</button>
              </div>
              {mod.kind === "fillet" && (
                <NumField label={`Radius (${unit})`} value={toDisp(mod.radius)} step={step * 0.2} onCommit={(v) => v > 0 && updateModifier(idx, { ...mod, radius: fromDisp(v) })} />
              )}
              {mod.kind === "chamfer" && (
                <NumField label={`Dist (${unit})`} value={toDisp(mod.distance)} step={step * 0.2} onCommit={(v) => v > 0 && updateModifier(idx, { ...mod, distance: fromDisp(v) })} />
              )}
              {mod.kind === "shell" && (
                <NumField label={`Thick (${unit})`} value={toDisp(mod.thickness)} step={step * 0.2} onCommit={(v) => v > 0 && updateModifier(idx, { ...mod, thickness: fromDisp(v) })} />
              )}
              {mod.kind === "linearPattern" && (
                <>
                  <NumField label="Count" value={mod.count} step={1} onCommit={(v) => v >= 1 && updateModifier(idx, { ...mod, count: Math.round(v) })} />
                  <NumField label={`Step X (${unit})`} value={toDisp(mod.step[0])} step={step} onCommit={(v) => updateModifier(idx, { ...mod, step: [fromDisp(v), mod.step[1], mod.step[2]] })} />
                </>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
