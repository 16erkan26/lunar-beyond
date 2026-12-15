import * as THREE from 'three';
import { NOISE_GLSL } from '../shaders/noise';
import { attachHorizonCap, capResolution, HORIZON_CAP_GLSL, horizonCapGeometry } from './horizonSphere';

const VERT = /* glsl */ `
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
${HORIZON_CAP_GLSL}
void main() {
  vec3 p = horizonCapPosition();
  vObjN = normalize(p);
  vWorldN = normalize(mat3(modelMatrix) * vObjN);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uEarthDir;
uniform float uBump;
uniform float uClose;
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
${NOISE_GLSL}
// Bump mapping from screen-space derivatives of a height field (no textures, no tangents).
vec3 perturb(vec3 N, float h) {
  vec3 dpdx = dFdx(vWorldPos);
  vec3 dpdy = dFdy(vWorldPos);
  float dhdx = dFdx(h);
  float dhdy = dFdy(h);
  vec3 r1 = cross(dpdy, N);
  vec3 r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  if (abs(det) < 1e-12) return N;
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
  return normalize(abs(det) * N - grad);
}
// Cheap crater field: distance to jittered cell centres.
float craters(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d = 1.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = vec3(hash13(i + g), hash13(i + g + 11.3), hash13(i + g + 23.7));
    d = min(d, length(g + o - f));
  }
  return d;
}
void main() {
  vec3 n = normalize(vObjN);
  float maria = smoothstep(0.45, 0.62, fbm(n * 2.0 + 3.0));
  float c1 = craters(n * 9.0);
  float c2 = craters(n * 26.0);
  float rim = smoothstep(0.32, 0.4, c1) - smoothstep(0.4, 0.5, c1);
  float bowl = 1.0 - smoothstep(0.0, 0.36, c1);
  float albedo = mix(0.62, 0.34, maria);
  albedo *= 0.85 + 0.25 * fbm3(n * 40.0);
  albedo += rim * 0.12 - bowl * 0.06 + (smoothstep(0.25, 0.3, c2) - smoothstep(0.3, 0.38, c2)) * 0.05;
  // Height: crater bowls sink, rims rise, maria are low and smooth.
  float h = (rim * 1.0 - bowl * 1.4 - maria * 0.6) + (smoothstep(0.25, 0.3, c2) - smoothstep(0.3, 0.38, c2)) * 0.35;
#ifdef HIGH_DETAIL
  h += (fbm3(n * 120.0) - 0.5) * 0.5;
#endif
  // Seen from low lunar orbit: finer crater octaves, softer bump (derivative bump mapping
  // turns blocky when one pixel covers a large slope change).
  if (uClose > 0.0) {
    float c3 = craters(n * 90.0);
    float c4 = craters(n * 310.0);
    float r3 = smoothstep(0.3, 0.38, c3) - smoothstep(0.38, 0.5, c3);
    float b3 = 1.0 - smoothstep(0.0, 0.34, c3);
    float r4 = smoothstep(0.3, 0.38, c4) - smoothstep(0.38, 0.5, c4);
    albedo += uClose * (r3 * 0.05 + r4 * 0.03 - b3 * 0.03 + (fbm3(n * 700.0) - 0.5) * 0.08);
    h = mix(h, h * 0.35 + (r3 - b3) * 0.5 + r4 * 0.25, uClose);
  }
  vec3 N = perturb(normalize(vWorldN), h * uBump * (1.0 - 0.75 * uClose));
  float diff = clamp(dot(N, uSunDir), 0.0, 1.0);
  // Earthshine: faint fill on the night side from the sunlit Earth.
  float earthshine = 0.02 * clamp(dot(normalize(vWorldN), uEarthDir), 0.0, 1.0);
  vec3 col = vec3(albedo) * vec3(1.0, 0.98, 0.95) * (diff * 1.3 + 0.01) + vec3(albedo) * vec3(0.55, 0.65, 0.9) * earthshine;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Procedural Moon with maria and a crater field. */
export class Moon {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    uEarthDir: { value: new THREE.Vector3(0, -1, 0) },
    /** Relief height scale in scene units (crater relief of a few km). */
    uBump: { value: 1 },
    /** 0 = far, 1 = seen from low lunar orbit (finer detail, softer relief). */
    uClose: { value: 0 },
    uCamObj: { value: new THREE.Vector3(0, 0, 1e9) },
    uCapR: { value: 1 },
  };

  constructor(radius: number, segments: number, detail = false) {
    this.uniforms.uBump.value = radius * 0.0025;
    this.uniforms.uCapR.value = radius;
    const cap = capResolution(segments * 2);
    this.mesh = new THREE.Mesh(
      horizonCapGeometry(radius, cap.rings, cap.segments),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: FRAG,
        defines: detail ? { HIGH_DETAIL: 1 } : {},
      }),
    );
    attachHorizonCap(this.mesh, this.uniforms);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
