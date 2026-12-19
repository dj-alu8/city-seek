import type { Direction } from '../semantic/SpatialQuery';
import { DIRECTIONS } from '../semantic/SpatialQuery';

export const QUEST_SCHEMA = 1;

export type Mode = 'riddle' | 'photo' | 'chain';
export const MODE_ZH: Record<Mode, string> = { riddle: '文字謎題', photo: '照片尋寶', chain: '連鎖尋寶' };

/** One fact a clue states, written so the game can check it. References are ids from the semantic world. */
export type Condition =
  | { is: 'distance'; from: string; min?: number; max?: number }
  | { is: 'direction'; from: string; toward: Direction }
  | { is: 'nearest'; to: string }
  | { is: 'nth'; along: string; from: string; toward: Direction; n: number; width: number }
  | { is: 'between'; a: string; b: string; width: number }
  | { is: 'beside'; type: string; tag?: string; within: number };

/** Where a photo was taken: the spot the player stood on and the camera's quarter turn. */
export interface Shot { x: number; z: number; quarter: number; hour: number; /** Metres across the picture. */ span: number }

interface StageBase { clue: string; hints: string[]; /** Shown when this stage is solved. */ found: string[] }
export interface SearchStage extends StageBase { target: string; /** Everything the clue says about the target. */ where: Condition[] }
export interface PhotoStage extends StageBase { photo: Shot }
export type Stage = SearchStage | PhotoStage;

export interface Quest {
  id: string;
  mode: Mode;
  title: string;
  intro: string;
  difficulty: 1 | 2 | 3;
  /** Treasures needed before this quest shows up. */
  unlock: number;
  stages: Stage[];
  /** Souvenir id. */
  reward: string;
  generated: boolean;
}

export interface Souvenir { id: string; name: string; icon: string; color: string; text: string; /** May be handed out by generated quests. */ pool: boolean }
export const STATS = ['treasures', 'riddles', 'photos', 'chains', 'souvenirs', 'landmarks', 'explored', 'misses', 'firstTry', 'noHints', 'night'] as const;
export type Stat = (typeof STATS)[number];
export interface Achievement { id: string; name: string; text: string; hidden: boolean; when: { stat: Stat; atLeast: number } }
export interface Landmark { id: string; name: string; text: string; x: number; z: number; radius: number }

export interface QuestBook { souvenirs: Souvenir[]; achievements: Achievement[]; landmarks: Landmark[]; quests: Quest[]; problems: string[] }

type Json = Record<string, any>;

const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(text);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

class Bad extends Error {}
function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Bad(message);
}

function condition(c: Json): Condition {
  const compass = () => need(DIRECTIONS.includes(c.toward), `方位不正確：${c.toward}`);
  switch (c?.is) {
    case 'distance': need(text(c.from) && (num(c.min) || num(c.max)), 'distance 條件不完整'); break;
    case 'direction': need(text(c.from), 'direction 條件不完整'); compass(); break;
    case 'nearest': need(text(c.to), 'nearest 條件不完整'); break;
    case 'nth': need(text(c.along) && text(c.from) && num(c.width) && Number.isInteger(c.n) && c.n > 0, 'nth 條件不完整'); compass(); break;
    case 'between': need(text(c.a) && text(c.b) && num(c.width), 'between 條件不完整'); break;
    case 'beside': need(text(c.type) && num(c.within), 'beside 條件不完整'); break;
    default: throw new Bad(`不認識的條件：${c?.is}`);
  }
  return c as Condition;
}

function stage(s: Json): Stage {
  need(text(s?.clue), '階段缺少線索');
  const base = { clue: s.clue, hints: s.hints ?? [], found: s.found ?? [] };
  need(texts(base.hints) && texts(base.found), '提示或發現文字不正確');
  if (s.photo) {
    const p = s.photo;
    need(num(p.x) && num(p.z) && num(p.hour) && num(p.span) && p.span > 2 && [0, 1, 2, 3].includes(p.quarter), '照片的拍攝資料不完整');
    return { ...base, photo: { x: p.x, z: p.z, quarter: p.quarter, hour: p.hour, span: p.span } };
  }
  need(text(s.target), '階段缺少藏寶位置');
  need(Array.isArray(s.where) && s.where.length, '階段缺少可驗證的條件');
  return { ...base, target: s.target, where: s.where.map(condition) };
}

/** Reads quest files. A broken quest is left out and reported, so one mistake never costs the player the others. */
export function parseBook(files: readonly unknown[]): QuestBook {
  const book: QuestBook = { souvenirs: [], achievements: [], landmarks: [], quests: [], problems: [] };
  const seen = new Set<string>();
  const read = (kind: string, list: unknown, add: (item: Json) => void) => {
    if (!Array.isArray(list)) return;
    for (const item of list)
      try {
        need(text(item?.id), '缺少 id');
        need(!seen.has(`${kind}/${item.id}`), 'id 重複');
        add(item);
        seen.add(`${kind}/${item.id}`);
      } catch (error) {
        if (!(error instanceof Bad)) throw error;
        book.problems.push(`${kind} ${item?.id ?? '?'}：${error.message}`);
      }
  };
  const good = files.filter((f): f is Json => {
    const ok = (f as Json)?.schemaVersion === QUEST_SCHEMA;
    if (!ok) book.problems.push(`尋寶檔案的格式版本不符：需要 ${QUEST_SCHEMA}`);
    return ok;
  });
  for (const f of good) {
    read('souvenir', f.souvenirs, (s) => {
      need(text(s.name) && text(s.icon) && text(s.text) && /^#[0-9a-f]{6}$/i.test(s.color), '紀念品資料不完整');
      book.souvenirs.push({ id: s.id, name: s.name, icon: s.icon, color: s.color, text: s.text, pool: !!s.pool });
    });
    read('achievement', f.achievements, (a) => {
      need(text(a.name) && text(a.text) && STATS.includes(a.when?.stat) && num(a.when.atLeast), '成就資料不完整');
      book.achievements.push({ id: a.id, name: a.name, text: a.text, hidden: !!a.hidden, when: a.when });
    });
    read('landmark', f.landmarks, (l) => {
      need(text(l.name) && text(l.text) && num(l.x) && num(l.z) && num(l.radius), '地標資料不完整');
      book.landmarks.push({ id: l.id, name: l.name, text: l.text, x: l.x, z: l.z, radius: l.radius });
    });
  }
  // After every file's souvenirs are known, so a quest can hand out one defined elsewhere.
  for (const f of good)
    read('quest', f.quests, (q) => {
      need(text(q.title) && text(q.intro) && q.mode in MODE_ZH, '任務資料不完整');
      need(Array.isArray(q.stages) && q.stages.length, '任務沒有階段');
      need(q.mode === 'chain' ? q.stages.length > 1 : q.stages.length === 1, '階段數與模式不符');
      need(q.mode !== 'photo' || q.stages[0].photo, '照片尋寶沒有照片');
      need(book.souvenirs.some((s) => s.id === q.reward), `找不到紀念品：${q.reward}`);
      book.quests.push({
        id: q.id, mode: q.mode, title: q.title, intro: q.intro, difficulty: [1, 2, 3].includes(q.difficulty) ? q.difficulty : 1,
        unlock: num(q.unlock) ? q.unlock : 0, stages: q.stages.map(stage), reward: q.reward, generated: !!q.generated,
      });
    });
  return book;
}
