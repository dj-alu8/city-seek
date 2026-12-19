import { bearing, offDirection, project, type Direction, type SpatialQuery } from '../semantic/SpatialQuery';
import { kindOf } from '../semantic/kinds';
import type { Entity } from '../semantic/SemanticWorld';
import { nearestSpot, searchSpots } from './spots';
import type { Condition, Quest, SearchStage, Shot } from './book';

/**
 * How generously a condition is read. The answer has to fit the strict reading, while anything that fits the loose one
 * counts as a rival: players judge by eye, so a near miss would make the riddle unfair.
 */
type Reading = 'strict' | 'loose';
const DEG = Math.PI / 180;

/** How a line's two ends relate to a direction: +1 when following it forwards leads that way. */
function headingAlong(points: readonly [number, number][], toward: Direction): 1 | -1 {
  const [a, b] = [points[0]!, points[points.length - 1]!];
  return offDirection(bearing({ x: a[0], z: a[1] }, { x: b[0], z: b[1] }), toward) < Math.PI / 2 ? 1 : -1;
}

/** Things of a type along a line, in the order someone meets them walking from a starting point in one direction. */
export function inOrder(q: SpatialQuery, type: string, c: { along: string; from: string; toward: Direction; width: number }): { entity: Entity; ahead: number }[] {
  const points = q.world.get(c.along)?.shape?.points;
  const from = q.world.get(c.from);
  if (!points || !from) return [];
  const sign = headingAlong(points, c.toward);
  const start = project(points, from.x, from.z).s;
  return q.along(points, c.width, type)
    .map((f) => ({ entity: f.entity, ahead: (f.s - start) * sign }))
    .filter((f) => f.ahead > 1 && f.entity.id !== c.from)
    .sort((a, b) => a.ahead - b.ahead);
}

export function holds(q: SpatialQuery, c: Condition, e: Entity, reading: Reading): boolean {
  const strict = reading === 'strict';
  const ref = (id: string) => q.world.get(id);
  switch (c.is) {
    case 'distance': {
      const from = ref(c.from);
      if (!from) return false;
      const d = q.world.distance(from, e.x, e.z);
      const slack = strict ? 1 : 1.25;
      return d >= (c.min ?? 0) / slack && d <= (c.max ?? Infinity) * slack;
    }
    case 'direction': {
      const from = ref(c.from);
      return !!from && from !== e && offDirection(bearing(from, e), c.toward) <= (strict ? 16 : 32) * DEG;
    }
    case 'nearest': {
      const to = ref(c.to);
      if (!to || to === e) return false;
      const d = q.world.distance(to, e.x, e.z);
      const best = Math.min(...q.world.ofType(e.type).filter((o) => o !== to).map((o) => q.world.distance(to, o.x, o.z)));
      return strict ? d <= best : d <= best * 1.18 + 0.5;
    }
    case 'nth': {
      // Anyone counting might be unsure about things standing well off the line or almost side by side.
      const order = inOrder(q, e.type, c);
      const k = order.findIndex((f) => f.entity === e);
      if (k !== c.n - 1) return false;
      if (!strict) return true;
      const apart = order.slice(0, k + 2).every((f, i) => !i || f.ahead - order[i - 1]!.ahead > 1.5);
      const wider = inOrder(q, e.type, { ...c, width: c.width * 1.35 }).filter((f) => f.ahead <= order[k]!.ahead).length;
      return apart && wider === k + 1;
    }
    case 'between': {
      const [a, b] = [ref(c.a), ref(c.b)];
      return !!a && !!b && q.between(a, b, strict ? c.width : c.width * 1.4, e.type).some((f) => f.entity === e);
    }
    case 'beside':
      return q.near(e.x, e.z, strict ? c.within : c.within * 1.3, c.type).some((n) => n.entity !== e && (!c.tag || n.entity.tags.includes(c.tag)));
  }
}

/** Everything a careful player could take for the answer. */
export function solve(q: SpatialQuery, stage: Pick<SearchStage, 'target' | 'where'>): Entity[] {
  const target = q.world.get(stage.target);
  if (!target) return [];
  return q.world.ofType(target.type).filter((e) =>
    // A clue may say "a café", so shops only compete with their own trade.
    (e.type !== 'storefront' || e.label === target.label) && stage.where.every((c) => holds(q, c, e, 'loose')));
}

/** Where the treasure answers the search button: the spot must be reachable and win against its neighbours. */
export function searchable(q: SpatialQuery, target: Entity): boolean {
  const radius = kindOf(target.type).search;
  if (!radius || !target.interactable) return false;
  const spots = searchSpots(q);
  return q.approach(target, radius * 0.9).some(([x, z]) => {
    const spot = nearestSpot(x, z, spots);
    if (spot?.entity !== target) return false;
    const d = Math.hypot(spot.x - x, spot.z - z) / spot.radius;
    return q.world.map.interactables.every((t) => Math.hypot(t.x - x, t.z - z) / t.radius > d);
  });
}

export function shotIsReachable(q: SpatialQuery, shot: Shot): boolean {
  return q.reach.spots(shot.x, shot.z, 1.5).length > 0;
}

/** Why a quest cannot be played fairly on this map. An empty list means it is solvable, reachable and has one answer. */
export function problemsOf(q: SpatialQuery, quest: Quest): string[] {
  const problems: string[] = [];
  quest.stages.forEach((stage, i) => {
    const say = (message: string) => problems.push(`${quest.id} 第 ${i + 1} 階段：${message}`);
    if ('photo' in stage) {
      if (!shotIsReachable(q, stage.photo)) say('拍攝位置走不到');
      return;
    }
    const target = q.world.get(stage.target);
    if (!target) return say(`地圖上沒有 ${stage.target}`);
    if (!searchable(q, target)) say('藏寶位置無法靠近或搜尋');
    const broken = stage.where.filter((c) => !holds(q, c, target, 'strict'));
    if (broken.length) say(`條件與場景不符：${broken.map((c) => c.is).join('、')}`);
    const rivals = solve(q, stage).filter((e) => e !== target);
    if (rivals.length) say(`答案不唯一，還有 ${rivals.map((e) => e.id).join('、')}`);
  });
  return problems;
}
