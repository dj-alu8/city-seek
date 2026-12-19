import { describe, expect, it } from 'vitest';
import { MeshBuilder } from '../src/renderer/MeshBuilder';

describe('mesh builder', () => {
  it('keeps position, direction, colour and texture place in the compact form', () => {
    const b = new MeshBuilder([0, 0, 0.1, 0.1]);
    b.id = 49;
    b.frame(100, 0, -50, Math.PI / 2).box(0, 1, 0, 2, 3, 4, { region: [0.25, 0.5, 0.75, 1], color: '#ff0000', glow: 2.5, ao: [0.5, 1.05], instance: 1 });
    const g = b.build();
    const at = (name: string, i = 0) => [0, 1, 2, 3].slice(0, g.getAttribute(name).itemSize).map((c) => g.getAttribute(name).getComponent(i, c));
    // The first face is the front (+z), which a quarter turn points to +x.
    const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 2));
    near(at('position'), [102, 1, -49]);
    near(at('normal'), [1, 0, 0, 0]);
    near(at('uv'), [0.25, 0.5]);
    near(at('aTint'), [1, 0, 0, 1]);
    near(at('aInfo'), [49, 2.5, 0.5]);
    expect(g.getIndex()!.count).toBe(30);
    expect(b.empty).toBe(true);
  });

  it('grows past its first reservation and past 16-bit indices', () => {
    const b = new MeshBuilder([0, 0, 1, 1]);
    for (let i = 0; i < 4000; i++) b.box(i, 0, 0, 1, 1, 1);
    const g = b.build();
    expect(g.getAttribute('position').count).toBe(80_000);
    expect(g.getIndex()!.getX(g.getIndex()!.count - 1)).toBe(79_999);
    expect(g.getAttribute('position').getX(79_999)).toBeCloseTo(3998.5);
  });
});
