import { Explorer } from './Explorer';
import { parseBook, type Achievement, type Landmark, type Quest } from './book';
import { problemsOf } from './conditions';
import { QuestLog } from './QuestLog';
import { emptySave, parseSave, type SaveData } from './save';
import { searchSpots } from './spots';
import type { Hunting } from '../interaction/Interactions';
import type { SpatialQuery } from '../semantic/SpatialQuery';
import { saveKey, storage } from '../core/storage';

/** The treasure hunt on one map: its quests, the player's progress and where both are kept. */
export class Hunt {
  save!: SaveData;
  log!: QuestLog;
  explorer!: Explorer;
  private key: string;
  private written = '';

  constructor(readonly query: SpatialQuery) {
    const { map } = query.world;
    this.key = saveKey(map.meta.id);
    this.use(parseSave(storage.get(this.key)), map.quests);
    for (const p of this.log.book.problems) console.warn(`尋寶資料：${p}`);
  }

  /** A map without quests is still a fine place to walk around in. */
  get empty(): boolean {
    return !this.log.book.quests.length;
  }

  /** What the player can search or compare right now. */
  get offers(): Hunting | null {
    const { stage } = this.log;
    if (!stage) return null;
    return 'photo' in stage ? { spots: [], photo: true } : { spots: searchSpots(this.query), photo: false };
  }

  /** Call as the player moves. */
  visit(x: number, z: number): { landmarks: Landmark[]; achievements: Achievement[] } {
    const before = this.save.cells.length;
    const landmarks = this.explorer.visit(x, z);
    const changed = landmarks.length || this.save.cells.length !== before;
    return { landmarks, achievements: changed ? this.log.award() : [] };
  }

  /** Writes the progress if anything changed. */
  store(): void {
    const text = JSON.stringify(this.save);
    if (text !== this.written && storage.set(this.key, text)) this.written = text;
  }

  reset(): void {
    this.use(emptySave(), null);
    this.store();
  }

  /** Swaps the generated quests for new ones, keeping everything made by hand. */
  regenerate(quests: readonly Quest[]): void {
    const { book } = this.log;
    book.quests = [...book.quests.filter((q) => !q.generated), ...quests.filter((q) => !problemsOf(this.query, q).length)];
    this.log = new QuestLog(book, this.save, () => this.explorer.share);
  }

  private use(save: SaveData, files: readonly unknown[] | null): void {
    const book = files ? parseBook(files) : this.log.book;
    this.save = save;
    this.explorer = new Explorer(this.query.reach, book.landmarks, save);
    this.log = new QuestLog(book, save, () => this.explorer.share);
  }
}

