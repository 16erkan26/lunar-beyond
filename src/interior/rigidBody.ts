import type { Contact } from './collision';
import type { V3 } from './layout';

/**
 * Small rigid body used for loose cabin objects. Collision shape is a sphere; the
 * inertia tensor is isotropic (I = k·m·r²), so torque-free spin is constant and the
 * angular momentum L = I·ω is conserved exactly between contacts.
 */
export interface Body {
  p: V3;
  v: V3;
  /** Orientation quaternion [x, y, z, w]. */
  q: [number, number, number, number];
  /** Angular velocity (rad/s). */
  w: V3;
  r: number;
  m: number;
  I: number;
}

export function makeBody(p: V3, r: number, m: number, inertiaFactor = 0.4): Body {
  return { p: [...p], v: [0, 0, 0], q: [0, 0, 0, 1], w: [0, 0, 0], r, m, I: inertiaFactor * m * r * r };
}

export function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function len(a: V3): number {
  return Math.sqrt(dot(a, a));
}

/** Free motion under a uniform apparent acceleration g with optional linear air drag. */
export function integrate(b: Body, dt: number, g: V3, drag = 0): void {
  const k = drag > 0 ? Math.exp(-drag * dt) : 1;
  for (let i = 0; i < 3; i++) {
    b.v[i] = (b.v[i]! + g[i]! * dt) * k;
    b.p[i] = b.p[i]! + b.v[i]! * dt;
  }
  integrateRotation(b, dt);
}

export function integrateRotation(b: Body, dt: number): void {
  const [wx, wy, wz] = b.w;
  const wl = Math.sqrt(wx * wx + wy * wy + wz * wz);
  if (wl < 1e-9) return;
  const half = (wl * dt) / 2;
  const s = Math.sin(half) / wl;
  const dq: [number, number, number, number] = [wx * s, wy * s, wz * s, Math.cos(half)];
  const [x, y, z, w] = b.q;
  const [a, bb, c, d] = dq;
  // q' = dq ⊗ q (world-frame angular velocity)
  const nx = d * x + a * w + bb * z - c * y;
  const ny = d * y - a * z + bb * w + c * x;
  const nz = d * z + a * y - bb * x + c * w;
  const nw = d * w - a * x - bb * y - c * z;
  const n = Math.hypot(nx, ny, nz, nw);
  b.q = [nx / n, ny / n, nz / n, nw / n];
}

function applyImpulse(b: Body, J: V3, rc: V3): void {
  for (let i = 0; i < 3; i++) b.v[i] = b.v[i]! + J[i]! / b.m;
  const t = cross(rc, J);
  for (let i = 0; i < 3; i++) b.w[i] = b.w[i]! + t[i]! / b.I;
}

/**
 * Impacts slower than this do not bounce. Resting contact under acceleration `g` gains
 * |g|·dt of approach speed every step, so the threshold scales with it; otherwise a box on
 * the floor would hop forever and never sleep.
 */
export function bounceThreshold(g: V3, dt: number): number {
  return Math.max(0.15, 2.5 * Math.hypot(g[0], g[1], g[2]) * dt);
}

/**
 * Resolves a contact with a static surface (or a moving one with velocity `surfaceV`).
 * Returns the normal impact speed (for sound), 0 when separating.
 */
export function resolveStatic(
  b: Body,
  c: Contact,
  restitution: number,
  friction: number,
  surfaceV: V3 = [0, 0, 0],
  bounceMin = 0.15,
): number {
  const n = c.n;
  for (let i = 0; i < 3; i++) b.p[i] = b.p[i]! + n[i]! * c.depth;
  const rc: V3 = [-n[0] * b.r, -n[1] * b.r, -n[2] * b.r];
  const wr = cross(b.w, rc);
  const vc: V3 = [b.v[0] + wr[0] - surfaceV[0], b.v[1] + wr[1] - surfaceV[1], b.v[2] + wr[2] - surfaceV[2]];
  const vn = dot(vc, n);
  if (vn >= 0) return 0;
  const e = vn > -bounceMin ? 0 : restitution;
  const jn = -(1 + e) * vn * b.m;
  const J: V3 = [n[0] * jn, n[1] * jn, n[2] * jn];
  const vt: V3 = [vc[0] - n[0] * vn, vc[1] - n[1] * vn, vc[2] - n[2] * vn];
  const vtl = len(vt);
  if (vtl > 1e-6) {
    const k = 1 / b.m + (b.r * b.r) / b.I;
    const jt = Math.min(vtl / k, friction * jn);
    J[0] -= (vt[0] / vtl) * jt;
    J[1] -= (vt[1] / vtl) * jt;
    J[2] -= (vt[2] / vtl) * jt;
  }
  applyImpulse(b, J, rc);
  return -vn;
}

/**
 * Sphere–sphere collision with restitution and Coulomb friction. Conserves total linear
 * momentum and total angular momentum (about any point) when the spheres just touch.
 * Returns the normal impact speed, 0 when not colliding.
 */
export function resolvePair(a: Body, b: Body, restitution: number, friction: number, bounceMin = 0.15): number {
  const d: V3 = [b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]];
  const dist = len(d);
  const rs = a.r + b.r;
  if (dist >= rs || dist < 1e-9) return 0;
  const n: V3 = [d[0] / dist, d[1] / dist, d[2] / dist];
  const depth = rs - dist;
  const ima = 1 / a.m;
  const imb = 1 / b.m;
  const share = depth / (ima + imb);
  for (let i = 0; i < 3; i++) {
    a.p[i] = a.p[i]! - n[i]! * share * ima;
    b.p[i] = b.p[i]! + n[i]! * share * imb;
  }
  const rcA: V3 = [n[0] * a.r, n[1] * a.r, n[2] * a.r];
  const rcB: V3 = [-n[0] * b.r, -n[1] * b.r, -n[2] * b.r];
  const va = cross(a.w, rcA);
  const vb = cross(b.w, rcB);
  const vrel: V3 = [b.v[0] + vb[0] - a.v[0] - va[0], b.v[1] + vb[1] - a.v[1] - va[1], b.v[2] + vb[2] - a.v[2] - va[2]];
  const vn = dot(vrel, n);
  if (vn >= 0) return 0;
  const e = vn > -bounceMin ? 0 : restitution;
  const jn = (-(1 + e) * vn) / (ima + imb);
  const J: V3 = [n[0] * jn, n[1] * jn, n[2] * jn];
  const vt: V3 = [vrel[0] - n[0] * vn, vrel[1] - n[1] * vn, vrel[2] - n[2] * vn];
  const vtl = len(vt);
  if (vtl > 1e-6) {
    const k = ima + imb + (a.r * a.r) / a.I + (b.r * b.r) / b.I;
    const jt = Math.min(vtl / k, friction * jn);
    J[0] -= (vt[0] / vtl) * jt;
    J[1] -= (vt[1] / vtl) * jt;
    J[2] -= (vt[2] / vtl) * jt;
  }
  applyImpulse(b, J, rcB);
  applyImpulse(a, [-J[0], -J[1], -J[2]], rcA);
  return -vn;
}

export function linearMomentum(bodies: Body[]): V3 {
  const p: V3 = [0, 0, 0];
  for (const b of bodies) for (let i = 0; i < 3; i++) p[i] = p[i]! + b.m * b.v[i]!;
  return p;
}

/** Total angular momentum about the origin: Σ (r × m v + I ω). */
export function angularMomentum(bodies: Body[]): V3 {
  const L: V3 = [0, 0, 0];
  for (const b of bodies) {
    const orb = cross(b.p, [b.m * b.v[0], b.m * b.v[1], b.m * b.v[2]]);
    for (let i = 0; i < 3; i++) L[i] = L[i]! + orb[i]! + b.I * b.w[i]!;
  }
  return L;
}
