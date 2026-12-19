import { OrthographicCamera, Vector3 } from 'three';
import { clamp, damp, wrapAngle } from '../core/math';

export const ELEVATION = (37 * Math.PI) / 180;
const DISTANCE = 220;
const MIN_VIEW = 14;
const MAX_VIEW = 70;

export class CameraRig {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 600);
  readonly target = new Vector3();
  yaw = Math.PI / 4;
  view = 27;
  private goalYaw = this.yaw;
  private goalView = this.view;
  private closeUp: number | null = null;
  private aspect = 1;

  resize(width: number, height: number): void {
    this.aspect = width / height;
  }

  rotate(step: number): void {
    this.goalYaw += (step * Math.PI) / 2;
  }

  zoomBy(factor: number): void {
    this.goalView = clamp(this.goalView * factor, MIN_VIEW, MAX_VIEW);
  }

  snap(x: number, z: number): void {
    this.target.set(x, 0, z);
    this.yaw = this.goalYaw = wrapAngle(this.goalYaw);
    this.view = this.goalView;
    this.place();
  }

  set(quarter: number, view: number): void {
    this.goalYaw = Math.PI / 4 + (quarter * Math.PI) / 2;
    this.goalView = clamp(view, MIN_VIEW, MAX_VIEW);
  }

  /** Frames one spot at once, at any size; for taking pictures. */
  aim(x: number, z: number, quarter: number, view: number): void {
    this.yaw = this.goalYaw = Math.PI / 4 + (quarter * Math.PI) / 2;
    this.view = view;
    this.target.set(x, 0, z);
    this.place();
  }

  /** Moves closer for a moment; null returns to the player's own zoom. */
  focus(view: number | null): void {
    this.closeUp = view;
  }

  /** The quarter turn the view is at, or on its way to. */
  get quarter(): number {
    return ((Math.round((this.goalYaw - Math.PI / 4) / (Math.PI / 2)) % 4) + 4) % 4;
  }

  get turning(): boolean {
    return Math.abs(this.goalYaw - this.yaw) > 0.01;
  }

  /** Half extents of the visible ground, in metres, used for culling and shadows. */
  get reach(): number {
    return Math.hypot((this.view * this.aspect) / 2, this.view / 2 / Math.sin(ELEVATION));
  }

  update(dt: number, x: number, z: number): void {
    const follow = damp(7, dt);
    this.target.x += (x - this.target.x) * follow;
    this.target.z += (z - this.target.z) * follow;
    this.yaw += (this.goalYaw - this.yaw) * damp(9, dt);
    if (!this.turning) this.yaw = this.goalYaw = wrapAngle(this.goalYaw);
    this.view += ((this.closeUp ?? this.goalView) - this.view) * damp(10, dt);
    this.place();
  }

  private place(): void {
    const c = this.camera;
    const flat = Math.cos(ELEVATION) * DISTANCE;
    c.position.set(
      this.target.x + Math.sin(this.yaw) * flat,
      Math.sin(ELEVATION) * DISTANCE,
      this.target.z + Math.cos(this.yaw) * flat,
    );
    c.lookAt(this.target.x, 1, this.target.z);
    c.top = this.view / 2;
    c.bottom = -c.top;
    c.right = c.top * this.aspect;
    c.left = -c.right;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }
}
