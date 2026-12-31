import { exportPinnedProbesCsv, type PinnedFeaProbe } from "@g3d/viewport-gpu";

export interface PinnedProbesPanelProps {
  pins: readonly PinnedFeaProbe[];
  pinModeEnabled: boolean;
  deformScale: number;
  studyName: string;
  onTogglePinMode: (enabled: boolean) => void;
  onRenamePin: (pinId: string, nextLabel: string) => void;
  onRemovePin: (pinId: string) => void;
  onClearPins: () => void;
}

export function PinnedProbesPanel({
  pins, pinModeEnabled, deformScale, studyName, onTogglePinMode, onRenamePin, onRemovePin, onClearPins,
}: PinnedProbesPanelProps) {
  const handleDownloadCsv = () => {
    if (pins.length === 0) return;
    const csv = exportPinnedProbesCsv(pins, deformScale, studyName);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${studyName.replace(/[^A-Za-z0-9_-]+/g, "_")}_probes.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="space-y-2 border-t border-slate-800 pt-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-200">5. Pinned Probes ({pins.length})</span>
        <button
          type="button"
          onClick={() => onTogglePinMode(!pinModeEnabled)}
          className={`rounded px-2 py-0.5 font-mono text-[11px] ${pinModeEnabled ? "bg-amber-600 text-white hover:bg-amber-500" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
        >
          {pinModeEnabled ? "Pin Mode: ON" : "Pin Mode: OFF"}
        </button>
      </div>

      {pins.length === 0 ? (
        <p className="font-mono text-[11px] text-slate-500">
          {pinModeEnabled ? "Click anywhere on the 3D stress contour to drop a callout." : "Enable Pin Mode to click-and-pin stress probes."}
        </p>
      ) : (
        <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-0.5">
          {pins.map((pin) => (
            <li key={pin.id} className="rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[11px]">
              <div className="flex items-center justify-between gap-1.5">
                <input
                  type="text" value={pin.label} onChange={(e) => onRenamePin(pin.id, e.target.value)}
                  aria-label={`Label for ${pin.id}`}
                  className="w-24 rounded border border-transparent bg-transparent px-1 font-semibold text-amber-300 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                />
                <span className="text-[10px] text-slate-500">Elem #{pin.elementId}</span>
                <button type="button" onClick={() => onRemovePin(pin.id)} title="Remove pin" className="rounded px-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-300">×</button>
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-slate-300">
                <span>{(pin.vonMisesPa / 1e6).toFixed(2)} MPa</span>
                <span>{(pin.displacementMagM * 1000).toFixed(3)} mm</span>
                <span>SF {pin.safetyFactor.toFixed(2)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-1.5">
        <button type="button" disabled={pins.length === 0} onClick={handleDownloadCsv} className="flex-1 rounded bg-sky-700 px-2.5 py-1.5 font-mono text-[11px] font-medium text-white hover:bg-sky-600 disabled:opacity-40">
          Export Probes .CSV
        </button>
        <button type="button" disabled={pins.length === 0} onClick={onClearPins} className="rounded bg-slate-800 px-2.5 py-1.5 font-mono text-[11px] text-slate-300 hover:bg-slate-700 disabled:opacity-40">
          Clear
        </button>
      </div>
    </section>
  );
}
