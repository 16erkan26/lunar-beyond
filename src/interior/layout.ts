import type { TranslationKey } from '../i18n/i18n';

/**
 * Data-only description of the Selene spacecraft's habitat. Shared by the interior
 * physics (colliders) and the renderer (geometry), so what you see is what you bump into.
 *
 * Interior frame (metres): +Y is the vehicle axis (towards the nose). Under thrust,
 * "down" is −Y, so the four decks are stacked along the axis and their floors face the
 * thrust. +X/−X walls face the orbital plane (Earth and Moon are seen through them),
 * ±Z walls look out of the plane.
 *
 *            deck 3: cockpit (N) · observatory (S)
 *            deck 2: commons (N) · galley + dining (S)
 *            deck 1: crew cabins A/B (N) · medical + laboratory (S)
 *            deck 0: engineering (N) · storage + life support (S)
 *
 * Each deck: an east–west corridor (|z| < 1) with the access shaft (ladder) at its west
 * end; rooms north (z > 1.1) and south (z < −1.1) behind doors.
 */

export type V3 = [number, number, number];

export interface Box {
  min: V3;
  max: V3;
}

export const DECK_PITCH = 2.9;
export const DECK_HEIGHT = 2.6;
export const SLAB = DECK_PITCH - DECK_HEIGHT;
export const DECKS = 4;
export const HALF = 4;
export const HULL_T = 0.2;
export const WALL_T = 0.1;
export const CORRIDOR_HALF = 1.0;
export const DOOR_WIDTH = 1.0;
export const DOOR_HEIGHT = 2.1;
/** Access shaft (hole in the floors of decks 1–3, ladder on the west hull). */
export const SHAFT = { x0: -3.9, x1: -2.5, z0: -0.7, z1: 0.7 };
export const RAIL_HEIGHT = 1.0;

export function deckFloor(k: number): number {
  return k * DECK_PITCH;
}

export type RoomId =
  | 'engineering'
  | 'lifeSupport'
  | 'storage'
  | 'cabinA'
  | 'cabinB'
  | 'medical'
  | 'lab'
  | 'commons'
  | 'galley'
  | 'dining'
  | 'cockpit'
  | 'observatory'
  | 'corridor'
  | 'shaft';

export interface Room {
  id: RoomId;
  deck: number;
  box: Box;
  nameKey: TranslationKey;
  /** Ambient tint for the renderer. */
  tint: number;
}

export interface DoorDef {
  id: string;
  deck: number;
  room: RoomId;
  /** Door leaf centre x; the leaf lies in the corridor wall plane (z = ±1.05). */
  x: number;
  side: 1 | -1;
}

export type WallFace = 'x+' | 'x-' | 'z+' | 'z-' | 'roof';

export interface WindowDef {
  deck: number;
  face: WallFace;
  /** Opening rectangle in wall coordinates: for x± walls (z, y), for z± (x, y), roof (x, z). */
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export type FurnitureKind =
  | 'console'
  | 'seat'
  | 'bed'
  | 'locker'
  | 'table'
  | 'bench'
  | 'counter'
  | 'machine'
  | 'tank'
  | 'rack'
  | 'crate'
  | 'pipe'
  | 'medbed'
  | 'screen'
  | 'railing'
  | 'sofa';

export interface Furniture {
  kind: FurnitureKind;
  box: Box;
  /** Whether the player and objects collide with it. */
  solid: boolean;
}

export type InteractKind =
  | 'door'
  | 'handle'
  | 'seat'
  | 'systemsTest'
  | 'autopilot'
  | 'coolantPanel'
  | 'lifeSupportPanel'
  | 'coffeeMachine'
  | 'cupDispenser'
  | 'velcro';

export interface InteractPoint {
  id: string;
  kind: InteractKind;
  pos: V3;
  /** Reach radius (m). */
  reach: number;
  room: RoomId;
}

export type PropKind = 'cup' | 'tray' | 'wrench' | 'tablet' | 'ball' | 'box' | 'medkit' | 'book';

export interface PropSpawn {
  id: string;
  kind: PropKind;
  pos: V3;
  /** Velcro point the prop starts attached to. */
  attach?: string;
}

export const PROP_SPECS: Record<PropKind, { radius: number; mass: number; half: V3 }> = {
  cup: { radius: 0.06, mass: 0.35, half: [0.045, 0.06, 0.045] },
  tray: { radius: 0.16, mass: 0.6, half: [0.17, 0.03, 0.12] },
  wrench: { radius: 0.13, mass: 0.5, half: [0.14, 0.015, 0.03] },
  tablet: { radius: 0.13, mass: 0.6, half: [0.13, 0.01, 0.09] },
  ball: { radius: 0.11, mass: 0.25, half: [0.11, 0.11, 0.11] },
  box: { radius: 0.17, mass: 2.5, half: [0.17, 0.14, 0.14] },
  medkit: { radius: 0.15, mass: 1.2, half: [0.16, 0.08, 0.11] },
  book: { radius: 0.11, mass: 0.4, half: [0.11, 0.02, 0.08] },
};

const f = deckFloor;

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box {
  return { min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)] };
}

// ---------------------------------------------------------------------------- rooms

const N = { z0: CORRIDOR_HALF + WALL_T, z1: HALF };
const S = { z0: -HALF, z1: -(CORRIDOR_HALF + WALL_T) };

function room(id: RoomId, deck: number, x0: number, x1: number, zr: { z0: number; z1: number }, nameKey: TranslationKey, tint: number): Room {
  return { id, deck, box: box(x0, f(deck), zr.z0, x1, f(deck) + DECK_HEIGHT, zr.z1), nameKey, tint };
}

export const ROOMS: Room[] = [
  room('engineering', 0, -HALF, HALF, N, 'room.engineering', 0xd8c890),
  room('storage', 0, -HALF, 0, S, 'room.storage', 0xb9b2a4),
  room('lifeSupport', 0, 0, HALF, S, 'room.lifeSupport', 0xa8d4c8),
  room('cabinA', 1, -HALF, 0, N, 'room.cabinA', 0xc9b8e0),
  room('cabinB', 1, 0, HALF, N, 'room.cabinB', 0xb8c8e8),
  room('medical', 1, -HALF, 0, S, 'room.medical', 0xe8f0f4),
  room('lab', 1, 0, HALF, S, 'room.lab', 0xdde8ff),
  room('commons', 2, -HALF, HALF, N, 'room.commons', 0xe8d8c0),
  room('galley', 2, -HALF, 0, S, 'room.galley', 0xf0dcc0),
  room('dining', 2, 0, HALF, S, 'room.dining', 0xe8d0b0),
  room('cockpit', 3, -HALF, HALF, N, 'room.cockpit', 0x9fb0c8),
  room('observatory', 3, -HALF, HALF, S, 'room.observatory', 0xa0b8d8),
];

export function corridorBox(deck: number): Box {
  return box(-HALF, f(deck), -CORRIDOR_HALF, HALF, f(deck) + DECK_HEIGHT, CORRIDOR_HALF);
}

export function shaftBox(): Box {
  return box(SHAFT.x0, 0, SHAFT.z0, SHAFT.x1, f(DECKS - 1) + DECK_HEIGHT, SHAFT.z1);
}

/** Which room (or corridor/shaft) contains a point. */
export function roomAt(p: V3): { id: RoomId; deck: number; nameKey: TranslationKey } {
  const deck = Math.max(0, Math.min(DECKS - 1, Math.floor((p[1] + SLAB / 2) / DECK_PITCH)));
  const sb = shaftBox();
  if (inside(sb, p) && (p[1] - f(deck) > 0.05 || deck === 0)) {
    if (p[0] < SHAFT.x1 - 0.05) return { id: 'shaft', deck, nameKey: 'room.shaft' };
  }
  for (const r of ROOMS) if (r.deck === deck && inside(r.box, p, 0.05)) return { id: r.id, deck, nameKey: r.nameKey };
  return { id: 'corridor', deck, nameKey: 'room.corridor' };
}

export function inside(b: Box, p: V3, margin = 0): boolean {
  return (
    p[0] >= b.min[0] - margin &&
    p[0] <= b.max[0] + margin &&
    p[1] >= b.min[1] - margin &&
    p[1] <= b.max[1] + margin &&
    p[2] >= b.min[2] - margin &&
    p[2] <= b.max[2] + margin
  );
}

// ---------------------------------------------------------------------------- doors & windows

export const DOORS: DoorDef[] = [
  { id: 'd0n', deck: 0, room: 'engineering', x: 1.5, side: 1 },
  { id: 'd0sw', deck: 0, room: 'storage', x: -1.5, side: -1 },
  { id: 'd0se', deck: 0, room: 'lifeSupport', x: 2.0, side: -1 },
  { id: 'd1nw', deck: 1, room: 'cabinA', x: -1.5, side: 1 },
  { id: 'd1ne', deck: 1, room: 'cabinB', x: 2.0, side: 1 },
  { id: 'd1sw', deck: 1, room: 'medical', x: -1.5, side: -1 },
  { id: 'd1se', deck: 1, room: 'lab', x: 2.0, side: -1 },
  { id: 'd2n', deck: 2, room: 'commons', x: 1.5, side: 1 },
  { id: 'd2sw', deck: 2, room: 'galley', x: -1.5, side: -1 },
  { id: 'd2se', deck: 2, room: 'dining', x: 2.0, side: -1 },
  { id: 'd3n', deck: 3, room: 'cockpit', x: 1.5, side: 1 },
  { id: 'd3s', deck: 3, room: 'observatory', x: 1.5, side: -1 },
];

export function doorBox(d: DoorDef, openFraction: number): Box {
  const z = d.side * (CORRIDOR_HALF + WALL_T / 2);
  // The leaf slides along +x into the wall pocket.
  const x0 = d.x - DOOR_WIDTH / 2 + openFraction * DOOR_WIDTH * 0.95;
  return box(x0, f(d.deck), z - 0.03, x0 + DOOR_WIDTH, f(d.deck) + DOOR_HEIGHT, z + 0.03);
}

export const WINDOWS: WindowDef[] = [
  // Corridor end windows on every deck (east hull).
  ...[0, 1, 2, 3].map((k): WindowDef => ({ deck: k, face: 'x+', u0: -0.6, u1: 0.6, v0: 1.0, v1: 1.9 })),
  // Cockpit: forward (east) panes and a skylight in the nose.
  { deck: 3, face: 'x+', u0: 1.5, u1: 3.7, v0: 0.85, v1: 2.15 },
  { deck: 3, face: 'roof', u0: 0.6, u1: 3.2, v0: 1.7, v1: 3.5 },
  // Observatory: panoramic glazing on three sides + skylight.
  { deck: 3, face: 'x+', u0: -3.75, u1: -1.35, v0: 0.35, v1: 2.35 },
  { deck: 3, face: 'x-', u0: -3.75, u1: -1.35, v0: 0.35, v1: 2.35 },
  { deck: 3, face: 'z-', u0: -3.2, u1: 3.2, v0: 0.5, v1: 2.2 },
  { deck: 3, face: 'roof', u0: -3.2, u1: 3.2, v0: -3.5, v1: -1.6 },
  // Commons both sides, dining east, cabins portholes, lab.
  { deck: 2, face: 'x+', u0: 1.8, u1: 3.5, v0: 0.9, v1: 2.0 },
  { deck: 2, face: 'x-', u0: 1.8, u1: 3.5, v0: 0.9, v1: 2.0 },
  { deck: 2, face: 'x+', u0: -3.5, u1: -1.9, v0: 0.9, v1: 1.9 },
  { deck: 1, face: 'x-', u0: 2.2, u1: 3.0, v0: 1.2, v1: 1.9 },
  { deck: 1, face: 'x+', u0: 2.2, u1: 3.0, v0: 1.2, v1: 1.9 },
  { deck: 1, face: 'x+', u0: -3.4, u1: -2.2, v0: 1.1, v1: 1.8 },
];

// ---------------------------------------------------------------------------- walls

/** Splits a rectangle [u0,u1]×[v0,v1] around openings into solid rectangles. */
export function splitAround(
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  holes: { u0: number; u1: number; v0: number; v1: number }[],
): { u0: number; u1: number; v0: number; v1: number }[] {
  const out: { u0: number; u1: number; v0: number; v1: number }[] = [];
  const hs = holes.filter((h) => h.u1 > u0 && h.u0 < u1).sort((a, b) => a.u0 - b.u0);
  let cur = u0;
  for (const h of hs) {
    if (h.u0 > cur) out.push({ u0: cur, u1: h.u0, v0, v1 });
    if (h.v0 > v0) out.push({ u0: h.u0, u1: h.u1, v0, v1: h.v0 });
    if (h.v1 < v1) out.push({ u0: h.u0, u1: h.u1, v0: h.v1, v1 });
    cur = h.u1;
  }
  if (cur < u1) out.push({ u0: cur, u1, v0, v1 });
  return out;
}

export type SurfaceKind = 'hull' | 'wall' | 'floor' | 'ceiling';

export interface Surface {
  kind: SurfaceKind;
  box: Box;
  deck: number;
}

function buildSurfaces(): Surface[] {
  const out: Surface[] = [];
  const H = HALF;
  const T = HULL_T;
  for (let k = 0; k < DECKS; k++) {
    const y0 = f(k);
    const y1 = y0 + DECK_HEIGHT;
    const win = (face: WallFace) => WINDOWS.filter((w) => w.deck === k && w.face === face).map((w) => ({ ...w, v0: y0 + w.v0, v1: y0 + w.v1 }));
    // Hull walls (x±: u = z; z±: u = x).
    for (const r of splitAround(-H - T, H + T, y0, y1, win('x+'))) out.push({ kind: 'hull', deck: k, box: box(H, r.v0, r.u0, H + T, r.v1, r.u1) });
    for (const r of splitAround(-H - T, H + T, y0, y1, win('x-'))) out.push({ kind: 'hull', deck: k, box: box(-H - T, r.v0, r.u0, -H, r.v1, r.u1) });
    for (const r of splitAround(-H, H, y0, y1, win('z+'))) out.push({ kind: 'hull', deck: k, box: box(r.u0, r.v0, H, r.u1, r.v1, H + T) });
    for (const r of splitAround(-H, H, y0, y1, win('z-'))) out.push({ kind: 'hull', deck: k, box: box(r.u0, r.v0, -H - T, r.u1, r.v1, -H) });

    // Corridor walls with door openings.
    for (const side of [1, -1] as const) {
      const doors = DOORS.filter((d) => d.deck === k && d.side === side).map((d) => ({
        u0: d.x - DOOR_WIDTH / 2,
        u1: d.x + DOOR_WIDTH / 2,
        v0: y0,
        v1: y0 + DOOR_HEIGHT,
      }));
      const z0 = side * CORRIDOR_HALF;
      const z1 = side * (CORRIDOR_HALF + WALL_T);
      for (const r of splitAround(-H, H, y0, y1, doors)) out.push({ kind: 'wall', deck: k, box: box(r.u0, r.v0, z0, r.u1, r.v1, z1) });
    }
    // Partition walls between split rooms (x = 0).
    const splitNorth = k === 1;
    const splitSouth = k <= 2;
    if (splitNorth) out.push({ kind: 'wall', deck: k, box: box(-WALL_T / 2, y0, CORRIDOR_HALF + WALL_T, WALL_T / 2, y1, H) });
    if (splitSouth) {
      // The galley and dining room share an open doorway.
      const holes = k === 2 ? [{ u0: -3.3, u1: -2.0, v0: y0, v1: y0 + DOOR_HEIGHT }] : [];
      for (const r of splitAround(-H, -(CORRIDOR_HALF + WALL_T), y0, y1, holes)) {
        out.push({ kind: 'wall', deck: k, box: box(-WALL_T / 2, r.v0, r.u0, WALL_T / 2, r.v1, r.u1) });
      }
    }

    // Floor slab (with the shaft hole on decks above 0).
    const fy0 = y0 - SLAB;
    if (k === 0) {
      out.push({ kind: 'floor', deck: k, box: box(-H - T, fy0, -H - T, H + T, y0, H + T) });
    } else {
      out.push({ kind: 'floor', deck: k, box: box(SHAFT.x1, fy0, -H - T, H + T, y0, H + T) });
      out.push({ kind: 'floor', deck: k, box: box(-H - T, fy0, -H - T, SHAFT.x1, y0, SHAFT.z0) });
      out.push({ kind: 'floor', deck: k, box: box(-H - T, fy0, SHAFT.z1, SHAFT.x1, y0, H + T) });
      out.push({ kind: 'floor', deck: k, box: box(-H - T, fy0, SHAFT.z0, SHAFT.x0, y0, SHAFT.z1) });
    }
  }
  // Roof with skylights.
  const top = f(DECKS - 1) + DECK_HEIGHT;
  const sky = WINDOWS.filter((w) => w.face === 'roof');
  // Roof: u = z, v = x  (split along z, holes cut in x).
  for (const r of splitAround(-H - T, H + T, -H - T, H + T, sky.map((w) => ({ u0: w.v0, u1: w.v1, v0: w.u0, v1: w.u1 })))) {
    out.push({ kind: 'ceiling', deck: DECKS - 1, box: box(r.v0, top, r.u0, r.v1, top + SLAB, r.u1) });
  }
  return out;
}

export const SURFACES: Surface[] = buildSurfaces();

// ---------------------------------------------------------------------------- furniture

function fur(kind: FurnitureKind, b: Box, solid = true): Furniture {
  return { kind, box: b, solid };
}

function buildFurniture(): Furniture[] {
  const o: Furniture[] = [];
  // Shaft railings (decks 1–3), open toward the corridor (east).
  for (let k = 1; k < DECKS; k++) {
    const y = f(k);
    o.push(fur('railing', box(SHAFT.x0, y, SHAFT.z1, SHAFT.x1, y + RAIL_HEIGHT, SHAFT.z1 + 0.06)));
    o.push(fur('railing', box(SHAFT.x0, y, SHAFT.z0 - 0.06, SHAFT.x1, y + RAIL_HEIGHT, SHAFT.z0)));
  }
  // Deck 0 — engineering.
  let y = f(0);
  o.push(fur('console', box(-3.9, y, 3.2, -1.2, y + 1.0, 3.9)));
  o.push(fur('screen', box(-3.6, y + 1.2, 3.85, -1.5, y + 2.0, 3.95)));
  o.push(fur('machine', box(0.6, y, 3.0, 2.2, y + 1.6, 3.9)));
  o.push(fur('pipe', box(-3.9, y + 2.2, 1.2, 3.9, y + 2.4, 1.4)));
  o.push(fur('pipe', box(2.6, y, 3.6, 2.8, y + DECK_HEIGHT, 3.8)));
  o.push(fur('rack', box(3.0, y, 1.2, 3.9, y + 1.9, 2.0)));
  // storage
  o.push(fur('rack', box(-3.9, y, -3.9, -0.3, y + 2.2, -3.3)));
  o.push(fur('crate', box(-3.6, y, -2.6, -2.6, y + 0.8, -1.6)));
  o.push(fur('crate', box(-1.4, y, -2.4, -0.6, y + 0.6, -1.6)));
  // life support
  o.push(fur('tank', box(0.4, y, -3.9, 1.4, y + 2.2, -2.9)));
  o.push(fur('tank', box(1.6, y, -3.9, 2.6, y + 2.2, -2.9)));
  o.push(fur('machine', box(3.2, y, -3.9, 3.9, y + 1.8, -1.4)));

  // Deck 1 — cabins, medical, lab.
  y = f(1);
  o.push(fur('bed', box(-3.9, y, 2.9, -1.0, y + 0.55, 3.9)));
  o.push(fur('bed', box(-3.9, y + 1.45, 2.9, -1.0, y + 1.6, 3.9)));
  o.push(fur('locker', box(-0.8, y, 3.0, -0.1, y + 2.0, 3.9)));
  o.push(fur('bed', box(1.0, y, 2.9, 3.9, y + 0.55, 3.9)));
  o.push(fur('locker', box(0.1, y, 3.0, 0.8, y + 2.0, 3.9)));
  o.push(fur('medbed', box(-3.2, y, -3.1, -1.2, y + 0.8, -2.2)));
  o.push(fur('locker', box(-3.9, y, -3.9, -3.3, y + 2.0, -1.4)));
  o.push(fur('counter', box(0.3, y, -3.9, 3.9, y + 0.95, -3.2)));
  o.push(fur('screen', box(1.0, y + 1.3, -3.95, 3.0, y + 2.0, -3.85)));
  o.push(fur('table', box(1.4, y + 0.7, -2.4, 2.8, y + 0.78, -1.6)));

  // Deck 2 — commons, galley, dining.
  y = f(2);
  o.push(fur('sofa', box(-3.9, y, 3.2, -0.6, y + 0.5, 3.9)));
  o.push(fur('table', box(-2.8, y + 0.65, 1.9, -1.2, y + 0.73, 2.7)));
  o.push(fur('screen', box(0.6, y + 0.9, 3.88, 2.4, y + 1.9, 3.95)));
  o.push(fur('counter', box(-3.9, y, -3.9, -3.4, y + 0.95, -1.3)));
  o.push(fur('counter', box(-3.4, y, -3.9, -0.3, y + 0.95, -3.4)));
  o.push(fur('machine', box(-3.95, y + 0.95, -2.25, -3.55, y + 1.45, -1.75)));
  o.push(fur('machine', box(-3.95, y + 0.95, -2.95, -3.65, y + 1.55, -2.45)));
  o.push(fur('locker', box(-0.9, y, -3.3, -0.2, y + 2.0, -2.4)));
  o.push(fur('table', box(1.2, y + 0.7, -3.1, 3.2, y + 0.78, -2.1)));
  o.push(fur('bench', box(1.2, y, -3.9, 3.2, y + 0.45, -3.4)));
  o.push(fur('bench', box(1.2, y, -1.8, 3.2, y + 0.45, -1.4)));

  // Deck 3 — cockpit and observatory.
  y = f(3);
  o.push(fur('console', box(3.3, y, 1.3, 3.95, y + 0.85, 3.9)));
  o.push(fur('screen', box(3.75, y + 0.85, 1.4, 3.85, y + 1.5, 3.8), false));
  o.push(fur('seat', box(2.1, y, 1.6, 2.8, y + 1.0, 2.3)));
  o.push(fur('seat', box(2.1, y, 3.0, 2.8, y + 1.0, 3.7)));
  o.push(fur('console', box(-3.9, y, 3.3, -0.5, y + 1.0, 3.9)));
  o.push(fur('screen', box(-3.6, y + 1.2, 3.88, -0.8, y + 2.1, 3.95)));
  o.push(fur('bench', box(-2.5, y, -2.9, 2.5, y + 0.45, -2.4)));
  return o;
}

export const FURNITURE: Furniture[] = buildFurniture();

// ---------------------------------------------------------------------------- interaction points

function buildInteractions(): InteractPoint[] {
  const o: InteractPoint[] = [];
  for (const d of DOORS) {
    o.push({ id: d.id, kind: 'door', pos: [d.x, f(d.deck) + 1.2, d.side * (CORRIDOR_HALF + WALL_T / 2)], reach: 1.6, room: 'corridor' });
  }
  // Handholds: corridor walls on every deck, ladder rungs, room entrances.
  for (let k = 0; k < DECKS; k++) {
    const y = f(k);
    for (const x of [-0.6, 3.2]) {
      o.push({ id: `h${k}n${x}`, kind: 'handle', pos: [x, y + 1.5, CORRIDOR_HALF - 0.06], reach: 1.2, room: 'corridor' });
      o.push({ id: `h${k}s${x}`, kind: 'handle', pos: [x, y + 1.5, -CORRIDOR_HALF + 0.06], reach: 1.2, room: 'corridor' });
    }
    o.push({ id: `h${k}c`, kind: 'handle', pos: [0.4, y + DECK_HEIGHT - 0.1, 0], reach: 1.2, room: 'corridor' });
  }
  for (let i = 0; i < Math.floor((f(DECKS - 1) + DECK_HEIGHT) / 0.7); i++) {
    o.push({ id: `rung${i}`, kind: 'handle', pos: [SHAFT.x0 - 0.02, 0.35 + i * 0.7, 0], reach: 1.0, room: 'shaft' });
  }
  for (const r of ROOMS) {
    const c: V3 = [(r.box.min[0] + r.box.max[0]) / 2, r.box.max[1] - 0.12, (r.box.min[2] + r.box.max[2]) / 2];
    o.push({ id: `hr_${r.id}`, kind: 'handle', pos: c, reach: 1.2, room: r.id });
  }

  const y3 = f(3);
  o.push({ id: 'seat', kind: 'seat', pos: [2.45, y3 + 0.9, 1.95], reach: 1.3, room: 'cockpit' });
  o.push({ id: 'systemsTest', kind: 'systemsTest', pos: [3.6, y3 + 0.95, 2.1], reach: 1.2, room: 'cockpit' });
  o.push({ id: 'autopilot', kind: 'autopilot', pos: [3.6, y3 + 0.95, 3.2], reach: 1.2, room: 'cockpit' });
  const y0 = f(0);
  o.push({ id: 'coolantPanel', kind: 'coolantPanel', pos: [1.4, y0 + 1.3, 2.95], reach: 1.4, room: 'engineering' });
  o.push({ id: 'lifeSupportPanel', kind: 'lifeSupportPanel', pos: [3.15, y0 + 1.3, -2.6], reach: 1.4, room: 'lifeSupport' });
  const y2 = f(2);
  o.push({ id: 'coffeeMachine', kind: 'coffeeMachine', pos: [-3.5, y2 + 1.2, -2.0], reach: 1.2, room: 'galley' });
  o.push({ id: 'cupDispenser', kind: 'cupDispenser', pos: [-3.6, y2 + 1.25, -2.7], reach: 1.1, room: 'galley' });

  // Velcro / attach points on work surfaces.
  const velcro: [string, V3, RoomId][] = [
    ['vDin1', [1.6, y2 + 0.84, -2.6], 'dining'],
    ['vDin2', [2.2, y2 + 0.84, -2.6], 'dining'],
    ['vDin3', [2.8, y2 + 0.84, -2.6], 'dining'],
    ['vGal1', [-3.65, y2 + 1.01, -1.5], 'galley'],
    ['vGal2', [-2.6, y2 + 1.01, -3.65], 'galley'],
    ['vGal3', [-1.6, y2 + 1.01, -3.65], 'galley'],
    ['vCom1', [-2.4, y2 + 0.79, 2.3], 'commons'],
    ['vCom2', [-1.6, y2 + 0.79, 2.3], 'commons'],
    ['vLab1', [1.8, f(1) + 1.01, -3.55], 'lab'],
    ['vLab2', [2.8, f(1) + 1.01, -3.55], 'lab'],
    ['vLab3', [2.1, f(1) + 0.84, -2.0], 'lab'],
    ['vEng1', [-3.0, y0 + 1.06, 3.55], 'engineering'],
    ['vEng2', [-2.0, y0 + 1.06, 3.55], 'engineering'],
    ['vMed1', [-2.2, f(1) + 0.86, -2.65], 'medical'],
    ['vCab1', [-2.0, f(1) + 0.61, 3.4], 'cabinA'],
    ['vCab2', [2.5, f(1) + 0.61, 3.4], 'cabinB'],
    ['vCok1', [3.6, y3 + 0.91, 2.6], 'cockpit'],
    ['vSto1', [-3.1, y0 + 0.86, -2.1], 'storage'],
    ['vSto2', [-1.0, y0 + 0.66, -2.0], 'storage'],
  ];
  for (const [id, pos, r] of velcro) o.push({ id, kind: 'velcro', pos, reach: 0.9, room: r });
  return o;
}

export const INTERACTIONS: InteractPoint[] = buildInteractions();

export function interaction(id: string): InteractPoint | undefined {
  return INTERACTIONS.find((i) => i.id === id);
}

/** Cup slot position inside the coffee machine. */
export const COFFEE_SLOT: V3 = [-3.68, f(2) + 1.02, -2.0];
export const COFFEE_NOZZLE: V3 = [-3.68, f(2) + 1.36, -2.0];
export const CUP_LIMIT = 8;

export const PROP_SPAWNS: PropSpawn[] = [
  { id: 'cup1', kind: 'cup', pos: [0, 0, 0], attach: 'vGal1' },
  { id: 'cup2', kind: 'cup', pos: [0, 0, 0], attach: 'vDin1' },
  { id: 'cup3', kind: 'cup', pos: [0, 0, 0], attach: 'vDin3' },
  { id: 'tray1', kind: 'tray', pos: [0, 0, 0], attach: 'vDin2' },
  { id: 'tray2', kind: 'tray', pos: [0, 0, 0], attach: 'vGal2' },
  { id: 'tray3', kind: 'tray', pos: [-1.6, f(2) + 1.2, -3.6] },
  { id: 'ball1', kind: 'ball', pos: [0.5, f(2) + 0.4, 2.2] },
  { id: 'tab1', kind: 'tablet', pos: [0, 0, 0], attach: 'vCom1' },
  { id: 'book1', kind: 'book', pos: [0, 0, 0], attach: 'vCom2' },
  { id: 'tab2', kind: 'tablet', pos: [0, 0, 0], attach: 'vLab1' },
  { id: 'box1', kind: 'box', pos: [0, 0, 0], attach: 'vLab2' },
  { id: 'box2', kind: 'box', pos: [2.2, f(1) + 0.9, -2.0] },
  { id: 'med1', kind: 'medkit', pos: [0, 0, 0], attach: 'vMed1' },
  { id: 'wr1', kind: 'wrench', pos: [0, 0, 0], attach: 'vEng1' },
  { id: 'wr2', kind: 'wrench', pos: [-2.0, f(0) + 1.2, 3.55] },
  { id: 'box3', kind: 'box', pos: [0, 0, 0], attach: 'vSto1' },
  { id: 'box4', kind: 'box', pos: [-1.0, f(0) + 0.9, -2.0] },
  { id: 'box5', kind: 'box', pos: [-2.0, f(0) + 0.3, -2.5] },
  { id: 'tab3', kind: 'tablet', pos: [0, 0, 0], attach: 'vCab1' },
  { id: 'book2', kind: 'book', pos: [0, 0, 0], attach: 'vCab2' },
  { id: 'tab4', kind: 'tablet', pos: [0, 0, 0], attach: 'vCok1' },
  { id: 'ball2', kind: 'ball', pos: [0, f(3) + 0.6, -2.0] },
];

/** All static colliders (surfaces + solid furniture). */
export function staticColliders(): Box[] {
  return [...SURFACES.map((s) => s.box), ...FURNITURE.filter((x) => x.solid).map((x) => x.box)];
}
