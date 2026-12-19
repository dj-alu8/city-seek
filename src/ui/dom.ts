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
};
export type IconName = keyof typeof ICONS;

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
