import { MODE_ZH, type Quest, type Shot } from '../quest/book';
import { CELL } from '../quest/Explorer';
import type { Hunt } from '../quest/Hunt';
import { conceal, el, icon, iconOf, type IconName } from './dom';
import type { Minimap } from './Minimap';

export interface HuntEvents {
  start(id: string): void;
  pause(): void;
  hint(): void;
  /** The picture a photo stage shows, taken from the running scene. */
  photo(shot: Shot): HTMLCanvasElement | null;
  opened(): void;
}

export interface Where { hunt: Hunt; minimap: Minimap; player: () => { x: number; z: number } }

const TABS = [['quests', '任務'], ['things', '收藏'], ['city', '城市']] as const;
type Tab = (typeof TABS)[number][0];

const action = (label: string, act: () => void, className = '') => {
  const b = el('button', className, label, { type: 'button' });
  b.addEventListener('click', act);
  return b;
};
const meter = (label: string, share: number, note: string) => el('div', 'meter', [
  el('span', '', label), el('b', '', note),
  el('div', 'bar', el('i', '', [], { style: `transform: scaleX(${Math.min(1, share)})` })),
]);
const stars = (n: number) => el('span', 'stars', '★'.repeat(n) + '☆'.repeat(3 - n), { 'aria-label': `難度 ${n}` });

/** The same canvas cannot sit in two places, so every use gets its own copy. */
export function picture(source: HTMLCanvasElement, className: string): HTMLCanvasElement {
  const copy = el('canvas', className, [], { width: String(source.width), height: String(source.height), role: 'img', 'aria-label': '照片線索' });
  copy.getContext('2d')!.drawImage(source, 0, 0);
  return copy;
}

/** The treasure hunter's notebook: quests, collection and the map of what has been explored. */
export class Notebook {
  readonly root = el('section', 'book', [], { hidden: '', role: 'dialog', 'aria-label': '尋寶筆記本' });
  private page = el('div', 'page');
  private tabs = new Map<Tab, HTMLButtonElement>();
  private tab: Tab = 'quests';
  private where: Where | null = null;

  constructor(private events: HuntEvents) {
    const bar = el('div', 'tabs', [], { role: 'tablist' });
    for (const [id, label] of TABS) {
      const b = action(label, () => this.show(id));
      b.setAttribute('role', 'tab');
      this.tabs.set(id, b);
      bar.append(b);
    }
    const close = el('button', 'shut', icon('close'), { type: 'button', 'aria-label': '闔上筆記本' });
    close.addEventListener('click', () => this.close());
    this.root.append(bar, close, this.page);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  use(where: Where): void {
    this.where = where;
    this.close();
  }

  toggle(): void {
    if (this.open) return this.close();
    if (!this.where || this.where.hunt.empty) return;
    this.root.hidden = false;
    this.show('quests');
    this.tabs.get('quests')!.focus();
    this.events.opened();
  }

  close(): void {
    conceal(this.root);
  }

  /** Redraws the open page after the progress changed. */
  refresh(): void {
    if (!this.open) return;
    const { scrollTop } = this.page;
    this.show(this.tab);
    this.page.scrollTop = scrollTop;
  }

  private show(tab: Tab): void {
    this.tab = tab;
    for (const [id, b] of this.tabs) b.setAttribute('aria-selected', String(id === tab));
    this.page.replaceChildren(...this[tab](this.where!));
    this.page.scrollTop = 0;
  }

  private quests({ hunt: { log } }: Where): HTMLElement[] {
    const current = log.active;
    const rest = log.book.quests.filter((q) => q !== current);
    const open = rest.filter((q) => !log.state(q).done && log.unlocked(q));
    const locked = rest.filter((q) => !log.state(q).done && !log.unlocked(q));
    const done = rest.filter((q) => log.state(q).done);
    const list: HTMLElement[] = [];
    if (current) list.push(this.current(current));
    const rows = (title: string, quests: Quest[], row: (q: Quest) => HTMLElement) => quests.length && list.push(el('h3', '', title), ...quests.map(row));
    rows(current ? '其他任務' : '挑一個任務', open, (q) => this.row(q, q.mode === 'photo' ? 'camera' : 'search', q.intro,
      action(log.state(q).stage || log.state(q).misses || log.state(q).hintsUsed ? '繼續' : '開始', () => this.events.start(q.id))));
    rows('還沒解鎖', locked, (q) => this.row(q, 'lock', `再找到 ${q.unlock - log.stat('treasures')} 個寶藏就會出現。`));
    rows('已完成', done, (q) => this.row(q, 'check', `得到「${log.book.souvenirs.find((s) => s.id === q.reward)!.name}」`));
    if (!current && !open.length && !locked.length) list.unshift(el('p', 'note', '筆記本裡的寶藏全都找到了。謝謝你把這個街區看得這麼仔細。'));
    return list;
  }

  private row(q: Quest, symbol: IconName, text: string, button?: HTMLElement): HTMLElement {
    return el('article', `row ${symbol}`, [
      icon(symbol), el('div', '', [el('strong', '', q.title), el('span', 'mode', [MODE_ZH[q.mode], ' ', stars(q.difficulty)]), el('p', '', text)]),
      ...(button ? [button] : []),
    ]);
  }

  private current(q: Quest): HTMLElement {
    const { log } = this.where!.hunt;
    const state = log.state(q);
    const stage = log.stage!;
    const shown = log.hints;
    const box = el('article', 'current', [
      el('span', 'mode', [MODE_ZH[q.mode], ' ', stars(q.difficulty)]),
      el('h2', '', q.title),
      el('p', 'intro', q.intro),
    ]);
    if (q.stages.length > 1)
      box.append(el('div', 'steps', q.stages.map((_, i) => el('i', i < state.stage ? 'past' : i === state.stage ? 'now' : '')), { role: 'img', 'aria-label': `第 ${state.stage + 1} 步，共 ${q.stages.length} 步` }));
    if ('photo' in stage) {
      const photo = this.events.photo(stage.photo);
      if (photo) box.append(picture(photo, 'photo'));
    }
    box.append(el('p', 'clue', stage.clue));
    if (shown.length) box.append(el('ol', 'hints', shown.map((h) => el('li', '', h))));
    const buttons = el('div', 'options');
    if (shown.length < stage.hints.length) buttons.append(action(`看提示（${shown.length + 1}／${stage.hints.length}）`, () => this.events.hint()));
    buttons.append(action('先放一邊', () => this.events.pause(), 'quiet'));
    box.append(buttons);
    return box;
  }

  private things({ hunt: { log, save } }: Where): HTMLElement[] {
    const { souvenirs, achievements } = log.book;
    const grid = el('div', 'grid', souvenirs.map((s) => {
      const have = save.souvenirs.includes(s.id);
      const face = el('div', 'face', have ? icon(iconOf(s.icon)) : '？');
      if (have) face.style.background = s.color;
      return el('figure', have ? '' : 'missing', [face, el('figcaption', '', have ? [el('strong', '', s.name), el('span', '', s.text)] : el('strong', '', '還沒找到'))]);
    }));
    const medals = achievements.map((a) => {
      const have = save.achievements.includes(a.id);
      const secret = a.hidden && !have;
      return el('article', `row ${have ? 'check' : 'lock'}`, [icon(have ? 'medal' : 'lock'), el('div', '', [el('strong', '', secret ? '隱藏成就' : a.name), el('p', '', secret ? '做了某件事之後才會知道。' : a.text)])]);
    });
    return [
      el('h3', '', `城市紀念品 ${log.stat('souvenirs')}／${souvenirs.length}`), grid,
      el('h3', '', `成就 ${achievements.filter((a) => save.achievements.includes(a.id)).length}／${achievements.length}`), ...medals,
    ];
  }

  private city({ hunt: { log, save, explorer }, minimap, player }: Where): HTMLElement[] {
    const { landmarks, quests } = log.book;
    const met = landmarks.filter((l) => save.landmarks.includes(l.id));
    const map = el('canvas', 'plan', [], { width: '720', height: '720', role: 'img', 'aria-label': '已探索的街區，上方是北方' });
    minimap.overview(map, CELL, explorer.unknown(), met, player());
    return [
      el('div', 'spread', [
        el('div', 'frame', [map, el('span', 'north', 'N ↑')]),
        el('div', '', [
          meter('已探索的街區', explorer.share, `${log.stat('explored')}%`),
          meter('找到的寶藏', log.stat('treasures') / quests.length, `${log.stat('treasures')}／${quests.length}`),
          meter('發現的地標', met.length / Math.max(1, landmarks.length), `${met.length}／${landmarks.length}`),
        ]),
      ]),
      el('h3', '', '地標'),
      ...landmarks.map((l) => {
        const have = met.includes(l);
        return el('article', `row ${have ? 'check' : 'lock'}`, [icon('pin'), el('div', '', [el('strong', '', have ? l.name : '？？？'), el('p', '', have ? l.text : '還沒走到這裡。')])]);
      }),
    ];
  }
}
