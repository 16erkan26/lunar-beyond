import type { TranslationKey, TranslationParams } from '../i18n/i18n';
import { formatNumber, t } from '../i18n/i18n';
import type { SurfaceEvent } from '../surface/surfaceSim';
import type { SimEvent } from './events';

export interface CopilotLine {
  /** Unique id of the utterance (used for de-duplication). */
  id: string;
  key: TranslationKey;
  params?: TranslationParams;
  /** 2 = critical (interrupts), 1 = important, 0 = info. */
  priority: 0 | 1 | 2;
}

export interface CopilotSnapshot {
  fired: string[];
}

interface Rule {
  key: TranslationKey;
  priority: 0 | 1 | 2;
  /** Identity for de-duplication; defaults to the key. */
  id?: string;
  /** If set, the line may repeat after this many seconds; otherwise it is said once per journey. */
  cooldown?: number;
  params?: TranslationParams;
}

/**
 * Event-driven copilot. Speaks only at significant moments; every line is said at most
 * once per journey unless it has an explicit cooldown (e.g. temperature warnings).
 */
export class Copilot {
  private fired = new Set<string>();
  private lastSpoken = new Map<string, number>();
  private clock = 0;

  tick(dt: number): void {
    this.clock += dt;
  }

  handle(e: SimEvent | SurfaceEvent): CopilotLine | null {
    const rule = this.ruleFor(e);
    if (!rule) return null;
    const id = rule.id ?? rule.key;
    if (rule.cooldown === undefined) {
      if (this.fired.has(id)) return null;
      this.fired.add(id);
    } else {
      const last = this.lastSpoken.get(id);
      if (last !== undefined && this.clock - last < rule.cooldown) return null;
      this.lastSpoken.set(id, this.clock);
    }
    return { id, key: rule.key, params: rule.params, priority: rule.priority };
  }

  private ruleFor(e: SimEvent | SurfaceEvent): Rule | null {
    switch (e.type) {
      case 'prep.start':
        return { key: 'copilot.prepStart', priority: 0 };
      case 'prep.step':
        return e.step === 'systems'
          ? { key: 'copilot.prepSystems', priority: 0 }
          : { key: 'copilot.prepArm', priority: 0 };
      case 'prep.complete':
        return { key: 'copilot.ready', priority: 1 };
      case 'countdown.start':
        return { key: 'copilot.countdownStart', priority: 1, cooldown: 30 };
      case 'deluge.on':
        return { key: 'copilot.deluge', priority: 0, cooldown: 30 };
      case 'engine.ignition':
        return e.onPad
          ? { key: 'copilot.ignition', priority: 1, cooldown: 30 }
          : { key: 'copilot.stageIgnition', priority: 1, id: `stageIgnition.${e.stage}`, params: { stage: e.stage } };
      case 'liftoff':
        return { key: 'copilot.liftoff', priority: 2 };
      case 'liftoff.insufficient':
        return {
          key: 'copilot.insufficientThrust',
          priority: 2,
          cooldown: 20,
          params: { twr: formatNumber(e.twr, 2) },
        };
      case 'countdown.abort':
        return { key: 'copilot.abort', priority: 2, cooldown: 10 };
      case 'maxq':
        return { key: 'copilot.maxq', priority: 0 };
      case 'fuel.low':
        return { key: 'copilot.fuelLow', priority: 1, id: `fuelLow.${e.stage}`, params: { stage: e.stage } };
      case 'stage.empty':
        return { key: 'copilot.stageEmpty', priority: 2, id: `stageEmpty.${e.stage}`, params: { stage: e.stage } };
      case 'stage.separated':
        return { key: 'copilot.separation', priority: 1, id: `separation.${e.stage}`, params: { stage: e.stage } };
      case 'engine.tempWarning':
        return {
          key: 'copilot.tempWarning',
          priority: 2,
          cooldown: 45,
          params: { temp: Math.round(e.temperature) },
        };
      case 'engine.failed':
        return { key: 'copilot.engineFailed', priority: 2, cooldown: 5, params: { stage: e.stage } };
      case 'engine.repaired':
        return { key: 'copilot.engineRepaired', priority: 2, cooldown: 5 };
      case 'engine.repairTooHot':
        return { key: 'copilot.engineTooHot', priority: 1, cooldown: 4, params: { temp: Math.round(e.temperature) } };
      case 'space.reached':
        return { key: 'copilot.space', priority: 1 };
      case 'orbit.achieved':
        return { key: 'copilot.orbit', priority: 2, params: { ap: e.apoapsisKm, pe: e.periapsisKm } };
      case 'vehicle.destroyed':
        return { key: 'copilot.destroyed', priority: 2 };
      // ---- Phase 2
      case 'voyage.parkingOrbit':
        return { key: 'copilot.parkingOrbit', priority: 1 };
      case 'tli.windowSoon':
        // Once per parking-orbit revolution at most (a revolution takes ~88 game minutes).
        return { key: 'copilot.windowSoon', priority: 1, cooldown: 600, params: { s: Math.round(e.seconds) } };
      case 'tli.windowOpen':
        return { key: 'copilot.windowOpen', priority: 2, cooldown: 600 };
      case 'tli.windowMissed':
        return { key: 'copilot.windowMissed', priority: 1 };
      case 'tli.start':
        return e.onWindow ? { key: 'copilot.tliStart', priority: 1 } : { key: 'copilot.tliStartLate', priority: 1 };
      case 'tli.complete':
        return { key: 'copilot.tliComplete', priority: 2 };
      case 'tli.aborted':
        return { key: 'copilot.tliAborted', priority: 2 };
      case 'voyage.disturbance':
        return { key: 'copilot.disturbance', priority: 1 };
      case 'course.deviation':
        return {
          key: 'copilot.deviation',
          priority: 2,
          id: `deviation.${e.n}`,
          params: { km: formatNumber(e.deviationKm, 0), dv: formatNumber(e.dv, 1) },
        };
      case 'course.corrected':
        return { key: 'copilot.corrected', priority: 1, id: `corrected.${e.n}` };
      case 'soi.enter':
        return { key: 'copilot.soi', priority: 1 };
      case 'approach.prep':
        return { key: 'copilot.approachPrep', priority: 2 };
      case 'approach.systemsTest':
        return e.passed
          ? { key: 'copilot.systemsPassed', priority: 1, id: 'systemsTest.passed' }
          : { key: 'copilot.systemsFailed', priority: 2, cooldown: 30 };
      case 'approach.checklistComplete':
        return { key: 'copilot.checklistDone', priority: 1 };
      case 'approach.arrived':
        return { key: 'copilot.arrived', priority: 2 };
      case 'systems.failure':
        return { key: 'copilot.coolantFailure', priority: 2 };
      case 'systems.warning':
        return { key: 'copilot.coolantWarning', priority: 1, params: { temp: Math.round(e.value) } };
      case 'systems.critical':
        return { key: 'copilot.coolantCritical', priority: 2 };
      case 'systems.repaired':
        return { key: 'copilot.coolantRepaired', priority: 1 };
      // ---- Phase 3: orbit insertion
      case 'loi.windowSoon':
        return { key: 'copilot.loiWindowSoon', priority: 1, params: { s: Math.round(e.seconds), dv: formatNumber(e.dv, 0) } };
      case 'loi.start':
        return { key: 'copilot.loiStart', priority: 1 };
      case 'loi.missed':
        return { key: 'copilot.loiMissed', priority: 2 };
      case 'loi.aborted':
        return { key: 'copilot.loiAborted', priority: 2, cooldown: 60 };
      case 'loi.fuelOut':
        return { key: 'copilot.loiFuelOut', priority: 2 };
      case 'loi.complete':
        return { key: 'copilot.loiComplete', priority: 2, params: { peri: e.periKm, apo: e.apoKm } };
      case 'lunar.escape':
        return { key: 'copilot.lunarEscape', priority: 2 };
      case 'descent.start':
        return e.method === 'auto'
          ? { key: 'copilot.descentAuto', priority: 1, id: 'descent.start' }
          : { key: 'copilot.descentManual', priority: 1, id: 'descent.start' };
      // ---- Phase 3: autopilot explains itself
      case 'ap.doiWait':
        return { key: 'copilot.apDoiWait', priority: 0, params: { m: e.minutes } };
      case 'ap.doi':
        return { key: 'copilot.apDoi', priority: 1 };
      case 'ap.doiDone':
        return { key: 'copilot.apDoiDone', priority: 0, params: { peri: e.periKm } };
      case 'ap.pdi':
        return { key: 'copilot.apPdi', priority: 1, params: { km: e.distanceKm } };
      case 'ap.gear':
        return { key: 'copilot.apGear', priority: 0 };
      case 'ap.approach':
        return { key: 'copilot.apApproach', priority: 1, params: { alt: formatNumber(e.altitude, 0) } };
      case 'ap.redesignate':
        return { key: 'copilot.apRedesignate', priority: 1, params: { m: e.meters, dir: t(`dir.${e.dir}`) } };
      case 'ap.terminal':
        return { key: 'copilot.apTerminal', priority: 1 };
      case 'ap.contact':
        return { key: 'copilot.apContact', priority: 2 };
      case 'ap.handover':
        return { key: 'copilot.apHandover', priority: 2 };
      case 'ap.fuelCritical':
        return { key: 'copilot.apFuelCritical', priority: 2 };
      case 'ap.resume':
        return { key: 'copilot.apResume', priority: 1 };
      // ---- Phase 3: lander
      case 'lander.control':
        return e.mode === 'manual' ? { key: 'copilot.takeover', priority: 1 } : null;
      case 'lander.gear':
        return e.deployed ? { key: 'copilot.gearDown', priority: 0 } : { key: 'copilot.gearUp', priority: 1 };
      case 'lander.fuelLow':
        return { key: 'copilot.landerFuelLow', priority: 1 };
      case 'lander.fuelOut':
        return { key: 'copilot.landerFuelOut', priority: 2 };
      case 'lander.legBottom':
        return { key: 'copilot.legBottom', priority: 1 };
      case 'lander.landed': {
        const keys = {
          soft: 'copilot.landedSoft',
          hard: 'copilot.landedHard',
          tipped: 'copilot.landedTipped',
          fuelOut: 'copilot.landedFuelOut',
          crash: 'copilot.landedCrash',
        } as const;
        return { key: keys[e.outcome], priority: 2, id: 'lander.landed' };
      }
      // ---- Phase 3: surface
      case 'airlock.depress':
        return { key: 'copilot.airlockDepress', priority: 0 };
      case 'airlock.open':
        return { key: 'copilot.airlockOpen', priority: 0 };
      case 'airlock.repress':
        return { key: 'copilot.airlockRepress', priority: 0 };
      case 'airlock.closed':
        return { key: 'copilot.airlockClosed', priority: 0 };
      case 'suit.o2': {
        const keys = { 30: 'copilot.suitO2_30', 15: 'copilot.suitO2_15', 5: 'copilot.suitO2_5' } as const;
        // A warning per level per EVA (the levels re-arm after a refill).
        return { key: keys[e.level], priority: e.level === 30 ? 1 : 2, cooldown: 120 };
      }
      case 'suit.o2Depleted':
        return { key: 'copilot.suitDepleted', priority: 2 };
      case 'suit.refilled':
        return { key: 'copilot.suitRefilled', priority: 0 };
      case 'sample.discovered':
        return { key: 'copilot.sampleDiscovered', priority: 0, id: `sampleFound.${e.sample}`, params: { kind: t(`sample.${e.sample}`) } };
      case 'sample.collected':
        return {
          key: 'copilot.sampleCollected',
          priority: 0,
          id: `sample.${e.id}`,
          params: { kg: e.kg, kind: t(`sample.${e.sample}`) },
        };
      case 'equipment.deployed': {
        const keys = {
          flag: 'copilot.equipmentFlag',
          seismometer: 'copilot.equipmentSeismometer',
          reflector: 'copilot.equipmentReflector',
        } as const;
        return { key: keys[e.kind], priority: 1 };
      }
      case 'science.seismic':
        return { key: 'copilot.scienceSeismic', priority: 1 };
      case 'science.reflector':
        return { key: 'copilot.scienceReflector', priority: 1 };
      case 'eva.shade':
        return e.shade ? { key: 'copilot.evaShade', priority: 0 } : null;
      case 'eva.rangeLimit':
        return { key: 'copilot.evaRange', priority: 1 };
      case 'base.placed':
        return { key: 'copilot.basePlaced', priority: 0 };
      case 'base.built':
        return { key: 'copilot.baseBuilt', priority: 1, id: `built.${e.id}`, params: { module: t(`module.${e.kind}`) } };
      case 'base.objective': {
        const keys = {
          habitat: 'copilot.objHabitat',
          power: 'copilot.objPower',
          lab: 'copilot.objLab',
          comms: 'copilot.objComms',
        } as const;
        return { key: keys[e.id], priority: 2 };
      }
      case 'base.complete':
        return { key: 'copilot.baseComplete', priority: 2 };
      case 'base.warning': {
        const keys = {
          powerDeficit: 'copilot.warnPower',
          o2Low: 'copilot.warnO2',
          waterLow: 'copilot.warnWater',
          habitatBlocked: 'copilot.warnHabitat',
        } as const;
        return { key: keys[e.warning], priority: 1, cooldown: 180 };
      }
      case 'base.unpowered':
        return { key: 'copilot.unpowered', priority: 1, id: `unpowered.${e.kind}`, cooldown: 120, params: { module: t(`module.${e.kind}`) } };
      default:
        return null;
    }
  }

  /** Warn once per countdown if the player is about to ignite at a throttle that cannot lift off. */
  lowThrottleWarning(): CopilotLine | null {
    const id = 'lowThrottleIgnition';
    const last = this.lastSpoken.get(id);
    if (last !== undefined && this.clock - last < 30) return null;
    this.lastSpoken.set(id, this.clock);
    return { id, key: 'copilot.lowThrottleIgnition', priority: 1 };
  }

  /** A line triggered by the game rather than the simulation (said once per journey). */
  once(id: string, key: TranslationKey, priority: 0 | 1 | 2 = 1): CopilotLine | null {
    if (this.fired.has(id)) return null;
    this.fired.add(id);
    return { id, key, priority };
  }

  snapshot(): CopilotSnapshot {
    return { fired: [...this.fired] };
  }

  static fromSnapshot(s: CopilotSnapshot): Copilot {
    const c = new Copilot();
    s.fired.forEach((f) => c.fired.add(f));
    return c;
  }
}
