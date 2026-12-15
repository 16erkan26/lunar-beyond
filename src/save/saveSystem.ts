import { BUILD_VERSION } from '../core/config';
import { InteriorSim } from '../interior/interiorSim';
import { Copilot } from '../mission/copilot';
import { Simulation } from '../mission/simulation';
import { SurfaceSim } from '../surface/surfaceSim';
import { SAVE_FORMAT, SAVE_VERSION, validateSave, type SaveFile, type ValidationResult } from './schema';
import type { KeyValueStorage } from './storage';

export const SAVE_KEY = 'lunar-beyond.save.slot0';
/** Quick save slot (F5 / F9 on PC); same format as the main slot. */
export const QUICK_SAVE_KEY = 'lunar-beyond.save.quick';

export interface LoadedGame {
  sim: Simulation;
  copilot: Copilot;
  /** Null when the save predates the interior or the player never went inside. */
  interior: InteriorSim | null;
  /** Phase 3: surface exploration / base, null before landing. */
  surface: SurfaceSim | null;
  save: SaveFile;
}

export class SaveSystem {
  constructor(
    private readonly storage: KeyValueStorage,
    private readonly key: string = SAVE_KEY,
  ) {}

  createSaveFile(
    sim: Simulation,
    copilot: Copilot,
    interior: InteriorSim | null = null,
    now = new Date(),
    surface: SurfaceSim | null = null,
  ): SaveFile {
    return {
      format: SAVE_FORMAT,
      version: SAVE_VERSION,
      savedAt: now.toISOString(),
      build: BUILD_VERSION,
      simulation: sim.snapshot(),
      copilot: copilot.snapshot(),
      interior: interior ? interior.snapshot() : null,
      surface: surface ? surface.snapshot() : null,
    };
  }

  save(sim: Simulation, copilot: Copilot, interior: InteriorSim | null = null, surface: SurfaceSim | null = null): SaveFile {
    const file = this.createSaveFile(sim, copilot, interior, new Date(), surface);
    this.storage.setItem(this.key, JSON.stringify(file));
    return file;
  }

  hasSave(): boolean {
    return this.peek() !== null;
  }

  /** Returns the validated stored save without instantiating the simulation. */
  peek(): SaveFile | null {
    const raw = this.storage.getItem(this.key);
    if (!raw) return null;
    const r = SaveSystem.parse(raw);
    return r.ok ? r.save : null;
  }

  load(): LoadedGame | null {
    const save = this.peek();
    if (!save) return null;
    return SaveSystem.instantiate(save);
  }

  clear(): void {
    this.storage.removeItem(this.key);
  }

  exportString(): string | null {
    const save = this.peek();
    return save ? JSON.stringify(save, null, 2) : null;
  }

  /** Validates and stores an imported save. The stored copy is normalised to the current version. */
  importString(text: string): ValidationResult {
    const r = SaveSystem.parse(text);
    if (!r.ok) return r;
    try {
      SaveSystem.instantiate(r.save);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    this.storage.setItem(this.key, JSON.stringify(r.save));
    return r;
  }

  static parse(text: string): ValidationResult {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, error: 'invalid JSON' };
    }
    return validateSave(data);
  }

  static instantiate(save: SaveFile): LoadedGame {
    return {
      sim: Simulation.fromSnapshot(save.simulation),
      copilot: Copilot.fromSnapshot(save.copilot),
      interior: save.interior ? InteriorSim.fromSnapshot(save.interior) : null,
      surface: save.surface ? SurfaceSim.fromSnapshot(save.surface) : null,
      save,
    };
  }
}
