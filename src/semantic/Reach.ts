import type { Vec } from '../core/math';
import type { CollisionWorld } from '../collision/CollisionWorld';

/** Cells stay well under the body's width, so a step can never hop over a wall. */
const CELL = 0.5;

/** Everywhere a body can walk to from where it starts. */
export class Reach {
  private side: number;
  private cells: Uint8Array;

  constructor(collision: CollisionWorld, readonly limit: number, start: Vec, body: number) {
    this.side = Math.ceil(limit / CELL) * 2 + 3;
    this.cells = new Uint8Array(this.side * this.side);
    const queue = new Int32Array(this.side * this.side);
    let tail = 0;
    const visit = (i: number, j: number) => {
      if (i < 0 || j < 0 || i >= this.side || j >= this.side) return;
      const k = j * this.side + i;
      if (this.cells[k]) return;
      const open = collision.clear(this.centre(i), this.centre(j), body);
      this.cells[k] = open ? 2 : 1;
      if (open) queue[tail++] = k;
    };
    // The start itself is free, but its cell centre might touch something.
    const [si, sj] = [this.index(start[0]), this.index(start[1])];
    for (let j = sj - 1; j <= sj + 1; j++)
      for (let i = si - 1; i <= si + 1; i++) if (collision.free(this.centre(i), this.centre(j), body)) visit(i, j);
    for (let head = 0; head < tail; head++) {
      const i = queue[head]! % this.side;
      const j = (queue[head]! - i) / this.side;
      visit(i + 1, j);
      visit(i - 1, j);
      visit(i, j + 1);
      visit(i, j - 1);
    }
  }

  has(x: number, z: number): boolean {
    const [i, j] = [this.index(x), this.index(z)];
    return i >= 0 && j >= 0 && i < this.side && j < this.side && this.cells[j * this.side + i] === 2;
  }

  /** Centres of the reachable cells within `radius`, nearest first. */
  spots(x: number, z: number, radius: number): Vec[] {
    const found: { p: Vec; d: number }[] = [];
    for (let j = this.index(z - radius); j <= this.index(z + radius); j++)
      for (let i = this.index(x - radius); i <= this.index(x + radius); i++) {
        if (i < 0 || j < 0 || i >= this.side || j >= this.side || this.cells[j * this.side + i] !== 2) continue;
        const p: Vec = [this.centre(i), this.centre(j)];
        const d = Math.hypot(p[0] - x, p[1] - z);
        if (d <= radius) found.push({ p, d });
      }
    return found.sort((a, b) => a.d - b.d).map((f) => f.p);
  }

  /** Calls back with every reachable cell, for drawing and for measuring how much of the city there is. */
  each(visit: (x: number, z: number, size: number) => void): void {
    for (let k = 0; k < this.cells.length; k++)
      if (this.cells[k] === 2) visit(this.centre(k % this.side), this.centre(Math.floor(k / this.side)), CELL);
  }

  private index(v: number): number {
    return Math.round(v / CELL) + (this.side - 1) / 2;
  }

  private centre(i: number): number {
    return (i - (this.side - 1) / 2) * CELL;
  }
}
