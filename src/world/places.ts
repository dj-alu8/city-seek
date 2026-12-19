import { distanceToLine, pointInRing } from '../core/math';
import type { MapPackage } from './MapPackage';

/** What to call the spot the player stands on: a named area, or else the nearest named road. */
export function placeName(map: MapPackage, x: number, z: number): string | null {
  const here = map.areas.filter((a) => a.name && pointInRing(x, z, a.ring));
  const small = here.find((a) => a.type !== 'campus');
  if (small) return small.name!;
  let best: string | null = null;
  let near = 14;
  for (const r of map.roads) {
    if (!r.name) continue;
    const d = distanceToLine(x, z, r.line) - r.width / 2;
    if (d < near) [near, best] = [d, r.name];
  }
  return best ?? here[0]?.name ?? null;
}
