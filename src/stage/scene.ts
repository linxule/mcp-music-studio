/**
 * @file The players on their stage, as the renderer wants them: who stands where, and for any
 * moment of the music what is lit, what is down and where the bows are. No DOM.
 */
import { figureOf } from "./band";
import { outermost, type Near } from "./camera";
import { SLICE, another, kindOf, placesFor, type Kind, type Place, type Slice } from "./ensemble";
import type { Figure } from "./figures";
import { bowPose, hold, inSpace, resounds, type Held } from "./hold";
import { add, cross, madeWithin, norm, scale, sub, type Part, type Vec3 } from "./solids";
import type { Renderer, Thing } from "./ink/ink";
import { meshOf, type Mesh } from "./ink/mesh";
import { STILL, about, aimed, moved, placed, put, turned, type Pose } from "./ink/space";
import { Bowing, around, glow, lastBy, pressed, slideAt, smooth, stopsOf, swing, type BowAt, type Reach, type Struck } from "./playing";
import { isElectric, type Player, type StageNote } from "./stage-model";
import { Sticks, mallet, stick, type StickAt } from "./sticks";

/** How round is round (cm), from the audience and from close by. */
const FAR = 0.1, FINE = 0.02;
const GONE: Pose = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

export interface Seat {
  player: Player;
  figure: Figure;
  /** Which figure: "bowed:cello". */
  key: string;
  kind: Kind;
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
  /** Its keys, and the parts each is made of. */
  byKey: Map<string, number[]>;
  mesh: Mesh;
  fine?: Mesh;
}

const meshes = new Map<string, Mesh>();
/** How long making them has taken here, and for how many corners. */
const made = { ms: 0, corners: 1 };
const meshOnce = (key: string, parts: () => readonly Part[]): Mesh => {
  const known = meshes.get(key);
  if (known) return known;
  const began = performance.now(), mesh = meshOf(parts());
  made.ms += performance.now() - began; made.corners += mesh.index.length;
  meshes.set(key, mesh);
  return mesh;
};

/** What moves by itself in a figure. */
const limbOf = (part: Part): string | null => part.limb ?? (/^k\d+$|^d:(crash|ride)$/.test(part.key ?? "") ? part.key! : null);

/** Where a slide has to be for these notes. */
const slidesOf = (figure: Figure, notes: readonly StageNote[]): Reach[] => notes.flatMap(({ start, pitch }) => { const at = figure.slide!.at(pitch); return at === null ? [] : [{ start, at }]; });
/** How far a bow goes to both sides, and a slide in this music, in a figure's space: there is room for it in the picture. */
const reachOf = (figure: Figure, { notes }: Player): Vec3[] => {
  const b = figure.bowing, { slide } = figure;
  if (slide) return [inSpace(add(slide.end, scale(figure.moves!.slide!, Math.max(0, ...slidesOf(figure, notes).map((s) => s.at)))))];
  return b ? [-0.8, 0.8].flatMap((draw) => [-1, 1].map((end) => placed(bowPose(figure, 1.5, draw), inSpace([b.hair[0] + end * b.reach, b.hair[1], b.hair[2]])))) : [];
};

/** What is over each piece of the floor, so many centimetres wide and deep, from how low to how high. */
class Floor {
  private readonly pieces = new Map<number, Slice>();
  constructor(private readonly wide: number, private readonly deep: number) {}
  put(x: number, y: number, low: number, high = low): void {
    const [across, back] = [Math.round(x / this.wide), Math.round(y / this.deep)], key = across * 4096 + back, s = this.pieces.get(key);
    if (!s) this.pieces.set(key, { x: across * this.wide, y: back * this.deep, low, high });
    else { s.low = Math.min(s.low, low); s.high = Math.max(s.high, high); }
  }
  get slices(): Slice[] { return [...this.pieces.values()]; }
}
/** What a figure takes up that is held so and looks at us; a slide, from where it is in to so far out. Whoever has been seen once is known. */
const outlines = new Map<string, readonly Slice[]>();
function outlineOf(key: string, figure: Figure, pose: Pose, out: number): readonly Slice[] {
  const known = outlines.get(key);
  if (known) return known;
  const GRAIN = 3, floor = new Floor(GRAIN, GRAIN);
  for (const part of figure.parts) if (part.mat !== "cell") for (const far of part.limb === "slide" && out ? [0, out] : [0]) for (const { pts } of part.faces) {
    const at = pts.map((p) => placed(pose, inSpace(far ? add(p, scale(figure.moves!.slide!, far)) : p)));
    at.forEach((a, k) => {
      const b = at[(k + 1) % at.length]!, n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / GRAIN));
      for (let m = 0; m < n; m++) floor.put(a[0] + ((b[0] - a[0]) * m) / n, a[1] + ((b[1] - a[1]) * m) / n, a[2] + ((b[2] - a[2]) * m) / n);
    });
  }
  outlines.set(key, floor.slices);
  return outlines.get(key)!;
}
/** The same, turned to where they look. */
function turnedBy(face: number, outline: readonly Slice[]): Slice[] {
  const pose = turned("z", face), floor = new Floor(SLICE, 16);
  for (const { x, y, low, high } of outline) { const [across, back] = placed(pose, [x, y, 0]); floor.put(across, back, low, high); }
  return floor.slices;
}

export class Scene {
  readonly seats: Seat[] = [];
  readonly things: Thing[] = [];
  readonly corners: Vec3[] = [];
  readonly rows: number;
  /** The shape of the picture that they have their seats for. */
  readonly wide: number;
  private readonly band: string;

  /** `before`: who was here. The same band keeps its seats, whatever it plays, until the picture has quite another shape. */
  constructor(players: readonly Player[], wide: number, before?: Scene | null) {
    const kinds = players.map(kindOf), figures = players.map((p) => madeWithin(FAR, () => figureOf(p, "far")));
    const heldBy = (i: number, sits: boolean, face = 0) => madeWithin(FAR, () => hold(figures[i]!.figure, kinds[i]!, { sits: sits || (kinds[i] === "guitar" && !isElectric(players[i]!.program)), face }));
    this.band = JSON.stringify(players.map((p) => [p.program, p.seat]));
    const stay = before?.band === this.band && !another(before.wide, wide), seen = new Map<string, Slice[]>();
    const outs = figures.map(({ figure }, i) => (figure.slide ? Math.ceil(Math.max(0, ...slidesOf(figure, players[i]!.notes).map((s) => s.at))) : 0));
    const { places, rows } = stay ? { places: before.seats.map((s) => s.at), rows: before.rows } : placesFor(players, wide, (i, face, sits) => {
      const { figure, key } = figures[i]!, who = `${kinds[i]} ${key} ${sits} ${outs[i]}`, there = `${who} ${face}`;
      return seen.get(there) ?? seen.set(there, turnedBy(face, outlineOf(who, figure, heldBy(i, sits).pose, outs[i]!))).get(there)!;
    });
    this.rows = rows; this.wide = stay ? before.wide : wide;
    players.forEach((player, i) => {
      const { x, y, face, sits } = places[i]!, place = put(moved(x, y, 0), turned("z", face)), kind = kinds[i]!, { figure, key } = figures[i]!, held = heldBy(i, sits, face);
      const body = put(place, held.pose), mesh = meshOnce(key, () => figure.parts);
      const limbs = new Map<string, number>(), byKey = new Map<string, number[]>();
      figure.parts.forEach((part, p) => {
        const limb = limbOf(part);
        if (limb && !limbs.has(limb)) limbs.set(limb, limbs.size + 1);
        if (part.key) (byKey.get(part.key) ?? byKey.set(part.key, []).get(part.key)!).push(p);
      });
      for (const { parts, pose } of held.things) this.things.push({ mesh: meshOnce(`thing ${parts.length} ${parts[0]?.mat}`, () => parts), poses: [put(place, pose)], of: () => 0 });
      const thing = this.things.push({ mesh, poses: [body, ...[...limbs.keys()].map(() => body)], of: (p) => limbs.get(limbOf(figure.parts[p]!) ?? "") ?? 0 }) - 1;
      const corners = [...mesh.hull.map((p) => placed(body, p)), ...reachOf(figure, player).map((p) => placed(body, p)), ...held.things.flatMap((t) => meshOnce(`thing ${t.parts.length} ${t.parts[0]?.mat}`, () => t.parts).hull.map((p) => placed(put(place, t.pose), p)))];
      this.corners.push(...corners);
      const seat: Seat = {
        at: places[i]!,
        firstStick: this.things.length, player, figure, key, kind, held, place, body, now: body, thing, outer: outermost(corners), limbs, byKey, mesh, stops: new Map(), struck: new Map(),
        heart: placed(place, held.heart), near: { points: [...held.near.points.map((p) => placed(place, p)), ...(figure.slide ? reachOf(figure, player).map((p) => placed(body, p)) : [])], ahead: aimed(place, held.near.ahead) },
        ...(held.hands ? { hands: { points: held.hands.points.map((p) => placed(place, p)), ahead: aimed(place, held.hands.ahead) } } : {}),
      };
      this.seats.push(seat);
      if (kind === "drums" || kind === "mallets") for (let k = 0; k < (kind === "drums" ? 2 : 4); k++) this.things.push({ mesh: meshOnce(kind === "drums" ? "stick" : "mallet", kind === "drums" ? stick : mallet), poses: [GONE], of: () => 0 });
      this.learn(seat, player);
    });
  }

  /** The same players with other notes. */
  learn(seat: Seat, player: Player): void {
    seat.player = player;
    seat.stops.clear();
    if (seat.kind === "drums" || seat.kind === "mallets") seat.sticks = new Sticks(seat.figure, player.notes);
    if (seat.figure.slide) seat.slides = slidesOf(seat.figure, player.notes);
    if (!seat.byKey.has("s0")) return;
    const { notes } = player;
    for (let i = 0; i < notes.length; ) {
      const chord = [notes[i]!];
      while (notes[++i] && notes[i]!.start - chord[0]!.start < 0.02) chord.push(notes[i]!);
      const stops = stopsOf(seat.figure, chord.map((n) => n.pitch)), open = (s: { string: number; stop: number }) => seat.figure.pitchOf(`s${s.string}f${s.stop}`) ?? 0;
      for (const n of chord) { const s = stops.find((s) => (open(s) - n.pitch) % 12 === 0 && ![...chord].some((m) => m !== n && seat.stops.get(m) === s)); if (s) seat.stops.set(n, s); }
    }
    if (seat.figure.bowing) seat.bowing = new Bowing(player.program === 32 ? [] : notes, (pitches) => { const on = stopsOf(seat.figure, pitches).map((s) => s.string).sort(); return on.length > 2 ? on.slice(-2) : on.length ? on : [1.5]; });
  }

  /** Milliseconds it will take to refine somebody, at a guess: made finely, a figure has about twice the corners. */
  takes(seat: Seat): number { return meshes.has(`${seat.key} fine`) ? 0 : (2.2 * seat.mesh.index.length * made.ms) / made.corners; }
  /** The finer solids of a player somebody comes close to. */
  refine(seat: Seat): void {
    seat.fine ??= meshOnce(`${seat.key} fine`, () => madeWithin(FINE, () => figureOf(seat.player, "fine")).figure.parts);
    this.things[seat.thing]!.fine = seat.fine;
  }

  /**
   * Everybody at `t`. `hands`: what is pressed by whoever looks on, for each player's part, from 0 to 1.
   * Before the music has begun nothing is lit, and the bows are on their strings. `calm`: bows, sticks and strings keep still.
   */
  show(ink: Renderer, t: number, dark = false, hands?: (player: string) => ReadonlyMap<string, number> | undefined, calm = false, yours: string | null = null): void {
    for (const seat of this.seats) {
      const { player, figure, thing } = seat, struck = new Map<string, Struck>();
      const take = (key: string, by: Struck) => {
        const has = struck.get(key);
        struck.set(key, has ? { sounds: Math.max(has.sounds, by.sounds), hand: Math.max(has.hand, by.hand), down: Math.max(has.down, by.down), swings: Math.max(has.swings, by.swings), held: Math.max(has.held ?? 0, by.held ?? 0), stop: by.sounds + by.hand >= has.sounds + has.hand ? by.stop : has.stop } : by);
      };
      let sings = 0;
      const notes = dark ? [] : around(player, t), blown = seat.byKey.has("blow");
      for (const n of notes) {
        // Who is silenced shows nothing. Only for you there is what you could play.
        if (n.volume === 0 && player.id !== yours) continue;
        const lit = glow(n, t), mine = n.volume === 0, stop = seat.stops.get(n);
        const by: Struck = { sounds: mine ? 0 : lit, hand: mine ? lit * 0.5 : 0, down: pressed(n, t), swings: 0 };
        if (!mine) sings = Math.max(sings, lit * Math.min(1, 0.5 + 0.4 * n.loud));
        if (stop) {
          take(`s${stop.string}`, { ...by, swings: mine ? 0 : swing(n, t, !n.plucked && player.program !== 32 && figure.kind === "bowed"), stop: 2 ** (-stop.stop / 12) });
          take(`s${stop.string}f${stop.stop}`, by);
        // Nobody blows a chord: of a section one sees whoever plays the highest.
        } else if (!seat.stops.size && !(blown && notes.some((m) => m.pitch > n.pitch && Math.abs(m.start - n.start) < 0.02))) for (const key of figure.light([n.pitch])) take(key, by);
      }
      for (const [key, by] of hands?.(player.id) ?? []) {
        const [, string, stop] = /^s(\d+)f(\d+)$/.exec(key) ?? [], rings: Struck = { sounds: 0, hand: by, down: by, swings: by * 0.7, held: by };
        take(key, rings);
        if (string) take(`s${string}`, { ...rings, stop: 2 ** (-Number(stop) / 12) });
      }
      seat.struck = struck;
      figure.parts.forEach((part, p) => {
        const s = part.key ? struck.get(part.key) : undefined;
        if (s && part.limb !== "bow") ink.light(thing, p, s.sounds, s.hand, (calm ? 0 : s.swings) * (SWING[seat.kind] ?? SWING.guitar!), s.stop ?? 1);
        else ink.light(thing, p, sings && resounds(figure, part) ? -0.85 * sings : 0);
      });
      for (const [limb, k] of seat.limbs) ink.pose(thing, k, put(seat.body, this.limb(seat, limb, t, struck.get(limb)?.down ?? 0, calm)));
      const how = this.moves(seat, t);
      seat.sticks && (dark || calm ? seat.sticks.at(-9) : how(seat.sticks.at.bind(seat.sticks), betweenSticks)).forEach(({ tip, along }, k) => ink.pose(seat.firstStick + k, 0, put(seat.body, lyingFrom(tip, along))));
      // Whoever plays goes with it.
      seat.now = seat.body;
      if (seat.bowing && seat.kind !== "bass" && !calm) {
        const lean = dark ? 0 : how((t) => seat.bowing!.sway(t), mix) * 1.4, sway = put(seat.place, turned("y", lean), seat.held.pose);
        ink.pose(thing, 0, seat.now = sway);
        for (const [limb, k] of seat.limbs) ink.pose(thing, k, put(sway, this.limb(seat, limb, t, 0, calm)));
      }
    }
  }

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
    // A woodwind's key turns on its rod: what is on the other side of it goes up.
    const hinge = figure.hinges?.get(limb);
    if (hinge) return about(inSpace(hinge[0]), turned("z", hinge[1] * down));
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
    if (figure.kind === "mallets") return STILL;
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
/** How far down a key goes (cm), and how far a string swings to each side in its middle. */
const KEY_DIP = 1;
const SWING: Record<string, number> = { violin: 0.13, viola: 0.15, cello: 0.24, bass: 0.36, harp: 0.5, guitar: 0.14 };
