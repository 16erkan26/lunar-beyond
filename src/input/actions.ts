/** Discrete player intents. Every input device maps onto these. */
export type Action =
  | 'throttleMax'
  | 'throttleCut'
  | 'stage'
  | 'toggleCamera'
  | 'pause'
  | 'startCountdown'
  | 'abort'
  | 'guidanceAuto'
  // Phase 2
  | 'toggleInterior'
  | 'nav'
  | 'burn'
  | 'cutoff'
  | 'interact'
  | 'drop'
  | 'throw'
  // Phase 3: landing and surface
  | 'gear'
  | 'sas'
  | 'takeover'
  | 'jump'
  | 'build'
  | 'equipment'
  | 'rotate'
  | 'status'
  | 'cancel'
  // Phase 4: PC
  /** Pick up when empty-handed, drop when holding (interior). */
  | 'grab'
  | 'quickSave'
  | 'quickLoad'
  /** Performance overlay on/off. */
  | 'togglePerf'
  // Auto mission and navigation aids
  /** Whole-mission autopilot on/off. */
  | 'missionAuto'
  /** External camera turns towards the Moon. */
  | 'lookMoon'
  /** Cycles the time acceleration (1× → 2× → 5× → 8× → 20× → 50×). */
  | 'timeWarp'
  /** Restarts a failed engine once it has cooled. */
  | 'repairEngine';

/**
 * Which control set is live. The same physical key can mean different things per
 * context (W = throttle in flight, walk forward inside the ship).
 */
export type InputContext = 'flight' | 'interior' | 'lander' | 'eva';

/** Continuous player intents. */
export interface AxisState {
  /** Throttle change request in fraction-per-second (-1..1), e.g. from held keys or triggers. */
  throttleRate: number;
  /** One-off throttle change this frame (mouse wheel notches), fraction. */
  throttleStep: number;
  /** Absolute throttle set this frame (e.g. touch slider), or null. */
  throttleAbsolute: number | null;
  /** Pitch input -1..1. */
  pitch: number;
  /** Camera look deltas (normalised: 1 = a full-width drag). */
  lookX: number;
  lookY: number;
  /** Zoom delta (positive = zoom out). */
  zoom: number;
  /**
   * Movement axes, each −1..1. Interior: strafe (right +), forward (+), up (+).
   * Lander: roll (right +), pitch (forward +), yaw (right +). EVA: strafe, forward, lope.
   */
  moveX: number;
  moveY: number;
  moveUp: number;
}

export interface InputFrame extends AxisState {
  actions: Action[];
}
