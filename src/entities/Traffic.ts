import { Color, Group, InstancedMesh, Matrix4, type Material } from 'three';
import { clamp, closestOnSegment, damp, lerp, type Vec } from '../core/math';
import { pick, seeded, type Rng } from '../core/rng';
import { MeshBuilder } from '../renderer/MeshBuilder';
import type { Tiles } from '../renderer/tiles';
import type { Lane } from '../world/MapPackage';
import { signalState } from '../world/signals';
import type { Blobs } from './Blobs';
import { along, VEHICLES, type VehicleKind, type VehicleSpec } from './vehicles';

export interface Track { line: Vec[]; lengths: number[]; stops: number[]; group: number; bus: boolean }

interface Vehicle {
  kind: VehicleKind; spec: VehicleSpec; color: Color; track: Track; side: number; pace: number;
  s: number; v: number; x: number; z: number; dx: number; dz: number; yaw: number;
}

const ACCEL = 2.6;
const BRAKE = 7;

function measure(line: Vec[]): number[] {
  const out = [0];
  for (let i = 1; i < line.length; i++) out.push(out[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
  return out;
}

/** Closest place on a lane to a point: [distance to it, position along the lane]. */
function project(lane: Lane, lengths: number[], x: number, z: number): [number, number] {
  let best: [number, number] = [Infinity, 0];
  for (let i = 1; i < lane.line.length; i++) {
    const [a, b] = [lane.line[i - 1]!, lane.line[i]!];
    const [px, pz, t] = closestOnSegment(x, z, a[0], a[1], b[0], b[1]);
    const d = Math.hypot(px - x, pz - z);
    if (d < best[0]) best = [d, lerp(lengths[i - 1]!, lengths[i]!, t)];
  }
  return best;
}

/** A lane that starts or ends inside the visible map is joined to its neighbour, so nothing appears out of thin air. */
export function makeTracks(lanes: readonly Lane[], visible: number): Track[] {
  const measured = lanes.map((lane) => ({ lane, lengths: measure(lane.line) }));
  const heading = (l: readonly Vec[], end: boolean): Vec => {
    const [a, b] = end ? [l[l.length - 2]!, l[l.length - 1]!] : [l[0]!, l[1]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  };
  const out: Track[] = [];
  for (const { lane, lengths } of measured) {
    let { line, stops } = lane;
    let total = lengths[lengths.length - 1]!;
    let complete = true;
    for (const end of [true, false]) {
      const p = end ? lane.line[lane.line.length - 1]! : lane.line[0]!;
      if (Math.hypot(p[0], p[1]) > visible) continue;
      const d = heading(lane.line, end);
      let best: { far: number; at: number; other: (typeof measured)[number] } | null = null;
      for (const other of measured) {
        if (other.lane === lane) continue;
        const whole = other.lengths[other.lengths.length - 1]!;
        const [far, at] = project(other.lane, other.lengths, p[0], p[1]);
        const [, , ox, oz] = along(other.lane.line, other.lengths, at);
        if (far < 10 && ox * d[0] + oz * d[1] > 0.9 && (end ? whole - at : at) > 30 && (!best || far < best.far)) best = { far, at, other };
      }
      if (!best) {
        complete = false;
        continue;
      }
      // Leave room to change over gently.
      const { other } = best;
      const cut = best.at + (end ? 14 : -14);
      if (end) {
        const extra = other.lane.line.filter((_, i) => other.lengths[i]! > cut);
        const [x, z] = along(other.lane.line, other.lengths, cut);
        const gap = Math.hypot(x - p[0], z - p[1]);
        stops = [...stops, ...other.lane.stops.filter((s) => s > cut).map((s) => total + gap + s - cut)];
        line = [...line, [x, z], ...extra];
      } else {
        const extra = other.lane.line.filter((_, i) => other.lengths[i]! < cut);
        const [x, z] = along(other.lane.line, other.lengths, cut);
        const shift = cut + Math.hypot(x - p[0], z - p[1]);
        stops = [...other.lane.stops.filter((s) => s < cut), ...stops.map((s) => s + shift)];
        total += shift;
        line = [...extra, [x, z], ...line];
      }
    }
    if (complete) out.push({ line, lengths: measure(line), stops, group: lane.group, bus: lane.bus });
  }
  return out;
}

export class Traffic {
  readonly group = new Group();
  private meshes = new Map<VehicleKind, InstancedMesh>();
  private vehicles: Vehicle[] = [];
  private tracks: Track[];
  private m = new Matrix4();
  private rng: Rng;

  constructor(lanes: readonly Lane[], visible: number, seed: string, tiles: Tiles, material: Material, capacity: number) {
    this.tracks = makeTracks(lanes, visible);
    this.rng = seeded(`${seed}/traffic`);
    if (!this.tracks.length) return;
    for (const kind of Object.keys(VEHICLES) as VehicleKind[]) {
      const builder = new MeshBuilder(tiles.white);
      VEHICLES[kind].build(builder, tiles);
      const mesh = new InstancedMesh(builder.build(), material, 32);
      mesh.setColorAt(0, new Color());
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.count = 0;
      this.meshes.set(kind, mesh);
      this.group.add(mesh);
    }
    this.setCount(capacity);
  }

  get count(): number {
    return this.vehicles.length;
  }

  setCount(count: number): void {
    this.vehicles.length = Math.min(this.vehicles.length, count);
    const { rng, tracks } = this;
    for (let i = this.vehicles.length; tracks.length && i < count; i++) {
      const track = tracks[i % tracks.length]!;
      const roll = rng();
      const kind: VehicleKind = track.bus ? 'bus' : roll < 0.38 ? 'rider' : roll < 0.6 ? 'taxi' : 'car';
      const spec = VEHICLES[kind];
      const v: Vehicle = {
        kind, spec, color: new Color(pick(rng, spec.colors)), track, pace: 0.88 + rng() * 0.2,
        side: kind === 'rider' ? (rng() < 0.5 ? -0.9 : 0.9) : 0, s: 0, v: 5, x: 0, z: 0, dx: 1, dz: 0, yaw: 0,
      };
      const total = track.lengths[track.lengths.length - 1]!;
      for (let k = 0; k < 12; k++) {
        v.s = rng() * total;
        this.locate(v);
        if (!this.vehicles.some((o) => Math.hypot(o.x - v.x, o.z - v.z) < (o.spec.length + v.spec.length) / 2 + 3)) break;
      }
      v.yaw = Math.atan2(v.dx, v.dz);
      this.vehicles.push(v);
    }
  }

  /** Moves everyone and returns how far the player must be pushed out of a vehicle. */
  update(dt: number, time: number, px: number, pz: number, blobs: Blobs): Vec {
    const push: Vec = [0, 0];
    for (const mesh of this.meshes.values()) mesh.count = 0;
    for (const v of this.vehicles) {
      const room = this.room(v, time, px, pz);
      // The speed from which the vehicle can still stop within the free distance.
      const goal = Math.min(v.spec.speed * v.pace, Math.sqrt(2 * 3.2 * Math.max(0, room)));
      v.v += clamp(goal - v.v, -BRAKE * dt * (room < 2 ? 3 : 1), ACCEL * dt);
      v.s += v.v * dt;
      const total = v.track.lengths[v.track.lengths.length - 1]!;
      if (v.s > total) {
        const [x, z] = v.track.line[0]!;
        const clear = !this.vehicles.some((o) => o !== v && Math.hypot(o.x - x, o.z - z) < 16);
        if (clear) v.s = 0;
        else [v.s, v.v] = [total, 0];
      }
      this.locate(v);
      v.yaw += Math.atan2(Math.sin(Math.atan2(v.dx, v.dz) - v.yaw), Math.cos(Math.atan2(v.dx, v.dz) - v.yaw)) * damp(6, dt);

      const mesh = this.meshes.get(v.kind)!;
      mesh.setMatrixAt(mesh.count, this.m.makeRotationY(v.yaw).setPosition(v.x, 0, v.z));
      mesh.setColorAt(mesh.count++, v.color);
      blobs.shadow(v.x, v.z, v.spec.width * 1.75, v.spec.length * 1.35, v.yaw);
      const nose = v.spec.length / 2 + 3;
      blobs.beam(v.x + Math.sin(v.yaw) * nose, v.z + Math.cos(v.yaw) * nose, v.spec.width * 2, 8, v.yaw);

      const [fx, fz] = [Math.sin(v.yaw), Math.cos(v.yaw)];
      const ahead = (px - v.x) * fx + (pz - v.z) * fz;
      const right = -(px - v.x) * fz + (pz - v.z) * fx;
      const [hl, hw] = [v.spec.length / 2 + 0.35, v.spec.width / 2 + 0.35];
      if (Math.abs(ahead) < hl && Math.abs(right) < hw) {
        const out = (hw - Math.abs(right)) * (right < 0 ? -1 : 1);
        push[0] += -fz * out;
        push[1] += fx * out;
      }
    }
    for (const mesh of this.meshes.values()) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
    return push;
  }

  dispose(): void {
    for (const mesh of this.meshes.values()) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }

  private locate(v: Vehicle): void {
    const [x, z, dx, dz] = along(v.track.line, v.track.lengths, v.s);
    [v.x, v.z, v.dx, v.dz] = [x - dz * v.side, z + dx * v.side, dx, dz];
  }

  /** Free distance in front of the bumper. */
  private room(v: Vehicle, time: number, px: number, pz: number): number {
    const nose = v.spec.length / 2;
    let room = 60;
    if (signalState(time, v.track.group) !== 'green')
      for (const stop of v.track.stops) {
        const gap = stop - v.s - nose;
        // Too close to stop comfortably: drive on and clear the junction.
        if (gap > -0.3 && gap > (v.v * v.v) / (2 * BRAKE) - 0.5) room = Math.min(room, gap);
      }
    const look = (x: number, z: number, length: number, width: number) => {
      const ahead = (x - v.x) * v.dx + (z - v.z) * v.dz;
      if (ahead <= 0 || ahead > 45) return;
      const side = Math.abs(-(x - v.x) * v.dz + (z - v.z) * v.dx);
      if (side < (width + v.spec.width) / 2 + 0.25) room = Math.min(room, ahead - nose - length / 2 - 1.2);
    };
    for (const o of this.vehicles) if (o !== v && o.dx * v.dx + o.dz * v.dz > 0.3) look(o.x, o.z, o.spec.length, o.spec.width);
    look(px, pz, 0.6, 0.9);
    return room;
  }
}
