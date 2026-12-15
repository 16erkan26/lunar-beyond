/**
 * Render-side preferences that many objects read at build or update time. Set by the
 * game from the settings / graphics profile; plain module state (no three.js).
 */
export const renderPrefs = {
  /** Accessibility: no camera shake, gentler motion. */
  reducedMotion: false,
  /** Procedural canvas texture resolution multiplier (texture quality). */
  textureScale: 1,
  /** Anisotropic filtering samples for procedural textures. */
  anisotropy: 4,
};
