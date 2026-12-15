import type { InteriorEvent } from '../interior/interiorSim';
import type { SimEvent } from '../mission/events';
import type { Telemetry } from '../mission/simulation';
import { AudioEngine } from './audioEngine';
import type { SurfaceEvent } from '../surface/surfaceSim';
import { CabinAmbience, Cues, EngineSound, InteriorCues, MenuAmbience, SurfaceSounds, WaterSound } from './sounds';

/** Maps simulation state and events to sound. Owns all continuous voices. */
export class GameAudio {
  readonly engine = new AudioEngine();
  private engineSound: EngineSound | null = null;
  private water: WaterSound | null = null;
  private menu: MenuAmbience | null = null;
  private cues: Cues | null = null;
  private cabin: CabinAmbience | null = null;
  private interiorCues: InteriorCues | null = null;
  private surface: SurfaceSounds | null = null;
  private menuActive = true;

  constructor() {
    this.engine.onReady(() => {
      const ctx = this.engine.ctx!;
      const out = this.engine.sfx!;
      this.engineSound = new EngineSound(ctx, out, this.engine);
      this.water = new WaterSound(ctx, out, this.engine);
      this.menu = new MenuAmbience(ctx, this.engine.music!);
      this.menu.setActive(this.menuActive);
      this.cues = new Cues(ctx, out, this.engine);
      this.cabin = new CabinAmbience(ctx, out, this.engine);
      this.interiorCues = new InteriorCues(ctx, out, this.engine, this.cues);
      this.surface = new SurfaceSounds(ctx, out, this.engine, this.cues);
    });
  }

  unlock(): void {
    this.engine.unlock();
  }

  setMenu(active: boolean): void {
    this.menuActive = active;
    this.menu?.setActive(active);
    if (active) this.silenceFlight();
  }

  silenceFlight(): void {
    this.engineSound?.update(0, 0, false);
    this.water?.update(0, 0);
    this.cabin?.update(0, 0, 0);
    this.surface?.silence();
  }

  /**
   * Lander engine during the descent. In vacuum only the structure-borne rumble exists,
   * so it is always heard "from the cabin" (muffled), never as an outside roar.
   */
  updateLander(level: number): void {
    this.engineSound?.update(level, 0, true);
    this.water?.update(0, 0);
  }

  /** Suit sounds (breathing, fan) while the helmet is on. */
  updateSuit(dt: number, suited: number, exertion: number, o2Low: boolean): void {
    this.surface?.update(dt, suited, exertion, o2Low);
  }

  onSurfaceEvent(e: SurfaceEvent): void {
    const s = this.surface;
    const c = this.cues;
    if (!s || !c) return;
    switch (e.type) {
      case 'airlock.depress':
        s.airlock(true);
        break;
      case 'airlock.repress':
        s.airlock(false);
        break;
      case 'airlock.open':
      case 'airlock.closed':
        s.airlockDone();
        break;
      case 'eva.footstep':
        s.footstep();
        break;
      case 'eva.land':
        s.land(e.speed);
        break;
      case 'sample.collected':
      case 'resource.gathered':
        s.scrape();
        break;
      case 'base.placed':
        s.construction();
        break;
      case 'base.built':
      case 'base.objective':
        s.built();
        break;
      case 'suit.o2':
        if (e.level <= 15) c.alarm();
        else c.beep(880, 0.15, 0.12);
        break;
      case 'suit.o2Depleted':
      case 'base.warning':
        c.alarm();
        break;
      case 'equipment.deployed':
      case 'science.seismic':
      case 'science.reflector':
      case 'sample.discovered':
        c.beep(1175, 0.1, 0.06);
        break;
      default:
        break;
    }
  }

  /**
   * Cabin ambience. Outside the ship there is no sound in vacuum, so this is only
   * audible from the interior and (quietly) the cockpit camera.
   * @param inside 0..1 how "inside" the listener is
   * @param brewing coffee machine running, scaled by proximity 0..1
   */
  updateCabin(inside: number, coolantFault: boolean, brewing: number): void {
    this.cabin?.update(inside, coolantFault ? 1 : 0, brewing);
  }

  onInteriorEvent(e: InteriorEvent): void {
    const c = this.interiorCues;
    if (!c) return;
    switch (e.type) {
      case 'footstep':
        c.footstep();
        break;
      case 'door':
        c.door(e.open);
        break;
      case 'impact':
        c.impact(e.speed, e.mass);
        break;
      case 'grab':
      case 'pickup':
      case 'drop':
        c.grab();
        break;
      case 'attach':
        c.velcro();
        break;
      case 'coffeeStart':
        c.coffeeStart();
        break;
      case 'coffeeDone':
        c.coffeeDone();
        break;
      default:
        break;
    }
  }

  click(): void {
    this.cues?.click();
  }

  updateFlight(tel: Telemetry, deluge: number, cabin: boolean): void {
    const air = Math.min(1, tel.pressureRatio * 1.5);
    this.engineSound?.update(tel.engineLevel, air, cabin);
    const proximity = Math.max(0, 1 - tel.altitude / 500);
    this.water?.update(deluge, proximity * (cabin ? 0.3 : 1));
  }

  onEvent(e: SimEvent): void {
    const c = this.cues;
    if (!c) return;
    switch (e.type) {
      case 'countdown.tick':
        c.beep(e.t === 0 ? 1320 : 880, e.t === 0 ? 0.35 : 0.12, 0.2);
        break;
      case 'clamps.release':
        c.clunk();
        break;
      case 'stage.separated':
        c.pyro();
        break;
      case 'systems.failure':
      case 'systems.critical':
      case 'course.deviation':
      case 'tli.windowOpen':
      case 'stage.empty':
      case 'engine.tempWarning':
      case 'engine.failed':
      case 'liftoff.insufficient':
        c.alarm();
        break;
      case 'vehicle.destroyed':
        c.pyro(1);
        break;
      case 'lander.contact':
        this.surface?.contact(e.speed);
        break;
      case 'lander.legBottom':
        this.surface?.bottom();
        break;
      case 'lander.gear':
        this.surface?.gear();
        break;
      case 'lander.fuelLow':
      case 'lander.fuelOut':
      case 'ap.fuelCritical':
      case 'loi.missed':
      case 'lunar.escape':
        c.alarm();
        break;
      case 'lander.landed':
      case 'loi.complete':
        c.beep(660, 0.2, 0.2);
        setTimeout(() => c.beep(990, 0.3, 0.2), 220);
        break;
      case 'approach.arrived':
      case 'tli.complete':
      case 'orbit.achieved':
        c.beep(660, 0.2, 0.2);
        setTimeout(() => c.beep(990, 0.3, 0.2), 220);
        break;
      default:
        break;
    }
  }

  setBusVolumes(sfx: number, music: number): void {
    this.engine.setBusVolume('sfx', sfx);
    this.engine.setBusVolume('music', music);
  }

  setVolume(v: number): void {
    this.engine.setVolume(v);
  }

  suspend(): void {
    this.engine.suspend();
  }

  resume(): void {
    this.engine.resume();
  }
}
