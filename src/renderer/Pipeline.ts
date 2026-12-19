import {
  DepthTexture, HalfFloatType, Mesh, NeutralToneMapping, NoBlending, OrthographicCamera, PCFShadowMap, PlaneGeometry, RedFormat, Scene, ShaderMaterial,
  UnsignedByteType, UnsignedIntType, Vector2, WebGLRenderer, WebGLRenderTarget, type Texture,
} from 'three';
import type { Quality } from '../core/quality';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Screen-space ambient occlusion for an orthographic camera. */
const AO = /* glsl */ `
  uniform sampler2D tDepth; uniform vec2 uExtent; uniform vec2 uRange; varying vec2 vUv;
  const float RADIUS = 1.5;
  vec3 at(vec2 uv) { return vec3((uv * 2.0 - 1.0) * uExtent, -mix(uRange.x, uRange.y, textureLod(tDepth, uv, 0.0).r)); }
  void main() {
    vec3 p = at(vUv);
    vec2 px = 1.0 / vec2(textureSize(tDepth, 0));
    // The smaller of the two differences avoids wrong normals at silhouettes.
    vec3 r = at(vUv + vec2(px.x, 0.0)) - p, l = p - at(vUv - vec2(px.x, 0.0));
    vec3 u = at(vUv + vec2(0.0, px.y)) - p, d = p - at(vUv - vec2(0.0, px.y));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    ivec2 cell = ivec2(gl_FragCoord.xy) & 3;
    float turn = float((cell.x * 7 + cell.y * 4 + ((cell.x ^ cell.y) & 1) * 9) & 15) / 16.0 * 6.2832;
    float sum = 0.0;
    for (int i = 0; i < 14; i++) {
      float k = (float(i) + 0.5) / 14.0;
      float a = turn + float(i) * 2.39996;
      vec3 v = at(vUv + vec2(cos(a), sin(a)) * k * RADIUS / (uExtent * 2.0)) - p;
      float len2 = dot(v, v);
      sum += max(0.0, dot(v, n) - 0.03) / (len2 + 0.06) * max(0.0, 1.0 - len2 / (RADIUS * RADIUS * 2.2));
    }
    gl_FragColor = vec4(clamp(1.0 - sum / 14.0 * 1.5, 0.0, 1.0));
  }`;

const COMPOSE = /* glsl */ `
  uniform sampler2D tColor; uniform sampler2D tAo; varying vec2 vUv;
  void main() {
    vec2 px = 1.0 / vec2(textureSize(tAo, 0));
    float ao = 0.0;
    for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) ao += texture2D(tAo, vUv + (vec2(x, y) - 1.5) * px).r;
    ao /= 16.0;
    vec4 c = texture2D(tColor, vUv);
    // Shade towards a warm violet instead of black.
    gl_FragColor = vec4(c.rgb * mix(vec3(0.5, 0.42, 0.5), vec3(1.0), ao), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Pipeline {
  readonly renderer: WebGLRenderer;
  private quad = new Mesh(new PlaneGeometry(2, 2));
  private flat = new Scene();
  private screen = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private color: WebGLRenderTarget | null = null;
  private ao: WebGLRenderTarget | null = null;
  private aoMaterial = new ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: AO, depthTest: false, depthWrite: false, blending: NoBlending,
    uniforms: { tDepth: { value: null as Texture | null }, uExtent: { value: new Vector2() }, uRange: { value: new Vector2() } },
  });
  private compose = new ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: COMPOSE, depthTest: false, depthWrite: false, blending: NoBlending,
    uniforms: { tColor: { value: null as Texture | null }, tAo: { value: null as Texture | null } },
  });

  constructor(host: HTMLElement, private quality: Quality) {
    this.renderer = new WebGLRenderer({ antialias: quality.antialias && !quality.ssao, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.info.autoReset = false;
    this.renderer.domElement.className = 'stage';
    this.flat.add(this.quad);
    this.quad.frustumCulled = false;
    host.prepend(this.renderer.domElement);
  }

  /** `scale` is the share of the resolution that the quality level allows. */
  resize(width: number, height: number, scale = 1): void {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.quality.pixelRatio) * scale);
    this.renderer.setSize(width, height);
    this.release();
    if (!this.quality.ssao) return;
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    this.color = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: 4, depthTexture: new DepthTexture(size.x, size.y, UnsignedIntType) });
    this.ao = new WebGLRenderTarget(Math.ceil(size.x / 2), Math.ceil(size.y / 2), { format: RedFormat, type: UnsignedByteType, depthBuffer: false });
  }

  /** Compiles shaders in the background, so that the first frame does not freeze the page. */
  async prepare(scene: Scene, camera: OrthographicCamera): Promise<void> {
    // The output format is part of a shader, so compile for the target that will be drawn to.
    this.renderer.setRenderTarget(this.color);
    await this.renderer.compileAsync(scene, camera);
  }

  render(scene: Scene, camera: OrthographicCamera): void {
    const r = this.renderer;
    r.info.reset();
    if (!this.color || !this.ao) {
      r.render(scene, camera);
      return;
    }
    r.setRenderTarget(this.color);
    r.render(scene, camera);
    const u = this.aoMaterial.uniforms;
    u.tDepth!.value = this.color.depthTexture;
    u.uExtent!.value.set(camera.right, camera.top);
    u.uRange!.value.set(camera.near, camera.far);
    this.pass(this.aoMaterial, this.ao);
    this.compose.uniforms.tColor!.value = this.color.texture;
    this.compose.uniforms.tAo!.value = this.ao.texture;
    this.pass(this.compose, null);
  }

  dispose(): void {
    this.release();
    this.aoMaterial.dispose();
    this.compose.dispose();
    this.quad.geometry.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private pass(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.flat, this.screen);
  }

  private release(): void {
    this.color?.depthTexture?.dispose();
    this.color?.dispose();
    this.ao?.dispose();
    this.color = this.ao = null;
  }
}
