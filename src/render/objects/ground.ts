import * as THREE from 'three';
import { NOISE_GLSL } from '../shaders/noise';
import { PAD } from './padLayout';

/**
 * Large procedural ground disc around the launch site (grass, scrub, beach, ocean,
 * gravel apron, crawlerway road, scorch marks). Uses a standard material so it gets
 * lighting, shadows and fog; only the albedo is procedural.
 */
export class Ground {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshStandardMaterial;

  constructor(radius: number, shadows: boolean) {
    const geo = new THREE.CircleGeometry(radius, 96);
    geo.rotateX(-Math.PI / 2);
    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
    this.material.transparent = true;
    this.material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = transformed.xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec2 vGround;\n${NOISE_GLSL}`)
        .replace(
          '#include <color_fragment>',
          /* glsl */ `#include <color_fragment>
{
  vec2 p = vGround;
  float n = fbm3(vec3(p * 0.004, 0.0));
  float n2 = vnoise(vec3(p * 0.12, 1.0));
  vec3 grass = mix(vec3(0.17, 0.22, 0.09), vec3(0.32, 0.31, 0.16), n) * (0.85 + 0.3 * n2);
  vec3 sand = vec3(0.62, 0.56, 0.42) * (0.9 + 0.2 * n2);
  float coast = -2600.0 + 1400.0 * (fbm3(vec3(p.y * 0.0004, 2.0, 0.0)) - 0.5);
  float beach = smoothstep(coast - 30.0, coast + 60.0, p.x);
  vec3 water = mix(vec3(0.02, 0.09, 0.16), vec3(0.04, 0.15, 0.22), n2);
  vec3 c = mix(water, mix(sand, grass, smoothstep(coast + 60.0, coast + 260.0, p.x)), beach);
  float apron = 1.0 - smoothstep(55.0, 72.0, max(abs(p.x), abs(p.y)));
  c = mix(c, vec3(0.50, 0.49, 0.46) * (0.85 + 0.3 * n2), apron);
  float road = (1.0 - smoothstep(6.0, 7.0, abs(p.y))) * step(30.0, p.x) * step(p.x, 4000.0);
  c = mix(c, vec3(0.56, 0.54, 0.50) * (0.9 + 0.2 * n2), road);
  float scorch = exp(-length((p - vec2(0.0, 48.0)) * vec2(0.07, 0.035)));
  c *= 1.0 - 0.55 * scorch;
  diffuseColor.rgb = c;
}`,
        );
    };
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = PAD.groundY;
    this.mesh.receiveShadow = shadows;
    this.mesh.renderOrder = -1;
  }

  /** Fades the near ground out at altitude, where the far-layer Earth takes over. */
  setOpacity(o: number): void {
    this.material.opacity = o;
    this.mesh.visible = o > 0.01;
    this.material.depthWrite = o > 0.99;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
