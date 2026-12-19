import type { Vec } from '../core/math';
import { pointInRing } from '../core/math';
import type { Building } from '../world/MapPackage';

/** Does the horizontal ray from (x, z) along `dir` run below the top of this prism (and above its bottom)? */
function blocks(ring: readonly Vec[], bottom: number, top: number, x: number, y: number, z: number, dir: Vec, slope: number): boolean {
  const hits: number[] = pointInRing(x, z, ring) ? [0] : [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const det = dir[0] * ez - dir[1] * ex;
    if (Math.abs(det) < 1e-9) continue;
    const t = ((a[0] - x) * ez - (a[1] - z) * ex) / det;
    const u = ((a[0] - x) * dir[1] - (a[1] - z) * dir[0]) / det;
    if (t > 0 && u >= 0 && u < 1) hits.push(t);
  }
  hits.sort((p, q) => p - q);
  for (let i = 0; i + 1 < hits.length; i += 2)
    if (y + hits[i]! * slope < top && y + hits[i + 1]! * slope > bottom) return true;
  return false;
}

export const GROUND_FLOOR = 4;

/** Is any sample point of a character at (x, z) hidden behind the building, seen from a camera at yaw/elevation? */
export function occludes(b: Building, x: number, z: number, yaw: number, elevation: number): boolean {
  const dir: Vec = [Math.sin(yaw), Math.cos(yaw)];
  const side: Vec = [dir[1], -dir[0]];
  const slope = Math.tan(elevation);
  for (const off of [0, -1.1, 1.1])
    for (const y of [0.2, 1.6]) {
      const px = x + side[0] * off;
      const pz = z + side[1] * off;
      if (b.ground) {
        if (blocks(b.ground, 0, GROUND_FLOOR, px, y, pz, dir, slope)) return true;
        if (blocks(b.ring, GROUND_FLOOR, b.height, px, y, pz, dir, slope)) return true;
      } else if (blocks(b.ring, b.minHeight, b.height + 1, px, y, pz, dir, slope)) return true;
    }
  return false;
}
