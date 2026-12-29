import type { FeaProbeHit, PinnedFeaProbe, ProjectedHotspot, ProjectedPinnedProbe } from "@g3d/viewport-gpu";

export function updateFeaProbeOverlayDom(
  box: HTMLDivElement | null,
  text: HTMLDivElement | null,
  canvas: HTMLCanvasElement | null,
  hit: FeaProbeHit | null,
  cssX: number,
  cssY: number
): void {
  if (!box || !text) return;
  if (!hit) { box.style.display = "none"; return; }
  const maxW = Math.max(0, (canvas?.clientWidth ?? 400) - 210);
  const maxH = Math.max(0, (canvas?.clientHeight ?? 300) - 105);
  box.style.display = "block";
  box.style.transform = `translate3d(${Math.min(maxW, Math.max(8, cssX + 16))}px, ${Math.min(maxH, Math.max(8, cssY + 16))}px, 0)`;
  text.textContent =
    `Von Mises: ${(hit.vonMisesPa / 1e6).toFixed(2)} MPa\n` +
    `Disp:      ${(hit.displacementMagM * 1000).toFixed(4)} mm\n` +
    `Safety F.: ${hit.safetyFactor.toFixed(2)}x\n` +
    `Elem #${hit.elementId} (J=${hit.elementQuality.toFixed(2)})`;
}

export function projectPinnedProbeBadgesDom(
  layer: HTMLDivElement | null,
  pool: Map<string, HTMLDivElement>,
  projected: ProjectedPinnedProbe[]
): void {
  if (!layer) return;
  const liveIds = new Set<string>();
  for (const item of projected) {
    const probe: PinnedFeaProbe = item.probe;
    liveIds.add(probe.id);
    let el = pool.get(probe.id);
    if (!el) {
      el = document.createElement("div");
      el.className = "pointer-events-none absolute left-0 top-0 flex items-center gap-1.5 will-change-transform";
      el.innerHTML =
        `<span class="h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-amber-400 shadow"></span>` +
        `<span class="rounded border border-amber-400/70 bg-slate-950/90 px-1.5 py-0.5 font-mono text-[10px] leading-tight text-amber-100 shadow-lg whitespace-nowrap"></span>`;
      layer.appendChild(el);
      pool.set(probe.id, el);
    }
    if (!item.visible) { el.style.display = "none"; continue; }
    el.style.display = "flex";
    el.style.transform = `translate3d(${item.cssX.toFixed(1)}px, ${item.cssY.toFixed(1)}px, 0)`;
    const badge = el.lastElementChild as HTMLSpanElement | null;
    if (badge) {
      badge.textContent = `${probe.label} · ${(probe.vonMisesPa / 1e6).toFixed(1)} MPa · ${(probe.displacementMagM * 1000).toFixed(3)} mm`;
    }
  }
  for (const [id, el] of pool) {
    if (!liveIds.has(id)) { el.remove(); pool.delete(id); }
  }
}

export function projectHotspotBadgesDom(
  layer: HTMLDivElement | null,
  pool: Map<string, HTMLDivElement>,
  hotspots: ProjectedHotspot[]
): void {
  if (!layer) return;
  const live = new Set<string>();
  for (const h of hotspots) {
    live.add(h.kind);
    let el = pool.get(h.kind);
    if (!el) { el = document.createElement("div"); layer.appendChild(el); pool.set(h.kind, el); }
    if (!h.visible) { el.style.display = "none"; continue; }
    el.style.display = "block";
    el.style.transform = `translate3d(${h.cssX.toFixed(1)}px, ${(h.cssY - 6).toFixed(1)}px, 0)`;
    el.className = `pointer-events-none absolute left-0 top-0 -translate-x-1/2 -translate-y-full rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold shadow-lg whitespace-nowrap ${
      h.kind === "max" ? "border-rose-400 bg-rose-950/95 text-rose-200" : "border-sky-400 bg-sky-950/95 text-sky-200"
    }`;
    el.textContent = `${h.kind.toUpperCase()}: ${h.value.toPrecision(3)}`;
  }
  for (const [k, el] of pool) {
    if (!live.has(k)) { el.remove(); pool.delete(k); }
  }
}
