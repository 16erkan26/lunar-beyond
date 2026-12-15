import { EARTH_RADIUS } from './constants';
import type { KeplerElements } from './kepler';

export type SatelliteShell = 'leo' | 'meo' | 'geo' | 'heo';

export interface SatelliteDef {
  id: number;
  shell: SatelliteShell;
  elements: KeplerElements;
  /** Visual size class 0.6..1.6 (bus and panel scale). */
  size: number;
}

/**
 * Deterministic artificial-satellite population on real two-body (Kepler) orbits around
 * the Earth. Shells are loosely modelled on reality: LEO 450–1400 km (kept above the
 * 140–185 km parking orbit so nothing crosses the player's path), MEO navigation
 * constellations at ~20 200 km, geostationary ring at 35 786 km and a few Molniya-type
 * highly elliptical orbits. Satellites are visual only: they do not collide with the ship.
 */
export function satelliteCatalog(count: number, seed = 20260707): SatelliteDef[] {
  let s = seed >>> 0;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const out: SatelliteDef[] = [];
  for (let id = 0; id < count; id++) {
    const u = rnd();
    let shell: SatelliteShell;
    if (u < 0.6) shell = 'leo';
    else if (u < 0.8) shell = 'meo';
    else if (u < 0.94) shell = 'geo';
    else shell = 'heo';
    let a: number;
    let e: number;
    let inc: number;
    switch (shell) {
      case 'leo':
        a = EARTH_RADIUS + 450_000 + rnd() * 950_000;
        e = rnd() * 0.004;
        // A few near-equatorial ones so some pass close to the in-plane parking orbit.
        inc = rnd() < 0.3 ? rnd() * 0.15 : 0.5 + rnd() * 1.2;
        break;
      case 'meo':
        a = EARTH_RADIUS + 20_200_000 + (rnd() - 0.5) * 400_000;
        e = rnd() * 0.01;
        inc = 0.96 + (rnd() - 0.5) * 0.1;
        break;
      case 'geo':
        a = 42_164_000;
        e = rnd() * 0.0005;
        inc = rnd() * 0.002;
        break;
      default:
        a = 26_560_000;
        e = 0.7 + rnd() * 0.04;
        inc = 1.1071;
        break;
    }
    out.push({
      id,
      shell,
      elements: { a, e, i: inc, raan: rnd() * Math.PI * 2, argp: shell === 'heo' ? -Math.PI / 2 : rnd() * Math.PI * 2, m0: rnd() * Math.PI * 2 },
      size: 0.6 + rnd(),
    });
  }
  return out;
}
