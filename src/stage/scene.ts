/**
 * @file The players on their stage, as the renderer wants them: who stands where, and for any
 * moment of the music what is lit, what is down and where the bows are. No DOM.
 */
import type { Near } from "./camera";
import { SLICE, another, lying, placing, type Place, type Slice } from "./ensemble";
import type { Figure } from "./types";
import { bowPose, inSpace, type Held } from "./hold";
import { figureOf, figures, instrumentOf, madeWithinFigures, type Instrument } from "./instruments";
import { add, cross, madeWithin, norm, scale, sub, type Part, type Vec3 } from "./solids";
import type { Renderer, Thing } from "./ink/ink";
import { meshing, type Mesh } from "./ink/mesh";
import { STILL, about, aimed, moved, outermost, placed, put, turned, type Pose } from "./ink/space";
import { atOnce } from "./pace";
import { Bowing, around, glow, isOn, lastBy, plectrumAt, pressed, slideAt, smooth, sprung, stopsOf, swing, type BowAt, type Reach, type Strike, type Struck } from "./playing";
import { Shelf } from "./shelf";
import type { Player, StageNote } from "./stage-model";
import { Sticks, type StickAt } from "./sticks";

/** How round is round (cm), from the audience and from close by. */
const FAR = 0.1, FINE = 0.02;
const GONE: Pose = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

export interface Seat {
  player: Player;
  figure: Figure;
  /** Which figure: "sax:65 far". */
  key: string;
  kind: string;
  instrument: Instrument;
  held: Held;
  at: Place;
  place: Pose;
  /** The figure in the room, and as it was last shown: whoever plays goes with it. */
  body: Pose;
  now: Pose;
  /** Which of the renderer's things it is. */
  thing: number;
  heart: Vec3;
  near: Near;
  /** Where one plays it, if that is somewhere else. */
  hands?: Near;
  /** Those of its corners that are furthest out, for framing. */
  outer: Vec3[];
  bowing?: Bowing;
  sticks?: Sticks;
  /** Where its slide has to be, note by note. */
  slides?: Reach[];
  /** What its plectrum strikes. */
  strikes?: Strike[];
  /** Silenced: from when on, where in the music they stopped moving, and when they were let back in. */
  still?: { from: number; at: number; to: number | null };
  /** The renderer's things for its sticks, one after another from here. */
  firstStick: number;
  /** What sounds, and what is held, as it was last shown. */
  struck: ReadonlyMap<string, Struck>;
  /** For each note of a stringed instrument, where it is stopped. */
  stops: Map<StageNote, { string: number; stop: number }>;
  /** What moves by itself: its name, and which pose it has. */
  limbs: Map<string, number>;
  /** Those of them that go with the music, whether or not a key is down. */
  alone: readonly string[];
  /** Its keys, and the parts each is made of. */
  byKey: Map<string, number[]>;
  mesh: Mesh;
  fine?: Mesh;
}

const meshes = new Shelf<Mesh>();
function* meshKept(key: string, parts: () => readonly Part[]): Generator<void, Mesh> {
  return meshes.get(key) ?? meshes.put(key, yield* meshing(parts()));
}
const meshOnce = (key: string, parts: () => readonly Part[]): Mesh => atOnce(meshKept(key, parts));

/** What a note of theirs lights, among those that are heard at the same time. */
function litBy({ stops, figure, instrument }: Seat, n: StageNote, notes: readonly StageNote[]): string[] {
  const stop = stops.get(n);
  if (stop || stops.size) return stop ? [`s${stop.string}`, `s${stop.string}f${stop.stop}`] : [];
  // Nobody blows a chord: of a section one sees whoever plays the highest. A bagpipe's drones sound along.
  const together = notes.filter((m) => Math.abs(m.start - n.start) < 0.02).map((m) => m.pitch), keys = figure.light([n.pitch], { among: together });
  return (keys.includes("blow") || instrument.oneByOne) && Math.max(...together) !== n.pitch ? [] : keys;
}
/** Seconds: whoever presses so little before a note begins means that one, and not the one that still sounds. */
const MEANT = 0.1;
/**
 * What a press on `key` plays at `t`, if a note has lit it: that note, with all that it lights. Of several, the one that
 * sounds, the last to begin. `yours`: it is your part, and silent; what begins within `ahead` seconds waits for you there already.
 */
export function playedBy(seat: Seat, key: string, t: number, yours = false, ahead = 0): { pitch: number; keys: string[] } | null {
  const notes = around(seat.player, t, undefined, ahead), far = (n: StageNote) => (n.start > t ? n.start - t : MEANT + Math.max(0, t - n.end));
  const [n] = notes.filter((n) => (n.volume > 0 || yours) && (n.start > t || glow(n, t) > 0) && litBy(seat, n, notes).includes(key)).sort((a, b) => far(a) - far(b));
  return n ? { pitch: n.pitch, keys: litBy(seat, n, notes) } : null;
}

/** On strings, what comes within `ahead` seconds: where it will be stopped, which depends on what is held. Without what sounds already. */
export function soonOn({ player, stops }: Seat, t: number, ahead: number): string[] {
  const keys = (are: (n: StageNote) => boolean) => around(player, t, 0, ahead).filter(are).flatMap((n) => { const s = stops.get(n); return s ? [`s${s.string}`, `s${s.string}f${s.stop}`] : []; }), lit = keys((n) => n.start <= t);
  return keys((n) => n.start > t).filter((k) => !lit.includes(k));
}

/** What goes with the music and not only with its own key: a bow, a slide, what rocks after a stroke or goes round. */
const aloneOf = (limb: string, { round }: Instrument, player: Player): boolean => /^(bow|plectrum|slide|d:.*)$/.test(limb) || round?.(limb, 0, player) !== undefined;
/** What moves by itself in a figure. */
const limbOf = (part: Part): string | null => part.limb ?? (/^k\d+$|^d:(crash|ride)$/.test(part.key ?? "") ? part.key! : null);

/** Where a slide has to be for these notes. */
const slidesOf = (figure: Figure, notes: readonly StageNote[]): Reach[] => notes.flatMap(({ start, pitch }) => { const at = figure.slide!.at(pitch); return at === null ? [] : [{ start, at }]; });
/** How far a bow goes to both sides, a slide in this music, and hammers above what they strike, in a figure's space: there is room for it in the picture. */
const reachOf = (figure: Figure, { notes }: Player, struck?: Instrument["struck"]): Vec3[] => {
  const b = figure.bowing, { slide } = figure;
  if (struck?.apart) { const { min, max } = figure.focus!; return [min[0], max[0]].flatMap((x) => [min[1], max[1]].map((y) => inSpace([x, y, max[2]]))); }
  if (slide) return [inSpace(add(slide.end, scale(figure.moves!.slide!, Math.max(0, ...slidesOf(figure, notes).map((s) => s.at)))))];
  return b ? [-0.8, 0.8].flatMap((draw) => [-1, 1].map((end) => placed(bowPose(figure, 1.5, draw), inSpace([b.hair[0] + end * b.reach, b.hair[1], b.hair[2]])))) : [];
};

/** What is over each piece of the floor, so many centimetres wide and deep, from how low to how high. */
class Floor {
  private readonly pieces = new Map<number, Slice>();
  constructor(private readonly wide: number, private readonly deep: number) {}
  put(x: number, y: number, low: number, high = low): void {
    const across = Math.round(x / this.wide), back = Math.round(y / this.deep), key = across * 4096 + back, s = this.pieces.get(key);
    if (!s) this.pieces.set(key, { x: across * this.wide, y: back * this.deep, low, high });
    else { if (low < s.low) s.low = low; if (high > s.high) s.high = high; }
  }
  get slices(): Slice[] { return [...this.pieces.values()]; }
}
/** What a figure takes up that is held so and looks at us; a slide, from where it is in to so far out. Whoever has been seen once is known. */
const outlines = new Shelf<readonly Slice[]>();
function outlineOf(key: string, figure: Figure, held: () => Pose, out: number): readonly Slice[] {
  const known = outlines.get(key);
  if (known) return known;
  const GRAIN = 3, floor = new Floor(GRAIN, GRAIN), pose = held();
  for (const part of figure.parts) if (part.mat !== "cell") for (const far of part.limb === "slide" && out ? [0, out] : [0]) for (const { pts } of part.faces) {
    const at = pts.map((p) => placed(pose, inSpace(far ? add(p, scale(figure.moves!.slide!, far)) : p)));
    // Along every edge, a step at a time.
    for (let k = 0; k < at.length; k++) {
      const a = at[k]!, b = at[k + 1 < at.length ? k + 1 : 0]!, x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], n = Math.ceil(Math.max(Math.abs(x), Math.abs(y)) / GRAIN);
      floor.put(a[0], a[1], a[2]);
      for (let m = 1; m < n; m++) floor.put(a[0] + (x * m) / n, a[1] + (y * m) / n, a[2] + (z * m) / n);
    }
  }
  return outlines.put(key, floor.slices);
}
/** All that is kept from one band to the next. */
export const SHELVES = [figures, meshes, outlines] as const;
/** The same, turned to where they look. */
function turnedBy(face: number, outline: readonly Slice[]): Slice[] {
  const pose = turned("z", face), floor = new Floor(SLICE, 16);
  for (const { x, y, low, high } of outline) { const [across, back] = placed(pose, [x, y, 0]); floor.put(across, back, low, high); }
  return floor.slices;
}

/** Who plays on what, and where everybody stands in a picture of that shape. */
export interface Seating { band: string; plays: Instrument[]; figures: { figure: Figure; key: string }[]; places: Place[]; rows: number; wide: number }
/** Applies `cm` tolerance to both the local `solids.ts` and the loaded Stage figures pack's `solids.ts`. */
const within = <T>(cm: number, make: () => T): T => madeWithin(cm, () => madeWithinFigures(cm, make));
const heldBy = (plays: Instrument, figure: Figure, sits: boolean, face = 0): Held => within(FAR, () => plays.hold(figure, { sits, face }));
/** Makes everybody who has not been made yet, and finds their seats, one after another: it can be done while others play. `before`: who was here. The same band keeps its seats, whatever it plays, until the picture has quite another shape, or one of them has grown over another. */
export function* seating(players: readonly Player[], wide: number, before?: Scene | null): Generator<void, Seating> {
  const plays = players.map(instrumentOf), figures: Seating["figures"] = [], outs: number[] = [], seen = players.map(() => [new Map<number, Slice[]>(), new Map<number, Slice[]>()] as const);
  const from = (i: number, sits: boolean) => { const { figure, key } = figures[i]!; return outlineOf(`${key} ${sits} ${outs[i]}`, figure, () => heldBy(plays[i]!, figure, sits).pose, outs[i]!); };
  const outline = (i: number, face: number, sits: boolean) => {
    const mine = seen[i]![sits ? 1 : 0];
    return mine.get(face) ?? mine.set(face, turnedBy(face, from(i, sits))).get(face)!;
  };
  for (const [i, player] of players.entries()) {
    const { figure, key } = figures[i] = within(FAR, () => figureOf(player, "far"));
    outs[i] = figure.slide ? Math.ceil(Math.max(0, ...slidesOf(figure, player.notes).map((s) => s.at))) : 0;
    yield; yield* meshKept(key, () => figure.parts); yield; from(i, Boolean(plays[i]!.sits)); yield;
  }
  const band = JSON.stringify(players.map((p, i) => [p.program, plays[i]!.kind, p.seat]));
  if (before?.band === band && !another(before.wide, wide)) {
    const { seats, rows } = before, places = seats.map((s) => s.at);
    if (seats.every((s, i) => s.key === figures[i]!.key) || !lying(places, rows, wide, outline)) return { band, plays, figures, places, rows, wide: before.wide };
    yield;
  }
  return { band, plays, figures, ...(yield* placing(players, wide, outline)), wide };
}

export class Scene {
  readonly seats: Seat[] = [];
  readonly things: Thing[] = [];
  readonly corners: Vec3[] = [];
  readonly rows: number;
  /** The shape of the picture that they have their seats for. */
  readonly wide: number;
  readonly band: string;

  constructor(players: readonly Player[], wide: number, before?: Scene | null, seated: Seating = atOnce(seating(players, wide, before))) {
    const { plays, figures, places } = seated;
    this.band = seated.band; this.rows = seated.rows; this.wide = seated.wide;
    players.forEach((player, i) => {
      const { x, y, face, sits } = places[i]!, place = put(moved(x, y, 0), turned("z", face)), instrument = plays[i]!, { kind, struck } = instrument, { figure, key } = figures[i]!, held = heldBy(plays[i]!, figure, sits, face);
      const body = put(place, held.pose), mesh = meshOnce(key, () => figure.parts);
      const limbs = new Map<string, number>(), byKey = new Map<string, number[]>();
      figure.parts.forEach((part, p) => {
        const limb = limbOf(part);
        if (limb && !limbs.has(limb)) limbs.set(limb, limbs.size + 1);
        if (part.key) (byKey.get(part.key) ?? byKey.set(part.key, []).get(part.key)!).push(p);
      });
      for (const { parts, pose } of held.things) this.things.push({ mesh: meshOnce(`thing ${parts.length} ${parts[0]?.mat}`, () => parts), poses: [put(place, pose)], of: () => 0 });
      const thing = this.things.push({ mesh, poses: [body, ...[...limbs.keys()].map(() => body)], of: (p) => limbs.get(limbOf(figure.parts[p]!) ?? "") ?? 0 }) - 1;
      const corners = [...mesh.hull.map((p) => placed(body, p)), ...reachOf(figure, player, struck).map((p) => placed(body, p)), ...held.things.flatMap((t) => meshOnce(`thing ${t.parts.length} ${t.parts[0]?.mat}`, () => t.parts).hull.map((p) => placed(put(place, t.pose), p)))];
      this.corners.push(...corners);
      const seat: Seat = {
        at: places[i]!,
        firstStick: this.things.length, player, figure, key, kind, instrument, held, place, body, now: body, thing, outer: outermost(corners), limbs, alone: [...limbs.keys()].filter((limb) => aloneOf(limb, instrument, player)), byKey, mesh, stops: new Map(), struck: new Map(),
        heart: placed(place, held.heart), near: { points: [...held.near.points.map((p) => placed(place, p)), ...(figure.slide ? reachOf(figure, player).map((p) => placed(body, p)) : [])], ahead: aimed(place, held.near.ahead) },
        ...(held.hands ? { hands: { points: held.hands.points.map((p) => placed(place, p)), ahead: aimed(place, held.hands.ahead) } } : {}),
      };
      this.seats.push(seat);
      if (struck) for (let k = 0; k < struck.most; k++) this.things.push({ mesh: meshOnce(`struck ${kind} ${figure.head ?? ""}`, () => struck.with(figure)), poses: [GONE], of: () => 0 });
      this.learn(seat, player);
    });
    // Nobody here needs more than four of a kind: afar and close by, what they strike with, what they sit on. The rest is for whoever comes back.
    for (const shelf of SHELVES) shelf.keep(4 * players.length + 24);
  }

  /** The same players with other notes. */
  learn(seat: Seat, player: Player): void {
    seat.player = player;
    seat.stops.clear();
    if (seat.instrument.struck) seat.sticks = new Sticks(seat.figure, player.notes, seat.instrument.struck);
    if (seat.figure.slide) seat.slides = slidesOf(seat.figure, player.notes);
    if (!seat.byKey.has("s0")) return;
    const { notes } = player, strikes: Strike[] = [];
    let ring: StageNote[] = [];
    for (let i = 0; i < notes.length; ) {
      const chord = [notes[i]!];
      while (notes[++i] && notes[i]!.start - chord[0]!.start < 0.02) chord.push(notes[i]!);
      // A string sounds one note: beside one that is held, another goes to another string. The same note again stays where it is, and in two voices at once it is on one string.
      ring = ring.filter((n) => n.end > chord[0]!.start + 0.03);
      const stops = stopsOf(seat.figure, chord.map((n) => n.pitch), ring.flatMap((n) => (chord.some((m) => m.pitch === n.pitch) ? [] : seat.stops.get(n)?.string ?? []))), open = (s: { string: number; stop: number }) => seat.figure.pitchOf(`s${s.string}f${s.stop}`) ?? 0;
      for (const n of chord) { const s = stops.find((s) => (open(s) - n.pitch) % 12 === 0 && !chord.some((m) => m.pitch !== n.pitch && seat.stops.get(m) === s)); if (s) seat.stops.set(n, s); }
      ring.push(...chord);
      const struck = stops.map((s) => s.string);
      if (struck.length) strikes.push({ start: chord[0]!.start, from: Math.min(...struck), to: Math.max(...struck) });
    }
    if (seat.figure.plectrum) seat.strikes = strikes;
    if (seat.figure.bowing) seat.bowing = new Bowing(player.program === 32 ? [] : notes, (chord) => {
      // On the highest that begins, and on the one beside it if that sounds too, be it only because it is held.
      const on = (some: readonly StageNote[]) => some.flatMap((n) => seat.stops.get(n)?.string ?? []), at = chord[0]!.start, mine = on(chord), top = Math.max(...mine);
      const all = [...mine, ...on(around(player, at, 0, 0).filter((n) => !n.plucked && n.end > at + 0.03))];
      return mine.length ? [top - 1, top, top + 1].filter((s) => all.includes(s)).slice(0, 2) : [1.5];
    });
  }

  /** The finer solids of a player somebody comes close to: at once, or one part after another. */
  refine(seat: Seat): void { atOnce(this.refining(seat)); }
  *refining(seat: Seat): Generator<void, void> {
    const { figure } = within(FINE, () => figureOf(seat.player, "fine"));
    yield;
    this.things[seat.thing]!.fine = seat.fine = yield* meshKept(`${seat.key} fine`, () => figure.parts);
  }

  /**
   * Everybody at `t`. `hands`: what is pressed by whoever looks on, for each player's part, from 0 to 1.
   * Before the music has begun nothing is lit, and the bows are on their strings. `calm`: bows, sticks and strings keep still.
   */
  show(ink: Renderer, t: number, dark = false, hands?: (player: string) => ReadonlyMap<string, number> | undefined, calm = false, yours: string | null = null): void {
    // Whoever has drawn the last picture knows it, and is told what is different.
    const anew = ink !== this.ink;
    this.ink = ink;
    // Where one of them cannot be shown, the others are.
    let wrong: unknown;
    for (const seat of this.seats) try {
      const { player, figure, thing } = seat, struck = new Map<string, Struck>(), was = seat.struck;
      const take = (key: string, by: Struck) => {
        const has = struck.get(key);
        struck.set(key, has ? { sounds: Math.max(has.sounds, by.sounds), hand: Math.max(has.hand, by.hand), down: Math.max(has.down, by.down), swings: Math.max(has.swings, by.swings), held: Math.max(has.held ?? 0, by.held ?? 0), on: has.on || by.on, stop: by.sounds + by.hand >= has.sounds + has.hand ? by.stop : has.stop } : by);
      };
      const notes = dark ? [] : around(player, t);
      for (const n of notes) {
        // Who is silenced shows nothing. Only for you there is what you could play.
        if (n.volume === 0 && player.id !== yours) continue;
        const lit = glow(n, t), mine = n.volume === 0, stop = seat.stops.get(n);
        const by: Struck = { sounds: mine ? 0 : lit, hand: mine ? lit * 0.5 : 0, down: (seat.instrument.plucked ? sprung : pressed)(n, t), swings: seat.instrument.plucked && !mine ? swing(n, t, false) : 0, on: isOn(n, t) };
        if (stop) {
          take(`s${stop.string}`, { ...by, swings: mine ? 0 : swing(n, t, !n.plucked && player.program !== 32 && figure.bowing !== undefined), stop: 2 ** (-stop.stop / 12) });
          take(`s${stop.string}f${stop.stop}`, by);
        } else for (const key of litBy(seat, n, notes)) take(key, figure.kind === "drums" && key !== "open" ? { ...by, down: calm ? 0 : pressed({ ...n, end: n.start }, t) } : by);
      }
      for (const [key, by] of hands?.(player.id) ?? []) {
        const [, string, stop] = /^s(\d+)f(\d+)$/.exec(key) ?? [], rings: Struck = { sounds: 0, hand: by, down: by, swings: by * 0.7, held: by, on: by === 1 };
        take(key, rings);
        if (string) take(`s${string}`, { ...rings, stop: 2 ** (-Number(stop) / 12) });
      }
      seat.struck = struck;
      const light = (p: number, s?: Struck) => { if (s && figure.parts[p]!.limb !== "bow") ink.light(thing, p, s.sounds, s.hand, (calm ? 0 : s.swings) * (seat.instrument.swing ?? SWING), s.stop ?? 1); else ink.light(thing, p, 0); };
      if (anew) figure.parts.forEach((part, p) => light(p, struck.get(part.key ?? "")));
      else {
        for (const key of was.keys()) if (!struck.has(key)) for (const p of seat.byKey.get(key) ?? []) light(p);
        for (const [key, s] of struck) for (const p of seat.byKey.get(key) ?? []) light(p, s);
      }
      // Whoever plays goes with it.
      const how = this.moves(seat, t), sways = seat.bowing && seat.kind !== "bass" && !calm, before = seat.now;
      seat.now = sways ? put(seat.place, turned("y", dark ? 0 : how((t) => seat.bowing!.sway(t), mix) * 1.4), seat.held.pose) : seat.body;
      const goes = (limb: string) => { const k = seat.limbs.get(limb); if (k) ink.pose(thing, k, put(seat.now, this.limb(seat, limb, t, this.round(seat, limb, t, calm) ?? struck.get(limb)?.down ?? 0, calm))); };
      if (anew || seat.now !== before) { ink.pose(thing, 0, seat.now); for (const limb of seat.limbs.keys()) goes(limb); }
      else for (const limb of new Set([...seat.alone, ...was.keys(), ...struck.keys()])) goes(limb);
      seat.sticks && (dark || calm ? seat.sticks.at(-9) : how(seat.sticks.at.bind(seat.sticks), betweenSticks)).forEach(({ tip, along }, k) => ink.pose(seat.firstStick + k, 0, put(seat.body, lyingFrom(tip, along))));
      // Whose chords are gone lays two mallets aside.
      if (seat.sticks) for (let k = seat.sticks.count; k < seat.instrument.struck!.most; k++) ink.pose(seat.firstStick + k, 0, GONE);
    } catch (error) { wrong ??= error; }
    if (wrong) throw wrong;
  }
  private ink: Renderer | null = null;

  /** Whether somebody is silenced from `t` on, or heard again. */
  hush(seat: Seat, silent: boolean, t: number): void {
    if (silent && (!seat.still || seat.still.to !== null)) seat.still = { from: t, at: this.inTheAir(seat, t), to: null };
    else if (!silent && seat.still?.to === null) seat.still.to = t;
  }
  /** When next nothing touches anything: there somebody stops who is silenced now. */
  private inTheAir(seat: Seat, t: number): number {
    const { sticks } = seat;
    if (!sticks) return t + 0.15;
    // Every hand as high as they all get within the next half second.
    let [best, at] = [-Infinity, t];
    for (let k = 1; k <= 25; k++) { const low = Math.min(...sticks.at(t + k * 0.02).map((s) => s.lift)); if (low > best + 0.5) [best, at] = [low, t + k * 0.02]; }
    return at;
  }
  /** How something about a player moves at `t`: with the music, or, silenced, up to where they stop; and from there back into it. */
  private moves({ still }: Seat, t: number): <T>(at: (t: number) => T, between: (a: T, b: T, k: number) => T) => T {
    if (!still) return (at) => at(t);
    const held = t >= still.from ? Math.min(t, still.at) : still.at;
    if (still.to === null) return (at) => at(held);
    const back = t < still.to ? 1 : smooth((t - still.to) / COMES_BACK);
    return back >= 1 ? (at) => at(t) : (at, between) => between(at(held), at(t), back);
  }
  /** What goes round by itself: how often it has by now. */
  private round(seat: Seat, limb: string, t: number, calm: boolean): number | undefined {
    const { player, instrument } = seat, at = (t: number) => instrument.round?.(limb, t, player);
    return at(t) === undefined ? undefined : calm ? 0 : this.moves(seat, t)((t) => at(t)!, mix);
  }
  /** How far a bow is off its strings because of that, from 0 to 1. */
  private hushed({ still }: Seat, t: number): number {
    if (!still) return 0;
    if (still.to === null) return t >= still.from ? smooth((t - still.from) / LETS_GO) : 1;
    return t < still.to ? 0 : 1 - smooth((t - still.to) / COMES_BACK);
  }

  private limb(seat: Seat, limb: string, t: number, down: number, calm: boolean): Pose {
    const { figure } = seat;
    if (limb === "bow") {
      if (seat.player.program === 32) return GONE;
      const { draw, string, near, lift } = calm ? { draw: 0, string: 1.5, near: 0.4, lift: 0 } : this.moves(seat, t)((t) => seat.bowing!.at(t), betweenBows);
      return bowPose(figure, string, draw, near, Math.max(lift, calm ? 0 : LIFTED * this.hushed(seat, t)));
    }
    if (limb === "plectrum") {
      const { past, lift } = figure.plectrum!, { string, off } = this.moves(seat, t)((t) => plectrumAt(seat.strikes!, t, calm), (a, b, k) => ({ string: mix(a.string, b.string, k), off: mix(a.off, b.off, k) }));
      return moved(...inSpace(add(past(string), scale(lift, off))));
    }
    // A woodwind's key turns on its rod: what is on the other side of it goes up.
    const hinge = figure.hinges?.get(limb);
    if (hinge) return about(inSpace(hinge[0]), turned(hinge[2] ?? "z", hinge[1] * down));
    const goes = figure.moves?.[limb];
    if (limb === "slide") {
      down = this.moves(seat, t)((t) => slideAt(seat.slides!, t, calm), mix);
      // A hand that shows it a place takes it there.
      for (const [key, by] of seat.struck) if (by.held && /^p\d$/.test(key)) down = mix(down, figure.slide!.at(figure.pitchOf(key)!)!, by.held);
    }
    if (goes) return moved(...inSpace(scale(goes, down)));
    const part = figure.parts[seat.byKey.get(limb)![0]!]!, { min, max } = part.box, long = max[1] - min[1];
    if (limb.startsWith("d:")) {
      // Struck, a cymbal rocks on its stand, and comes to rest.
      const i = lastBy(seat.player.notes, seat.still && seat.still.to === null ? Math.min(t, seat.still.from) : t); let n: StageNote | undefined;
      for (let k = i; k >= 0 && seat.player.notes[k]!.start > t - 4; k--) if (figure.light([seat.player.notes[k]!.pitch])[0] === limb) { n = seat.player.notes[k]!; break; }
      const past = n ? t - n.start : 9;
      return about(inSpace([(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]), turned("x", n && !calm && past < 4 ? -5 * Math.min(1.3, n.loud) * Math.exp(-past / 0.7) * Math.sin(past * 11) : 0));
    }
    // Bars do not go down; what strikes them does.
    if (seat.instrument.struck) return STILL;
    // A key turns about a point behind what one sees of it.
    return about(inSpace([0, min[1] - long * 0.4, min[2]]), turned("x", (Math.asin(KEY_DIP / (long * 1.4)) * 180 * down) / Math.PI));
  }
}
/** Something made along +x from the origin: from `tip` along `way`, both in a figure's frame. */
function lyingFrom(tip: Vec3, way: Vec3): Pose {
  const o = inSpace(tip), x = norm(inSpace(way)), y = norm(cross([0, 0, 1], x)), z = cross(x, y);
  return [x[0], y[0], z[0], o[0], x[1], y[1], z[1], o[1], x[2], y[2], z[2], o[2]];
}
/** Seconds in which somebody who is silenced takes the bow off, and in which they are back in the music. */
const LETS_GO = 0.3, COMES_BACK = 0.4, LIFTED = 6;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const betweenBows = (a: BowAt, b: BowAt, k: number): BowAt => ({ draw: mix(a.draw, b.draw, k), string: mix(a.string, b.string, k), near: mix(a.near, b.near, k), lift: mix(a.lift, b.lift, k) });
const betweenSticks = (a: StickAt[], b: StickAt[], k: number): StickAt[] => a.map((s, i) => ({ lift: mix(s.lift, b[i]!.lift, k), tip: add(s.tip, scale(sub(b[i]!.tip, s.tip), k)), along: norm(add(s.along, scale(sub(b[i]!.along, s.along), k))) }));
/** How far down a key goes (cm), and how far a string swings to each side in its middle, unless its entry says so. */
const KEY_DIP = 1, SWING = 0.14;
