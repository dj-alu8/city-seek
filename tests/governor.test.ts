import { describe, expect, it } from 'vitest';
import { Governor, STEPS } from '../src/core/Governor';

/** Runs frames whose time depends on the current scale; returns every scale chosen on the way. */
function run(g: Governor, frames: number, ms: (scale: number) => number, work = 2): number[] {
  const seen = [g.scale];
  for (let i = 0; i < frames; i++) if (g.frame(ms(g.scale), work)) seen.push(g.scale);
  return seen;
}

describe('automatic resolution', () => {
  it('stays sharp while frames are on time, also on fast screens', () => {
    expect(run(new Governor(), 2000, () => 16.7)).toEqual([1]);
    expect(run(new Governor(), 2000, () => 6.9)).toEqual([1]);
  });

  it('drops only as far as needed when the GPU is too slow', () => {
    const g = new Governor();
    run(g, 400, (s) => Math.max(16.7, 30 * s * s));
    expect(g.scale).toBe(0.7);
  });

  it('tries again less and less often, so it does not flicker', () => {
    const changes = run(new Governor(), 60 * 120, (s) => (s > 0.85 ? 25 : 16.7)).length - 1;
    expect(changes).toBeLessThanOrEqual(7);
  });

  it('returns to full sharpness when the load is gone', () => {
    const g = new Governor();
    run(g, 200, (s) => 40 * s);
    expect(g.scale).toBeLessThan(1);
    run(g, 60 * 60, () => 16.7);
    expect(g.scale).toBe(1);
  });

  it('gives up and stays sharp when the frame rate is capped, not limited by pixels', () => {
    const g = new Governor();
    expect(run(g, 1000, () => 33.3)).toEqual([...STEPS, 1]);
  });

  it('does not blur the picture when JavaScript is the slow part, or after one hitch', () => {
    expect(run(new Governor(), 500, () => 30, 25)).toEqual([1]);
    const g = new Governor();
    for (let i = 0; i < 500; i++) g.frame(i % 40 ? 16.7 : 120, 2);
    expect(g.scale).toBe(1);
  });
});
