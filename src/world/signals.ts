import { Color, InstancedMesh, Matrix4, MeshBasicMaterial, SphereGeometry, Vector3 } from 'three';
import type { MapObject } from './MapPackage';
import { signalHeads } from './props';

export type Light = 'green' | 'yellow' | 'red';

const GREEN = 13;
const YELLOW = 2.5;
const CLEAR = 2;
const HALF = GREEN + YELLOW + CLEAR;

/** Two crossing groups share one cycle; everybody is red for a moment in between. */
export function signalState(time: number, group: number): Light {
  const t = (((time + group * HALF) % (HALF * 2)) + HALF * 2) % (HALF * 2);
  return t < GREEN ? 'green' : t < GREEN + YELLOW ? 'yellow' : 'red';
}

const ON = { red: new Color('#ff4a3d'), yellow: new Color('#ffc340'), green: new Color('#3fe6a0') };
const OFF = new Color('#2c3331');

interface Lamp { group: number; light: Light; walk: boolean }

export class SignalLamps {
  readonly mesh: InstancedMesh;
  private lamps: Lamp[] = [];
  private shown = '';

  constructor(objects: readonly MapObject[]) {
    const places: Matrix4[] = [];
    const put = (o: MapObject, x: number, y: number, z: number, r: number, lamp: Lamp) => {
      const m = new Matrix4().makeRotationY(o.rot).setPosition(o.x, 0, o.z);
      places.push(m.multiply(new Matrix4().makeTranslation(x, y, z)).scale(new Vector3(r, r, r * 0.35)));
      this.lamps.push(lamp);
    };
    for (const o of objects) {
      const group = o.group ?? 0;
      if (o.type === 'signal')
        for (const x of signalHeads(o))
          // Seen from the front, red is on the left.
          (['red', 'yellow', 'green'] as const).forEach((light, i) => put(o, x - 0.42 + i * 0.42, 5.94, 0.2, 0.15, { group, light, walk: false }));
      else if (o.type === 'pedSignal') {
        put(o, 0, 2.68, 0.25, 0.13, { group, light: 'red', walk: true });
        put(o, 0, 2.34, 0.25, 0.13, { group, light: 'green', walk: true });
      }
    }
    this.mesh = new InstancedMesh(new SphereGeometry(1, 10, 8), new MeshBasicMaterial({ toneMapped: false }), Math.max(1, places.length));
    this.mesh.count = places.length;
    places.forEach((m, i) => this.mesh.setMatrixAt(i, m));
    this.mesh.frustumCulled = false;
    this.update(0);
  }

  update(time: number): void {
    const now = [signalState(time, 0), signalState(time, 1)];
    if (now.join() === this.shown) return;
    this.shown = now.join();
    this.lamps.forEach((l, i) => {
      let state = now[l.group % 2]!;
      if (l.walk && state === 'yellow') state = 'red';
      this.mesh.setColorAt(i, state === l.light ? ON[l.light] : OFF);
    });
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicMaterial).dispose();
    this.mesh.dispose();
  }
}
