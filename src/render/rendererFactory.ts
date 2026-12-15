import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { classifyPlatform, isIOS, probePlatform } from '../input/device';
import type { DeviceInfo, GraphicsProfile } from './profiles';

/** WebGL2 is the required render path. (WebGPU can be added here later as an optional backend.) */
export function hasWebGL2(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

export function probeDevice(): DeviceInfo {
  let gpu = '';
  let maxTextureSize = 4096;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl) {
      maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    /* ignore */
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    isIOS: isIOS(),
    // A touch-screen Windows laptop is still a desktop (it has a mouse / trackpad).
    isMobile: classifyPlatform(probePlatform()) !== 'desktop',
    hardwareConcurrency: nav.hardwareConcurrency ?? 4,
    deviceMemory: nav.deviceMemory,
    maxTextureSize,
    gpu,
  };
}

export function createRenderer(canvas: HTMLCanvasElement, profile: GraphicsProfile): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: profile.antialias,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  renderer.autoClear = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  applyProfileToRenderer(renderer, profile);
  return renderer;
}

/**
 * three r18x removed PCFSoftShadowMap; PCF now filters with a Vogel disk whose size is
 * `shadow.radius`, so "soft" is PCF with a larger radius (see `shadowRadius`).
 */
const SHADOW_TYPES = {
  pcf: THREE.PCFShadowMap,
  pcfsoft: THREE.PCFShadowMap,
  vsm: THREE.VSMShadowMap,
} as const;

/** Shadow filter radius per softness setting (texels for PCF, blur radius for VSM). */
export function shadowRadius(type: 'pcf' | 'pcfsoft' | 'vsm'): number {
  return type === 'vsm' ? 4 : type === 'pcfsoft' ? 2.5 : 1;
}

export function applyProfileToRenderer(renderer: THREE.WebGLRenderer, profile: GraphicsProfile): void {
  renderer.shadowMap.enabled = profile.shadows;
  renderer.shadowMap.type = SHADOW_TYPES[profile.shadowType] ?? THREE.PCFShadowMap;
  renderer.shadowMap.needsUpdate = true;
}

/** Optional WebGPU availability (reported only; the game renders with WebGL2). */
export function webgpuAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

/**
 * Procedural environment map for image-based reflections (ULTRA / CINEMATIC or when
 * enabled): three.js' RoomEnvironment pre-filtered with PMREM. Code-generated, no files.
 */
export function createReflectionEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const tex = pmrem.fromScene(room, 0.04).texture;
  room.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    (m.material as THREE.Material | undefined)?.dispose?.();
  });
  pmrem.dispose();
  return tex;
}
