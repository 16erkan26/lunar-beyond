import type { AudioEngine } from './audioEngine';

/** Looping noise source → filter → gain; parameters driven every frame. */
class NoiseVoice {
  readonly gain: GainNode;
  readonly filter: BiquadFilterNode;
  private readonly src: AudioBufferSourceNode;

  constructor(ctx: AudioContext, out: AudioNode, buffer: AudioBuffer, type: BiquadFilterType, freq: number, q = 0.7) {
    this.src = ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = type;
    this.filter.frequency.value = freq;
    this.filter.Q.value = q;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.src.connect(this.filter).connect(this.gain).connect(out);
    this.src.start(ctx.currentTime + Math.random() * 0.5);
  }

  stop(): void {
    try {
      this.src.stop();
    } catch {
      /* already stopped */
    }
    this.gain.disconnect();
  }
}

/**
 * Rocket engine: low brown-noise roar + filtered crackle with random amplitude
 * modulation + sub-bass rumble oscillator.
 */
export class EngineSound {
  private readonly roar: NoiseVoice;
  private readonly crackle: NoiseVoice;
  private readonly sub: OscillatorNode;
  private readonly subGain: GainNode;
  private readonly crackleAM: GainNode;

  constructor(private readonly ctx: AudioContext, out: AudioNode, engine: AudioEngine) {
    this.roar = new NoiseVoice(ctx, out, engine.noiseBuffer(true)!, 'lowpass', 300, 0.5);
    this.crackleAM = ctx.createGain();
    this.crackleAM.connect(out);
    this.crackle = new NoiseVoice(ctx, this.crackleAM, engine.noiseBuffer(false)!, 'bandpass', 1200, 0.6);
    this.sub = ctx.createOscillator();
    this.sub.type = 'sine';
    this.sub.frequency.value = 38;
    this.subGain = ctx.createGain();
    this.subGain.gain.value = 0;
    this.sub.connect(this.subGain).connect(out);
    this.sub.start();
  }

  /**
   * @param level thrust level 0..1
   * @param air how much sound reaches the listener (1 = dense air, 0 = vacuum)
   * @param cabin true when listening from inside (structure-borne, muffled)
   */
  update(level: number, air: number, cabin: boolean): void {
    const t = this.ctx.currentTime;
    const carried = cabin ? 0.45 + 0.3 * air : air;
    const loud = level * carried;
    this.roar.gain.gain.setTargetAtTime(loud * 0.9, t, 0.08);
    this.roar.filter.frequency.setTargetAtTime(cabin ? 140 + 120 * level : 180 + 600 * level * air, t, 0.1);
    const crackleLevel = cabin ? 0 : loud * 0.35;
    this.crackle.gain.gain.setTargetAtTime(crackleLevel, t, 0.05);
    this.crackleAM.gain.setTargetAtTime(0.4 + Math.random() * 0.9, t, 0.015);
    this.subGain.gain.setTargetAtTime(level * (cabin ? 0.5 : 0.3 * air), t, 0.1);
    this.sub.frequency.setTargetAtTime(32 + 10 * level + Math.random() * 3, t, 0.05);
  }

  stop(): void {
    this.roar.stop();
    this.crackle.stop();
    try {
      this.sub.stop();
    } catch {
      /* noop */
    }
    this.subGain.disconnect();
  }
}

/** Rushing water of the deluge system. */
export class WaterSound {
  private readonly voice: NoiseVoice;
  constructor(private readonly ctx: AudioContext, out: AudioNode, engine: AudioEngine) {
    this.voice = new NoiseVoice(ctx, out, engine.noiseBuffer(false)!, 'bandpass', 1800, 0.4);
  }
  update(flow: number, proximity: number): void {
    this.voice.gain.gain.setTargetAtTime(flow * proximity * 0.22, this.ctx.currentTime, 0.2);
  }
  stop(): void {
    this.voice.stop();
  }
}

/** Soft evolving pad for the main menu. */
export class MenuAmbience {
  private readonly oscs: OscillatorNode[] = [];
  private readonly gain: GainNode;
  constructor(private readonly ctx: AudioContext, out: AudioNode) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.connect(this.gain).connect(out);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 350;
    lfo.connect(lfoGain).connect(filter.frequency);
    lfo.start();
    this.oscs.push(lfo);
    for (const [f, type] of [
      [110, 'sawtooth'],
      [110.6, 'sawtooth'],
      [164.8, 'triangle'],
      [220.4, 'triangle'],
      [55, 'sine'],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = type === 'sawtooth' ? 0.05 : 0.08;
      o.connect(g).connect(filter);
      o.start();
      this.oscs.push(o);
    }
  }
  setActive(on: boolean): void {
    this.gain.gain.setTargetAtTime(on ? 0.35 : 0, this.ctx.currentTime, on ? 1.5 : 0.4);
  }
  stop(): void {
    this.oscs.forEach((o) => {
      try {
        o.stop();
      } catch {
        /* noop */
      }
    });
    this.gain.disconnect();
  }
}

/** One-shot synthesised cues. */
export class Cues {
  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
    private readonly engine: AudioEngine,
  ) {}

  beep(freq = 880, dur = 0.12, vol = 0.25): void {
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  click(): void {
    this.beep(1400, 0.05, 0.12);
  }

  /** Two-tone caution alarm. */
  alarm(): void {
    for (let i = 0; i < 3; i++) {
      setTimeout(() => this.beep(i % 2 ? 660 : 990, 0.16, 0.22), i * 190);
    }
  }

  /** Pyrotechnic separation bang + low thump. */
  pyro(vol = 0.8): void {
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.engine.noiseBuffer(false);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(4000, t);
    f.frequency.exponentialRampToValueAtTime(200, t + 0.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    src.connect(f).connect(g).connect(this.out);
    src.start(t);
    src.stop(t + 0.7);
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.35);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(vol * 0.8, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(og).connect(this.out);
    o.start(t);
    o.stop(t + 0.45);
  }

  /** Clamp release / mechanical clunk. */
  clunk(): void {
    this.pyro(0.35);
  }
}

/**
 * Crew-compartment ambience: air circulation (filtered noise), electrical hum (two
 * low sines with slow beating) and the coffee machine's gurgle. All synthesised.
 */
export class CabinAmbience {
  private readonly air: NoiseVoice;
  private readonly humGain: GainNode;
  private readonly hums: OscillatorNode[] = [];
  private readonly coffee: NoiseVoice;
  private readonly coffeeAM: GainNode;
  private level = 0;

  constructor(private readonly ctx: AudioContext, out: AudioNode, engine: AudioEngine) {
    this.air = new NoiseVoice(ctx, out, engine.noiseBuffer(false)!, 'bandpass', 520, 0.35);
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.humGain.connect(out);
    for (const [f, v] of [
      [100, 0.5],
      [100.7, 0.35],
      [200.3, 0.15],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = v;
      o.connect(g).connect(this.humGain);
      o.start();
      this.hums.push(o);
    }
    this.coffeeAM = ctx.createGain();
    this.coffeeAM.gain.value = 0;
    this.coffeeAM.connect(out);
    this.coffee = new NoiseVoice(ctx, this.coffeeAM, engine.noiseBuffer(false)!, 'bandpass', 900, 3);
    this.coffee.gain.gain.value = 1;
  }

  /**
   * @param level 0 (outside) .. 1 (inside the cabin)
   * @param stress 0..1 extra fan noise (coolant fault)
   * @param brewing coffee machine running (and how close the listener is, 0..1)
   */
  update(level: number, stress: number, brewing: number): void {
    const t = this.ctx.currentTime;
    this.level = level;
    this.air.gain.gain.setTargetAtTime(level * (0.05 + 0.04 * stress), t, 0.3);
    this.air.filter.frequency.setTargetAtTime(520 + 260 * stress, t, 0.5);
    this.humGain.gain.setTargetAtTime(level * 0.018, t, 0.3);
    const gurgle = brewing * this.level * (0.12 + Math.random() * 0.18);
    this.coffeeAM.gain.setTargetAtTime(gurgle, t, 0.02);
    this.coffee.filter.frequency.setTargetAtTime(700 + Math.random() * 500, t, 0.03);
  }

  stop(): void {
    this.air.stop();
    this.coffee.stop();
    this.hums.forEach((o) => {
      try {
        o.stop();
      } catch {
        /* noop */
      }
    });
    this.humGain.disconnect();
  }
}

/** Short filtered-noise burst helper for interior one-shots. */
function burst(
  ctx: AudioContext,
  out: AudioNode,
  buffer: AudioBuffer,
  type: BiquadFilterType,
  f0: number,
  f1: number,
  dur: number,
  vol: number,
  delay = 0,
): void {
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.01, dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random());
  src.stop(t + dur + 0.05);
}

/** Interior one-shots: footsteps, doors, impacts, grabs and the coffee "done" chime. */
export class InteriorCues {
  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
    private readonly engine: AudioEngine,
    private readonly cues: Cues,
  ) {}

  private get noise(): AudioBuffer {
    return this.engine.noiseBuffer(false)!;
  }

  footstep(): void {
    // Boot on a metal deck plate: low thud + small ring.
    burst(this.ctx, this.out, this.noise, 'lowpass', 500 + Math.random() * 200, 120, 0.09, 0.22);
    this.cues.beep(310 + Math.random() * 40, 0.05, 0.015);
  }

  door(open: boolean): void {
    burst(this.ctx, this.out, this.noise, 'bandpass', open ? 900 : 1600, open ? 1600 : 700, 0.55, 0.09);
    burst(this.ctx, this.out, this.noise, 'lowpass', 300, 80, 0.12, 0.25, 0.55);
  }

  /** Object impact; loudness and pitch from speed and mass. */
  impact(speed: number, mass: number): void {
    const vol = Math.min(0.5, 0.05 + speed * 0.08) * Math.min(1, 0.4 + mass * 0.3);
    const f = 2600 / Math.sqrt(Math.max(0.2, mass));
    burst(this.ctx, this.out, this.noise, 'bandpass', f, f * 0.5, 0.12, vol);
  }

  grab(): void {
    burst(this.ctx, this.out, this.noise, 'highpass', 2500, 1800, 0.05, 0.06);
  }

  velcro(): void {
    // Velcro rip: rough high-passed noise with stutter.
    for (let i = 0; i < 4; i++) burst(this.ctx, this.out, this.noise, 'highpass', 3000, 2200, 0.04, 0.07, i * 0.035);
  }

  coffeeStart(): void {
    this.cues.beep(1046, 0.08, 0.08);
  }

  coffeeDone(): void {
    this.cues.beep(1318, 0.1, 0.1);
    setTimeout(() => this.cues.beep(1760, 0.16, 0.1), 140);
  }

  alarm(): void {
    this.cues.alarm();
  }
}

/**
 * Lunar surface sound (Phase 3). There is no air outside, so everything is what the
 * astronaut hears inside the suit: breathing, the ventilation fan, body-conducted boot
 * thuds and scrapes, the airlock's air flow, and construction as muffled clunks heard
 * over the radio link. Lander contact is a structure-borne thud.
 */
export class SurfaceSounds {
  private readonly breath: NoiseVoice;
  private readonly fan: NoiseVoice;
  private readonly hiss: NoiseVoice;
  private phase = 0;
  private hissLevel = 0;
  private hissTarget = 0;

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
    private readonly engine: AudioEngine,
    private readonly cues: Cues,
  ) {
    const white = engine.noiseBuffer(false)!;
    this.breath = new NoiseVoice(ctx, out, white, 'bandpass', 700, 0.9);
    this.fan = new NoiseVoice(ctx, out, engine.noiseBuffer(true)!, 'lowpass', 420, 0.6);
    this.hiss = new NoiseVoice(ctx, out, white, 'highpass', 2600, 0.5);
  }

  private get noise(): AudioBuffer {
    return this.engine.noiseBuffer(false)!;
  }

  /**
   * @param suited 0..1 helmet on (EVA or airlock)
   * @param exertion 0..1 (idle .. loping/jumping) — faster, louder breathing
   * @param o2Low true below 15 % (shallow, faster breaths)
   */
  update(dt: number, suited: number, exertion: number, o2Low: boolean): void {
    const t = this.ctx.currentTime;
    const rate = (0.22 + 0.25 * exertion + (o2Low ? 0.2 : 0)) * Math.PI * 2;
    this.phase += dt * rate;
    // Inhale (rising band) / exhale (falling, louder) shaped by the phase.
    const s = Math.sin(this.phase);
    const env = Math.pow(Math.max(0, s), 1.5) * 0.8 + Math.pow(Math.max(0, -s), 2) * 0.55;
    this.breath.gain.gain.setTargetAtTime(suited * env * (0.05 + 0.06 * exertion), t, 0.05);
    this.breath.filter.frequency.setTargetAtTime(s > 0 ? 900 + 300 * s : 500 + 200 * -s, t, 0.08);
    this.fan.gain.gain.setTargetAtTime(suited * 0.035, t, 0.3);
    this.hissLevel += (this.hissTarget - this.hissLevel) * Math.min(1, dt * 0.8);
    this.hiss.gain.gain.setTargetAtTime(this.hissLevel * 0.12, t, 0.1);
  }

  silence(): void {
    const t = this.ctx.currentTime;
    this.breath.gain.gain.setTargetAtTime(0, t, 0.05);
    this.fan.gain.gain.setTargetAtTime(0, t, 0.05);
    this.hissTarget = 0;
    this.hissLevel = 0;
    this.hiss.gain.gain.setTargetAtTime(0, t, 0.05);
  }

  /** Airlock: air rushing out (depress) or in (repress); fades by itself. */
  airlock(depress: boolean): void {
    this.hissLevel = depress ? 1 : 0.2;
    this.hissTarget = depress ? 0 : 1;
    burst(this.ctx, this.out, this.noise, 'lowpass', 220, 90, 0.25, 0.3);
  }

  airlockDone(): void {
    this.hissTarget = 0;
    burst(this.ctx, this.out, this.noise, 'lowpass', 260, 80, 0.2, 0.25);
  }

  /** Boot on regolith, felt through the suit: soft, low, no ring. */
  footstep(): void {
    burst(this.ctx, this.out, this.noise, 'lowpass', 260 + Math.random() * 80, 70, 0.14, 0.12);
    burst(this.ctx, this.out, this.noise, 'bandpass', 1400, 900, 0.06, 0.012);
  }

  land(speed: number): void {
    burst(this.ctx, this.out, this.noise, 'lowpass', 200, 60, 0.22, Math.min(0.35, 0.1 + speed * 0.08));
  }

  scrape(): void {
    for (let i = 0; i < 3; i++) burst(this.ctx, this.out, this.noise, 'bandpass', 1800, 1100, 0.12, 0.03, i * 0.16);
  }

  /** Construction over the radio: band-limited clunks and a tool whine. */
  construction(): void {
    for (let i = 0; i < 3; i++) burst(this.ctx, this.out, this.noise, 'bandpass', 700, 400, 0.1, 0.06, i * 0.22);
    this.cues.beep(520, 0.25, 0.02);
  }

  built(): void {
    this.cues.beep(784, 0.12, 0.06);
    setTimeout(() => this.cues.beep(1046, 0.18, 0.06), 140);
  }

  /** Landing-leg contact (structure-borne). */
  contact(strength: number): void {
    burst(this.ctx, this.out, this.noise, 'lowpass', 160, 45, 0.5, Math.min(0.6, 0.15 + strength * 0.12));
  }

  bottom(): void {
    burst(this.ctx, this.out, this.noise, 'lowpass', 400, 60, 0.3, 0.45);
    burst(this.ctx, this.out, this.noise, 'bandpass', 2200, 800, 0.2, 0.08);
  }

  gear(): void {
    for (let i = 0; i < 4; i++) burst(this.ctx, this.out, this.noise, 'bandpass', 600, 350, 0.08, 0.05, 0.6 + i * 0.9);
  }
}
