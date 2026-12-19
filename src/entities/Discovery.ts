import { AdditiveBlending, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3, type Texture } from 'three';
import type { Region } from '../renderer/Atlas';
import { MeshBuilder } from '../renderer/MeshBuilder';
import type { WorldMaterials } from '../renderer/materials';

const SPARKS = 26;
const OPEN_AT = 0.75;
const LENGTH = 2.3;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Overshoots a little before it settles. */
const bounce = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
const unit = (t: number) => Math.max(0, Math.min(1, t));

/** The chest that comes up when a treasure is found. Built with the map, so finding one never stutters. */
export class Discovery {
  readonly group = new Group();
  private chest = new Group();
  private lid: Mesh;
  private glow: Mesh;
  private sparks: InstancedMesh;
  private time = -1;
  private done: () => void = () => {};

  constructor(white: Region, materials: WorldMaterials, dot: Texture) {
    const wood = { color: '#b06f3e' };
    const dark = { color: '#8a5230' };
    const gold = { color: '#e9b64a' };
    const base = new MeshBuilder(white);
    base.box(0, 0, 0, 0.86, 0.4, 0.56, { ...wood, ao: [0.7, 1] }, { top: { color: '#5b3522' } });
    for (const x of [-0.36, 0.36]) base.box(x, 0, 0, 0.1, 0.42, 0.6, gold);
    base.box(0, 0.36, 0, 0.9, 0.05, 0.6, dark);
    const lid = new MeshBuilder(white);
    // Hinged at the back edge.
    lid.box(0, 0, 0.29, 0.88, 0.16, 0.58, wood, { top: { color: '#c58249' } });
    lid.box(0, 0.16, 0.29, 0.8, 0.07, 0.42, { color: '#c58249' });
    for (const x of [-0.36, 0.36]) lid.box(x, 0, 0.29, 0.1, 0.19, 0.62, gold);
    lid.box(0, -0.1, 0.6, 0.16, 0.2, 0.05, gold);
    this.lid = new Mesh(lid.build(), materials.single);
    this.lid.position.set(0, 0.41, -0.29);
    this.chest.add(new Mesh(base.build(), materials.single), this.lid);

    const light = { map: dot, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: AdditiveBlending };
    this.glow = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ ...light, color: '#ffce6a' }));
    this.sparks = new InstancedMesh(new PlaneGeometry(0.2, 0.2), new MeshBasicMaterial({ ...light, color: '#ffe9a8' }), SPARKS);
    this.sparks.frustumCulled = false;
    this.group.add(this.chest, this.glow, this.sparks);
    this.group.visible = false;
  }

  get running(): boolean {
    return this.time >= 0;
  }

  /** Resolves once the lid is open. The chest stays until `hide`. */
  play(x: number, z: number, yaw: number): Promise<void> {
    this.group.position.set(x, 0, z);
    this.group.rotation.y = yaw;
    this.group.visible = true;
    this.time = still() ? LENGTH - 0.4 : 0;
    this.pose();
    return new Promise((done) => (this.done = done));
  }

  hide(): void {
    this.group.visible = false;
    this.time = -1;
  }

  update(dt: number): void {
    if (!this.running) return;
    const before = this.time;
    this.time += dt;
    this.pose();
    if (before < LENGTH && this.time >= LENGTH) this.done();
  }

  dispose(): void {
    this.group.traverse((o) => o instanceof Mesh && o.geometry.dispose());
    for (const m of [this.glow, this.sparks]) (m.material as MeshBasicMaterial).dispose();
    this.sparks.dispose();
  }

  private pose(): void {
    const rise = bounce(unit(this.time / 0.6));
    const open = unit((this.time - OPEN_AT) / 0.5);
    this.chest.scale.setScalar(Math.max(0.01, rise));
    this.lid.rotation.x = -1.9 * (open ? bounce(open) : 0);
    this.glow.position.set(0, 0.75, 0.1);
    this.glow.scale.setScalar(0.2 + open * (2.5 + Math.sin(this.time * 5) * 0.12));
    (this.glow.material as MeshBasicMaterial).opacity = open * 0.75;
    const m = new Matrix4();
    for (let i = 0; i < SPARKS; i++) {
      const t = (this.time - OPEN_AT - (i % 9) * 0.07) / 1.3;
      const life = t > 0 ? (still() ? Math.min(t, 0.4) : t % 1.35) : -1;
      const turn = i * 2.39996;
      const out = 0.2 + life * (0.5 + (i % 5) * 0.14);
      const size = life > 0 && life < 1 ? Math.sin(life * Math.PI) * (0.7 + (i % 3) * 0.45) : 0;
      m.compose(new Vector3(Math.cos(turn) * out, 0.45 + life * (1.5 + (i % 4) * 0.2) - life * life * 0.6, Math.sin(turn) * out * 0.6), new Quaternion(), new Vector3(size, size, size));
      this.sparks.setMatrixAt(i, m);
    }
    this.sparks.instanceMatrix.needsUpdate = true;
  }
}
