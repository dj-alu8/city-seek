import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS } from '../src/character/Player';
import { CollisionWorld } from '../src/collision/CollisionWorld';
import { makeTracks } from '../src/entities/Traffic';
import { loadPackage, MapError, parsePackage } from '../src/world/MapPackage';
import { MAPS, rawPackage, readJson } from './maps';

const SOURCES = ['osm', 'photo', 'manual', 'procedural'];

for (const id of MAPS)
  describe(`map package ${id}`, async () => {
    const map = await loadPackage(id, readJson);
    const raw = await rawPackage(id);
    const world = CollisionWorld.fromPackage(map);
    const reach = map.meta.radius + map.meta.margin;

    it('says what kind of data it holds', () => {
      expect(map.meta.id).toBe(id);
      if (map.meta.dataKind === 'real') expect(map.meta.attribution).toContain('OpenStreetMap');
    });

    it('records where every look came from', () => {
      for (const look of Object.values<any>(raw.appearance.buildings))
        for (const [field, entry] of Object.entries<any>(look)) expect(SOURCES, field).toContain(entry.source);
    });

    it('puts the player, people and points of interest on free ground', () => {
      const { spawn } = map.meta;
      expect(world.free(spawn.x, spawn.z, PLAYER_RADIUS)).toBe(true);
      for (const n of map.npcs) for (const [x, z] of n.path ?? [[n.x, n.z]]) expect(world.inside(x, z), n.id).toBe(false);
      for (const t of map.interactables) {
        const [x, z] = world.nearestFree(t.x, t.z, PLAYER_RADIUS);
        expect(Math.hypot(x - t.x, z - t.z), t.id).toBeLessThan(t.radius);
      }
    });

    it('only travels to maps that exist', () => {
      for (const { action } of map.interactables)
        if (action.type === 'choice') for (const o of action.options) if (o.travel) expect(MAPS).toContain(o.travel.map);
    });

    it('keeps objects inside the map and off the buildings', () => {
      for (const o of map.objects) {
        expect(Math.hypot(o.x, o.z)).toBeLessThan(reach * 1.5);
        if (map.colliders[o.type] && o.type !== 'metroExit') expect(world.inside(o.x, o.z), `${o.type} ${o.x},${o.z}`).toBe(false);
      }
    });

    it('never ends a traffic track in view', () => {
      for (const { line } of makeTracks(map.traffic, map.meta.radius + 45))
        for (const p of [line[0]!, line[line.length - 1]!]) expect(Math.hypot(p[0], p[1])).toBeGreaterThan(map.meta.radius + 45);
    });
  });

describe('package checks', async () => {
  const raw = await rawPackage('test-block');
  const broken = (change: (r: any) => void) => {
    const copy = structuredClone(raw);
    change(copy);
    return () => parsePackage(copy);
  };
  it('accepts the original', () => expect(broken(() => {})).not.toThrow());
  it('rejects another schema version', () => expect(broken((r) => (r.metadata.schemaVersion = 99))).toThrow(MapError));
  it('rejects unlabelled data', () => expect(broken((r) => delete r.metadata.dataKind)).toThrow(/dataKind/));
  it('rejects a building without a look', () => expect(broken((r) => (r.appearance.buildings = {}))).toThrow(/外觀/));
  it('rejects ids that could leave the maps folder', async () => {
    await expect(loadPackage('../secret', readJson)).rejects.toThrow(MapError);
  });
});
