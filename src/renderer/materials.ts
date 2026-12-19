import { Color, CustomBlending, DataTexture, LinearFilter, MeshLambertMaterial, NearestFilter, OneFactor, RedFormat, UnsignedByteType, Vector3, ZeroFactor, type Material, type Texture } from 'three';

/** Uniforms shared by every world material. */
export const shared = {
  uNight: { value: 0 },
  uTime: { value: 0 },
  uPlayer: { value: new Vector3() },
  uMask: { value: null as Texture | null },
  uFade: { value: null as Texture | null },
};

const FADE_SIZE = 64;

/** One opacity per building, read in the shader, so fading a building never splits its chunk mesh. */
export class FadeTable {
  readonly texture = new DataTexture(new Uint8Array(FADE_SIZE * FADE_SIZE).fill(255), FADE_SIZE, FADE_SIZE, RedFormat, UnsignedByteType);
  constructor() {
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.texture.needsUpdate = true;
  }
  set(id: number, opacity: number): void {
    const data = this.texture.image.data as Uint8Array;
    const v = Math.round(opacity * 255);
    if (data[id] === v) return;
    data[id] = v;
    this.texture.needsUpdate = true;
  }
}

const VERTEX_WORLD = /* glsl */ `
  vec4 wPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wPos = instanceMatrix * wPos;
  #endif
  vWorld = (modelMatrix * wPos).xyz;
`;

const NOISE = /* glsl */ `
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  float bayer4(vec2 p) {
    ivec2 i = ivec2(mod(p, 4.0));
    int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
    return (float(m[i.y * 4 + i.x]) + 0.5) / 16.0;
  }
`;

type Shader = Parameters<Material['onBeforeCompile']>[0];

/** Adds the world position varying and makes fog depend on the distance to the map centre, so the map fades at its edge. */
export function patchWorld(shader: Shader): void {
  Object.assign(shader.uniforms, shared);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_WORLD}`);
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <common>',
    `#include <common>\nvarying vec3 vWorld; uniform float uNight; uniform float uTime; uniform vec3 uPlayer;\n${NOISE}`,
  // Per pixel: interpolated between the far corners of a large polygon, the distance would be wrong in the middle.
  ).replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\n#define vFogDepth length(vWorld.xz)');
}

/**
 * The material used by buildings, signs and street objects. See-through parts cover only some of the samples of
 * each pixel, which needs no sorting; without multisampling they fall back to a dot pattern.
 */
function createWorldMaterial(map: Texture, multisampled: boolean): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ map });
  if (multisampled) {
    material.alphaToCoverage = true;
    // Coverage comes from alpha, but the canvas itself must stay opaque.
    Object.assign(material, { blending: CustomBlending, blendSrc: OneFactor, blendDst: ZeroFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor });
  }
  material.onBeforeCompile = (shader) => {
    patchWorld(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aTint; attribute vec3 aInfo; varying vec3 vTint; varying vec3 vInfo;')
      .replace('#include <color_vertex>', /* glsl */ `
        #include <color_vertex>
        vTint = aTint.rgb; vInfo = aInfo;
        #ifdef USE_INSTANCING_COLOR
          vTint *= mix(vec3(1.0), instanceColor.rgb, aTint.w);
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uMask; uniform sampler2D uFade; varying vec3 vTint; varying vec3 vInfo;')
      .replace('#include <map_fragment>', /* glsl */ `
        vec4 tex = texture2D(map, vMapUv);
        if (tex.a < 0.5) discard;
        int id = int(vInfo.x + 0.5);
        float shown = 1.0;
        if (id > 0) shown = texelFetch(uFade, ivec2(id % ${FADE_SIZE}, id / ${FADE_SIZE}), 0).r;
        else if (vWorld.y > 2.0) {
          // Trees and lamps between the camera and the player open a soft hole around the player.
          vec3 here = -vViewPosition;
          vec3 player = (viewMatrix * vec4(uPlayer, 1.0)).xyz;
          if (here.z > player.z + 0.6) shown = mix(0.26, 1.0, smoothstep(1.3, 2.8, length(here.xy - player.xy)));
        }
        #ifdef ALPHA_TO_COVERAGE
          diffuseColor.a = shown;
        #else
          if (shown < 0.995 && bayer4(gl_FragCoord.xy) > shown) discard;
        #endif
        vec3 mask = texture2D(uMask, vMapUv).rgb;
        float grain = 0.95 + 0.1 * vnoise(vec2(vWorld.x + vWorld.z, vWorld.y * 1.3 + vWorld.x - vWorld.z) * 1.7);
        diffuseColor.rgb = tex.rgb * mix(vec3(1.0), vTint, mask.r) * mix(1.0, grain, mask.r) * vInfo.z;
        totalEmissiveRadiance += tex.rgb * mask.g * vInfo.y * uNight * 1.15;
        totalEmissiveRadiance += vec3(1.0, 0.66, 0.32) * mask.b * vInfo.y * uNight * 0.85;`)
      .replace('#include <color_fragment>', '');
  };
  return material;
}

/**
 * The same look for single meshes, instances and instances with their own colour. A material shared between them makes
 * three.js look up its shader again at every change from one kind to the next, in every frame.
 */
export interface WorldMaterials { single: MeshLambertMaterial; instanced: MeshLambertMaterial; colored: MeshLambertMaterial }
export function createWorldMaterials(map: Texture, multisampled: boolean): WorldMaterials {
  const make = () => createWorldMaterial(map, multisampled);
  return { single: make(), instanced: make(), colored: make() };
}

const colors = new Map<string, [number, number, number]>();
/** Hex colour to linear RGB, as the shaders expect. */
export function linear(hex: string): [number, number, number] {
  let c = colors.get(hex);
  if (!c) colors.set(hex, (c = new Color(hex).toArray() as [number, number, number]));
  return c;
}

export function softDot(): DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.min(1, Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2));
      data.set([255, 255, 255, 255 * (1 - d) ** 1.6], (y * n + x) * 4);
    }
  const texture = new DataTexture(data, n, n);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
