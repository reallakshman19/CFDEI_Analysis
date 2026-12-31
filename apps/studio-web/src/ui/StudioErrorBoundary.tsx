import type { Generic3dDocument } from "@g3d/core-contracts";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { triggerEmergencyBackupDownload } from "./projectFileActions";

export interface StudioErrorBoundaryProps {
  children: ReactNode;
  getEmergencyDocument?: () => Generic3dDocument | null;
  onErrorCaptured?: (error: Error, info: ErrorInfo) => void;
}

export interface StudioErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
  componentStack: string;
  backupNotice: string | null;
}

export class StudioErrorBoundary extends Component<
  StudioErrorBoundaryProps,
  StudioErrorBoundaryState
> {
  override state: StudioErrorBoundaryState = {
    hasError: false,
    errorMessage: "",
    errorStack: "",
    componentStack: "",
    backupNotice: null,
  };

  static getDerivedStateFromError(error: unknown): Partial<StudioErrorBoundaryState> {
    const err = error instanceof Error ? error : new Error(String(error));
    return {
      hasError: true,
      errorMessage: err.message || "Unexpected application error",
      errorStack: err.stack || "",
    };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ componentStack: info.componentStack || "" });
    this.props.onErrorCaptured?.(error, info);
  }

  private readonly handleResume = (): void => {
    this.setState({
      hasError: false,
      errorMessage: "",
      errorStack: "",
      componentStack: "",
      backupNotice: null,
    });
  };

  private readonly handleDownloadBackup = (): void => {
    const doc = this.props.getEmergencyDocument?.() ?? null;
    if (!doc) {
      this.setState({ backupNotice: "No active document available to export." });
      return;
    }
    const filename = triggerEmergencyBackupDownload(doc);
    this.setState({ backupNotice: `Saved emergency backup: ${filename}` });
  };

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label="Studio Crash Recovery"
        className="flex h-screen w-screen items-center justify-center bg-slate-950 p-6 text-slate-100"
      >
        <div className="w-full max-w-xl space-y-4 rounded-lg border border-rose-800/80 bg-slate-900 p-6 shadow-2xl">
          <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <h1 className="text-base font-semibold text-rose-300">
                Studio UI Encountered a Runtime Error
              </h1>
              <p className="mt-1 text-xs text-slate-400">
                Your 3D model, piping networks, and engineering state remain intact in memory.
                Export an emergency backup before resuming or reloading.
              </p>
            </div>
            <span className="rounded bg-rose-950 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-300">
              RECOVERABLE
            </span>
          </div>

          <div className="rounded border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-rose-200">
            {this.state.errorMessage}
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={this.handleDownloadBackup}
              className="rounded bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-500"
            >
              Download Emergency Backup (.g3d.json)
            </button>
            <button
              type="button"
              onClick={this.handleResume}
              className="rounded bg-sky-600 px-3.5 py-2 font-semibold text-white hover:bg-sky-500"
            >
              Reset UI &amp; Resume Session
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded bg-slate-800 px-3.5 py-2 font-medium text-slate-200 hover:bg-slate-700"
            >
              Reload App
            </button>
          </div>

          {this.state.backupNotice && (
            <div className="rounded border border-emerald-800 bg-emerald-950/40 px-3 py-1.5 font-mono text-[11px] text-emerald-300">
              {this.state.backupNotice}
            </div>
          )}

          {(this.state.errorStack || this.state.componentStack) && (
            <details className="rounded border border-slate-800 bg-slate-950/80 p-2.5 text-[11px] text-slate-400">
              <summary className="cursor-pointer font-mono text-slate-300">
                Diagnostic Stack Trace
              </summary>
              <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap font-mono text-[10px] text-slate-400">
                {`${this.state.errorStack}\n${this.state.componentStack}`.trim()}
              </pre>
            </details>
          )}
        </div>
      </div>
    );
  }
}
