import { AdditiveBlending, BufferGeometry, CustomBlending, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShapeUtils, SrcAlphaFactor, Vector2, ZeroFactor, type Texture } from 'three';
import { insetRing, type Vec } from '../core/math';
import type { Atlas } from '../renderer/Atlas';
import { linear, patchWorld, shared } from '../renderer/materials';
import { FONT, rect } from '../renderer/tiles';
import type { MapPackage } from './MapPackage';

/** Procedural surfaces, chosen per vertex in the ground shader. */
const S = {
  lot: 0, sidewalk: 1, asphalt: 2, plain: 3, paving: 4, footway: 5, paint: 6, grass: 7, campus: 8, water: 9,
  dirt: 10, rubber: 11, plaza: 12, tile: 13, alley: 14, shade: 15,
} as const;

const COLOR = {
  lot: '#b9b4a8', sidewalk: '#cbbcae', curb: '#f1e9da', gutter: '#8f8880', asphalt: '#7b7a80', alley: '#8d8a89',
  paving: '#cf9f86', footway: '#cdbfa8', grass: '#93b56a', median: '#86ab62', campus: '#c9b9a4', water: '#7fb9c0',
  dirt: '#b99f7c', pitch: '#b9705a', rubber: '#d78a68', plaza: '#cfc6b8', white: '#f6f3ea', yellow: '#f0c14b', green: '#78ad7c',
};

const AREA: Record<string, [surface: number, color: string, edge?: string]> = {
  campus: [S.campus, COLOR.campus], parking: [S.alley, COLOR.alley], construction: [S.dirt, COLOR.dirt], plaza: [S.plaza, COLOR.plaza],
  park: [S.footway, COLOR.footway, COLOR.curb], grass: [S.grass, COLOR.grass, '#d8cdb8'], pitch: [S.rubber, COLOR.pitch, COLOR.white],
  playground: [S.rubber, COLOR.rubber, COLOR.curb], water: [S.water, COLOR.water, '#e6dccb'], median: [S.grass, COLOR.median, COLOR.curb],
};
const AREA_ORDER = ['campus', 'construction', 'parking', 'plaza', 'park', 'grass', 'pitch', 'playground', 'water'];
const MAJOR = new Set(['primary', 'secondary', 'trunk', 'tertiary']);
const SIDEWALK = 4.6;

/** Flat layers in painter's order. One draw call, no height offsets, so nothing can z-fight. */
class Layers {
  private position: number[] = [];
  private data: number[] = [];
  private tint: number[] = [];
  private index: number[] = [];

  private vertex(x: number, z: number, surface: number, u: number, v: number, alpha: number, c: readonly number[]): number {
    this.position.push(x, 0, z);
    this.data.push(surface, u, v, alpha);
    this.tint.push(c[0]!, c[1]!, c[2]!);
    return this.position.length / 3 - 1;
  }

  private tri(a: number, b: number, c: number): void {
    const p = this.position;
    const area = (p[b * 3]! - p[a * 3]!) * (p[c * 3 + 2]! - p[a * 3 + 2]!) - (p[c * 3]! - p[a * 3]!) * (p[b * 3 + 2]! - p[a * 3 + 2]!);
    if (area < 0) this.index.push(a, b, c);
    else this.index.push(a, c, b);
  }

  polygon(ring: readonly Vec[], surface: number, color: string, alpha = 1): void {
    const c = linear(color);
    const ids = ring.map((p) => this.vertex(p[0], p[1], surface, p[0], p[1], alpha, c));
    for (const t of ShapeUtils.triangulateShape(ring.map((p) => new Vector2(p[0], p[1])), [])) this.tri(ids[t[0]!]!, ids[t[1]!]!, ids[t[2]!]!);
  }

  disc(x: number, z: number, r: number, surface: number, color: string, u = 0): void {
    const c = linear(color);
    const mid = this.vertex(x, z, surface, u, 0, 1, c);
    const ids = Array.from({ length: 20 }, (_, i) => {
      const a = (i / 10) * Math.PI;
      return this.vertex(x + Math.cos(a) * r, z + Math.sin(a) * r, surface, u + Math.cos(a) * r, Math.sin(a) * r, 1, c);
    });
    ids.forEach((id, i) => this.tri(mid, id, ids[(i + 1) % ids.length]!));
  }

  /** A band along a polyline with mitred joins; `from`..`to` are offsets to the right of the direction of travel. */
  strip(line: readonly Vec[], from: number, to: number, surface: number, color: string, round = false): void {
    const c = linear(color);
    let along = 0;
    let last: [number, number] | null = null;
    line.forEach((p, i) => {
      const a = line[i - 1] ?? p;
      const b = line[i + 1] ?? p;
      const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]);
      const l2 = Math.hypot(b[0] - p[0], b[1] - p[1]);
      along += l1;
      const d1: Vec = l1 ? [(p[0] - a[0]) / l1, (p[1] - a[1]) / l1] : [(b[0] - p[0]) / l2, (b[1] - p[1]) / l2];
      const d2: Vec = l2 ? [(b[0] - p[0]) / l2, (b[1] - p[1]) / l2] : d1;
      const k = 1 / Math.max(0.5, 1 + d1[0] * d2[0] + d1[1] * d2[1]);
      const n: Vec = [-(d1[1] + d2[1]) * k, (d1[0] + d2[0]) * k];
      const now: [number, number] = [
        this.vertex(p[0] + n[0] * from, p[1] + n[1] * from, surface, along, from, 1, c),
        this.vertex(p[0] + n[0] * to, p[1] + n[1] * to, surface, along, to, 1, c),
      ];
      if (last) {
        this.tri(last[0], now[0], now[1]);
        this.tri(last[0], now[1], last[1]);
      }
      last = now;
    });
    if (round) for (const p of [line[0]!, line[line.length - 1]!]) this.disc(p[0], p[1], (to - from) / 2, surface, color);
  }

  /** A rectangle centred at `p`, `w` across and `h` along direction `d`, optionally showing an atlas tile. */
  decal(p: Vec, d: Vec, w: number, h: number, color: string, region?: readonly [number, number, number, number], alpha = 1): void {
    const c = linear(color);
    const right: Vec = [-d[1], d[0]];
    const [u0, v0, u1, v1] = region ?? [0, 0, 0, 0];
    const ids = ([[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]] as const).map(([i, j, u, v]) =>
      this.vertex(p[0] + (right[0] * i * w + d[0] * j * h) / 2, p[1] + (right[1] * i * w + d[1] * j * h) / 2, region ? S.tile : S.paint, region ? u : p[0] + i, region ? v : p[1] + j, alpha, c));
    this.tri(ids[0]!, ids[1]!, ids[2]!);
    this.tri(ids[0]!, ids[2]!, ids[3]!);
  }

  /** Soft contact shadow: dark at the footprint, gone `reach` metres out. */
  halo(ring: readonly Vec[], reach: number, strength: number): void {
    const c = linear('#2c2233');
    const out = insetRing(ring, -reach);
    ring.forEach((a, i) => {
      const j = (i + 1) % ring.length;
      const [b, p, q] = [ring[j]!, out[i]!, out[j]!];
      const ids = [this.vertex(a[0], a[1], S.shade, 0, 0, strength, c), this.vertex(b[0], b[1], S.shade, 0, 0, strength, c), this.vertex(q[0], q[1], S.shade, 0, 0, 0, c), this.vertex(p[0], p[1], S.shade, 0, 0, 0, c)] as const;
      this.tri(ids[0], ids[1], ids[2]);
      this.tri(ids[0], ids[2], ids[3]);
    });
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aSurf', new Float32BufferAttribute(this.data, 4));
    g.setAttribute('aTint', new Float32BufferAttribute(this.tint, 3));
    g.setIndex(this.index);
    return g;
  }
}

const SURFACES = /* glsl */ `
  float seam(float x, float period, float w) {
    float f = abs(fract(x / period - 0.5) - 0.5) * period;
    float a = fwidth(x) * 0.8;
    return (1.0 - smoothstep(w * 0.5 - a, w * 0.5 + a, f)) * clamp(w / max(a, 1e-4), 0.0, 1.0);
  }
  /** Bricks: x = joint line, y = random value per brick. */
  vec2 bricks(vec2 p, vec2 size, float joint) {
    float row = floor(p.y / size.y);
    p.x += mod(row, 2.0) * size.x * 0.5;
    float far = smoothstep(0.35, 0.05, max(fwidth(p.x) / size.x, fwidth(p.y) / size.y));
    return vec2(max(seam(p.x, size.x, joint), seam(p.y, size.y, joint)) * far, mix(0.5, hash21(vec2(floor(p.x / size.x), row)), far));
  }
  vec4 surface(int kind, vec2 uv, vec2 w, vec3 tint, float alpha) {
    float big = vnoise(w * 0.12) * 0.6 + vnoise(w * 0.45) * 0.4;
    float fine = vnoise(w * 6.0);
    vec3 c = tint * (0.92 + 0.16 * big);
    vec4 o = vec4(c, 1.0);
    if (kind == ${S.lot}) {
      // Old concrete slabs with stains and a little green in the corners nobody sweeps.
      vec2 b = bricks(w, vec2(2.4, 2.4), 0.06);
      c *= (0.9 + 0.16 * b.y) * (1.0 - 0.24 * b.x) * (0.95 + 0.1 * fine);
      c *= 1.0 - 0.14 * smoothstep(0.55, 0.75, vnoise(w * 0.33 + 11.0));
      float moss = smoothstep(0.7, 0.82, vnoise(w * 0.5 + 53.0)) * smoothstep(0.35, 0.6, vnoise(w * 3.5));
      o = vec4(mix(c, vec3(0.28, 0.42, 0.16) * (0.75 + 0.5 * fine), moss * 0.6), 1.0);
    }
    if (kind == ${S.sidewalk}) {
      vec2 b = bricks(uv, vec2(0.6, 0.3), 0.02);
      c = mix(c, c * vec3(1.05, 0.82, 0.72), step(0.72, b.y));
      o = vec4(c * (0.9 + 0.18 * b.y) * (1.0 - 0.26 * b.x), 1.0);
    }
    if (kind == ${S.asphalt} || kind == ${S.alley}) {
      float patchy = smoothstep(0.62, 0.66, vnoise(w * 0.21 + 7.0));
      c *= 0.94 + 0.12 * fine;
      c *= 1.0 - 0.07 * patchy;
      float crack = smoothstep(0.02, 0.0, abs(vnoise(w * 0.55 + 31.0) - 0.5)) * smoothstep(0.55, 0.75, vnoise(w * 0.17));
      o = vec4(c * (1.0 - 0.14 * crack), 1.0);
    }
    if (kind == ${S.paving}) {
      vec2 b = bricks(uv, vec2(0.44, 0.22), 0.02);
      o = vec4(c * (0.86 + 0.24 * b.y) * (1.0 - 0.2 * b.x), 1.0);
    }
    if (kind == ${S.footway} || kind == ${S.plaza} || kind == ${S.campus}) {
      vec2 b = bricks(w, kind == ${S.plaza} ? vec2(0.9) : vec2(0.8, 0.4), 0.025);
      o = vec4(c * (0.94 + 0.1 * b.y) * (1.0 - 0.15 * b.x), 1.0);
    }
    if (kind == ${S.grass}) {
      float tuft = vnoise(w * 3.2) * 0.6 + vnoise(w * 9.0) * 0.4;
      c = mix(c * 0.82, c * vec3(1.14, 1.12, 0.95), tuft);
      o = vec4(c, 1.0);
    }
    if (kind == ${S.water}) {
      float a = vnoise(w * 1.1 + vec2(uTime * 0.25, uTime * 0.12)), b = vnoise(w * 1.9 - vec2(uTime * 0.2, 0.0));
      float glint = smoothstep(0.05, 0.0, abs(a - b));
      o = vec4(mix(c * (0.85 + 0.25 * a), vec3(0.93, 1.0, 0.97), glint * 0.5), 1.0);
    }
    if (kind == ${S.dirt}) o = vec4(c * (0.84 + 0.3 * fine * big + 0.1 * vnoise(w * 2.0)), 1.0);
    if (kind == ${S.rubber}) o = vec4(c * (0.96 + 0.08 * fine), 1.0);
    if (kind == ${S.paint} || kind == ${S.tile}) {
      // Worn road paint.
      float wear = smoothstep(0.25, 0.6, vnoise(w * 2.3) * 0.6 + vnoise(w * 8.0) * 0.4);
      o = vec4(tint, alpha * mix(0.6, 0.95, wear));
    }
    if (kind == ${S.shade}) o = vec4(tint, alpha * alpha);
    return o;
  }
`;

function groundMaterial(map: Texture): MeshLambertMaterial {
  // Blended but kept in the opaque pass, so it is drawn before everything that stands on it.
  const material = new MeshLambertMaterial({
    map, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor,
    // Soft edges must not make the canvas itself see-through, or the page background shines through whatever is drawn on top.
    blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  });
  material.onBeforeCompile = (shader) => {
    patchWorld(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSurf; attribute vec3 aTint; varying vec4 vSurf; varying vec3 vTint;')
      .replace('#include <uv_vertex>', 'vSurf = aSurf; vTint = aTint;')
      .replace('#include <uv_pars_vertex>', '');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `varying vec4 vSurf; varying vec3 vTint;\n${SURFACES}\nvoid main() {`)
      .replace('#include <uv_pars_fragment>', '')
      .replace('#include <map_fragment>', /* glsl */ `
        int kind = int(vSurf.x + 0.5);
        diffuseColor = surface(kind, vSurf.yz, vWorld.xz, vTint, vSurf.w);
        vec4 drawn = texture2D(map, vSurf.yz);
        if (kind == ${S.tile}) diffuseColor.a *= drawn.a;`);
  };
  return material;
}

function icon(atlas: Atlas, kind: 'slow' | 'straight' | 'right' | 'scooter') {
  return atlas.add(`mark/${kind}`, 64, 128, (g, _m, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = g.strokeStyle = '#fff';
    if (kind === 'slow') {
      // Stretched along the road, as painted lettering is.
      g.translate(w / 2, h / 2);
      g.scale(1, 2);
      g.font = `900 58px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('慢', 0, 2);
    } else if (kind === 'scooter') {
      g.lineWidth = 6;
      for (const x of [14, 50]) {
        g.beginPath();
        g.arc(x, 82, 8, 0, 7);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(14, 78);
      g.lineTo(26, 62);
      g.lineTo(40, 66);
      g.lineTo(46, 40);
      g.lineTo(38, 38);
      g.stroke();
      rect(g, '#fff', 12, 52, 20, 8);
    } else {
      rect(g, '#fff', 28, 44, 8, 84);
      g.beginPath();
      if (kind === 'straight') {
        g.moveTo(32, 4);
        g.lineTo(50, 48);
        g.lineTo(14, 48);
      } else {
        rect(g, '#fff', 28, 44, 16, 14);
        g.moveTo(62, 50);
        g.lineTo(42, 24);
        g.lineTo(42, 78);
      }
      g.fill();
    }
  });
}

/** Everything flat: pavements, roads, markings, parks, contact shadows and the light pools under lamps. */
export function buildGround(map: MapPackage, atlas: Atlas, dot: Texture): Group {
  const out = new Layers();
  const reach = map.meta.radius + map.meta.margin + 60;
  out.polygon([[-reach, -reach], [reach, -reach], [reach, reach], [-reach, reach]], S.lot, COLOR.lot);

  const areas = (type: string) => {
    for (const a of map.areas) {
      if (a.type !== type) continue;
      const [surface, color, edge] = AREA[type] ?? [S.lot, COLOR.lot];
      if (edge) {
        out.halo(insetRing(a.ring, -0.2), 0.35, 0.3);
        out.polygon(insetRing(a.ring, -0.22), S.plain, edge);
      }
      out.polygon(a.ring, surface, color);
    }
  };
  for (const type of AREA_ORDER.slice(0, 5)) areas(type);

  const paved = map.roads.filter((r) => r.surface === 'paving');
  const driven = map.roads.filter((r) => r.surface !== 'paving');
  const walk = driven.filter((r) => MAJOR.has(r.class) || r.class === 'busway');
  for (const r of walk) out.strip(r.line, -r.width / 2 - SIDEWALK, r.width / 2 + SIDEWALK, S.sidewalk, COLOR.sidewalk, true);
  for (const r of paved) out.strip(r.line, -r.width / 2, r.width / 2, S.paving, COLOR.paving, true);
  for (const p of map.paths) out.strip(p.line, -p.width / 2, p.width / 2, S.footway, COLOR.footway, true);
  for (const type of AREA_ORDER.slice(5)) areas(type);
  const layer = (grow: number, surface: number, color: string, major: boolean) => {
    for (const r of driven) if (walk.includes(r) === major) out.strip(r.line, -r.width / 2 - grow, r.width / 2 + grow, surface, color, true);
  };
  layer(0.32, S.plain, COLOR.curb, true);
  layer(0.3, S.plain, '#bdb3a4', false);
  layer(0.06, S.plain, COLOR.gutter, true);
  layer(0, S.alley, COLOR.alley, false);
  layer(-0.02, S.asphalt, COLOR.asphalt, true);
  areas('median');

  const ink = { white: COLOR.white, yellow: COLOR.yellow, green: COLOR.green } as Record<string, string>;
  for (const type of ['green-walk', 'edge', 'lane', 'median', 'stop', 'zebra', 'moto-box', 'arrow-straight', 'arrow-right', 'slow'])
    for (const m of map.markings) {
      if (m.type !== type) continue;
      const color = ink[m.color] ?? COLOR.white;
      const [p, q] = [m.line[0]!, m.line[1]!];
      const d: Vec = [q[0] - p[0], q[1] - p[1]];
      if (type === 'moto-box') {
        const [w, h] = [m.width, 3.4];
        for (const side of [-1, 1]) {
          out.decal([p[0] + (d[0] * side * h) / 2, p[1] + (d[1] * side * h) / 2], d, w, 0.14, color);
          out.decal([p[0] - (d[1] * side * w) / 2, p[1] + (d[0] * side * w) / 2], d, 0.14, h, color);
        }
        out.decal(p, d, 1.2, 2.4, color, icon(atlas, 'scooter'));
      } else if (type === 'slow') out.decal(p, d, m.width * 0.9, 3.2, color, icon(atlas, 'slow'));
      else if (type.startsWith('arrow')) out.decal(p, d, m.width, 3.4, color, icon(atlas, type === 'arrow-right' ? 'right' : 'straight'));
      else out.strip(m.line, -m.width / 2, m.width / 2, S.paint, color);
    }

  for (const o of map.objects) {
    if (o.type !== 'motoBay') continue;
    const along: Vec = [Math.cos(o.rot), -Math.sin(o.rot)];
    const front: Vec = [Math.sin(o.rot), Math.cos(o.rot)];
    const n = Math.max(1, Math.round(o.length! / 0.95));
    for (let i = 0; i <= n; i++) {
      const s = (i / n - 0.5) * o.length!;
      out.decal([o.x + along[0] * s, o.z + along[1] * s], front, 0.07, 2, COLOR.white);
    }
    for (const k of [-1, 1]) out.decal([o.x + front[0] * k, o.z + front[1] * k], along, 0.07, o.length!, COLOR.white);
  }

  for (const b of map.buildings) {
    if (b.minHeight > 0) continue;
    if (b.ground) out.polygon(b.ring, S.plaza, '#d9cdba');
    out.halo(b.ground ?? b.ring, b.ground ? 1.6 : 1.1, 0.62);
    if (b.ground) out.polygon(b.ring, S.shade, '#2c2233', 0.36);
  }
  for (const w of map.walls) for (let i = 1; i < w.line.length; i++) softLine(out, w.line[i - 1]!, w.line[i]!);

  const group = new Group();
  const base = new Mesh(new PlaneGeometry(reach * 4, reach * 4).rotateX(-Math.PI / 2), new MeshLambertMaterial({ color: COLOR.lot }));
  base.position.y = -0.03;
  base.renderOrder = -11;
  (base.material as MeshLambertMaterial).onBeforeCompile = patchWorld;
  const layers = new Mesh(out.build(), groundMaterial(atlas.color));
  layers.renderOrder = -10;
  layers.receiveShadow = true;
  layers.frustumCulled = base.frustumCulled = false;
  group.add(base, layers, lightPools(map, dot));
  return group;
}

function softLine(out: Layers, a: Vec, b: Vec): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const n: Vec = [((b[1] - a[1]) / len) * 0.12, (-(b[0] - a[0]) / len) * 0.12];
  out.halo([[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]], 0.7, 0.5);
}

/** Warm light on the ground, invisible by day. */
function lightPools(map: MapPackage, dot: Texture): Mesh {
  const position: number[] = [];
  const uv: number[] = [];
  const tint: number[] = [];
  const index: number[] = [];
  const pool = (x: number, z: number, rx: number, rz: number, rot: number, color: string, power: number) => {
    const [c, s] = [Math.cos(rot), Math.sin(rot)];
    const base = position.length / 3;
    const rgb = linear(color);
    for (const [i, j] of [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const) {
      position.push(x + i * rx * c + j * rz * s, 0, z - i * rx * s + j * rz * c);
      uv.push((i + 1) / 2, (j + 1) / 2);
      tint.push(rgb[0] * power, rgb[1] * power, rgb[2] * power);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  for (const o of map.objects) {
    if (o.type === 'streetlight') pool(o.x + Math.sin(o.rot) * 1.6, o.z + Math.cos(o.rot) * 1.6, 7, 7, 0, '#ffc07a', 0.75);
    else if (o.type === 'vending' || o.type === 'mrtExit') pool(o.x + Math.sin(o.rot), o.z + Math.cos(o.rot), 2.6, 2, o.rot, '#dff0ff', 0.6);
  }
  for (const b of map.buildings) {
    const ring = b.ground ?? b.ring;
    for (const s of b.look.storefronts) {
      if (s.type === 'shutter') continue;
      const [p, q] = [ring[s.edge]!, ring[(s.edge + 1) % ring.length]!];
      const t = (s.t0 + s.t1) / 2;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const n: Vec = [(q[1] - p[1]) / len, -(q[0] - p[0]) / len];
      pool(p[0] + (q[0] - p[0]) * t + n[0] * 1.4, p[1] + (q[1] - p[1]) * t + n[1] * 1.4, ((s.t1 - s.t0) * len) / 1.4, 3, Math.atan2(n[0], n[1]), '#ffce8c', 0.42);
    }
    if (b.metro) {
      const [x, z] = b.entrance ?? ring[0]!;
      pool(x, z, 5, 4, 0, '#e6f2ff', 0.6);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(tint, 3));
  g.setIndex(index);
  const material = new MeshBasicMaterial({ map: dot, vertexColors: true, depthTest: false, depthWrite: false, blending: AdditiveBlending, fog: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = shared.uNight;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <opaque_fragment>', 'gl_FragColor = vec4(outgoingLight * diffuseColor.a * uNight, 1.0);');
  };
  const mesh = new Mesh(g, material);
  mesh.renderOrder = -8;
  mesh.frustumCulled = false;
  return mesh;
}
