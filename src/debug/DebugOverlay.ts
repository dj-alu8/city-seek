import { Vector3 } from 'three';
import type { Game } from '../core/Game';
import type { Quest, Stage } from '../quest/book';
import { generateQuests } from '../quest/generate';
import { nearestSpot, searchSpots } from '../quest/spots';
import type { Entity } from '../semantic/SemanticWorld';
import { el } from '../ui/dom';

const LAYERS = { ids: '物件 ID', treasures: '藏寶位置', radii: '互動範圍', walk: '可行走區域', related: '任務相關物件' };
type Layer = keyof typeof LAYERS;

/** Development tools drawn over the game. Only loaded with `?debug=1`, and every layer starts switched off. */
export class DebugOverlay {
  private canvas = el('canvas', 'debug-view');
  private on = new Set<Layer>();
  private note = el('output');
  private seed = 1;
  private v = new Vector3();

  constructor(private game: Game, host: HTMLElement) {
    this.canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none';
    host.querySelector('.hud')!.before(this.canvas);
    const toggles = Object.entries(LAYERS).map(([id, label]) => {
      const box = el('input', '', [], { type: 'checkbox' });
      box.addEventListener('change', () => {
        this.on[box.checked ? 'add' : 'delete'](id as Layer);
        box.blur();
      });
      return el('label', '', [box, label], { style: 'display:flex;gap:6px;min-height:28px;align-items:center' });
    });
    const act = (label: string, run: () => void) => {
      const b = el('button', '', label, { type: 'button', style: 'min-height:36px' });
      b.addEventListener('click', () => {
        b.blur();
        run();
      });
      return b;
    };
    const panel = el('details', 'debug', [
      el('summary', '', '除錯', { style: 'cursor:pointer;font-weight:700' }), ...toggles,
      act('重新生成尋寶任務', () => this.regenerate()), act('重置遊戲進度', () => {
        this.game.resetProgress();
        this.note.textContent = '進度已清除';
      }), this.note,
    ], { style: 'position:fixed;left:50%;translate:-50% 0;top:8px;background:#fbf3e1e6;border:1px solid #b98d64;border-radius:8px;padding:3px 10px;font-size:13px;z-index:4;max-width:230px' });
    panel.addEventListener('toggle', () => (panel.style.paddingBottom = panel.open ? '10px' : '3px'));
    host.append(panel);
    const frame = () => {
      requestAnimationFrame(frame);
      this.draw();
    };
    frame();
  }

  private regenerate(): void {
    const { hunt } = this.game.inspect!;
    const { book } = hunt.log;
    const rewards = book.souvenirs.filter((s) => s.pool).map((s) => s.id);
    const taken = book.quests.filter((q) => !q.generated).flatMap((q) => q.stages.flatMap((s) => ('target' in s ? [s.target] : [])));
    const quests = rewards.length ? generateQuests(hunt.query, { seed: ++this.seed, count: 5, rewards, avoid: taken }) : [];
    this.game.changeQuest(() => hunt.regenerate(quests));
    this.note.textContent = `seed ${this.seed}：${quests.length} 個任務`;
  }

  private draw(): void {
    const g = this.canvas.getContext('2d')!;
    const scale = devicePixelRatio;
    const [w, h] = [innerWidth, innerHeight];
    if (this.canvas.width !== Math.round(w * scale) || this.canvas.height !== Math.round(h * scale)) {
      this.canvas.width = Math.round(w * scale);
      this.canvas.height = Math.round(h * scale);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const now = this.on.size && this.game.inspect;
    if (!now) return;
    const { hunt, rig, stage: { player } } = now;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.font = '11px system-ui, sans-serif';
    const at = (x: number, z: number, y = 0.1): [number, number] => {
      this.v.set(x, y, z).project(rig.camera);
      return [((this.v.x + 1) / 2) * w, ((1 - this.v.y) / 2) * h];
    };
    const near = (x: number, z: number) => Math.hypot(x - player.x, z - player.z) < rig.reach + 4;
    const ring = (x: number, z: number, r: number, color: string, fill = false) => {
      g.beginPath();
      for (let i = 0; i <= 28; i++) g.lineTo(...at(x + Math.cos((i / 14) * Math.PI) * r, z + Math.sin((i / 14) * Math.PI) * r));
      g.strokeStyle = g.fillStyle = color;
      g.lineWidth = 2;
      if (fill) g.fill();
      g.stroke();
    };
    const tag = (x: number, z: number, text: string, color: string, y = 0.1) => {
      const [sx, sy] = at(x, z, y);
      g.lineWidth = 3;
      g.strokeStyle = '#fffaf0';
      g.strokeText(text, sx + 4, sy);
      g.fillStyle = color;
      g.fillText(text, sx + 4, sy);
    };
    const outline = (e: Entity, color: string) => {
      if (!e.shape) return ring(e.x, e.z, Math.max(0.6, Math.max(e.box.w, e.box.d) / 2), color);
      g.beginPath();
      for (const [x, z] of e.shape.points) g.lineTo(...at(x, z));
      if (e.shape.closed) g.closePath();
      g.strokeStyle = color;
      g.lineWidth = 3;
      g.stroke();
    };

    if (this.on.has('walk')) {
      g.fillStyle = 'rgb(60 160 90 / 0.4)';
      hunt.query.reach.each((x, z) => {
        if (!near(x, z)) return;
        const [sx, sy] = at(x, z);
        g.fillRect(sx - 2, sy - 1.5, 4, 3);
      });
    }
    const { world } = hunt.query;
    if (this.on.has('ids')) for (const e of world.all) if (near(e.x, e.z)) tag(e.x, e.z, e.id, '#5b2d86', e.shape ? 0.1 : 0.8);
    const spots = searchSpots(hunt.query);
    if (this.on.has('radii')) {
      for (const s of spots) if (near(s.x, s.z)) ring(s.x, s.z, s.radius, '#3878c7');
      for (const t of world.map.interactables) if (near(t.x, t.z)) ring(t.x, t.z, t.radius, '#e3a032');
      const spot = nearestSpot(player.x, player.z, spots);
      if (spot) ring(spot.x, spot.z, spot.radius, 'rgb(56 120 199 / 0.25)', true);
    }
    const targets = (q: Quest, draw: (s: Stage, i: number) => void) => q.stages.forEach(draw);
    if (this.on.has('treasures'))
      for (const q of hunt.log.book.quests)
        targets(q, (s, i) => {
          const p = 'photo' in s ? s.photo : world.get(s.target);
          if (!p || !near(p.x, p.z)) return;
          ring(p.x, p.z, 'photo' in s ? 3.5 : 1, '#d0342c');
          tag(p.x, p.z, `${q.title}${q.stages.length > 1 ? ` #${i + 1}` : ''}`, '#d0342c', 1.4);
        });
    if (this.on.has('related') && hunt.log.stage) {
      const s = hunt.log.stage;
      if ('photo' in s) ring(s.photo.x, s.photo.z, 3.5, '#d0342c');
      else {
        const ids = s.where.flatMap((c) => Object.entries(c).flatMap(([k, v]) => (k !== 'is' && typeof v === 'string' ? [v] : [])));
        for (const id of new Set([...ids, s.target])) {
          const e = world.get(id);
          if (e) outline(e, id === s.target ? '#d0342c' : '#12807a');
        }
      }
    }
  }
}
