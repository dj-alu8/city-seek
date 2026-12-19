import { CollisionWorld } from '../collision/CollisionWorld';
import type { MapPackage } from '../world/MapPackage';
import { Reach } from './Reach';
import { SemanticWorld } from './SemanticWorld';
import { SpatialQuery } from './SpatialQuery';

/** Half the width of whoever walks the map; the player uses the same figure. */
export const BODY = 0.34;

/** The whole semantic layer for one map. Pass the collision world the game already has, if there is one. */
export function understand(map: MapPackage, collision: CollisionWorld = CollisionWorld.fromPackage(map)): SpatialQuery {
  const { spawn, radius } = map.meta;
  return new SpatialQuery(new SemanticWorld(map), new Reach(collision, radius, [spawn.x, spawn.z], BODY));
}
