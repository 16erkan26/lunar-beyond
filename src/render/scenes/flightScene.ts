import * as THREE from 'three';
import { shadowRadius } from '../rendererFactory';
import { clamp, smoothstep } from '../../core/math';
import type { Simulation, Telemetry } from '../../mission/simulation';
import { sampleAtmosphere } from '../../physics/atmosphere';
import { EARTH_RADIUS, MOON_RADIUS } from '../../physics/constants';
import { PAD_POSITION } from '../../rocket/vehicle';
import { CameraRig, type CameraMode } from '../camera/cameraRig';
import { Cockpit } from '../objects/cockpit';
import { Earth } from '../objects/earth';
import { Ground } from '../objects/ground';
import { LaunchPad } from '../objects/launchPad';
import { Moon } from '../objects/moon';
import { RocketModel, type StageVisual } from '../objects/rocketModel';
import { Sky } from '../objects/sky';
import { DeepSpace } from '../objects/deepSpace';
import { Satellites } from '../objects/satellites';
import { Starfield } from '../objects/starfield';
import { LensFlare, SunGlow, sunVisibility } from '../objects/sunGlow';
import { LaunchTower } from '../objects/tower';
import { DelugeEffect } from '../particles/delugeEffect';
import { ExhaustEffect } from '../particles/exhaustEffect';
import type { GraphicsProfile } from '../profiles';

/** Sun direction in the Earth-centred frame (fixed; same as the systems model's SUN_DIR). */
export const SUN_DIRECTION = new THREE.Vector3(0.5, 0.72, 0.62).normalize();
/** Cloud drift relative to the ground (rad per simulated second, exaggerated for visibility). */
const CLOUD_DRIFT = 2.5e-5;
const SUN_SPRITE_DISTANCE = 1_500_000;

const KM = 1 / 1000;
const HAZE = new THREE.Color(0.62, 0.74, 0.9);

/**
 * In-flight rendering. Two layers:
 * - far layer (km units): sky, stars, Earth, Moon — rendered first;
 * - near layer (m units, floating origin on the vehicle): pad, tower, rocket, particles.
 * Everything is derived from the simulation each frame; nothing here affects the simulation.
 */
export class FlightScene {
  readonly near = new THREE.Scene();
  readonly far = new THREE.Scene();
  /** Pad frame container. Moved each frame so the vehicle sits near the origin. */
  readonly world = new THREE.Group();
  readonly rig: CameraRig;
  readonly farCamera: THREE.PerspectiveCamera;
  private rocket: RocketModel;
  private readonly debrisVisuals = new Map<number, StageVisual>();
  private readonly pad: LaunchPad;
  private readonly tower: LaunchTower;
  private readonly ground: Ground;
  private readonly exhaust: ExhaustEffect;
  private readonly deluge: DelugeEffect;
  private readonly cockpit = new Cockpit();
  private readonly sky = new Sky(1000);
  private readonly earth: Earth;
  private readonly moon: Moon;
  private readonly stars: Starfield;
  private readonly deepSpace = new DeepSpace(90_000);
  private readonly satellites: Satellites;
  private readonly sunGlow = new SunGlow();
  private readonly flare: LensFlare | null;
  private sunVis = 1;
  private skyDensity = 1;
  private readonly sunLightBase = 3.2;
  private readonly sun = new THREE.DirectionalLight(0xfff2e0, 3.2);
  private readonly hemi = new THREE.HemisphereLight(0xbcd4ff, 0x5a5040, 0.9);
  private readonly fog = new THREE.FogExp2(HAZE.getHex(), 3e-5);
  private destroyedHandled = false;
  private time = 0;

  // scratch
  private readonly rI = new THREE.Vector3();
  private readonly vehLocal = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly downrange = new THREE.Vector3();
  private readonly anchor = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly nozzleWorld: THREE.Vector3[] = [];

  constructor(
    sim: Simulation,
    profile: GraphicsProfile,
    aspect: number,
  ) {
    const shadows = profile.shadows;
    this.rig = new CameraRig(aspect);
    this.farCamera = new THREE.PerspectiveCamera(55, aspect, 0.5, 2_000_000);

    // ---------- far layer
    this.earth = new Earth({
      radius: EARTH_RADIUS * KM,
      segments: profile.sphereSegments,
      detail: profile.surfaceDetail,
      cloudQuality: profile.cloudQuality,
      atmosphereQuality: profile.atmosphereQuality,
    });
    this.earth.group.rotation.x = Math.PI / 2; // poles on ±Z so the pad (+Y) sits on the equator
    this.earth.uniforms.uSunDir.value.copy(SUN_DIRECTION);
    this.moon = new Moon(MOON_RADIUS * KM, Math.max(32, profile.sphereSegments / 2), profile.surfaceDetail);
    this.moon.uniforms.uSunDir.value.copy(SUN_DIRECTION);
    this.placeMoon(sim);
    this.stars = new Starfield(profile.starCount, 100_000);
    this.sky.uniforms.uSunDir.value.copy(SUN_DIRECTION);
    this.satellites = new Satellites(profile.satelliteCount, profile.satelliteMeshes);
    this.flare = profile.lensFlare ? new LensFlare() : null;
    this.far.add(this.deepSpace.mesh, this.sky.mesh, this.stars.points, this.earth.group, this.moon.mesh);
    this.far.add(this.satellites.points, this.sunGlow.group);

    // ---------- near layer
    this.near.fog = this.fog;
    this.near.add(this.world, this.sun, this.sun.target, this.hemi, this.rig.camera);
    this.rig.camera.add(this.cockpit.group);
    this.cockpit.group.visible = false;
    this.sun.castShadow = shadows;
    if (shadows) {
      this.sun.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      this.sun.shadow.radius = shadowRadius(profile.shadowType);
      this.sun.shadow.blurSamples = 12;
      const c = this.sun.shadow.camera;
      // Larger maps cover more ground at a similar texel density.
      const half = profile.shadowMapSize >= 4096 ? 110 : 75;
      c.left = -half;
      c.right = half;
      c.top = half;
      c.bottom = -half;
      c.near = 1;
      c.far = 700;
      this.sun.shadow.bias = -0.0005;
      this.sun.shadow.normalBias = 0.04;
    }

    this.ground = new Ground(40_000, shadows);
    this.pad = new LaunchPad(shadows);
    this.rocket = new RocketModel(
      sim.def,
      sim.vehicle.stages.map((s) => s.index),
      shadows,
    );
    const crewArmY = this.rocket.cabinHeight() - 1.5;
    this.tower = new LaunchTower(shadows, crewArmY, crewArmY * 0.62);
    this.exhaust = new ExhaustEffect(profile.particleBudget, profile.plumeCones, profile.exhaustLight, profile.volumetric);
    this.deluge = new DelugeEffect(profile.particleBudget);
    this.world.add(this.ground.mesh, this.pad.group, this.tower.group, this.rocket.group);
    this.world.add(this.exhaust.group, this.deluge.group);
    this.near.add(this.satellites.meshes);

    for (const d of sim.debris) {
      const v = this.rocket.buildStage(d.stageIndex, d.def);
      this.debrisVisuals.set(d.id, v);
      this.world.add(v.group);
    }
    for (let i = 0; i < 5; i++) this.nozzleWorld.push(new THREE.Vector3());
  }

  get cameraMode(): CameraMode {
    return this.rig.mode;
  }

  toggleCamera(): CameraMode {
    return this.rig.toggle();
  }

  setCameraMode(mode: CameraMode): void {
    this.rig.setMode(mode);
  }

  resize(widthCss: number, heightCss: number, pixelRatio: number): void {
    const aspect = widthCss / Math.max(1, heightCss);
    this.rig.camera.aspect = aspect;
    this.rig.camera.updateProjectionMatrix();
    this.farCamera.aspect = aspect;
    this.farCamera.updateProjectionMatrix();
    this.cockpit.layout(aspect, 72);
    const hPx = heightCss * pixelRatio;
    this.exhaust.setScale(hPx, 55);
    this.deluge.setScale(hPx, 55);
    this.stars.uniforms.uPixelRatio.value = pixelRatio;
    this.satellites.uniforms.uPixelRatio.value = pixelRatio;
    this.aspect = aspect;
  }

  private aspect = 1;

  private placeMoon(sim: Simulation): void {
    const m = sim.moonPosition();
    this.moon.mesh.position.set(m.x * KM, m.y * KM, m.z * KM);
    this.moon.uniforms.uEarthDir.value.copy(this.moon.mesh.position).negate().normalize();
    // Tidally locked: the same face looks at the Earth.
    this.moon.mesh.rotation.set(0, 0, Math.atan2(-m.x, m.y));
  }

  applyCameraInput(lookX: number, lookY: number, zoom: number): void {
    this.rig.applyInput(lookX, lookY, zoom, this.rocket.length());
  }

  /** Reconciles visuals with the simulation's discrete state (stage separation, debris impacts). */
  private syncStructure(sim: Simulation): void {
    while (this.rocket.stages.length > sim.vehicle.stages.length) {
      const detached = this.rocket.detachBottom();
      if (!detached) break;
      const debris = sim.debris.find((d) => d.stageIndex === detached.index);
      if (debris) {
        this.debrisVisuals.set(debris.id, detached);
        this.world.add(detached.group);
      } else {
        detached.group.traverse((o) => {
          if (o instanceof THREE.Mesh) o.geometry.dispose();
        });
      }
    }
    for (const [id, v] of this.debrisVisuals) {
      if (!sim.debris.some((d) => d.id === id)) {
        this.world.remove(v.group);
        this.debrisVisuals.delete(id);
      }
    }
  }

  update(dt: number, alpha: number, sim: Simulation, tel: Telemetry): void {
    this.time += dt;
    this.syncStructure(sim);
    const veh = sim.vehicle;

    // Interpolated vehicle state (Earth-centred → pad frame is a pure translation).
    const p = veh.prevR.lerp(veh.r, alpha);
    this.rI.set(p.x, p.y, p.z);
    this.vehLocal.set(p.x - PAD_POSITION.x, p.y - PAD_POSITION.y, p.z - PAD_POSITION.z);
    const a = veh.axis();
    this.axis.set(a.x, a.y, a.z);
    this.up.copy(this.rI).normalize();
    this.downrange.set(this.up.y, -this.up.x, 0).normalize();
    const altitude = this.rI.length() - EARTH_RADIUS;
    const atm = sampleAtmosphere(altitude);

    // Rocket placement.
    this.rocket.group.position.copy(this.vehLocal);
    this.rocket.group.rotation.set(0, 0, -veh.attitude);
    this.rocket.group.visible = !veh.destroyed;
    this.rocket.group.updateMatrix();

    // Floating origin at the vehicle centre.
    const half = this.rocket.length() / 2;
    this.anchor.copy(this.vehLocal).addScaledVector(this.axis, half);
    this.world.position.copy(this.anchor).negate();

    // Debris.
    for (const d of sim.debris) {
      const v = this.debrisVisuals.get(d.id);
      if (!v) continue;
      const dp = d.prevR.lerp(d.r, alpha);
      v.group.position.set(dp.x - PAD_POSITION.x, dp.y - PAD_POSITION.y, dp.z - PAD_POSITION.z);
      v.group.rotation.set(0, 0, -d.attitude);
      v.group.visible = v.group.position.distanceTo(this.anchor) < 150_000;
    }

    // Tower arms.
    const released = sim.phase === 'released' || sim.phase === 'flight' || sim.phase === 'destroyed';
    this.tower.update(dt, sim.armRetraction, released);

    // Engine exhaust from the active stage.
    const active = veh.active;
    const sv = this.rocket.stages[0];
    let level = 0;
    if (active && sv && sv.index === active.index && !veh.destroyed) {
      level = active.engine.level;
      sv.group.updateMatrix();
      const nozzles = this.nozzleWorld.slice(0, sv.nozzles.length);
      sv.nozzles.forEach((n, i) => {
        nozzles[i]!.copy(n).applyMatrix4(sv.group.matrix).applyMatrix4(this.rocket.group.matrix);
      });
      this.rocket.setNozzleTemperature(sv, active.engine.temperature);
      this.exhaust.update({
        dt,
        time: this.time,
        nozzles,
        nozzleRadius: sv.def.engine.nozzleRadius,
        dir: this.tmp.copy(this.axis).negate(),
        velocity: new THREE.Vector3(veh.v.x, veh.v.y, veh.v.z),
        level,
        pressureRatio: atm.pressureRatio,
      });
    } else {
      this.exhaust.update({
        dt,
        time: this.time,
        nozzles: [],
        nozzleRadius: 1,
        dir: this.tmp.copy(this.axis).negate(),
        velocity: new THREE.Vector3(),
        level: 0,
        pressureRatio: atm.pressureRatio,
      });
    }
    if (veh.destroyed && !this.destroyedHandled) {
      this.destroyedHandled = true;
      this.exhaust.burst(this.vehLocal);
    }

    // Deluge water and steam (steam responds to thrust and to how close the exhaust is to the pad).
    const reach = clamp(1 - altitude / 120, 0, 1);
    this.deluge.update({ dt, flow: sim.deluge.flow, steam: sim.deluge.steamRate(level, reach), dust: level * reach });

    // Atmosphere-dependent lighting, fog and ground fade.
    const density = Sky.skyBrightness(altitude);
    this.fog.density = 3e-5 * density;
    this.fog.color.copy(HAZE);
    this.hemi.intensity = 0.25 + 0.75 * density;
    this.ground.setOpacity(1 - smoothstep((altitude - 12_000) / 20_000));
    // Far from the pad the near-layer pad frame is irrelevant (and huge coordinates).
    const padVisible = altitude < 60_000 && this.anchor.length() < 200_000;
    this.ground.mesh.visible = padVisible;
    this.pad.group.visible = padVisible;
    this.tower.group.visible = padVisible;
    this.skyDensity = density;

    // Sun light & shadow box: around the pad while near it, else around the vehicle.
    const shadowCentre = altitude < 600 ? this.tmp.set(0, 30, 0).add(this.world.position) : this.tmp.set(0, 0, 0);
    this.sun.target.position.copy(shadowCentre);
    this.sun.position.copy(shadowCentre).addScaledVector(SUN_DIRECTION, 300);
    this.sun.intensity = this.sunLightBase * Math.max(0.02, this.sunVis);

    // Camera.
    const cockpitPos = new THREE.Vector3(0, this.rocket.cabinHeight(), 0)
      .applyMatrix4(this.rocket.group.matrix)
      .sub(this.anchor);
    const q = tel.dynamicPressure;
    const nearGround = altitude < 3000 ? 1 : 0.35;
    const shake = veh.destroyed ? 0 : clamp(level * nearGround * (veh.onGround ? 0.7 : 1) + Math.min(1, q / 35_000) * 0.6, 0, 1);
    this.rig.update(dt, {
      target: this.axis.clone().multiplyScalar(-this.rocket.length() * 0.22),
      cockpit: cockpitPos,
      axis: this.axis,
      up: this.up,
      downrange: this.downrange,
      vehicleLength: this.rocket.length(),
      shake,
      time: this.time,
      nearGround: altitude < 400,
    });
    const inCockpit = this.rig.mode === 'cockpit' && !this.rig.transitioning;
    this.cockpit.group.visible = inCockpit && !veh.destroyed;
    if (this.cockpit.group.visible) {
      this.cockpit.update({
        warning: tel.activeStageEmpty || tel.engineTemp > 940 || tel.engineStatus === 'failed',
        engineRunning: tel.engineStatus === 'running',
        throttle: tel.throttle,
        time: this.time,
      });
    }

    // Far layer camera follows the near camera (km units).
    const cam = this.rig.camera;
    this.farCamera.quaternion.copy(cam.quaternion);
    this.farCamera.fov = cam.fov;
    this.farCamera.position.set(
      (this.anchor.x + PAD_POSITION.x + cam.position.x) * KM,
      (this.anchor.y + PAD_POSITION.y + cam.position.y) * KM,
      (this.anchor.z + PAD_POSITION.z + cam.position.z) * KM,
    );
    this.farCamera.updateProjectionMatrix();
    this.farCamera.updateMatrixWorld();
    this.sky.mesh.position.copy(this.farCamera.position);
    this.sky.uniforms.uAltitude.value = altitude;
    this.sky.uniforms.uUp.value.copy(this.up);
    this.stars.points.position.copy(this.farCamera.position);
    this.deepSpace.mesh.position.copy(this.farCamera.position);
    this.earth.uniforms.uTime.value = this.time;
    this.earth.uniforms.uHaze.value = density;
    this.earth.uniforms.uHazeColor.value.copy(HAZE);
    this.earth.uniforms.uHazeDistance.value = 60;
    // The glow shell (radius ≈ +159 km) is only drawn once the camera is outside it.
    this.earth.setAtmosphereOpacity(smoothstep((altitude - 165_000) / 200_000));
    this.earth.uniforms.uCloudAngle.value = sim.clock * CLOUD_DRIFT;
    this.earth.setCloudOpacity(smoothstep((altitude - 15_000) / 25_000));

    this.placeMoon(sim);
    this.nearOrigin.set(this.anchor.x + PAD_POSITION.x, this.anchor.y + PAD_POSITION.y, this.anchor.z + PAD_POSITION.z);
    this.satellites.update(sim.clock, this.farCamera.position, this.nearOrigin);
    this.updateFarCommon();
  }

  /**
   * Advances only the far layer's bodies (Moon position, Earth clouds) — used while the
   * lunar scene renders the near layer and only borrows this far layer.
   */
  updateFarBodies(dt: number, sim: Simulation): void {
    this.time += dt;
    this.earth.uniforms.uTime.value = this.time;
    this.earth.uniforms.uCloudAngle.value = sim.clock * CLOUD_DRIFT;
    this.earth.setAtmosphereOpacity(1);
    this.earth.setCloudOpacity(1);
    this.earth.uniforms.uHaze.value = 0;
    this.skyDensity = 0;
    this.sky.mesh.visible = false;
    this.placeMoon(sim);
  }

  /** Turns the external camera to look past the vehicle towards the Moon or the Earth. */
  aimCamera(target: 'moon' | 'earth'): void {
    const goal = target === 'moon' ? this.tmp2.copy(this.moon.mesh.position).multiplyScalar(1000) : this.tmp2.set(0, 0, 0);
    const dir = goal.sub(this.rI).normalize();
    this.rig.aim(dir, { up: this.up, downrange: this.downrange });
  }

  /**
   * Where a far body appears on screen: normalised device coordinates (−1..1, y up) of
   * its centre and whether it is in front of the camera and inside the view. For bodies
   * behind the camera the direction is still meaningful (for an edge arrow).
   */
  bodyScreen(target: 'moon' | 'earth'): { x: number; y: number; inView: boolean; behind: boolean } {
    const cam = this.farCamera;
    const p = target === 'moon' ? this.moon.mesh.position : this.earthCentre;
    this.invQ.copy(cam.quaternion).invert();
    const rel = this.tmp2.copy(p).sub(cam.position).applyQuaternion(this.invQ);
    const th = Math.tan((cam.fov * Math.PI) / 360);
    const behind = rel.z >= 0;
    const depth = Math.max(1e-6, Math.abs(rel.z));
    const x = rel.x / depth / (th * cam.aspect);
    const y = rel.y / depth / th;
    return { x, y, inView: !behind && Math.abs(x) <= 1 && Math.abs(y) <= 1, behind };
  }

  private readonly tmp2 = new THREE.Vector3();
  private readonly invQ = new THREE.Quaternion();

  /** 0..1: how close the camera is to the lunar surface (far-layer Moon detail). */
  setMoonCloseness(k: number): void {
    this.moon.uniforms.uClose.value = k;
  }

  private readonly nearOrigin = new THREE.Vector3();
  private readonly earthCentre = new THREE.Vector3();

  /** Sun visibility, sun sprites, far near-plane: depends only on the far camera. */
  private updateFarCommon(): void {
    const cam = this.farCamera.position;
    const earthR = EARTH_RADIUS * KM;
    const moonR = MOON_RADIUS * KM;
    this.sunVis = sunVisibility(cam, SUN_DIRECTION, [
      { centre: this.earthCentre, radius: earthR + 20 },
      { centre: this.moon.mesh.position, radius: moonR },
    ]);
    this.sunGlow.update(cam, SUN_DIRECTION, SUN_SPRITE_DISTANCE, this.sunVis, this.skyDensity);
    // Adaptive near plane: as far as possible for depth precision, never clipping a body.
    const dEarth = cam.length() - earthR;
    const dMoon = cam.distanceTo(this.moon.mesh.position) - moonR;
    const near = Math.min(5000, Math.max(0.5, Math.min(dEarth, dMoon) * 0.3));
    if (Math.abs(near - this.farCamera.near) > this.farCamera.near * 0.05) {
      this.farCamera.near = near;
      this.farCamera.updateProjectionMatrix();
    }
    this.stars.uniforms.uOpacity.value = clamp(1 - this.skyDensity * 1.6, 0, 1);
    this.deepSpace.uniforms.uOpacity.value = clamp(1 - this.skyDensity * 2.5, 0, 1);
  }

  /**
   * Points the far layer from inside the ship: `orientation` maps camera space to the
   * inertial frame, the eye sits at the vehicle. Used by the interior view's windows.
   */
  aimFarCamera(orientation: THREE.Quaternion, fov: number, aspect: number, vehicleKm: THREE.Vector3): void {
    this.farCamera.quaternion.copy(orientation);
    this.farCamera.position.copy(vehicleKm);
    this.farCamera.fov = fov;
    this.farCamera.aspect = aspect;
    this.farCamera.updateProjectionMatrix();
    this.farCamera.updateMatrixWorld();
    this.sky.mesh.position.copy(vehicleKm);
    this.stars.points.position.copy(vehicleKm);
    this.updateFarCommon();
  }

  /** Renders only the far layer (Earth, Moon, Sun, stars, satellite points). */
  renderFar(renderer: THREE.WebGLRenderer): void {
    renderer.clear();
    renderer.render(this.far, this.farCamera);
  }

  render(renderer: THREE.WebGLRenderer): void {
    renderer.clear();
    renderer.render(this.far, this.farCamera);
    renderer.clearDepth();
    renderer.render(this.near, this.rig.camera);
    if (this.flare && !(this.rig.mode === 'cockpit' && this.cockpit.group.visible)) {
      const sunWorld = this.tmp.copy(this.farCamera.position).addScaledVector(SUN_DIRECTION, SUN_SPRITE_DISTANCE);
      if (this.flare.update(sunWorld, this.farCamera, this.aspect, this.sunVis * (1 - this.skyDensity * 0.7))) {
        renderer.clearDepth();
        renderer.render(this.flare.scene, this.flare.camera);
      }
    }
  }

  dispose(): void {
    this.rocket.dispose();
    for (const v of this.debrisVisuals.values()) {
      v.group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    this.pad.dispose();
    this.tower.dispose();
    this.ground.dispose();
    this.exhaust.dispose();
    this.deluge.dispose();
    this.cockpit.dispose();
    this.sky.dispose();
    this.earth.dispose();
    this.moon.dispose();
    this.stars.dispose();
    this.deepSpace.dispose();
    this.satellites.dispose();
    this.sunGlow.dispose();
    this.flare?.dispose();
    this.sun.dispose();
    this.hemi.dispose();
  }
}

