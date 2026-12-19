import type { Vec } from '../core/math';
import type { FacadeSpec, Part } from './facade';

export const SCHEMA_VERSION = 1;

export interface Sourced<T> {
  value: T;
  source: 'osm' | 'photo' | 'manual' | 'procedural';
  note?: string;
  confidence?: number;
}

export interface Metadata {
  schemaVersion: number;
  id: string;
  name: { zh: string; en: string };
  dataKind: 'real' | 'test';
  radius: number;
  margin: number;
  seed: string;
  /** `quarter` is the camera direction the map opens with, in quarter turns. */
  spawn: { x: number; z: number; facing: number; quarter?: number };
  startTime: number;
  attribution: string;
}

export interface Storefront {
  edge: number;
  t0: number;
  t1: number;
  type: string;
  name: string;
  color: string;
}

export interface Appearance {
  style: string;
  wallColor: string;
  accentColor: string;
  roofColor: string;
  windowType: string;
  windowSpacing: number;
  balcony: number;
  ironCage: number;
  acUnits: number;
  roofShape: string;
  features: string[];
  rooftop: string[];
  storefronts: Storefront[];
  /** Closer description of the walls, e.g. from photos. Empty = the style decides. */
  facade: FacadeSpec;
  parts: Part[];
}

export type Facade = 'major' | 'minor' | 'open' | 'blind';

export interface Building {
  id: string;
  parent: string | null;
  name: string | null;
  ring: Vec[];
  /** Ground-floor outline when the upper floors overhang an arcade. */
  ground: Vec[] | null;
  floors: number;
  height: number;
  minHeight: number;
  facades: Facade[];
  metro: boolean;
  entrance: Vec | null;
  look: Appearance;
}

export interface Road { id: string; class: string; name: string | null; width: number; surface: string; line: Vec[] }
export interface Path { id: string; width: number; line: Vec[] }
export interface Wall { class: string; line: Vec[] }
export interface Marking { type: string; width: number; color: string; line: Vec[] }
export interface Area { type: string; name: string | null; ring: Vec[] }

export interface MapObject {
  type: string;
  x: number;
  z: number;
  rot: number;
  size?: number;
  variant?: number;
  tall?: boolean;
  group?: number;
  arm?: number;
  color?: number;
  length?: number;
  art?: number;
  name?: string;
  ref?: string;
  station?: string;
  stationEn?: string;
}

export interface Lane { id: string; line: Vec[]; stops: number[]; group: number; bus: boolean }

export interface Travel { map: string; x?: number; z?: number }
export interface Choice { label: string; travel?: Travel; lines?: string[] }
export type Action = { type: 'dialogue'; lines: string[] } | { type: 'choice'; lines: string[]; options: Choice[] };
export interface Interactable { id: string; x: number; z: number; radius: number; label: string; action: Action }
export interface Npc {
  id: string; name: string; sprite: string; x: number; z: number; facing?: number;
  path?: Vec[]; speed?: number; radius: number; lines: string[];
}

export interface MapPackage {
  meta: Metadata;
  buildings: Building[];
  roads: Road[];
  paths: Path[];
  walls: Wall[];
  markings: Marking[];
  areas: Area[];
  objects: MapObject[];
  colliders: Record<string, number>;
  traffic: Lane[];
  interactables: Interactable[];
  npcs: Npc[];
  /** Treasure hunt files as they were read; the quest module knows what they mean. */
  quests: unknown[];
}

export class MapError extends Error {}

type Json = Record<string, any>;
export type FetchJson = (path: string) => Promise<any>;

const SAFE_ID = /^[a-z0-9][a-z0-9-]*$/;
const SAFE_FILE = /^[a-z0-9][a-z0-9.-]*\.json$/;

function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw new MapError(message);
}

function features(file: Json, name: string): Json[] {
  need(file?.type === 'FeatureCollection' && Array.isArray(file.features), `${name} 不是 GeoJSON FeatureCollection`);
  return file.features;
}

function open(ring: Vec[]): Vec[] {
  const a = ring[0]!;
  const b = ring[ring.length - 1]!;
  return a[0] === b[0] && a[1] === b[1] ? ring.slice(0, -1) : ring;
}

/** Turns the raw files into engine types. Throws MapError with a readable reason when a package is unusable. */
export function parsePackage(files: {
  metadata: Json; roads: Json; buildings: Json; appearance: Json; objects: Json; events: Json; quests?: Json[];
}): MapPackage {
  const meta = files.metadata as Metadata;
  need(meta?.schemaVersion === SCHEMA_VERSION, `地圖格式版本不符：需要 ${SCHEMA_VERSION}，收到 ${meta?.schemaVersion}`);
  need(meta.dataKind === 'real' || meta.dataKind === 'test', 'metadata.dataKind 必須是 real 或 test');
  need(meta.radius > 0 && Number.isFinite(meta.spawn?.x) && Number.isFinite(meta.spawn?.z), 'metadata 缺少半徑或出生點');

  const looks = files.appearance?.buildings as Record<string, Record<keyof Appearance, Sourced<any>>> | undefined;
  need(looks, 'appearance.json 缺少 buildings');
  const buildings = features(files.buildings, 'buildings.geojson').map((f): Building => {
    const p = f.properties as Json;
    const look = looks[p.id];
    need(look, `建築 ${p.id} 沒有外觀資料`);
    const ring = open(f.geometry.coordinates[0]);
    need(ring.length >= 3 && p.facades?.length === ring.length, `建築 ${p.id} 的輪廓不完整`);
    need(!p.ground || p.ground.length === ring.length, `建築 ${p.id} 的一樓輪廓不完整`);
    return {
      id: p.id, parent: p.parent ?? null, name: p.name ?? null, ring, ground: p.ground ?? null,
      floors: p.floors.value, height: p.height.value, minHeight: p.minHeight ?? 0, facades: p.facades,
      metro: !!p.metro, entrance: p.entrance ?? null,
      look: { facade: {}, parts: [], ...Object.fromEntries(Object.entries(look).map(([key, field]) => [key, field.value])) } as unknown as Appearance,
    };
  });

  const pack: MapPackage = {
    meta, buildings, roads: [], paths: [], walls: [], markings: [], areas: [],
    objects: files.objects.objects ?? [], colliders: files.objects.colliders ?? {}, traffic: files.objects.traffic ?? [],
    interactables: files.events.interactables ?? [], npcs: files.events.npcs ?? [], quests: files.quests ?? [],
  };
  for (const f of features(files.roads, 'roads.geojson')) {
    const p = f.properties as Json;
    const line = f.geometry.coordinates;
    if (p.kind === 'road') pack.roads.push({ id: p.id, class: p.class, name: p.name, width: p.width, surface: p.surface, line });
    else if (p.kind === 'path') pack.paths.push({ id: p.id, width: p.width, line });
    else if (p.kind === 'wall') pack.walls.push({ class: p.class, line });
    else if (p.kind === 'marking') pack.markings.push({ type: p.type, width: p.width, color: p.color, line });
    else if (p.kind === 'area') pack.areas.push({ type: p.type, name: p.name, ring: open(line[0]) });
  }
  return pack;
}

export async function loadPackage(id: string, fetchJson: FetchJson): Promise<MapPackage> {
  need(SAFE_ID.test(id), `地圖代號不正確：${id}`);
  const get = (name: string) => fetchJson(`maps/${id}/${name}`);
  const [metadata, roads, buildings, appearance, objects, events] = await Promise.all([
    get('metadata.json'), get('roads.geojson'), get('buildings.geojson'),
    get('appearance.json'), get('objects.json'), get('events.json'),
  ]);
  // Optional files are listed, so a map without them never causes a failed request.
  const names: string[] = events.quests ?? [];
  need(Array.isArray(names) && names.every((n) => SAFE_FILE.test(n)), 'events.quests 必須是檔名清單');
  const quests = await Promise.all(names.map(get));
  return parsePackage({ metadata, roads, buildings, appearance, objects, events, quests });
}

export async function fetchJson(path: string): Promise<any> {
  const response = await fetch(new URL(path, document.baseURI));
  if (!response.ok) throw new MapError(`無法讀取 ${path}（${response.status}）`);
  return response.json();
}
