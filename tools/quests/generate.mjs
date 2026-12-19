// Writes treasure hunts made from the map itself to maps/<id>/quests.generated.json.
//   node tools/quests/generate.mjs [--map taipei-demo] [--seed 1] [--count 6] [--unlock 3] [--dry]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readJson, ROOT, withEngine } from './engine.mjs';

const OUT = 'quests.generated.json';
const { values } = parseArgs({ options: {
  map: { type: 'string', default: 'taipei-demo' }, seed: { type: 'string', default: '1' },
  count: { type: 'string', default: '6' }, unlock: { type: 'string', default: '3' }, dry: { type: 'boolean', default: false },
} });

await withEngine(async (load) => {
  const [{ loadPackage }, { understand }, { generateQuests }, { parseBook }] = await Promise.all(
    ['/src/world/MapPackage.ts', '/src/semantic/index.ts', '/src/quest/generate.ts', '/src/quest/book.ts'].map(load));
  const files = (await readJson(`maps/${values.map}/events.json`)).quests ?? [];
  const book = parseBook(await Promise.all(files.filter((f) => f !== OUT).map((f) => readJson(`maps/${values.map}/${f}`))));
  // The file being written may not exist yet, so the map is read without it.
  const map = await loadPackage(values.map, async (path) => (path.endsWith(OUT) ? { schemaVersion: 1 } : readJson(path)));
  const quests = generateQuests(understand(map), {
    seed: values.seed, count: Number(values.count), unlock: Number(values.unlock),
    rewards: book.souvenirs.filter((s) => s.pool).map((s) => s.id),
    avoid: book.quests.flatMap((q) => q.stages.map((s) => s.target).filter(Boolean)),
  });
  for (const q of quests) console.log(`${q.id}  ${q.title}\n${q.stages.map((s) => `   ${s.clue}\n      ${s.hints.join('\n      ')}`).join('\n')}`);
  if (quests.length < Number(values.count)) console.warn(`只有 ${quests.length} 個任務通過驗證`);
  if (values.dry) return;
  writeFileSync(resolve(ROOT, 'maps', values.map, OUT), `${JSON.stringify({ schemaVersion: 1, quests }, null, 1)}\n`);
  if (!files.includes(OUT)) console.warn(`記得把 "${OUT}" 加進 maps/${values.map}/events.json 的 quests`);
});
