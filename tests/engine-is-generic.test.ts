import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { MAPS, rawPackage, ROOT } from './maps';

const files = [
  ...readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|css)$/.test(f)).map((f) => join(ROOT, 'src', f)),
  join(ROOT, 'index.html'),
];
const source = files.map((f) => ({ f, text: readFileSync(f, 'utf8') }));

/** The engine must work for any city: nothing from a particular map may appear in its source. */
for (const id of MAPS)
  it(`src mentions nothing from ${id}`, async () => {
    const raw = await rawPackage(id);
    const words = new Set<string>([id, raw.metadata.name.zh, raw.metadata.name.en]);
    const { lat, lon } = raw.metadata.origin;
    for (const v of [lat, lon]) if (v) words.add(Number(v).toFixed(2));
    for (const f of [...raw.roads.features, ...raw.buildings.features]) {
      const { name, id: osm } = f.properties;
      if (name && name.length > 2) words.add(name);
      const number = /\d{6,}/.exec(osm ?? '');
      if (number) words.add(number[0]);
    }
    for (const e of raw.events.interactables) words.add(e.label);
    for (const n of raw.events.npcs) words.add(n.name);
    expect(words.size).toBeGreaterThan(3);
    const found = source.flatMap(({ f, text }) => [...words].filter((w) => text.includes(w)).map((w) => `${f}: ${w}`));
    expect(found).toEqual([]);
  });
