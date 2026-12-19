import { centroid, closestOnSegment, distanceToLine, pointInRing, ringArea, type Vec } from '../core/math';
import type { MapPackage, MapObject } from '../world/MapPackage';
import { kindOf, TRADES } from './kinds';

export interface Entity {
  /** Stays the same for as long as the map data does, so quests and saves can refer to it. */
  id: string;
  type: string;
  /** What people call this kind of thing. */
  label: string;
  /** A name written on it or known to everyone, when it has one. */
  name: string | null;
  x: number;
  z: number;
  /** Around +y; the front faces +z at zero. */
  rot: number;
  color: string | null;
  tags: string[];
  /** Size before turning by `rot`, centred on the position and standing on the ground. */
  box: { w: number; h: number; d: number };
  interactable: boolean;
  landmark: boolean;
  /** The building this belongs to or stands against. */
  parent: string | null;
  /** Outline of buildings and areas, course of walls and roads. */
  shape: { points: Vec[]; closed: boolean } | null;
}

const PARENT_REACH = 6;
/** Ground stripes closer than this belong to the same crossing. */
const STRIPE_GAP = 2.2;

const at = (x: number, z: number) => `${x.toFixed(1)},${z.toFixed(1)}`.replace(/-0\.0/g, '0.0');

/** Every thing on the map in one shape, so game rules never need to know which file or mesh it came from. */
export class SemanticWorld {
  readonly all: Entity[] = [];
  private ids = new Map<string, Entity>();
  private types = new Map<string, Entity[]>();

  constructor(readonly map: MapPackage) {
    this.buildings();
    // The outline of a building made of parts is not itself on the map.
    for (const b of this.all) if (b.parent && !this.ids.has(b.parent)) b.parent = null;
    this.objects();
    this.crossings();
    this.lines();
    for (const area of map.areas) {
      const [x, z] = centroid(area.ring);
      this.add({ type: 'area', name: area.name, x, z, tags: [area.type], shape: { points: area.ring, closed: true }, box: bounds(area.ring, 0) });
    }
    for (const t of map.interactables)
      this.add({ id: `place:${t.id}`, type: 'place', name: t.label, x: t.x, z: t.z, interactable: true, box: { w: t.radius * 2, h: 2, d: t.radius * 2 } });
  }

  get(id: string): Entity | undefined {
    return this.ids.get(id);
  }

  ofType(type: string): readonly Entity[] {
    return this.types.get(type) ?? [];
  }

  /** Children of a building: its shops, and whatever stands against it. */
  childrenOf(id: string): Entity[] {
    return this.all.filter((e) => e.parent === id);
  }

  /** Distance from a point to the thing itself, not to its centre. */
  distance(e: Entity, x: number, z: number): number {
    if (e.shape) {
      const { points, closed } = e.shape;
      return closed && pointInRing(x, z, points) ? 0 : distanceToLine(x, z, points, closed);
    }
    if (e.type !== 'storefront') return Math.hypot(e.x - x, e.z - z);
    const [a, b] = front(e);
    const [px, pz] = closestOnSegment(x, z, a[0], a[1], b[0], b[1]);
    return Math.hypot(px - x, pz - z);
  }

  private add(e: Partial<Entity> & { type: string; x: number; z: number }): Entity {
    const kind = kindOf(e.type);
    let id = e.id ?? `${e.type}:${at(e.x, e.z)}`;
    for (let n = 2; this.ids.has(id); n++) id = `${e.id ?? `${e.type}:${at(e.x, e.z)}`}~${n}`;
    const entity: Entity = {
      label: kind.label, name: null, rot: 0, color: kind.color ?? null, parent: null, shape: null,
      box: { w: kind.size[0], h: kind.size[1], d: kind.size[2] },
      interactable: kind.search !== undefined, landmark: !!kind.tags?.includes('landmark'),
      ...e, id, tags: [e.type, ...(kind.tags ?? []), ...(e.tags ?? [])],
    };
    this.all.push(entity);
    this.ids.set(id, entity);
    const same = this.types.get(e.type);
    if (same) same.push(entity);
    else this.types.set(e.type, [entity]);
    return entity;
  }

  private buildings(): void {
    for (const b of this.map.buildings) {
      const [x, z] = centroid(b.ring);
      this.add({
        id: b.id, type: 'building', name: b.name, x, z, color: b.look.wallColor, parent: b.parent, tags: [b.look.style],
        shape: { points: b.ring, closed: true }, box: bounds(b.ring, b.height), landmark: !!b.name, interactable: false,
      });
      const ring = b.ground ?? b.ring;
      for (const s of b.look.storefronts) {
        const [p, q] = [ring[s.edge]!, ring[(s.edge + 1) % ring.length]!];
        const [dx, dz] = [q[0] - p[0], q[1] - p[1]];
        const mid = (s.t0 + s.t1) / 2;
        const trade = TRADES[s.type];
        this.add({
          id: `shop:${b.id}:${s.edge}:${s.t0}`, type: 'storefront', name: s.name || null, label: trade ?? '門口',
          x: p[0] + dx * mid, z: p[1] + dz * mid, rot: Math.atan2(dz, -dx), color: s.color, parent: b.id, tags: [s.type],
          box: { w: Math.hypot(dx, dz) * (s.t1 - s.t0), h: 3.4, d: 0.5 }, interactable: !!trade,
        });
      }
    }
  }

  private objects(): void {
    for (const o of this.map.objects) {
      const kind = kindOf(o.type);
      const sized = o.length ? { box: { w: o.length, h: kind.size[1], d: kind.size[2] } } : {};
      this.add({ type: o.type, x: o.x, z: o.z, rot: o.rot, name: nameOf(o), parent: this.beside(o.x, o.z), ...sized });
    }
  }

  private crossings(): void {
    const left = this.map.markings.filter((m) => m.type === 'zebra').map((m) => ({ m, mid: centroid(m.line) }));
    while (left.length) {
      const group = [left.pop()!];
      for (let i = 0; i < group.length; i++)
        for (let k = left.length - 1; k >= 0; k--)
          if (Math.hypot(left[k]!.mid[0] - group[i]!.mid[0], left[k]!.mid[1] - group[i]!.mid[1]) < STRIPE_GAP) group.push(...left.splice(k, 1));
      const points = group.flatMap((g) => g.m.line);
      const [x, z] = centroid(points);
      const [a, b] = group[0]!.m.line as [Vec, Vec];
      const rot = Math.atan2(b[0] - a[0], b[1] - a[1]);
      const across = points.map((p) => (p[0] - x) * Math.cos(rot) - (p[1] - z) * Math.sin(rot));
      const width = Math.max(...across) - Math.min(...across) + group[0]!.m.width;
      this.add({ type: 'crossing', x, z, rot, box: { w: width, h: 0.02, d: Math.hypot(b[0] - a[0], b[1] - a[1]) } });
    }
  }

  private lines(): void {
    for (const r of this.map.roads) {
      const [x, z] = halfway(r.line);
      this.add({ id: `road:${r.id}`, type: 'road', name: r.name, x, z, tags: [r.class], shape: { points: r.line, closed: false }, box: { ...bounds(r.line, 0) } });
    }
    for (const w of this.map.walls) {
      const [x, z] = halfway(w.line);
      this.add({ type: 'wall', x, z, tags: [w.class], shape: { points: w.line, closed: false }, box: { ...bounds(w.line, 2) } });
    }
  }

  private beside(x: number, z: number): string | null {
    let best: string | null = null;
    let near = PARENT_REACH;
    for (const b of this.ofType('building')) {
      const reach = Math.max(b.box.w, b.box.d) + PARENT_REACH;
      if (Math.abs(b.x - x) > reach || Math.abs(b.z - z) > reach) continue;
      const d = this.distance(b, x, z);
      if (d < near) [near, best] = [d, b.id];
    }
    return best;
  }
}

/** Both ends of a shopfront. */
export function front(e: Entity): [Vec, Vec] {
  const [dx, dz] = [(Math.cos(e.rot) * e.box.w) / 2, (-Math.sin(e.rot) * e.box.w) / 2];
  return [[e.x - dx, e.z - dz], [e.x + dx, e.z + dz]];
}

function nameOf(o: MapObject): string | null {
  if (o.station && o.ref) return `${o.station}站 ${o.ref} 號出口`;
  return o.name ?? null;
}

function bounds(ring: readonly Vec[], h: number): Entity['box'] {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return { w: Math.max(...xs) - Math.min(...xs), h, d: Math.max(...zs) - Math.min(...zs) };
}

function halfway(line: readonly Vec[]): Vec {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
  let left = total / 2;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len >= left && len > 0) return [a[0] + ((b[0] - a[0]) * left) / len, a[1] + ((b[1] - a[1]) * left) / len];
    left -= len;
  }
  return line[0]!;
}

export const areaOf = (e: Entity) => (e.shape?.closed ? Math.abs(ringArea(e.shape.points)) : e.box.w * e.box.d);
