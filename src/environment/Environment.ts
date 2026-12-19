import { Color, DirectionalLight, Fog, HemisphereLight, type Scene } from 'three';
import { lerp } from '../core/math';
import type { Quality } from '../core/quality';
import { shared } from '../renderer/materials';

interface Key { hour: number; sun: string; power: number; sky: string; ground: string; fill: number; fog: string; night: number }

/** Light over one day. Values between keys are interpolated. */
const DAY: Key[] = [
  { hour: 0, sun: '#8ea6e0', power: 0.95, sky: '#7386c4', ground: '#6b5c82', fill: 1.75, fog: '#2d3358', night: 1 },
  { hour: 5, sun: '#9aa8dc', power: 0.8, sky: '#6a75ac', ground: '#5c4d6c', fill: 1.3, fog: '#4b4c77', night: 0.9 },
  { hour: 6.3, sun: '#ffc59a', power: 1.7, sky: '#b6bfdc', ground: '#a08a86', fill: 1.6, fog: '#e6c6b6', night: 0.3 },
  { hour: 8.5, sun: '#ffe6c4', power: 2.4, sky: '#dde0e8', ground: '#c9b29c', fill: 2.15, fog: '#e8ddc9', night: 0 },
  { hour: 12, sun: '#fff3df', power: 2.5, sky: '#e2e6ec', ground: '#ceb9a2', fill: 2.25, fog: '#ebe3d0', night: 0 },
  { hour: 15.5, sun: '#ffe2b4', power: 2.55, sky: '#dcdce6', ground: '#ceb196', fill: 2.15, fog: '#f0dfc2', night: 0 },
  { hour: 17.4, sun: '#ffba7c', power: 2.3, sky: '#cdbfd4', ground: '#b8968a', fill: 1.85, fog: '#eec2a0', night: 0.35 },
  { hour: 18.6, sun: '#d99ab0', power: 1.3, sky: '#9a94c8', ground: '#82698a', fill: 1.75, fog: '#80709c', night: 0.85 },
  { hour: 20, sun: '#8ea6e0', power: 1, sky: '#788ac8', ground: '#705f84', fill: 1.8, fog: '#343a63', night: 1 },
  { hour: 24, sun: '#8ea6e0', power: 0.95, sky: '#7386c4', ground: '#6b5c82', fill: 1.75, fog: '#2d3358', night: 1 },
];

const DISTANCE = 160;

export class Environment {
  readonly sun = new DirectionalLight();
  private fill = new HemisphereLight();
  private fog = new Fog('#fff', 1, 2);
  private background = new Color();
  private hour = 12;
  private at: [number, number, number] = [Infinity, Infinity, 0];
  private dirty = true;
  night = 0;

  constructor(scene: Scene, quality: Quality) {
    scene.add(this.sun, this.sun.target, this.fill);
    scene.fog = this.fog;
    scene.background = this.background;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(quality.shadowSize);
    this.sun.shadow.autoUpdate = false;
    this.sun.shadow.radius = 2.2;
    this.setHour(12);
  }

  dispose(): void {
    this.sun.dispose();
  }

  setRange(radius: number): void {
    this.fog.near = radius + 5;
    this.fog.far = radius + 48;
  }

  /** Objects that cast shadows changed. */
  touch(): void {
    this.dirty = true;
  }

  setHour(hour: number): void {
    hour = ((hour % 24) + 24) % 24;
    const i = DAY.findIndex((k) => k.hour > hour);
    const [a, b] = [DAY[i - 1]!, DAY[i]!];
    const t = (hour - a.hour) / (b.hour - a.hour);
    const mix = (out: Color, p: string, q: string) => out.set(p).lerp(new Color(q), t);
    mix(this.sun.color, a.sun, b.sun);
    this.sun.intensity = lerp(a.power, b.power, t);
    mix(this.fill.color, a.sky, b.sky);
    mix(this.fill.groundColor, a.ground, b.ground);
    this.fill.intensity = lerp(a.fill, b.fill, t);
    mix(this.fog.color, a.fog, b.fog);
    this.background.copy(this.fog.color);
    this.night = lerp(a.night, b.night, t);
    shared.uNight.value = this.night;
    // Shadow edges crawl if the sun moves every frame, so its direction follows in small steps.
    const step = Math.round(hour * 12) / 12;
    if (step !== this.hour) {
      this.hour = step;
      this.dirty = true;
    }
  }

  /** Keeps the shadow map centred on the visible area. */
  follow(x: number, z: number, reach: number): void {
    const size = Math.ceil((reach + 10) / 6) * 6;
    const [cx, cz] = [Math.round(x / 4) * 4, Math.round(z / 4) * 4];
    if (cx === this.at[0] && cz === this.at[1] && size === this.at[2] && !this.dirty) return;
    this.at = [cx, cz, size];
    this.dirty = false;
    const day = this.hour > 5.5 && this.hour < 18.5;
    // East in the morning, south at noon, west in the evening; never so low that streets drown in shadow.
    const t = day ? (this.hour - 5.5) / 13 : 0.35;
    const azimuth = lerp(1.25, -1.25, t);
    const height = lerp(0.62, 1.02, Math.sin(t * Math.PI));
    const flat = Math.cos(height) * DISTANCE;
    this.sun.position.set(cx + Math.sin(azimuth) * flat, Math.sin(height) * DISTANCE, cz + Math.cos(azimuth) * flat);
    this.sun.target.position.set(cx, 0, cz);
    this.sun.target.updateMatrixWorld();
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -size;
    c.right = c.top = size;
    c.near = 1;
    c.far = DISTANCE + size * 2 + 20;
    c.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = (size * 2 * 1.6) / this.sun.shadow.mapSize.x;
    this.sun.shadow.needsUpdate = true;
  }
}
