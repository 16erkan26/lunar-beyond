import { Vec3 } from './vec3';

/**
 * Minimal immutable unit quaternion for the simulation (independent of three.js).
 * Represents the rotation body → world: world = q · body · q⁻¹.
 */
export class Quat {
  constructor(
    readonly w = 1,
    readonly x = 0,
    readonly y = 0,
    readonly z = 0,
  ) {}

  static readonly IDENTITY = new Quat(1, 0, 0, 0);

  static fromArray(a: readonly number[]): Quat {
    return new Quat(a[0] ?? 1, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0).normalize();
  }

  toArray(): [number, number, number, number] {
    return [this.w, this.x, this.y, this.z];
  }

  static fromAxisAngle(axis: Vec3, angle: number): Quat {
    const a = axis.normalize();
    const s = Math.sin(angle / 2);
    return new Quat(Math.cos(angle / 2), a.x * s, a.y * s, a.z * s);
  }

  /** Rotation whose columns are the given orthonormal body axes expressed in world coordinates. */
  static fromBasis(xAxis: Vec3, yAxis: Vec3, zAxis: Vec3): Quat {
    const m00 = xAxis.x, m10 = xAxis.y, m20 = xAxis.z;
    const m01 = yAxis.x, m11 = yAxis.y, m21 = yAxis.z;
    const m02 = zAxis.x, m12 = zAxis.y, m22 = zAxis.z;
    const tr = m00 + m11 + m22;
    let q: Quat;
    if (tr > 0) {
      const s = Math.sqrt(tr + 1) * 2;
      q = new Quat(0.25 * s, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s);
    } else if (m00 > m11 && m00 > m22) {
      const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
      q = new Quat((m21 - m12) / s, 0.25 * s, (m01 + m10) / s, (m02 + m20) / s);
    } else if (m11 > m22) {
      const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
      q = new Quat((m02 - m20) / s, (m01 + m10) / s, 0.25 * s, (m12 + m21) / s);
    } else {
      const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
      q = new Quat((m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, 0.25 * s);
    }
    return q.normalize();
  }

  mul(o: Quat): Quat {
    return new Quat(
      this.w * o.w - this.x * o.x - this.y * o.y - this.z * o.z,
      this.w * o.x + this.x * o.w + this.y * o.z - this.z * o.y,
      this.w * o.y - this.x * o.z + this.y * o.w + this.z * o.x,
      this.w * o.z + this.x * o.y - this.y * o.x + this.z * o.w,
    );
  }

  conjugate(): Quat {
    return new Quat(this.w, -this.x, -this.y, -this.z);
  }

  normalize(): Quat {
    const l = Math.hypot(this.w, this.x, this.y, this.z);
    return l > 0 ? new Quat(this.w / l, this.x / l, this.y / l, this.z / l) : Quat.IDENTITY;
  }

  /** Rotates a body-frame vector into the world frame. */
  rotate(v: Vec3): Vec3 {
    const { w, x, y, z } = this;
    // t = 2 · (q.xyz × v)
    const tx = 2 * (y * v.z - z * v.y);
    const ty = 2 * (z * v.x - x * v.z);
    const tz = 2 * (x * v.y - y * v.x);
    return new Vec3(v.x + w * tx + (y * tz - z * ty), v.y + w * ty + (z * tx - x * tz), v.z + w * tz + (x * ty - y * tx));
  }

  /** Rotates a world-frame vector into the body frame. */
  unrotate(v: Vec3): Vec3 {
    return this.conjugate().rotate(v);
  }

  /** Integrates a body-frame angular velocity over dt. */
  integrate(omegaBody: Vec3, dt: number): Quat {
    const ang = omegaBody.length() * dt;
    if (ang < 1e-12) return this;
    return this.mul(Quat.fromAxisAngle(omegaBody, ang)).normalize();
  }
}
