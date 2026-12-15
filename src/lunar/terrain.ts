/**
 * Deterministic procedural lunar terrain around a landing site (pure, render-independent).
 *
 * Heights are metres above the mean lunar sphere, as a function of the site's arc
 * coordinates (ax east, az north, metres along the surface; see SiteFrame). The same
 * function feeds the physics (landing legs, astronaut, base placement) and the terrain
 * meshes, so what you see is what you touch.
 *
 * Layers: fbm hills, ridged valleys, six crater scales (2.4 km … 7 m, bowl + raised rim),
 * a flattened landing zone with the site's slope, and boulders/rocks. Rocks are part of
 * `height(…, true)` (physics) but are drawn as separate instanced meshes, because the
 * terrain grid cannot resolve them.
 */

export interface TerrainParams {
  seed: number;
  /** 0..1 — hill/valley amplitude. */
  roughness: number;
  /** 0..1 — crater frequency. */
  craterDensity: number;
  /** 0..1 — rock frequency (also inside the landing zone). */
  rockDensity: number;
  /** Landing-zone slope (rad) and the downhill azimuth (rad, from east toward north). */
  slope: number;
  slopeAzimuth: number;
  /** Radius of the smoothed landing zone (m). */
  padRadius: number;
}

export interface Rock {
  x: number;
  z: number;
  /** Radius (m). */
  r: number;
  /** 0..1 shape/colour variation. */
  v: number;
}

export interface CraterInfo {
  x: number;
  z: number;
  r: number;
}

function hash(ix: number, iz: number, s: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, z: number, s: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const a = hash(ix, iz, s);
  const b = hash(ix + 1, iz, s);
  const c = hash(ix, iz + 1, s);
  const d = hash(ix + 1, iz + 1, s);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** Crater cell sizes (m) and base probabilities per cell. */
const CRATER_SCALES: ReadonlyArray<{ cell: number; p: number }> = [
  { cell: 2400, p: 0.35 },
  { cell: 700, p: 0.4 },
  { cell: 220, p: 0.45 },
  { cell: 70, p: 0.5 },
  { cell: 22, p: 0.5 },
  { cell: 7, p: 0.4 },
];

const ROCK_SCALES: ReadonlyArray<{ cell: number; p: number; rMin: number; rMax: number }> = [
  { cell: 3, p: 0.22, rMin: 0.12, rMax: 0.45 },
  { cell: 14, p: 0.3, rMin: 0.5, rMax: 1.6 },
];

/** Crater profile: bowl of depth 0.2r, rim 0.05r, ejecta skirt to 2.2r. */
function craterProfile(q: number, r: number): number {
  const D = 0.2 * r;
  const H = 0.05 * r;
  if (q < 1) return (H + D) * q * q - D;
  if (q < 2.2) {
    const t = (2.2 - q) / 1.2;
    return H * t * t;
  }
  return 0;
}

export class Terrain {
  private h0: number | null = null;

  constructor(readonly params: TerrainParams) {}

  /** Natural terrain before landing-zone smoothing. */
  private natural(x: number, z: number): number {
    const p = this.params;
    const s = p.seed;
    let h = 0;
    // fbm hills (3 km → ~25 m)
    let wl = 3000;
    let amp = 90 * (0.3 + p.roughness);
    for (let o = 0; o < 7; o++) {
      h += amp * (valueNoise(x / wl, z / wl, s + o * 101) - 0.5) * 2;
      wl *= 0.5;
      amp *= 0.47;
    }
    // ridged valleys
    const rn = valueNoise(x / 6500 + 3.1, z / 6500 - 1.7, s + 7) * 2 - 1;
    h -= 55 * p.roughness * (1 - Math.abs(rn)) ** 3;
    // craters
    for (let k = 0; k < CRATER_SCALES.length; k++) {
      const { cell, p: pc } = CRATER_SCALES[k]!;
      const prob = pc * (0.35 + 1.3 * p.craterDensity);
      const cx = Math.floor(x / cell);
      const cz = Math.floor(z / cell);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const gx = cx + i;
          const gz = cz + j;
          if (hash(gx, gz, s + 1000 + k) > prob) continue;
          const r = cell * (0.12 + 0.28 * hash(gx, gz, s + 2000 + k));
          const ccx = (gx + hash(gx, gz, s + 3000 + k)) * cell;
          const ccz = (gz + hash(gx, gz, s + 4000 + k)) * cell;
          const q = Math.hypot(x - ccx, z - ccz) / r;
          if (q < 2.2) h += craterProfile(q, r);
        }
      }
    }
    return h;
  }

  /** Landing-zone plane height at the site centre (cached). */
  private centreHeight(): number {
    if (this.h0 === null) {
      // Average of a small ring, so the plane sits at the local mean level.
      let sum = 0;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        sum += this.natural(Math.cos(a) * this.params.padRadius * 0.5, Math.sin(a) * this.params.padRadius * 0.5);
      }
      this.h0 = sum / 8;
    }
    return this.h0;
  }

  /** Terrain height (m above the mean sphere). `rocks` adds boulders (physics). */
  height(x: number, z: number, rocks = false): number {
    const p = this.params;
    let h = this.natural(x, z);
    const d = Math.hypot(x, z);
    const r1 = p.padRadius;
    const r2 = p.padRadius * 2.6;
    if (d < r2) {
      const plane =
        this.centreHeight() + Math.tan(p.slope) * -(x * Math.cos(p.slopeAzimuth) + z * Math.sin(p.slopeAzimuth));
      // Keep only the finest relief inside the zone (regolith undulation).
      const fine = 0.35 * (valueNoise(x / 9, z / 9, p.seed + 55) - 0.5);
      const w = d <= r1 ? 1 : smooth(1 - (d - r1) / (r2 - r1));
      h = h * (1 - w) + (plane + fine) * w;
    }
    if (rocks) h += this.rockHeight(x, z);
    return h;
  }

  /** Surface normal from the height gradient (local ENU: x east, y up, z north). */
  normal(x: number, z: number, rocks = false): [number, number, number] {
    const e = 0.25;
    const dx = (this.height(x + e, z, rocks) - this.height(x - e, z, rocks)) / (2 * e);
    const dz = (this.height(x, z + e, rocks) - this.height(x, z - e, rocks)) / (2 * e);
    const l = Math.hypot(dx, 1, dz);
    return [-dx / l, 1 / l, -dz / l];
  }

  /** Slope (rad) of the terrain at a point, averaged over `span` metres. */
  slopeAt(x: number, z: number, span = 2): number {
    const dx = (this.height(x + span, z) - this.height(x - span, z)) / (2 * span);
    const dz = (this.height(x, z + span) - this.height(x, z - span)) / (2 * span);
    return Math.atan(Math.hypot(dx, dz));
  }

  private rockProbability(k: number, x: number, z: number): number {
    const p = this.params;
    const base = ROCK_SCALES[k]!.p * (0.15 + 1.6 * p.rockDensity);
    // Rocks cluster near crater rims: modulate with a low-frequency field.
    const cluster = 0.4 + 1.2 * valueNoise(x / 80, z / 80, p.seed + 77);
    // The landing zone is kept clearer (but not empty) on easier sites.
    const d = Math.hypot(x, z);
    const zone = d < p.padRadius ? 0.25 + 0.75 * p.rockDensity : 1;
    return base * cluster * zone;
  }

  private rockAt(k: number, gx: number, gz: number): Rock | null {
    const sc = ROCK_SCALES[k]!;
    const s = this.params.seed;
    const cx = (gx + 0.5) * sc.cell;
    const cz = (gz + 0.5) * sc.cell;
    if (hash(gx, gz, s + 5000 + k) > this.rockProbability(k, cx, cz)) return null;
    const u = hash(gx, gz, s + 6000 + k);
    const r = sc.rMin + (sc.rMax - sc.rMin) * u * u;
    return {
      x: (gx + 0.15 + 0.7 * hash(gx, gz, s + 7000 + k)) * sc.cell,
      z: (gz + 0.15 + 0.7 * hash(gx, gz, s + 8000 + k)) * sc.cell,
      r,
      v: hash(gx, gz, s + 9000 + k),
    };
  }

  private rockHeight(x: number, z: number): number {
    let best = 0;
    for (let k = 0; k < ROCK_SCALES.length; k++) {
      const cell = ROCK_SCALES[k]!.cell;
      const cx = Math.floor(x / cell);
      const cz = Math.floor(z / cell);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const rock = this.rockAt(k, cx + i, cz + j);
          if (!rock) continue;
          const q = Math.hypot(x - rock.x, z - rock.z) / rock.r;
          if (q < 1) best = Math.max(best, rock.r * 0.75 * Math.sqrt(1 - q * q));
        }
      }
    }
    return best;
  }

  /** All rocks whose centres lie inside the rectangle (for instanced rendering). */
  rocksIn(x0: number, z0: number, x1: number, z1: number, minRadius = 0): Rock[] {
    const out: Rock[] = [];
    for (let k = 0; k < ROCK_SCALES.length; k++) {
      const sc = ROCK_SCALES[k]!;
      if (sc.rMax < minRadius) continue;
      for (let gx = Math.floor(x0 / sc.cell); gx <= Math.floor(x1 / sc.cell); gx++) {
        for (let gz = Math.floor(z0 / sc.cell); gz <= Math.floor(z1 / sc.cell); gz++) {
          const r = this.rockAt(k, gx, gz);
          if (r && r.r >= minRadius && r.x >= x0 && r.x < x1 && r.z >= z0 && r.z < z1) out.push(r);
        }
      }
    }
    return out;
  }

  /** Craters of one scale (0 = largest) whose centres lie in the rectangle. */
  cratersIn(scale: number, x0: number, z0: number, x1: number, z1: number): CraterInfo[] {
    const { cell, p: pc } = CRATER_SCALES[scale]!;
    const s = this.params.seed;
    const prob = pc * (0.35 + 1.3 * this.params.craterDensity);
    const out: CraterInfo[] = [];
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
      for (let gz = Math.floor(z0 / cell); gz <= Math.floor(z1 / cell); gz++) {
        if (hash(gx, gz, s + 1000 + scale) > prob) continue;
        const r = cell * (0.12 + 0.28 * hash(gx, gz, s + 2000 + scale));
        const x = (gx + hash(gx, gz, s + 3000 + scale)) * cell;
        const z = (gz + hash(gx, gz, s + 4000 + scale)) * cell;
        if (x >= x0 && x < x1 && z >= z0 && z < z1) out.push({ x, z, r });
      }
    }
    return out;
  }

  /** Cheap regolith albedo variation 0..1 (rendering and sample flavour). */
  albedo(x: number, z: number): number {
    return valueNoise(x / 40, z / 40, this.params.seed + 300) * 0.6 + valueNoise(x / 6, z / 6, this.params.seed + 301) * 0.4;
  }

  /** Root-mean-square rock cover fraction near the centre (for the site info panel). */
  rockCover(radius = 40): number {
    let area = 0;
    for (const r of this.rocksIn(-radius, -radius, radius, radius)) area += Math.PI * r.r * r.r;
    return area / (4 * radius * radius);
  }
}
