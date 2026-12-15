import * as THREE from 'three';
import type { ProfileId } from './profiles';

/** Rough VRAM budgets per preset (MB). Above this the overlay warns. */
export const VRAM_BUDGET_MB: Record<ProfileId, number> = {
  low: 256,
  medium: 512,
  high: 1200,
  ultra: 2500,
  cinematic: 4000,
};

export interface FrameStats {
  fps: number;
  avgMs: number;
  /** Slowest frame of the last ~2 s (stutter indicator). */
  worstMs: number;
}

/** Ring buffer of real frame times → FPS, average and worst frame. Pure (testable). */
export class FrameTimer {
  private readonly samples: Float32Array;
  private n = 0;
  private i = 0;

  constructor(size = 120) {
    this.samples = new Float32Array(size);
  }

  push(dtSeconds: number): void {
    this.samples[this.i] = Math.min(1, Math.max(0, dtSeconds));
    this.i = (this.i + 1) % this.samples.length;
    this.n = Math.min(this.n + 1, this.samples.length);
  }

  stats(): FrameStats {
    if (this.n === 0) return { fps: 0, avgMs: 0, worstMs: 0 };
    let sum = 0;
    let worst = 0;
    for (let k = 0; k < this.n; k++) {
      const v = this.samples[k]!;
      sum += v;
      if (v > worst) worst = v;
    }
    const avg = sum / this.n;
    return { fps: avg > 0 ? 1 / avg : 0, avgMs: avg * 1000, worstMs: worst * 1000 };
  }
}

const BYTES: Partial<Record<number, number>> = {
  [THREE.UnsignedByteType]: 1,
  [THREE.ByteType]: 1,
  [THREE.HalfFloatType]: 2,
  [THREE.FloatType]: 4,
  [THREE.UnsignedIntType]: 4,
};

/**
 * Estimates GPU memory of the given scenes: unique geometry buffers + texture images
 * (with mip chain) + the frame buffers. An estimate, not a driver measurement.
 */
export function estimateGpuMemory(
  scenes: THREE.Object3D[],
  frame: { width: number; height: number; msaa: boolean; post: boolean; shadowMaps: number; shadowSize: number },
): number {
  const geos = new Set<THREE.BufferGeometry>();
  const texs = new Set<THREE.Texture>();
  for (const s of scenes) {
    s.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) geos.add(m.geometry);
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mat of mats) {
        for (const v of Object.values(mat as unknown as Record<string, unknown>)) {
          if (v instanceof THREE.Texture) texs.add(v);
        }
        const u = (mat as THREE.ShaderMaterial).uniforms;
        if (u) for (const x of Object.values(u)) if (x?.value instanceof THREE.Texture) texs.add(x.value);
      }
    });
  }
  let bytes = 0;
  for (const g of geos) {
    for (const a of Object.values(g.attributes)) bytes += (a as THREE.BufferAttribute).array?.byteLength ?? 0;
    if (g.index) bytes += g.index.array.byteLength;
  }
  for (const t of texs) {
    const img = t.image as { width?: number; height?: number } | undefined;
    const w = img?.width ?? 0;
    const h = img?.height ?? 0;
    bytes += w * h * 4 * (BYTES[t.type] ?? 1) * (t.generateMipmaps ? 1.33 : 1);
  }
  const px = frame.width * frame.height;
  bytes += px * 8 * (frame.msaa ? 4 : 1); // default framebuffer colour + depth
  if (frame.post) bytes += px * 8 * 2 * (frame.msaa ? 4 : 1) + px * 4 * 2; // HDR ping-pong + bloom chain
  bytes += frame.shadowMaps * frame.shadowSize * frame.shadowSize * 4;
  return bytes / (1024 * 1024);
}

/** On-screen performance overlay (F3 / settings). */
export class PerfOverlay {
  readonly root = document.createElement('div');
  private readonly timer = new FrameTimer();
  private t = 0;
  private memT = 0;
  private memMb = 0;
  private lastWarn = -Infinity;
  private visible = false;
  /** Raised (at most once a minute) when the estimate exceeds the preset budget. */
  onBudgetWarning: ((mb: number, budget: number) => void) | null = null;

  constructor(private readonly gpu: string) {
    this.root.className = 'perf-overlay hidden';
    this.root.setAttribute('aria-hidden', 'true');
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.classList.toggle('hidden', !v);
  }

  get shown(): boolean {
    return this.visible;
  }

  /**
   * Call once per rendered frame after rendering. `info` is the renderer's info (with
   * autoReset off, reset by the caller at the start of the frame).
   */
  update(
    dt: number,
    now: number,
    info: THREE.WebGLInfo,
    ctx: { preset: ProfileId; scale: number; scenes: () => THREE.Object3D[]; frame: Parameters<typeof estimateGpuMemory>[1]; labels: PerfLabels },
  ): void {
    this.timer.push(dt);
    // The memory estimate walks the scene graph: every 2 s, and also when hidden so
    // the budget warning works without the overlay.
    if (now - this.memT > 2) {
      this.memT = now;
      this.memMb = estimateGpuMemory(ctx.scenes(), ctx.frame);
      const budget = VRAM_BUDGET_MB[ctx.preset];
      if (this.memMb > budget && now - this.lastWarn > 60) {
        this.lastWarn = now;
        this.onBudgetWarning?.(this.memMb, budget);
      }
    }
    if (!this.visible) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.25;
    const s = this.timer.stats();
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    const L = ctx.labels;
    const lines = [
      `${Math.round(s.fps)} FPS · ${s.avgMs.toFixed(1)} ms · ${L.worst} ${s.worstMs.toFixed(1)} ms`,
      `${L.draws} ${info.render.calls} · ${L.triangles} ${formatCount(info.render.triangles)}`,
      `${L.geometries} ${info.memory.geometries} · ${L.textures} ${info.memory.textures} · ${L.programs} ${info.programs?.length ?? 0}`,
      `${L.gpuMem} ≈ ${Math.round(this.memMb)} MB / ${VRAM_BUDGET_MB[ctx.preset]} MB${heap ? ` · JS ${Math.round(heap / 1048576)} MB` : ''}`,
      `${L.preset} ${ctx.preset.toUpperCase()} · ${L.scale} ${ctx.scale.toFixed(2)} · ${ctx.frame.width}×${ctx.frame.height}`,
      this.gpu ? this.gpu.slice(0, 64) : '',
    ];
    this.root.textContent = lines.filter(Boolean).join('\n');
  }
}

export interface PerfLabels {
  worst: string;
  draws: string;
  triangles: string;
  geometries: string;
  textures: string;
  programs: string;
  gpuMem: string;
  preset: string;
  scale: string;
}

function formatCount(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)} M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} k`;
  return String(n);
}
