import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS } from '../src/character/Player';
import { CollisionWorld } from '../src/collision/CollisionWorld';
import { canopyPosts, colonnadeOf, onFloor, sideOf, type FacadeSpec, type Part } from '../src/world/facade';
import { loadPackage, type Building } from '../src/world/MapPackage';
import { MAPS, readJson } from './maps';

// A 20 x 10 m block. Edge 0 faces south (+z), seen from the street its left is the west end.
const block = (facade: FacadeSpec = {}, parts: Part[] = [], minHeight = 0) => ({
  ring: [[20, 10], [0, 10], [0, 0], [20, 0]], minHeight, facades: ['major', 'minor', 'blind', 'minor'], look: { facade, parts },
}) as unknown as Building;

describe('facade data', () => {
  it('lets one side and one range of floors differ from the rest', () => {
    const b = block({ window: 'punched', wall: '#111111', bands: [{ from: 1, to: 1, wall: '#222222' }], sides: { 1: { window: 'strip' } } });
    expect(onFloor(sideOf(b, 0)!, 1)).toMatchObject({ window: 'punched', wall: '#222222' });
    expect(onFloor(sideOf(b, 0)!, 2).wall).toBe('#111111');
    expect(sideOf(b, 1)).toMatchObject({ window: 'strip', wall: '#111111' });
  });

  it('keeps a wall against a neighbour plain unless the data says otherwise', () => {
    expect(sideOf(block(), 2)).toBeNull();
    expect(sideOf(block({ allSides: true }), 2)).not.toBeNull();
    expect(sideOf(block({ sides: { 2: { window: 'fins' } } }), 2)!.window).toBe('fins');
  });

  it('puts canopy posts in front of the wall, around the given place', () => {
    const posts = canopyPosts(block(), { kind: 'canopy', edge: 0, at: 0.25, w: 6, d: 3, posts: 2 });
    expect(posts).toHaveLength(2);
    for (const p of posts) expect(Math.abs(p[1] - 10)).toBeCloseTo(2.65);
    expect(canopyPosts(block(), { kind: 'canopy', edge: 0, at: 0.5 })).toEqual([]);
  });

  it('opens the ground below a raised volume between its pillars', () => {
    const facade: FacadeSpec = { colonnade: { spacing: 5, size: 0.5, color: '#ffffff', screens: [{ edge: 0, from: 0, to: 0.5, window: 'glass' }] } };
    expect(colonnadeOf(block(facade)).posts).toEqual([]);
    const { posts, screens } = colonnadeOf(block(facade, [], 4));
    expect(posts.length).toBeGreaterThan(8);
    for (const [x, z] of posts) expect(x > 0 && x < 20 && z > 0 && z < 10).toBe(true);
    expect(screens).toHaveLength(1);
  });
});

describe.each(MAPS)('%s: structures on the ground', (id) => {
  it('stop the player but leave the footpaths open', async () => {
    const map = await loadPackage(id, readJson);
    const world = CollisionWorld.fromPackage(map);
    const raised = new CollisionWorld();
    for (const b of map.buildings) {
      if (b.look.facade.colonnade) raised.addRing(b.ring);
      for (const [x, z] of [...colonnadeOf(b).posts, ...b.look.parts.flatMap((p) => canopyPosts(b, p))])
        expect(world.clear(x, z, PLAYER_RADIUS), `${b.id} ${x},${z}`).toBe(false);
    }
    for (const path of map.paths)
      for (let i = 1; i < path.line.length; i++) {
        const [[ax, az], [bx, bz]] = [path.line[i - 1]!, path.line[i]!];
        const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25);
        for (let k = 0; k <= n; k++) {
          const [x, z] = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n];
          if (raised.inside(x, z)) expect(world.nearestFree(x, z, PLAYER_RADIUS).map((v, j) => Math.abs(v - [x, z][j]!) < 0.9), `${path.id} ${x},${z}`).toEqual([true, true]);
        }
      }
  });
});
