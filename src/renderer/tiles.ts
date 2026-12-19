import { pick, seeded, type Rng } from '../core/rng';
import type { Atlas, Ctx, Region } from './Atlas';
import { drawShop } from './shopfronts';
import { drawStyled, type WindowStyle } from './windows';

export const FONT = '"Noto Sans TC","Microsoft JhengHei","PingFang TC","Heiti TC",sans-serif';
/** Mask colours: take the building colour / light up as a window. */
export const TINT = '#f00';
export const WINDOW = '#00f';

export function rect(g: Ctx, color: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

export function fill(g: Ctx, m: Ctx, color: string, mask: string, x: number, y: number, w: number, h: number): void {
  rect(g, color, x, y, w, h);
  rect(m, mask, x, y, w, h);
}

/** Wall finish that takes the building colour: small tiles with slightly uneven joints. */
export function wall(g: Ctx, m: Ctx, w: number, h: number, rng: Rng): void {
  fill(g, m, '#f6f4f0', TINT, 0, 0, w, h);
  g.globalAlpha = 0.05;
  for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 16) if (rng() < 0.4) rect(g, rng() < 0.5 ? '#000' : '#ffe8c8', x, y, 16, 8);
  g.globalAlpha = 0.09;
  for (let y = 0; y < h; y += 8) rect(g, '#5a4636', 0, y, w, 1);
  g.globalAlpha = 1;
}

function pane(g: Ctx, m: Ctx, rng: Rng, x: number, y: number, w: number, h: number, frame = '#e9e7e1', dark = false): void {
  fill(g, m, frame, '#000', x - 3, y - 3, w + 6, h + 6);
  const sky = g.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, dark ? '#4c6472' : '#647f8b');
  sky.addColorStop(1, dark ? '#86a2aa' : '#a9c3c4');
  g.fillStyle = sky;
  g.fillRect(x, y, w, h);
  rect(m, WINDOW, x, y, w, h);
  const kind = rng();
  if (kind < 0.45) {
    g.globalAlpha = 0.75;
    const tone = pick(rng, ['#e9dcc3', '#d9c7b0', '#cfd8cf', '#e6cdbb']);
    const cover = 0.25 + rng() * 0.3;
    rect(g, tone, x, y, w * cover, h);
    if (rng() < 0.6) rect(g, tone, x + w * (1 - cover * 0.6), y, w * cover * 0.6, h);
    g.globalAlpha = 1;
  } else if (kind < 0.65) {
    for (let i = 0; i < h * 0.55; i += 4) rect(g, 'rgba(240,235,222,.6)', x, y + i, w, 2);
  }
  g.globalAlpha = 0.2;
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(x + w * 0.55, y);
  g.lineTo(x + w * 0.85, y);
  g.lineTo(x + w * 0.45, y + h);
  g.lineTo(x + w * 0.15, y + h);
  g.fill();
  g.globalAlpha = 1;
  // Recess shadow under the lintel.
  rect(g, 'rgba(30,30,45,.35)', x, y, w, 4);
  rect(g, 'rgba(30,30,45,.18)', x, y, 3, h);
}

const FRAMES = ['#eceae4', '#d9dcdb', '#6f5a4c', '#e6e3da'];

export interface PlateLine { text: string; y: number; size: number; color?: string; x?: number; align?: CanvasTextAlign }

export class Tiles {
  readonly white: Region;
  constructor(private atlas: Atlas) {
    this.white = atlas.add('white', 16, 16, (g, m, w, h) => fill(g, m, '#fff', TINT, 0, 0, w, h));
  }

  /** One bay of one floor. Variants differ in curtains and frames so repeated windows do not look cloned. */
  window(type: string, variant: number, style?: WindowStyle): Region {
    if (style) return this.styled(type, variant, style);
    return this.atlas.add(`window/${type}/${variant}`, 128, 128, (g, m, w, h) => {
      const rng = seeded(`window/${type}/${variant}`);
      wall(g, m, w, h, rng);
      const frame = FRAMES[variant % FRAMES.length]!;
      const split = (x: number, y: number, ww: number, hh: number, n: number, dark = false, f = frame) => {
        const pw = ww / n;
        for (let i = 0; i < n; i++) pane(g, m, rng, x + i * pw + 2, y, pw - 4, hh, f, dark);
      };
      const sill = (x: number, ww: number, y: number) => {
        fill(g, m, '#fffdf7', '#800', x - 5, y, ww + 10, 5);
        rect(g, 'rgba(40,30,40,.25)', x - 5, y + 5, ww + 10, 4);
      };
      if (type === 'slide') {
        split(20, 30, 88, 62, 2);
        sill(20, 88, 96);
      } else if (type === 'grid') {
        split(12, 22, 104, 22, 3, true, '#8d9294');
        split(12, 50, 104, 48, 3, true, '#8d9294');
      } else if (type === 'bay') {
        split(16, 18, 96, 86, 2, true, '#d8d2c6');
        sill(16, 96, 106);
      } else if (type === 'ribbon') {
        split(0, 32, 128, 60, 3, true, '#b7bcbc');
        rect(g, 'rgba(40,30,40,.2)', 0, 97, w, 4);
      } else if (type === 'curtain') {
        fill(g, m, '#9aa6aa', '#000', 0, 0, w, h);
        split(0, 4, 128, 82, 2, true, '#a9b4b6');
        split(0, 93, 128, 31, 2, true, '#a9b4b6');
      } else if (type === 'pair') {
        for (const x of [18, 72]) {
          pane(g, m, rng, x, 24, 38, 74, '#dcd7cb', true);
          sill(x, 38, 102);
        }
      } else if (type === 'school') {
        split(6, 26, 116, 18, 4, false, '#cfd6d4');
        split(6, 50, 116, 44, 4, false, '#cfd6d4');
        sill(6, 116, 97);
      } else if (type === 'door') {
        split(16, 20, 96, 106, 2, true);
      } else if (type === 'back') {
        pane(g, m, rng, 30, 36, 34, 44, frame);
        sill(30, 34, 84);
        if (variant % 2) pane(g, m, rng, 84, 40, 20, 26, frame);
        fill(g, m, '#cfcac0', '#400', 116, 0, 5, h);
      } else {
        // Plain wall: only faint horizontal banding, so it can be stretched along any length.
        rect(g, 'rgba(80,60,50,.08)', 0, 0, w, 3);
      }
    });
  }

  /** The same idea with the glass, frame and spandrel colours given by the map. */
  private styled(type: string, variant: number, style: WindowStyle): Region {
    const key = `window/${type}/${variant}/${style.glass ?? ''}/${style.frame ?? ''}/${style.spandrel ?? ''}`;
    return this.atlas.add(key, 128, 128, (g, m, w, h) => {
      wall(g, m, w, h, seeded(`window/${type}/${variant}`));
      drawStyled(g, m, type, variant, style);
    });
  }

  /** Lettering without a background, to be placed on a wall, fascia or sign. */
  letters(text: string, ink: string, vertical = false): Region {
    const chars = [...text];
    const long = Math.min(512, chars.length * 60);
    return this.atlas.add(`letters/${text}/${ink}/${vertical}`, vertical ? 60 : long, vertical ? long : 60, (g, m, w, h) => {
      rect(m, '#060', 0, 0, w, h);
      g.fillStyle = ink;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const step = long / chars.length;
      g.font = `900 ${Math.round(Math.min(54, step * 0.94))}px ${FONT}`;
      chars.forEach((c, i) => g.fillText(c, vertical ? w / 2 : (i + 0.5) * step, vertical ? (i + 0.5) * step + 2 : h / 2 + 2));
    });
  }

  get ivy(): Region {
    return this.atlas.add('ivy', 128, 128, (g, m, w, h) => {
      const rng = seeded('ivy');
      rect(m, TINT, 0, 0, w, h);
      for (let i = 0; i < 300; i++) {
        const y = rng() * h;
        // Thins out towards the top, so the plant ends in a ragged edge.
        if (rng() > 0.25 + y / h) continue;
        g.fillStyle = pick(rng, ['#fffff0', '#d5dccb', '#b7c4ad', '#eef3dc', '#93a08a']);
        g.beginPath();
        g.ellipse(rng() * w, y, 4 + rng() * 5, 3 + rng() * 4, rng() * 3, 0, 7);
        g.fill();
      }
    });
  }

  shop(type: string, variant: number): Region {
    return this.atlas.add(`shop/${type}/${variant}`, 256, 160, (g, m, w, h) => drawShop(g, m, w, h, type, seeded(`shop/${type}/${variant}`)));
  }

  signH(name: string, color: string, style: number): Region {
    return this.atlas.add(`signH/${name}/${color}/${style}`, 256, 56, (g, m, w, h) => {
      const [bg, ink] = signColors(color, style);
      rect(m, '#0d0', 0, 0, w, h);
      rect(g, bg, 0, 0, w, h);
      if (style === 2) rect(g, color, 0, h - 12, w, 12);
      rect(g, 'rgba(255,255,255,.25)', 0, 0, w, 3);
      rect(g, 'rgba(0,0,0,.22)', 0, h - 3, w, 3);
      g.fillStyle = ink;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      fitText(g, name, w / 2, (style === 2 ? h - 10 : h) / 2 + 1, w - 28, 36);
    });
  }

  signV(name: string, color: string, style: number): Region {
    return this.atlas.add(`signV/${name}/${color}/${style}`, 56, 176, (g, m, w, h) => {
      const [bg, ink] = signColors(color, style);
      rect(m, '#0e0', 0, 0, w, h);
      rect(g, bg, 0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,.55)';
      g.lineWidth = 3;
      g.strokeRect(4, 4, w - 8, h - 8);
      const chars = [...name].slice(0, 6);
      const step = Math.min(40, (h - 20) / chars.length);
      g.fillStyle = ink;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `900 ${Math.round(step * 0.88)}px ${FONT}`;
      chars.forEach((c, i) => g.fillText(c, w / 2, h / 2 + (i - (chars.length - 1) / 2) * step + 1));
    });
  }

  /** Generic lettered plate: road signs, station signs, bus stops. */
  plate(key: string, w: number, h: number, bg: string, lines: PlateLine[], glow = 0.35, extra?: (g: Ctx) => void): Region {
    return this.atlas.add(`plate/${key}`, w, h, (g, m) => {
      rect(m, `#0${Math.round(glow * 15).toString(16)}0`, 0, 0, w, h);
      rect(g, bg, 0, 0, w, h);
      extra?.(g);
      g.textBaseline = 'middle';
      for (const l of lines) {
        g.fillStyle = l.color ?? '#fff';
        g.textAlign = l.align ?? 'center';
        fitText(g, l.text, l.x ?? w / 2, l.y, w - 12 - (l.align === 'left' ? (l.x ?? 0) : 0), l.size);
      }
    });
  }

  get cage(): Region {
    return this.atlas.add('cage', 96, 96, (g, m, w, h) => {
      g.fillStyle = '#f2f2f0';
      for (let x = 0; x <= w; x += 12) g.fillRect(Math.min(x, w - 5), 0, 5, h);
      for (const y of [0, 30, 62, h - 6]) g.fillRect(0, y, w, 6);
      rect(m, TINT, 0, 0, w, h);
    });
  }

  get ac(): Region {
    return this.atlas.add('ac', 64, 48, (g, _m, w, h) => {
      rect(g, '#e4e2da', 0, 0, w, h);
      g.fillStyle = '#8b8f8e';
      g.beginPath();
      g.arc(24, 24, 17, 0, 7);
      g.fill();
      g.strokeStyle = '#d7d8d3';
      g.lineWidth = 2;
      for (let r = 4; r < 18; r += 4) {
        g.beginPath();
        g.arc(24, 24, r, 0, 7);
        g.stroke();
      }
      for (let y = 8; y < 42; y += 6) rect(g, '#a9aba6', 48, y, 11, 2);
    });
  }

  get corrugated(): Region {
    return this.atlas.add('corrugated', 128, 64, (g, m, w, h) => {
      fill(g, m, '#f2f2ee', TINT, 0, 0, w, h);
      for (let x = 0; x < w; x += 8) {
        rect(g, 'rgba(40,40,60,.2)', x, 0, 3, h);
        rect(g, 'rgba(255,255,255,.6)', x + 5, 0, 2, h);
      }
    });
  }

  get steel(): Region {
    return this.atlas.add('steel', 128, 64, (g, _m, w, h) => {
      const s = g.createLinearGradient(0, 0, w, 0);
      const stops: [number, string][] = [[0, '#9ba6ab'], [0.2, '#eef4f5'], [0.4, '#aab4b8'], [0.65, '#dfe7e9'], [0.85, '#8f9a9f'], [1, '#9ba6ab']];
      for (const [t, c] of stops) s.addColorStop(t, c);
      g.fillStyle = s;
      g.fillRect(0, 0, w, h);
      for (const y of [4, 20, 40, 58]) rect(g, 'rgba(60,70,80,.3)', 0, y, w, 2);
    });
  }

  get door(): Region {
    return this.atlas.add('door', 96, 96, (g, m, w, h) => {
      wall(g, m, w, h, seeded('door'));
      fill(g, m, '#7d8b88', '#000', 30, 26, 36, 70);
      rect(g, '#93a19d', 34, 30, 28, 62);
      rect(g, '#e6d9a8', 58, 60, 3, 8);
    });
  }

  get glass(): Region {
    return this.atlas.add('glass', 96, 96, (g, m, w, h) => {
      const s = g.createLinearGradient(0, 0, w, h);
      s.addColorStop(0, '#bfe0df');
      s.addColorStop(0.5, '#9cc6c9');
      s.addColorStop(1, '#cfeae6');
      g.fillStyle = s;
      g.fillRect(0, 0, w, h);
      rect(m, '#003', 0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,.45)';
      g.beginPath();
      g.moveTo(54, 0);
      g.lineTo(76, 0);
      g.lineTo(30, h);
      g.lineTo(8, h);
      g.fill();
      g.strokeStyle = '#eef3f1';
      g.lineWidth = 8;
      g.strokeRect(0, 0, w, h);
    });
  }

  get leaves(): Region {
    return this.atlas.add('leaves', 128, 128, (g, m, w, h) => {
      const rng = seeded('leaves');
      fill(g, m, '#d4d4d0', TINT, 0, 0, w, h);
      for (let i = 0; i < 420; i++) {
        g.fillStyle = pick(rng, ['rgba(255,255,236,.75)', 'rgba(130,140,130,.5)', 'rgba(255,255,255,.5)', 'rgba(100,120,110,.45)']);
        g.beginPath();
        g.ellipse(rng() * w, rng() * h, 3 + rng() * 5, 2 + rng() * 3, rng() * 3, 0, 7);
        g.fill();
      }
    });
  }

  get machine(): Region {
    return this.atlas.add('machine', 96, 64, (g, _m, w, h) => {
      rect(g, '#c9ccc8', 0, 0, w, h);
      for (let y = 8; y < 56; y += 5) rect(g, '#8f9593', 6, y, 84, 2);
      rect(g, '#b4b8b4', 46, 4, 4, 56);
    });
  }
}

function fitText(g: Ctx, text: string, x: number, y: number, width: number, size: number): void {
  g.font = `900 ${size}px ${FONT}`;
  // Text width grows with its size, so one measurement gives a start just above the answer.
  const full = g.measureText(text).width;
  if (full > width) size = Math.min(size, Math.max(8, Math.ceil((size * width) / full)) + 1);
  do g.font = `900 ${size}px ${FONT}`;
  while (g.measureText(text).width > width && --size > 8);
  g.fillText(text, x, y);
}

function signColors(color: string, style: number): [string, string] {
  if (style === 1) return ['#fff8e8', color];
  if (style === 2) return ['#fffdf6', '#4a3b34'];
  return [color, style === 3 ? '#ffe694' : '#fffaf0'];
}
