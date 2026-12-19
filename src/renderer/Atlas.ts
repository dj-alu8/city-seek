import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

/** Texture coordinates of one tile: left, bottom, right, top. */
export type Region = readonly [number, number, number, number];
export type Ctx = CanvasRenderingContext2D;
/**
 * `g` draws the colour. `m` draws the mask: red = take the vertex colour, green = glows with its own colour at night,
 * blue = window that lights up warm at night.
 */
export type Draw = (g: Ctx, m: Ctx, w: number, h: number) => void;

const WIDTH = 4096;
const HEIGHT = 3072;
const PAD = 8;

interface Shelf { y: number; x: number; h: number }

/** One texture for the whole world, drawn at load time, so every building and prop shares a single material. */
export class Atlas {
  readonly color: CanvasTexture;
  readonly mask: CanvasTexture;
  private g: Ctx;
  private m: Ctx;
  private tiles = new Map<string, Region>();
  private shelves: Shelf[] = [];
  private bottom = 0;

  constructor(private scale: number) {
    [this.g, this.color] = this.sheet(false);
    [this.m, this.mask] = this.sheet(true);
    this.color.colorSpace = SRGBColorSpace;
  }

  add(key: string, w: number, h: number, draw: Draw): Region {
    const known = this.tiles.get(key);
    if (known) return known;
    const spot = this.place(w + PAD * 2, h + PAD * 2);
    if (!spot) {
      // Running out of space must not lose a wall: fall back to the first tile (plain white).
      console.warn(`atlas full: ${key}`);
      return [...this.tiles.values()][0] ?? [0, 0, 0, 0];
    }
    const [x, y] = [spot[0] + PAD, spot[1] + PAD];
    for (const ctx of [this.g, this.m]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
    }
    this.m.fillStyle = '#000';
    this.m.fillRect(0, 0, w, h);
    draw(this.g, this.m, w, h);
    for (const ctx of [this.g, this.m]) {
      ctx.restore();
      this.extrude(ctx, x, y, w, h);
    }
    const region: Region = [x / WIDTH, 1 - (y + h) / HEIGHT, (x + w) / WIDTH, 1 - y / HEIGHT];
    this.tiles.set(key, region);
    return region;
  }

  get usage(): number {
    return this.bottom / HEIGHT;
  }

  finish(): void {
    this.color.needsUpdate = true;
    this.mask.needsUpdate = true;
  }

  dispose(): void {
    this.color.dispose();
    this.mask.dispose();
  }

  private sheet(mask: boolean): [Ctx, CanvasTexture] {
    const canvas = document.createElement('canvas');
    const scale = this.scale * (mask ? 0.5 : 1);
    canvas.width = WIDTH * scale;
    canvas.height = HEIGHT * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    const texture = new CanvasTexture(canvas);
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = 4;
    return [ctx, texture];
  }

  private place(w: number, h: number): [number, number] | null {
    let shelf = this.shelves.find((s) => s.h >= h && s.h <= h * 1.25 && s.x + w <= WIDTH);
    if (!shelf) {
      if (this.bottom + h > HEIGHT || w > WIDTH) return null;
      shelf = { x: 0, y: this.bottom, h };
      this.bottom += h;
      this.shelves.push(shelf);
    }
    const at: [number, number] = [shelf.x, shelf.y];
    shelf.x += w;
    return at;
  }

  /** Repeats the border pixels into the padding so mipmaps do not mix in the neighbouring tile. */
  private extrude(ctx: Ctx, x: number, y: number, w: number, h: number): void {
    const k = this.scale * (ctx === this.m ? 0.5 : 1);
    const canvas = ctx.canvas;
    const copy = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) =>
      ctx.drawImage(canvas, sx * k, sy * k, sw * k, sh * k, dx, dy, dw, dh);
    const e = 1 / k;
    copy(x, y, e, h, x - PAD, y, PAD, h);
    copy(x + w - e, y, e, h, x + w, y, PAD, h);
    copy(x - PAD, y, w + PAD * 2, e, x - PAD, y - PAD, w + PAD * 2, PAD);
    copy(x - PAD, y + h - e, w + PAD * 2, e, x - PAD, y + h, w + PAD * 2, PAD);
  }
}
