export interface ThirdPartyLicenceEntry {
  id: string;
  component: string;
  licence: string;
  url: string;
  notice: string;
}

export const THIRD_PARTY_LICENCES: ReadonlyArray<ThirdPartyLicenceEntry> = [
  {
    id: "studio-app",
    component: "Studio 3D CAD + FEA Application & fea-kernel-rs",
    licence: "GPL-3.0-or-later",
    url: "https://www.gnu.org/licenses/gpl-3.0.en.html",
    notice: "Distributed under the GNU General Public License v3.0 or later to maintain full static WebAssembly compatibility with Gmsh and OpenCASCADE.",
  },
  {
    id: "occt-replicad",
    component: "OpenCASCADE Technology (OCCT) via replicad-opencascadejs",
    licence: "LGPL-2.1 with OCCT Exception 1.0",
    url: "https://dev.opencascade.org/resources/licensing",
    notice: "OpenCASCADE is licensed under the GNU Lesser General Public License v2.1 with the Open CASCADE Exception version 1.0. Replicad is licensed under MIT.",
  },
  {
    id: "gmsh-wasm",
    component: "Gmsh Conformal Mesher (@loumalouomega/gmsh-wasm)",
    licence: "GPL-2.0-or-later (with Gmsh linking exception)",
    url: "https://gmsh.info/LICENSE.txt",
    notice: "Gmsh is copyright C. Geuzaine and J.-F. Remacle and distributed under the GNU General Public License v2.0 or later.",
  },
  {
    id: "rust-faer",
    component: "faer Linear Algebra, Rayon, React, Zustand, Tailwind CSS, Vite",
    licence: "MIT / Apache-2.0",
    url: "https://opensource.org/licenses/MIT",
    notice: "Permissive open-source numerical, UI, and build tooling dependencies.",
  },
];

export interface LicenceNoticeModalProps {
  open: boolean;
  onClose: () => void;
}

export function LicenceNoticeModal({ open, onClose }: LicenceNoticeModalProps) {
  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Third-Party Licences and Attributions"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex max-h-[82vh] w-full max-w-2xl flex-col rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
          <h2 className="text-sm font-semibold text-white">Open-Source Licences &amp; Third-Party Notices</h2>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700">
            Close
          </button>
        </div>
        <div className="space-y-3 overflow-y-auto p-5 text-xs">
          {THIRD_PARTY_LICENCES.map((entry) => (
            <section key={entry.id} className="rounded border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-100">{entry.component}</h3>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-sky-300">{entry.licence}</span>
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-400">{entry.notice}</p>
              <a href={entry.url} target="_blank" rel="noreferrer" className="mt-1 inline-block font-mono text-[11px] text-emerald-400 underline hover:text-emerald-300">
                {entry.url}
              </a>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
