import { Vec3 } from './vec3';

/** Aerodynamic drag force F = -½ ρ |v| v Cd A (opposes relative airflow). */
export function dragForce(vRel: Vec3, density: number, cd: number, area: number): Vec3 {
  if (density <= 0) return Vec3.ZERO;
  const speed = vRel.length();
  if (speed === 0) return Vec3.ZERO;
  return vRel.scale(-0.5 * density * speed * cd * area);
}

export function dynamicPressure(speed: number, density: number): number {
  return 0.5 * density * speed * speed;
}
