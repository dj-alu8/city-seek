import { pick, seeded } from '../core/rng';
import type { Ctx } from './Atlas';
import { fill, rect, TINT, WINDOW } from './tiles';

/** Colours a map can give to the windows of a building. */
export interface WindowStyle { glass?: string; frame?: string; spandrel?: string }

const SIZE = 128;

function tone(hex: string, k: number): string {
  const v = parseInt(hex.slice(1), 16);
  return `rgb(${[16, 8, 0].map((s) => Math.min(255, Math.round(((v >> s) & 255) * k))).join(',')})`;
}

/** Draws one bay of one floor over a plain wall. Types suit buildings whose look is known in detail. */
export function drawStyled(g: Ctx, m: Ctx, type: string, variant: number, style: WindowStyle): void {
  const rng = seeded(`styled/${type}/${variant}`);
  const glass = style.glass ?? '#6f8f99';
  const frame = style.frame ?? '#dfe1dd';
  const { spandrel } = style;

  /** Glass with blinds and a reflection, lit at night. */
  const pane = (x: number, y: number, w: number, h: number) => {
    const sky = g.createLinearGradient(0, y, 0, y + h);
    sky.addColorStop(0, tone(glass, 0.78));
    sky.addColorStop(1, tone(glass, 1.22));
    g.fillStyle = sky;
    g.fillRect(x, y, w, h);
    rect(m, WINDOW, x, y, w, h);
    const kind = rng();
    if (kind < 0.3) rect(g, 'rgba(238,230,212,.55)', x, y, w, h * (0.2 + rng() * 0.45));
    else if (kind < 0.45) for (let i = 0; i < h * 0.6; i += 4) rect(g, 'rgba(240,235,222,.4)', x, y + i, w, 2);
    g.fillStyle = 'rgba(255,255,255,.16)';
    g.beginPath();
    g.moveTo(x + w * 0.6, y);
    g.lineTo(x + w * 0.9, y);
    g.lineTo(x + w * 0.4, y + h);
    g.lineTo(x + w * 0.1, y + h);
    g.fill();
    rect(g, 'rgba(20,25,40,.38)', x, y, w, 4);
    rect(g, 'rgba(20,25,40,.2)', x, y, 3, h);
  };
  /** Frame with `n` panes side by side. */
  const row = (x: number, y: number, w: number, h: number, n: number, bar = 3) => {
    fill(g, m, frame, '#000', x, y, w, h);
    const pw = (w - bar) / n;
    for (let i = 0; i < n; i++) pane(x + bar + i * pw, y + bar, pw - bar, h - 2 * bar);
  };
  const solid = (x: number, y: number, w: number, h: number) => {
    if (!spandrel) return;
    fill(g, m, spandrel, '#000', x, y, w, h);
    rect(g, 'rgba(255,255,255,.14)', x, y, w, 2);
    rect(g, 'rgba(0,0,0,.2)', x, y + h - 2, w, 2);
  };
  const sill = (x: number, y: number, w: number) => {
    fill(g, m, '#fffdf7', '#800', x, y, w, 5);
    rect(g, 'rgba(40,30,40,.25)', x, y + 5, w, 4);
  };

  if (type === 'punched') {
    // Deep square opening: the reveal shows on top and on one side.
    fill(g, m, '#8f8a82', '#700', 24, 24, 80, 82);
    rect(g, 'rgba(20,20,35,.35)', 24, 24, 80, 10);
    rect(g, 'rgba(20,20,35,.22)', 24, 24, 9, 82);
    row(33, 34, 71, 70, 2, 3);
    sill(22, 104, 84);
  } else if (type === 'fins') {
    // Tall narrow windows between thin vertical blades.
    solid(0, 102, SIZE, 26);
    for (let i = 0; i < 4; i++) {
      row(i * 32 + 8, 10, 22, 92, 1, 2);
      fill(g, m, '#fffaf0', TINT, i * 32, 0, 8, SIZE);
      rect(g, 'rgba(30,25,35,.3)', i * 32 + 8, 0, 3, SIZE);
    }
  } else if (type === 'strip') {
    solid(0, 0, SIZE, SIZE);
    row(0, 28, SIZE, 58, 4, 3);
    rect(g, 'rgba(30,25,35,.22)', 0, 86, SIZE, 4);
  } else if (type === 'mullion') {
    solid(0, 100, SIZE, 28);
    row(0, 8, SIZE, 92, 4, 4);
    fill(g, m, frame, '#000', 0, 34, SIZE, 3);
  } else if (type === 'arched') {
    const arch = (grow: number) => {
      for (const ctx of [g, m]) {
        ctx.beginPath();
        ctx.arc(64, 50, 26 + grow, Math.PI, 0);
        ctx.lineTo(90 + grow, 106 + grow / 2);
        ctx.lineTo(38 - grow, 106 + grow / 2);
        ctx.closePath();
      }
    };
    arch(8);
    g.fillStyle = '#fffdf6';
    m.fillStyle = TINT;
    g.fill();
    m.fill();
    g.strokeStyle = 'rgba(60,45,40,.35)';
    g.lineWidth = 2;
    g.stroke();
    for (const ctx of [g, m]) ctx.save();
    arch(0);
    g.clip();
    m.clip();
    pane(38, 24, 52, 82);
    for (const ctx of [g, m]) ctx.restore();
    fill(g, m, frame, '#000', 62, 24, 4, 82);
    fill(g, m, frame, '#000', 38, 52, 52, 3);
    sill(28, 108, 72);
  } else if (type === 'framed') {
    // Window box standing out from the wall, with a shadow to one side and below.
    rect(g, 'rgba(20,15,20,.4)', 16, 24, 106, 90);
    fill(g, m, frame, '#000', 10, 18, 106, 88);
    rect(g, 'rgba(0,0,0,.14)', 10, 100, 106, 6);
    row(18, 26, 90, 72, 3, 3);
  } else if (type === 'rounded') {
    solid(6, 6, 116, 116);
    for (const x of [12, 68])
      for (const [ctx, color] of [[g, frame], [m, '#000']] as const) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(x, 18, 48, 78, 14);
        ctx.fill();
      }
    for (const x of [12, 68]) {
      for (const ctx of [g, m]) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x + 4, 22, 40, 70, 11);
        ctx.clip();
      }
      pane(x + 4, 22, 40, 70);
      fill(g, m, frame, '#000', x + 22, 22, 3, 70);
      for (const ctx of [g, m]) ctx.restore();
    }
  } else if (type === 'slit') {
    fill(g, m, '#6b6660', '#600', 48, 4, 32, 120);
    pane(53, 8, 22, 112);
    for (const y of [42, 80]) fill(g, m, frame, '#000', 53, y, 22, 3);
  } else if (type === 'lattice') {
    fill(g, m, '#3d4245', '#000', 4, 8, 120, 112);
    pane(8, 40, 112, 56);
    for (const x of [4, 27, 50, 73, 96, 119]) fill(g, m, frame, '#000', x, 8, 5, 112);
    for (const y of [8, 31, 54, 77, 100, 115]) {
      fill(g, m, frame, '#000', 4, y, 120, 5);
      rect(g, 'rgba(20,20,30,.3)', 4, y + 5, 120, 3);
    }
  } else if (type === 'blocks') {
    fill(g, m, frame, '#000', 0, 0, SIZE, SIZE);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        fill(g, m, tone(glass, 0.85 + rng() * 0.35), WINDOW, x * 16 + 1, y * 16 + 1, 14, 14);
        rect(g, 'rgba(255,255,255,.28)', x * 16 + 2, y * 16 + 2, 8, 3);
      }
  } else if (type === 'louvre') {
    solid(0, 0, SIZE, SIZE);
    for (let y = 0; y < SIZE; y += 11) {
      rect(g, 'rgba(20,15,20,.42)', 0, y + 7, SIZE, 4);
      rect(g, 'rgba(255,255,255,.2)', 0, y, SIZE, 2);
    }
    for (const x of [0, 62, 124]) rect(g, 'rgba(20,15,20,.3)', x, 0, 4, SIZE);
  } else if (type === 'arch') {
    // One large decorative arch filling the whole tile.
    solid(0, 0, SIZE, SIZE);
    const half = (r: number, color: string, mask: string) => {
      for (const [ctx, c] of [[g, color], [m, mask]] as const) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(64, 72, r, Math.PI, 0);
        ctx.lineTo(64 + r, SIZE);
        ctx.lineTo(64 - r, SIZE);
        ctx.fill();
      }
    };
    half(60, '#fffdf6', TINT);
    half(52, frame, '#000');
    half(47, tone(glass, 1), WINDOW);
    for (const x of [36, 63, 90]) fill(g, m, frame, '#000', x, 28, 3, 100);
    fill(g, m, frame, '#000', 17, 72, 94, 4);
  } else if (type === 'entrance') {
    fill(g, m, frame, '#000', 0, 0, SIZE, SIZE);
    for (let i = 0; i < 4; i++) {
      pane(3 + i * 31, 4, 28, 26);
      pane(3 + i * 31, 34, 28, 94);
      rect(g, '#d8d2c0', i % 2 ? 6 + i * 31 : 26 + i * 31, 74, 3, 20);
    }
  } else if (type === 'pair') {
    for (const x of [16, 72]) {
      row(x, 18, 40, 88, 1, 4);
      fill(g, m, frame, '#000', x, 66, 40, 4);
    }
  } else if (type !== 'plain') {
    // A plain two-pane window for anything else.
    row(20, 26, 88, 72, pick(rng, [2, 2, 3]), 4);
    sill(16, 98, 96);
  } else rect(g, 'rgba(80,60,50,.08)', 0, 0, SIZE, 3);
}
