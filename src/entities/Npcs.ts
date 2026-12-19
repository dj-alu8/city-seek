import { Figure, type SpriteSheets } from '../character/Figure';
import type { Npc } from '../world/MapPackage';

/** People from the map's events file: standing around, or walking back and forth along a path. */
export class Person {
  private leg = 1;
  private step = 1;
  private rest = 0;
  talking = false;

  constructor(readonly data: Npc, readonly figure: Figure) {
    const start = data.path?.[0];
    if (start) [figure.x, figure.z] = start;
    figure.heading = data.facing ?? 0;
    figure.turnNow();
  }

  update(dt: number, yaw: number, px: number, pz: number): void {
    const f = this.figure;
    let moved = 0;
    const path = this.data.path;
    if (this.talking) f.face(px, pz);
    else if (path && path.length > 1) {
      const [tx, tz] = path[this.leg]!;
      const [dx, dz] = [tx - f.x, tz - f.z];
      const far = Math.hypot(dx, dz);
      const ahead = (px - f.x) * dx + (pz - f.z) * dz > 0 && Math.hypot(px - f.x, pz - f.z) < 1.1;
      if (this.rest > 0) this.rest -= dt;
      else if (far < 0.1) {
        if (this.leg + this.step < 0 || this.leg + this.step >= path.length) {
          this.step *= -1;
          this.rest = 1.6;
        }
        this.leg += this.step;
      } else if (!ahead) {
        moved = Math.min(far, (this.data.speed ?? 1.2) * dt);
        f.x += (dx / far) * moved;
        f.z += (dz / far) * moved;
        f.heading = Math.atan2(dx, dz);
      }
    } else if (this.data.facing !== undefined) f.heading = this.data.facing;
    f.update(dt, yaw, moved);
  }
}

export async function createPeople(npcs: readonly Npc[], sheets: SpriteSheets): Promise<Person[]> {
  return Promise.all(npcs.map(async (n) => new Person(n, new Figure(sheets.sheet, await sheets.load(n.sprite), n.x, n.z))));
}
