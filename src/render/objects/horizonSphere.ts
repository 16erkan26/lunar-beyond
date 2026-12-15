import * as THREE from 'three';

/**
 * Camera-adaptive sphere ("horizon cap"). A plain UV sphere shows visible facets on the
 * limb when a planet fills the view from low orbit (a 64-segment Earth has steps of
 * several km at the horizon). This mesh is a polar grid centred on the point below the
 * camera; the vertex shader wraps it over the visible cap only, with the rings packed
 * densely towards the horizon, so the silhouette stays smooth at any altitude with a
 * small, fixed vertex count.
 *
 * Geometry attributes: position.x = ring parameter u (0 = sub-camera point, 1 = just past
 * the horizon), position.y = azimuth φ. The shader chunk below turns them into a point
 * on the sphere of radius `uCapR` (object space).
 */
export const HORIZON_CAP_GLSL = /* glsl */ `
uniform vec3 uCamObj;
uniform float uCapR;
vec3 horizonCapPosition() {
  float d = max(length(uCamObj), 1e-6);
  vec3 n = uCamObj / d;
  float thMax = d > uCapR * 1.0001 ? min(3.14159265, acos(uCapR / d) + 0.03) : 3.14159265;
  float th = thMax * position.x;
  vec3 t1 = normalize(abs(n.z) < 0.9 ? cross(vec3(0.0, 0.0, 1.0), n) : cross(vec3(1.0, 0.0, 0.0), n));
  vec3 t2 = cross(n, t1);
  float ph = position.y;
  vec3 dir = cos(th) * n + sin(th) * (cos(ph) * t1 + sin(ph) * t2);
  return dir * uCapR;
}`;

/** Polar grid for HORIZON_CAP_GLSL; rings concentrate near the horizon (u → 1). */
export function horizonCapGeometry(radius: number, rings: number, segments: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const s = i / rings;
    const u = 1 - Math.pow(1 - s, 2.4);
    for (let j = 0; j <= segments; j++) pos.push(u, (j / segments) * Math.PI * 2, 0);
  }
  const idx: number[] = [];
  const row = segments + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      // (θ outward) × (φ counter-clockwise about the outward normal) = outward: front faces.
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius * 1.05);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-radius, -radius, -radius).multiplyScalar(1.05), new THREE.Vector3(radius, radius, radius).multiplyScalar(1.05));
  return g;
}

/** Ring / segment counts from the profile's sphere segment setting. */
export function capResolution(sphereSegments: number): { rings: number; segments: number } {
  return { rings: Math.max(40, Math.round(sphereSegments * 0.5)), segments: Math.max(160, sphereSegments * 2) };
}

/**
 * Keeps `uCamObj` (camera position in the mesh's object space) current for every camera
 * that renders the mesh (flight far layer, menu, lunar scene, interior windows).
 */
export function attachHorizonCap(mesh: THREE.Mesh, uniforms: { uCamObj: { value: THREE.Vector3 } }): void {
  const inv = new THREE.Matrix4();
  mesh.onBeforeRender = (_r, _s, camera) => {
    inv.copy(mesh.matrixWorld).invert();
    uniforms.uCamObj.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inv);
  };
}
