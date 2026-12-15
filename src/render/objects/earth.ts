import * as THREE from 'three';
import { NOISE_GLSL } from '../shaders/noise';
import { attachHorizonCap, capResolution, HORIZON_CAP_GLSL, horizonCapGeometry } from './horizonSphere';

export interface EarthOptions {
  radius: number;
  segments: number;
  /** High profile: extra surface octave. */
  detail?: boolean;
  /** 0: no separate cloud shell, 1: standard, 2: high (finer octave, thickness shading). */
  cloudQuality?: number;
  /** 1: standard, 2: high (Mie forward-scattering lobe). */
  atmosphereQuality?: number;
}

/** Surface and cloud shells on the camera-adaptive horizon cap (smooth limb). */
const CAP_VERT = /* glsl */ `
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
${HORIZON_CAP_GLSL}
void main() {
  vec3 p = horizonCapPosition();
  vObjN = normalize(p);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vWorldN = normalize(mat3(modelMatrix) * vObjN);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

/** Cloud field shared by the surface (cloud shadows) and the cloud layer. */
const CLOUD_GLSL = /* glsl */ `
uniform float uCloudAngle;
vec3 cloudSpace(vec3 n) {
  float c = cos(uCloudAngle), s = sin(uCloudAngle);
  // Cloud layer rotates about the polar axis (object +Y) relative to the ground.
  return vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z);
}
float cloudMask(vec3 cn) {
  float band = 1.0 - 0.35 * smoothstep(0.1, 0.35, abs(cn.y)) * (1.0 - smoothstep(0.45, 0.7, abs(cn.y)));
  return smoothstep(0.53, 0.78, (fbm(cn * 3.4) * 0.7 + fbm(cn * 11.0 + 2.0) * 0.3) * band + 0.05);
}`;

const SURFACE_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform float uTime;
uniform float uHaze;
uniform vec3 uHazeColor;
uniform float uHazeDistance;
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
${NOISE_GLSL}
${CLOUD_GLSL}
void main() {
  vec3 n = normalize(vObjN);
  float c = fbm(n * 2.3) * 0.75 + fbm(n * 7.0) * 0.25;
  float land = smoothstep(0.50, 0.53, c);
  float lat = abs(n.y);
  float detail = fbm3(n * 30.0);
  vec3 ocean = mix(vec3(0.005, 0.03, 0.11), vec3(0.015, 0.09, 0.22), smoothstep(0.45, 0.52, c));
  vec3 green = mix(vec3(0.07, 0.17, 0.05), vec3(0.16, 0.24, 0.09), detail);
  vec3 desert = mix(vec3(0.45, 0.36, 0.22), vec3(0.58, 0.48, 0.32), detail);
  float arid = smoothstep(0.35, 0.65, fbm3(n * 3.1 + 4.0)) * (1.0 - smoothstep(0.45, 0.7, lat));
  vec3 landCol = mix(green, desert, arid);
  vec3 base = mix(ocean, landCol, land);
  float ice = smoothstep(0.80, 0.88, lat + 0.06 * detail);
  base = mix(base, vec3(0.85, 0.9, 0.95), ice);

#ifdef HIGH_DETAIL
  // Extra octave: coastline breakup and terrain shading.
  float fine = fbm3(n * 90.0);
  base *= 0.88 + 0.24 * fine * land;
  land = clamp(land + (fine - 0.5) * 0.08 * (1.0 - abs(land * 2.0 - 1.0)), 0.0, 1.0);
#endif
  // Shadow of the (separate) cloud layer, sampled with the same noise and drift.
  vec3 cn = cloudSpace(n);
  float clouds = cloudMask(cn);

  vec3 N = normalize(vWorldN);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndl = dot(N, uSunDir);
  float diff = clamp(ndl, 0.0, 1.0);
  float spec = pow(max(dot(reflect(-uSunDir, N), V), 0.0), 60.0) * (1.0 - land) * (1.0 - clouds);
  vec3 col = base * (diff * 1.25 + 0.015) * (1.0 - clouds * 0.45) + vec3(1.0, 0.95, 0.85) * spec * 0.6;

  // City lights on the night side.
  float night = smoothstep(0.05, -0.15, ndl);
  float cities = step(0.82, vnoise(n * 160.0)) * smoothstep(0.55, 0.7, vnoise(n * 14.0)) * land * (1.0 - ice) * (1.0 - clouds);
  col += vec3(1.0, 0.65, 0.3) * cities * night * 0.25 * (1.0 - clouds * 0.6);

  // Atmospheric rim and terminator glow.
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  col += vec3(0.3, 0.55, 1.0) * fres * smoothstep(-0.25, 0.4, ndl) * 0.9;

  // Aerial perspective for low-altitude views.
  float d = length(cameraPosition - vWorldPos);
  col = mix(col, uHazeColor, uHaze * (1.0 - exp(-d / uHazeDistance)));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const CLOUD_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform float uOpacity;
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
${NOISE_GLSL}
${CLOUD_GLSL}
void main() {
  vec3 n = normalize(vObjN);
  vec3 cs = cloudSpace(n);
  float a = cloudMask(cs);
#ifdef CLOUD_HQ
  // Finer billows and thicker, darker cores.
  float fine = fbm(cs * 38.0 + 7.0);
  a = clamp(a * (0.82 + 0.36 * fine), 0.0, 1.0);
#endif
  vec3 N = normalize(vWorldN);
  float ndl = dot(N, uSunDir);
  float diff = clamp(ndl, 0.0, 1.0);
  // Reddened light near the terminator.
  vec3 light = mix(vec3(1.0, 0.55, 0.3), vec3(1.0), smoothstep(0.0, 0.35, ndl));
  vec3 col = vec3(0.92) * light * (diff * 1.1 + 0.015);
#ifdef CLOUD_HQ
  col *= mix(1.0, 0.72, smoothstep(0.55, 1.0, a) * (1.0 - fine));
#endif
  gl_FragColor = vec4(col, a * uOpacity * 0.92);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * Rayleigh-like limb: optical depth grows toward the limb (rim term), blue light is
 * scattered most, and near the terminator the transmitted light turns orange-red.
 * A forward-scattering lobe brightens the ring when looking toward the Sun.
 */
const ATMO_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform float uOpacity;
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
  vec3 N = normalize(vWorldN);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float rim = pow(1.0 - abs(dot(N, V)), 2.5);
  float ndl = dot(N, uSunDir);
  float lit = smoothstep(-0.35, 0.35, ndl);
  float mu = dot(-V, uSunDir);
  float phase = 0.75 * (1.0 + mu * mu);
  vec3 rayleigh = vec3(0.18, 0.42, 1.0);
  vec3 sunset = vec3(1.0, 0.45, 0.18);
  float twilight = smoothstep(-0.3, 0.0, ndl) * (1.0 - smoothstep(0.0, 0.3, ndl));
  vec3 col = (rayleigh * lit * phase + sunset * twilight * 0.8) * rim * 1.5;
#ifdef ATMO_HQ
  // Mie forward scattering (aerosols): a warm halo when the Sun is behind the limb.
  float mie = pow(max(mu, 0.0), 12.0);
  col += vec3(1.0, 0.86, 0.66) * mie * rim * smoothstep(-0.2, 0.2, ndl) * 1.2;
#endif
  gl_FragColor = vec4(col * uOpacity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const ATMO_VERT = /* glsl */ `
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

/** Procedural Earth: noise continents, oceans with glint, ice caps, clouds, night lights, rim glow. */
export class Earth {
  readonly group = new THREE.Group();
  readonly surface: THREE.Mesh;
  readonly atmosphere: THREE.Mesh;
  /** Separate rotating cloud shell (~12 km above the surface). */
  readonly clouds: THREE.Mesh;
  private readonly cloudsEnabled: boolean;
  readonly uniforms = {
    uSunDir: { value: new THREE.Vector3(1, 0.3, 0.4).normalize() },
    uCloudAngle: { value: 0 },
    uTime: { value: 0 },
    uHaze: { value: 0 },
    uHazeColor: { value: new THREE.Color(0.65, 0.75, 0.88) },
    uHazeDistance: { value: 80 },
    uCamObj: { value: new THREE.Vector3(0, 0, 1e9) },
    uCapR: { value: 1 },
  };
  private readonly atmoUniforms = {
    uSunDir: this.uniforms.uSunDir,
    uOpacity: { value: 1 },
  };
  private readonly cloudUniforms = {
    uSunDir: this.uniforms.uSunDir,
    uCloudAngle: this.uniforms.uCloudAngle,
    uOpacity: { value: 1 },
    uCamObj: { value: new THREE.Vector3(0, 0, 1e9) },
    uCapR: { value: 1 },
  };

  constructor(opts: EarthOptions) {
    const cap = capResolution(opts.segments);
    const cloudR = opts.radius * (1 + 12 / 6371);
    this.uniforms.uCapR.value = opts.radius;
    this.cloudUniforms.uCapR.value = cloudR;
    this.surface = new THREE.Mesh(
      horizonCapGeometry(opts.radius, cap.rings, cap.segments),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: CAP_VERT,
        fragmentShader: SURFACE_FRAG,
        defines: opts.detail ? { HIGH_DETAIL: 1 } : {},
      }),
    );
    this.clouds = new THREE.Mesh(
      horizonCapGeometry(cloudR, cap.rings, cap.segments),
      new THREE.ShaderMaterial({
        uniforms: this.cloudUniforms,
        vertexShader: CAP_VERT,
        fragmentShader: CLOUD_FRAG,
        defines: (opts.cloudQuality ?? 1) >= 2 ? { CLOUD_HQ: 1 } : {},
        transparent: true,
        depthWrite: false,
      }),
    );
    this.atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(opts.radius * 1.025, opts.segments, Math.round(opts.segments * 0.66)),
      new THREE.ShaderMaterial({
        uniforms: this.atmoUniforms,
        vertexShader: ATMO_VERT,
        fragmentShader: ATMO_FRAG,
        defines: (opts.atmosphereQuality ?? 1) >= 2 ? { ATMO_HQ: 1 } : {},
        side: THREE.BackSide,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    attachHorizonCap(this.surface, this.uniforms);
    attachHorizonCap(this.clouds, this.cloudUniforms);
    this.cloudsEnabled = (opts.cloudQuality ?? 1) > 0;
    this.clouds.visible = this.cloudsEnabled;
    this.group.add(this.surface, this.clouds, this.atmosphere);
  }

  setAtmosphereOpacity(o: number): void {
    this.atmoUniforms.uOpacity.value = o;
    this.atmosphere.visible = o > 0.01;
  }

  /** Cloud layer opacity (hidden while the camera is below/inside it). */
  setCloudOpacity(o: number): void {
    this.cloudUniforms.uOpacity.value = o;
    this.clouds.visible = this.cloudsEnabled && o > 0.01;
  }

  dispose(): void {
    for (const m of [this.surface, this.clouds, this.atmosphere]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
