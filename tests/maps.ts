import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '..');

/** Reads package files from disk instead of over HTTP. */
export const readJson = async (path: string) => JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));

export async function rawPackage(id: string) {
  const [metadata, roads, buildings, appearance, objects, events] = await Promise.all(
    ['metadata.json', 'roads.geojson', 'buildings.geojson', 'appearance.json', 'objects.json', 'events.json'].map((f) => readJson(`maps/${id}/${f}`)),
  );
  return { metadata, roads, buildings, appearance, objects, events };
}

export const MAPS: string[] = (await readJson('maps/index.json')).maps;
