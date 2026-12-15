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
    if (this.mode === 'external') {
      this.yaw -= lookX * Math.PI * 1.6;
      this.pitch = clamp(this.pitch + lookY * Math.PI, -0.35, 1.45);
      this.distance = clamp(this.distance * Math.exp(zoom * 2.2), vehicleLength * 0.75, 4000);
    } else {
      this.lookYaw = clamp(this.lookYaw - lookX * Math.PI * 1.2, -1.3, 1.3);
      this.lookPitch = clamp(this.lookPitch + lookY * Math.PI * 0.8, -0.9, 1.2);
    }
  }

  update(dt: number, ctx: CameraContext): void {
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
    const off = this.v2
      .copy(ctx.downrange)
      .multiplyScalar(Math.cos(this.yaw) * cp * this.distance)
      .addScaledVector(north, Math.sin(this.yaw) * cp * this.distance)
      .addScaledVector(ctx.up, Math.sin(this.pitch) * this.distance);
    this.tPos.copy(ctx.target).add(off);
    this.m.lookAt(this.tPos, ctx.target, ctx.up);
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
