import { DECK_PITCH, DECKS, type Box, type V3 } from './layout';

/** Contact normal (pointing out of the box, toward the shape) and penetration depth. */
export interface Contact {
  n: V3;
  depth: number;
}

/** Sphere vs axis-aligned box. */
export function sphereBox(c: V3, r: number, b: Box): Contact | null {
  const px = Math.max(b.min[0], Math.min(c[0], b.max[0]));
  const py = Math.max(b.min[1], Math.min(c[1], b.max[1]));
  const pz = Math.max(b.min[2], Math.min(c[2], b.max[2]));
  const dx = c[0] - px;
  const dy = c[1] - py;
  const dz = c[2] - pz;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    return { n: [dx / d, dy / d, dz / d], depth: r - d };
  }
  // Centre inside the box: push out along the axis of least penetration.
  return insideExit(c, r, b);
}

function insideExit(c: V3, r: number, b: Box): Contact {
  const pen = [c[0] - b.min[0], b.max[0] - c[0], c[1] - b.min[1], b.max[1] - c[1], c[2] - b.min[2], b.max[2] - c[2]];
  let best = 0;
  for (let i = 1; i < 6; i++) if (pen[i]! < pen[best]!) best = i;
  const n: V3 = [0, 0, 0];
  n[best >> 1] = best % 2 === 0 ? -1 : 1;
  return { n, depth: pen[best]! + r };
}

/**
 * Vertical capsule (axis along Y from y0 to y1 at x, z) vs box. Exact for a vertical
 * segment against an axis-aligned box.
 */
export function capsuleBox(x: number, z: number, y0: number, y1: number, r: number, b: Box): Contact | null {
  let ys: number;
  if (y1 < b.min[1]) ys = y1;
  else if (y0 > b.max[1]) ys = y0;
  else ys = Math.max(y0, Math.min(y1, (b.min[1] + b.max[1]) / 2));
  return sphereBox([x, ys, z], r, b);
}

/** Static colliders bucketed by deck so queries only test nearby boxes. */
export class ColliderSet {
  private readonly buckets: Box[][] = [];
  readonly all: Box[];

  constructor(boxes: Box[]) {
    this.all = boxes;
    for (let k = 0; k <= DECKS; k++) this.buckets.push([]);
    for (const b of boxes) {
      const k0 = this.bucket(b.min[1] - 0.5);
      const k1 = this.bucket(b.max[1] + 0.5);
      for (let k = k0; k <= k1; k++) this.buckets[k]!.push(b);
    }
  }

  private bucket(y: number): number {
    return Math.max(0, Math.min(DECKS, Math.floor(y / DECK_PITCH)));
  }

  /** Boxes possibly overlapping the vertical range [y0, y1]. */
  query(y0: number, y1: number): Box[] {
    const k0 = this.bucket(y0);
    const k1 = this.bucket(y1);
    if (k0 === k1) return this.buckets[k0]!;
    const out = new Set<Box>();
    for (let k = k0; k <= k1; k++) for (const b of this.buckets[k]!) out.add(b);
    return [...out];
  }
}

/** Ray vs box (slab test). Returns the hit distance or null. */
export function rayBox(o: V3, d: V3, b: Box, maxT: number): number | null {
  let t0 = 0;
  let t1 = maxT;
  for (let i = 0; i < 3; i++) {
    const di = d[i]!;
    if (Math.abs(di) < 1e-12) {
      if (o[i]! < b.min[i]! || o[i]! > b.max[i]!) return null;
      continue;
    }
    let ta = (b.min[i]! - o[i]!) / di;
    let tb = (b.max[i]! - o[i]!) / di;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t0;
}
