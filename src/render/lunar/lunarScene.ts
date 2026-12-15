import * as THREE from 'three';
import { shadowRadius } from '../rendererFactory';
import { renderPrefs } from '../renderPrefs';
import { clamp } from '../../core/math';
import { LANDER, type LanderSim } from '../../lunar/landerSim';
import { fixedDirToInertial, fixedToInertial, sunDirFixed, type SiteFrame } from '../../lunar/moonFrame';
import type { Terrain } from '../../lunar/terrain';
import { MOON_RADIUS } from '../../physics/constants';
import { Vec3 } from '../../physics/vec3';
import { EYE_HEIGHT, type SurfaceSim } from '../../surface/surfaceSim';
import type { ModuleKind } from '../../surface/modules';
import type { FlightScene } from '../scenes/flightScene';
import type { GraphicsProfile } from '../profiles';
import { BaseModels } from './baseModels';
import { LanderModel } from './landerModel';
import { DustSystem, VacuumPlume } from './lunarEffects';
import { arcToLocal, EquipmentModels, FootprintDecals, RockField, SampleMarkers } from './surfaceObjects';
import { TerrainChunks } from './terrainChunks';

export type LunarCamera = 'chase' | 'cockpit';
export type LunarView = 'lander' | 'eva';

export interface GhostState {
  kind: ModuleKind;
  x: number;
  z: number;
  yaw: number;
  valid: boolean;
}

export interface LunarFrame {
  dt: number;
  angle0: number;
  t: number;
  lander: LanderSim | null;
  surface: SurfaceSim | null;
  view: LunarView;
  ghost: GhostState | null;
}

const KM = 1 / 1000;

/**
 * Landing and surface rendering. Near layer in metres around a floating origin at the
 * camera's arc position (see TerrainChunks); far layer (Earth, Moon sphere, Sun, stars)
 * is the flight scene's, aimed with the same camera rotated into the inertial frame.
 * Nothing here feeds back into the simulation.
 */
export class LunarScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly terrainMesh: TerrainChunks;
  private readonly rocks: RockField;
  private readonly lander: LanderModel;
  private readonly plume: VacuumPlume;
  readonly dust: DustSystem;
  private readonly footprints = new FootprintDecals(400);
  private readonly samples = new SampleMarkers();
  private readonly equipment: EquipmentModels;
  private readonly base: BaseModels;
  private readonly sun = new THREE.DirectionalLight(0xfff6ea, 3.4);
  private readonly earthshine = new THREE.HemisphereLight(0x9fb4ff, 0x1a1a1a, 0.06);
  private readonly origin = { x: 0, y: 0, z: 0 };
  private readonly sunRender = new THREE.Vector3(0, 1, 0);
  private camMode: LunarCamera = 'chase';
  private yaw = 0;
  private pitch = 0.35;
  private distance = 38;
  private yawInit = false;
  private time = 0;
  private shake = 0;
  private lastFootprint = 0;
  private prevContact = false;
  private prevEngine = false;
  private aspect = 1;
  // scratch
  private readonly m4 = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly qFar = new THREE.Quaternion();

  constructor(
    private readonly flight: FlightScene,
    private readonly frame: SiteFrame,
    private readonly terrain: Terrain,
    profile: GraphicsProfile,
    aspect: number,
  ) {
    const shadows = profile.shadows;
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 400_000);
    this.terrainMesh = new TerrainChunks(terrain, {
      segments: profile.chunkSegments,
      buildsPerFrame: profile.chunkBuildsPerFrame,
      minSize: profile.id === 'low' ? 64 : 32,
      shadows,
    });
    this.rocks = new RockField(terrain, profile.rockInstances, shadows, profile.viewScale);
    this.lander = new LanderModel(shadows);
    this.plume = new VacuumPlume(profile.volumetric);
    this.lander.group.add(this.plume.mesh);
    this.plume.mesh.position.copy(this.lander.nozzleExit);
    this.dust = new DustSystem(profile.dustParticles);
    this.equipment = new EquipmentModels(shadows);
    this.base = new BaseModels(shadows);
    this.scene.add(this.terrainMesh.group, this.rocks.mesh, this.lander.group, this.dust.points, this.footprints.mesh);
    this.scene.add(this.samples.group, this.equipment.group, this.base.group, this.base.ghost);
    this.scene.add(this.sun, this.sun.target, this.earthshine, this.camera);
    this.sun.castShadow = shadows;
    if (shadows) {
      this.sun.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      this.sun.shadow.radius = shadowRadius(profile.shadowType);
      this.sun.shadow.blurSamples = 12;
      const c = this.sun.shadow.camera;
      const half = profile.shadowMapSize >= 4096 ? 90 : 60;
      c.left = -half;
      c.right = half;
      c.top = half;
      c.bottom = -half;
      c.near = 1;
      c.far = 900;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.05;
    }
  }

  get cameraMode(): LunarCamera {
    return this.camMode;
  }

  toggleCamera(): LunarCamera {
    this.camMode = this.camMode === 'chase' ? 'cockpit' : 'chase';
    return this.camMode;
  }

  resize(widthCss: number, heightCss: number, pixelRatio: number): void {
    this.aspect = widthCss / Math.max(1, heightCss);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.dust.setScale(heightCss * pixelRatio, this.camera.fov);
  }

  /** Chase-camera orbit input (look deltas in radians, zoom factor). */
  applyLook(lookX: number, lookY: number, zoom: number): void {
    this.yaw -= lookX;
    this.pitch = clamp(this.pitch + lookY, -1.4, 1.48);
    if (zoom !== 0) this.distance = clamp(this.distance * Math.exp(zoom), 14, 400);
  }

  /** Dust puff at an arc position (footsteps, landings, digging). */
  puff(x: number, z: number, n: number, strength = 1): void {
    this.dust.puff(x, this.terrain.height(x, z, true), z, n, strength);
  }

  /** Terrain tiles and dust stats (performance overlay / leak check). */
  stats(): { tiles: number; built: number; dust: number } {
    return { tiles: this.terrainMesh.tileCount, built: this.terrainMesh.built, dust: this.dust.count };
  }

  update(f: LunarFrame): void {
    const dt = f.dt;
    this.time += dt;
    const l = f.lander;
    const s = f.surface;

    // ---------- the ship (lander) pose in arc coordinates
    let shipArc = { x: 0, h: 0, z: 0 };
    let bodyToLocal: THREE.Matrix4 | null = null;
    if (l) {
      const a = this.frame.arc(l.r);
      shipArc = { x: a.ax, h: l.r.length() - MOON_RADIUS, z: a.az };
      bodyToLocal = this.bodyMatrix(l);
    } else if (s) {
      // No lander state (should not happen after Phase 3 saves): upright on the ground.
      shipArc = { x: s.ship.x, h: s.terrain.height(s.ship.x, s.ship.z, true) + LANDER.cgHeight, z: s.ship.z };
      this.m4.makeRotationY(Math.PI / 2 - s.ship.yaw);
      bodyToLocal = this.m4.clone();
    }

    // ---------- floating origin & camera
    if (f.view === 'eva' && s) {
      const p = s.player;
      this.origin.x = p.x;
      this.origin.y = p.y + EYE_HEIGHT;
      this.origin.z = p.z;
      this.camera.position.set(0, 0, 0);
      this.camera.rotation.set(p.pitch, -p.yaw, 0, 'YXZ');
      this.camera.near = 0.08;
      this.camera.fov = 70;
    } else {
      this.origin.x = shipArc.x;
      this.origin.y = shipArc.h;
      this.origin.z = shipArc.z;
      this.camera.fov = 60;
      if (l && !this.yawInit) {
        // Start behind the horizontal velocity.
        const tel = l.telemetry();
        this.yaw = tel.horizontalSpeed > 1 ? Math.atan2(-tel.hEast, -tel.hNorth) : 0.6;
        this.yawInit = true;
      }
      if (this.camMode === 'cockpit' && bodyToLocal) {
        // Crew window (+X side), looking out and down.
        const eye = new THREE.Vector3(1.3, 2.6, 0).applyMatrix4(bodyToLocal);
        const fwd = new THREE.Vector3(Math.cos(0.5), -Math.sin(0.5), 0).transformDirection(bodyToLocal);
        const up = new THREE.Vector3(0, 1, 0).transformDirection(bodyToLocal);
        this.camera.position.copy(eye);
        this.camera.up.copy(up);
        this.camera.lookAt(this.v.copy(eye).add(fwd));
        this.camera.near = 0.3;
      } else {
        const cp = Math.cos(this.pitch);
        const ox = Math.sin(this.yaw) * cp * this.distance;
        const oz = -Math.cos(this.yaw) * cp * this.distance;
        let oy = Math.sin(this.pitch) * this.distance + 2;
        // Keep the chase camera above the ground.
        const gx = shipArc.x + ox;
        const gz = shipArc.z - oz;
        const ground = this.terrain.height(gx, gz, true);
        oy = Math.max(oy, ground - shipArc.h + 1.5);
        this.camera.up.set(0, 1, 0);
        this.camera.position.set(ox, oy, oz);
        this.camera.lookAt(0, 2, 0);
        this.camera.near = 0.5;
      }
      // Touchdown / engine shake.
      if (this.shake > 0 && renderPrefs.reducedMotion) this.shake = 0;
      if (this.shake > 0) {
        const k = this.shake * 0.25;
        this.camera.position.x += (Math.random() - 0.5) * k;
        this.camera.position.y += (Math.random() - 0.5) * k;
        this.shake = Math.max(0, this.shake - dt * 1.8);
      }
    }
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();

    // ---------- sun
    const sf = sunDirFixed(f.angle0, f.t);
    const loc = this.localBasis(this.origin.x, this.origin.z);
    this.sunRender.set(sf.dot(loc.E), sf.dot(loc.U), -sf.dot(loc.N)).normalize();
    const focus = f.view === 'eva' ? this.v.set(0, 0, 0) : this.v.set(0, -LANDER.cgHeight, 0);
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.sunRender, 400);
    this.sun.intensity = this.sunRender.y > -0.02 ? 3.4 : 0;

    // ---------- terrain & rocks
    const camArc = {
      x: this.origin.x + this.camera.position.x,
      y: this.origin.y + this.camera.position.y,
      z: this.origin.z - this.camera.position.z,
    };
    const agl = camArc.y - this.terrain.height(camArc.x, camArc.z);
    const showTerrain = agl < 45_000;
    this.terrainMesh.group.visible = showTerrain;
    if (showTerrain) this.terrainMesh.update(camArc, this.origin);
    this.rocks.update(camArc, this.origin, agl);

    // ---------- lander
    const lg = this.lander.group;
    lg.visible = !!bodyToLocal && !(l && l.phase === 'destroyed');
    if (bodyToLocal) {
      lg.matrixAutoUpdate = false;
      this.v.set(0, 0, 0);
      arcToLocal(this.v, shipArc.x, shipArc.h, shipArc.z, this.origin);
      lg.matrix.copy(bodyToLocal).setPosition(this.v);
      lg.matrixWorldNeedsUpdate = true;
      if (l) {
        this.lander.setLegs(l.gear, l.legs);
        this.lander.setEngine(l.level, l.lastTorque, this.time);
      } else {
        this.lander.setLegs(1, [0, 1, 2, 3].map(() => ({ compression: 0.18, contact: true, bottomed: false })));
        this.lander.setEngine(0, { x: 0, y: 0, z: 0 }, this.time);
      }
    }
    // Engine plume and dust blast.
    const level = l ? l.level : 0;
    if (l) {
      const nozzle = l.r.add(l.q.rotate(new Vec3(0, LANDER.nozzleY, 0)));
      const na = this.frame.arc(nozzle);
      const ground = this.terrain.height(na.ax, na.az, true);
      const nh = nozzle.length() - MOON_RADIUS - ground;
      // Distance along the jet to the ground (jet axis is body −Y).
      const down = l.axis().scale(-1).dot(l.up());
      const jet = down > 0.2 ? nh / down : 1e9;
      this.plume.update(level, this.time, jet);
      if (l.phase === 'flight') this.dust.blast(dt, { x: na.ax, z: na.az, h: ground }, nh, level);
      // Contact and engine-stop shakes.
      const contact = l.legs.some((g) => g.contact) || l.phase !== 'flight';
      if (contact && !this.prevContact) {
        this.shake = Math.min(1.5, 0.4 + l.vImpact * 0.3);
        this.dust.puff(shipArc.x, ground, shipArc.z, 60, 2);
      }
      if (this.prevEngine && !l.engineOn) this.shake = Math.max(this.shake, 0.2);
      if (l.level > 0.05 && agl < 200) this.shake = Math.max(this.shake, l.level * 0.15);
      this.prevContact = contact;
      this.prevEngine = l.engineOn;
    } else {
      this.plume.update(0, this.time, 1);
    }
    this.dust.update(dt, this.origin);

    // ---------- surface objects
    if (s) {
      if (s.footprintSerial !== this.lastFootprint) {
        this.lastFootprint = s.footprintSerial;
        this.footprints.update(s.footprints, this.terrain, this.origin);
      } else if (this.footprints.mesh.count > 0) {
        this.footprints.update(s.footprints, this.terrain, this.origin);
      }
      this.samples.update(dt, s.samples, this.terrain, this.origin);
      this.equipment.update(s.placed, this.terrain, this.origin, this.time);
      this.base.update(s.base.modules, this.terrain, this.origin, s.ship, this.time);
      const gh = f.ghost;
      this.base.setGhost(gh ? gh.kind : null, gh?.x ?? 0, gh?.z ?? 0, gh?.yaw ?? 0, gh?.valid ?? false, this.terrain, this.origin);
    } else {
      this.base.setGhost(null, 0, 0, 0, false, this.terrain, this.origin);
    }

    // ---------- far layer, aimed with the same camera
    this.aimFar(f, loc);
  }

  /** Local East/Up/North basis (Moon-fixed) at an arc position. */
  private localBasis(ax: number, az: number): { U: Vec3; E: Vec3; N: Vec3 } {
    const U = this.frame.dir(ax, az);
    let E = new Vec3(0, 0, 1).cross(U);
    E = E.length() > 1e-9 ? E.normalize() : new Vec3(1, 0, 0);
    const N = U.cross(E);
    return { U, E, N };
  }

  /** Body → local render rotation at the lander's own position. */
  private bodyMatrix(l: LanderSim): THREE.Matrix4 {
    const a = this.frame.arc(l.r);
    const b = this.localBasis(a.ax, a.az);
    const col = (v: Vec3) => {
      const d = l.q.rotate(v);
      return new THREE.Vector3(d.dot(b.E), d.dot(b.U), -d.dot(b.N));
    };
    const x = col(new Vec3(1, 0, 0));
    const y = col(new Vec3(0, 1, 0));
    const z = col(new Vec3(0, 0, 1));
    return new THREE.Matrix4().makeBasis(x, y, z);
  }

  private aimFar(f: LunarFrame, loc: { U: Vec3; E: Vec3; N: Vec3 }): void {
    // Render axes → inertial directions.
    const ex = fixedDirToInertial(f.angle0, f.t, loc.E);
    const ey = fixedDirToInertial(f.angle0, f.t, loc.U);
    const ez = fixedDirToInertial(f.angle0, f.t, loc.N.scale(-1));
    this.m4.makeBasis(new THREE.Vector3(ex.x, ex.y, ex.z), new THREE.Vector3(ey.x, ey.y, ey.z), new THREE.Vector3(ez.x, ez.y, ez.z));
    this.qFar.setFromRotationMatrix(this.m4).multiply(this.camera.quaternion);
    // Camera position (Moon-fixed) → inertial (km).
    const c = this.camera.position;
    const p = this.frame
      .point(this.origin.x, this.origin.y, this.origin.z)
      .addScaled(loc.E, c.x)
      .addScaled(loc.U, c.y)
      .addScaled(loc.N, -c.z);
    const pi = fixedToInertial(f.angle0, f.t, p, Vec3.ZERO).r;
    const alt = this.origin.y + c.y;
    this.flight.setMoonCloseness(Math.max(0, Math.min(1, 1 - (alt - 20_000) / 280_000)));
    this.flight.aimFarCamera(this.qFar, this.camera.fov, this.aspect, new THREE.Vector3(pi.x * KM, pi.y * KM, pi.z * KM));
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.flight.renderFar(renderer);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.terrainMesh.dispose();
    this.rocks.dispose();
    this.lander.dispose();
    this.plume.dispose();
    this.dust.dispose();
    this.footprints.dispose();
    this.samples.dispose();
    this.equipment.dispose();
    this.base.dispose();
    this.sun.dispose();
    this.earthshine.dispose();
  }
}
