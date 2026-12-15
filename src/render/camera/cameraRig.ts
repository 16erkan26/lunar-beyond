import * as THREE from 'three';
import { renderPrefs } from '../renderPrefs';
import { clamp, smoothstep } from '../../core/math';

export type CameraMode = 'external' | 'cockpit';

export interface CameraContext {
  /** Orbit target (vehicle centre) in scene coordinates. */
  target: THREE.Vector3;
  /** Cockpit eye position in scene coordinates. */
  cockpit: THREE.Vector3;
  /** Vehicle axis (unit). */
  axis: THREE.Vector3;
  /** Local vertical at the vehicle (unit). */
  up: THREE.Vector3;
  /** Downrange direction in the local horizontal plane (unit). */
  downrange: THREE.Vector3;
  vehicleLength: number;
  /** 0..1 vibration intensity. */
  shake: number;
  time: number;
  /** Near the ground the orbit stays above it (no looking up through the pad). */
  nearGround?: boolean;
}

/** Wraps an angle to (-π, π]. */
function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

const FOV = { external: 55, cockpit: 72 };
const TRANSITION_TIME = 0.9;

/**
 * Two camera modes with smooth blended transitions:
 * - external: orbit around the vehicle in the local horizon frame (drag to orbit, pinch/wheel to zoom)
 * - cockpit: first person from the crew cabin, looking ahead along the vehicle (drag to look around)
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'external';
  yaw = 1.2;
  pitch = 0.06;
  distance = 135;
  lookYaw = 0;
  lookPitch = 0;
  /** Smooth "look at" turn of the external orbit (see aim()). */
  private aimFrom: { yaw: number; pitch: number } | null = null;
  private aimTo = { yaw: 0, pitch: 0 };
  private aimT = 1;
  private nearGround = true;
  private blend = 1;
  private readonly fromPos = new THREE.Vector3();
  private readonly fromQuat = new THREE.Quaternion();
  private fromFov = FOV.external;
  private readonly tPos = new THREE.Vector3();
  private readonly tQuat = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(FOV.external, aspect, 0.1, 60_000);
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    this.fromPos.copy(this.camera.position);
    this.fromQuat.copy(this.camera.quaternion);
    this.fromFov = this.camera.fov;
    this.blend = 0;
    this.mode = mode;
    this.lookYaw = 0;
    this.lookPitch = 0;
  }

  toggle(): CameraMode {
    this.setMode(this.mode === 'external' ? 'cockpit' : 'external');
    return this.mode;
  }

  applyInput(lookX: number, lookY: number, zoom: number, vehicleLength: number): void {
    if (lookX !== 0 || lookY !== 0) this.aimFrom = null;
    if (this.mode === 'external') {
      // Free 360° orbit in flight: over the top and underneath the engines. Only on the
      // pad the camera stays above the ground.
      this.yaw = wrap(this.yaw - lookX * Math.PI * 1.6);
      const p = this.pitch + lookY * Math.PI;
      this.pitch = this.nearGround ? clamp(p, -0.35, 1.45) : wrap(p);
      this.distance = clamp(this.distance * Math.exp(zoom * 2.2), vehicleLength * 0.75, 4000);
    } else {
      this.lookYaw = wrap(this.lookYaw - lookX * Math.PI * 1.2);
      this.lookPitch = clamp(this.lookPitch + lookY * Math.PI * 0.8, -1.5, 1.5);
    }
  }

  /**
   * Turns the external camera so it looks along `dir` (unit, scene frame) past the vehicle,
   * e.g. towards the Moon. Smooth over ~1 s.
   */
  aim(dir: THREE.Vector3, ctx: Pick<CameraContext, 'up' | 'downrange'>): void {
    if (this.mode !== 'external') this.setMode('external');
    const north = this.v1.crossVectors(ctx.downrange, ctx.up).normalize();
    // The camera sits opposite to the look direction, a little above it.
    const ox = -dir.dot(ctx.downrange);
    const oy = -dir.dot(north);
    const oz = -dir.dot(ctx.up);
    let pitch = Math.asin(clamp(oz, -1, 1)) + 0.12;
    if (this.nearGround) pitch = clamp(pitch, -0.35, 1.45);
    const yaw = Math.atan2(oy, ox);
    this.aimFrom = { yaw: this.yaw, pitch: this.pitch };
    this.aimTo = { yaw: this.yaw + wrap(yaw - this.yaw), pitch: this.pitch + wrap(pitch - this.pitch) };
    this.aimT = 0;
  }

  update(dt: number, ctx: CameraContext): void {
    this.nearGround = ctx.nearGround ?? false;
    if (this.nearGround && this.mode === 'external' && (this.pitch < -0.35 || this.pitch > 1.45)) {
      this.pitch = clamp(this.pitch, -0.35, 1.45);
    }
    if (this.aimFrom) {
      this.aimT = Math.min(1, this.aimT + dt / 1.1);
      const k = smoothstep(this.aimT);
      this.yaw = this.aimFrom.yaw + (this.aimTo.yaw - this.aimFrom.yaw) * k;
      this.pitch = this.aimFrom.pitch + (this.aimTo.pitch - this.aimFrom.pitch) * k;
      if (this.aimT >= 1) {
        this.aimFrom = null;
        this.yaw = wrap(this.yaw);
        this.pitch = wrap(this.pitch);
      }
    }
    const fov = this.mode === 'external' ? FOV.external : FOV.cockpit;
    if (this.mode === 'external') this.externalPose(ctx);
    else this.cockpitPose(ctx);

    // Vibration.
    if (ctx.shake > 0 && !renderPrefs.reducedMotion) {
      const s = ctx.shake;
      const t = ctx.time * 37;
      const amp = this.mode === 'external' ? Math.min(1.5, this.distance * 0.004) * s : 0.012 * s;
      this.tPos.x += Math.sin(t * 1.3) * amp;
      this.tPos.y += Math.sin(t * 1.7 + 1) * amp;
      this.tPos.z += Math.sin(t * 2.1 + 2) * amp;
    }

    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / TRANSITION_TIME);
      const k = smoothstep(this.blend);
      this.camera.position.lerpVectors(this.fromPos, this.tPos, k);
      this.camera.quaternion.slerpQuaternions(this.fromQuat, this.tQuat, k);
      this.camera.fov = this.fromFov + (fov - this.fromFov) * k;
    } else {
      this.camera.position.copy(this.tPos);
      this.camera.quaternion.copy(this.tQuat);
      this.camera.fov = fov;
    }
    this.camera.near = this.mode === 'cockpit' && this.blend > 0.5 ? 0.08 : 0.3;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  get transitioning(): boolean {
    return this.blend < 1;
  }

  private externalPose(ctx: CameraContext): void {
    // Orbit in the local horizon frame (up, downrange, north).
    const north = this.v1.crossVectors(ctx.downrange, ctx.up).normalize();
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const off = this.v2
      .copy(ctx.downrange)
      .multiplyScalar(Math.cos(this.yaw) * cp * this.distance)
      .addScaledVector(north, Math.sin(this.yaw) * cp * this.distance)
      .addScaledVector(ctx.up, sp * this.distance);
    this.tPos.copy(ctx.target).add(off);
    // Camera "up" = direction of increasing pitch: never parallel to the view, so the orbit
    // passes smoothly over the poles (the picture turns over like a free orbit camera).
    const camUp = this.v3
      .copy(ctx.downrange)
      .multiplyScalar(-Math.cos(this.yaw) * sp)
      .addScaledVector(north, -Math.sin(this.yaw) * sp)
      .addScaledVector(ctx.up, cp);
    this.m.lookAt(this.tPos, ctx.target, camUp);
    this.tQuat.setFromRotationMatrix(this.m);
  }

  private cockpitPose(ctx: CameraContext): void {
    // Stabilised view out of the forward window: looks downrange, slightly above the local
    // horizon, so the horizon and Earth's curvature stay in view during the whole ascent.
    const elev = 0.2 + this.lookPitch;
    const forward = this.v2
      .copy(ctx.downrange)
      .multiplyScalar(Math.cos(elev))
      .addScaledVector(ctx.up, Math.sin(elev))
      .applyAxisAngle(ctx.up, this.lookYaw)
      .normalize();
    this.tPos.copy(ctx.cockpit);
    this.v3.copy(this.tPos).add(forward);
    this.m.lookAt(this.tPos, this.v3, ctx.up);
    this.tQuat.setFromRotationMatrix(this.m);
  }
}
