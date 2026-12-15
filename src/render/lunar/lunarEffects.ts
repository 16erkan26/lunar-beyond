import * as THREE from 'three';
import { LUNAR_G } from '../../surface/surfaceSim';
import { NOISE_GLSL } from '../shaders/noise';
import { localY } from './terrainChunks';

/**
 * Vacuum exhaust plume. Without ambient pressure the jet leaves the bell and expands at
 * a wide angle; it is short, sharp-edged at the lip and fades quickly. Hydrolox exhaust
 * is faint, so the visible part is a thin blue-white sheath plus the hot throat.
 */
const PLUME_VERT = /* glsl */ `
uniform float uLength;
uniform float uR0;
uniform float uR1;
varying float vT;
varying vec3 vN;
varying vec3 vV;
void main() {
  float t = position.y;
  // Vacuum expansion: radius grows fast right after the lip (Prandtl–Meyer fan).
  float r = mix(uR0, uR1, 1.0 - pow(1.0 - t, 2.2));
  vec3 p = vec3(position.x * r, -t * uLength, position.z * r);
  vT = t;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * vec3(position.x, 0.25, position.z));
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const PLUME_FRAG = /* glsl */ `
uniform float uIntensity;
uniform float uTime;
varying float vT;
varying vec3 vN;
varying vec3 vV;
${NOISE_GLSL}
void main() {
  float facing = abs(dot(normalize(vN), normalize(vV)));
  float rim = pow(1.0 - facing, 2.0);
  float core = pow(facing, 3.0);
  float flick = 0.8 + 0.4 * vnoise(vec3(vT * 14.0 - uTime * 60.0, facing * 4.0, 2.0));
  vec3 col = mix(vec3(1.0, 0.92, 0.85), vec3(0.55, 0.7, 1.0), smoothstep(0.0, 0.25, vT));
  float a = exp(-vT * 5.0) * (0.55 * core + 0.6 * rim) * flick * uIntensity;
  gl_FragColor = vec4(col * a, a);
}`;

export class VacuumPlume {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uLength: { value: 8 },
    uR0: { value: 0.75 },
    uR1: { value: 5 },
    uIntensity: { value: 0 },
    uTime: { value: 0 },
  };
  private readonly geo: THREE.CylinderGeometry;

  constructor(volumetric = false) {
    this.geo = new THREE.CylinderGeometry(1, 1, 1, 24, 12, true);
    this.geo.translate(0, 0.5, 0);
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: PLUME_VERT,
        fragmentShader: PLUME_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    if (volumetric) {
      // Inner, longer core shell: two nested shells read as a glowing volume.
      this.core = new THREE.Mesh(
        this.geo,
        new THREE.ShaderMaterial({
          uniforms: this.coreUniforms,
          vertexShader: PLUME_VERT,
          fragmentShader: PLUME_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      this.core.frustumCulled = false;
      this.core.renderOrder = 4;
      this.mesh.add(this.core);
    }
  }

  private core: THREE.Mesh | null = null;
  private readonly coreUniforms = {
    uLength: { value: 8 },
    uR0: { value: 0.4 },
    uR1: { value: 1.6 },
    uIntensity: { value: 0 },
    uTime: { value: 0 },
  };

  update(level: number, time: number, groundDistance: number): void {
    const u = this.uniforms;
    u.uTime.value = time;
    u.uIntensity.value = level > 0.01 ? 0.35 + 0.65 * level : 0;
    // The jet is cut short by the ground when close.
    u.uLength.value = Math.max(0.5, Math.min(6 + 10 * level, groundDistance));
    u.uR1.value = 2.4 + 3.2 * level;
    this.mesh.visible = level > 0.01;
    if (this.core) {
      // Child of the outer shell: its uniforms are relative to the same unit cylinder.
      const c = this.coreUniforms;
      c.uTime.value = time * 1.3;
      c.uIntensity.value = u.uIntensity.value * 0.6;
      c.uLength.value = u.uLength.value * 1.15;
      c.uR0.value = u.uR0.value * 0.55;
      c.uR1.value = u.uR1.value * 0.35;
    }
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
    (this.core?.material as THREE.Material | undefined)?.dispose();
  }
}

const DUST_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
uniform float uScale;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = min(256.0, aSize * uScale / max(0.1, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d) * 4.0;
  if (r > 1.0) discard;
  float a = vAlpha * (1.0 - r);
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

/**
 * Regolith dust. Each grain flies a ballistic path in vacuum (no drag, lunar gravity):
 * the engine blast sheets dust radially at low angles and high speed; footsteps and
 * landings kick up small puffs. Particle count is capped by the graphics profile.
 */
export class DustSystem {
  readonly points: THREE.Points;
  private readonly cap: number;
  private n = 0;
  // Arc-space state (Float64 for stability far from the origin).
  private readonly px: Float64Array;
  private readonly py: Float64Array;
  private readonly pz: Float64Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly floor: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size: Float32Array;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos: Float32Array;
  private readonly alpha: Float32Array;
  private readonly sizeAttr: Float32Array;
  private carry = 0;
  /** 0..1 — how much dust currently veils the landing point (HUD/camera use). */
  obscuration = 0;
  readonly uniforms = { uScale: { value: 300 }, uColor: { value: new THREE.Color(0.62, 0.6, 0.57) } };

  constructor(cap: number) {
    this.cap = cap;
    this.px = new Float64Array(cap);
    this.py = new Float64Array(cap);
    this.pz = new Float64Array(cap);
    this.vx = new Float32Array(cap);
    this.vy = new Float32Array(cap);
    this.vz = new Float32Array(cap);
    this.floor = new Float32Array(cap);
    this.age = new Float32Array(cap);
    this.life = new Float32Array(cap);
    this.size = new Float32Array(cap);
    this.pos = new Float32Array(cap * 3);
    this.alpha = new Float32Array(cap);
    this.sizeAttr = new Float32Array(cap);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeAttr, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(
      this.geo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: DUST_VERT,
        fragmentShader: DUST_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  get count(): number {
    return this.n;
  }

  setScale(heightPx: number, fovDeg: number): void {
    this.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, floor: number): void {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
    this.floor[i] = floor;
  }

  /**
   * Engine blast. `impact` is the arc-space point where the jet axis meets the ground,
   * `height` the nozzle's distance to it, `level` the thrust level.
   */
  blast(dt: number, impact: { x: number; z: number; h: number }, height: number, level: number): void {
    const reach = 35;
    const s = level * Math.max(0, 1 - height / reach);
    this.obscuration += (Math.min(1, s * 1.6) - this.obscuration) * Math.min(1, dt * 3);
    if (s <= 0.01) return;
    const rate = this.cap * 1.8 * s;
    this.carry += rate * dt;
    while (this.carry >= 1) {
      this.carry -= 1;
      const a = Math.random() * Math.PI * 2;
      const r0 = Math.random() * (1 + height * 0.15);
      const speed = (25 + Math.random() * 70) * (0.4 + 0.6 * s);
      const elev = (2 + Math.random() * 9) * (Math.PI / 180);
      const c = Math.cos(a);
      const sn = Math.sin(a);
      this.spawn(
        impact.x + c * r0,
        impact.h + 0.05 + Math.random() * 0.2,
        impact.z + sn * r0,
        c * speed * Math.cos(elev),
        speed * Math.sin(elev),
        sn * speed * Math.cos(elev),
        2.5 + Math.random() * 2,
        0.5 + Math.random() * 0.9,
        impact.h - 2,
      );
    }
  }

  /** Small puff (boot step, jump landing, digging). */
  puff(x: number, h: number, z: number, n: number, strength = 1): void {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.3 + Math.random() * 0.9) * strength;
      this.spawn(x, h + 0.03, z, Math.cos(a) * sp, (0.4 + Math.random() * 1.2) * strength, Math.sin(a) * sp, 1.6, 0.05 + Math.random() * 0.06, h - 0.02);
    }
  }

  update(dt: number, origin: { x: number; y: number; z: number }): void {
    const g = LUNAR_G;
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      this.vy[i] -= g * dt;
      this.px[i] += this.vx[i]! * dt;
      this.py[i] += this.vy[i]! * dt;
      this.pz[i] += this.vz[i]! * dt;
      this.age[i] += dt;
      // Grains die when they fall back below their launch plane (or when too old).
      if (this.age[i]! > this.life[i]! || this.py[i]! < this.floor[i]!) continue;
      if (w !== i) {
        this.px[w] = this.px[i]!;
        this.py[w] = this.py[i]!;
        this.pz[w] = this.pz[i]!;
        this.vx[w] = this.vx[i]!;
        this.vy[w] = this.vy[i]!;
        this.vz[w] = this.vz[i]!;
        this.age[w] = this.age[i]!;
        this.life[w] = this.life[i]!;
        this.size[w] = this.size[i]!;
        this.floor[w] = this.floor[i]!;
      }
      w++;
    }
    this.n = w;
    for (let i = 0; i < this.n; i++) {
      const x = this.px[i]!;
      const z = this.pz[i]!;
      this.pos[i * 3] = x - origin.x;
      this.pos[i * 3 + 1] = localY(this.py[i]!, x, z, origin);
      this.pos[i * 3 + 2] = -(z - origin.z);
      const t = this.age[i]! / this.life[i]!;
      this.alpha[i] = 0.55 * (1 - t) * Math.min(1, this.age[i]! * 12);
      this.sizeAttr[i] = this.size[i]! * (1 + t * 1.5);
    }
    this.geo.setDrawRange(0, this.n);
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    if (this.n === 0) this.obscuration *= Math.max(0, 1 - dt * 2);
  }

  clear(): void {
    this.n = 0;
    this.obscuration = 0;
  }

  dispose(): void {
    this.geo.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
