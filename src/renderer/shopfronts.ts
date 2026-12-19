import { pick, type Rng } from '../core/rng';
import type { Ctx } from './Atlas';
import { fill, rect, TINT } from './tiles';

const GOODS = ['#e07a5f', '#f2cc8f', '#81b29a', '#6d8fb3', '#d96c75', '#f4f1de', '#e9a96b'];
/** Shops that open straight onto the arcade instead of having a glass front. */
const OPEN = new Set(['restaurant', 'fast_food', 'tea', 'hardware', 'laundry']);
const COOL = new Set(['clinic', 'pharmacy', 'convenience', 'electronics']);
const LIT = '#0b0';

/** Ground-floor front, roughly 5 m × 3.6 m on 256 × 160 px. */
export function drawShop(g: Ctx, m: Ctx, w: number, h: number, type: string, rng: Rng): void {
  if (type === 'shutter') {
    fill(g, m, '#b9bdba', '#600', 0, 0, w, h);
    for (let y = 12; y < h; y += 7) {
      rect(g, 'rgba(40,45,55,.28)', 0, y, w, 2);
      rect(g, 'rgba(255,255,255,.35)', 0, y + 3, w, 1);
    }
    fill(g, m, '#8c9290', '#000', 0, 0, w, 14);
    for (const x of [0, 124, 248]) fill(g, m, '#9aa09d', '#000', x, 0, 8, h);
    rect(g, '#f4efe2', 40 + rng() * 120, 70, 26, 18);
    return;
  }
  if (type === 'lobby') {
    fill(g, m, '#e9e2d6', '#a00', 0, 0, w, h);
    fill(g, m, '#f3d9a6', LIT, 74, 22, 108, 138);
    rect(g, '#c79c67', 92, 70, 72, 60);
    for (let i = 0; i < 8; i++) fill(g, m, '#d9dcd8', '#000', 14 + (i % 2) * 24, 60 + Math.floor(i / 2) * 14, 20, 11);
    for (const x of [74, 126, 178]) fill(g, m, '#cfd3cf', '#000', x, 22, 5, 138);
    fill(g, m, '#cfd3cf', '#000', 74, 18, 110, 6);
    fill(g, m, '#4d7a55', '#000', 204, 112, 30, 24);
    fill(g, m, '#b5764a', '#000', 208, 134, 22, 22);
    return;
  }

  const open = OPEN.has(type);
  const inside = g.createLinearGradient(0, 0, 0, h);
  inside.addColorStop(0, COOL.has(type) ? '#f3f7f3' : '#ffe7bd');
  inside.addColorStop(1, open ? '#a97f5c' : '#c9b294');
  g.fillStyle = inside;
  g.fillRect(0, 0, w, h);
  rect(m, LIT, 0, 0, w, h);
  for (const x of [50, 128, 206]) {
    g.fillStyle = 'rgba(255,255,235,.9)';
    g.beginPath();
    g.ellipse(x, 18, 16, 5, 0, 0, 7);
    g.fill();
  }

  const shelf = (x: number, y: number, width: number, rows: number, size = 7) => {
    for (let r = 0; r < rows; r++) {
      const top = y + r * (size + 9);
      for (let i = 0; i < width - size; i += size + 2) rect(g, pick(rng, GOODS), x + i, top + rng() * 3, size, size + 2);
      rect(g, '#8a6a50', x, top + size + 3, width, 3);
    }
  };
  const person = (x: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(x, 122, 11, 22, 0, 0, 7);
    g.fill();
    g.fillStyle = '#f2c9a5';
    g.beginPath();
    g.arc(x, 92, 10, 0, 7);
    g.fill();
    g.fillStyle = '#4b3830';
    g.beginPath();
    g.arc(x, 88, 10, Math.PI, 0);
    g.fill();
  };

  switch (type) {
    case 'restaurant': case 'fast_food':
      rect(g, '#6b4a38', 12, 28, 100, 26);
      for (let i = 0; i < 4; i++) rect(g, '#fff3cf', 18 + i * 24, 33, 17, 16);
      person(60, '#f7f2e6');
      fill(g, m, '#c8cfce', '#030', 8, 104, 104, 48);
      for (let i = 0; i < 4; i++) rect(g, pick(rng, GOODS), 16 + i * 24, 96, 16, 10);
      for (const x of [150, 206]) {
        rect(g, '#b5764a', x - 18, 112, 40, 6);
        rect(g, '#6f4a35', x, 118, 4, 34);
        rect(g, '#d05a4a', x - 24, 126, 10, 24);
      }
      break;
    case 'tea': case 'cafe':
      rect(g, '#5a4034', 20, 30, 120, 34);
      for (let i = 0; i < 5; i++) rect(g, '#fff0d0', 28 + i * 22, 36, 14, 20);
      person(176, '#6f9a86');
      fill(g, m, '#8f5f41', '#030', 12, 108, 190, 46);
      shelf(24, 92, 90, 1, 6);
      break;
    case 'salon': case 'clothes':
      for (const x of [44, 96, 206]) {
        rect(g, '#dff0ee', x - 18, 40, 36, 52);
        rect(g, pick(rng, GOODS), x - 14, 104, 28, 46);
      }
      person(150, '#a77b9a');
      break;
    case 'laundry':
      for (let i = 0; i < 5; i++)
        for (const y of [40, 96]) {
          rect(g, '#eef1ef', 14 + i * 46, y, 42, 48);
          g.fillStyle = '#5d7f92';
          g.beginPath();
          g.arc(35 + i * 46, y + 27, 14, 0, 7);
          g.fill();
        }
      break;
    case 'hardware':
      shelf(10, 34, 112, 6, 6);
      shelf(140, 34, 106, 6, 8);
      break;
    case 'bank': case 'clinic':
      rect(g, '#dfe7e4', 14, 34, 110, 70);
      person(80, '#f5f5f2');
      rect(g, '#9cb5ad', 14, 112, 120, 42);
      rect(g, '#4f6d86', 176, 50, 46, 70);
      rect(g, '#bfe6ee', 184, 60, 30, 20);
      break;
    default:
      shelf(16, 44, 90, 5);
      shelf(150, 44, 90, 5);
  }

  if (!open) {
    // Glass front with a sliding door in the middle.
    g.fillStyle = 'rgba(232,255,255,.22)';
    for (const x of [30, 150]) {
      g.beginPath();
      g.moveTo(x + 40, 0);
      g.lineTo(x + 66, 0);
      g.lineTo(x + 20, h);
      g.lineTo(x - 6, h);
      g.fill();
    }
    for (const x of [0, 76, 124, 172, 250]) fill(g, m, '#e8e6df', '#000', x, 0, 6, h);
    fill(g, m, '#e8e6df', '#000', 0, 30, w, 4);
    rect(g, '#fff', 102, 70, 12, 14);
    rect(g, '#fff', 136, 70, 12, 14);
    fill(g, m, '#dcd8ce', TINT, 0, h - 22, 76, 22);
    fill(g, m, '#dcd8ce', TINT, 178, h - 22, 78, 22);
  }
  fill(g, m, '#f2efe8', TINT, 0, 0, w, 10);
  fill(g, m, '#e9e5dc', TINT, 0, 0, 8, h);
  fill(g, m, '#e9e5dc', TINT, w - 8, 0, 8, h);
  rect(g, 'rgba(40,25,30,.35)', 8, 10, w - 16, 8);
}
