import { Color, Group, InstancedMesh, Matrix4, Mesh, type BufferGeometry, type Material, type Texture } from 'three';
import { occludes } from '../camera/occlusion';
import { CollisionWorld } from '../collision/CollisionWorld';
import { centroid, damp, type Vec } from '../core/math';
import type { Quality } from '../core/quality';
import { Atlas } from '../renderer/Atlas';
import { createWorldMaterials, FadeTable, shared, softDot, type WorldMaterials } from '../renderer/materials';
import { MeshBuilder } from '../renderer/MeshBuilder';
import { Tiles } from '../renderer/tiles';
import { buildBuilding, type StationSign } from './buildings';
import { buildGround } from './ground';
import type { Building, MapObject, MapPackage, Wall } from './MapPackage';
import { buildProp, FLAT, INSTANCED, prepareProps, SCOOTER_COLORS, variantOf } from './props';
import { SignalLamps } from './signals';

const CHUNK = 60;
/** One of four samples per pixel. */
const FADED = 0.26;
const REFILL = 4;

interface Chunk { x: number; z: number; r: number; base: Mesh; detail: Mesh; near: boolean }
interface Batch { mesh: InstancedMesh; objects: MapObject[]; matrices: Matrix4[]; colors: Color[] | null }
interface Fader { ids: number[]; parts: Building[]; x: number; z: number; far: number; now: number; goal: number }

const breathe = () => new Promise<void>((done) => setTimeout(done));

/** Everything static in one map: ground, buildings and street objects, plus the collision made from the same data. */
export class World {
  readonly group = new Group();
  readonly collision: CollisionWorld;
  readonly atlas: Atlas;
  readonly tiles: Tiles;
  readonly materials: WorldMaterials;
  readonly dot: Texture = softDot();
  private fade = new FadeTable();
  private chunks: Chunk[] = [];
  private batches: Batch[] = [];
  private faders: Fader[] = [];
  private lamps: SignalLamps;
  private filled: [number, number, number] = [Infinity, Infinity, 0];
  private checked = [Infinity, Infinity, Infinity];

  private constructor(readonly map: MapPackage, private quality: Quality) {
    this.atlas = new Atlas(quality.atlasScale);
    this.tiles = new Tiles(this.atlas);
    this.materials = createWorldMaterials(this.atlas.color, quality.antialias);
    this.collision = CollisionWorld.fromPackage(map);
    this.lamps = new SignalLamps(map.objects);
    this.group.add(this.lamps.mesh);
    shared.uMask.value = this.atlas.mask;
    shared.uFade.value = this.fade.texture;
  }

  /** Builds in slices so the loading screen keeps moving. */
  static async build(map: MapPackage, quality: Quality, progress: (share: number) => void): Promise<World> {
    const world = new World(map, quality);
    prepareProps(world.tiles);
    world.group.add(buildGround(map, world.atlas, world.dot));
    progress(0.1);
    await breathe();

    const cells = new Map<string, { buildings: [Building, number][]; objects: MapObject[]; walls: [Wall, number][] }>();
    const cell = (x: number, z: number) => {
      const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
      let c = cells.get(key);
      if (!c) cells.set(key, (c = { buildings: [], objects: [], walls: [] }));
      return c;
    };
    map.buildings.forEach((b, i) => cell(...centroid(b.ring)).buildings.push([b, i + 1]));
    for (const wall of map.walls)
      for (let i = 1; i < wall.line.length; i++) cell((wall.line[i - 1]![0] + wall.line[i]![0]) / 2, (wall.line[i - 1]![1] + wall.line[i]![1]) / 2).walls.push([wall, i]);
    for (const o of map.objects) if (!INSTANCED.has(o.type) && !FLAT.has(o.type)) cell(o.x, o.z).objects.push(o);

    let done = 0;
    for (const c of cells.values()) {
      const out = { base: new MeshBuilder(world.tiles.white), detail: new MeshBuilder(world.tiles.white) };
      for (const [b, id] of c.buildings) buildBuilding(b, id, out, world.tiles, b.metro ? nearestStation(map, b) : undefined);
      for (const [wall, i] of c.walls) buildWall(out.base, world.tiles, wall, i);
      for (const o of c.objects) buildProp(out.base.frame(o.x, 0, o.z, o.rot), world.tiles, o);
      const base = world.mesh(out.base.build(), true);
      const detail = world.mesh(out.detail.build(), false);
      const s = base.geometry.boundingSphere!;
      world.chunks.push({ x: s.center.x, z: s.center.z, r: s.radius, base, detail, near: true });
      progress(0.1 + (0.8 * ++done) / cells.size);
      await breathe();
    }
    world.makeBatches();
    world.makeFaders();
    world.atlas.finish();
    return world;
  }

  /** Call every frame with the camera target and the visible half extent. */
  update(dt: number, x: number, z: number, reach: number, view: number): boolean {
    const moved = this.stream(x, z, reach, view);
    for (const f of this.faders) {
      if (f.now === f.goal) continue;
      f.now += (f.goal - f.now) * damp(10, dt);
      if (Math.abs(f.now - f.goal) < 0.01) f.now = f.goal;
      for (const id of f.ids) this.fade.set(id, f.now);
    }
    return moved;
  }

  tick(time: number): void {
    this.lamps.update(time);
  }

  /** Buildings between the camera and the player turn see-through. */
  reveal(x: number, z: number, yaw: number, elevation: number): void {
    if (Math.hypot(x - this.checked[0]!, z - this.checked[1]!) < 0.25 && Math.abs(yaw - this.checked[2]!) < 0.03) return;
    this.checked = [x, z, yaw];
    for (const f of this.faders) {
      const hidden = Math.hypot(f.x - x, f.z - z) < f.far && f.parts.some((b) => occludes(b, x, z, yaw, elevation));
      f.goal = hidden ? FADED : 1;
    }
  }

  get fadedCount(): number {
    return this.faders.filter((f) => f.goal < 1).length;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      if (o instanceof InstancedMesh) o.dispose();
      for (const m of [o.material].flat() as Material[]) m.dispose();
    });
    for (const m of Object.values(this.materials)) m.dispose();
    this.lamps.dispose();
    this.atlas.dispose();
    this.dot.dispose();
    this.fade.texture.dispose();
  }

  private mesh(geometry: BufferGeometry, shadow: boolean): Mesh {
    const mesh = new Mesh(geometry, this.materials.single);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  private makeBatches(): void {
    const groups = new Map<string, MapObject[]>();
    for (const o of this.map.objects) {
      if (!INSTANCED.has(o.type)) continue;
      const key = variantOf(o);
      const list = groups.get(key);
      if (list) list.push(o);
      else groups.set(key, [o]);
    }
    for (const objects of groups.values()) {
      const builder = new MeshBuilder(this.tiles.white);
      buildProp(builder, this.tiles, objects[0]!);
      const colored = objects[0]!.color !== undefined;
      const mesh = new InstancedMesh(builder.build(), colored ? this.materials.colored : this.materials.instanced, objects.length);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const matrices = objects.map((o) => {
        const m = new Matrix4().makeRotationY(o.rot);
        if (o.size) m.scale({ x: o.size, y: o.size, z: o.size } as never);
        return m.setPosition(o.x, 0, o.z);
      });
      const colors = colored ? objects.map((o) => new Color(SCOOTER_COLORS[(o.color ?? 0) % SCOOTER_COLORS.length])) : null;
      if (colors) mesh.setColorAt(0, colors[0]!);
      this.group.add(mesh);
      this.batches.push({ mesh, objects, matrices, colors });
    }
  }

  private makeFaders(): void {
    const groups = new Map<string, number[]>();
    this.map.buildings.forEach((b, i) => {
      const key = b.parent ?? b.id;
      const ids = groups.get(key);
      if (ids) ids.push(i + 1);
      else groups.set(key, [i + 1]);
    });
    for (const ids of groups.values()) {
      const parts = ids.map((id) => this.map.buildings[id - 1]!);
      const points: Vec[] = parts.flatMap((b) => b.ring);
      const [x, z] = centroid(points);
      const size = Math.max(...points.map((p) => Math.hypot(p[0] - x, p[1] - z)));
      const height = Math.max(...parts.map((b) => b.height));
      this.faders.push({ ids, parts, x, z, far: size + height * 1.5 + 4, now: 1, goal: 1 });
    }
  }

  /** Keeps only what is around the target on the GPU. Returns true when the set of visible things changed. */
  private stream(x: number, z: number, reach: number, view: number): boolean {
    const [fx, fz, fr] = this.filled;
    const detailed = view < this.quality.detailView;
    let changed = false;
    if (Math.hypot(x - fx, z - fz) > REFILL || Math.abs(reach - fr) > 2) {
      changed = true;
      this.filled = [x, z, reach];
      for (const c of this.chunks) {
        const d = Math.hypot(c.x - x, c.z - z) - c.r;
        const near = d < reach + 12;
        if (c.near && !near && d > reach + 60) {
          c.base.geometry.dispose();
          c.detail.geometry.dispose();
        }
        c.near = near;
        c.base.visible = near;
      }
      // Tall trees and lamps just outside the picture still reach into it.
      const range = reach + REFILL + 8;
      for (const b of this.batches) {
        let n = 0;
        b.objects.forEach((o, i) => {
          if (Math.hypot(o.x - x, o.z - z) > range) return;
          b.mesh.setMatrixAt(n, b.matrices[i]!);
          if (b.colors) b.mesh.setColorAt(n, b.colors[i]!);
          n++;
        });
        b.mesh.count = n;
        b.mesh.visible = n > 0;
        b.mesh.instanceMatrix.needsUpdate = true;
        if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;
      }
    }
    for (const c of this.chunks) c.detail.visible = c.near && detailed;
    return changed;
  }
}

function nearestStation(map: MapPackage, b: Building): StationSign | undefined {
  const [x, z] = b.entrance ?? centroid(b.ring);
  let best: MapObject | undefined;
  let far = 25;
  for (const o of map.objects) {
    const d = Math.hypot(o.x - x, o.z - z);
    if (!o.station || d >= far) continue;
    best = o;
    far = d;
  }
  return best && { ref: best.ref ?? '', station: best.station!, stationEn: best.stationEn ?? '' };
}

function buildWall(g: MeshBuilder, tiles: Tiles, wall: Wall, i: number): void {
  const [a, b] = [wall.line[i - 1]!, wall.line[i]!];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.05) return;
  const rot = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
  const [x, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  g.frame();
  if (wall.class === 'hedge') g.box(x, 0, z, len, 1.1, 0.6, { region: tiles.leaves, color: '#7aa65c', ao: [0.6, 1.05] }, { rot });
  else if (wall.class === 'fence') {
    g.box(x, 0, z, len, 0.4, 0.22, { color: '#cfc3ae', ao: [0.7, 1] }, { rot });
    g.box(x, 0.4, z, len, 1.3, 0.05, { region: tiles.cage, color: '#7f9a90' }, { rot });
  } else {
    g.box(x, 0, z, len, 1.75, 0.24, { color: '#d8c8ac', ao: [0.65, 1] }, { rot });
    g.box(x, 1.75, z, len + 0.1, 0.12, 0.36, { color: '#b9806a' }, { rot });
  }
  // Posts at regular steps break up long walls.
  const n = Math.floor(len / 4);
  for (let k = 0; k <= n; k++) {
    const t = n ? k / n : 0.5;
    g.box(a[0] + (b[0] - a[0]) * t, 0, a[1] + (b[1] - a[1]) * t, 0.34, 1.95, 0.34, { color: '#cbb897', ao: [0.65, 1] }, { rot });
  }
}
