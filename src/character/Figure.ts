import { LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import { ELEVATION } from '../camera/CameraRig';
import { damp, wrapAngle } from '../core/math';
import type { FetchJson } from '../world/MapPackage';
import { spriteRow } from './movement';

interface Sheet { frame: [number, number]; idle: number; walk: number; height: number; anchor: number; sprites: string[] }

const ROOT = 'assets/characters/';
/** Figures are drawn a little larger than life so they stay readable next to buildings. */
const SCALE = 1.22;
/** Metres covered by one full walk cycle. */
const STRIDE = 1.75;

export class SpriteSheets {
  private textures = new Map<string, Promise<Texture>>();

  private constructor(readonly sheet: Sheet) {}

  static async open(fetchJson: FetchJson): Promise<SpriteSheets> {
    return new SpriteSheets(await fetchJson(`${ROOT}sheet.json`));
  }

  load(name: string): Promise<Texture> {
    if (!this.sheet.sprites.includes(name)) {
      console.warn(`unknown sprite ${name}`);
      name = this.sheet.sprites[0]!;
    }
    let t = this.textures.get(name);
    if (!t) {
      t = new TextureLoader().loadAsync(new URL(`${ROOT}${name}.png`, document.baseURI).href).then((texture) => {
        texture.colorSpace = SRGBColorSpace;
        texture.magFilter = LinearFilter;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.repeat.set(1 / (this.sheet.idle + this.sheet.walk), 1 / 8);
        return texture;
      });
      this.textures.set(name, t);
    }
    return t;
  }
}

/** An animated character standing on the ground: position, heading and the sprite that shows them. */
export class Figure {
  readonly mesh: Mesh<PlaneGeometry, MeshLambertMaterial>;
  heading = 0;
  private shown = 0;
  private phase = 0;
  private clock = Math.random() * 3;
  private texture: Texture;

  constructor(private sheet: Sheet, source: Texture, public x: number, public z: number) {
    // Each figure shows its own frame, but the image itself is uploaded once.
    this.texture = source.clone();
    const [w, h] = sheet.frame;
    const height = sheet.height * SCALE;
    const tall = height / Math.cos(ELEVATION);
    const geometry = new PlaneGeometry((height * w) / h, tall);
    const lift = tall * (0.5 - sheet.anchor);
    // Slid towards the camera, which an orthographic view does not show, so the feet are not cut off by the ground.
    const near = (tall * sheet.anchor) / Math.tan(ELEVATION) * 0.62;
    geometry.translate(0, lift + near * Math.tan(ELEVATION), near);
    // Lit like the ground it stands on, so figures darken in the shade of a building.
    const normal = geometry.getAttribute('normal');
    for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
    this.mesh = new Mesh(geometry, new MeshLambertMaterial({ map: this.texture, emissive: '#fff', emissiveMap: this.texture, emissiveIntensity: 0.2, alphaTest: 0.5, fog: false }));
    this.mesh.receiveShadow = true;
  }

  /** `moved` is the distance walked since the last frame. */
  update(dt: number, yaw: number, moved: number): void {
    this.shown = wrapAngle(this.shown + wrapAngle(this.heading - this.shown) * damp(16, dt));
    let column: number;
    if (moved > dt * 0.15) {
      this.phase = (this.phase + moved / STRIDE) % 1;
      column = this.sheet.idle + Math.floor(this.phase * this.sheet.walk);
    } else {
      this.phase = 0;
      this.clock += dt;
      column = Math.floor(this.clock / 0.55) % this.sheet.idle;
    }
    this.texture.offset.set(column / (this.sheet.idle + this.sheet.walk), 1 - (spriteRow(this.shown, yaw) + 1) / 8);
    this.mesh.position.set(this.x, 0, this.z);
    this.mesh.rotation.y = yaw;
  }

  face(x: number, z: number): void {
    if (Math.hypot(x - this.x, z - this.z) > 0.01) this.heading = Math.atan2(x - this.x, z - this.z);
  }

  turnNow(): void {
    this.shown = this.heading;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.texture.dispose();
  }
}
