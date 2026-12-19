import { AdditiveBlending, Group, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3, type Texture } from 'three';

const UP = new Vector3(0, 1, 0);

/** Soft shadows under moving things and the light of headlamps on the road; one draw call each. */
export class Blobs {
  readonly group = new Group();
  private shade: InstancedMesh;
  private light: InstancedMesh;
  private m = new Matrix4();
  private q = new Quaternion();

  constructor(dot: Texture, capacity: number) {
    const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const common = { map: dot, transparent: true, depthWrite: false, fog: false, toneMapped: false };
    this.shade = new InstancedMesh(plane, new MeshBasicMaterial({ ...common, color: '#241a2e', opacity: 0.62 }), capacity);
    this.light = new InstancedMesh(plane, new MeshBasicMaterial({ ...common, color: '#ffd89a', blending: AdditiveBlending }), capacity);
    this.shade.position.y = 0.03;
    this.light.position.y = 0.04;
    this.shade.frustumCulled = this.light.frustumCulled = false;
    this.group.add(this.shade, this.light);
  }

  begin(night: number): void {
    this.shade.count = this.light.count = 0;
    const m = this.light.material as MeshBasicMaterial;
    m.opacity = night * 0.42;
    this.light.visible = night > 0.05;
  }

  shadow(x: number, z: number, width: number, length: number, rot = 0): void {
    this.put(this.shade, x, z, width, length, rot);
  }

  beam(x: number, z: number, width: number, length: number, rot: number): void {
    this.put(this.light, x, z, width, length, rot);
  }

  end(): void {
    this.shade.instanceMatrix.needsUpdate = this.light.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.shade.geometry.dispose();
    for (const mesh of [this.shade, this.light]) {
      (mesh.material as MeshBasicMaterial).dispose();
      mesh.dispose();
    }
  }

  private put(mesh: InstancedMesh, x: number, z: number, w: number, l: number, rot: number): void {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    this.m.compose(new Vector3(x, 0, z), this.q.setFromAxisAngle(UP, rot), new Vector3(w, 1, l));
    mesh.setMatrixAt(mesh.count++, this.m);
  }
}
