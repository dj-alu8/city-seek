import { describe, expect, it } from 'vitest';
import { parseBook } from '../src/quest/book';
import { problemsOf, solve } from '../src/quest/conditions';
import { generateQuests, polish } from '../src/quest/generate';
import { understand } from '../src/semantic';
import { loadPackage } from '../src/world/MapPackage';
import { readJson } from './maps';

const map = await loadPackage('taipei-demo', readJson);
const q = understand(map);
const book = parseBook(map.quests);
const options = { count: 6, rewards: book.souvenirs.filter((s) => s.pool).map((s) => s.id) };

describe('the quest generator', () => {
  it('gives the same quests for the same seed and others for another', () => {
    const a = generateQuests(q, { ...options, seed: 7 });
    expect(generateQuests(understand(map), { ...options, seed: 7 })).toEqual(a);
    expect(generateQuests(q, { ...options, seed: 8 })).not.toEqual(a);
  });

  it('only makes quests that are true, reachable and have one answer', () => {
    const clues = new Set<string>();
    for (let seed = 1; seed <= 25; seed++) {
      const quests = generateQuests(q, { ...options, seed });
      expect(quests.length, `seed ${seed}`).toBeGreaterThanOrEqual(4);
      expect(quests.some((x) => x.mode === 'chain')).toBe(true);
      for (const quest of quests) {
        expect(problemsOf(q, quest)).toEqual([]);
        for (const s of quest.stages) {
          if (!('target' in s)) continue;
          expect(solve(q, s).map((e) => e.id)).toEqual([s.target]);
          expect(s.hints).toHaveLength(3);
          clues.add(s.clue.replace(/「.*?」|\d+/g, '').slice(-9));
        }
      }
      expect(parseBook([{ schemaVersion: 1, souvenirs: book.souvenirs, quests }]).problems).toEqual([]);
    }
    expect(clues.size).toBeGreaterThan(20);
  });

  it('leaves alone what other quests already use', () => {
    const first = generateQuests(q, { ...options, seed: 3 }).flatMap((x) => x.stages.flatMap((s) => ('target' in s ? [s.target] : [])));
    const second = generateQuests(q, { ...options, seed: 3, avoid: first }).flatMap((x) => x.stages.flatMap((s) => ('target' in s ? [s.target] : [])));
    expect(second.filter((id) => first.includes(id))).toEqual([]);
  });

  it('takes nicer words only when they state the same facts', async () => {
    const quests = generateQuests(q, { ...options, seed: 1 });
    const clues = (list: typeof quests) => list.flatMap((x) => x.stages.map((s) => s.clue));
    expect(clues(await polish(q, quests, { rewrite: async (c) => `紙條上寫著：${c}` }))).toEqual(clues(quests).map((c) => `紙條上寫著：${c}`));
    expect(await polish(q, quests, { rewrite: async () => '往西走，第九棵樹。' })).toEqual(quests);
    expect(await polish(q, quests, { rewrite: async () => { throw new Error('offline'); } })).toEqual(quests);
  });
});
