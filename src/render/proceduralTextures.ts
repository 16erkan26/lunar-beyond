import * as THREE from 'three';
import { renderPrefs } from './renderPrefs';

/** Small deterministic PRNG for texture generation. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Drawing code works in logical units (w × h); higher texture quality renders the same
 * drawing into a larger canvas (crisper edges and seams, same content).
 */
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const k = Math.max(1, Math.min(2, renderPrefs.textureScale));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.scale(k, k);
  return [c, ctx];
}

function finish(c: HTMLCanvasElement, repeat = false, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = renderPrefs.anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** Weathered concrete: noise blotches, stains and slab seams. */
export function concreteTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 256);
  const r = rng(7);
  ctx.fillStyle = '#8d8a84';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const g = 110 + Math.floor(r() * 60);
    ctx.fillStyle = `rgba(${g},${g - 2},${g - 6},${0.08 + r() * 0.12})`;
    const s = 1 + r() * 6;
    ctx.fillRect(r() * 256, r() * 256, s, s);
  }
  for (let i = 0; i < 18; i++) {
    const grd = ctx.createRadialGradient(r() * 256, r() * 256, 0, r() * 256, r() * 256, 20 + r() * 50);
    grd.addColorStop(0, 'rgba(40,38,34,0.18)');
    grd.addColorStop(1, 'rgba(40,38,34,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 256, 256);
  }
  ctx.strokeStyle = 'rgba(50,48,44,0.55)';
  ctx.lineWidth = 1.5;
  for (const p of [0, 128]) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 256);
    ctx.moveTo(0, p);
    ctx.lineTo(256, p);
    ctx.stroke();
  }
  return finish(c, true);
}

/** Rocket skin: white panels, seams, a black roll pattern and the mission name. */
export function rocketSkinTexture(label: string, roll: boolean): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 1024);
  const r = rng(label.length * 31 + (roll ? 3 : 1));
  ctx.fillStyle = '#eeeeea';
  ctx.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 900; i++) {
    const g = 215 + Math.floor(r() * 30);
    ctx.fillStyle = `rgba(${g},${g},${g - 4},0.25)`;
    ctx.fillRect(r() * 512, r() * 1024, 2 + r() * 10, 1 + r() * 3);
  }
  ctx.strokeStyle = 'rgba(90,90,96,0.45)';
  ctx.lineWidth = 2;
  for (let y = 64; y < 1024; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  for (let x = 0; x < 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 1024);
    ctx.strokeStyle = 'rgba(120,120,126,0.18)';
    ctx.stroke();
  }
  if (roll) {
    // Roll pattern: alternating black quarters in two bands.
    ctx.fillStyle = '#16171a';
    for (const [y0, h, phase] of [
      [80, 140, 0],
      [800, 120, 1],
    ] as const) {
      for (let q = 0; q < 4; q++) if ((q + phase) % 2 === 0) ctx.fillRect(q * 128, y0, 128, h);
    }
  }
  ctx.save();
  ctx.translate(310, 300);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = '#1c2a55';
  ctx.font = 'bold 64px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(label, 0, 0);
  ctx.restore();
  return finish(c);
}

/** Dark interstage / engine-bay band with stiffener ribs. */
export function ribbedMetalTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = '#2a2b2f';
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(x, 0, 5, 256);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x + 5, 0, 2, 256);
  }
  return finish(c, true);
}
