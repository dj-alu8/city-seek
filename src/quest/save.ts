export const SAVE_VERSION = 1;

export interface QuestState { stage: number; hints: number; /** Hints used and wrong searches over the whole quest. */ hintsUsed: number; misses: number; done: boolean; night?: boolean }

/** Everything worth keeping between visits to one map. */
export interface SaveData {
  version: number;
  quests: Record<string, QuestState>;
  active: string | null;
  souvenirs: string[];
  landmarks: string[];
  achievements: string[];
  /** Explored cells of the city. */
  cells: string[];
  misses: number;
  player: { x: number; z: number; quarter: number } | null;
  hour: number | null;
}

export const emptySave = (): SaveData => ({
  version: SAVE_VERSION, quests: {}, active: null, souvenirs: [], landmarks: [], achievements: [], cells: [], misses: 0, player: null, hour: null,
});

const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === 'string'))] : []);
const count = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0);
const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Accepts whatever was stored, even by an older or broken version, and keeps the parts that make sense. */
export function parseSave(raw: string | null): SaveData {
  const save = emptySave();
  let data: any;
  try {
    data = JSON.parse(raw ?? 'null');
  } catch {
    return save;
  }
  if (data?.version !== SAVE_VERSION) return save;
  for (const [id, s] of Object.entries<any>(data.quests ?? {}))
    save.quests[id] = { stage: count(s?.stage), hints: count(s?.hints), hintsUsed: count(s?.hintsUsed), misses: count(s?.misses), done: s?.done === true, night: s?.night === true };
  save.active = typeof data.active === 'string' ? data.active : null;
  save.souvenirs = strings(data.souvenirs);
  save.landmarks = strings(data.landmarks);
  save.achievements = strings(data.achievements);
  save.cells = strings(data.cells);
  save.misses = count(data.misses);
  const p = data.player;
  if (real(p?.x) && real(p?.z) && [0, 1, 2, 3].includes(p.quarter)) save.player = { x: p.x, z: p.z, quarter: p.quarter };
  if (real(data.hour) && data.hour >= 0 && data.hour <= 24) save.hour = data.hour;
  return save;
}
