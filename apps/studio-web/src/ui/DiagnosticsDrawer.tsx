export interface DiagnosticsDrawerProps {
  open: boolean;
  reactRenders: number;
  crossOriginIsolated: boolean;
  storageBackend: "opfs" | "idb-fallback";
  status: string;
  benchActive: boolean;
  orbitSpin: boolean;
  onToggleBench: () => void;
  onToggleSpin: () => void;
  onClose: () => void;
}

export function DiagnosticsDrawer({
  open, reactRenders, crossOriginIsolated, storageBackend, status,
  benchActive, orbitSpin, onToggleBench, onToggleSpin, onClose,
}: DiagnosticsDrawerProps) {
  if (!open) return null;

  return (
    <div className="absolute bottom-14 right-4 z-40 w-72 rounded-lg border border-slate-700 bg-slate-950/95 p-3 font-mono text-[11px] text-slate-200 shadow-2xl backdrop-blur">
      <div className="mb-2 flex items-center justify-between border-b border-slate-800 pb-1.5">
        <span className="font-semibold text-amber-300">Engine Diagnostics &amp; Perf</span>
        <button type="button" onClick={onClose} className="rounded px-1.5 text-slate-400 hover:bg-slate-800">×</button>
      </div>

      <div className="space-y-1 text-slate-300">
        <div className="flex justify-between">
          <span>Cross-Origin Isolated:</span>
          <span className={crossOriginIsolated ? "text-emerald-400" : "text-amber-400"}>{crossOriginIsolated ? "ON (SAB/Rayon)" : "OFF"}</span>
        </div>
        <div className="flex justify-between">
          <span>Storage Backend:</span>
          <span className="text-sky-300">{storageBackend.toUpperCase()}</span>
        </div>
        <div className="flex justify-between">
          <span>App React Renders:</span>
          <span>{reactRenders}</span>
        </div>
        <div className="truncate text-[10px] text-slate-400" title={status}>Status: {status}</div>
      </div>

      <div className="mt-3 flex gap-1.5 border-t border-slate-800 pt-2">
        <button
          type="button"
          onClick={onToggleBench}
          className={`flex-1 rounded px-2 py-1 text-[11px] font-medium ${benchActive ? "bg-amber-600 text-white" : "bg-slate-800 text-slate-200 hover:bg-slate-700"}`}
        >
          {benchActive ? "Clear 1M Bench" : "Load 1M-Tri Bench"}
        </button>
        <button
          type="button"
          onClick={onToggleSpin}
          className={`rounded px-2.5 py-1 text-[11px] ${orbitSpin ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-200 hover:bg-slate-700"}`}
        >
          {orbitSpin ? "Stop Spin" : "Spin"}
        </button>
      </div>
    </div>
  );
}
