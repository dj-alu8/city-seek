import { describe, expect, it } from 'vitest';
import { occludes } from '../src/camera/occlusion';
import { inputToWorld, spriteRow } from '../src/character/movement';
import { CollisionWorld } from '../src/collision/CollisionWorld';
import type { Vec } from '../src/core/math';
import { seeded } from '../src/core/rng';
import type { Building } from '../src/world/MapPackage';
import { signalState } from '../src/world/signals';

const R = 0.34;
const box = (x0: number, z0: number, x1: number, z1: number): Vec[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

describe('movement follows the camera', () => {
  for (let quarter = 0; quarter < 4; quarter++) {
    const yaw = Math.PI / 4 + (quarter * Math.PI) / 2;
    it(`view ${quarter}: up goes away from the camera, right goes to its right`, () => {
      // The camera stands at (sin yaw, cos yaw) from the player.
      const away: Vec = [-Math.sin(yaw), -Math.cos(yaw)];
      const up = inputToWorld(0, 1, yaw);
      const right = inputToWorld(1, 0, yaw);
      expect(up[0]).toBeCloseTo(away[0]);
      expect(up[1]).toBeCloseTo(away[1]);
      // Right of a view direction d on the ground (x east, z south) is (-dz, dx).
      expect(right[0]).toBeCloseTo(-away[1]);
      expect(right[1]).toBeCloseTo(away[0]);
    });
    it(`view ${quarter}: the eight directions use eight different sprite rows`, () => {
      const rows = Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        const [dx, dz] = inputToWorld(Math.sin(a), Math.cos(a), yaw);
        return spriteRow(Math.atan2(dx, dz), yaw);
      });
      expect(new Set(rows).size).toBe(8);
      expect(rows[4]).toBe(0);
      expect(rows[0]).toBe(4);
    });
  }
});

describe('collision', () => {
  it('stops at a wall and slides along it', () => {
    const w = new CollisionWorld();
    w.addRing(box(2, -20, 6, 20));
    const [x, z] = w.move(0, 0, 4, 3, R);
    expect(x).toBeLessThanOrEqual(2 - R + 1e-3);
    expect(x).toBeGreaterThan(1.5);
    expect(z).toBeCloseTo(3, 1);
  });

  it('cannot cross a thin wall, however large the step', () => {
    const w = new CollisionWorld();
    w.addSegment(5, -10, 5, 10, 0.15);
    expect(w.move(0, 0, 50, 0, R)[0]).toBeLessThan(5);
  });

  it('never leaves the circular limit', () => {
    const [x, z] = new CollisionWorld(30).move(0, 0, 100, 40, R);
    expect(Math.hypot(x, z)).toBeLessThanOrEqual(30);
  });

  it('is never inside anything after random walks', () => {
    const w = new CollisionWorld(40);
    w.addRing(box(3, 3, 12, 9));
    w.addRing([[-10, -4], [-3, -9], [-2, 2]]);
    w.addSegment(-6, 12, 9, 14, 0.15);
    const rng = seeded('walk');
    let [x, z]: Vec = [0, 0];
    for (let i = 0; i < 5000; i++) {
      [x, z] = w.move(x, z, (rng() - 0.5) * 3, (rng() - 0.5) * 3, R);
      expect(w.inside(x, z)).toBe(false);
    }
  });

  it('finds a free place for a spawn inside a building', () => {
    const w = new CollisionWorld(40);
    w.addRing(box(-5, -5, 5, 5));
    const [x, z] = w.nearestFree(0, 0, R);
    expect(w.free(x, z, R)).toBe(true);
  });
});

describe('occlusion', () => {
  const tower = { ring: box(-5, -5, 5, 5), ground: null, height: 30, minHeight: 0 } as unknown as Building;
  const elevation = (35 * Math.PI) / 180;
  it('hides a character behind the building and not one in front of it', () => {
    // The camera looks from the south (yaw 0), so north is behind.
    expect(occludes(tower, 0, -9, 0, elevation)).toBe(true);
    expect(occludes(tower, 0, 9, 0, elevation)).toBe(false);
    expect(occludes(tower, 0, -9, Math.PI, elevation)).toBe(false);
  });
  it('ignores a building too low or too far to matter', () => {
    expect(occludes(tower, 0, -80, 0, elevation)).toBe(false);
    expect(occludes({ ...tower, height: 2 }, 0, -12, 0, elevation)).toBe(false);
  });
  it('reveals a character inside an arcade seen from behind, not through its open front', () => {
    const arcade = { ...tower, ground: box(-5, -5, 5, 2) };
    expect(occludes(arcade, 0, 3.5, Math.PI, elevation)).toBe(true);
    expect(occludes(arcade, 0, 3.5, 0, elevation)).toBe(false);
  });
});

describe('signals', () => {
  it('never lets both directions go at once', () => {
    const seen = new Set<string>();
    for (let t = 0; t < 120; t += 0.1) {
      const [a, b] = [signalState(t, 0), signalState(t, 1)];
      expect(a === 'red' || b === 'red').toBe(true);
      seen.add(a).add(b);
    }
    expect(seen.size).toBe(3);
  });
});

describe('seeded random numbers', () => {
  const take = (key: string) => {
    const rng = seeded(key);
    return Array.from({ length: 20 }, rng);
  };
  it('repeat for the same key and differ for another', () => {
    expect(take('a')).toEqual(take('a'));
    expect(take('a')).not.toEqual(take('b'));
  });
});
