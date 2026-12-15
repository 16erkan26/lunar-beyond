import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { GraphicsProfile } from './profiles';

/**
 * Renders the game's existing layered scenes (far layer in km, near layer in metres,
 * depth cleared in between) into an HDR target through a callback, so every scene keeps
 * its own render code. Never swaps: the next pass reads the same buffer.
 */
class LayeredScenePass extends Pass {
  draw: ((r: THREE.WebGLRenderer) => void) | null = null;

  constructor() {
    super();
    this.needsSwap = false;
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(read);
    this.draw?.(renderer);
  }
}

/**
 * Screen-space ambient occlusion from the depth buffer alone (the layered render has no
 * normal pass): view positions are reconstructed from depth, the normal from their
 * screen derivatives, and a 12-tap hemisphere kernel is compared against the stored
 * depth. Only the near layer writes depth, so space, Earth and the Moon are unaffected.
 */
const SSAO_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uProj: { value: new THREE.Matrix4() },
    uProjInv: { value: new THREE.Matrix4() },
    uRadius: { value: 0.9 },
    uIntensity: { value: 0.85 },
    uEnabled: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform mat4 uProj;
    uniform mat4 uProjInv;
    uniform float uRadius;
    uniform float uIntensity;
    uniform float uEnabled;
    varying vec2 vUv;
    vec3 viewPos(vec2 uv, float d) {
      vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      return p.xyz / p.w;
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 col = texture2D(tDiffuse, vUv);
      float d = texture2D(tDepth, vUv).x;
      if (uEnabled < 0.5 || d >= 0.99999) { gl_FragColor = col; return; }
      vec3 p = viewPos(vUv, d);
      vec3 n = normalize(cross(dFdx(p), dFdy(p)));
      float rnd = hash(gl_FragCoord.xy) * 6.2831853;
      vec3 t = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
      vec3 b = cross(n, t);
      float occ = 0.0;
      for (int i = 0; i < 12; i++) {
        float fi = float(i);
        float a = rnd + fi * 2.399963;
        float r = (fi + 1.0) / 12.0;
        float h = sqrt(1.0 - r * r);
        vec3 dir = t * cos(a) * r + b * sin(a) * r + n * h;
        vec3 s = p + dir * uRadius * mix(0.2, 1.0, r * r);
        vec4 q = uProj * vec4(s, 1.0);
        vec2 suv = q.xy / q.w * 0.5 + 0.5;
        if (suv.x < 0.0 || suv.y < 0.0 || suv.x > 1.0 || suv.y > 1.0) continue;
        float sd = texture2D(tDepth, suv).x;
        if (sd >= 0.99999) continue;
        float sz = viewPos(suv, sd).z;
        float range = smoothstep(0.0, 1.0, uRadius / max(1e-3, abs(p.z - sz)));
        occ += (sz >= s.z + 0.02 ? 1.0 : 0.0) * range;
      }
      float ao = 1.0 - uIntensity * occ / 12.0;
      gl_FragColor = vec4(col.rgb * ao, col.a);
    }`,
};

export interface PostFrame {
  draw: (r: THREE.WebGLRenderer) => void;
  /** Near-layer camera (for SSAO), or null when there is none (menu). */
  camera: THREE.PerspectiveCamera | null;
}

/**
 * Post-processing chain for the higher presets: scene → SSAO → bloom → output
 * (ACES tone mapping + sRGB) → FXAA / SMAA. MSAA uses a multisampled scene target.
 * Without it (LOW–HIGH on mobile) the game renders straight to the screen as before.
 */
export class PostPipeline {
  private readonly composer: EffectComposer;
  private readonly scenePass = new LayeredScenePass();
  private readonly ssao: ShaderPass | null;
  private readonly bloom: UnrealBloomPass;
  private readonly output = new OutputPass();
  private readonly aa: Pass | null;
  readonly signature: string;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    profile: GraphicsProfile,
  ) {
    this.signature = PostPipeline.signatureOf(profile);
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: profile.aa === 'msaa' ? 4 : 0,
    });
    if (profile.ssao) {
      rt.depthTexture = new THREE.DepthTexture(size.x, size.y);
      rt.depthTexture.type = THREE.UnsignedIntType;
    }
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(renderer.getPixelRatio());
    const css = renderer.getSize(new THREE.Vector2());
    this.composer.setSize(css.x, css.y);
    this.composer.addPass(this.scenePass);
    this.ssao = profile.ssao ? new ShaderPass(SSAO_SHADER) : null;
    if (this.ssao) this.composer.addPass(this.ssao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), profile.bloomStrength, 0.45, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    this.aa = profile.aa === 'smaa' ? new SMAAPass() : profile.aa === 'fxaa' ? new FXAAPass() : null;
    if (this.aa) this.composer.addPass(this.aa);
  }

  /** Settings that require rebuilding the chain. */
  static signatureOf(p: GraphicsProfile): string {
    return `${p.aa}|${p.ssao}|${p.bloomStrength}`;
  }

  setSize(cssW: number, cssH: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(cssW, cssH);
  }

  render(frame: PostFrame, dt: number): void {
    this.scenePass.draw = frame.draw;
    if (this.ssao) {
      const u = this.ssao.uniforms as typeof SSAO_SHADER.uniforms;
      const rt = this.composer.readBuffer;
      u.tDepth.value = rt.depthTexture;
      if (frame.camera) {
        u.uEnabled.value = 1;
        u.uProj.value.copy(frame.camera.projectionMatrix);
        u.uProjInv.value.copy(frame.camera.projectionMatrixInverse);
      } else {
        u.uEnabled.value = 0;
      }
    }
    this.composer.render(dt);
    this.renderer.setRenderTarget(null);
  }

  dispose(): void {
    this.composer.renderTarget1.depthTexture?.dispose();
    this.composer.renderTarget2.depthTexture?.dispose();
    this.composer.dispose();
    this.bloom.dispose();
    this.output.dispose();
    this.aa?.dispose();
    this.ssao?.dispose();
  }
}
