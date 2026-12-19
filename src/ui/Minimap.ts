import type { Vec } from '../core/math';
import type { MapPackage } from '../world/MapPackage';
import { el } from './dom';

const PER_METRE = 3;
const RANGE = 62;
const FILL: Record<string, string> = { park: '#b9cf95', grass: '#b9cf95', campus: '#e3d9bd', water: '#9ccbd0', playground: '#e2b89a', pitch: '#b9cf95' };

/** A small plan around the player that turns with the camera. */
export class Minimap {
  readonly canvas = el('canvas', 'minimap', [], { width: '264', height: '264', role: 'img', 'aria-label': '小地圖' });
  private plan = document.createElement('canvas');
  private half: number;

  constructor(private map: MapPackage) {
    this.half = map.meta.radius + 20;
    this.plan.width = this.plan.height = this.half * 2 * PER_METRE;
    const g = this.plan.getContext('2d')!;
    g.scale(PER_METRE, PER_METRE);
    g.translate(this.half, this.half);
    g.lineJoin = g.lineCap = 'round';
    const trace = (line: readonly Vec[]) => {
      g.beginPath();
      line.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
    };
    g.fillStyle = '#f2e7cf';
    g.fillRect(-this.half, -this.half, this.half * 2, this.half * 2);
    for (const a of map.areas) {
      const fill = FILL[a.type];
      if (!fill) continue;
      trace(a.ring);
      g.fillStyle = fill;
      g.fill();
    }
    for (const top of [false, true])
      for (const r of map.roads) {
        trace(r.line);
        g.lineWidth = r.width + (top ? 0 : 2);
        g.strokeStyle = top ? '#fffaf0' : '#d3c2a2';
        g.stroke();
      }
    for (const b of map.buildings) {
      if (b.minHeight > 3) continue;
      trace(b.ring);
      g.closePath();
      g.fillStyle = b.metro ? '#5f93c4' : '#cfb08e';
      g.fill();
      g.lineWidth = 0.5;
      g.strokeStyle = '#a98867';
      g.stroke();
    }
  }

  /** The whole city, north up; squares the player has not been near stay under paper. */
  overview(canvas: HTMLCanvasElement, cell: number, unknown: Iterable<[number, number]>, marks: readonly { x: number; z: number }[], player: { x: number; z: number }): void {
    const g = canvas.getContext('2d')!;
    const size = canvas.width;
    const k = size / 2 / this.half;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.plan, 0, 0, size, size);
    g.setTransform(k, 0, 0, k, size / 2, size / 2);
    g.fillStyle = '#d9c49d';
    for (const [i, j] of unknown) g.fillRect(i * cell - 0.1, j * cell - 0.1, cell + 0.2, cell + 0.2);
    const dot = (x: number, z: number, r: number, color: string) => {
      g.beginPath();
      g.arc(x, z, r, 0, Math.PI * 2);
      g.fillStyle = color;
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = '#fffaf0';
      g.stroke();
    };
    for (const m of marks) dot(m.x, m.z, 3.6, '#e3a032');
    dot(player.x, player.z, 4.4, '#c9503f');
  }

  draw(x: number, z: number, heading: number, yaw: number, people: readonly { x: number; z: number }[]): void {
    const g = this.canvas.getContext('2d')!;
    const size = this.canvas.width;
    const k = size / 2 / RANGE;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, size, size);
    g.save();
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#e7d8b8';
    g.fillRect(0, 0, size, size);
    g.translate(size / 2, size / 2);
    g.rotate(yaw);
    g.scale(k, k);
    g.translate(-x, -z);
    g.drawImage(this.plan, -this.half, -this.half, this.half * 2, this.half * 2);
    const spot = (px: number, pz: number, r: number, color: string) => {
      g.beginPath();
      g.arc(px, pz, r, 0, Math.PI * 2);
      g.fillStyle = color;
      g.fill();
      g.lineWidth = 0.9;
      g.strokeStyle = '#fffaf0';
      g.stroke();
    };
    for (const t of this.map.interactables) spot(t.x, t.z, 2.3, '#e3a032');
    for (const p of people) spot(p.x, p.z, 1.7, '#6fa36a');
    g.translate(x, z);
    g.rotate(Math.PI - heading);
    g.beginPath();
    g.moveTo(0, -5.2);
    g.lineTo(3.6, 3.8);
    g.lineTo(0, 1.8);
    g.lineTo(-3.6, 3.8);
    g.closePath();
    g.fillStyle = '#c9503f';
    g.strokeStyle = '#fffaf0';
    g.lineWidth = 1.2;
    g.stroke();
    g.fill();
    g.restore();
    // North marker on the rim.
    const a = yaw - Math.PI / 2;
    const r = size / 2 - 20;
    g.fillStyle = '#7a4d3a';
    g.font = '800 24px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r);
  }
}
