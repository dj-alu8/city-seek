type Child = Node | string;

/** Tiny element helper; text is always set as text, never as HTML, because it comes from map files. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', children: Child | Child[] = [], attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...(Array.isArray(children) ? children : [children]));
  return node;
}

const ICONS = {
  left: 'M7 8H3V4M3.5 8a9 9 0 1 1-.4 6',
  right: 'M17 8h4V4M20.5 8a9 9 0 1 0 .4 6',
  menu: 'M4 7h16M4 12h16M4 17h16',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  talk: 'M4 5h16v11H11l-4 4v-4H4z',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.3 15.3 20 20',
  camera: 'M4 8h4l1.5-2.5h5L16 8h4v11H4zM12 10a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4',
  close: 'M6 6l12 12M18 6 6 18',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  check: 'M5 12.5 10 17.5 19.5 7',
  medal: 'M8 3l4 6 4-6M12 9a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11',
  pin: 'M12 21c-4.5-5-6.5-8-6.5-11a6.5 6.5 0 0 1 13 0c0 3-2 6-6.5 11M12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  // Souvenirs; map files pick one by name.
  leaf: 'M5 19C4 9 10 4 20 4c0 10-5 16-15 15M5 19 14 10',
  stamp: 'M5 4h14v16H5zM9 8h6v8H9zM5 8h1M5 12h1M5 16h1M18 8h1M18 12h1M18 16h1',
  marble: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M6 9.5c4 0 4 5 8 5 2 0 3.5-1 5-2.5M9 7h.01',
  cap: 'M12 5l2 1.6 2.6-.2.6 2.5 2.3 1.2-1 2.4 1 2.4-2.3 1.2-.6 2.5-2.6-.2L12 20l-2-1.6-2.6.2-.6-2.5L4.5 14.9l1-2.4-1-2.4 2.3-1.2.6-2.5 2.6.2zM9.5 12.5h5',
  book: 'M4 5.5c3-1 6-.5 8 1.5 2-2 5-2.5 8-1.5V18c-3-1-6-.5-8 1.5-2-2-5-2.5-8-1.5zM12 7v12.5',
  coin: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M9.5 9.5h5v5h-5z',
  bulb: 'M9.5 17c0-2-3-3.5-3-7a5.5 5.5 0 0 1 11 0c0 3.5-3 5-3 7zM10 20h4',
  key: 'M8 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 12h9v3.5M17.5 12v3',
  crane: 'M3 9l7 2 4-7 1 8 6 3-9 4-3-4zM10 11l2 8',
  card: 'M3.5 6h17v12h-17zM3.5 15l5-4 4 3 3-2 5 4M16 9h.01',
};
export type IconName = keyof typeof ICONS;

export const iconOf = (name: string): IconName => (name in ICONS ? (name as IconName) : 'coin');

export function icon(name: IconName): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

/** Hides a panel and gives the keys back to the game at once; the browser would let a hidden button keep them for a frame. */
export function conceal(panel: HTMLElement): void {
  if (panel.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  panel.hidden = true;
}
