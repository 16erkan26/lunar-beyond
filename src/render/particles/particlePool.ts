import * as THREE from 'three';

export interface EmitParams {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  size0: number;
  size1: number;
  /** Start / end colour (rgb) and alpha. */
  r0: number;
  g0: number;
  b0: number;
  a0: number;
  r1: number;
  g1: number;
  b1: number;
  a1: number;
  /** Linear drag coefficient (1/s). */
  drag: number;
  /** Vertical acceleration (m/s², negative = falls, positive = buoyant). */
  gravity: number;
}

export function emitParams(): EmitParams {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size0: 1, size1: 1,
    r0: 1, g0: 1, b0: 1, a0: 1, r1: 1, g1: 1, b1: 1, a1: 0, drag: 0, gravity: 0,
  };
}

/** Collision callback: may modify position/velocity in place; return false to kill the particle. */
export type Collider = (p: Float32Array, v: Float32Array, i3: number) => boolean;

const VERT = /* glsl */ `
attribute vec4 aColor;
attribute float aSize;
attribute float aSeed;
uniform float uScale;
uniform vec3 uGlowPos;
uniform vec3 uGlowColor;
uniform float uGlowRange;
varying vec4 vColor;
varying float vSeed;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.1), 0.0, 512.0);
  vec3 col = aColor.rgb;
  if (uGlowRange > 0.0) {
    float g = exp(-distance(wp.xyz, uGlowPos) / uGlowRange);
    col += uGlowColor * g;
  }
  vColor = vec4(col, aColor.a);
  vSeed = aSeed;
}`;

const FRAG = /* glsl */ `
uniform float uBillow;
varying vec4 vColor;
varying float vSeed;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  float a = 1.0 - r;
  a *= a;
  if (uBillow > 0.0) {
    // Cheap billowing: a few rotated sine lobes per particle.
    float s = vSeed * 6.2831;
    float lobes = sin(p.x * 3.1 + s) * cos(p.y * 2.7 - s * 1.3) + sin((p.x + p.y) * 4.3 + s * 2.1) * 0.5;
    a *= clamp(0.75 + 0.35 * lobes, 0.0, 1.0);
  }
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
}`;

/**
 * CPU-simulated point-sprite particle pool. Live particles are kept packed at the
 * front of the arrays (swap-remove), so draw range = live count.
 */
export class ParticlePool {
  readonly points: THREE.Points;
  readonly uniforms = {
    uScale: { value: 300 },
    uBillow: { value: 0 },
    uGlowPos: { value: new THREE.Vector3() },
    uGlowColor: { value: new THREE.Color(0, 0, 0) },
    uGlowRange: { value: 0 },
  };
  count = 0;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly sizes: Float32Array; // size0, size1
  private readonly cols: Float32Array; // r0,g0,b0,a0,r1,g1,b1,a1
  private readonly phys: Float32Array; // drag, gravity
  private readonly colorAttr: Float32Array;
  private readonly sizeAttr: Float32Array;
  private readonly seedAttr: Float32Array;
  private readonly geometry = new THREE.BufferGeometry();
  private seed = 1;

  constructor(
    readonly capacity: number,
    opts: { additive: boolean; billow?: boolean },
  ) {
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.age = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.sizes = new Float32Array(capacity * 2);
    this.cols = new Float32Array(capacity * 8);
    this.phys = new Float32Array(capacity * 2);
    this.colorAttr = new Float32Array(capacity * 4);
    this.sizeAttr = new Float32Array(capacity);
    this.seedAttr = new Float32Array(capacity);
    const posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', posAttr);
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colorAttr, 4).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizeAttr, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(this.seedAttr, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setDrawRange(0, 0);
    this.uniforms.uBillow.value = opts.billow ? 1 : 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geometry, mat);
    this.points.frustumCulled = false;
  }

  emit(e: EmitParams): boolean {
    if (this.count >= this.capacity) return false;
    const i = this.count++;
    const i3 = i * 3;
    this.pos[i3] = e.x;
    this.pos[i3 + 1] = e.y;
    this.pos[i3 + 2] = e.z;
    this.vel[i3] = e.vx;
    this.vel[i3 + 1] = e.vy;
    this.vel[i3 + 2] = e.vz;
    this.age[i] = 0;
    this.life[i] = e.life;
    this.sizes[i * 2] = e.size0;
    this.sizes[i * 2 + 1] = e.size1;
    const c = i * 8;
    this.cols[c] = e.r0;
    this.cols[c + 1] = e.g0;
    this.cols[c + 2] = e.b0;
    this.cols[c + 3] = e.a0;
    this.cols[c + 4] = e.r1;
    this.cols[c + 5] = e.g1;
    this.cols[c + 6] = e.b1;
    this.cols[c + 7] = e.a1;
    this.phys[i * 2] = e.drag;
    this.phys[i * 2 + 1] = e.gravity;
    this.seed = (this.seed * 16807) % 2147483647;
    this.seedAttr[i] = this.seed / 2147483647;
    return true;
  }

  private kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    const copy = (arr: Float32Array, n: number) => arr.copyWithin(i * n, last * n, last * n + n);
    copy(this.pos, 3);
    copy(this.vel, 3);
    copy(this.age, 1);
    copy(this.life, 1);
    copy(this.sizes, 2);
    copy(this.cols, 8);
    copy(this.phys, 2);
    copy(this.seedAttr, 1);
  }

  update(dt: number, collide?: Collider): void {
    const { pos, vel } = this;
    let i = 0;
    while (i < this.count) {
      const age = (this.age[i]! += dt);
      const life = this.life[i]!;
      if (age >= life) {
        this.kill(i);
        continue;
      }
      const i3 = i * 3;
      const drag = Math.max(0, 1 - this.phys[i * 2]! * dt);
      vel[i3] = vel[i3]! * drag;
      vel[i3 + 1] = vel[i3 + 1]! * drag + this.phys[i * 2 + 1]! * dt;
      vel[i3 + 2] = vel[i3 + 2]! * drag;
      pos[i3] = pos[i3]! + vel[i3]! * dt;
      pos[i3 + 1] = pos[i3 + 1]! + vel[i3 + 1]! * dt;
      pos[i3 + 2] = pos[i3 + 2]! + vel[i3 + 2]! * dt;
      if (collide && !collide(pos, vel, i3)) {
        this.kill(i);
        continue;
      }
      const t = age / life;
      const c = i * 8;
      const fadeIn = Math.min(1, t * 8);
      const i4 = i * 4;
      this.colorAttr[i4] = this.cols[c]! + (this.cols[c + 4]! - this.cols[c]!) * t;
      this.colorAttr[i4 + 1] = this.cols[c + 1]! + (this.cols[c + 5]! - this.cols[c + 1]!) * t;
      this.colorAttr[i4 + 2] = this.cols[c + 2]! + (this.cols[c + 6]! - this.cols[c + 2]!) * t;
      this.colorAttr[i4 + 3] = (this.cols[c + 3]! + (this.cols[c + 7]! - this.cols[c + 3]!) * t) * fadeIn;
      this.sizeAttr[i] = this.sizes[i * 2]! + (this.sizes[i * 2 + 1]! - this.sizes[i * 2]!) * t;
      i++;
    }
    this.geometry.setDrawRange(0, this.count);
    for (const name of ['position', 'aColor', 'aSize', 'aSeed']) {
      const a = this.geometry.getAttribute(name) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  clear(): void {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
  }

  setScale(viewportHeightPx: number, fovDeg: number): void {
    this.uniforms.uScale.value = viewportHeightPx / (2 * Math.tan(((fovDeg / 2) * Math.PI) / 180));
  }

  dispose(): void {
    this.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
