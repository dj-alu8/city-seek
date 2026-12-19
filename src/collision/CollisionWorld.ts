import { closestOnSegment, pointInRing, type Vec } from '../core/math';
import { arcadeColumns, COLUMN_RADIUS } from '../world/arcade';
import { canopyPosts, colonnadeOf, POST_RADIUS, SCREEN_RADIUS } from '../world/facade';
import type { MapPackage } from '../world/MapPackage';

interface Solid { ax: number; az: number; bx: number; bz: number; r: number; seen: number }

const CELL = 8;
const STEP = 0.2;
const HEADROOM = 2.4;
const key = (x: number, z: number) => Math.floor(x / CELL) * 73856093 ^ Math.floor(z / CELL) * 19349663;

/** Everything solid is a thick segment: building edges, walls, and round objects as zero-length segments. */
export class CollisionWorld {
  private grid = new Map<number, Solid[]>();
  private rings: { ring: Vec[]; x0: number; z0: number; x1: number; z1: number }[] = [];
  private stamp = 0;

  constructor(private limit = Infinity) {}

  static fromPackage(map: MapPackage): CollisionWorld {
    const world = new CollisionWorld(map.meta.radius);
    for (const b of map.buildings) {
      const { posts, screens } = colonnadeOf(b);
      for (const [x, z] of posts) world.addSegment(x, z, x, z, b.look.facade.colonnade!.size / 2);
      for (const s of screens) world.addSegment(s.a[0], s.a[1], s.b[0], s.b[1], SCREEN_RADIUS);
      for (const p of b.look.parts) for (const [x, z] of canopyPosts(b, p)) world.addSegment(x, z, x, z, POST_RADIUS);
      if (b.minHeight >= HEADROOM) continue;
      world.addRing(b.ground ?? b.ring);
      for (const [x, z] of arcadeColumns(b)) world.addSegment(x, z, x, z, COLUMN_RADIUS);
    }
    for (const wall of map.walls)
      for (let i = 1; i < wall.line.length; i++) {
        const [a, b] = [wall.line[i - 1]!, wall.line[i]!];
        world.addSegment(a[0], a[1], b[0], b[1], 0.15);
      }
    for (const o of map.objects) {
      const r = map.colliders[o.type];
      if (!r) continue;
      const half = o.length ? Math.max(0, o.length / 2 - r) : 0;
      const [dx, dz] = [Math.cos(o.rot) * half, -Math.sin(o.rot) * half];
      world.addSegment(o.x - dx, o.z - dz, o.x + dx, o.z + dz, half ? Math.min(r, 0.6) : r);
    }
    return world;
  }

  addRing(ring: Vec[]): void {
    const xs = ring.map((p) => p[0]);
    const zs = ring.map((p) => p[1]);
    this.rings.push({ ring, x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs) });
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      this.addSegment(a[0], a[1], b[0], b[1], 0);
    });
  }

  addSegment(ax: number, az: number, bx: number, bz: number, r: number): void {
    const solid: Solid = { ax, az, bx, bz, r, seen: 0 };
    const pad = r + 1;
    for (let x = Math.floor((Math.min(ax, bx) - pad) / CELL); x <= Math.floor((Math.max(ax, bx) + pad) / CELL); x++)
      for (let z = Math.floor((Math.min(az, bz) - pad) / CELL); z <= Math.floor((Math.max(az, bz) + pad) / CELL); z++) {
        const k = key(x * CELL, z * CELL);
        const cell = this.grid.get(k);
        if (cell) cell.push(solid);
        else this.grid.set(k, [solid]);
      }
  }

  /** Moves a circle, sliding along whatever it touches. Small sub-steps keep it from passing through thin walls. */
  move(x: number, z: number, dx: number, dz: number, radius: number): Vec {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STEP));
    for (let i = 0; i < steps; i++) {
      const [nx, nz] = this.resolve(x + dx / steps, z + dz / steps, radius);
      // A pocket too tight to resolve: stay where we were.
      if (!this.free(nx, nz, radius - 0.02)) break;
      [x, z] = [nx, nz];
    }
    return [x, z];
  }

  free(x: number, z: number, radius: number): boolean {
    return this.clear(x, z, radius) && !this.inside(x, z);
  }

  /** Touches nothing solid. Says nothing about being shut in, so it only suits walks that began somewhere free. */
  clear(x: number, z: number, radius: number): boolean {
    if (Math.hypot(x, z) + radius > this.limit + 0.05) return false;
    for (const s of this.grid.get(key(x, z)) ?? []) {
      const [px, pz] = closestOnSegment(x, z, s.ax, s.az, s.bx, s.bz);
      if (Math.hypot(x - px, z - pz) < radius + s.r) return false;
    }
    return true;
  }

  inside(x: number, z: number): boolean {
    return this.rings.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1 && pointInRing(x, z, r.ring));
  }

  /** Nearest free spot, so a bad spawn or a push never leaves anyone inside a wall. */
  nearestFree(x: number, z: number, radius: number): Vec {
    if (this.free(x, z, radius)) return [x, z];
    for (let d = 0.4; d < 40; d += 0.4)
      for (let a = 0; a < 24; a++) {
        const px = x + Math.cos((a / 12) * Math.PI) * d;
        const pz = z + Math.sin((a / 12) * Math.PI) * d;
        if (this.free(px, pz, radius)) return [px, pz];
      }
    return [x, z];
  }

  private resolve(x: number, z: number, radius: number): Vec {
    for (let pass = 0; pass < 4; pass++) {
      let touched = false;
      this.stamp++;
      for (const s of this.grid.get(key(x, z)) ?? []) {
        if (s.seen === this.stamp) continue;
        s.seen = this.stamp;
        const [px, pz] = closestOnSegment(x, z, s.ax, s.az, s.bx, s.bz);
        const d = Math.hypot(x - px, z - pz);
        const gap = radius + s.r - d;
        if (gap <= 1e-6 || d < 1e-6) continue;
        x += ((x - px) / d) * gap;
        z += ((z - pz) / d) * gap;
        touched = true;
      }
      if (!touched) break;
    }
    const d = Math.hypot(x, z) + radius;
    if (d > this.limit) {
      const k = (this.limit - radius) / (d - radius);
      x *= k;
      z *= k;
    }
    return [x, z];
  }
}
