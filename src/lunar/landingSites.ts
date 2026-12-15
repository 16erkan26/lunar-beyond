import { earthElevation, sunDirFixed } from './moonFrame';
import { Terrain, type TerrainParams } from './terrain';

export type SiteDifficulty = 'easy' | 'medium' | 'hard';

export interface LandingSite {
  index: number;
  nameKey: 'site.a' | 'site.b' | 'site.c';
  difficulty: SiteDifficulty;
  /** Selenographic longitude on the equator (rad). */
  longitude: number;
  terrain: TerrainParams;
  /** Sun elevation (rad) at the time the list was made. */
  sunElevation: number;
  earthElevation: number;
  /** Rock cover fraction in the landing zone. */
  rockCover: number;
}

interface Template {
  nameKey: LandingSite['nameKey'];
  difficulty: SiteDifficulty;
  sunDeg: number;
  slopeDeg: number;
  rock: number;
  crater: number;
  rough: number;
  pad: number;
}

/**
 * Three candidate sites with increasing difficulty. Lighting is part of the difficulty:
 * a low Sun throws long shadows that hide slopes and rocks.
 */
const TEMPLATES: Template[] = [
  { nameKey: 'site.a', difficulty: 'easy', sunDeg: 24, slopeDeg: 2, rock: 0.15, crater: 0.25, rough: 0.2, pad: 160 },
  { nameKey: 'site.b', difficulty: 'medium', sunDeg: 13, slopeDeg: 6, rock: 0.45, crater: 0.6, rough: 0.5, pad: 90 },
  { nameKey: 'site.c', difficulty: 'hard', sunDeg: 6, slopeDeg: 10, rock: 0.8, crater: 0.85, rough: 0.85, pad: 45 },
];

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Picks site longitudes on the ground track (the lunar equator in this planar model)
 * where the Sun stands at each template's elevation, preferring the solution with the
 * Earth highest in the sky. Near new Moon the near side is dark: then the sites move
 * toward the limb or the far side and the Earth may be below the horizon (documented).
 */
export function generateLandingSites(moonAngle0: number, t: number, seed: number): LandingSite[] {
  const s = sunDirFixed(moonAngle0, t);
  const A = Math.hypot(s.x, s.y);
  const phi = Math.atan2(s.y, s.x);
  const used: number[] = [];
  return TEMPLATES.map((tp, i) => {
    const target = Math.min(0.999, Math.sin((tp.sunDeg * Math.PI) / 180) / Math.max(A, 1e-6));
    const da = Math.acos(target);
    let cands = [wrap(phi + da), wrap(phi - da)].sort((a, b) => Math.abs(a) - Math.abs(b));
    // Keep sites apart (at least 4°).
    cands = cands.filter((c) => used.every((u) => Math.abs(wrap(c - u)) > 0.07)).concat(cands);
    const lon = cands[0]!;
    used.push(lon);
    const terrain: TerrainParams = {
      seed: (Math.imul(seed ^ 0x51ed, 2654435761) + i * 7919) | 0,
      roughness: tp.rough,
      craterDensity: tp.crater,
      rockDensity: tp.rock,
      slope: (tp.slopeDeg * Math.PI) / 180,
      slopeAzimuth: ((seed % 360) * Math.PI) / 180 + i * 2.1,
      padRadius: tp.pad,
    };
    const el = Math.asin(Math.max(-1, Math.min(1, s.x * Math.cos(lon) + s.y * Math.sin(lon))));
    return {
      index: i,
      nameKey: tp.nameKey,
      difficulty: tp.difficulty,
      longitude: lon,
      terrain,
      sunElevation: el,
      earthElevation: earthElevation(lon),
      rockCover: new Terrain(terrain).rockCover(),
    };
  });
}
