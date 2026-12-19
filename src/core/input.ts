const MOVE: Record<string, [number, number]> = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const INTERACT = new Set(['KeyF', 'Space', 'Enter']);

export interface InputEvents {
  rotate(step: number): void;
  zoom(factor: number): void;
  interact(): void;
}

/** Keyboard, wheel and pinch. The on-screen joystick writes to `stick`. */
export class Input {
  private gone = new AbortController();
  private held = new Set<string>();
  private touches = new Map<number, [number, number]>();
  private pinch = 0;

  constructor(surface: HTMLElement, events: InputEvents, private stick: { x: number; y: number }) {
    const { signal } = this.gone;
    addEventListener('keydown', (e) => {
      const typing = (e.target as HTMLElement).closest?.('input, select, button');
      if (e.code in MOVE && !(typing && typing.tagName !== 'BUTTON')) {
        this.held.add(e.code);
        e.preventDefault();
      } else if (e.repeat || typing || e.ctrlKey || e.metaKey || e.altKey) return;
      else if (e.code === 'KeyQ') events.rotate(-1);
      else if (e.code === 'KeyE') events.rotate(1);
      else if (INTERACT.has(e.code)) {
        e.preventDefault();
        events.interact();
      }
    }, { signal });
    addEventListener('keyup', (e) => this.held.delete(e.code), { signal });
    addEventListener('blur', () => this.reset(), { signal });
    document.addEventListener('visibilitychange', () => document.hidden && this.reset(), { signal });
    surface.addEventListener('wheel', (e) => {
      e.preventDefault();
      events.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.002));
    }, { passive: false });

    surface.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.touches.set(e.pointerId, [e.clientX, e.clientY]);
      this.pinch = this.spread();
    });
    surface.addEventListener('pointermove', (e) => {
      if (!this.touches.has(e.pointerId)) return;
      this.touches.set(e.pointerId, [e.clientX, e.clientY]);
      const now = this.spread();
      if (now && this.pinch) events.zoom(this.pinch / now);
      this.pinch = now;
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const)
      surface.addEventListener(type, (e) => {
        this.touches.delete(e.pointerId);
        this.pinch = this.spread();
      });
  }

  /** Right/up direction, at most length 1. */
  direction(): [number, number] {
    let { x, y } = this.stick;
    for (const code of this.held) {
      x += MOVE[code]![0];
      y += MOVE[code]![1];
    }
    const len = Math.hypot(x, y);
    return len > 1 ? [x / len, y / len] : [x, y];
  }

  reset(): void {
    this.held.clear();
    this.touches.clear();
    this.stick.x = this.stick.y = 0;
  }

  dispose(): void {
    this.reset();
    this.gone.abort();
  }

  private spread(): number {
    if (this.touches.size !== 2) return 0;
    const [a, b] = [...this.touches.values()];
    return Math.hypot(a![0] - b![0], a![1] - b![1]);
  }
}
