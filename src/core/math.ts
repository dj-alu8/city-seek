export type Vec = [number, number];

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Frame-rate independent smoothing factor. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export function wrapAngle(a: number): number {
  return a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
}

export function pointInRing(x: number, z: number, ring: readonly Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Closest point on segment a-b, returned as [x, z, t]. */
export function closestOnSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number): [number, number, number] {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 ? clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
  return [ax + dx * t, az + dz * t, t];
}

export function distanceToLine(x: number, z: number, line: readonly Vec[], closed = false): number {
  let best = Infinity;
  for (let i = 0; i < line.length - (closed ? 0 : 1); i++) {
    const a = line[i]!;
    const b = line[(i + 1) % line.length]!;
    const [px, pz] = closestOnSegment(x, z, a[0], a[1], b[0], b[1]);
    best = Math.min(best, Math.hypot(x - px, z - pz));
  }
  return best;
}

/** Moves every edge inward by `d` (negative = outward). The ring has positive area in (x, z). */
export function insetRing(ring: readonly Vec[], d: number): Vec[] {
  const n = ring.length;
  return ring.map((p, i) => {
    const a = ring[(i + n - 1) % n]!;
    const b = ring[(i + 1) % n]!;
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1;
    const l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const n1: Vec = [-(p[1] - a[1]) / l1, (p[0] - a[0]) / l1];
    const n2: Vec = [-(b[1] - p[1]) / l2, (b[0] - p[0]) / l2];
    const k = d / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

export function ringArea(ring: readonly Vec[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

export function centroid(ring: readonly Vec[]): Vec {
  let x = 0;
  let z = 0;
  for (const p of ring) {
    x += p[0];
    z += p[1];
  }
  return [x / ring.length, z / ring.length];
}
