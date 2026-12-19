import type { Choice } from '../world/MapPackage';
import { conceal, el } from './dom';

/** Letters per second. */
const SPEED = 34;

/** The message box. Lines appear letter by letter; the action key completes or advances them. */
export class Dialogue {
  readonly root = el('section', 'dialogue', [], { 'aria-live': 'polite', hidden: '' });
  private title = el('h2');
  private text = el('p');
  private more = el('span', 'more', '▼', { 'aria-hidden': 'true' });
  private options = el('div', 'options');
  private lines: string[] = [];
  private choices: Choice[] = [];
  private shown = 0;
  private done: (choice: Choice | null) => void = () => {};

  constructor() {
    this.root.append(this.title, this.text, this.options, this.more);
    this.root.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('button')) this.advance();
    });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  /** Resolves with the chosen option, or null when the text simply ended. */
  show(title: string, lines: string[], choices: Choice[] = []): Promise<Choice | null> {
    this.title.textContent = title;
    this.lines = [...lines];
    this.choices = choices;
    this.root.hidden = false;
    this.next();
    return new Promise((done) => (this.done = done));
  }

  advance(): void {
    const line = this.lines[0] ?? '';
    if (this.shown < line.length) this.reveal(line.length);
    else if (this.lines.length > 1) {
      this.lines.shift();
      this.next();
    } else if (!this.choices.length) this.close(null);
    else this.options.querySelector('button')?.focus();
  }

  close(choice: Choice | null): void {
    if (!this.open) return;
    conceal(this.root);
    this.lines = [];
    this.done(choice);
  }

  update(dt: number): void {
    if (this.open && this.shown < (this.lines[0]?.length ?? 0)) this.reveal(this.shown + dt * SPEED);
  }

  private next(): void {
    this.options.replaceChildren();
    this.more.hidden = true;
    this.reveal(0);
  }

  private reveal(count: number): void {
    const line = this.lines[0] ?? '';
    this.shown = Math.min(count, line.length);
    this.text.textContent = line.slice(0, Math.floor(this.shown));
    if (this.shown < line.length) return;
    const asking = this.lines.length <= 1 && this.choices.length > 0;
    this.more.hidden = asking;
    if (!asking || this.options.childElementCount) return;
    for (const choice of this.choices) {
      const button = el('button', '', choice.label, { type: 'button' });
      button.addEventListener('click', () => this.close(choice));
      this.options.append(button);
    }
    this.options.querySelector('button')?.focus();
  }
}
