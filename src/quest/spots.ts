import { kindOf } from '../semantic/kinds';
import type { Entity } from '../semantic/SemanticWorld';
import type { SpatialQuery } from '../semantic/SpatialQuery';

/** A thing the player may search while on a treasure hunt. */
export interface Spot { entity: Entity; x: number; z: number; radius: number; label: string }

const known = new WeakMap<SpatialQuery, Spot[]>();

/**
 * Everything that could hide something, whether or not it does. All of them offer the same button, so the button never
 * gives the answer away.
 */
export function searchSpots(q: SpatialQuery): Spot[] {
  let spots = known.get(q);
  if (!spots) {
    spots = q.world.all.filter((e) => e.interactable && e.type !== 'place' && Math.hypot(e.x, e.z) < q.reach.limit + 3).map((entity) => ({
      entity,
      // In front of a shop rather than inside its wall.
      x: entity.x + (entity.type === 'storefront' ? Math.sin(entity.rot) * 0.8 : 0),
      z: entity.z + (entity.type === 'storefront' ? Math.cos(entity.rot) * 0.8 : 0),
      radius: kindOf(entity.type).search!,
      label: entity.type === 'storefront' ? entity.name ?? entity.label : entity.label,
    }));
    known.set(q, spots);
  }
  return spots;
}

/** Judged by relative distance, like every other interaction, so big things do not swallow the small ones beside them. */
export function nearestSpot(x: number, z: number, spots: readonly Spot[]): Spot | null {
  let best: Spot | null = null;
  let score = 1;
  for (const s of spots) {
    if (Math.abs(s.x - x) >= s.radius || Math.abs(s.z - z) >= s.radius) continue;
    const d = Math.hypot(s.x - x, s.z - z) / s.radius;
    if (d < score) [score, best] = [d, s];
  }
  return best;
}
