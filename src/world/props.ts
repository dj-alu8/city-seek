import { seeded, pick } from '../core/rng';
import type { MeshBuilder, P3, Paint } from '../renderer/MeshBuilder';
import type { Tiles } from '../renderer/tiles';
import type { MapObject } from './MapPackage';

/** Types with many copies: one geometry per variant, drawn as instances. Everything else is merged into its chunk. */
export const INSTANCED = new Set(['tree', 'bush', 'streetlight', 'scooter', 'planter', 'cone', 'youbike', 'bench', 'bin']);
/** Painted on the ground, nothing to build. */
export const FLAT = new Set(['motoBay']);

export const SCOOTER_COLORS = ['#e8e4da', '#3d4147', '#c9503f', '#4f7fa8', '#e0b04a', '#7fa894', '#d98f7a', '#8d9aa6'];

const LEAF = [['#7fb35c', '#6aa052', '#94c069'], ['#5f9a5c', '#4f8752', '#78ad66'], ['#a3b958', '#8ba84c', '#b9c96c']];

const METAL = '#70797c';
const DARK = '#41464b';

export function variantOf(o: MapObject): string {
  return o.type === 'tree' ? `tree/${(o.variant ?? 0) % 3}` : o.type === 'streetlight' ? `streetlight/${o.tall ? 1 : 0}` : o.type;
}

/** Builds one object around the builder's current frame; the front faces +z. */
export function buildProp(g: MeshBuilder, t: Tiles, o: MapObject): void {
  const make = PROPS[o.type];
  if (make) make(g, t, o);
  else {
    // Unknown types stay visible, so a missing model is noticed instead of silently blocking the way.
    console.warn(`no model for ${o.type}`);
    g.box(0, 0, 0, 0.6, 0.9, 0.6, { color: '#c9b79c', ao: [0.7, 1] });
  }
}

type Make = (g: MeshBuilder, t: Tiles, o: MapObject) => void;

const PROPS: Record<string, Make> = {
  tree(g, t, o) {
    const v = (o.variant ?? 0) % 3;
    const rng = seeded(`tree/${v}`);
    const bark: Paint = { color: ['#8a6a4f', '#7c6350', '#96795a'][v]!, ao: [0.7, 1] };
    g.cylinder(0, 0, 0, 0.2, 0.13, 2.6, bark, 7);
    g.bar([0, 2, 0], [0.7, 3.3, 0.2], 0.07, bark, 5);
    g.bar([0, 2.1, 0], [-0.6, 3.2, -0.35], 0.07, bark, 5);
    // Square planting hole.
    g.box(0, 0, 0, 1.15, 0.12, 1.15, { color: '#cbbda6' }, { top: { color: '#8b6f55' } });
    const crowns = [[0, 4.1, 0, 1.55], [0.95, 3.5, 0.35, 1.05], [-0.85, 3.45, -0.4, 1.1], [0.15, 3.35, -0.95, 0.95], [-0.25, 3.4, 0.95, 1], [0.3, 5, 0.1, 1]];
    const tall = [1, 1.18, 0.92][v]!;
    for (const [x, y, z, r] of crowns as [number, number, number, number][]) {
      const k = 0.88 + rng() * 0.24;
      g.blob(x, y * tall, z, r * k, r * k * 0.82, r * k, { region: t.leaves, color: pick(rng, LEAF[v]!), ao: [0.55, 1.08] });
    }
  },
  bush(g, t) {
    for (const [x, z, r] of [[-0.35, 0, 0.5], [0.35, 0.1, 0.45], [0, -0.2, 0.55]] as const)
      g.blob(x, r * 0.65, z, r, r * 0.85, r, { region: t.leaves, color: r > 0.5 ? '#6fa257' : '#86b465', ao: [0.5, 1.05] });
  },
  planter(g, t) {
    g.box(0, 0, 0, 1.5, 0.5, 0.6, { color: '#d9cbb4', ao: [0.7, 1] }, { top: { color: '#7b614a' } });
    for (const [x, r, c] of [[-0.48, 0.33, '#79aa5c'], [0, 0.38, '#93ba68'], [0.48, 0.32, '#6b9f58']] as const)
      g.blob(x, 0.5 + r * 0.55, 0, r, r * 0.9, r * 0.85, { region: t.leaves, color: c, ao: [0.6, 1.05] }, 1);
    for (const [x, z, c] of [[-0.3, 0.2, '#e8869a'], [0.25, 0.22, '#f3d06b'], [0.6, 0.1, '#e8869a']] as const) g.blob(x, 0.86, z, 0.09, 0.09, 0.09, { color: c }, 0);
  },
  streetlight(g, _t, o) {
    const h = o.tall ? 7.2 : 4.6;
    const pole: Paint = { color: o.tall ? '#8b9794' : '#5e7a72', ao: [0.75, 1] };
    g.cylinder(0, 0, 0, 0.17, 0.14, 0.7, pole, 8);
    g.cylinder(0, 0.7, 0, 0.09, 0.06, h - 0.7, pole, 7);
    const reach = o.tall ? 1.9 : 0.9;
    g.bar([0, h, 0], [0, h + 0.35, reach], 0.05, pole);
    g.box(0, h + 0.24, reach + 0.15, 0.32, 0.14, 0.85, { color: '#dfe3dd' });
    g.quad([-0.14, h + 0.23, reach - 0.2], [0.14, h + 0.23, reach - 0.2], [0.14, h + 0.23, reach + 0.5], [-0.14, h + 0.23, reach + 0.5], lamp('#fff0cf'));
    g.box(0, h + 0.16, reach + 0.15, 0.24, 0.08, 0.66, lamp('#fff0cf'));
  },
  scooter(g) {
    const body: Paint = { color: '#ffffff', instance: 1, ao: [0.85, 1] };
    const tyre: Paint = { color: '#33363a' };
    for (const z of [-0.62, 0.62]) {
      g.bar([-0.06, 0.25, z], [0.06, 0.25, z], 0.25, tyre, 10);
      g.bar([-0.075, 0.25, z], [0.075, 0.25, z], 0.12, { color: '#c8ccca' }, 8);
    }
    g.box(0, 0.24, 0.02, 0.32, 0.1, 0.7, { color: '#5b5f63' });
    // Rear body and seat.
    g.blob(0, 0.52, -0.48, 0.2, 0.23, 0.5, body);
    g.blob(0, 0.76, -0.42, 0.17, 0.1, 0.46, { color: '#3a3330' });
    g.box(0, 0.6, -0.97, 0.2, 0.1, 0.06, { color: '#c8473b' });
    // Front shield, fender, handlebar and lamp.
    g.bar([0, 0.28, 0.6], [0, 1, 0.4], 0.055, { color: '#8e9492' });
    g.box(0, 0.32, 0.4, 0.4, 0.56, 0.11, body);
    g.blob(0, 0.44, 0.64, 0.12, 0.13, 0.26, body);
    g.blob(0, 0.98, 0.42, 0.17, 0.12, 0.14, body);
    g.blob(0, 0.98, 0.53, 0.07, 0.07, 0.05, lamp('#fff4d6', 0.15), 0);
    g.bar([-0.32, 1.04, 0.36], [0.32, 1.04, 0.36], 0.028, { color: DARK });
    for (const x of [-0.3, 0.3]) {
      g.bar([x, 1.04, 0.36], [x * 1.1, 1.26, 0.42], 0.014, { color: DARK }, 4);
      g.blob(x * 1.1, 1.3, 0.42, 0.075, 0.055, 0.025, { color: '#4c5358' }, 0);
    }
    g.bar([0.05, 0.3, -0.1], [-0.28, 0.02, -0.06], 0.02, { color: DARK }, 4);
    g.box(0, 0.4, -0.99, 0.2, 0.13, 0.02, { color: '#f4f4ee' });
  },
  youbike(g) {
    const frame: Paint = { color: '#f0b93c' };
    for (const z of [-0.52, 0.52]) {
      g.bar([-0.025, 0.31, z], [0.025, 0.31, z], 0.31, { color: '#3d4144' }, 12);
      g.bar([-0.03, 0.31, z], [0.03, 0.31, z], 0.24, { color: '#d5dad7' }, 12);
    }
    g.bar([0, 0.31, -0.52], [0, 0.36, -0.05], 0.035, frame);
    g.bar([0, 0.36, -0.05], [0, 0.78, 0.36], 0.05, frame);
    g.bar([0, 0.36, -0.05], [0, 0.92, -0.2], 0.035, frame);
    g.bar([0, 0.31, 0.52], [0, 1.05, 0.34], 0.035, { color: '#e9ece8' });
    g.blob(0, 0.95, -0.22, 0.09, 0.05, 0.15, { color: '#3a3330' });
    g.bar([-0.27, 1.05, 0.32], [0.27, 1.05, 0.32], 0.022, { color: DARK });
    g.box(0, 0.72, 0.6, 0.34, 0.24, 0.26, { color: '#5b6064' });
    // Dock.
    g.box(0, 0, 0.92, 0.2, 0.85, 0.2, { color: '#e9ebe6', ao: [0.75, 1] }, { top: { color: '#f0b93c' } });
  },
  bench(g) {
    for (const x of [-0.62, 0.62]) {
      g.box(x, 0, 0, 0.08, 0.42, 0.42, { color: METAL, ao: [0.7, 1] });
      g.box(x, 0.42, -0.2, 0.08, 0.42, 0.06, { color: METAL });
    }
    for (const z of [-0.12, 0.04, 0.2]) g.box(0, 0.42, z, 1.6, 0.05, 0.13, { color: '#c08a5a' });
    for (const y of [0.58, 0.74]) g.box(0, y, -0.2, 1.6, 0.11, 0.04, { color: '#b57f52' });
  },
  bin(g) {
    g.box(0, 0, 0, 0.5, 0.82, 0.42, { color: '#7f9a86', ao: [0.7, 1] }, { top: { color: '#5f7a68' } });
    g.box(0, 0.6, 0.215, 0.32, 0.1, 0.01, { color: '#2f3a35' });
  },
  cone(g) {
    g.box(0, 0, 0, 0.36, 0.05, 0.36, { color: '#c95a35' });
    g.cylinder(0, 0.05, 0, 0.14, 0.035, 0.6, { color: '#ea6f41' }, 10);
    g.cylinder(0, 0.28, 0, 0.105, 0.075, 0.14, { color: '#fff7ea' }, 10);
  },
  signal(g, _t, o) {
    const pole: Paint = { color: '#7d8b88', ao: [0.75, 1] };
    const arm = o.arm ?? 4;
    g.cylinder(0, 0, 0, 0.2, 0.17, 0.5, pole, 8);
    g.cylinder(0, 0.5, 0, 0.11, 0.09, 5.9, pole, 8);
    g.bar([0, 5.9, 0], [-arm, 6.15, 0], 0.07, pole);
    g.box(0.16, 1.2, 0, 0.3, 0.55, 0.28, { color: '#b9c0bb' });
    for (const x of signalHeads(o)) {
      g.box(x, 5.72, 0.08, 1.3, 0.44, 0.22, { color: '#3f4a47' });
      g.box(x, 6.16, 0.14, 1.36, 0.05, 0.36, { color: '#333c3a' });
      for (const k of [-0.42, 0, 0.42]) g.blob(x + k, 5.94, 0.19, 0.15, 0.15, 0.03, { color: '#2a2f2e' });
    }
  },
  pedSignal(g) {
    g.cylinder(0, 0, 0, 0.1, 0.07, 2.9, { color: '#7d8b88', ao: [0.75, 1] }, 8);
    g.box(0, 2.15, 0.14, 0.36, 0.72, 0.22, { color: '#3f4a47' });
    g.box(0, 1.05, 0.1, 0.16, 0.24, 0.1, { color: '#f0c14b' });
  },
  busStop(g, t, o) {
    const name = o.name ?? '公車站';
    g.cylinder(0, 0, 0, 0.22, 0.2, 0.1, { color: METAL }, 12);
    g.cylinder(0, 0, 0, 0.05, 0.05, 2.9, { color: '#dfe3de', ao: [0.7, 1] }, 8);
    const sign: Paint = { region: t.plate(`bus/${name}`, 144, 176, '#2f8f83', [
      { text: '公車', y: 34, size: 38 },
      { text: name.replace(/\s*\(.*$/, ''), y: 84, size: 24, color: '#2b5d57' },
      { text: name.match(/\((.*)\)/)?.[1] ?? 'BUS STOP', y: 120, size: 18, color: '#2b5d57' },
    ], 0.5, (c) => {
      c.fillStyle = '#fffdf4';
      c.fillRect(8, 62, 128, 106);
      c.fillStyle = '#e2a33c';
      for (let i = 0; i < 4; i++) c.fillRect(16 + i * 30, 142, 24, 16);
    }), glow: 1 };
    g.box(0, 1.65, 0.06, 0.95, 1.2, 0.08, { color: '#26786e' }, { front: sign, back: sign });
    // Shelter.
    const post: Paint = { color: '#8c9895', ao: [0.75, 1] };
    for (const x of [1.1, 3.9]) g.box(x, 0, -0.55, 0.1, 2.5, 0.1, post);
    g.box(2.5, 2.5, -0.1, 3.4, 0.12, 1.5, { color: '#eef1ec' }, { top: { color: '#78b3a6' } });
    for (let i = 0; i < 3; i++) g.box(1.57 + i * 0.93, 0.4, -0.55, 0.9, 1.9, 0.04, { region: t.glass, glow: 0.5 });
    g.box(2.5, 0.42, -0.3, 2.2, 0.07, 0.36, { color: '#c08a5a' });
    for (const x of [1.6, 3.4]) g.box(x, 0, -0.3, 0.08, 0.42, 0.3, post);
  },
  totem(g, t, o) {
    const face: Paint = { region: stationPlate(t, o, true), glow: 1 };
    g.box(0, 0, 0, 1, 0.12, 0.42, { color: '#b9b2a8' });
    g.box(0, 0.12, 0, 0.86, 3.2, 0.26, { color: '#2b558d', ao: [0.8, 1] }, { front: face, back: face });
    g.box(0, 3.32, 0, 0.92, 0.07, 0.32, { color: '#ffd25e' });
  },
  mrtExit(g, t, o) {
    // Open stairwell with a glass canopy, 3.4 m wide, entered from the front.
    const granite: Paint = { color: '#b9b2a8', ao: [0.7, 1] };
    g.polygon([[-1.5, 2], [-1.5, -2], [1.5, -2], [1.5, 2]], 0.02, { color: '#8e8880' });
    for (let i = 0; i < 8; i++) g.box(0, 0.02, 1.6 - i * 0.42, 2.9, 0.015, 0.36, { color: ['#cfc8bb', '#bdb6aa', '#aaa398', '#969086', '#827c74', '#6e6963', '#5a5652', '#474441'][i]! });
    for (const x of [-1.6, 1.6]) {
      g.box(x, 0, 0, 0.2, 0.95, 4, granite);
      for (let i = 0; i < 2; i++) g.box(x, 0.95, 1 - i * 2, 0.05, 1.6, 1.95, { region: t.glass, glow: 0.5 });
      for (const z of [-1.95, 1.95]) g.box(x, 0, z, 0.16, 2.6, 0.16, { color: '#e8e8e2' });
    }
    g.box(0, 0, -2, 3.2, 2.5, 0.16, granite);
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const at = (k: number): [number, number] => [Math.cos(Math.PI * (1 - k / steps)) * 1.9, 2.6 + Math.sin((Math.PI * k) / steps) * 0.6];
      const [p, q] = [at(i), at(i + 1)];
      g.quad([p[0], p[1], 2.3], [q[0], q[1], 2.3], [q[0], q[1], -2.2], [p[0], p[1], -2.2], { region: t.glass, glow: 0.35 });
    }
    g.box(0, 2.45, 2.15, 3.3, 0.74, 0.14, { color: '#274f85' }, { front: { region: stationPlate(t, o, false), glow: 1 } });
  },
  roadSign(g, t, o) {
    const name = o.name ?? '';
    g.cylinder(0, 0, 0, 0.06, 0.05, 3, { color: '#b5bcb8', ao: [0.7, 1] }, 7);
    const w = Math.max(1.5, Math.min(2.6, name.length * 0.26));
    const face: Paint = { region: t.plate(`road/${name}`, 256, 56, '#2f7a56', [{ text: name, y: 29, size: 34 }], 0.5, (c) => {
      c.strokeStyle = '#f4f4ea';
      c.lineWidth = 3;
      c.strokeRect(4, 4, 248, 48);
    }), glow: 1 };
    g.box(0, 2.5, 0.07, w, 0.46, 0.05, { color: '#27664a' }, { front: face, back: face });
  },
  utilityBox(g, t, o) {
    // Transformer boxes painted with scenery are a familiar sight on Taiwanese pavements.
    const art = (o.art ?? 0) % 4;
    const [sky, hill, sun] = [['#bfe0e2', '#7fae74', '#f6cf6a'], ['#f6d9b4', '#d98b6a', '#fff1c8'], ['#cfe3c9', '#5f9a78', '#f2a98a'], ['#c9d5ee', '#7d90bd', '#f7e2a0']][art] as [string, string, string];
    const face: Paint = { region: t.plate(`box/${art}`, 128, 112, sky, [], 0, (c) => {
      c.fillStyle = sun;
      c.beginPath();
      c.arc(92, 30, 14, 0, 7);
      c.fill();
      c.fillStyle = hill;
      c.beginPath();
      c.ellipse(34, 112, 60, 46, 0, 0, 7);
      c.ellipse(104, 116, 52, 34, 0, 0, 7);
      c.fill();
      c.fillStyle = '#fffaf0';
      for (const x of [20, 48, 78, 104]) {
        c.beginPath();
        c.arc(x, 92, 5, 0, 7);
        c.fill();
      }
      c.fillStyle = 'rgba(40,60,60,.35)';
      c.fillRect(62, 0, 3, 112);
    }) };
    g.box(0, 0, 0, 1.5, 0.14, 0.82, { color: '#a9a49a' });
    g.box(0, 0.14, 0, 1.36, 1.16, 0.68, { color: hill, ao: [0.75, 1] }, { front: face, back: face, top: { color: '#8fa79a' } });
  },
  postbox(g, t) {
    // A red and a green one side by side: express and ordinary mail.
    for (const [x, c, text] of [[-0.36, '#c9473c', '限時'], [0.36, '#3f8a62', '平信']] as const) {
      g.box(x, 0, 0, 0.1, 0.5, 0.1, { color: DARK });
      g.box(x, 0.45, 0, 0.56, 0.95, 0.5, { color: c, ao: [0.8, 1] }, { front: { region: t.plate(`post/${text}`, 64, 96, c, [{ text, y: 58, size: 24 }], 0.1, (q) => {
        q.fillStyle = '#2b2b2b';
        q.fillRect(10, 18, 44, 8);
      }) } });
      g.blob(x, 1.4, 0, 0.28, 0.12, 0.25, { color: c });
    }
  },
  vending(g, t) {
    const face: Paint = { region: t.plate('vending', 96, 160, '#e9eef0', [{ text: '冷飲', y: 16, size: 20, color: '#c9503f' }], 0.9, (c) => {
      c.fillStyle = '#31414d';
      c.fillRect(8, 30, 80, 76);
      const drinks = ['#e07a5f', '#f2cc8f', '#81b29a', '#6d8fb3', '#f4f1de'];
      for (let i = 0; i < 15; i++) {
        c.fillStyle = drinks[(i * 3) % 5]!;
        c.fillRect(13 + (i % 5) * 15, 36 + Math.floor(i / 5) * 24, 10, 17);
      }
      c.fillStyle = '#5b6a72';
      c.fillRect(14, 124, 68, 22);
    }), glow: 1 };
    g.box(0, 0, 0, 1, 1.85, 0.78, { color: '#cf5f4d', ao: [0.75, 1] }, { front: face });
  },
  locker(g, t) {
    const face: Paint = { region: t.plate('locker', 160, 120, '#e7d4ae', [], 0.2, (c) => {
      for (let i = 0; i < 12; i++) {
        const [x, y] = [6 + (i % 4) * 38, 6 + Math.floor(i / 4) * 38];
        c.fillStyle = i === 5 ? '#4d7d92' : '#f5eed9';
        c.fillRect(x, y, 34, 34);
        c.fillStyle = '#8b7a5c';
        c.fillRect(x + 26, y + 15, 4, 6);
      }
    }), glow: 0.6 };
    g.box(0, 0, 0, 1.6, 1.6, 0.6, { color: '#cdb88c', ao: [0.75, 1] }, { front: face });
  },
  fountain(g) {
    g.cylinder(0, 0, 0, 0.16, 0.12, 0.8, { color: '#b9b2a8', ao: [0.7, 1] }, 10);
    g.cylinder(0, 0.8, 0, 0.18, 0.28, 0.14, { color: '#d9dfdd' }, 12);
    g.bar([0, 0.94, -0.12], [0, 1.1, 0], 0.025, { color: METAL });
  },
  playground(g) {
    const post: Paint = { color: '#e2a33c', ao: [0.8, 1] };
    for (const x of [-0.8, 0.5]) for (const z of [-0.7, 0.7]) g.cylinder(x, 0, z, 0.07, 0.07, 2.7, post);
    g.box(-0.15, 1.1, 0, 1.5, 0.12, 1.6, { color: '#6ea3b8' });
    for (const z of [-0.74, 0.74]) g.box(-0.15, 1.25, z, 1.3, 0.5, 0.06, { color: '#d9705a' });
    // Pitched roof.
    const roof: Paint = { color: '#d9705a' };
    const r = (x: number, y: number, z: number): P3 => [x, y, z];
    g.quad(r(-1.1, 2.6, 1), r(0.8, 2.6, 1), r(0.8, 3.3, 0), r(-1.1, 3.3, 0), roof);
    g.quad(r(0.8, 2.6, -1), r(-1.1, 2.6, -1), r(-1.1, 3.3, 0), r(0.8, 3.3, 0), { color: '#c9604c' });
    // Slide and ladder.
    g.quad(r(2.2, 0.15, 0.35), r(2.2, 0.15, -0.35), r(0.55, 1.2, -0.35), r(0.55, 1.2, 0.35), { color: '#f2cc6a' });
    for (const z of [-0.38, 0.38]) g.bar([0.55, 1.3, z], [2.2, 0.25, z], 0.06, { color: '#e2a33c' });
    for (const z of [-0.3, 0.3]) g.bar([-1.5, 0, z], [-0.85, 1.2, z], 0.04, post);
    for (let i = 1; i < 5; i++) g.bar([-1.5 + i * 0.14, i * 0.25, -0.3], [-1.5 + i * 0.14, i * 0.25, 0.3], 0.03, post);
  },
  greenGate(g, t, o) {
    // A planted wall with an opening; shaped like a spreading tree.
    const half = (o.length ?? 8) / 2;
    const rng = seeded('gate');
    const steel: Paint = { color: '#8d7358', ao: [0.7, 1] };
    for (let i = 0; i <= 10; i++) {
      const x = -half + (i / 10) * half * 2;
      if (Math.abs(x) < 1.2) continue;
      g.bar([x * 0.75, 0, 0], [x, 4.6, 0], 0.09, steel);
    }
    g.box(0, 4.5, 0, half * 2, 0.22, 0.9, steel);
    for (let i = 0; i < 46; i++) {
      const x = (rng() * 2 - 1) * half;
      const y = Math.abs(x) < 1.5 ? 3 + rng() * 2.6 : 0.7 + rng() * 4.8;
      const r = 0.4 + rng() * 0.42;
      g.blob(x, y, (rng() - 0.5) * 0.7, r, r * 0.85, r * 0.8, { region: t.leaves, color: pick(rng, ['#6fa257', '#86b465', '#5a9054', '#a3c46e']), ao: [0.6, 1.05] });
    }
  },
};

export function lamp(color: string, glow = 1): Paint {
  return { region: lampRegion ?? undefined, color, glow };
}

let lampRegion: Paint['region'];
/** Lamps use a tile that glows with its own colour; set once per atlas. */
export function prepareProps(t: Tiles): void {
  lampRegion = t.plate('lamp', 16, 16, '#fff0cf', [], 1);
}

/** Offsets of the heads along a signal's arm. */
export function signalHeads(o: MapObject): number[] {
  const arm = o.arm ?? 4;
  return arm > 5 ? [-arm + 0.5, -arm / 2] : [-arm + 0.5];
}

function stationPlate(t: Tiles, o: MapObject, upright: boolean): Paint['region'] {
  const { station = '', stationEn = '', ref = '' } = o;
  if (!upright)
    return t.plate(`exit/${station}/${ref}`, 320, 72, '#2f5f9e', [
      { text: station, x: 92, y: 28, size: 34, align: 'left' },
      { text: stationEn, x: 92, y: 56, size: 16, align: 'left', color: '#dbe8f7' },
      { text: ref, x: 44, y: 38, size: 50, color: '#3b3226' },
    ], 0.8, (g) => {
      g.fillStyle = '#ffd25e';
      g.fillRect(10, 8, 68, 56);
    });
  return t.plate(`totem/${station}/${ref}`, 88, 328, '#2f5f9e', [
    { text: '捷運', y: 34, size: 30 },
    ...[...station].slice(0, 6).map((c, i) => ({ text: c, y: 84 + i * 38, size: 34 })),
    { text: ref, y: 290, size: 44, color: '#3b3226' },
  ], 0.8, (g) => {
    g.fillStyle = '#ffd25e';
    g.fillRect(14, 262, 60, 54);
  });
}
