import { PAD, padSurfaceHeight } from '../objects/padLayout';
import type { Collider } from './particlePool';

/**
 * Ground / pad / flame-trench collision for gas particles: exhaust that reaches the
 * trench floor is turned down the trench (+Z); elsewhere it spreads radially.
 */
export const padGasCollider: Collider = (p, v, i3) => {
  const y = p[i3 + 1]!;
  if (y > 1) return true;
  const x = p[i3]!;
  const z = p[i3 + 2]!;
  const h = padSurfaceHeight(x, z);
  if (y >= h) return true;
  p[i3 + 1] = h;
  const vy = Math.abs(v[i3 + 1]!);
  v[i3 + 1] = vy * 0.12;
  const inTrench = h === PAD.groundY && Math.abs(x) < PAD.trenchHalfWidth && z > -6 && z < PAD.trenchExitZ;
  if (inTrench) {
    v[i3 + 2] = v[i3 + 2]! + vy * 0.9;
    v[i3] = v[i3]! * 0.4;
  } else {
    const r = Math.hypot(x, z) || 1;
    v[i3] = v[i3]! + (x / r) * vy * 0.6;
    v[i3 + 2] = v[i3 + 2]! + (z / r) * vy * 0.6;
  }
  return true;
};

/** Water droplets die when they hit a surface. */
export const padWaterCollider: Collider = (p, _v, i3) => {
  const y = p[i3 + 1]!;
  if (y > 1) return true;
  return y >= padSurfaceHeight(p[i3]!, p[i3 + 2]!);
};
