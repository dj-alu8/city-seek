import { BufferAttribute, BufferGeometry, CylinderGeometry, IcosahedronGeometry, Matrix4, ShapeUtils, SphereGeometry, Vector2, Vector3 } from 'three';
import type { Vec } from '../core/math';
import type { Region } from './Atlas';
import { linear } from './materials';

export type P3 = [number, number, number];

export interface Paint {
  region?: Region;
  color?: string;
  /** Night light strength; meaning depends on the tile's mask. */
  glow?: number;
  /** Ambient occlusion at the bottom and top of the face. */
  ao?: [number, number];
  /** 1 = take the per-instance colour. */
  instance?: number;
}

const shapes = new Map<string, BufferGeometry>();
function shape(key: string, make: () => BufferGeometry): BufferGeometry {
  let s = shapes.get(key);
  if (!s) shapes.set(key, (s = make()));
  return s;
}

/** Vertex data in the compact form the GPU reads: 40 bytes each. `normal` is padded to four bytes; `tint` ends with the instance share. */
interface Vertices { position: Float32Array; normal: Int8Array; uv: Uint16Array; tint: Uint16Array; info: Float32Array }

function reserve(count: number, old?: Vertices): Vertices {
  const v = {
    position: new Float32Array(count * 3), normal: new Int8Array(count * 4), uv: new Uint16Array(count * 2),
    tint: new Uint16Array(count * 4), info: new Float32Array(count * 3),
  };
  if (old) for (const key of Object.keys(v) as (keyof Vertices)[]) v[key].set(old[key]);
  return v;
}

/** Collects faces for one draw call. Positions pass through a local frame, so props can be built at their own origin. */
export class MeshBuilder {
  /** Building id written into every vertex; 0 = not a building. */
  id = 0;
  private count = 0;
  private data = reserve(256);
  private index = new Uint32Array(512);
  private indices = 0;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private cos = 1;
  private sin = 0;

  private readonly white: Region;

  /** Plain surfaces all read the centre of the white tile: one point cannot blend with neighbouring tiles at any distance. */
  constructor([u0, v0, u1, v1]: Region) {
    const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
    this.white = [u, v, u, v];
  }

  frame(x = 0, y = 0, z = 0, rot = 0): this {
    [this.ox, this.oy, this.oz] = [x, y, z];
    this.cos = Math.cos(rot);
    this.sin = Math.sin(rot);
    return this;
  }

  get empty(): boolean {
    return !this.indices;
  }

  private vertex(p: P3, n: P3, u: number, v: number, c: readonly number[], glow: number, ao: number, instance: number): void {
    const { cos, sin } = this;
    if (this.count === this.data.info.length / 3) this.data = reserve(this.count * 2, this.data);
    const { position, normal, uv, tint, info } = this.data;
    const i = this.count++;
    const [i2, i3, i4] = [i * 2, i * 3, i * 4];
    position[i3] = this.ox + p[0] * cos + p[2] * sin;
    position[i3 + 1] = this.oy + p[1];
    position[i3 + 2] = this.oz - p[0] * sin + p[2] * cos;
    normal[i4] = Math.round((n[0] * cos + n[2] * sin) * 127);
    normal[i4 + 1] = Math.round(n[1] * 127);
    normal[i4 + 2] = Math.round((-n[0] * sin + n[2] * cos) * 127);
    uv[i2] = Math.round(u * 65535);
    uv[i2 + 1] = Math.round(v * 65535);
    tint[i4] = Math.round(c[0]! * 65535);
    tint[i4 + 1] = Math.round(c[1]! * 65535);
    tint[i4 + 2] = Math.round(c[2]! * 65535);
    tint[i4 + 3] = Math.round(instance * 65535);
    info[i3] = this.id;
    info[i3 + 1] = glow;
    info[i3 + 2] = ao;
  }

  private triangle(a: number, b: number, c: number): void {
    if (this.indices + 3 > this.index.length) {
      const more = new Uint32Array(this.index.length * 2);
      more.set(this.index);
      this.index = more;
    }
    this.index[this.indices++] = a;
    this.index[this.indices++] = b;
    this.index[this.indices++] = c;
  }

  /** Corners as seen from the front: bottom-left, bottom-right, top-right, top-left. */
  quad(bl: P3, br: P3, tr: P3, tl: P3, paint: Paint = {}): void {
    const [u0, v0, u1, v1] = paint.region ?? this.white;
    const c = linear(paint.color ?? '#ffffff');
    const [lo, hi] = paint.ao ?? [1, 1];
    // The diagonals give a normal even when one side has no length.
    const a: P3 = [tr[0] - bl[0], tr[1] - bl[1], tr[2] - bl[2]];
    const b: P3 = [tl[0] - br[0], tl[1] - br[1], tl[2] - br[2]];
    const n: P3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const len = Math.hypot(...n) || 1;
    for (let i = 0; i < 3; i++) n[i]! /= len;
    const base = this.count;
    const [glow, inst] = [paint.glow ?? 0, paint.instance ?? 0];
    this.vertex(bl, n, u0, v0, c, glow, lo, inst);
    this.vertex(br, n, u1, v0, c, glow, lo, inst);
    this.vertex(tr, n, u1, v1, c, glow, hi, inst);
    this.vertex(tl, n, u0, v1, c, glow, hi, inst);
    this.triangle(base, base + 1, base + 2);
    this.triangle(base, base + 2, base + 3);
  }

  /** Outside face of the wall a→b, where the building lies on the inner side of a positive-area ring. */
  wall(a: Vec, b: Vec, y0: number, y1: number, paint: Paint = {}): void {
    this.quad([b[0], y0, b[1]], [a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]], paint);
  }

  /** Axis-aligned box in the local frame, optionally turned; (x, y, z) is the centre of its base. `front` covers +z. */
  box(
    x: number, y: number, z: number, w: number, h: number, d: number, paint: Paint = {},
    extra: { rot?: number; front?: Paint; back?: Paint; sides?: Paint; top?: Paint; bottom?: boolean } = {},
  ): void {
    const c = Math.cos(extra.rot ?? 0);
    const s = Math.sin(extra.rot ?? 0);
    const at = (px: number, py: number, pz: number): P3 => [x + px * c + pz * s, y + py, z - px * s + pz * c];
    const [X, Z] = [w / 2, d / 2];
    const front = extra.front ?? paint;
    const sides = extra.sides ?? paint;
    this.quad(at(-X, 0, Z), at(X, 0, Z), at(X, h, Z), at(-X, h, Z), front);
    this.quad(at(X, 0, -Z), at(-X, 0, -Z), at(-X, h, -Z), at(X, h, -Z), extra.back ?? sides);
    this.quad(at(X, 0, Z), at(X, 0, -Z), at(X, h, -Z), at(X, h, Z), sides);
    this.quad(at(-X, 0, -Z), at(-X, 0, Z), at(-X, h, Z), at(-X, h, -Z), sides);
    this.quad(at(-X, h, Z), at(X, h, Z), at(X, h, -Z), at(-X, h, -Z), extra.top ?? { ...paint, ao: undefined });
    if (extra.bottom) this.quad(at(-X, 0, -Z), at(X, 0, -Z), at(X, 0, Z), at(-X, 0, Z), { ...paint, ao: [0.6, 0.6] });
  }

  /** Flat polygon facing up, or down for ceilings. */
  polygon(ring: readonly Vec[], y: number, paint: Paint = {}, down = false): void {
    const [u0, v0, u1, v1] = paint.region ?? this.white;
    const u = (u0 + u1) / 2;
    const v = (v0 + v1) / 2;
    const c = linear(paint.color ?? '#ffffff');
    const base = this.count;
    const n: P3 = [0, down ? -1 : 1, 0];
    for (const p of ring) this.vertex([p[0], y, p[1]], n, u, v, c, paint.glow ?? 0, paint.ao?.[0] ?? 1, 0);
    for (const tri of ShapeUtils.triangulateShape(ring.map((p) => new Vector2(p[0], p[1])), [])) {
      const [i, j, k] = tri as [number, number, number];
      const [a, b, d] = [ring[i]!, ring[j]!, ring[k]!];
      // Positive area in (x, z) points down in a y-up world.
      const up = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]) < 0;
      if (up !== down) this.triangle(base + i, base + j, base + k);
      else this.triangle(base + i, base + k, base + j);
    }
  }

  cylinder(x: number, y: number, z: number, r0: number, r1: number, h: number, paint: Paint = {}, sides = 8): void {
    const g = shape(`c${r0}|${r1}|${h}|${sides}`, () => new CylinderGeometry(r1, r0, h, sides).translate(0, h / 2, 0));
    this.solid(g, new Matrix4().makeTranslation(x, y, z), paint);
  }

  /** Round bar between two points. */
  bar(a: P3, b: P3, r: number, paint: Paint = {}, sides = 6): void {
    const from = new Vector3(...a);
    const dir = new Vector3(...b).sub(from);
    const g = shape(`b${r}|${sides}`, () => new CylinderGeometry(r, r, 1, sides).translate(0, 0.5, 0));
    const up = new Vector3(0, 1, 0);
    const axis = new Vector3().crossVectors(up, dir);
    const m = new Matrix4();
    if (axis.length() > 1e-6) m.makeRotationAxis(axis.normalize(), up.angleTo(dir));
    else if (dir.y < 0) m.makeRotationX(Math.PI);
    m.scale(new Vector3(1, dir.length(), 1)).setPosition(from);
    this.solid(g, m, paint);
  }

  blob(x: number, y: number, z: number, rx: number, ry: number, rz: number, paint: Paint = {}, detail = 1): void {
    const g = shape(`i${detail}`, () => (detail > 2 ? new SphereGeometry(1, 14, 10) : new IcosahedronGeometry(1, detail)));
    this.solid(g, new Matrix4().makeScale(rx, ry, rz).setPosition(x, y, z), paint);
  }

  solid(g: BufferGeometry, m: Matrix4, paint: Paint): void {
    const [u0, v0, u1, v1] = paint.region ?? this.white;
    const c = linear(paint.color ?? '#ffffff');
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const base = this.count;
    const v3 = new Vector3();
    const normalMatrix = m.clone().invert().transpose();
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const [lo, hi] = paint.ao ?? [1, 1];
    for (let i = 0; i < p.count; i++) {
      v3.fromBufferAttribute(p, i);
      const t = (v3.y - min.y) / (max.y - min.y || 1);
      const at = v3.applyMatrix4(m).toArray() as P3;
      v3.fromBufferAttribute(n, i).transformDirection(normalMatrix);
      this.vertex(at, v3.toArray() as P3, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i), c, paint.glow ?? 0, lo + (hi - lo) * t, paint.instance ?? 0);
    }
    const corner = (i: number) => base + (g.index ? g.index.getX(i) : i);
    for (let i = 0; i < (g.index ?? p).count; i += 3) this.triangle(corner(i), corner(i + 1), corner(i + 2));
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    const n = this.count;
    const { position, normal, uv, tint, info } = this.data;
    g.setAttribute('position', new BufferAttribute(position.slice(0, n * 3), 3));
    g.setAttribute('normal', new BufferAttribute(normal.slice(0, n * 4), 4, true));
    g.setAttribute('uv', new BufferAttribute(uv.slice(0, n * 2), 2, true));
    g.setAttribute('aTint', new BufferAttribute(tint.slice(0, n * 4), 4, true));
    g.setAttribute('aInfo', new BufferAttribute(info.slice(0, n * 3), 3));
    const index = this.index.subarray(0, this.indices);
    g.setIndex(new BufferAttribute(n < 65536 ? Uint16Array.from(index) : index.slice(), 1));
    g.computeBoundingSphere();
    this.data = reserve(256);
    this.index = new Uint32Array(512);
    this.count = this.indices = 0;
    return g;
  }
}
