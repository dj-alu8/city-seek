import { describe, expect, it } from 'vitest';
import { BODY, understand } from '../src/semantic';
import { bearing, directionOf, offDirection, project } from '../src/semantic/SpatialQuery';
import { PLAYER_RADIUS } from '../src/character/Player';
import { CollisionWorld } from '../src/collision/CollisionWorld';
import { loadPackage } from '../src/world/MapPackage';
import { MAPS, readJson } from './maps';

it('names directions the way a map does: north is up (-z), clockwise', () => {
  const o = { x: 0, z: 0 };
  expect(directionOf(bearing(o, { x: 0, z: -5 }))).toBe('north');
  expect(directionOf(bearing(o, { x: 5, z: 0 }))).toBe('east');
  expect(directionOf(bearing(o, { x: -5, z: 5 }))).toBe('southwest');
  expect(offDirection(bearing(o, { x: 5, z: -5 }), 'north')).toBeCloseTo(Math.PI / 4);
});

it('measures along a bent line and tells the sides apart', () => {
  const line: [number, number][] = [[0, 0], [10, 0], [10, 10]];
  expect(project(line, 4, 2)).toMatchObject({ s: 4, distance: 2, side: 'right' });
  expect(project(line, 11, 5)).toMatchObject({ s: 15, distance: 1, side: 'left' });
});

for (const id of MAPS)
  describe(`semantic world of ${id}`, async () => {
    const map = await loadPackage(id, readJson);
    const q = understand(map);
    const { world } = q;

    it('gives everything a unique, repeatable id and a complete description', () => {
      expect(new Set(world.all.map((e) => e.id)).size).toBe(world.all.length);
      expect(understand(map).world.all.map((e) => e.id)).toEqual(world.all.map((e) => e.id));
      for (const e of world.all) {
        expect(e.label, e.id).toBeTruthy();
        expect([e.x, e.z, e.rot, e.box.w, e.box.h, e.box.d].every(Number.isFinite), e.id).toBe(true);
        expect(e.tags, e.id).toContain(e.type);
        if (e.parent) expect(world.get(e.parent)?.type, e.id).toBe('building');
      }
      for (const b of map.buildings) expect(world.get(b.id)?.type).toBe('building');
    });

    it('puts shopfronts on the edge of their building, facing the street', () => {
      for (const s of world.ofType('storefront')) {
        const b = map.buildings.find((o) => o.id === s.parent)!;
        const ring = b.ground ?? b.ring;
        const shape = { ...world.get(b.id)!, shape: { points: ring, closed: true } };
        expect(q.inside(shape, s.x + Math.sin(s.rot) * 0.1, s.z + Math.cos(s.rot) * 0.1), s.id).toBe(false);
        expect(world.distance(s, s.x, s.z), s.id).toBeLessThan(0.01);
      }
    });

    it('agrees with the collision world about where one can walk', () => {
      const collision = CollisionWorld.fromPackage(map);
      let cells = 0;
      let blocked = 0;
      q.reach.each((x, z) => {
        cells++;
        if (!collision.free(x, z, BODY)) blocked++;
      });
      expect(BODY).toBe(PLAYER_RADIUS);
      expect(cells).toBeGreaterThan(500);
      expect(blocked).toBe(0);
      expect(q.reachable(map.meta.spawn.x, map.meta.spawn.z)).toBe(true);
      expect(q.reachable(map.meta.radius * 2, 0)).toBe(false);
    });

    it('answers near, nearest, between, along and approach', () => {
      const { x, z } = map.meta.spawn;
      const near = q.near(x, z, 30);
      expect(near.length).toBeGreaterThan(0);
      for (let i = 1; i < near.length; i++) expect(near[i]!.distance).toBeGreaterThanOrEqual(near[i - 1]!.distance);
      const tree = q.nearest(x, z, 'tree')!;
      expect(tree.entity.type).toBe('tree');
      expect(q.near(x, z, tree.distance - 0.01, 'tree')).toEqual([]);

      const trees = world.ofType('tree');
      const [a, b] = [trees[0]!, trees[trees.length - 1]!];
      const length = q.relation(a, b).distance;
      for (const f of q.between(a, b, 10)) {
        expect(f.distance).toBeLessThanOrEqual(5);
        expect(f.s).toBeLessThan(length);
      }
      const road = map.roads.find((r) => q.along(r.line, 15, 'tree').length > 1)!;
      const order = q.along(road.line, 15, 'tree').map((f) => f.s);
      expect(order).toEqual([...order].sort((m, n) => m - n));
      for (const [px, pz] of q.approach(tree.entity, 2)) {
        expect(q.reachable(px, pz)).toBe(true);
        expect(Math.hypot(px - tree.entity.x, pz - tree.entity.z)).toBeLessThanOrEqual(2);
      }
    });
  });
