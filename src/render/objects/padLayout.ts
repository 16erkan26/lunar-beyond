import * as THREE from 'three';

/**
 * Launch complex layout in the pad frame (metres). Origin = rocket base (nozzle exit
 * plane) at liftoff; +Y up, +X downrange, flame trench runs toward +Z.
 */
export const PAD = Object.freeze({
  groundY: -8,
  deckY: -0.6,
  bermHalf: 32,
  trenchHalfWidth: 5,
  holeHalf: 3.5,
  trenchExitZ: 32,
  towerX: -13,
  towerHalf: 4,
  towerHeight: 86,
});

/** Surface height under a point (for particle collisions). */
export function padSurfaceHeight(x: number, z: number): number {
  const inBerm = Math.abs(x) < PAD.bermHalf && Math.abs(z) < PAD.bermHalf;
  if (!inBerm) return PAD.groundY;
  const inChannel = Math.abs(x) < PAD.trenchHalfWidth && z > -6;
  if (inChannel) {
    const inHole = Math.abs(x) < PAD.holeHalf && Math.abs(z) < PAD.holeHalf;
    const bridged = z < 8 && !inHole;
    // Under the deck the trench floor is the relevant surface for exhaust that falls through the hole.
    return bridged ? PAD.deckY : PAD.groundY;
  }
  return PAD.deckY;
}

/** Water deluge nozzle positions and spray directions. */
export function delugeNozzles(): { pos: THREE.Vector3; dir: THREE.Vector3 }[] {
  const out: { pos: THREE.Vector3; dir: THREE.Vector3 }[] = [];
  const y = PAD.deckY + 0.4;
  const r = PAD.holeHalf + 0.8;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const pos = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    const dir = new THREE.Vector3(-Math.cos(a), 0.55, -Math.sin(a)).normalize();
    out.push({ pos, dir });
  }
  // Trench wall sprays (cross-firing into the exhaust path).
  for (const z of [10, 18, 26]) {
    for (const side of [-1, 1]) {
      out.push({
        pos: new THREE.Vector3(side * (PAD.trenchHalfWidth - 0.3), PAD.groundY + 3, z),
        dir: new THREE.Vector3(-side, 0.35, 0.15).normalize(),
      });
    }
  }
  return out;
}
