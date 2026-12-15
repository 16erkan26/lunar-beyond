import * as THREE from 'three';
import { NOISE_GLSL } from '../shaders/noise';

const VERT = /* glsl */ `
uniform float uLength;
uniform float uR0;
uniform float uR1;
varying float vT;
varying vec3 vN;
varying vec3 vV;
void main() {
  // Unit cylinder: y in [0,1] along the plume (0 = nozzle).
  float t = position.y;
  float r = mix(uR0, uR1, pow(t, 0.6));
  vec3 p = vec3(position.x * r, -t * uLength, position.z * r);
  vT = t;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * vec3(position.x, 0.0, position.z));
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform float uIntensity;
uniform float uTime;
uniform float uDiamonds;
uniform float uSeed;
varying float vT;
varying vec3 vN;
varying vec3 vV;
${NOISE_GLSL}
void main() {
  float facing = abs(dot(normalize(vN), normalize(vV)));
  float core = pow(facing, 1.6);
  float n = vnoise(vec3(vT * 9.0 - uTime * 35.0, facing * 3.0, uSeed));
  float diamonds = 1.0 + uDiamonds * 0.6 * pow(0.5 + 0.5 * cos(vT * 40.0), 6.0) * (1.0 - vT);
  vec3 hot = vec3(1.0, 0.93, 0.78);
  vec3 mid = vec3(1.0, 0.55, 0.16);
  vec3 cool = vec3(0.75, 0.18, 0.05);
  vec3 col = mix(hot, mid, smoothstep(0.0, 0.35, vT));
  col = mix(col, cool, smoothstep(0.35, 1.0, vT));
  float a = pow(1.0 - vT, 1.4) * core * (0.75 + 0.5 * n) * diamonds * uIntensity;
  gl_FragColor = vec4(col * a, a);
}`;

/** Procedural (non-textured) flame cone attached to a nozzle; length/brightness driven by thrust. */
export class PlumeCone {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uLength: { value: 10 },
    uR0: { value: 0.5 },
    uR1: { value: 1.2 },
    uIntensity: { value: 0 },
    uTime: { value: 0 },
    uDiamonds: { value: 1 },
    uSeed: { value: Math.random() * 10 },
  };

  constructor(geometry: THREE.BufferGeometry) {
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  static geometry(): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(1, 1, 1, 18, 10, true);
    g.translate(0, 0.5, 0); // y in [0, 1]
    return g;
  }

  dispose(): void {
    (this.mesh.material as THREE.Material).dispose();
  }
}
