import { STATS, type Achievement, type PhotoStage, type Quest, type QuestBook, type SearchStage, type Souvenir, type Stage, type Stat } from './book';
import type { QuestState, SaveData } from './save';

export type Outcome =
  | { kind: 'nothing' }
  | { kind: 'angle' }
  | { kind: 'stage'; found: string[]; stage: number; of: number }
  | { kind: 'treasure'; quest: Quest; found: string[]; souvenir: Souvenir; isNew: boolean };

/** How exactly the player has to stand where a photo was taken. */
export const PHOTO_REACH = 3.5;

const isNight = (hour: number) => hour < 5.5 || hour >= 18.5;

/** The rules of the hunt. It knows nothing about the screen: it changes the save and says what happened. */
export class QuestLog {
  constructor(readonly book: QuestBook, readonly save: SaveData, private explored: () => number = () => 0) {
    // A save may be older than the quests it talks about.
    const active = this.active;
    if (!active || this.state(active).done) save.active = null;
    for (const q of book.quests) {
      const s = save.quests[q.id];
      if (s && s.stage >= q.stages.length) Object.assign(s, { stage: 0, hints: 0 });
    }
  }

  get active(): Quest | null {
    return this.book.quests.find((q) => q.id === this.save.active) ?? null;
  }

  get stage(): Stage | null {
    const q = this.active;
    return q ? q.stages[this.state(q).stage]! : null;
  }

  state(q: Quest): Readonly<QuestState> {
    return this.save.quests[q.id] ?? { stage: 0, hints: 0, hintsUsed: 0, misses: 0, done: false };
  }

  unlocked(q: Quest): boolean {
    return this.stat('treasures') >= q.unlock || !!this.save.quests[q.id];
  }

  start(id: string): boolean {
    const q = this.book.quests.find((o) => o.id === id);
    if (!q || !this.unlocked(q) || this.state(q).done) return false;
    this.save.quests[id] ??= { stage: 0, hints: 0, hintsUsed: 0, misses: 0, done: false };
    this.save.active = id;
    return true;
  }

  /** Puts the current quest aside; its progress stays. */
  pause(): void {
    this.save.active = null;
  }

  /** Hints already opened for the current stage. */
  get hints(): string[] {
    const q = this.active;
    return q ? this.stage!.hints.slice(0, this.state(q).hints) : [];
  }

  hint(): string | null {
    const q = this.active;
    const s = q && this.save.quests[q.id];
    if (!s || s.hints >= this.stage!.hints.length) return null;
    s.hints++;
    s.hintsUsed++;
    return this.stage!.hints[s.hints - 1]!;
  }

  search(entity: string, hour: number): Outcome {
    const stage = this.stage;
    if (!stage || 'photo' in stage) return { kind: 'nothing' };
    return (stage as SearchStage).target === entity ? this.solved(hour) : this.miss('nothing');
  }

  compare(x: number, z: number, quarter: number, hour: number): Outcome {
    const stage = this.stage;
    if (!stage || !('photo' in stage)) return { kind: 'nothing' };
    const { photo } = stage as PhotoStage;
    if (Math.hypot(photo.x - x, photo.z - z) > PHOTO_REACH) return this.miss('nothing');
    return photo.quarter === quarter ? this.solved(hour) : this.miss('angle');
  }

  stat(name: Stat): number {
    const done = this.book.quests.filter((q) => this.state(q).done);
    switch (name) {
      case 'treasures': return done.length;
      case 'riddles': return done.filter((q) => q.mode === 'riddle').length;
      case 'photos': return done.filter((q) => q.mode === 'photo').length;
      case 'chains': return done.filter((q) => q.mode === 'chain').length;
      case 'souvenirs': return this.book.souvenirs.filter((s) => this.save.souvenirs.includes(s.id)).length;
      case 'landmarks': return this.book.landmarks.filter((l) => this.save.landmarks.includes(l.id)).length;
      case 'explored': return Math.floor(this.explored() * 100);
      case 'misses': return this.save.misses;
      case 'firstTry': return done.filter((q) => !this.state(q).misses).length;
      case 'noHints': return done.filter((q) => !this.state(q).hintsUsed).length;
      case 'night': return done.filter((q) => this.state(q).night).length;
    }
  }

  /** Achievements earned since the last call. */
  award(): Achievement[] {
    const values = Object.fromEntries(STATS.map((s) => [s, this.stat(s)])) as Record<Stat, number>;
    const fresh = this.book.achievements.filter((a) => !this.save.achievements.includes(a.id) && values[a.when.stat] >= a.when.atLeast);
    this.save.achievements.push(...fresh.map((a) => a.id));
    return fresh;
  }

  private miss(kind: 'nothing' | 'angle'): Outcome {
    this.save.misses++;
    this.save.quests[this.save.active!]!.misses++;
    return { kind };
  }

  private solved(hour: number): Outcome {
    const quest = this.active!;
    const state = this.save.quests[quest.id]!;
    const { found } = this.stage!;
    state.hints = 0;
    if (state.stage + 1 < quest.stages.length) {
      state.stage++;
      return { kind: 'stage', found, stage: state.stage, of: quest.stages.length };
    }
    state.done = true;
    state.night = isNight(hour);
    this.save.active = null;
    const isNew = !this.save.souvenirs.includes(quest.reward);
    if (isNew) this.save.souvenirs.push(quest.reward);
    return { kind: 'treasure', quest, found, souvenir: this.book.souvenirs.find((s) => s.id === quest.reward)!, isNew };
  }
}
