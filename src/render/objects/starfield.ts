import * as THREE from 'three';

const VERT = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
varying vec3 vColor;
uniform float uPixelRatio;
void main() {
  vColor = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPixelRatio;
}`;

const FRAG = /* glsl */ `
uniform float uOpacity;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float a = smoothstep(1.0, 0.0, dot(p, p));
  gl_FragColor = vec4(vColor * a * uOpacity, 1.0);
}`;

/** Random star sphere; centre it on the camera every frame. */
export class Starfield {
  readonly points: THREE.Points;
  readonly uniforms = { uOpacity: { value: 1 }, uPixelRatio: { value: 1 } };

  constructor(count: number, radius: number, seed = 12345) {
    let s = seed;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = rnd() * 2 - 1;
      const th = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      pos.set([r * Math.cos(th) * radius, u * radius, r * Math.sin(th) * radius], i * 3);
      const temp = rnd();
      const b = Math.pow(rnd(), 3) * 0.9 + 0.1;
      col.set(
        temp < 0.2 ? [b * 0.75, b * 0.85, b] : temp > 0.85 ? [b, b * 0.85, b * 0.7] : [b, b, b],
        i * 3,
      );
      size[i] = 1 + Math.pow(rnd(), 6) * 2.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.points = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = -1;
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
