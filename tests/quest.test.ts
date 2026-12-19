import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS } from '../src/character/Player';
import { CollisionWorld } from '../src/collision/CollisionWorld';
import { parseBook, type Quest, type SearchStage } from '../src/quest/book';
import { problemsOf, searchable, solve } from '../src/quest/conditions';
import { Explorer } from '../src/quest/Explorer';
import { QuestLog } from '../src/quest/QuestLog';
import { emptySave, parseSave } from '../src/quest/save';
import { understand } from '../src/semantic';
import { loadPackage } from '../src/world/MapPackage';
import { MAPS, readJson } from './maps';

const souvenir = { id: 's', name: '石頭', icon: 'coin', color: '#aabbcc', text: '一顆石頭。' };
const search = (target: string, hints = ['一', '二']) => ({ clue: '找找看。', hints, found: ['找到了。'], target, where: [{ is: 'nearest', to: 'x' }] });
const photo = { clue: '看照片。', hints: [], found: [], photo: { x: 10, z: 0, quarter: 1, hour: 12, span: 10 } };
const file = (quests: object[], more = {}) => ({ schemaVersion: 1, souvenirs: [souvenir], quests, ...more });
const quest = (id: string, stages: object[], more = {}) => ({ id, mode: stages.length > 1 ? 'chain' : stages[0] && 'photo' in stages[0] ? 'photo' : 'riddle', title: id, intro: '介紹', reward: 's', stages, ...more });

describe('quest files', () => {
  it('leaves out what is broken and says why', () => {
    const book = parseBook([
      file([
        quest('good', [search('a')]), quest('good', [search('b')]), quest('no-stage', [], { mode: 'riddle' }),
        quest('no-prize', [search('a')], { reward: 'nothing' }), quest('odd', [{ ...search('a'), where: [{ is: 'magic' }] }]),
        quest('short-chain', [search('a')], { mode: 'chain' }),
      ]),
      { schemaVersion: 99 }, null,
    ]);
    expect(book.quests.map((q) => q.id)).toEqual(['good']);
    expect(book.problems).toHaveLength(7);
  });

  it('lets a quest use a souvenir from another file', () => {
    const book = parseBook([{ schemaVersion: 1, quests: [quest('q', [search('a')])] }, file([])]);
    expect(book.problems).toEqual([]);
    expect(book.quests).toHaveLength(1);
  });
});

describe('playing', () => {
  const setup = () => parseBook([file([quest('one', [search('a')]), quest('chain', [search('a'), photo, search('b')], { unlock: 1 })], {
    achievements: [{ id: 'first', name: '一', text: '一', when: { stat: 'treasures', atLeast: 1 } }, { id: 'night', name: '夜', text: '夜', hidden: true, when: { stat: 'night', atLeast: 1 } }],
  })]);

  it('goes from clue to treasure, and opens hints one at a time', () => {
    const log = new QuestLog(setup(), emptySave());
    expect(log.search('a', 12)).toEqual({ kind: 'nothing' });
    expect(log.start('chain')).toBe(false);
    expect(log.start('one')).toBe(true);
    expect(log.hints).toEqual([]);
    expect([log.hint(), log.hint(), log.hint()]).toEqual(['一', '二', null]);
    expect(log.search('b', 12)).toEqual({ kind: 'nothing' });
    expect(log.award()).toEqual([]);
    expect(log.search('a', 12)).toMatchObject({ kind: 'treasure', isNew: true, souvenir: { id: 's' } });
    expect(log.award().map((a) => a.id)).toEqual(['first']);
    expect(log.award()).toEqual([]);
    expect(log.active).toBeNull();
    expect(log.start('one')).toBe(false);
    expect([log.stat('misses'), log.stat('firstTry'), log.stat('noHints')]).toEqual([1, 0, 0]);
    expect(log.unlocked(log.book.quests[1]!)).toBe(true);
  });

  it('runs a chain through a save and a reload, and checks the angle of a photo', () => {
    const save = emptySave();
    save.quests.one = { stage: 0, hints: 0, hintsUsed: 0, misses: 0, done: true };
    let log = new QuestLog(setup(), save);
    log.start('chain');
    log.hint();
    expect(log.search('a', 12)).toMatchObject({ kind: 'stage', stage: 1, of: 3 });
    expect(log.hints).toEqual([]);

    log = new QuestLog(setup(), parseSave(JSON.stringify(log.save)));
    expect(log.active?.id).toBe('chain');
    expect(log.stage).toHaveProperty('photo');
    expect(log.search('a', 12).kind).toBe('nothing');
    expect(log.compare(30, 0, 1, 12).kind).toBe('nothing');
    expect(log.compare(11, 1, 2, 12).kind).toBe('angle');
    expect(log.compare(11, 1, 1, 12).kind).toBe('stage');
    expect(log.search('b', 22)).toMatchObject({ kind: 'treasure', isNew: true });
    expect(log.award().map((a) => a.id)).toEqual(['first', 'night']);
  });

  it('survives damaged, outdated and foreign saves', () => {
    for (const raw of [null, '', '{', '[]', '{"version":0}', '{"version":1,"quests":{"one":null},"cells":[3],"player":{"x":"a"},"active":"gone","hour":99}']) {
      const log = new QuestLog(setup(), parseSave(raw));
      expect(log.active, String(raw)).toBeNull();
      expect(log.save.player).toBeNull();
      expect(log.save.hour).toBeNull();
    }
    const beyond = parseSave('{"version":1,"active":"one","quests":{"one":{"stage":7}}}');
    expect(new QuestLog(setup(), beyond).stage).toMatchObject({ target: 'a' });
  });
});

for (const id of MAPS)
  describe(`quests of ${id}`, async () => {
    const map = await loadPackage(id, readJson);
    const q = understand(map);
    const book = parseBook(map.quests);

    it('are all readable, true to the map, reachable and unambiguous', () => {
      expect(book.problems).toEqual([]);
      expect(book.quests.flatMap((quest) => problemsOf(q, quest))).toEqual([]);
    });

    it('can all be unlocked in some order', () => {
      let done = 0;
      let left: Quest[] = book.quests;
      while (left.some((o) => o.unlock <= done)) {
        const open = left.filter((o) => o.unlock <= done);
        done += open.length;
        left = left.filter((o) => !open.includes(o));
      }
      expect(left.map((o) => o.id)).toEqual([]);
    });

    it('have landmarks within reach and achievements that can be earned', () => {
      const save = emptySave();
      const explorer = new Explorer(q.reach, book.landmarks, save);
      q.reach.each((x, z) => void explorer.visit(x, z));
      expect(save.landmarks.sort()).toEqual(book.landmarks.map((l) => l.id).sort());
      expect(explorer.share).toBe(1);
      const log = new QuestLog(book, save, () => explorer.share);
      for (const o of book.quests) save.quests[o.id] = { stage: 0, hints: 0, hintsUsed: 0, misses: 0, done: true, night: true };
      save.misses = 1000;
      log.award();
      expect(book.achievements.filter((a) => !save.achievements.includes(a.id)).map((a) => a.id)).toEqual([]);
    });
  });

describe('judging clues against the map', async () => {
  const map = await loadPackage('taipei-demo', readJson);
  const q = understand(map);
  const book = parseBook(map.quests);
  const tree = book.quests.find((o) => o.mode === 'riddle' && (o.stages[0] as SearchStage).where[0]!.is === 'nth')!;
  const change = (edit: (s: any) => void) => {
    const copy = structuredClone(tree);
    edit(copy.stages[0]);
    return problemsOf(q, copy).join();
  };

  it('finds exactly one answer for a fair clue', () => {
    const stage = tree.stages[0] as SearchStage;
    expect(solve(q, stage).map((e) => e.id)).toEqual([stage.target]);
  });

  it('rejects a wrong count, a vague clue and a missing place', () => {
    expect(change((s) => (s.where[0].n = 4))).toContain('條件與場景不符');
    expect(change((s) => (s.where = [{ is: 'distance', from: s.where[0].from, max: 60 }]))).toContain('答案不唯一');
    expect(change((s) => (s.target = 'tree:999,999'))).toContain('地圖上沒有');
  });

  it('rejects a treasure nobody can walk to', () => {
    const far = q.world.ofType('tree').find((e) => Math.hypot(e.x, e.z) > map.meta.radius + 5)!;
    expect(searchable(q, far)).toBe(false);
    expect(change((s) => (s.target = far.id))).toContain('無法靠近');
  });

  it('finds every answer by walking there with the real collision', () => {
    const world = CollisionWorld.fromPackage(map);
    for (const o of book.quests) for (const s of o.stages) if ('target' in s) {
      const [x, z] = q.approach(q.world.get(s.target)!, 2.5)[0]!;
      expect(world.free(x, z, PLAYER_RADIUS), o.id).toBe(true);
    }
  });
});
