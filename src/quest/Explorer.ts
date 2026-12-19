import type { Reach } from '../semantic/Reach';
import type { Landmark } from './book';
import type { SaveData } from './save';

/** Side of an explored square, in metres. */
export const CELL = 10;
const SIGHT = 13;
/** How many squares into a block the fog reaches from the nearest street. */
const DEPTH = 4;
const key = (i: number, j: number) => `${i},${j}`;

/** Remembers which parts of the city the player has seen. Only squares one can walk in count towards the whole. */
export class Explorer {
  readonly walkable = new Set<string>();
  /** Squares to cover on the map, each with the walkable square that uncovers it. */
  private fog = new Map<string, string>();
  private seen: Set<string>;
  private last = '';

  constructor(reach: Reach, private landmarks: readonly Landmark[], private save: SaveData) {
    const room = new Map<string, number>();
    reach.each((x, z) => {
      const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
      room.set(k, (room.get(k) ?? 0) + 1);
    });
    // A square with only a sliver of pavement may be impossible to notice, let alone enter.
    for (const [k, n] of room) if (n > 24) this.walkable.add(k);
    for (const k of this.walkable) this.fog.set(k, k);
    let edge = [...this.fog];
    for (let d = 0; d < DEPTH; d++) {
      const next: typeof edge = [];
      for (const [k, owner] of edge) {
        const [i, j] = k.split(',').map(Number) as [number, number];
        for (const n of [key(i + 1, j), key(i - 1, j), key(i, j + 1), key(i, j - 1)])
          if (!this.fog.has(n)) {
            this.fog.set(n, owner);
            next.push([n, owner]);
          }
      }
      edge = next;
    }
    this.seen = new Set(save.cells.filter((k) => this.walkable.has(k)));
    save.cells = [...this.seen];
  }

  get share(): number {
    return this.walkable.size ? this.seen.size / this.walkable.size : 0;
  }

  has(i: number, j: number): boolean {
    return this.seen.has(key(i, j));
  }

  /** Squares to keep covered: streets the player has not been near, and the blocks beside them. */
  *unknown(): Generator<[number, number]> {
    for (const [k, owner] of this.fog) if (!this.seen.has(owner)) yield k.split(',').map(Number) as [number, number];
  }

  /** Call as the player moves. Returns landmarks met for the first time. */
  visit(x: number, z: number): Landmark[] {
    const here = `${Math.round(x)},${Math.round(z)}`;
    if (here === this.last) return [];
    this.last = here;
    for (let i = Math.floor((x - SIGHT) / CELL); i <= Math.floor((x + SIGHT) / CELL); i++)
      for (let j = Math.floor((z - SIGHT) / CELL); j <= Math.floor((z + SIGHT) / CELL); j++) {
        const k = key(i, j);
        if (this.seen.has(k) || !this.walkable.has(k) || Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z) > SIGHT) continue;
        this.seen.add(k);
        this.save.cells.push(k);
      }
    const met = this.landmarks.filter((l) => !this.save.landmarks.includes(l.id) && Math.hypot(l.x - x, l.z - z) < l.radius);
    this.save.landmarks.push(...met.map((l) => l.id));
    return met;
  }
}
