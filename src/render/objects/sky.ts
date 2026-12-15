import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uUp;
uniform float uAltitude;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = dot(d, uUp);
  float density = exp(-max(uAltitude, 0.0) / 9000.0);
  float sunUp = clamp(dot(uSunDir, uUp) * 2.0 + 0.3, 0.05, 1.0);
  vec3 zenith = vec3(0.10, 0.28, 0.70);
  vec3 horizon = vec3(0.60, 0.75, 0.93);
  float t = pow(clamp(h, 0.0, 1.0), 0.45);
  vec3 sky = mix(horizon, zenith, t);
  // Thin bright band at the horizon seen from altitude.
  float band = exp(-abs(h + 0.02 * (1.0 - density)) * 40.0) * (1.0 - density) * 0.3;
  float mu = max(dot(d, uSunDir), 0.0);
  float mie = pow(mu, 12.0) * 0.35 + pow(mu, 300.0) * 2.0;
  vec3 col = sky * density * sunUp + vec3(1.0, 0.92, 0.8) * mie * (0.3 + 0.7 * density);
  col += vec3(0.35, 0.55, 1.0) * band * sunUp;
  // Sun disc (visible in space too).
  col += vec3(1.0, 0.97, 0.9) * smoothstep(0.99985, 0.99995, mu) * 30.0;
  // Below the horizon the Earth (or ground) normally covers this.
  col = mix(col, horizon * 0.5 * density * sunUp, smoothstep(0.0, -0.08, h));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Altitude-aware sky dome: blue at sea level, fading to black space. Centre it on the camera. */
export class Sky {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uUp: { value: new THREE.Vector3(0, 1, 0) },
    uAltitude: { value: 0 },
  };

  constructor(radius: number) {
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
      }),
    );
    this.mesh.renderOrder = -2;
    this.mesh.frustumCulled = false;
  }

  /** Brightness of the daytime sky 0..1 (used to fade stars). */
  static skyBrightness(altitude: number): number {
    return Math.exp(-Math.max(altitude, 0) / 9000);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
