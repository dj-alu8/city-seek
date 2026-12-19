import type { Vec } from '../core/math';
import { MeshBuilder, type Paint, type P3 } from '../renderer/MeshBuilder';
import type { Tiles } from '../renderer/tiles';
import { buildProp, lamp } from '../world/props';

export type VehicleKind = 'car' | 'taxi' | 'bus' | 'rider';

export interface VehicleSpec { length: number; width: number; speed: number; colors: string[]; build(g: MeshBuilder, t: Tiles): void }

/** A box whose top can be smaller than its bottom, for bonnets and cabins. Centred in x; z0..z1 is back to front. */
function taper(g: MeshBuilder, y0: number, y1: number, low: [w: number, z0: number, z1: number], high: [w: number, z0: number, z1: number], side: Paint, top: Paint, ends = side): void {
  const at = (y: number, [w, z0, z1]: [number, number, number]): [P3, P3, P3, P3] => [[-w / 2, y, z1], [w / 2, y, z1], [w / 2, y, z0], [-w / 2, y, z0]];
  const [a, b, c, d] = at(y0, low);
  const [e, f, h, i] = at(y1, high);
  g.quad(a, b, f, e, ends);
  g.quad(b, c, h, f, side);
  g.quad(c, d, i, h, ends);
  g.quad(d, a, e, i, side);
  g.quad(e, f, h, i, top);
}

function wheels(g: MeshBuilder, width: number, r: number, zs: number[]): void {
  for (const z of zs)
    for (const s of [-1, 1]) {
      const x = (s * width) / 2;
      g.bar([x - s * 0.2, r, z], [x + s * 0.02, r, z], r, { color: '#2f3135' }, 12);
      g.bar([x, r, z], [x + s * 0.035, r, z], r * 0.58, { color: '#c3c8c8' }, 10);
    }
}

function car(g: MeshBuilder, t: Tiles, taxi: boolean): void {
  const body: Paint = { color: '#ffffff', instance: 1, ao: [0.72, 1] };
  const top: Paint = { color: '#ffffff', instance: 1 };
  const glass: Paint = { color: '#3c5566', ao: [0.9, 1.5] };
  wheels(g, 1.78, 0.33, [-1.28, 1.3]);
  taper(g, 0.2, 0.62, [1.78, -2.1, 2.1], [1.84, -2.14, 2.14], body, top);
  taper(g, 0.62, 0.92, [1.84, -2.14, 2.14], [1.68, -2.0, 1.98], body, top);
  // Cabin: glass all round with a painted roof and pillars.
  taper(g, 0.92, 1.42, [1.6, -1.6, 1.0], [1.32, -1.15, 0.42], glass, top);
  g.box(0, 1.4, -0.36, 1.38, 0.07, 1.66, top);
  for (const z of [-0.36]) for (const s of [-1, 1]) g.bar([s * 0.81, 0.9, z], [s * 0.67, 1.43, z], 0.045, top, 4);
  // Lamps, bumpers, plates, mirrors.
  for (const s of [-1, 1]) {
    g.box(s * 0.66, 0.6, 2.06, 0.34, 0.16, 0.14, lamp('#fff3d2', 1));
    g.box(s * 0.68, 0.62, -2.08, 0.32, 0.17, 0.12, lamp('#d8473c', 0.7));
    g.box(s * 0.95, 0.92, 0.72, 0.16, 0.12, 0.1, top);
  }
  g.box(0, 0.24, 0, 1.8, 0.14, 4.36, { color: '#4a4d52' });
  g.box(0, 0.5, 2.12, 0.75, 0.14, 0.06, { color: '#34373b' });
  for (const z of [2.2, -2.2]) g.box(0, 0.32, z, 0.42, 0.14, 0.03, { color: '#f6f6f0' });
  if (taxi) g.box(0, 1.46, -0.3, 0.5, 0.2, 0.22, { region: t.plate('taxi', 64, 32, '#fff6d8', [{ text: 'TAXI', color: '#7a4a1a', size: 20, y: 0.5 }], 1), glow: 1 });
}

function bus(g: MeshBuilder, t: Tiles): void {
  const paint: Paint = { color: '#ffffff', instance: 1, ao: [0.8, 1] };
  const cream: Paint = { color: '#f4ecd8' };
  const glass: Paint = { region: t.glass, color: '#ffffff', glow: 0.9 };
  const route = t.plate('bus/route', 160, 40, '#27231f', [{ text: '環城公車', color: '#ffb648', size: 28, y: 0.5 }], 1);
  wheels(g, 2.5, 0.48, [-3.1, 3.2]);
  g.box(0, 0.35, 0, 2.5, 0.75, 10.6, paint);
  g.box(0, 1.1, 0, 2.5, 0.22, 10.6, cream);
  g.box(0, 1.32, 0, 2.46, 1.15, 10.56, { color: '#33424c' });
  for (const s of [-1, 1])
    for (let i = 0; i < 6; i++) g.box(s * 1.235, 1.38, -4.3 + i * 1.72, 1.5, 1, 0.03, glass, { rot: (s * Math.PI) / 2 });
  g.box(0, 2.47, 0, 2.5, 0.48, 10.6, paint, { top: cream });
  g.box(0, 1.2, 5.31, 2.2, 1.2, 0.03, { region: t.glass });
  g.box(0, 2.48, 5.32, 1.7, 0.4, 0.05, { color: '#27231f' }, { front: { region: route, glow: 1 } });
  g.box(0, 2.95, -1.2, 1.7, 0.26, 2.6, { color: '#d9d4c6', ao: [0.8, 1] });
  g.box(0, 2.95, 2.6, 1.3, 0.18, 1.4, { color: '#d9d4c6', ao: [0.8, 1] });
  for (const s of [-1, 1]) {
    g.box(s * 0.95, 0.6, 5.3, 0.36, 0.22, 0.08, lamp('#fff3d2', 1));
    g.box(s * 1.02, 0.7, -5.3, 0.28, 0.4, 0.08, lamp('#d8473c', 0.7));
    g.bar([s * 1.2, 2.4, 5.2], [s * 1.45, 2.1, 5.45], 0.035, { color: '#3b3f43' }, 4);
    g.box(s * 1.45, 1.7, 5.45, 0.2, 0.42, 0.1, { color: '#3b3f43' });
  }
}

function rider(g: MeshBuilder, t: Tiles): void {
  buildProp(g, t, { type: 'scooter', x: 0, z: 0, rot: 0 });
  const coat: Paint = { color: '#6f87a0', ao: [0.8, 1.05] };
  g.blob(0, 1.18, -0.3, 0.21, 0.34, 0.18, coat);
  for (const s of [-1, 1]) {
    g.bar([s * 0.2, 1.35, -0.25], [s * 0.28, 1.1, 0.3], 0.065, coat);
    g.bar([s * 0.11, 0.86, -0.3], [s * 0.15, 0.8, 0.12], 0.085, { color: '#4b4f5c' });
    g.bar([s * 0.15, 0.8, 0.12], [s * 0.13, 0.36, 0.1], 0.07, { color: '#4b4f5c' });
  }
  g.blob(0, 1.68, -0.22, 0.25, 0.25, 0.27, { color: '#f2ead8', ao: [0.85, 1.05] }, 2);
  g.blob(0, 1.65, -0.07, 0.19, 0.13, 0.15, { color: '#39434c' });
}

export const VEHICLES: Record<VehicleKind, VehicleSpec> = {
  car: { length: 4.3, width: 1.85, speed: 9, colors: ['#eeeae0', '#8f9a9e', '#4a5058', '#b5524a', '#4f7a94', '#d8cdb8', '#6e8f80'], build: (g, t) => car(g, t, false) },
  taxi: { length: 4.3, width: 1.85, speed: 9.5, colors: ['#f4b92e'], build: (g, t) => car(g, t, true) },
  bus: { length: 10.6, width: 2.5, speed: 7, colors: ['#5d9c8c', '#4f7fb0', '#e08a4a'], build: bus },
  rider: { length: 1.9, width: 0.8, speed: 8.5, colors: ['#c9503f', '#4f7fa8', '#e8e4da', '#e0b04a', '#3d4147'], build: rider },
};

/** Position and direction at a distance along a line. */
export function along(line: readonly Vec[], lengths: readonly number[], s: number): [x: number, z: number, dx: number, dz: number] {
  let i = 1;
  while (i < line.length - 1 && lengths[i]! < s) i++;
  const [a, b] = [line[i - 1]!, line[i]!];
  const len = lengths[i]! - lengths[i - 1]! || 1;
  const t = (s - lengths[i - 1]!) / len;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / len, (b[1] - a[1]) / len];
}
