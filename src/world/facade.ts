import type { Vec } from '../core/math';
import type { Building } from './MapPackage';

/** Floors count from 1 at street level. Bays and `at` count from the left, as seen from the street. */
export interface Band { from: number; to: number; window?: string; spacing?: number; wall?: string; glass?: string; frame?: string; spandrel?: string }

/** What one side of a building looks like. Everything is optional. */
export interface Side {
  window?: string;
  spacing?: number;
  wall?: string;
  glass?: string;
  frame?: string;
  /** Solid strip above and below the glass, where the window type has one. */
  spandrel?: string;
  /** Vertical ribs between bays. `rise` carries them above the roof edge. */
  pier?: { color?: string; width: number; depth: number; every: number; rise?: number };
  /** Horizontal ledge at every floor line. */
  beam?: { color?: string; height: number; depth: number };
  /** Window type of single bays. */
  columns?: Record<string, string>;
  bands?: Band[];
  ivy?: number;
  ivyColor?: string;
  planters?: number;
  braces?: { color: string; bays: number[]; from: number; to: number };
}

export interface Screen { edge: number; from: number; to: number; window: string }

export interface FacadeSpec extends Side {
  /** Also give windows to sides that face a neighbour closely, e.g. stacked volumes of one tower. */
  allSides?: boolean;
  crown?: { height: number; color?: string; overhang?: number };
  /** For raised volumes: pillars down to the ground, with walls only where a screen is listed. */
  colonnade?: { spacing: number; size: number; color: string; screens?: Screen[] };
  sides?: Record<string, Side>;
}

/** A single feature placed on one side of a building. Sizes in metres. */
export interface Part {
  kind: 'panel' | 'canopy' | 'tower' | 'blade';
  edge: number;
  at: number;
  y?: number;
  w?: number;
  h?: number;
  d?: number;
  color?: string;
  text?: string;
  ink?: string;
  vertical?: boolean;
  tile?: string;
  glass?: string;
  frame?: string;
  posts?: number;
  planted?: boolean;
  fold?: number;
  rise?: number;
}

export const POST_RADIUS = 0.2;
export const SCREEN_RADIUS = 0.15;

/** The spec of one side, or null when that side stays a plain wall. */
export function sideOf(b: Building, edge: number): Side | null {
  const { facade } = b.look;
  const own = facade.sides?.[edge];
  return b.facades[edge] === 'blind' && !facade.allSides && !own ? null : { ...facade, ...own };
}

export function onFloor(side: Side, floor: number): Side {
  return (side.bands ?? []).filter((r) => floor >= r.from && floor <= r.to).reduce((p, q) => ({ ...p, ...q }), side);
}

interface Line { a: Vec; d: Vec; n: Vec; len: number }

function line(ring: readonly Vec[], i: number): Line | null {
  const a = ring[i];
  if (!a) return null;
  const b = ring[(i + 1) % ring.length]!;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6;
  const d: Vec = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  return { a, d, n: [d[1], -d[0]], len };
}

const point = (l: Line, s: number, out: number): Vec => [l.a[0] + l.d[0] * s + l.n[0] * out, l.a[1] + l.d[1] * s + l.n[1] * out];

export const canopySize = (p: Part) => ({ w: p.w ?? 6, h: p.h ?? 0.5, d: p.d ?? 2.4, y: p.y ?? 3.2 });

/** Ground positions of canopy posts. Shared by the mesh and the collision so they always agree. */
export function canopyPosts(b: Building, p: Part): Vec[] {
  const l = line(b.ring, p.edge);
  if (!l || p.kind !== 'canopy' || !p.posts) return [];
  const { w, d } = canopySize(p);
  const mid = (1 - p.at) * l.len;
  return Array.from({ length: p.posts }, (_, k) =>
    point(l, mid + (p.posts === 1 ? 0 : k / (p.posts! - 1) - 0.5) * (w - 0.8), d - 0.35));
}

/** Pillars and walls below a raised volume. Shared by the mesh and the collision so they always agree. */
export function colonnadeOf(b: Building): { posts: Vec[]; screens: { a: Vec; b: Vec; window: string }[] } {
  const spec = b.look.facade.colonnade;
  const posts: Vec[] = [];
  const screens: { a: Vec; b: Vec; window: string }[] = [];
  if (!spec || !b.minHeight) return { posts, screens };
  const inset = spec.size / 2 + 0.05;
  b.ring.forEach((_, i) => {
    const l = line(b.ring, i)!;
    const count = Math.max(1, Math.round((l.len - 2 * inset) / spec.spacing));
    for (let k = 0; k <= count; k++) {
      const p = point(l, inset + ((l.len - 2 * inset) * k) / count, -inset);
      if (posts.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 1.6)) posts.push(p);
    }
  });
  for (const s of spec.screens ?? []) {
    const l = line(b.ring, s.edge);
    if (l) screens.push({ a: point(l, (1 - s.to) * l.len, -inset), b: point(l, (1 - s.from) * l.len, -inset), window: s.window });
  }
  return { posts, screens };
}
