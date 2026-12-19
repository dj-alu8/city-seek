import { pick, seeded, shuffle, type Rng } from '../core/rng';
import { KINDS, kindOf, numeral, TRADES } from '../semantic/kinds';
import type { Entity } from '../semantic/SemanticWorld';
import { DIRECTION_ZH, directionOf, project, type SpatialQuery } from '../semantic/SpatialQuery';
import type { Condition, Quest, SearchStage } from './book';
import { holds, inOrder, problemsOf, searchable, solve } from './conditions';

export interface GenerateOptions {
  /** The same seed on the same map always gives the same quests. */
  seed: number | string;
  count: number;
  /** Souvenir ids to hand out. */
  rewards: readonly string[];
  /** Entity ids that other quests already use. */
  avoid?: readonly string[];
  /** Treasures needed before these quests show up. */
  unlock?: number;
}

/** Something a clue can start from, and how to say it. */
interface Anchor { entity: Entity; say: string }
/** A statement about the target: the words and the same thing as rules the game can check. */
interface Fact { clue: string; where: Condition[]; difficulty: 1 | 2 }

const FAR = 60;
const TO_WALL = 12;
const MAX_COUNT = 6;
/** On wider roads nobody sees both sides well enough to count. */
const SMALL_ROAD = 8;

const INTROS = [
  '紙條摺得很小，塞在筆記本的封套裡。',
  '字跡很陌生，不過寫的都是這附近的東西。',
  '有人把這一頁撕下來，又小心地貼了回去。',
  '紙的背面畫了一個小小的叉，正面只有幾行字。',
];
const NOTES = ['藏著一張對摺的紙條。', '夾著一張紙條，是同一個人的字。', '有一張捲起來的紙條。'];
const FINDS = ['藏著一個小盒子。', '有個用報紙包好的東西。', '躺著一個小布袋。'];

const one = (e: Entity) => `一${kindOf(e.type).unit}${e.label}`;
const near = (a: Entity, b: Entity) => Math.hypot(a.x - b.x, a.z - b.z);

/** Landmarks and one-of-a-kind things whose name can only mean one place. */
function anchorsOf(q: SpatialQuery): Anchor[] {
  const { all } = q.world;
  // A park or a building has no single point to measure from.
  const wide = all.filter((e) => e.shape && e.name).map((e) => e.name!);
  const found: Anchor[] = [];
  for (const entity of all) {
    if (entity.shape || entity.type === 'storefront') continue;
    const say = entity.name ?? (q.world.ofType(entity.type).length === 1 && entity.tags.includes('rare') ? entity.label : null);
    if (!say || !(entity.landmark || entity.type === 'place' || !entity.name) || wide.some((w) => w.includes(say))) continue;
    if (all.some((o) => o !== entity && o.name === say && near(o, entity) > TO_WALL)) continue;
    if (!found.some((f) => f.say === say) && q.approach(entity, 4).length) found.push({ entity, say });
  }
  return found;
}

/** Everything worth saying about a target, seen from one anchor. */
function factsFor(q: SpatialQuery, target: Entity, from: Anchor, anchors: readonly Anchor[]): Fact[] {
  const facts: Fact[] = [];
  const { unit } = kindOf(target.type);
  const away = q.world.distance(from.entity, target.x, target.z);
  const { direction } = q.relation(from.entity, target);
  facts.push({ clue: `找出離${from.say}最近的那${unit}${target.label}。`, where: [{ is: 'nearest', to: from.entity.id }], difficulty: 1 });

  if (away > 9) {
    const metres = Math.round(away / 5) * 5;
    const where: Condition[] = [
      { is: 'direction', from: from.entity.id, toward: direction },
      { is: 'distance', from: from.entity.id, min: +(metres * 0.8).toFixed(1), max: +(metres * 1.2).toFixed(1) },
    ];
    const clue = `在${from.say}的${DIRECTION_ZH[direction]}方，大約 ${metres} 公尺的地方，有${one(target)}`;
    facts.push({ clue: `${clue}。`, where, difficulty: 1 });
    const beside = q.near(target.x, target.z, 3.5, (e) => e !== target && e.type !== target.type && !e.shape && !!KINDS[e.type]?.tags?.some((t) => t === 'street' || t === 'rare'))[0];
    if (beside) facts.push({ clue: `${clue}，旁邊還有${one(beside.entity)}。`, where: [...where, { is: 'beside', type: beside.entity.type, within: 4 }], difficulty: 1 });
  }

  for (const b of anchors) {
    const length = near(from.entity, b.entity);
    if (b === from || length < 15 || length > FAR || near(b.entity, target) > length) continue;
    facts.push({ clue: `在${from.say}和${b.say}之間，有${one(target)}。`, where: [{ is: 'between', a: from.entity.id, b: b.entity.id, width: 10 }], difficulty: 2 });
  }

  for (const line of [...q.world.ofType('wall'), ...q.world.ofType('road')]) {
    const nth = counted(q, target, from, line);
    if (nth) facts.push(nth);
  }
  return facts;
}

/** 「沿著圍牆往東走，第三棵樹」. Only along lines that are straight, so one direction describes the whole way. */
function counted(q: SpatialQuery, target: Entity, { entity: from, say }: Anchor, line: Entity): Fact | null {
  const { points } = line.shape!;
  const [a, b] = [points[0]!, points[points.length - 1]!];
  const direct = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const start = project(points, from.x, from.z);
  const length = points.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - points[i - 1]![0], p[1] - points[i - 1]![1]) : 0), 0);
  if (start.distance > TO_WALL || direct < length * 0.97 || start.s <= 0 || start.s >= length) return null;

  let width = 8;
  let route = '旁邊的圍牆';
  if (line.type === 'wall') {
    // 「旁邊的圍牆」 has to mean this one.
    if (q.world.ofType('wall').some((w) => w !== line && q.world.distance(w, from.x, from.z) < start.distance + 4)) return null;
  } else {
    const road = q.world.map.roads.find((r) => `road:${r.id}` === line.id);
    if (!road || !line.name || road.width > SMALL_ROAD) return null;
    width = road.width / 2 + 3;
    route = line.name;
  }
  const forward = project(points, target.x, target.z).s > start.s;
  const toward = directionOf(forward ? Math.atan2(b[0] - a[0], a[1] - b[1]) : Math.atan2(a[0] - b[0], b[1] - a[1]));
  const c = { along: line.id, from: from.id, toward, width };
  const n = inOrder(q, target.type, c).findIndex((f) => f.entity === target) + 1;
  if (n < 2 || n > MAX_COUNT) return null;
  const { unit } = kindOf(target.type);
  return {
    clue: `從${say}出發，沿著${route}往${DIRECTION_ZH[toward]}走，${line.type === 'road' ? '路的兩側都算，' : ''}數到第${numeral(n)}${unit}${target.label}。`,
    where: [{ is: 'nth', ...c, n }], difficulty: 2,
  };
}

/** From a nudge to nearly the answer, each one measured on the map. */
function hintsFor(q: SpatialQuery, target: Entity, from: Anchor): string[] {
  const metres = Math.max(5, Math.round(q.world.distance(from.entity, target.x, target.z) / 5) * 5);
  const { direction } = q.relation(from.entity, target);
  const shop = q.near(target.x, target.z, 12, (e) => e.type === 'storefront' && e !== target && !!e.name)[0]?.entity;
  const other = q.near(target.x, target.z, 8, (e) => e !== target && e.type !== target.type && !e.shape && !!KINDS[e.type]?.tags?.includes('street'))[0]?.entity;
  const [east, south] = [Math.round(target.x - from.entity.x), Math.round(target.z - from.entity.z)];
  const parts = [east && `往${east > 0 ? '東' : '西'} ${Math.abs(east)} 公尺`, south && `往${south > 0 ? '南' : '北'} ${Math.abs(south)} 公尺`].filter(Boolean);
  return [
    `先找到${from.say}。小地圖邊緣的 N 是北方，目標在${DIRECTION_ZH[direction]}邊，離那裡 ${metres} 公尺左右。`,
    shop ? `附近有一間店，招牌寫著「${shop.name}」。` : other ? `它的附近還有${one(other)}。` : `把視角轉一轉，${target.label}可能被擋住了。`,
    `從${from.say}算起，${parts.join('、') || '就在旁邊'}。走到${target.label}旁邊再搜尋。`,
  ];
}

interface Made { stage: SearchStage; target: Entity; difficulty: 1 | 2 }

function makeStage(q: SpatialQuery, rng: Rng, from: Anchor, anchors: readonly Anchor[], used: ReadonlySet<string>, last: boolean): Made | null {
  // The kind of thing comes first, or trees and lamps, which are everywhere, would be the answer nearly every time.
  const types = new Map<string, Entity[]>();
  for (const { entity: e } of q.near(from.entity.x, from.entity.z, FAR, (e) => e.interactable && e.type !== 'place')) {
    if (used.has(e.id) || e === from.entity || e.label === from.entity.label) continue;
    const key = e.type === 'storefront' ? e.label : e.type;
    types.set(key, [...(types.get(key) ?? []), e]);
  }
  for (const type of shuffle(rng, [...types.keys()]))
    for (const target of shuffle(rng, types.get(type)!).slice(0, 12)) {
      if (!searchable(q, target)) continue;
      // Counting along a street is more of a hunt than pacing out a distance, so those clues go first.
      for (const fact of shuffle(rng, factsFor(q, target, from, anchors)).sort((a, b) => b.difficulty - a.difficulty)) {
        if (!fact.where.every((c) => holds(q, c, target, 'strict'))) continue;
        const answers = solve(q, { target: target.id, where: fact.where });
        if (answers.length !== 1 || answers[0] !== target) continue;
        return {
          target, difficulty: fact.difficulty,
          stage: {
            clue: fact.clue, hints: hintsFor(q, target, from), target: target.id, where: fact.where,
            found: [`${kindOf(target.type).hide ?? '旁邊'}${pick(rng, last ? FINDS : NOTES)}`],
          },
        };
      }
    }
  return null;
}

/** Makes quests out of what stands on the map. Whatever cannot be proven solvable, reachable and unique is thrown away. */
export function generateQuests(q: SpatialQuery, { seed, count, rewards, avoid = [], unlock = 0 }: GenerateOptions): Quest[] {
  const rng = seeded(`quest/${q.world.map.meta.id}/${seed}`);
  const anchors = anchorsOf(q);
  const used = new Set(avoid);
  const prizes = shuffle(rng, rewards);
  const starts: Anchor[] = [];
  const quests: Quest[] = [];
  if (!prizes.length) return quests;
  for (const start of shuffle(rng, anchors)) {
    if (quests.length >= count) break;
    // An exit and the sign beside it are the same place to anyone walking there.
    if (starts.some((s) => near(s.entity, start.entity) < TO_WALL)) continue;
    const length = quests.length % 3 === 2 ? 2 + Math.floor(rng() * 2) : 1;
    const made: Made[] = [];
    let from = start;
    for (let i = 0; i < length; i++) {
      const next = makeStage(q, rng, from, anchors, new Set([...used, ...made.map((m) => m.target.id)]), i === length - 1);
      if (!next) break;
      made.push(next);
      from = { entity: next.target, say: `這${kindOf(next.target.type).unit}${next.target.label}` };
    }
    if (made.length < length) continue;
    const chain = length > 1;
    const quest: Quest = {
      id: `gen-${seed}-${quests.length + 1}`, mode: chain ? 'chain' : 'riddle',
      title: chain ? `${start.say}的${length === 2 ? '兩' : numeral(length)}張紙條` : `${start.say}附近的${made[0]!.target.label}`,
      intro: pick(rng, INTROS), difficulty: chain ? 3 : made[0]!.difficulty, unlock,
      stages: made.map((m) => m.stage), reward: prizes[quests.length % prizes.length]!, generated: true,
    };
    if (problemsOf(q, quest).length) continue;
    for (const m of made) used.add(m.target.id);
    starts.push(start);
    quests.push(quest);
  }
  return quests;
}

/** Puts a clue into nicer words, for instance with a language model while the map is being prepared. */
export interface ClueRewriter {
  rewrite(clue: string, quest: Quest): Promise<string>;
}

/** The parts of a clue that carry its meaning: names, counts and directions. */
function facts(q: SpatialQuery, clue: string): string {
  const words = new Set([...Object.values(KINDS).map((k) => k.label), ...Object.values(TRADES), ...q.world.all.flatMap((e) => e.name ?? [])]);
  let rest = clue;
  const found: string[] = [];
  for (const w of [...words].sort((a, b) => b.length - a.length))
    while (rest.includes(w)) {
      found.push(w);
      rest = rest.replace(w, '|');
    }
  return [...found, ...(rest.match(/\d+|第[一二三四五六七八九十]+|[東西]?[南北]|[東西]|最近|之間/g) ?? [])].sort().join(' ');
}

/** Rewrites the clues, keeping the original wherever the new text would state different facts. */
export async function polish(q: SpatialQuery, quests: readonly Quest[], rewriter: ClueRewriter): Promise<Quest[]> {
  return Promise.all(quests.map(async (quest) => ({
    ...quest,
    stages: await Promise.all(quest.stages.map(async (stage) => {
      const clue = (await rewriter.rewrite(stage.clue, quest).catch(() => '')).trim();
      return clue && facts(q, clue) === facts(q, stage.clue) ? { ...stage, clue } : stage;
    })),
  })));
}
