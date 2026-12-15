import * as THREE from 'three';
import { positionFromElements } from '../../physics/kepler';
import { satelliteCatalog, type SatelliteDef } from '../../physics/satelliteCatalog';
import { inEarthShadow, SUN_DIR } from '../../mission/shipSystems';
import { Vec3 } from '../../physics/vec3';

const KM = 1 / 1000;
/** Inside this range (m) a satellite is drawn as a 3D mesh instead of a point. */
const MESH_RANGE = 45_000;
const MAX_MESHES = 8;

const POINT_VERT = /* glsl */ `
attribute float aBright;
uniform float uPixelRatio;
varying float vBright;
void main() {
  vBright = aBright;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (2.0 + 4.0 * min(aBright, 1.5)) * uPixelRatio;
}`;

const POINT_FRAG = /* glsl */ `
varying float vBright;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float a = smoothstep(1.0, 0.0, dot(p, p));
  if (vBright <= 0.001) discard;
  gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * a * min(vBright, 2.0), 1.0);
}`;

/**
 * Artificial satellites on Kepler orbits (analytic propagation, evaluated at the
 * simulation clock, so they speed up with the translunar time compression).
 *
 * LOD: every satellite is a point in the far layer, whose brightness follows the solar
 * phase and a specular glint from its sun-tracking panels (invisible in Earth's shadow).
 * Within 45 km of the ship (medium/high profiles) the nearest ones become instanced
 * meshes in the near layer: gold-foil bus + two Phong solar wings that catch the Sun.
 */
export class Satellites {
  readonly points: THREE.Points;
  readonly meshes = new THREE.Group();
  private readonly defs: SatelliteDef[];
  private readonly pos: Float32Array;
  private readonly bright: Float32Array;
  private readonly inertial: Float64Array;
  private readonly bus: THREE.InstancedMesh | null = null;
  private readonly wings: THREE.InstancedMesh | null = null;
  readonly uniforms = { uPixelRatio: { value: 1 } };
  private readonly tmp = [0, 0, 0];
  private readonly m = new THREE.Matrix4();
  private readonly bx = new THREE.Vector3();
  private readonly by = new THREE.Vector3();
  private readonly bz = new THREE.Vector3();
  private readonly sun = new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);

  constructor(count: number, withMeshes: boolean) {
    this.defs = satelliteCatalog(count);
    this.pos = new Float32Array(count * 3);
    this.bright = new Float32Array(count);
    this.inertial = new Float64Array(count * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aBright', new THREE.BufferAttribute(this.bright, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: POINT_VERT,
        fragmentShader: POINT_FRAG,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    if (withMeshes) {
      const busMat = new THREE.MeshPhongMaterial({ color: 0xc89a3a, specular: 0xffe0a0, shininess: 60, emissive: 0x1a1206 });
      const wingMat = new THREE.MeshPhongMaterial({ color: 0x1a2a5a, specular: 0xbfd4ff, shininess: 140, emissive: 0x020408 });
      this.bus = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 1.8, 2.6), busMat, MAX_MESHES);
      // Two wings as one long thin slab through the bus (span along local Y).
      this.wings = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 14, 2.2), wingMat, MAX_MESHES);
      this.bus.count = 0;
      this.wings.count = 0;
      this.bus.frustumCulled = false;
      this.wings.frustumCulled = false;
      this.meshes.add(this.bus, this.wings);
    }
  }

  get count(): number {
    return this.defs.length;
  }

  /** Inertial position (m) of satellite i at the last update. */
  positionOf(i: number): [number, number, number] {
    return [this.inertial[i * 3]!, this.inertial[i * 3 + 1]!, this.inertial[i * 3 + 2]!];
  }

  /**
   * @param t simulation clock (s)
   * @param cam far-layer camera position (km, inertial)
   * @param nearOrigin inertial position (m) of the near layer's origin
   */
  update(t: number, cam: THREE.Vector3, nearOrigin: THREE.Vector3): void {
    const camM = { x: cam.x / KM, y: cam.y / KM, z: cam.z / KM };
    let meshCount = 0;
    for (let i = 0; i < this.defs.length; i++) {
      const d = this.defs[i]!;
      positionFromElements(d.elements, t, this.tmp);
      const x = this.tmp[0]!;
      const y = this.tmp[1]!;
      const z = this.tmp[2]!;
      this.inertial[i * 3] = x;
      this.inertial[i * 3 + 1] = y;
      this.inertial[i * 3 + 2] = z;
      this.pos[i * 3] = x * KM;
      this.pos[i * 3 + 1] = y * KM;
      this.pos[i * 3 + 2] = z * KM;

      // Panel orientation: span along the orbit normal, face turned toward the Sun.
      this.orient(d, x, y, z);
      const vx = camM.x - x;
      const vy = camM.y - y;
      const vz = camM.z - z;
      const dist = Math.hypot(vx, vy, vz);
      let b = 0;
      if (!inEarthShadow(new Vec3(x, y, z))) {
        const cx = vx / dist;
        const cy = vy / dist;
        const cz = vz / dist;
        const n = this.bx;
        const sn = n.dot(this.sun);
        // Mirror reflection of the Sun off the panels.
        const rx = 2 * sn * n.x - this.sun.x;
        const ry = 2 * sn * n.y - this.sun.y;
        const rz = 2 * sn * n.z - this.sun.z;
        const glint = Math.pow(Math.max(0, Math.abs(rx * cx + ry * cy + rz * cz)), 400) * 3;
        const phase = 0.5 + 0.5 * (this.sun.x * cx + this.sun.y * cy + this.sun.z * cz);
        // Apparent brightness falls with distance (log-ish so far ones stay visible).
        const fall = Math.max(0.15, Math.min(1.2, 2.2 - Math.log10(dist / 1000) * 0.55));
        b = (0.25 + 0.55 * phase) * fall * d.size + glint;
      }
      if (this.bus && dist < MESH_RANGE && meshCount < MAX_MESHES) {
        this.m.makeBasis(this.bx, this.by, this.bz);
        this.m.scale(new THREE.Vector3(d.size, d.size, d.size));
        this.m.setPosition(x - nearOrigin.x, y - nearOrigin.y, z - nearOrigin.z);
        this.bus.setMatrixAt(meshCount, this.m);
        this.wings!.setMatrixAt(meshCount, this.m);
        meshCount++;
        b = 0; // drawn as a mesh instead
      }
      this.bright[i] = b;
    }
    if (this.bus && this.wings) {
      this.bus.count = meshCount;
      this.wings.count = meshCount;
      this.bus.instanceMatrix.needsUpdate = true;
      this.wings.instanceMatrix.needsUpdate = true;
    }
    const g = this.points.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aBright') as THREE.BufferAttribute).needsUpdate = true;
  }

  private orient(d: SatelliteDef, x: number, y: number, z: number): void {
    const el = d.elements;
    // Orbit normal from (i, Ω).
    this.by.set(Math.sin(el.raan) * Math.sin(el.i), -Math.cos(el.raan) * Math.sin(el.i), Math.cos(el.i));
    // Panel normal: Sun direction with the span component removed.
    this.bx.copy(this.sun).addScaledVector(this.by, -this.sun.dot(this.by));
    if (this.bx.lengthSq() < 1e-6) this.bx.set(x, y, z);
    this.bx.normalize();
    this.bz.crossVectors(this.bx, this.by).normalize();
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
    for (const m of [this.bus, this.wings]) {
      if (!m) continue;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
