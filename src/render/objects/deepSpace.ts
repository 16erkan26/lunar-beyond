import * as THREE from 'three';
import { NOISE_GLSL } from '../shaders/noise';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uOpacity;
uniform vec3 uBandNormal;
varying vec3 vDir;
${NOISE_GLSL}
void main() {
  vec3 d = normalize(vDir);
  // Galactic band: brightest along a great circle, mottled by dust lanes.
  float lat = dot(d, uBandNormal);
  float band = exp(-lat * lat * 28.0);
  float dust = smoothstep(0.35, 0.75, fbm(d * 6.0 + 3.0));
  float clumps = fbm(d * 16.0);
  float glow = band * (0.55 + 0.7 * clumps) * (1.0 - 0.6 * dust * exp(-lat * lat * 120.0));
  // Faint large-scale nebulosity everywhere.
  float neb = smoothstep(0.55, 0.85, fbm(d * 2.2 + 11.0)) * 0.25;
  vec3 col = vec3(0.55, 0.6, 0.78) * glow * 0.035 + vec3(0.35, 0.18, 0.42) * neb * 0.02;
  gl_FragColor = vec4(col * uOpacity, 1.0);
  #include <colorspace_fragment>
}`;

/** Deep-space backdrop: a faint Milky Way band and nebulosity behind the starfield. */
export class DeepSpace {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uOpacity: { value: 1 },
    uBandNormal: { value: new THREE.Vector3(0.35, -0.48, 0.8).normalize() },
  };

  constructor(radius: number) {
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        transparent: true,
      }),
    );
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
