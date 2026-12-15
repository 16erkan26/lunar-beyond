import type { TranslationKey, TranslationParams } from '../i18n/i18n';
import type { SimCommand } from '../mission/events';
import { ColliderSet, rayBox, sphereBox } from './collision';
import {
  COFFEE_SLOT,
  CUP_LIMIT,
  DOORS,
  INTERACTIONS,
  PROP_SPAWNS,
  PROP_SPECS,
  deckFloor,
  doorBox,
  interaction,
  roomAt,
  staticColliders,
  type Box,
  type InteractKind,
  type PropKind,
  type V3,
} from './layout';
import { forwardVector, Player, PLAYER, type MoveInput, type MoveMode } from './player';
import { bounceThreshold, integrate, makeBody, resolvePair, resolveStatic, type Body } from './rigidBody';

export type PropState = 'free' | 'held' | 'attached' | 'machine';

export interface Prop extends Body {
  id: string;
  kind: PropKind;
  state: PropState;
  attach: string | null;
  asleep: boolean;
  sleepTimer: number;
  /** Coffee level 0..1 (cups only). */
  fill: number;
}

export type CoffeeState = 'idle' | 'ready' | 'brewing' | 'done';

export type InteriorEvent =
  | { type: 'footstep' }
  | { type: 'door'; open: boolean; pos: V3 }
  | { type: 'impact'; speed: number; pos: V3; mass: number }
  | { type: 'coffeeStart' }
  | { type: 'coffeeDone' }
  | { type: 'grab' }
  | { type: 'pickup' }
  | { type: 'attach' }
  | { type: 'drop' }
  | { type: 'sit' }
  | { type: 'panel'; panel: 'coolant' | 'lifeSupport' }
  | { type: 'command'; cmd: SimCommand }
  | { type: 'message'; key: TranslationKey; params?: TranslationParams }
  | { type: 'mode'; mode: MoveMode };

export interface InteractCandidate {
  kind: InteractKind | 'prop';
  target: string;
  key: TranslationKey;
}

export interface InteriorSnapshot {
  player: {
    p: V3;
    v: V3;
    yaw: number;
    pitch: number;
    mode: MoveMode;
    grab: string | null;
  };
  held: string | null;
  props: {
    id: string;
    kind: PropKind;
    p: V3;
    v: V3;
    q: [number, number, number, number];
    w: V3;
    state: PropState;
    attach: string | null;
    asleep: boolean;
    fill: number;
  }[];
  doors: Record<string, number>;
  coffee: { state: CoffeeState; cup: string | null; progress: number };
  nextCup: number;
}

export const INTERIOR_DT = 1 / 60;
const RESTITUTION = 0.35;
const FRICTION = 0.45;
const PROP_DRAG = 0.02;
const SLEEP_SPEED = 0.04;
const SLEEP_SPIN = 0.15;
const SLEEP_TIME = 0.8;
const WAKE_RADIUS = 1.4;
const BREW_TIME = 5;
const DOOR_SPEED = 1.8;

/** Seat position (feet) and the spot where the crew member stands up. */
const SEAT_FEET: V3 = [2.45, deckFloor(3) + 0.45, 1.95];
const STAND_FEET: V3 = [1.6, deckFloor(3), 1.95];

function v3(a: V3): V3 {
  return [a[0], a[1], a[2]];
}

/**
 * Real-time cabin simulation (independent of the orbital simulation's time scale): the
 * player, loose objects with momentum and spin, doors, the coffee machine and all
 * interactions. The only input from the flight simulation is the apparent gravity —
 * the negative of the specific force, in cabin coordinates.
 */
export class InteriorSim {
  readonly colliders = new ColliderSet(staticColliders());
  player: Player;
  props: Prop[] = [];
  doors: Record<string, number> = {};
  doorTargets: Record<string, number> = {};
  held: string | null = null;
  coffee: { state: CoffeeState; cup: string | null; progress: number } = { state: 'idle', cup: null, progress: 0 };
  nextCup = 1;
  /** Maximum simultaneously simulated (awake) props — set from the graphics profile. */
  activeCap = 24;
  gravity: V3 = [0, -9.81, 0];
  private gravityAtSleep = new Map<string, V3>();
  private acc = 0;
  private events: InteriorEvent[] = [];
  private lastMode: MoveMode;
  private candidate: InteractCandidate | null = null;

  constructor() {
    this.player = new Player(SEAT_FEET);
    this.player.mode = 'seated';
    this.player.yaw = -Math.PI / 2; // facing +x (forward windows)
    this.lastMode = 'seated';
    for (const d of DOORS) {
      this.doors[d.id] = 0;
      this.doorTargets[d.id] = 0;
    }
    for (const s of PROP_SPAWNS) this.spawnProp(s.id, s.kind, s.pos, s.attach ?? null);
    this.nextCup = PROP_SPAWNS.filter((s) => s.kind === 'cup').length + 1;
  }

  private spawnProp(id: string, kind: PropKind, pos: V3, attach: string | null): Prop {
    const spec = PROP_SPECS[kind];
    const b = makeBody(pos, spec.radius, spec.mass, kind === 'ball' ? 0.66 : 0.4);
    const prop: Prop = { ...b, id, kind, state: attach ? 'attached' : 'free', attach, asleep: false, sleepTimer: 0, fill: 0 };
    if (attach) this.placeAttached(prop);
    this.props.push(prop);
    return prop;
  }

  private placeAttached(p: Prop): void {
    const pt = p.attach ? interaction(p.attach) : undefined;
    if (!pt) return;
    p.p = [pt.pos[0], pt.pos[1] + PROP_SPECS[p.kind].half[1], pt.pos[2]];
    p.v = [0, 0, 0];
    p.w = [0, 0, 0];
    p.q = [0, 0, 0, 1];
  }

  // ------------------------------------------------------------------ public API

  drainEvents(): InteriorEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  get mode(): MoveMode {
    return this.player.mode;
  }

  get seated(): boolean {
    return this.player.mode === 'seated';
  }

  standUp(): void {
    if (this.player.mode !== 'seated') return;
    this.player.p = v3(STAND_FEET);
    this.player.v = [0, 0, 0];
    this.player.mode = 'walk';
    this.player.yaw = -Math.PI / 2;
    this.player.pitch = 0;
  }

  sitDown(): void {
    this.dropHeld(false);
    this.player.release();
    this.player.p = v3(SEAT_FEET);
    this.player.mode = 'seated';
    this.emit({ type: 'sit' });
  }

  look(dx: number, dy: number): void {
    this.player.look(-dx * Math.PI * 1.4, -dy * Math.PI * 1.0);
  }

  currentCandidate(): InteractCandidate | null {
    return this.candidate;
  }

  roomName(): TranslationKey {
    return roomAt(this.player.centre()).nameKey;
  }

  /** Advances by real time (fixed sub-steps). */
  update(realDt: number, input: MoveInput, gravity: V3): void {
    this.gravity = gravity;
    this.acc += Math.min(realDt, 0.1);
    while (this.acc >= INTERIOR_DT) {
      this.acc -= INTERIOR_DT;
      this.step(INTERIOR_DT, input);
    }
    this.candidate = this.findCandidate();
  }

  // ------------------------------------------------------------------ simulation

  private dynamicBoxes(): Box[] {
    const out: Box[] = [];
    for (const d of DOORS) {
      const o = this.doors[d.id] ?? 0;
      if (o < 0.8) out.push(doorBox(d, o));
    }
    return out;
  }

  private step(dt: number, input: MoveInput): void {
    // Doors.
    for (const d of DOORS) {
      const cur = this.doors[d.id] ?? 0;
      const tgt = this.doorTargets[d.id] ?? 0;
      if (cur !== tgt) this.doors[d.id] = cur < tgt ? Math.min(tgt, cur + DOOR_SPEED * dt) : Math.max(tgt, cur - DOOR_SPEED * dt);
    }
    const dyn = this.dynamicBoxes();
    const res = this.player.step(dt, input, this.gravity, this.colliders, dyn);
    if (res.footstep) this.emit({ type: 'footstep' });
    if (this.player.mode !== this.lastMode) {
      this.lastMode = this.player.mode;
      this.emit({ type: 'mode', mode: this.player.mode });
    }
    this.stepProps(dt, dyn);
    this.stepCoffee(dt);
  }

  private stepProps(dt: number, dyn: Box[]): void {
    const eye = this.player.eye();
    const fwd = forwardVector(this.player.yaw, this.player.pitch);
    const centre = this.player.centre();
    const g = this.gravity;
    const bmin = bounceThreshold(g, dt);

    for (const p of this.props) {
      if (p.state === 'held') {
        p.p = [eye[0] + fwd[0] * 0.5, eye[1] + fwd[1] * 0.5 - 0.16, eye[2] + fwd[2] * 0.5];
        p.v = v3(this.player.v);
        p.q = [0, Math.sin(-this.player.yaw / 2 + Math.PI / 4), 0, Math.cos(-this.player.yaw / 2 + Math.PI / 4)];
        p.w = [0, 0, 0];
      } else if (p.state === 'attached') {
        this.placeAttached(p);
      } else if (p.state === 'machine') {
        p.p = [COFFEE_SLOT[0], COFFEE_SLOT[1] + PROP_SPECS[p.kind].half[1], COFFEE_SLOT[2]];
        p.v = [0, 0, 0];
        p.w = [0, 0, 0];
        p.q = [0, 0, 0, 1];
      }
    }

    // Wake sleepers when the apparent gravity changes or the player comes close.
    for (const p of this.props) {
      if (p.state !== 'free' || !p.asleep) continue;
      const g0 = this.gravityAtSleep.get(p.id) ?? g;
      const dg = Math.hypot(g[0] - g0[0], g[1] - g0[1], g[2] - g0[2]);
      const dp = Math.hypot(p.p[0] - centre[0], p.p[1] - centre[1], p.p[2] - centre[2]);
      if (dg > 0.3 || dp < WAKE_RADIUS) this.wake(p);
    }

    // Enforce the active-body budget: the farthest bodies sleep first.
    const awake = this.props.filter((p) => p.state === 'free' && !p.asleep);
    if (awake.length > this.activeCap) {
      awake.sort((a, b) => dist2(b.p, centre) - dist2(a.p, centre));
      for (let i = 0; i < awake.length - this.activeCap; i++) this.sleep(awake[i]!);
    }

    const active = this.props.filter((p) => p.state === 'free' && !p.asleep);
    for (const p of active) integrate(p, dt, g, PROP_DRAG);

    for (const p of active) {
      for (const b of [...this.colliders.query(p.p[1] - p.r, p.p[1] + p.r), ...dyn]) {
        const c = sphereBox(p.p, p.r, b);
        if (!c) continue;
        const s = resolveStatic(p, c, RESTITUTION, FRICTION, undefined, bmin);
        if (s > 0.6) this.emit({ type: 'impact', speed: s, pos: v3(p.p), mass: p.m });
      }
    }

    // Body–body contacts (awake vs everything free, wakes sleepers it hits).
    const free = this.props.filter((p) => p.state === 'free');
    for (let i = 0; i < free.length; i++) {
      const a = free[i]!;
      for (let j = i + 1; j < free.length; j++) {
        const b = free[j]!;
        if (a.asleep && b.asleep) continue;
        const rs = a.r + b.r;
        if (dist2(a.p, b.p) >= rs * rs) continue;
        if (a.asleep) this.wake(a);
        if (b.asleep) this.wake(b);
        const s = resolvePair(a, b, RESTITUTION, FRICTION, bmin);
        if (s > 0.6) this.emit({ type: 'impact', speed: s, pos: v3(a.p), mass: Math.min(a.m, b.m) });
      }
    }

    // Player vs free props: exchange momentum (the player is an 80 kg body when floating).
    const pl = this.player;
    if (pl.mode !== 'seated') {
      const y0 = pl.p[1] + PLAYER.radius;
      const y1 = pl.p[1] + PLAYER.height - PLAYER.radius;
      for (const p of free) {
        const ys = Math.max(y0, Math.min(y1, p.p[1]));
        const body: Body = {
          p: [pl.p[0], ys, pl.p[2]],
          v: v3(pl.v),
          q: [0, 0, 0, 1],
          w: [0, 0, 0],
          r: PLAYER.radius,
          m: pl.mode === 'float' ? PLAYER.mass : 1e6,
          I: 1e9,
        };
        const rs = body.r + p.r;
        if (dist2(body.p, p.p) >= rs * rs) continue;
        if (p.asleep) this.wake(p);
        const s = resolvePair(body, p, 0.2, FRICTION, bmin);
        if (pl.mode === 'float') pl.v = body.v;
        pl.p = [body.p[0], pl.p[1] + (body.p[1] - ys), body.p[2]];
        if (s > 0.6) this.emit({ type: 'impact', speed: s, pos: v3(p.p), mass: p.m });
      }
    }

    // Sleep detection.
    for (const p of active) {
      const sp = Math.hypot(p.v[0], p.v[1], p.v[2]);
      const sw = Math.hypot(p.w[0], p.w[1], p.w[2]);
      if (sp < SLEEP_SPEED && sw < SLEEP_SPIN) {
        p.sleepTimer += dt;
        if (p.sleepTimer > SLEEP_TIME) this.sleep(p);
      } else p.sleepTimer = 0;
    }
  }

  private sleep(p: Prop): void {
    p.asleep = true;
    p.sleepTimer = 0;
    // Residual contact jitter is not real motion: a sleeping body is at rest.
    p.v = [0, 0, 0];
    p.w = [0, 0, 0];
    this.gravityAtSleep.set(p.id, v3(this.gravity));
  }

  private wake(p: Prop): void {
    p.asleep = false;
    p.sleepTimer = 0;
    this.gravityAtSleep.delete(p.id);
  }

  awakeCount(): number {
    return this.props.filter((p) => p.state === 'free' && !p.asleep).length;
  }

  private stepCoffee(dt: number): void {
    const c = this.coffee;
    if (c.state !== 'brewing') return;
    c.progress = Math.min(1, c.progress + dt / BREW_TIME);
    const cup = this.props.find((p) => p.id === c.cup);
    if (cup) cup.fill = Math.max(cup.fill, c.progress);
    if (c.progress >= 1) {
      c.state = 'done';
      this.emit({ type: 'coffeeDone' });
    }
  }

  // ------------------------------------------------------------------ interactions

  private heldProp(): Prop | undefined {
    return this.held ? this.props.find((p) => p.id === this.held) : undefined;
  }

  private occluded(eye: V3, target: V3): boolean {
    const d: V3 = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
    const L = Math.hypot(d[0], d[1], d[2]);
    if (L < 1e-6) return false;
    const dir: V3 = [d[0] / L, d[1] / L, d[2] / L];
    for (const b of [...this.colliders.query(Math.min(eye[1], target[1]), Math.max(eye[1], target[1])), ...this.dynamicBoxes()]) {
      const t = rayBox(eye, dir, b, L);
      if (t !== null && t > 0.05 && t < L - 0.25) return true;
    }
    return false;
  }

  private findCandidate(): InteractCandidate | null {
    const pl = this.player;
    if (pl.mode === 'seated') return null;
    const eye = pl.eye();
    const fwd = forwardVector(pl.yaw, pl.pitch);
    const held = this.heldProp();
    let best: { c: InteractCandidate; score: number } | null = null;
    const consider = (c: InteractCandidate, pos: V3, reach: number) => {
      const d: V3 = [pos[0] - eye[0], pos[1] - eye[1], pos[2] - eye[2]];
      const L = Math.hypot(d[0], d[1], d[2]);
      if (L > reach) return;
      const cos = L > 1e-6 ? (d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2]) / L : 1;
      if (cos < (L < 0.6 ? 0.3 : 0.8)) return;
      const score = L * (2 - cos);
      if (best && score >= best.score) return;
      if (this.occluded(eye, pos)) return;
      best = { c, score };
    };

    for (const it of INTERACTIONS) {
      if (Math.abs(it.pos[1] - eye[1]) > 2.4) continue;
      switch (it.kind) {
        case 'door': {
          const open = (this.doorTargets[it.id] ?? 0) > 0.5;
          consider({ kind: 'door', target: it.id, key: open ? 'interact.closeDoor' : 'interact.openDoor' }, it.pos, it.reach);
          break;
        }
        case 'handle':
          if (pl.mode === 'float') {
            const holding = pl.grab === it.id;
            consider({ kind: 'handle', target: it.id, key: holding ? 'interact.release' : 'interact.grab' }, it.pos, it.reach);
          }
          break;
        case 'velcro':
          if (held && !this.props.some((p) => p.attach === it.id && p.state === 'attached')) {
            consider({ kind: 'velcro', target: it.id, key: 'interact.attach' }, it.pos, it.reach);
          }
          break;
        case 'coffeeMachine': {
          const c = this.coffee;
          let key: TranslationKey | null = null;
          if (c.state === 'idle' && held?.kind === 'cup') key = 'interact.coffeePlace';
          else if (c.state === 'idle') key = 'interact.coffeeNeedCup';
          else if (c.state === 'ready') key = 'interact.coffeeStart';
          else if (c.state === 'brewing') key = 'interact.coffeeBusy';
          else if (c.state === 'done' && !held) key = 'interact.coffeeTake';
          if (key) consider({ kind: 'coffeeMachine', target: it.id, key }, it.pos, it.reach);
          break;
        }
        case 'cupDispenser':
          if (!held) consider({ kind: 'cupDispenser', target: it.id, key: 'interact.cupTake' }, it.pos, it.reach);
          break;
        case 'seat':
          consider({ kind: 'seat', target: it.id, key: 'interact.sit' }, it.pos, it.reach);
          break;
        case 'systemsTest':
          consider({ kind: 'systemsTest', target: it.id, key: 'interact.systemsTest' }, it.pos, it.reach);
          break;
        case 'autopilot':
          consider({ kind: 'autopilot', target: it.id, key: 'interact.autopilot' }, it.pos, it.reach);
          break;
        case 'coolantPanel':
          consider({ kind: 'coolantPanel', target: it.id, key: 'interact.coolant' }, it.pos, it.reach);
          break;
        case 'lifeSupportPanel':
          consider({ kind: 'lifeSupportPanel', target: it.id, key: 'interact.lifeSupport' }, it.pos, it.reach);
          break;
      }
    }
    if (!held) {
      for (const p of this.props) {
        if (p.state !== 'free' && p.state !== 'attached') continue;
        consider({ kind: 'prop', target: p.id, key: `prop.${p.kind}` as TranslationKey }, p.p, 1.7);
      }
    }
    return (best as { c: InteractCandidate } | null)?.c ?? null;
  }

  /** Performs the current candidate action (or drops what is held). */
  interact(): void {
    const c = this.candidate ?? this.findCandidate();
    const held = this.heldProp();
    if (!c) {
      if (held) this.dropHeld(false);
      return;
    }
    switch (c.kind) {
      case 'door': {
        const open = (this.doorTargets[c.target] ?? 0) > 0.5;
        this.doorTargets[c.target] = open ? 0 : 1;
        const pt = interaction(c.target);
        this.emit({ type: 'door', open: !open, pos: pt ? v3(pt.pos) : this.player.eye() });
        break;
      }
      case 'handle': {
        if (this.player.grab === c.target) this.player.release();
        else {
          const pt = interaction(c.target);
          this.player.grab = c.target;
          this.player.grabPos = pt ? v3(pt.pos) : null;
          this.emit({ type: 'grab' });
        }
        break;
      }
      case 'velcro': {
        if (!held) break;
        held.state = 'attached';
        held.attach = c.target;
        this.held = null;
        this.placeAttached(held);
        this.emit({ type: 'attach' });
        break;
      }
      case 'coffeeMachine':
        this.useCoffee();
        break;
      case 'cupDispenser': {
        const cups = this.props.filter((p) => p.kind === 'cup').length;
        if (cups >= CUP_LIMIT) {
          this.emit({ type: 'message', key: 'interact.noCups' });
          break;
        }
        const id = `cupN${this.nextCup++}`;
        const p = this.spawnProp(id, 'cup', this.player.eye(), null);
        p.state = 'held';
        this.held = id;
        this.emit({ type: 'pickup' });
        break;
      }
      case 'seat':
        this.sitDown();
        break;
      case 'systemsTest':
        this.emit({ type: 'command', cmd: { type: 'systemsTest' } });
        break;
      case 'autopilot':
        this.emit({ type: 'command', cmd: { type: 'guidance', mode: 'program' } });
        this.emit({ type: 'message', key: 'interact.autopilotOn' });
        break;
      case 'coolantPanel':
        this.emit({ type: 'panel', panel: 'coolant' });
        break;
      case 'lifeSupportPanel':
        this.emit({ type: 'panel', panel: 'lifeSupport' });
        break;
      case 'prop': {
        const p = this.props.find((x) => x.id === c.target);
        if (!p || held) break;
        p.state = 'held';
        p.attach = null;
        p.asleep = false;
        this.held = p.id;
        this.emit({ type: 'pickup' });
        break;
      }
    }
  }

  private useCoffee(): void {
    const c = this.coffee;
    const held = this.heldProp();
    if (c.state === 'idle' && held?.kind === 'cup') {
      held.state = 'machine';
      c.cup = held.id;
      c.state = 'ready';
      c.progress = held.fill;
      this.held = null;
      this.emit({ type: 'attach' });
    } else if (c.state === 'ready') {
      const cup = this.props.find((p) => p.id === c.cup);
      if (cup && cup.fill >= 1) {
        this.emit({ type: 'message', key: 'interact.cupFull' });
        return;
      }
      c.state = 'brewing';
      this.emit({ type: 'coffeeStart' });
    } else if (c.state === 'done' && !held) {
      const cup = this.props.find((p) => p.id === c.cup);
      if (cup) {
        cup.state = 'held';
        this.held = cup.id;
        this.emit({ type: 'pickup' });
      }
      c.state = 'idle';
      c.cup = null;
      c.progress = 0;
    }
  }

  /** Releases the held object (optionally throwing it forward). */
  dropHeld(throwIt: boolean): void {
    const p = this.heldProp();
    if (!p) return;
    p.state = 'free';
    p.asleep = false;
    p.sleepTimer = 0;
    const f = forwardVector(this.player.yaw, this.player.pitch);
    const s = throwIt ? 3.2 : 0.15;
    p.v = [this.player.v[0] + f[0] * s, this.player.v[1] + f[1] * s, this.player.v[2] + f[2] * s];
    if (throwIt) p.w = [Math.random() * 4 - 2, Math.random() * 4 - 2, Math.random() * 4 - 2];
    // Throwing in free fall pushes the thrower back (momentum conservation).
    if (this.player.mode === 'float') {
      for (let i = 0; i < 3; i++) this.player.v[i] = this.player.v[i]! - (p.m * f[i]! * s) / PLAYER.mass;
    }
    this.held = null;
    this.emit({ type: 'drop' });
  }

  private emit(e: InteriorEvent): void {
    this.events.push(e);
  }

  // ------------------------------------------------------------------ persistence

  snapshot(): InteriorSnapshot {
    const pl = this.player;
    return {
      player: { p: v3(pl.p), v: v3(pl.v), yaw: pl.yaw, pitch: pl.pitch, mode: pl.mode, grab: pl.grab },
      held: this.held,
      props: this.props.map((p) => ({
        id: p.id,
        kind: p.kind,
        p: v3(p.p),
        v: v3(p.v),
        q: [...p.q] as [number, number, number, number],
        w: v3(p.w),
        state: p.state,
        attach: p.attach,
        asleep: p.asleep,
        fill: p.fill,
      })),
      doors: { ...this.doorTargets },
      coffee: { ...this.coffee },
      nextCup: this.nextCup,
    };
  }

  static fromSnapshot(s: InteriorSnapshot): InteriorSim {
    const sim = new InteriorSim();
    const pl = sim.player;
    pl.p = v3(s.player.p);
    pl.v = v3(s.player.v);
    pl.yaw = s.player.yaw;
    pl.pitch = s.player.pitch;
    pl.mode = s.player.mode;
    pl.grab = s.player.grab;
    pl.grabPos = s.player.grab ? (interaction(s.player.grab)?.pos.slice() as V3 | undefined) ?? null : null;
    sim.lastMode = pl.mode;
    sim.props = s.props.map((ps) => {
      const spec = PROP_SPECS[ps.kind];
      const b = makeBody(ps.p, spec.radius, spec.mass, ps.kind === 'ball' ? 0.66 : 0.4);
      return {
        ...b,
        v: v3(ps.v),
        q: [...ps.q] as [number, number, number, number],
        w: v3(ps.w),
        id: ps.id,
        kind: ps.kind,
        state: ps.state,
        attach: ps.attach,
        asleep: ps.asleep,
        sleepTimer: 0,
        fill: ps.fill,
      };
    });
    sim.held = s.held;
    for (const [id, v] of Object.entries(s.doors)) {
      sim.doors[id] = v;
      sim.doorTargets[id] = v;
    }
    sim.coffee = { ...s.coffee };
    sim.nextCup = s.nextCup;
    return sim;
  }
}

function dist2(a: V3, b: V3): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}
