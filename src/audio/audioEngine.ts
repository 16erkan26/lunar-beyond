/**
 * Thin Web Audio wrapper. The context is created lazily and resumed on the first user
 * gesture (required by iOS Safari). All sounds are synthesised; no audio files.
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  /** Effects bus (engine, cues, ambience, footsteps …) → master. */
  sfx: GainNode | null = null;
  /** Music bus (menu pad) → master. */
  music: GainNode | null = null;
  private busLevels = { sfx: 1, music: 0.7 };
  private noise: AudioBuffer | null = null;
  private brown: AudioBuffer | null = null;
  private volume = 0.8;
  private readonly readyCallbacks: (() => void)[] = [];

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Call from a user gesture handler (touchend / click / keydown). */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      this.sfx = this.ctx.createGain();
      this.sfx.gain.value = this.busLevels.sfx;
      this.sfx.connect(this.master);
      this.music = this.ctx.createGain();
      this.music.gain.value = this.busLevels.music;
      this.music.connect(this.master);
      this.noise = this.makeNoise(false);
      this.brown = this.makeNoise(true);
      this.readyCallbacks.splice(0).forEach((cb) => cb());
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  onReady(cb: () => void): void {
    if (this.ctx) cb();
    else this.readyCallbacks.push(cb);
  }

  suspend(): void {
    if (this.ctx?.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  setBusVolume(bus: 'sfx' | 'music', v: number): void {
    this.busLevels[bus] = v;
    const node = bus === 'sfx' ? this.sfx : this.music;
    if (node && this.ctx) node.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  noiseBuffer(brown = false): AudioBuffer | null {
    return brown ? this.brown : this.noise;
  }

  private makeNoise(brown: boolean): AudioBuffer {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else {
        d[i] = w;
      }
    }
    return buf;
  }
}
