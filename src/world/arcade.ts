import type { Vec } from '../core/math';
import type { Building } from './MapPackage';

const SPACING = 5.2;
const INSET = 0.35;
export const COLUMN_RADIUS = 0.28;

/** Column positions along the outer line of an arcade. Shared by the mesh and the collision so they always agree. */
export function arcadeColumns(b: Building): Vec[] {
  if (!b.ground) return [];
  const out: Vec[] = [];
  const n = b.ring.length;
  for (let i = 0; i < n; i++) {
    const a = b.ring[i]!;
    const c = b.ring[(i + 1) % n]!;
    if (!edgeHasArcade(b, i)) continue;
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 2.5) continue;
    const d: Vec = [(c[0] - a[0]) / len, (c[1] - a[1]) / len];
    const count = Math.max(1, Math.round((len - 2 * INSET) / SPACING));
    for (let k = 0; k <= count; k++) {
      const s = INSET + ((len - 2 * INSET) * k) / count;
      const p: Vec = [a[0] + d[0] * s - d[1] * INSET, a[1] + d[1] * s + d[0] * INSET];
      if (out.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 1.6)) out.push(p);
    }
  }
  return out;
}

export function edgeHasArcade(b: Building, i: number): boolean {
  if (!b.ground) return false;
  const a = b.ring[i]!;
  const c = b.ring[(i + 1) % b.ring.length]!;
  const g = b.ground[i]!;
  const h = b.ground[(i + 1) % b.ring.length]!;
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
  const depth = (-(g[0] - a[0]) * (c[1] - a[1]) + (g[1] - a[1]) * (c[0] - a[0])) / len;
  const depth2 = (-(h[0] - a[0]) * (c[1] - a[1]) + (h[1] - a[1]) * (c[0] - a[0])) / len;
  return Math.min(depth, depth2) > 1;
}
