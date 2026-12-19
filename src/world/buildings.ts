import { centroid, distanceToLine, insetRing, lerp, pointInRing, ringArea, type Vec } from '../core/math';
import { pick, seeded, type Rng } from '../core/rng';
import type { MeshBuilder, P3, Paint } from '../renderer/MeshBuilder';
import type { Tiles } from '../renderer/tiles';
import { arcadeColumns, edgeHasArcade } from './arcade';
import { canopyPosts, canopySize, colonnadeOf, onFloor, POST_RADIUS, SCREEN_RADIUS, sideOf, type Part, type Side } from './facade';
import type { Building, Storefront } from './MapPackage';

export interface BuildTarget {
  /** Walls, roofs and large parts. Always drawn, casts shadows. */
  base: MeshBuilder;
  /** Small parts that are dropped when zoomed out. */
  detail: MeshBuilder;
}

export interface StationSign { ref: string; station: string; stationEn: string }

interface Edge { i: number; a: Vec; b: Vec; d: Vec; n: Vec; len: number; rot: number }

function edges(ring: readonly Vec[]): Edge[] {
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6;
    const d: Vec = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const n: Vec = [d[1], -d[0]];
    return { i, a, b, d, n, len, rot: Math.atan2(n[0], n[1]) };
  });
}

/** Point `s` metres along the edge and `out` metres in front of it. */
const on = (e: Edge, s: number, out = 0): Vec => [e.a[0] + e.d[0] * s + e.n[0] * out, e.a[1] + e.d[1] * s + e.n[1] * out];

function shade(hex: string, k: number): string {
  const v = parseInt(hex.slice(1), 16);
  const part = (s: number) => Math.round(Math.min(255, Math.max(0, ((v >> s) & 255) * k)));
  return `#${((part(16) << 16) | (part(8) << 8) | part(0)).toString(16).padStart(6, '0')}`;
}

const AWNINGS = ['#c8604f', '#4f8a76', '#d9a14b', '#5a7fa3', '#b7795a'];
const CAGE = ['#dfe3e2', '#b9c4c2', '#8fa39b'];
const CLOTH = ['#f2e8d8', '#d97b6c', '#7fa3b8', '#f0c36d', '#a8c3a0'];

export function buildBuilding(b: Building, id: number, out: BuildTarget, tiles: Tiles, station?: StationSign): void {
  out.base.id = out.detail.id = id;
  out.base.frame();
  out.detail.frame();
  if (b.metro) metroEntrance(b, out, tiles, station);
  else new Maker(b, out, tiles).run();
  out.base.id = out.detail.id = 0;
}

class Maker {
  private rng: Rng;
  private groundHeight: number;
  private floorHeight: number;
  private plain: Paint['region'];
  /** Described by the map in detail, so the generic look of its style does not apply. */
  private styled: boolean;

  constructor(private b: Building, private out: BuildTarget, private tiles: Tiles) {
    this.rng = seeded(b.id);
    const span = b.height - b.minHeight;
    const single = b.floors <= 1 || b.minHeight > 0;
    this.groundHeight = single ? (b.minHeight > 0 ? 0 : span) : Math.min(4.3, Math.max(3.6, (span / b.floors) * 1.2));
    const upper = single ? (b.minHeight > 0 ? b.floors : 0) : b.floors - 1;
    this.floorHeight = upper ? (span - this.groundHeight) / upper : span;
    this.plain = tiles.window('plain', 0);
    this.styled = Object.keys(b.look.facade).length > 0;
  }

  run(): void {
    const { b } = this;
    const ring = edges(b.ring);
    if (this.groundHeight) this.groundFloor();
    const start = b.minHeight + this.groundHeight;
    if (b.height - start > 0.5) for (const e of ring) this.styled ? this.styledWall(e, start) : this.upperWall(e, start);
    if (b.look.features.includes('strings')) for (const e of ring) if (b.facades[e.i] !== 'blind') this.strings(e, start);
    this.roof(ring);
    if (b.look.facade.colonnade) this.colonnade();
    for (const p of b.look.parts) {
      const e = ring[p.edge];
      if (e) this.part(e, p);
    }
  }

  // ---- ground floor ----

  private groundFloor(): void {
    const { b, out, tiles } = this;
    const gh = this.groundHeight;
    const { wallColor } = b.look;
    const wallPaint: Paint = { region: this.plain, color: wallColor, ao: [0.68, 1] };
    const outer = edges(b.ring);
    for (const e of edges(b.ground ?? b.ring)) {
      if (e.len < 0.1) continue;
      const side = this.styled ? sideOf(b, e.i) : null;
      wallPaint.color = side ? onFloor(side, 1).wall ?? wallColor : wallColor;
      const shops = b.look.storefronts.filter((s) => s.edge === e.i);
      const arcade = edgeHasArcade(b, e.i);
      if (shops.length) {
        const top = Math.min(gh - (arcade ? 0.2 : 0.85), 3.4);
        let end = 0;
        for (const s of [...shops].sort((p, q) => p.t0 - q.t0)) {
          const [s0, s1] = [s.t0 * e.len, s.t1 * e.len];
          if (s0 > end + 0.05) out.base.wall(on(e, end), on(e, s0), 0, gh, wallPaint);
          out.base.wall(on(e, s0), on(e, s1), 0, top, {
            region: tiles.shop(s.type, Math.floor(this.rng() * 2)), color: s.type === 'lobby' ? wallColor : s.color, glow: s.type === 'shutter' ? 0 : 1, ao: [0.75, 1],
          });
          this.shopExtras(outer[e.i]!, s, arcade);
          end = s1;
        }
        if (end < e.len - 0.05) out.base.wall(on(e, end), e.b, 0, gh, wallPaint);
        out.base.wall(e.a, e.b, top, gh, { region: this.plain, color: wallPaint.color });
      } else if (side && e.len >= 1.5) {
        this.row(e, side, 1, 0, gh, !b.look.parts.some((p) => p.edge === e.i && p.kind === 'canopy'));
      } else if (b.facades[e.i] === 'blind' || e.len < 2) {
        out.base.wall(e.a, e.b, 0, gh, wallPaint);
      } else {
        const type = b.look.style === 'shed' ? 'back' : b.look.style === 'school' ? 'school' : b.look.style === 'office' || b.look.style === 'hotel' ? b.look.windowType : 'back';
        const bays = Math.max(1, Math.round(e.len / (b.look.windowSpacing * 1.15)));
        for (let k = 0; k < bays; k++)
          out.base.wall(on(e, (e.len * k) / bays), on(e, (e.len * (k + 1)) / bays), 0, gh, {
            region: k === bays >> 1 && e.len > 4 ? tiles.door : tiles.window(type, Math.floor(this.rng() * 3)),
            color: shade(wallColor, 0.96), glow: this.lit(0.4), ao: [0.68, 1],
          });
      }
    }
    if (!b.ground) return;

    // Arcade: beam on the outer line, returns on the sides, columns, ceiling.
    const beam: Paint = { region: this.plain, color: shade(wallColor, 1.04) };
    const low = gh - 0.75;
    const n = b.ring.length;
    for (const e of outer) {
      if (edgeHasArcade(b, e.i)) {
        out.base.wall(e.a, e.b, low, gh, beam);
        continue;
      }
      const g0 = b.ground[e.i]!;
      const g1 = b.ground[(e.i + 1) % n]!;
      if (Math.hypot(g0[0] - e.a[0], g0[1] - e.a[1]) > 0.5) out.base.wall(e.a, g0, low, gh, beam);
      if (Math.hypot(g1[0] - e.b[0], g1[1] - e.b[1]) > 0.5) out.base.wall(g1, e.b, low, gh, beam);
    }
    out.base.polygon(b.ring, gh - 0.02, { color: '#d8d0c4' }, true);
    const stone = pick(this.rng, ['#d9cfc0', '#c9bfb3', '#b98f76', '#cfc8bd']);
    const rot = outer.reduce((p, q) => (q.len > p.len ? q : p)).rot;
    for (const [x, z] of arcadeColumns(b)) {
      out.base.box(x, 0, z, 0.5, gh - 0.4, 0.5, { color: stone, ao: [0.7, 1] }, { rot });
      out.detail.box(x, 0, z, 0.58, 0.5, 0.58, { color: shade(stone, 0.75) }, { rot });
    }
  }

  private shopExtras(e: Edge, s: Storefront, arcade: boolean): void {
    const { out, tiles, b } = this;
    const gh = this.groundHeight;
    const width = (s.t1 - s.t0) * e.len;
    const mid = ((s.t0 + s.t1) / 2) * e.len;
    // A canopy over this stretch takes the place of shop signs and awnings.
    if (b.look.parts.some((p) => p.kind === 'canopy' && p.edge === e.i && Math.abs((1 - p.at) * e.len - mid) < (canopySize(p).w + width) / 2 - 0.5)) return;
    // One look per shop name and colour, so branches match and share their tile.
    const style = Math.floor(seeded(`${s.name}/${s.color}`)() * 4);
    if (s.type === 'lobby') {
      const [x, z] = on(e, mid, 0.55);
      if (!arcade) out.base.box(x, gh - 0.75, z, Math.min(width * 0.8, 4), 0.18, 1.2, { color: b.look.accentColor }, { rot: e.rot });
      return;
    }
    if (!s.name) return;
    const w = Math.min(width * 0.92, 5.4);
    const tall = Math.min(0.95, gh - 2.8);
    const [x, z] = on(e, mid, 0.12);
    out.base.box(x, gh - tall - 0.02, z, w, tall, 0.2, { color: shade(s.color, 0.7) }, { rot: e.rot, front: { region: tiles.signH(s.name, s.color, style), glow: 1 } });
    if (!arcade && this.rng() < 0.8) this.awning(e, mid, w, gh - tall - 0.1, 1.25, s.color, true);
    if (b.floors > 2 && width > 2.4 && this.rng() < 0.62) {
      // Projecting vertical sign, readable from both directions along the street.
      const [px, pz] = on(e, s.t0 * e.len + 0.35, 0.8);
      const h = Math.min(3, (b.height - gh) * 0.6);
      const y = gh + 0.35 + this.rng() * 0.5;
      const face: Paint = { region: tiles.signV(s.name, s.color, (style + 1) % 4), glow: 1 };
      out.base.box(px, y, pz, 0.98, h, 0.22, { color: shade(s.color, 0.75) }, { rot: e.rot + Math.PI / 2, front: face, back: face });
      for (const dy of [0.3, h - 0.4]) {
        const [qx, qz] = on(e, s.t0 * e.len + 0.35, 0.15);
        out.detail.box(qx, y + dy, qz, 0.08, 0.08, 0.5, { color: '#6c6f70' }, { rot: e.rot });
      }
    }
  }

  private awning(e: Edge, s: number, w: number, y: number, depth: number, color: string, stripes: boolean): void {
    const n = stripes ? Math.max(3, Math.round(w / 0.55)) : 1;
    for (let k = 0; k < n; k++) {
      const s0 = s - w / 2 + (w * k) / n;
      const s1 = s0 + w / n;
      const paint: Paint = { color: k % 2 ? '#fff6e6' : color };
      const [a0, b0, a1, b1] = [on(e, s0, 0.2), on(e, s1, 0.2), on(e, s0, depth), on(e, s1, depth)];
      const drop = y - depth * 0.42;
      this.out.detail.quad([b1[0], drop, b1[1]], [a1[0], drop, a1[1]], [a0[0], y, a0[1]], [b0[0], y, b0[1]], paint);
      this.out.detail.wall(a1, b1, drop - 0.22, drop, { color: shade(paint.color!, 0.92) });
    }
  }

  // ---- upper floors ----

  private lit(chance: number): number {
    return this.rng() < chance ? 0.55 + this.rng() * 0.6 : 0;
  }

  private upperWall(e: Edge, start: number): void {
    const { b, out, tiles, rng } = this;
    const { look } = b;
    if (e.len < 0.1) return;
    const facade = b.facades[e.i]!;
    if (facade === 'blind' || e.len < 1.5) {
      out.base.wall(e.a, e.b, start, b.height, { region: this.plain, color: shade(look.wallColor, facade === 'blind' ? 0.9 : 1), ao: [this.groundHeight ? 0.95 : 0.75, 1] });
      return;
    }
    const front = facade !== 'open';
    const homely = look.style === 'walkup' || look.style === 'tower';
    const floors = Math.max(1, Math.round((b.height - start) / this.floorHeight));
    const bays = Math.max(1, Math.round(e.len / look.windowSpacing));
    const w = e.len / bays;
    const type = front || !homely ? look.windowType : 'back';
    const columns = Array.from({ length: bays }, () => ({
      balcony: front && homely && w > 2 && rng() < look.balcony,
      accent: look.style === 'tower' && rng() < 0.3,
      variant: Math.floor(rng() * 4),
    }));
    const rail = pick(rng, [look.accentColor, shade(look.wallColor, 1.06), '#e9e2d4']);
    const cage = pick(rng, CAGE);
    for (let f = 0; f < floors; f++) {
      const y = start + f * this.floorHeight;
      for (let k = 0; k < bays; k++) {
        const c = columns[k]!;
        const tile = c.balcony ? 'door' : type;
        // Homes are altered over the years, so windows differ; offices repeat.
        const variant = homely ? Math.floor(rng() * 4) : (c.variant + f) % 3;
        const color = c.accent ? shade(look.accentColor, 1.15) : look.wallColor;
        out.base.wall(on(e, k * w), on(e, (k + 1) * w), y, y + this.floorHeight, {
          region: tiles.window(type === 'none' ? 'plain' : tile, variant), color, glow: this.lit(homely ? 0.5 : 0.34),
        });
        const s = (k + 0.5) * w;
        if (c.balcony) {
          const [x, z] = on(e, s, 0.5);
          out.base.box(x, y - 0.06, z, w * 0.94, 0.16, 1, { color: shade(look.wallColor, 0.92) }, { rot: e.rot, bottom: true });
          const [fx, fz] = on(e, s, 0.96);
          out.base.box(fx, y + 0.1, fz, w * 0.94, 0.85, 0.08, { color: rail, ao: [0.85, 1] }, { rot: e.rot });
          for (const side of [-1, 1]) {
            const [sx, sz] = on(e, s + side * w * 0.45, 0.5);
            out.base.box(sx, y + 0.1, sz, 0.08, 0.85, 1, { color: rail }, { rot: e.rot });
          }
          if (rng() < 0.45) this.plants(e, s, y + 0.95, w * 0.7, 0.96);
          else if (rng() < 0.4) this.laundry(e, s, y + 1.9, w * 0.7);
        } else if (front && homely && type !== 'none') {
          if (rng() < look.ironCage) this.cage(e, s, y + this.floorHeight * 0.2, w * 0.74, this.floorHeight * 0.62, cage);
          else if (look.style === 'walkup' && rng() < 0.35) this.awning(e, s, w * 0.78, y + this.floorHeight * 0.86, 0.75, pick(rng, AWNINGS), false);
        }
        if (rng() < look.acUnits * (front ? 0.55 : 0.7)) {
          const [x, z] = on(e, s + w * (c.balcony ? 0.32 : 0.28), 0.2);
          out.detail.box(x, y + (c.balcony ? 1.95 : 0.08), z, 0.85, 0.6, 0.38, { color: '#dedcd4' }, { rot: e.rot, front: { region: tiles.ac } });
        }
      }
      if (f && !homely) {
        const deep = look.style === 'school' ? 0.5 : 0.14;
        const [x, z] = on(e, e.len / 2, deep / 2);
        (look.style === 'school' ? out.base : out.detail).box(x, y - 0.12, z, e.len, 0.24, deep, { color: shade(look.wallColor, 1.07) }, { rot: e.rot });
      }
    }
    if (look.style === 'office' && look.windowType !== 'ribbon' && bays > 2 && floors > 3) {
      for (let k = 0; k <= bays; k += 2) {
        const [x, z] = on(e, Math.min(e.len - 0.2, Math.max(0.2, k * w)), 0.14);
        out.detail.box(x, start, z, 0.36, b.height - start, 0.28, { color: shade(look.wallColor, 1.05) }, { rot: e.rot });
      }
    }
    if (homely && rng() < 0.6) {
      const [x, z] = on(e, rng() < 0.5 ? 0.25 : e.len - 0.25, 0.08);
      out.detail.box(x, 0.2, z, 0.12, b.height - 0.4, 0.12, { color: shade(look.wallColor, 0.8) }, { rot: e.rot });
    }
  }

  // ---- walls described by the map ----

  /** One floor of one side. */
  private row(e: Edge, side: Side, floor: number, y0: number, y1: number, door = false): void {
    const { b, out, tiles } = this;
    const s = onFloor(side, floor);
    const bays = Math.max(1, Math.round(e.len / (s.spacing ?? b.look.windowSpacing)));
    const w = e.len / bays;
    const color = s.wall ?? b.look.wallColor;
    const style = { glass: s.glass, frame: s.frame, spandrel: s.spandrel };
    for (let k = 0; k < bays; k++) {
      const type = side.columns?.[bays - k] ?? s.window ?? b.look.windowType;
      out.base.wall(on(e, k * w), on(e, (k + 1) * w), y0, y1, {
        region: door && k === bays >> 1 && e.len > 4 ? tiles.door : type === 'none' ? this.plain : tiles.window(type, (k * 7 + floor) % 3, style),
        color, glow: this.lit(0.34), ao: y0 ? undefined : [0.68, 1],
      });
      if (floor > 1 && this.rng() < b.look.acUnits * 0.55) {
        const [x, z] = on(e, (k + 0.78) * w, 0.2);
        out.detail.box(x, y0 + 0.08, z, 0.85, 0.6, 0.38, { color: '#dedcd4' }, { rot: e.rot, front: { region: tiles.ac } });
      }
    }
  }

  private styledWall(e: Edge, start: number): void {
    const { b, out, tiles, rng } = this;
    const { look } = b;
    if (e.len < 0.1) return;
    const side = sideOf(b, e.i);
    if (!side || e.len < 1.5) {
      out.base.wall(e.a, e.b, start, b.height, { region: this.plain, color: shade(side?.wall ?? look.facade.wall ?? look.wallColor, side ? 1 : 0.94), ao: [this.groundHeight ? 0.95 : 0.75, 1] });
      return;
    }
    const floors = Math.max(1, Math.round((b.height - start) / this.floorHeight));
    const first = this.groundHeight ? 2 : 1;
    const wall = side.wall ?? look.wallColor;
    const bays = Math.max(1, Math.round(e.len / (side.spacing ?? look.windowSpacing)));
    const w = e.len / bays;
    const { pier, beam, braces } = side;
    for (let f = 0; f < floors; f++) {
      const y = start + f * this.floorHeight;
      this.row(e, side, first + f, y, y + this.floorHeight);
      if (beam) {
        const [x, z] = on(e, e.len / 2, beam.depth / 2);
        (beam.depth > 0.3 ? out.base : out.detail).box(x, y - beam.height / 2, z, e.len, beam.height, beam.depth, { color: beam.color ?? shade(wall, 1.06) }, { rot: e.rot, bottom: true });
      }
      for (let k = 0; side.planters && k < bays; k++) {
        if (rng() >= side.planters) continue;
        const s = (k + 0.5) * w;
        const ledge = beam?.depth ?? 0.4;
        const top = y + (beam ? beam.height / 2 : 0);
        const [x, z] = on(e, s, ledge - 0.2);
        out.detail.box(x, top, z, w * 0.8, 0.3, 0.36, { color: '#8a6a52' }, { rot: e.rot, top: { color: '#6f8f52' } });
        this.plants(e, s, top + 0.25, w * 0.7, ledge - 0.2);
      }
    }
    if (pier) {
      const paint: Paint = { color: pier.color ?? shade(wall, 1.05) };
      const solid = !edgeHasArcade(b, e.i) && !look.storefronts.some((s) => s.edge === e.i) && !b.minHeight;
      for (let k = 0; k <= bays; k += pier.every) {
        const s = Math.min(e.len - pier.width / 2, Math.max(pier.width / 2, k * w));
        const [x, z] = on(e, s, pier.depth / 2);
        (pier.depth > 0.3 ? out.base : out.detail).box(x, start, z, pier.width, b.height - start + (pier.rise ?? 0), pier.depth, paint, { rot: e.rot, bottom: true });
        if (!solid) continue;
        // Kept shallow at street level, where people walk along the wall.
        const deep = Math.min(0.3, pier.depth);
        const [gx, gz] = on(e, s, deep / 2);
        out.base.box(gx, 0, gz, pier.width, start, deep, { ...paint, ao: [0.7, 1] }, { rot: e.rot });
      }
    }
    if (braces)
      for (const bay of braces.bays) {
        if (bay > bays) continue;
        const [s0, s1] = [(bays - bay) * w + 0.3, (bays - bay + 1) * w - 0.3];
        for (let f = braces.from; f <= braces.to && f < first + floors; f++) {
          const y = start + (f - first) * this.floorHeight;
          const [p, q] = f % 2 ? [s0, s1] : [s1, s0];
          const [from, to] = [on(e, p, 0.3), on(e, q, 0.3)];
          out.base.bar([from[0], y, from[1]], [to[0], y + this.floorHeight, to[1]], 0.14, { color: braces.color }, 5);
        }
      }
    for (let k = 0; side.ivy && k < bays; k++) {
      if (rng() >= side.ivy) continue;
      const top = this.floorHeight * (1 + Math.floor(rng() * (floors + 1)));
      const color = shade(side.ivyColor ?? '#6f9a4c', 0.88 + rng() * 0.24);
      const steps = Math.max(1, Math.round(top / 3.6));
      for (let i = 0; i < steps; i++) {
        const from = i ? (top * i) / steps - 0.8 : 0;
        out.base.wall(on(e, k * w - 0.2, 0.1 + i * 0.01), on(e, (k + 1) * w + 0.2, 0.1 + i * 0.01), Math.max(0, from), (top * (i + 1)) / steps, { region: tiles.ivy, color });
      }
    }
  }

  private colonnade(): void {
    const { b, out, tiles } = this;
    const spec = b.look.facade.colonnade!;
    const { posts, screens } = colonnadeOf(b);
    const rot = edges(b.ring).reduce((p, q) => (q.len > p.len ? q : p)).rot;
    out.base.polygon(b.ring, 0.03, { color: '#cfc9bd' });
    out.base.polygon(b.ring, b.minHeight, { color: shade(spec.color, 0.9) }, true);
    for (const [x, z] of posts) {
      out.base.box(x, 0, z, spec.size, b.minHeight, spec.size, { color: spec.color, ao: [0.75, 1] }, { rot });
      out.detail.box(x, 0, z, spec.size + 0.08, 0.35, spec.size + 0.08, { color: '#4a4744' }, { rot });
    }
    for (const s of screens) {
      const [e] = edges([s.a, s.b, s.a]);
      const bays = Math.max(1, Math.round(e!.len / b.look.windowSpacing));
      for (let k = 0; k < bays; k++) {
        const [p, q] = [(e!.len * k) / bays, (e!.len * (k + 1)) / bays];
        const paint: Paint = { region: tiles.window(s.window, k % 3, { glass: b.look.facade.glass, frame: b.look.facade.frame, spandrel: b.look.facade.spandrel }), color: spec.color, glow: this.lit(0.5), ao: [0.75, 1] };
        out.base.wall(on(e!, p, SCREEN_RADIUS), on(e!, q, SCREEN_RADIUS), 0, b.minHeight, paint);
        out.base.wall(on(e!, q, -SCREEN_RADIUS), on(e!, p, -SCREEN_RADIUS), 0, b.minHeight, paint);
      }
      for (const t of [0, e!.len]) {
        const [x, z] = on(e!, t);
        out.base.box(x, 0, z, 0.36, b.minHeight, 0.36, { color: spec.color, ao: [0.75, 1] }, { rot: e!.rot });
      }
    }
  }

  // ---- single features ----

  private part(e: Edge, p: Part): void {
    const { out, tiles, b } = this;
    const s = (1 - p.at) * e.len;
    const color = p.color ?? b.look.wallColor;
    const tile = (type: string, variant = 0) => tiles.window(type, variant, { glass: p.glass, frame: p.frame, spandrel: color });
    /** Lettering that fits a w × h field centred on `along`. */
    const letters = (along: number, off: number, y: number, w: number, h: number, vertical = false) => {
      if (!p.text) return;
      const n = [...p.text].length;
      const size = Math.min((vertical ? h : w) / n, vertical ? w : h);
      const [tw, th] = vertical ? [size, size * n] : [size * n, size];
      out.base.wall(on(e, along - tw / 2, off), on(e, along + tw / 2, off), y + (h - th) / 2, y + (h + th) / 2, { region: tiles.letters(p.text, p.ink ?? '#fffaf0', vertical), glow: 1 });
    };
    if (p.kind === 'panel') {
      const { y = 0, w = 2, h = 2, d = 0.16 } = p;
      const [x, z] = on(e, s, d / 2);
      const front: Paint = p.tile ? { region: tile(p.tile), color, glow: 0.8 } : { color };
      if (p.color || p.tile) out.base.box(x, y, z, w, h, d, { color }, { rot: e.rot, front, bottom: true });
      letters(s, d + 0.04, y, w * 0.9, h * 0.92, p.vertical);
    } else if (p.kind === 'blade') {
      const { y = this.groundHeight + 0.4, w = 1, h = 4, d = 0.3 } = p;
      const [x, z] = on(e, s, 0.25 + w / 2);
      const region = p.text ? tiles.letters(p.text, p.ink ?? '#fffaf0', true) : undefined;
      out.base.box(x, y, z, d, h, w, { color }, { rot: e.rot, bottom: true });
      const n = [...(p.text ?? '')].length || 1;
      const size = Math.min(w * 0.86, (h * 0.94) / n);
      const face: Paint = { region, glow: 1 };
      // Lettering on both faces, so it reads from either way along the street.
      if (region) {
        const [mid, half] = [y + h / 2, (size * n) / 2];
        const at = (off: number, yy: number, t: number): P3 => { const [px, pz] = on(e, s + t, off); return [px, yy, pz]; };
        const [o0, o1, t] = [0.25 + w / 2 - size / 2, 0.25 + w / 2 + size / 2, d / 2 + 0.03];
        out.base.quad(at(o1, mid - half, -t), at(o0, mid - half, -t), at(o0, mid + half, -t), at(o1, mid + half, -t), face);
        out.base.quad(at(o0, mid - half, t), at(o1, mid - half, t), at(o1, mid + half, t), at(o0, mid + half, t), face);
      }
    } else if (p.kind === 'tower') {
      const { w = 4, d = 0.3, rise = 2 } = p;
      const deep = d + 3.2;
      const top = b.height + rise;
      const [x, z] = on(e, s, d - deep / 2);
      out.base.box(x, 0, z, w, top, deep, { region: this.plain, color, ao: [0.75, 1] }, { rot: e.rot, top: { color: shade(color, 1.06) } });
      const lines = [0];
      for (let y = this.groundHeight; y < top - 1.2; y += this.floorHeight) lines.push(y);
      lines.push(top);
      const bays = Math.max(1, Math.round(w / 3));
      for (let i = 1; i < lines.length; i++)
        for (let k = 0; k < bays; k++)
          out.base.wall(on(e, s - w / 2 + (w * k) / bays, d + 0.02), on(e, s - w / 2 + (w * (k + 1)) / bays, d + 0.02), lines[i - 1]!, lines[i]!, { region: tile(p.tile ?? 'blocks', i % 3), color, glow: this.lit(0.6) });
      letters(s, d + 0.06, top - 1.5, w * 0.9, 1.2);
    } else this.canopy(e, p, s, color, letters);
  }

  private canopy(e: Edge, p: Part, s: number, color: string, letters: (along: number, off: number, y: number, w: number, h: number) => void): void {
    const { out, tiles, b } = this;
    const { w, h, d, y } = canopySize(p);
    const rise = p.rise ?? 0;
    const steps = p.fold ? p.fold * 2 : rise ? 10 : 1;
    const lift = (i: number) => (p.fold ? (i % 2) * rise : rise * Math.sin((Math.PI * i) / steps));
    const at = (along: number, off: number, yy: number): P3 => { const [x, z] = on(e, along, off); return [x, yy, z]; };
    const paint: Paint = { color };
    const top: Paint = { color: p.planted ? '#7ba05b' : shade(color, 1.07) };
    const under: Paint = { color: shade(color, 0.72) };
    for (let i = 0; i < steps; i++) {
      const [s0, s1] = [s - w / 2 + (w * i) / steps, s - w / 2 + (w * (i + 1)) / steps];
      const [y0, y1] = [y + lift(i), y + lift(i + 1)];
      out.base.quad(at(s1, d, y1), at(s0, d, y0), at(s0, d, y0 + h), at(s1, d, y1 + h), paint);
      out.base.quad(at(s1, d, y1 + h), at(s0, d, y0 + h), at(s0, 0, y0 + h), at(s1, 0, y1 + h), top);
      out.base.quad(at(s1, 0, y1), at(s0, 0, y0), at(s0, d, y0), at(s1, d, y1), under);
    }
    const [l, r] = [s - w / 2, s + w / 2];
    out.base.quad(at(l, d, y), at(l, 0, y), at(l, 0, y + h), at(l, d, y + h), paint);
    out.base.quad(at(r, 0, y), at(r, d, y), at(r, d, y + h), at(r, 0, y + h), paint);
    for (const [x, z] of canopyPosts(b, p)) {
      out.base.box(x, 0, z, POST_RADIUS * 2, y + rise * (p.fold ? 0 : 0.3), POST_RADIUS * 2, { color: shade(color, 0.94), ao: [0.7, 1] }, { rot: e.rot });
      out.detail.box(x, 0, z, POST_RADIUS * 2.5, 0.3, POST_RADIUS * 2.5, { color: shade(color, 0.7) }, { rot: e.rot });
    }
    letters(s, d + 0.05, y + (p.fold ? 0 : rise * 0.85) + h * 0.08, w * (rise && !p.fold ? 0.55 : 0.8), h * 0.84);
    for (let k = 0; p.planted && k < w; k++) this.plants(e, s - w / 2 + k + 0.5, y + h, 0.8, d * 0.6);
    if (edgeHasArcade(b, e.i)) return;
    const doors = Math.min(w * 0.7, 5);
    out.base.wall(on(e, s - doors / 2, 0.05), on(e, s + doors / 2, 0.05), 0, Math.min(y - 0.1, 3), { region: tiles.window('entrance', 0, { glass: p.glass, frame: p.frame ?? '#565c5e' }), glow: 1 });
  }

  private cage(e: Edge, s: number, y: number, w: number, h: number, color: string): void {
    const { detail } = this.out;
    const paint: Paint = { region: this.tiles.cage, color };
    const d = 0.42;
    const p = (along: number, out: number, yy: number): P3 => {
      const [x, z] = on(e, along, out);
      return [x, yy, z];
    };
    const [l, r] = [s - w / 2, s + w / 2];
    detail.quad(p(r, d, y), p(l, d, y), p(l, d, y + h), p(r, d, y + h), paint);
    detail.quad(p(l, d, y), p(l, 0, y), p(l, 0, y + h), p(l, d, y + h), paint);
    detail.quad(p(r, 0, y), p(r, d, y), p(r, d, y + h), p(r, 0, y + h), paint);
    detail.quad(p(r, d + 0.06, y + h), p(l, d + 0.06, y + h), p(l, 0, y + h + 0.14), p(r, 0, y + h + 0.14), { region: this.tiles.corrugated, color: '#cfd8d2' });
    if (this.rng() < 0.5) this.plants(e, s, y + 0.02, w * 0.8, 0.24);
  }

  private plants(e: Edge, s: number, y: number, w: number, out: number): void {
    const n = 1 + Math.floor(this.rng() * 3);
    for (let i = 0; i < n; i++) {
      const [x, z] = on(e, s + (this.rng() - 0.5) * w, out);
      const r = 0.18 + this.rng() * 0.14;
      this.out.detail.blob(x, y + r * 0.8, z, r, r, r, { region: this.tiles.leaves, color: pick(this.rng, ['#7fae5e', '#5f9657', '#93b86a']) }, 0);
    }
  }

  private laundry(e: Edge, s: number, y: number, w: number): void {
    const n = Math.max(2, Math.floor(w / 0.5));
    for (let i = 0; i < n; i++) {
      const [x, z] = on(e, s + (i / (n - 1) - 0.5) * w, 0.72);
      this.out.detail.box(x, y - 0.7, z, 0.36, 0.6 + this.rng() * 0.15, 0.04, { color: pick(this.rng, CLOTH) }, { rot: e.rot });
    }
  }

  private strings(e: Edge, start: number): void {
    const { b, out } = this;
    if (e.len < 4) return;
    const n = Math.floor(e.len / 0.75);
    for (let k = 1; k < n; k++) {
      // Gaps widen and narrow like the strings of an instrument.
      const t = k / n + Math.sin((k / n) * Math.PI * 4) * 0.02;
      const [x, z] = on(e, t * e.len, 0.45);
      out.base.box(x, start - 0.5, z, 0.09, b.height - start + 1.8, 0.22, { color: '#efe3c4' }, { rot: e.rot });
    }
    for (const y of [start - 0.4, lerp(start, b.height, 0.5), b.height + 0.9]) {
      const [x, z] = on(e, e.len / 2, 0.3);
      out.base.box(x, y, z, e.len, 0.16, 0.6, { color: '#d8c9a6' }, { rot: e.rot });
    }
  }

  // ---- roof ----

  private roof(ring: Edge[]): void {
    const { b, out, tiles } = this;
    const { look } = b;
    const h = b.height;
    if ((look.roofShape === 'gabled' || look.roofShape === 'round') && b.ring.length === 4) {
      out.base.polygon(b.ring, h, { color: look.roofColor });
      vault(out.base, b.ring, h, look.roofShape === 'round' ? 2.4 : 1.8, look.roofShape === 'round' ? 8 : 2, { region: tiles.corrugated, color: look.roofColor }, { color: look.wallColor });
      return;
    }
    const { crown } = look.facade;
    const rail = crown?.height ?? (b.floors > 1 ? 0.95 : 0.35);
    const edge = crown?.color ?? look.wallColor;
    const inner = insetRing(b.ring, 0.2);
    const cap: Paint = { color: shade(edge, 1.08) };
    for (const e of ring) {
      const p = inner[e.i]!;
      const q = inner[(e.i + 1) % inner.length]!;
      out.base.wall(e.a, e.b, h, h + rail, { region: this.plain, color: shade(edge, 1.03) });
      out.base.wall(q, p, h, h + rail, { color: shade(edge, 0.95), ao: [0.65, 1] });
      out.base.quad([e.b[0], h + rail, e.b[1]], [e.a[0], h + rail, e.a[1]], [p[0], h + rail, p[1]], [q[0], h + rail, q[1]], cap);
    }
    if (crown?.overhang) {
      // Eave: a thick slab that reaches out beyond the walls.
      const eave = insetRing(b.ring, -crown.overhang);
      const low = h + rail - Math.min(0.5, rail);
      eave.forEach((p, i) => {
        const j = (i + 1) % eave.length;
        const [q, a, c] = [eave[j]!, b.ring[i]!, b.ring[j]!];
        out.base.wall(p, q, low, h + rail, { color: edge });
        out.base.quad([q[0], h + rail, q[1]], [p[0], h + rail, p[1]], [a[0], h + rail, a[1]], [c[0], h + rail, c[1]], cap);
        out.base.quad([c[0], low, c[1]], [a[0], low, a[1]], [p[0], low, p[1]], [q[0], low, q[1]], { color: shade(edge, 0.7) });
      });
    }
    // A darker rim grounds the parapet; skipped where the roof is too narrow to inset.
    const rim = insetRing(b.ring, 1.3);
    const roomy = ringArea(rim) > 0.3 * ringArea(b.ring) && rim.every((p) => pointInRing(p[0], p[1], b.ring));
    out.base.polygon(roomy ? rim : inner, h, { color: look.roofColor });
    if (roomy)
      for (let i = 0; i < rim.length; i++) {
        const j = (i + 1) % rim.length;
        const [o0, o1, r0, r1] = [inner[i]!, inner[j]!, rim[i]!, rim[j]!];
        out.base.quad([o1[0], h, o1[1]], [o0[0], h, o0[1]], [r0[0], h, r0[1]], [r1[0], h, r1[1]], { color: look.roofColor, ao: [0.7, 1] });
      }
    this.roofItems(ring, h);
  }

  private roofItems(ring: Edge[], h: number): void {
    const { b, out, tiles, rng } = this;
    const rot = ring.reduce((p, q) => (q.len > p.len ? q : p)).rot;
    const [cos, sin] = [Math.cos(rot), Math.sin(rot)];
    const [cx, cz] = centroid(b.ring);
    const reach = Math.max(...b.ring.map((p) => Math.hypot(p[0] - cx, p[1] - cz)));
    const taken: [number, number, number][] = [];
    /** Finds room for a w × d footprint aligned with the building. */
    const spot = (w: number, d: number): Vec | null => {
      const r = Math.hypot(w, d) / 2;
      for (let attempt = 0; attempt < 40; attempt++) {
        const x = cx + (rng() * 2 - 1) * reach;
        const z = cz + (rng() * 2 - 1) * reach;
        if (taken.some((t) => Math.hypot(t[0] - x, t[1] - z) < t[2] + r)) continue;
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].map(([i, j]): Vec => {
          const [px, pz] = [(i! * w) / 2, (j! * d) / 2];
          return [x + px * cos + pz * sin, z - px * sin + pz * cos];
        });
        if (!corners.every((p) => pointInRing(p[0], p[1], b.ring) && distanceToLine(p[0], p[1], b.ring, true) > 0.5)) continue;
        taken.push([x, z, r]);
        return [x, z];
      }
      return null;
    };
    const { look } = b;
    const items = look.rooftop;
    if (items.includes('garden'))
      for (let i = 0; i < Math.min(9, 2 + ringArea(b.ring) / 90); i++) {
        const [w, d] = [2.5 + rng() * 3, 1.6 + rng() * 1.4];
        const at = spot(w, d);
        if (!at) continue;
        out.base.box(at[0], h, at[1], w, 0.45, d, { color: '#b58d6d' }, { rot, top: { color: '#7ba05b' } });
        for (let k = 0; k < 5; k++) {
          const [px, pz] = [(rng() - 0.5) * w * 0.8, (rng() - 0.5) * d * 0.6];
          const r = 0.35 + rng() * 0.45;
          out.detail.blob(at[0] + px * cos + pz * sin, h + 0.4 + r * 0.6, at[1] - px * sin + pz * cos, r, r, r, { region: tiles.leaves, color: pick(rng, ['#7fb05f', '#5c9a5b', '#98bb68']), ao: [0.6, 1] });
        }
      }
    if (items.includes('addition')) {
      // Corrugated rooftop room, the signature of older walk-ups.
      const longest = Math.max(...ring.map((e) => e.len));
      for (const k of [0.62, 0.45, 0.3]) {
        const at = spot(longest * k, Math.min(longest * k * 0.7, 6));
        if (!at) continue;
        const [w, d] = [longest * k, Math.min(longest * k * 0.7, 6)];
        const tone = pick(rng, ['#7d9c8f', '#b9654f', '#7f9db5', '#c7c4ba']);
        out.base.box(at[0], h, at[1], w * 0.94, 2.5, d * 0.94, { region: tiles.window('slide', 1), color: shade(look.wallColor, 0.97), ao: [0.7, 1], glow: 0.7 }, { rot, sides: { region: tiles.corrugated, color: '#d8d8d0', ao: [0.7, 1] } });
        out.base.box(at[0], h + 2.5, at[1], w, 0.16, d, { color: shade(tone, 0.85) }, { rot, top: { region: tiles.corrugated, color: tone } });
        break;
      }
    }
    if (items.includes('stairhouse')) {
      const at = spot(3.4, 3.8);
      if (at) {
        out.base.box(at[0], h, at[1], 3.2, 2.7, 3.6, { region: this.plain, color: look.wallColor, ao: [0.7, 1] }, { rot, front: { region: tiles.door, color: look.wallColor, ao: [0.7, 1] } });
        out.base.box(at[0], h + 2.7, at[1], 3.6, 0.2, 4, { color: shade(look.wallColor, 1.06) }, { rot });
      }
    }
    if (items.includes('watertank'))
      for (let i = 0; i < 1 + Math.floor(rng() * 2.4); i++) {
        const at = spot(2, 2);
        if (!at) continue;
        for (const [px, pz] of [[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]] as const) out.detail.box(at[0] + px, h, at[1] + pz, 0.1, 1, 0.1, { color: '#7b8284' });
        out.base.cylinder(at[0], h + 1, at[1], 0.78, 0.78, 1.5, { region: tiles.steel, ao: [0.85, 1] }, 12);
        out.base.cylinder(at[0], h + 2.5, at[1], 0.78, 0.2, 0.28, { color: '#dfe6e8' }, 12);
      }
    if (items.includes('machinery'))
      for (let i = 0; i < Math.min(7, 2 + ringArea(b.ring) / 130); i++) {
        const [w, d] = [1.8 + rng() * 1.8, 1.5 + rng()];
        const at = spot(w + 0.4, d + 0.4);
        if (!at) continue;
        const side: Paint = { region: tiles.machine, ao: [0.75, 1] };
        out.base.box(at[0], h + 0.2, at[1], w, 1.3 + rng() * 0.9, d, side, { rot, top: { color: '#c6cac6' } });
      }
    if (look.style === 'walkup' && rng() < 0.5) {
      const at = spot(3, 1.4);
      if (at)
        for (let i = 0; i < 4; i++) {
          const k = (i - 1.5) * 0.65;
          out.detail.box(at[0] + k * cos, h + 0.75, at[1] - k * sin, 0.5, 0.75, 0.04, { color: pick(rng, CLOTH) }, { rot });
        }
    }
    const patches = Math.min(4, Math.floor(ringArea(b.ring) / 70));
    for (let i = 0; i < patches; i++) {
      const at = spot(2 + rng() * 2, 1.5 + rng());
      if (at) out.detail.box(at[0], h, at[1], 2, 0.02, 1.5, { color: shade(look.roofColor, rng() < 0.5 ? 0.9 : 1.08) }, { rot });
    }
  }
}

/** Curved or pitched roof over a four-sided plan, arching across its shorter side. */
function vault(out: MeshBuilder, ring: readonly Vec[], y: number, rise: number, steps: number, paint: Paint, ends: Paint): void {
  const len = (i: number) => Math.hypot(ring[(i + 1) % 4]![0] - ring[i]![0], ring[(i + 1) % 4]![1] - ring[i]![1]);
  const k = len(0) >= len(1) ? 0 : 1;
  // Long sides: p0→p1 and p3→p2.
  const [p0, p1, p2, p3] = [0, 1, 2, 3].map((i) => ring[(i + k) % 4]!) as [Vec, Vec, Vec, Vec];
  const at = (a: Vec, b: Vec, t: number): P3 => [lerp(a[0], b[0], t), y + rise * (steps === 2 ? 1 - Math.abs(2 * t - 1) : Math.sin(t * Math.PI)), lerp(a[1], b[1], t)];
  for (let i = 0; i < steps; i++) {
    const [t0, t1] = [i / steps, (i + 1) / steps];
    out.quad(at(p1, p2, t0), at(p0, p3, t0), at(p0, p3, t1), at(p1, p2, t1), paint);
    const flat = (p: P3): P3 => [p[0], y, p[2]];
    const [a, b] = [at(p1, p2, t0), at(p1, p2, t1)];
    out.quad(flat(b), flat(a), a, b, ends);
    const [c, d] = [at(p0, p3, t0), at(p0, p3, t1)];
    out.quad(flat(c), flat(d), d, c, ends);
  }
}

function metroEntrance(b: Building, out: BuildTarget, tiles: Tiles, station?: StationSign): void {
  const ring = edges(b.ring);
  const door = b.entrance
    ? ring.reduce((p, q) => (distanceToLine(b.entrance![0], b.entrance![1], [q.a, q.b]) < distanceToLine(b.entrance![0], b.entrance![1], [p.a, p.b]) ? q : p))
    : ring[0]!;
  const top = 2.9;
  const granite: Paint = { color: '#b9b2a8', ao: [0.7, 1] };
  out.base.polygon(b.ring, 0.03, { color: '#8e8880' });
  for (const e of ring) {
    if (e !== door) {
      const [x, z] = on(e, e.len / 2, -0.15);
      out.base.box(x, 0, z, e.len, 0.95, 0.3, granite, { rot: e.rot, top: { color: '#d3ccc1' } });
      const n = Math.max(1, Math.round(e.len / 2.2));
      for (let i = 0; i < n; i++) out.base.wall(on(e, (e.len * i) / n, -0.1), on(e, (e.len * (i + 1)) / n, -0.1), 0.95, top, { region: tiles.glass, glow: 0.5 });
    }
    const [x, z] = on(e, 0.15, -0.15);
    out.base.box(x, 0, z, 0.24, top, 0.24, { color: '#e8e8e2' }, { rot: e.rot });
  }
  // Stairs going down, drawn as darkening strips.
  const inward: Vec = [-door.n[0], -door.n[1]];
  const depth = ring[(door.i + 1) % ring.length]!.len;
  for (let i = 0; i < 12; i++) {
    const d0 = 1 + i * 0.42;
    if (d0 > depth - 1) break;
    const at = (s: number, d: number): Vec => [door.a[0] + door.d[0] * s + inward[0] * d, door.a[1] + door.d[1] * s + inward[1] * d];
    out.base.polygon([at(0.5, d0), at(door.len - 0.5, d0), at(door.len - 0.5, d0 + 0.4), at(0.5, d0 + 0.4)], 0.05, { color: shade('#cfc8bb', 1 - i * 0.075) });
  }
  const roof = insetRing(b.ring, -0.45);
  out.base.polygon(roof, top, { color: '#dfe3df' }, true);
  vault(out.base, roof, top + 0.16, 1.05, 8, { region: tiles.glass, glow: 0.35 }, { color: '#eef0ec' });
  for (const e of edges(roof)) out.base.wall(e.a, e.b, top, top + 0.18, { color: '#f4f4ee' });
  if (!station) return;
  const sign = tiles.plate(`exit/${station.station}/${station.ref}`, 320, 72, '#2f5f9e', [
    { text: station.station, x: 92, y: 28, size: 34, align: 'left' },
    { text: station.stationEn, x: 92, y: 56, size: 16, align: 'left', color: '#dbe8f7' },
    { text: station.ref, x: 44, y: 38, size: 50, color: '#3b3226' },
  ], 0.8, (g) => {
    g.fillStyle = '#ffd25e';
    g.fillRect(10, 8, 68, 56);
  });
  for (const e of [door, ...ring.filter((r) => r !== door && r.len > 8)]) {
    const [x, z] = on(e, e === door ? e.len / 2 : Math.min(e.len - 2.6, Math.max(2.6, distanceAlong(e, door) < e.len / 2 ? 2.8 : e.len - 2.8)), 0.5);
    out.base.box(x, top - 0.1, z, Math.min(e.len * 0.95, 4.6), 1.02, 0.16, { color: '#274f85' }, { rot: e.rot, front: { region: sign, glow: 1 } });
  }
}

function distanceAlong(e: Edge, door: Edge): number {
  const mid = on(door, door.len / 2);
  return (mid[0] - e.a[0]) * e.d[0] + (mid[1] - e.a[1]) * e.d[1];
}
