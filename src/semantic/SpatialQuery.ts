import { closestOnSegment, pointInRing, wrapAngle, type Vec } from '../core/math';
import type { Reach } from './Reach';
import type { Entity, SemanticWorld } from './SemanticWorld';

export const DIRECTIONS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const DIRECTION_ZH: Record<Direction, string> = {
  north: '北', northeast: '東北', east: '東', southeast: '東南', south: '南', southwest: '西南', west: '西', northwest: '西北',
};

export interface Near { entity: Entity; distance: number }
export interface Along { entity: Entity; /** Metres along the line. */ s: number; distance: number; side: 'left' | 'right' }
export type Filter = string | ((e: Entity) => boolean);

/** Clockwise from north, in radians. */
export const bearing = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, from.z - to.z);

export const directionOf = (angle: number): Direction => DIRECTIONS[((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8]!;

/** How far an angle is from the middle of a direction, in radians. */
export const offDirection = (angle: number, d: Direction) => Math.abs(wrapAngle(angle - (DIRECTIONS.indexOf(d) * Math.PI) / 4));

/** Questions about where things are. Answers come from the map itself, so they always match what is on screen. */
export class SpatialQuery {
  constructor(readonly world: SemanticWorld, readonly reach: Reach) {}

  /** Things within `radius`, nearest first. */
  near(x: number, z: number, radius: number, filter?: Filter): Near[] {
    const found: Near[] = [];
    for (const entity of this.pool(filter)) {
      const pad = radius + Math.max(entity.box.w, entity.box.d);
      if (Math.abs(entity.x - x) > pad || Math.abs(entity.z - z) > pad) continue;
      const distance = this.world.distance(entity, x, z);
      if (distance <= radius) found.push({ entity, distance });
    }
    return found.sort((a, b) => a.distance - b.distance);
  }

  nearest(x: number, z: number, filter?: Filter): Near | null {
    let best: Near | null = null;
    for (const entity of this.pool(filter)) {
      const distance = this.world.distance(entity, x, z);
      if (!best || distance < best.distance) best = { entity, distance };
    }
    return best;
  }

  relation(from: { x: number; z: number }, to: { x: number; z: number }): { distance: number; bearing: number; direction: Direction } {
    const angle = bearing(from, to);
    return { distance: Math.hypot(to.x - from.x, to.z - from.z), bearing: angle, direction: directionOf(angle) };
  }

  /** Things in the corridor between two others, in walking order. */
  between(a: Entity, b: Entity, width = 8, filter?: Filter): Along[] {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    return this.along([[a.x, a.z], [b.x, b.z]], width / 2, filter)
      .filter((f) => f.entity !== a && f.entity !== b && f.s > 0.5 && f.s < length - 0.5);
  }

  /** Things within `width` of a line, in the order someone following it passes them. */
  along(line: readonly Vec[], width: number, filter?: Filter): Along[] {
    const found: Along[] = [];
    for (const entity of this.pool(filter)) {
      const p = project(line, entity.x, entity.z);
      if (p.distance <= width) found.push({ entity, ...p });
    }
    return found.sort((a, b) => a.s - b.s);
  }

  reachable(x: number, z: number): boolean {
    return this.reach.has(x, z);
  }

  /** Where someone can stand within `radius` of a thing, nearest first. */
  approach(e: Entity, radius: number): Vec[] {
    if (e.type !== 'storefront' && !e.shape) return this.reach.spots(e.x, e.z, radius);
    const pad = Math.max(e.box.w, e.box.d) / 2 + radius;
    return this.reach.spots(e.x, e.z, pad).filter(([x, z]) => this.world.distance(e, x, z) <= radius);
  }

  inside(e: Entity, x: number, z: number): boolean {
    return !!e.shape?.closed && pointInRing(x, z, e.shape.points);
  }

  private pool(filter?: Filter): readonly Entity[] {
    if (typeof filter === 'string') return this.world.ofType(filter);
    return filter ? this.world.all.filter(filter) : this.world.all;
  }
}

export function project(line: readonly Vec[], x: number, z: number): { s: number; distance: number; side: 'left' | 'right' } {
  let best = { s: 0, distance: Infinity, side: 'left' as 'left' | 'right' };
  let run = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const [px, pz, t] = closestOnSegment(x, z, a[0], a[1], b[0], b[1]);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const distance = Math.hypot(px - x, pz - z);
    const cross = (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (distance < best.distance) best = { s: run + len * t, distance, side: cross > 0 ? 'right' : 'left' };
    run += len;
  }
  return best;
}
