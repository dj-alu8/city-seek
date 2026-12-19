import type { CollisionWorld } from '../collision/CollisionWorld';
import { damp } from '../core/math';
import type { Figure } from './Figure';
import { inputToWorld } from './movement';

export const PLAYER_RADIUS = 0.34;
const SPEED = 4.6;

export class Player {
  private vx = 0;
  private vz = 0;

  constructor(readonly figure: Figure, private world: CollisionWorld) {}

  get x(): number { return this.figure.x; }
  get z(): number { return this.figure.z; }

  update(dt: number, [right, up]: [number, number], yaw: number): void {
    const [dx, dz] = inputToWorld(right, up, yaw);
    const k = damp(14, dt);
    this.vx += (dx * SPEED - this.vx) * k;
    this.vz += (dz * SPEED - this.vz) * k;
    if (right || up) this.figure.heading = Math.atan2(dx, dz);
    let moved = 0;
    if (Math.hypot(this.vx, this.vz) > 0.05) {
      const [x, z] = this.world.move(this.x, this.z, this.vx * dt, this.vz * dt, PLAYER_RADIUS);
      moved = Math.hypot(x - this.x, z - this.z);
      [this.figure.x, this.figure.z] = [x, z];
    }
    this.figure.update(dt, yaw, moved);
  }

  push(dx: number, dz: number): void {
    [this.figure.x, this.figure.z] = this.world.move(this.x, this.z, dx, dz, PLAYER_RADIUS);
  }

  place(x: number, z: number, heading = this.figure.heading): void {
    [this.figure.x, this.figure.z] = this.world.nearestFree(x, z, PLAYER_RADIUS);
    this.figure.heading = heading;
    this.figure.turnNow();
    this.vx = this.vz = 0;
  }
}
