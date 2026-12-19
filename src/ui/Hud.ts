import type { QualityName } from '../core/quality';
import type { MapPackage } from '../world/MapPackage';
import { Dialogue } from './Dialogue';
import { el, icon, type IconName } from './dom';
import { Joystick } from './Joystick';
import type { Minimap } from './Minimap';

export interface HudEvents {
  rotate(step: number): void;
  zoom(factor: number): void;
  interact(): void;
  quality(name: QualityName): void;
  hour(hour: number): void;
  cycle(on: boolean): void;
}

const clock = (hour: number) => {
  const m = Math.floor((hour * 60) / 5) * 5;
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

const button = (name: IconName, label: string, act: () => void) => {
  const b = el('button', 'round', icon(name), { type: 'button', 'aria-label': label, title: label });
  b.addEventListener('click', act);
  return b;
};

export class Hud {
  readonly dialogue = new Dialogue();
  readonly joystick: Joystick;
  private place = el('strong');
  private time = el('span');
  private prompt: HTMLButtonElement;
  private promptText = el('span');
  private card = el('div', 'card', [], { hidden: '' });
  private corner = el('div', 'corner');
  private credit = el('footer', 'credit');
  private badge = el('div', 'badge', '測試地圖：虛構街區，不是真實地點', { hidden: '' });
  private cover = el('div', 'cover');
  private bar = el('i');
  private coverText = el('p');
  private slider = el('input', '', [], { type: 'range', min: '0', max: '24', step: '0.25', id: 'hour' });
  private auto = el('input', '', [], { type: 'checkbox' });
  private cardTimer = 0;

  constructor(host: HTMLElement, stick: { x: number; y: number }, events: HudEvents, quality: QualityName) {
    this.joystick = new Joystick(stick);
    this.prompt = el('button', 'prompt', [icon('talk'), this.promptText, el('kbd', '', 'F')], { type: 'button', hidden: '' });
    this.prompt.addEventListener('click', () => {
      this.prompt.blur();
      events.interact();
    });

    const panel = el('section', 'panel', [], { hidden: '', 'aria-label': '設定' });
    const choices = el('div', 'segments', [], { role: 'group', 'aria-label': '畫質' });
    for (const [name, label] of [['low', '流暢'], ['medium', '標準'], ['high', '精緻']] as const) {
      const b = el('button', '', label, { type: 'button', 'aria-pressed': String(name === quality) });
      b.addEventListener('click', () => {
        for (const o of choices.children) o.setAttribute('aria-pressed', String(o === b));
        events.quality(name);
      });
      choices.append(b);
    }
    this.slider.addEventListener('input', () => {
      this.auto.checked = false;
      events.cycle(false);
      events.hour(+this.slider.value);
    });
    this.slider.addEventListener('change', () => this.slider.blur());
    this.auto.addEventListener('change', () => {
      events.cycle(this.auto.checked);
      this.auto.blur();
    });
    panel.append(
      el('h2', '', '設定'),
      el('span', 'label', '畫質'), choices,
      el('label', 'label', '時間', { for: 'hour' }), this.slider,
      el('label', 'check', [this.auto, '時間自動流動']),
      el('p', 'keys', '移動 WASD／方向鍵・旋轉 Q E・縮放 滾輪・互動 F・筆記本 N'),
    );
    const toggle = button('menu', '設定', () => {
      panel.hidden = !panel.hidden;
      toggle.setAttribute('aria-expanded', String(!panel.hidden));
    });
    toggle.setAttribute('aria-expanded', 'false');

    this.cover.append(el('div', 'loader', [el('div', 'cube'), this.coverText, el('div', 'bar', this.bar)]));
    host.append(
      el('div', 'hud', [
        this.joystick.root,
        el('header', 'place', [this.place, this.time]),
        this.corner,
        el('nav', 'tools', [
          toggle,
          button('left', '向左旋轉視角', () => events.rotate(-1)),
          button('right', '向右旋轉視角', () => events.rotate(1)),
          button('plus', '拉近', () => events.zoom(0.8)),
          button('minus', '拉遠', () => events.zoom(1.25)),
        ]),
        this.badge, this.prompt, this.card, this.dialogue.root, panel, this.credit, this.cover,
      ]),
    );
  }

  enter(meta: MapPackage['meta'], minimap: Minimap): void {
    this.corner.replaceChildren(minimap.canvas);
    this.credit.textContent = meta.attribution;
    this.badge.hidden = meta.dataKind !== 'test';
    this.card.replaceChildren(el('strong', '', meta.name.zh), el('span', '', meta.name.en));
    this.card.hidden = false;
    clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => (this.card.hidden = true), 4200);
  }

  setPlace(name: string | null): void {
    const text = name ?? '街區';
    if (this.place.textContent !== text) this.place.textContent = text;
  }

  setHour(hour: number): void {
    const text = clock(hour);
    if (this.time.textContent !== text) this.time.textContent = text;
    if (document.activeElement !== this.slider) this.slider.value = String(hour);
  }

  setPrompt(name: string | null, symbol: IconName = 'talk'): void {
    this.prompt.hidden = !name;
    if (!name || this.promptText.textContent === name) return;
    this.promptText.textContent = name;
    this.prompt.querySelector('svg')!.replaceWith(icon(symbol));
  }

  /** Adds another part of the interface below the loading cover. */
  add(...parts: HTMLElement[]): void {
    this.cover.before(...parts);
  }

  loading(text: string, share: number): void {
    this.cover.className = 'cover';
    this.coverText.textContent = text;
    this.bar.style.transform = `scaleX(${share})`;
  }

  loaded(): void {
    this.cover.className = 'cover gone';
  }

  fail(message: string): void {
    this.cover.className = 'cover';
    const retry = el('button', '', '重新載入', { type: 'button' });
    retry.addEventListener('click', () => location.reload());
    this.cover.replaceChildren(el('div', 'loader', [el('p', '', message), retry]));
  }
}
