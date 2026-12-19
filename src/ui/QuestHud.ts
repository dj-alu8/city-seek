import type { Outcome } from '../quest/QuestLog';
import { conceal, el, icon, iconOf, type IconName } from './dom';
import { Notebook, picture, type HuntEvents, type Where } from './Notebook';


/** The treasure hunt's share of the screen: one small note, short messages, the notebook and the found treasure. */
export class QuestHud {
  readonly notebook: Notebook;
  private chip = el('button', 'quest', [], { type: 'button', hidden: '', 'aria-label': '打開尋寶筆記本' });
  private toasts = el('div', 'toasts', [], { role: 'status' });
  private treasure = el('section', 'treasure', [], { hidden: '', role: 'dialog', 'aria-label': '找到寶藏' });
  private collect: () => void = () => {};
  private where: Where | null = null;
  private gone = '';

  constructor(private events: HuntEvents) {
    this.notebook = new Notebook(events);
    this.chip.addEventListener('click', () => {
      this.chip.blur();
      this.notebook.toggle();
    });
    addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('input, select')) return;
      // The card's button has the focus, and the game leaves keys alone then.
      if (!this.treasure.hidden && (e.code === 'KeyF' || e.code === 'Escape')) this.act();
      else if (e.code === 'Escape' && this.notebook.open) this.notebook.close();
      else if (e.code === 'KeyN' && this.treasure.hidden) this.notebook.toggle();
    });
  }

  get parts(): HTMLElement[] {
    return [this.chip, this.toasts, this.notebook.root, this.treasure];
  }

  /** Something covers the world, so the player waits. */
  get modal(): boolean {
    return this.notebook.open || !this.treasure.hidden;
  }

  use(where: Where): void {
    this.where = where;
    this.notebook.use(where);
    this.refresh();
  }

  refresh(): void {
    const { hunt } = this.where!;
    this.chip.hidden = hunt.empty;
    this.notebook.refresh();
    const { active: q, stage, book } = hunt.log;
    const open = book.quests.filter((o) => !hunt.log.state(o).done && hunt.log.unlocked(o)).length;
    const step = q && hunt.log.state(q).stage;
    const photo = stage && 'photo' in stage ? this.events.photo(stage.photo) : null;
    this.chip.replaceChildren(icon('book'), el('span', '', [
      el('strong', '', q ? (q.stages.length > 1 ? `${q.title} ${step! + 1}／${q.stages.length}` : q.title) : '尋寶筆記本'),
      el('span', '', stage ? stage.clue : open ? `有 ${open} 個任務等你` : '看看收藏'),
    ]), ...(photo ? [picture(photo, 'thumb')] : []));
    // A new clue gives the note a little shake.
    const now = `${q?.id}/${step}`;
    this.chip.classList.toggle('fresh', now !== this.gone);
    this.gone = now;
  }

  toast(symbol: IconName, title: string, text = ''): void {
    const note = el('div', 'toast', [icon(symbol), el('div', '', [el('strong', '', title), ...(text ? [el('span', '', text)] : [])])]);
    this.toasts.append(note);
    while (this.toasts.childElementCount > 3) this.toasts.firstElementChild!.remove();
    note.addEventListener('animationend', () => note.remove());
  }

  /** Shows the souvenir; resolves when the player puts it away. */
  reward({ quest, souvenir, isNew }: Extract<Outcome, { kind: 'treasure' }>): Promise<void> {
    const face = el('div', 'face', icon(iconOf(souvenir.icon)));
    face.style.background = souvenir.color;
    const { misses, hintsUsed } = this.where!.hunt.log.state(quest);
    const take = el('button', '', '收進筆記本', { type: 'button' });
    const shut = () => {
      conceal(this.treasure);
      this.toasts.classList.remove('wait');
      this.collect();
    };
    take.addEventListener('click', shut);
    this.treasure.replaceChildren(el('div', 'prize', [
      el('div', 'rays'), face,
      el('p', 'over', `「${quest.title}」完成`),
      el('h2', '', souvenir.name),
      ...(isNew ? [] : [el('p', 'over', '已經有一個了，再收一個也不錯')]),
      el('p', '', souvenir.text),
      el('p', 'over', `找錯 ${misses} 次・看了 ${hintsUsed} 個提示`),
      take,
    ]));
    this.treasure.hidden = false;
    this.toasts.classList.add('wait');
    take.focus();
    return new Promise((done) => (this.collect = done));
  }

  /** The action key puts the treasure away too. */
  act(): void {
    if (!this.treasure.hidden) this.treasure.querySelector('button')!.click();
  }
}
