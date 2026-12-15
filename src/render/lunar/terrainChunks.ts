import * as THREE from 'three';
import { MOON_RADIUS } from '../../physics/constants';
import type { Terrain } from '../../lunar/terrain';
import { NOISE_GLSL } from '../shaders/noise';

/**
 * Quadtree LOD terrain for the landing site.
 *
 * The surface is described in the site's arc coordinates (x east, z north). Render
 * coordinates are relative to a floating origin (the camera's arc position): x east,
 * y up, z south, with the curvature drop d²/2R measured from the origin (applied in the
 * vertex shader), so the scene is locally level at the camera and the terrain drops
 * toward the horizon like the far-layer Moon sphere.
 *
 * - Root tiles of ROOT_SIZE cover ±ROOT_COUNT/2 tiles around the site; a tile splits into
 *   four while the camera is closer than SPLIT × its size, down to `minSize`.
 * - Every tile is the same (segments+1)² grid with a skirt, so cracks between levels stay
 *   hidden without stitching.
 * - Tiles are built under a per-frame budget (closest coarse tiles first). Until all
 *   children of a tile are ready the parent is drawn instead, so there are no holes.
 * - Tiles not used for a while are disposed (GPU memory stays bounded).
 */
const ROOT_SIZE = 32_768;
const ROOT_COUNT = 6;
const SPLIT = 2.2;
const EVICT_FRAMES = 90;

interface Tile {
  key: string;
  level: number;
  x: number;
  z: number;
  size: number;
  mesh: THREE.Mesh | null;
  lastUsed: number;
  /** Render y of the tile centre (cached: the split test runs every frame). */
  cy: number;
}

export interface TerrainChunkOptions {
  segments: number;
  buildsPerFrame: number;
  minSize: number;
  shadows: boolean;
}

/** Close-range regolith detail injected into a Lambert material (keeps three.js shadows). */
function addRegolithDetail(mat: THREE.MeshLambertMaterial, uniforms: { uDetail: { value: number }; uOrigin: { value: THREE.Vector3 } }): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = uniforms.uDetail;
    shader.uniforms.uOrigin = uniforms.uOrigin;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vArc;\nvarying float vDist;\nuniform vec3 uOrigin;')
      .replace(
        '#include <project_vertex>',
        `vec4 wpArc = modelMatrix * vec4(transformed, 1.0);
        transformed.y -= dot(wpArc.xz, wpArc.xz) * ${(1 / (2 * MOON_RADIUS)).toExponential(6)};
        vArc = wpArc.xz + uOrigin.xz;
        #include <project_vertex>
        vDist = -mvPosition.z;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vArc;\nvarying float vDist;\nuniform float uDetail;\n${NOISE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float rdFade = uDetail * (1.0 - smoothstep(10.0, 120.0, vDist));
        float rdB2 = vnoise(vec3(vArc * 7.0, 4.1)) * 0.6 + vnoise(vec3(vArc * 23.0, 2.7)) * 0.4;
        vec2 rdFw = fwidth(vArc * 23.0);
        float rdAa = 1.0 - smoothstep(0.3, 1.0, max(rdFw.x, rdFw.y));
        diffuseColor.rgb *= mix(1.0, 0.92 + 0.16 * rdB2, rdFade * mix(0.5, 1.0, rdAa));`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        {
          vec2 q = vArc * 4.0;
          float b0 = vnoise(vec3(q, 1.3));
          float bx = vnoise(vec3(q + vec2(0.25, 0.0), 1.3)) - b0;
          float bz = vnoise(vec3(q + vec2(0.0, 0.25), 1.3)) - b0;
          // Fade the bumps out where one pixel covers more than a bump (grazing view):
          // otherwise they alias into wavy moiré bands at eye height.
          vec2 fw = fwidth(q);
          float aa = 1.0 - smoothstep(0.15, 0.6, max(fw.x, fw.y));
          float nearFade = uDetail * (1.0 - smoothstep(3.0, 40.0, vDist));
          vec3 pert = mat3(viewMatrix) * vec3(-bx, 0.0, bz) * 0.6 * nearFade * aa;
          normal = normalize(normal + pert);
        }`,
      );
  };
}

/** Render y of an arc point relative to the floating origin (height minus curvature drop). */
export function localY(h: number, x: number, z: number, origin: { x: number; y: number; z: number }): number {
  const dx = x - origin.x;
  const dz = z - origin.z;
  return h - (dx * dx + dz * dz) / (2 * MOON_RADIUS) - origin.y;
}

export class TerrainChunks {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshLambertMaterial;
  private readonly detail = { uDetail: { value: 1 }, uOrigin: { value: new THREE.Vector3() } };
  private readonly tiles = new Map<string, Tile>();
  private frame = 0;
  private readonly visibleSet = new Set<Tile>();
  private queue: Tile[] = [];
  private readonly opts: TerrainChunkOptions;
  /** Number of tiles built (stats / leak check). */
  built = 0;

  constructor(
    private readonly terrain: Terrain,
    opts: TerrainChunkOptions,
  ) {
    this.opts = opts;
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    addRegolithDetail(this.material, this.detail);
  }

  get tileCount(): number {
    return this.tiles.size;
  }


  /**
   * Updates tile selection around the camera (arc coordinates + height) and
   * positions tiles relative to the floating origin (arc coordinates of the origin).
   */
  update(cam: { x: number; y: number; z: number }, origin: { x: number; y: number; z: number }, maxBuilds = this.opts.buildsPerFrame): void {
    this.frame++;
    this.queue = [];
    this.visibleSet.clear();
    const half = (ROOT_COUNT * ROOT_SIZE) / 2;
    for (let i = 0; i < ROOT_COUNT; i++) {
      for (let j = 0; j < ROOT_COUNT; j++) {
        const x = -half + (i + 0.5) * ROOT_SIZE;
        const z = -half + (j + 0.5) * ROOT_SIZE;
        this.visit(0, x, z, ROOT_SIZE, cam);
      }
    }
    // Build: coarse tiles first, then closest.
    this.queue.sort((a, b) => a.level - b.level || dist2(a, cam) - dist2(b, cam));
    let builds = 0;
    for (const t of this.queue) {
      if (builds >= maxBuilds) break;
      this.build(t);
      builds++;
    }
    // Visibility and placement.
    for (const t of this.tiles.values()) {
      if (!t.mesh) continue;
      const vis = this.visibleSet.has(t);
      t.mesh.visible = vis;
      if (vis) {
        t.mesh.position.set(t.x - origin.x, -origin.y, -(t.z - origin.z));
      }
    }
    this.detail.uOrigin.value.set(origin.x, origin.y, -origin.z);
    this.evict();
  }

  /** Returns true when the area of this tile is fully covered by built geometry. */
  private visit(level: number, x: number, z: number, size: number, cam: { x: number; y: number; z: number }): boolean {
    const key = `${level}:${Math.round(x)}:${Math.round(z)}`;
    let tile = this.tiles.get(key);
    if (!tile) {
      tile = { key, level, x, z, size, mesh: null, lastUsed: this.frame, cy: this.terrain.height(x, z) };
      this.tiles.set(key, tile);
    }
    tile.lastUsed = this.frame;
    const dx = cam.x - x;
    const dz = cam.z - z;
    const dy = cam.y - tile.cy;
    const d = Math.sqrt(dx * dx + dz * dz + dy * dy);
    const split = size > this.opts.minSize && d < size * SPLIT;
    if (!split) {
      if (tile.mesh) {
        this.visibleSet.add(tile);
        return true;
      }
      this.queue.push(tile);
      return false;
    }
    const h = size / 4;
    const before = this.visibleSet.size;
    const added: Tile[] = [];
    let covered = true;
    for (const [ox, oz] of [
      [-h, -h],
      [h, -h],
      [-h, h],
      [h, h],
    ] as const) {
      if (!this.visit(level + 1, x + ox, z + oz, size / 2, cam)) covered = false;
    }
    if (covered) return true;
    // Fall back to this tile (hide whatever descendants were already marked visible).
    if (tile.mesh) {
      if (this.visibleSet.size > before) {
        for (const t of this.visibleSet) if (isInside(t, tile) && t !== tile) added.push(t);
        for (const t of added) this.visibleSet.delete(t);
      }
      this.visibleSet.add(tile);
      return true;
    }
    this.queue.push(tile);
    return false;
  }

  private build(t: Tile): void {
    const n = this.opts.segments;
    const step = t.size / n;
    const N = n + 3; // with a border row for normals
    const hs = new Float32Array(N * N);
    const x0 = t.x - t.size / 2 - step;
    const z0 = t.z - t.size / 2 - step;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const ax = x0 + i * step;
        const az = z0 + j * step;
        hs[j * N + i] = this.terrain.height(ax, az);
      }
    }
    const verts = (n + 1) * (n + 1);
    const skirt = 4 * n;
    const pos = new Float32Array((verts + skirt + 4) * 3);
    const nor = new Float32Array((verts + skirt + 4) * 3);
    const col = new Float32Array((verts + skirt + 4) * 3);
    let v = 0;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const gi = i + 1;
        const gj = j + 1;
        const ax = x0 + gi * step;
        const az = z0 + gj * step;
        const h = hs[gj * N + gi]!;
        pos[v * 3] = ax - t.x;
        pos[v * 3 + 1] = h;
        pos[v * 3 + 2] = -(az - t.z);
        // Central differences; render z = −arc z.
        const hx = (hs[gj * N + gi + 1]! - hs[gj * N + gi - 1]!) / (2 * step);
        const hz = (hs[(gj + 1) * N + gi]! - hs[(gj - 1) * N + gi]!) / (2 * step);
        const len = Math.hypot(hx, 1, hz);
        nor[v * 3] = -hx / len;
        nor[v * 3 + 1] = 1 / len;
        nor[v * 3 + 2] = hz / len;
        const g = 0.3 + 0.17 * this.terrain.albedo(ax, az);
        col[v * 3] = g;
        col[v * 3 + 1] = g * 0.985;
        col[v * 3 + 2] = g * 0.955;
        v++;
      }
    }
    // Skirt: duplicate the border ring, dropped by a size-dependent depth.
    const drop = Math.max(2, step * 1.5);
    const border: number[] = [];
    for (let i = 0; i < n; i++) border.push(i); // bottom edge (j = 0)
    for (let j = 0; j < n; j++) border.push(j * (n + 1) + n); // right edge
    for (let i = n; i > 0; i--) border.push(n * (n + 1) + i); // top edge
    for (let j = n; j > 0; j--) border.push(j * (n + 1)); // left edge
    const skirtStart = v;
    for (const b of border) {
      pos[v * 3] = pos[b * 3]!;
      pos[v * 3 + 1] = pos[b * 3 + 1]! - drop;
      pos[v * 3 + 2] = pos[b * 3 + 2]!;
      nor[v * 3] = nor[b * 3]!;
      nor[v * 3 + 1] = nor[b * 3 + 1]!;
      nor[v * 3 + 2] = nor[b * 3 + 2]!;
      col[v * 3] = col[b * 3]!;
      col[v * 3 + 1] = col[b * 3 + 1]!;
      col[v * 3 + 2] = col[b * 3 + 2]!;
      v++;
    }
    const idx: number[] = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        const b = a + 1;
        const c = a + (n + 1);
        const d = c + 1;
        // Render z is −arc z, so flip winding to keep faces up.
        idx.push(a, b, c, b, d, c);
      }
    }
    const m = border.length;
    for (let k = 0; k < m; k++) {
      const a = border[k]!;
      const b = border[(k + 1) % m]!;
      const sa = skirtStart + k;
      const sb = skirtStart + ((k + 1) % m);
      idx.push(a, sa, b, b, sa, sb);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, v * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, v * 3), 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.receiveShadow = this.opts.shadows;
    mesh.castShadow = this.opts.shadows && t.size <= 512;
    mesh.matrixAutoUpdate = true;
    t.mesh = mesh;
    this.group.add(mesh);
    this.built++;
  }

  private evict(): void {
    for (const [key, t] of this.tiles) {
      if (this.frame - t.lastUsed > EVICT_FRAMES) {
        if (t.mesh) {
          this.group.remove(t.mesh);
          t.mesh.geometry.dispose();
        }
        this.tiles.delete(key);
      }
    }
  }

  dispose(): void {
    for (const t of this.tiles.values()) t.mesh?.geometry.dispose();
    this.tiles.clear();
    this.material.dispose();
  }
}

function dist2(t: Tile, c: { x: number; z: number }): number {
  const dx = t.x - c.x;
  const dz = t.z - c.z;
  return dx * dx + dz * dz;
}

function isInside(t: Tile, parent: Tile): boolean {
  return Math.abs(t.x - parent.x) < parent.size / 2 && Math.abs(t.z - parent.z) < parent.size / 2 && t.level > parent.level;
}
