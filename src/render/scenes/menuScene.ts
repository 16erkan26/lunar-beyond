import * as THREE from 'three';
import { Earth } from '../objects/earth';
import { Moon } from '../objects/moon';
import { Starfield } from '../objects/starfield';
import type { GraphicsProfile } from '../profiles';

/** Atmospheric animated main-menu backdrop: procedural Earth, Moon and stars. */
export class MenuScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly earth: Earth;
  private readonly moon: Moon;
  private readonly stars: Starfield;
  private time = 0;
  private readonly sunDir = new THREE.Vector3(1, 0.25, 0.55).normalize();

  constructor(profile: GraphicsProfile, aspect: number) {
    this.scene.background = new THREE.Color(0x000000);
    this.camera = new THREE.PerspectiveCamera(40, aspect, 0.1, 5000);
    this.earth = new Earth({ radius: 1, segments: profile.sphereSegments, cloudQuality: profile.cloudQuality, atmosphereQuality: profile.atmosphereQuality });
    this.earth.uniforms.uSunDir.value.copy(this.sunDir);
    this.earth.group.rotation.z = 0.41;
    this.moon = new Moon(0.27, Math.max(32, profile.sphereSegments / 2));
    this.moon.uniforms.uSunDir.value.copy(this.sunDir);
    this.moon.mesh.position.set(3.6, 1.9, -6);
    this.stars = new Starfield(profile.starCount, 1500);
    this.scene.add(this.stars.points, this.earth.group, this.moon.mesh);
  }

  resize(aspect: number, pixelRatio: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.stars.uniforms.uPixelRatio.value = pixelRatio;
    // Keep Earth framed on narrow (phone) and wide screens.
    const wide = aspect > 1.6;
    this.earth.group.position.set(wide ? 1.15 : 0.6, -0.45, 0);
  }

  update(dt: number): void {
    this.time += dt;
    this.earth.uniforms.uTime.value = this.time * 8;
    this.earth.uniforms.uCloudAngle.value = this.time * 0.012;
    this.earth.surface.rotation.y += dt * 0.02;
    this.earth.clouds.rotation.y = this.earth.surface.rotation.y;
    this.moon.mesh.rotation.y += dt * 0.01;
    const t = this.time * 0.05;
    this.camera.position.set(Math.sin(t) * 0.35, 0.25 + Math.sin(t * 0.7) * 0.08, 4.2);
    this.camera.lookAt(0.2, -0.1, 0);
  }

  render(renderer: THREE.WebGLRenderer): void {
    renderer.clear();
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.earth.dispose();
    this.moon.dispose();
    this.stars.dispose();
  }
}
