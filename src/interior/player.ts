import { capsuleBox, type ColliderSet } from './collision';
import { SHAFT, type Box, type V3 } from './layout';

export type MoveMode = 'walk' | 'ladder' | 'float' | 'seated';

export interface MoveInput {
  /** Strafe −1..1 (right positive). */
  x: number;
  /** Forward −1..1. */
  y: number;
  /** Up/down −1..1 (float and ladder). */
  up: number;
}

export const PLAYER = {
  radius: 0.28,
  height: 1.75,
  eye: 1.62,
  /** Eye height when crouching (walk mode, "down" held). */
  crouchEye: 1.05,
  crouchSpeedFactor: 0.45,
  /** Take-off speed of a jump while walking under apparent gravity (m/s). */
  jumpSpeed: 2.0,
  mass: 80,
  walkSpeed: 2.2,
  walkAccel: 14,
  ladderSpeed: 1.3,
  /** Push-off speed from a wall or handhold in microgravity (m/s). */
  pushSpeed: 1.5,
  /** Tiny self-propulsion when floating free (gameplay concession, m/s²). */
  swimAccel: 0.25,
  floatDrag: 0.08,
  /** Apparent gravity above which the crew walks (m/s²). */
  walkThreshold: 0.6,
  stepLength: 0.65,
};

export function forwardVector(yaw: number, pitch: number): V3 {
  const c = Math.cos(pitch);
  return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c];
}

export function rightVector(yaw: number): V3 {
  return [Math.cos(yaw), 0, -Math.sin(yaw)];
}

export interface PlayerStepResult {
  footstep: boolean;
  /** Highest impact speed against a surface this step. */
  impact: number;
}

/**
 * First-person character. Walks on the deck floors when the ship accelerates (thrust or
 * the launch pad's support force), climbs the shaft ladder, and floats in free fall,
 * moving by pushing off surfaces and handholds.
 */
export class Player {
  p: V3;
  v: V3 = [0, 0, 0];
  yaw = 0;
  pitch = 0;
  mode: MoveMode = 'walk';
  /** Handhold being held (float mode). */
  grab: string | null = null;
  grabPos: V3 | null = null;
  grounded = false;
  /** Seconds since the last contact with a surface (float push-off window). */
  sinceContact = 99;
  private stepAcc = 0;
  /** 0 = standing, 1 = fully crouched (eases between). */
  crouch = 0;
  private jumpArmed = true;

  constructor(p: V3) {
    this.p = [...p];
  }

  eye(): V3 {
    return [this.p[0], this.p[1] + PLAYER.eye - this.crouch * (PLAYER.eye - PLAYER.crouchEye), this.p[2]];
  }

  centre(): V3 {
    return [this.p[0], this.p[1] + PLAYER.height / 2, this.p[2]];
  }

  inShaft(): boolean {
    const x = this.p[0];
    const z = this.p[2];
    return x > SHAFT.x0 && x < SHAFT.x1 - 0.05 && z > SHAFT.z0 && z < SHAFT.z1;
  }

  look(dYaw: number, dPitch: number): void {
    this.yaw += dYaw;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + dPitch));
  }

  release(): void {
    this.grab = null;
    this.grabPos = null;
  }

  step(dt: number, input: MoveInput, g: V3, colliders: ColliderSet, dynamic: Box[]): PlayerStepResult {
    const res: PlayerStepResult = { footstep: false, impact: 0 };
    if (this.mode === 'seated') {
      this.v = [0, 0, 0];
      return res;
    }
    const gDown = -g[1];
    const heavy = gDown > PLAYER.walkThreshold;
    if (heavy) {
      this.release();
      this.mode = this.inShaft() ? 'ladder' : 'walk';
    } else {
      this.mode = 'float';
    }

    const fwd = forwardVector(this.yaw, this.pitch);
    const right = rightVector(this.yaw);
    const flatF: V3 = [-Math.sin(this.yaw), 0, -Math.cos(this.yaw)];

    // Crouch (walk mode, down held) and jump (rising edge of up while on the floor).
    const wantCrouch = this.mode === 'walk' && input.up < -0.5;
    this.crouch += ((wantCrouch ? 1 : 0) - this.crouch) * Math.min(1, dt * 10);
    if (input.up < 0.3) this.jumpArmed = true;
    if (this.mode === 'walk' || this.mode === 'ladder') {
      const speed =
        this.mode === 'ladder' ? PLAYER.ladderSpeed : PLAYER.walkSpeed * (1 - (1 - PLAYER.crouchSpeedFactor) * this.crouch);
      if (this.mode === 'walk' && this.grounded && input.up > 0.5 && this.jumpArmed && this.crouch < 0.3) {
        this.v[1] = PLAYER.jumpSpeed;
        this.jumpArmed = false;
      }
      const tx = (flatF[0] * input.y + right[0] * input.x) * speed;
      const tz = (flatF[2] * input.y + right[2] * input.x) * speed;
      const a = PLAYER.walkAccel * dt;
      this.v[0] += Math.max(-a, Math.min(a, tx - this.v[0]));
      this.v[2] += Math.max(-a, Math.min(a, tz - this.v[2]));
      if (this.mode === 'ladder') {
        const ty = input.up * PLAYER.ladderSpeed;
        this.v[1] += Math.max(-a, Math.min(a, ty - this.v[1]));
      } else {
        this.v[1] += g[1] * dt;
      }
      // Horizontal components of the apparent gravity (e.g. drag at an angle) push gently.
      this.v[0] += g[0] * dt * 0.2;
      this.v[2] += g[2] * dt * 0.2;
    } else {
      const want = Math.hypot(input.x, input.y, input.up) > 0.2;
      const dir: V3 = [
        fwd[0] * input.y + right[0] * input.x,
        fwd[1] * input.y + input.up,
        fwd[2] * input.y + right[2] * input.x,
      ];
      const dl = Math.hypot(dir[0], dir[1], dir[2]);
      if (dl > 1e-6) for (let i = 0; i < 3; i++) dir[i] = dir[i]! / dl;
      if (this.grab && this.grabPos) {
        // Holding a handhold: the arm absorbs the motion.
        const k = Math.min(1, 8 * dt);
        for (let i = 0; i < 3; i++) this.v[i] = this.v[i]! * (1 - k);
        if (want) {
          for (let i = 0; i < 3; i++) this.v[i] = dir[i]! * PLAYER.pushSpeed;
          this.release();
        }
      } else if (want && this.sinceContact < 0.25) {
        // Push off the surface we are touching.
        const along = this.v[0] * dir[0] + this.v[1] * dir[1] + this.v[2] * dir[2];
        if (along < PLAYER.pushSpeed) {
          const add = PLAYER.pushSpeed - along;
          for (let i = 0; i < 3; i++) this.v[i] = this.v[i]! + dir[i]! * add;
        }
        this.sinceContact = 99;
      } else if (want) {
        for (let i = 0; i < 3; i++) this.v[i] = this.v[i]! + dir[i]! * PLAYER.swimAccel * dt;
      }
      const k = Math.exp(-PLAYER.floatDrag * dt);
      for (let i = 0; i < 3; i++) this.v[i] = (this.v[i]! + g[i]! * dt) * k;
    }

    const before: V3 = [this.p[0], this.p[1], this.p[2]];
    for (let i = 0; i < 3; i++) this.p[i] = this.p[i]! + this.v[i]! * dt;
    this.grounded = false;
    this.sinceContact += dt;
    const r = PLAYER.radius;
    for (let iter = 0; iter < 3; iter++) {
      const y0 = this.p[1] + r;
      const y1 = this.p[1] + PLAYER.height - r;
      let any = false;
      for (const list of [colliders.query(y0 - r, y1 + r), dynamic]) {
        for (const b of list) {
          const c = capsuleBox(this.p[0], this.p[2], y0, y1, r, b);
          if (!c) continue;
          any = true;
          for (let i = 0; i < 3; i++) this.p[i] = this.p[i]! + c.n[i]! * c.depth;
          const vn = this.v[0] * c.n[0] + this.v[1] * c.n[1] + this.v[2] * c.n[2];
          if (vn < 0) {
            res.impact = Math.max(res.impact, -vn);
            const e = this.mode === 'float' && vn < -0.4 ? 0.25 : 0;
            for (let i = 0; i < 3; i++) this.v[i] = this.v[i]! - c.n[i]! * vn * (1 + e);
            if (this.mode === 'float') {
              // Sliding friction along the surface.
              for (let i = 0; i < 3; i++) this.v[i] = this.v[i]! * 0.96;
            }
          }
          if (c.n[1] > 0.6) this.grounded = true;
          this.sinceContact = 0;
        }
      }
      if (!any) break;
    }

    if (this.mode === 'walk' && this.grounded) {
      this.stepAcc += Math.hypot(this.p[0] - before[0], this.p[2] - before[2]);
      if (this.stepAcc > PLAYER.stepLength) {
        this.stepAcc = 0;
        res.footstep = true;
      }
    }
    return res;
  }
}
