/** Small immutable double-precision vector used by the simulation (independent of three.js). */
export class Vec3 {
  constructor(
    readonly x = 0,
    readonly y = 0,
    readonly z = 0,
  ) {}

  static readonly ZERO = new Vec3(0, 0, 0);

  static fromArray(a: readonly number[]): Vec3 {
    return new Vec3(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0);
  }

  toArray(): [number, number, number] {
    return [this.x, this.y, this.z];
  }

  add(o: Vec3): Vec3 {
    return new Vec3(this.x + o.x, this.y + o.y, this.z + o.z);
  }
  sub(o: Vec3): Vec3 {
    return new Vec3(this.x - o.x, this.y - o.y, this.z - o.z);
  }
  scale(s: number): Vec3 {
    return new Vec3(this.x * s, this.y * s, this.z * s);
  }
  /** this + o * s */
  addScaled(o: Vec3, s: number): Vec3 {
    return new Vec3(this.x + o.x * s, this.y + o.y * s, this.z + o.z * s);
  }
  dot(o: Vec3): number {
    return this.x * o.x + this.y * o.y + this.z * o.z;
  }
  cross(o: Vec3): Vec3 {
    return new Vec3(this.y * o.z - this.z * o.y, this.z * o.x - this.x * o.z, this.x * o.y - this.y * o.x);
  }
  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }
  length(): number {
    return Math.sqrt(this.lengthSq());
  }
  normalize(): Vec3 {
    const l = this.length();
    return l > 0 ? this.scale(1 / l) : Vec3.ZERO;
  }
  lerp(o: Vec3, t: number): Vec3 {
    return new Vec3(this.x + (o.x - this.x) * t, this.y + (o.y - this.y) * t, this.z + (o.z - this.z) * t);
  }
}
