export interface PointerDispatchHooks {
  isInteractionBlocked: () => boolean;
  onHoverCss: (cssX: number, cssY: number) => void;
  onClickCss: (cssX: number, cssY: number, additive: boolean) => void;
  onDoubleClickCss?: (cssX: number, cssY: number) => void;
}

/**
 * Coalesces hover picking to at most 1 raycast per animation frame and separates
 * clicks (< 4px travel) from orbit drags cleanly outside React.
 */
export class ViewportPointerDispatcher {
  private pointerDownPos: [number, number] | null = null;
  private hoverRafPending = false;
  private pendingHoverCss: [number, number] = [0, 0];
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly hooks: PointerDispatchHooks
  ) {
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.canvas.addEventListener("pointermove", this.onPointerMove);
    this.canvas.addEventListener("pointerup", this.onPointerUp);
    this.canvas.addEventListener("dblclick", this.onDblClick);
  }

  private readonly onDblClick = (e: MouseEvent): void => {
    if (this.hooks.isInteractionBlocked()) return;
    const rect = this.canvas.getBoundingClientRect();
    this.hooks.onDoubleClickCss?.(e.clientX - rect.left, e.clientY - rect.top);
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.button === 0) this.pointerDownPos = [e.clientX, e.clientY];
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.hooks.isInteractionBlocked() || e.buttons !== 0) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pendingHoverCss = [e.clientX - rect.left, e.clientY - rect.top];
    if (!this.hoverRafPending) {
      this.hoverRafPending = true;
      requestAnimationFrame(() => {
        this.hoverRafPending = false;
        if (this.disposed || this.hooks.isInteractionBlocked()) return;
        this.hooks.onHoverCss(this.pendingHoverCss[0], this.pendingHoverCss[1]);
      });
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.button !== 0 || !this.pointerDownPos || this.hooks.isInteractionBlocked()) {
      this.pointerDownPos = null;
      return;
    }
    const dist = Math.hypot(e.clientX - this.pointerDownPos[0], e.clientY - this.pointerDownPos[1]);
    this.pointerDownPos = null;
    if (dist >= 4) return;
    const rect = this.canvas.getBoundingClientRect();
    this.hooks.onClickCss(e.clientX - rect.left, e.clientY - rect.top, e.shiftKey || e.ctrlKey);
  };

  dispose(): void {
    this.disposed = true;
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("dblclick", this.onDblClick);
  }
}
