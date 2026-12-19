import { wrapAngle, type Vec } from '../core/math';

/** Screen-space input (right, up) to a world direction for a camera that sits at `yaw` around the target. */
export function inputToWorld(right: number, up: number, yaw: number): Vec {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return [right * c - up * s, -right * s - up * c];
}

/** Sprite row for a world heading: 0 faces the camera, then counter-clockwise seen from above in 45° steps. */
export function spriteRow(heading: number, yaw: number): number {
  return (Math.round(wrapAngle(heading - yaw) / (Math.PI / 4)) + 8) % 8;
}
