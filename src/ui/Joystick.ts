import { el } from './dom';

const REACH = 46;
const DEAD = 8;

/** Appears where the thumb lands in the lower left part of the screen. */
export class Joystick {
  readonly root = el('div', 'stick-zone', [], { 'aria-hidden': 'true' });
  private base = el('div', 'stick');
  private knob = el('div', 'knob');
  private id: number | null = null;
  private x = 0;
  private y = 0;

  constructor(private stick: { x: number; y: number }) {
    this.base.append(this.knob);
    this.root.append(this.base);
    this.root.addEventListener('pointerdown', (e) => {
      if (this.id !== null) return;
      this.id = e.pointerId;
      this.root.setPointerCapture(e.pointerId);
      const box = this.root.getBoundingClientRect();
      [this.x, this.y] = [e.clientX, e.clientY];
      this.base.style.left = `${e.clientX - box.left}px`;
      this.base.style.top = `${e.clientY - box.top}px`;
      this.base.style.bottom = 'auto';
      this.base.classList.add('held');
    });
    this.root.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.id) return;
      let dx = e.clientX - this.x;
      let dy = e.clientY - this.y;
      const len = Math.hypot(dx, dy);
      if (len > REACH) [dx, dy] = [(dx / len) * REACH, (dy / len) * REACH];
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.stick.x = len < DEAD ? 0 : dx / REACH;
      this.stick.y = len < DEAD ? 0 : -dy / REACH;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      this.root.addEventListener(type, (e) => {
        if (e.pointerId === this.id) this.release();
      });
  }

  release(): void {
    this.id = null;
    this.stick.x = this.stick.y = 0;
    this.knob.style.transform = '';
    this.base.removeAttribute('style');
    this.base.classList.remove('held');
  }
}
