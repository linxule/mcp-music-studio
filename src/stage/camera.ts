/**
 * @file One camera. A view is a point that is looked at, from which side, and from how far.
 *
 * - Left alone it listens. It shows a band all of it, and goes up to somebody who plays alone for
 *   long enough, to where their sound is made; it is back before the others come in. All of that
 *   is worked out from the notes beforehand, so a moment always looks the same. Nobody is cut in half.
 * - Whoever turns it or comes closer has it, until they are back at the whole band.
 *   The whole band is the furthest there is, from every side; every way out ends there,
 *   and until the music sets out again it stays with everybody.
 */
import { add, dot, norm, scale, sub, type Vec3 } from "./solids";
import { axesOf, framed, seenAt, type Margins, type Shot } from "./ink/space";
import { lastBy, smooth } from "./playing";
import { instrumentOf } from "./instruments";
import type { Player } from "./stage-model";

export interface Side {
  /** Degrees: how far to the audience's right one stands, and how far one looks down. */
  round: number;
  down: number;
}
export interface View extends Side {
  at: Vec3;
  /** Centimetres from the eye to `at`. */
  away: number;
  /** Half the picture's height, as far away as it is high. */
  lens: number;
  /** 0: the whole band. 1: close to one of them, the others pale behind. */
  close: number;
}
/** What of a player has to be in the picture. */
/** Whether there is something ahead of a point (its distance in centimetres), and whether the point is inside of something. */
export interface Solids { ahead(from: Vec3, way: Vec3): number; around(at: Vec3): boolean }
/** So far (cm) an eye stays away from what it looks at. */
const CLEAR = 4;
/** Centimetres between the eye and what somebody plays, when one comes closer step by step. */
const ARM = 45;
export interface Subject { outer: readonly Vec3[]; near: Near }
/** From close by: what has to be in the picture, and which way one looks. */
export interface Near { points: readonly Vec3[]; ahead: Vec3 }

const LENS = 0.19;
const FRONT_DOWN = 17;
const AROUND: Margins = { left: 0.05, right: 0.05, top: 0.1, bottom: 0.07 };
const NEAR_BY: Margins = { left: 0.06, right: 0.06, top: 0.07, bottom: 0.07 };

const deg = 180 / Math.PI;
const between = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** From one side to another the short way round. */
const turn = (a: number, b: number, k: number) => a + ((((b - a) % 360) + 540) % 360 - 180) * k;

/** From one side to another the short way round, in degrees: to the right or (less than 0) to the left. */
export const shortest = (a: Side, b: Side): number => turn(0, b.round - a.round, 1);

export const aheadOf = ({ round, down }: Side): Vec3 => [-Math.sin(round / deg) * Math.cos(down / deg), Math.cos(round / deg) * Math.cos(down / deg), -Math.sin(down / deg)];
export function sideOf(ahead: Vec3): Side {
  const a = norm(ahead);
  return { round: Math.atan2(-a[0], a[1]) * deg, down: Math.asin(-a[2]) * deg };
}
export const shotOf = (v: View): Shot => ({ eye: sub(v.at, scale(aheadOf(v), v.away)), at: v.at, lens: v.lens });

/** The nearest view from which nothing of `points` is cut, with all of it in the middle. */
export function viewOf(points: readonly Vec3[], side: Side, aspect: number, margins: Margins, close = 0, lens = LENS): View {
  const ahead = aheadOf(side), shot = framed(points, ahead, lens, aspect, margins);
  return { at: shot.at, round: side.round, down: side.down, away: dot(sub(shot.at, shot.eye), ahead), lens, close };
}

/** How far the aim has come when the picture is `k` of the way to being `r` times as large: so that one point of it stands still, instead of running off the closer one comes. */
const along = (r: number, k: number): number => (Math.abs(r - 1) < 1e-3 ? k : (r ** k - 1) / (r - 1));

/** Between two views: evenly, the distance by its logarithm. */
/**
 * A way from one view to another. `round`: how far round it goes, chosen once for a whole way. Whoever sits
 * with their back to us is half a turn away, and a camera that sways a little would find now the one side
 * shorter and now the other.
 */
export const blend = (a: View, b: View, k: number, round = shortest(a, b)): View => k <= 0 ? a : k >= 1 ? b : ({
  at: add(a.at, scale(sub(b.at, a.at), along((b.away * b.lens) / (a.away * a.lens), k))), round: a.round + (round + turn(0, b.round - a.round - round, 1)) * k, down: lerp(a.down, b.down, k),
  away: Math.exp(lerp(Math.log(a.away), Math.log(b.away), k)), lens: Math.exp(lerp(Math.log(a.lens), Math.log(b.lens), k)), close: lerp(a.close, b.close, k),
});

/** Seconds for a way somebody has asked for: longer for a longer one. */
export function secondsFor(a: View, b: View): number {
  const turned = Math.abs(shortest(a, b)) + Math.abs(b.down - a.down), nearer = Math.abs(Math.log(b.away / a.away)), aside = Math.hypot(...sub(b.at, a.at)) / Math.min(a.away, b.away);
  return Math.min(1.7, 0.45 + 0.3 * nearer + 0.006 * turned + 0.2 * aside);
}

// -----------------------------------------------------------------------------
// Listening
// -----------------------------------------------------------------------------

/** From a moment on, who plays. */
export interface Cast { start: number; who: number[] }
/** A rest this short is part of playing; a cast that lasts less is not worth a way there and back. */
const BREATH = 2.5, WORTH = 6;
/** Seconds for a way it takes by itself, and at most for one right up to somebody, who has to play alone for as long as there and back takes. */
const WAY = 2.6, WAY_UP = 6, SOLO = 2 * WAY_UP;

const within = (a: readonly number[], b: readonly number[]) => a.every((i) => b.includes(i));

/**
 * Who plays when. Where everybody does all the time there is one cast. Of two that follow each other one has
 * all of the other's: whoever takes turns is seen together, and nobody has to be left before they have finished.
 */
export function castsOf(players: readonly Player[]): Cast[] {
  const everybody = players.map((_, i) => i);
  if (players.length < 2) return [{ start: -Infinity, who: everybody }];
  const turns = players.map((p) => {
    const spans: [number, number][] = [];
    for (const n of p.notes) { const last = spans.at(-1); if (last && n.start - last[1] < BREATH) last[1] = Math.max(last[1], n.end); else spans.push([n.start, n.end]); }
    return spans;
  });
  const edges = [...new Set(turns.flat(2))].sort((a, b) => a - b), end = edges.at(-1) ?? 0;
  let casts = edges.slice(0, -1).map((start, k) => ({ start, stop: edges[k + 1] ?? end, who: everybody.filter((i) => turns[i]!.some(([a, b]) => a < edges[k + 1]! - 1e-6 && b > start + 1e-6)) }));
  const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
  const merged = () => casts.reduce<typeof casts>((all, c) => { const last = all.at(-1); if (last && same(last.who, c.who)) last.stop = c.stop; else all.push({ ...c }); return all; }, []);
  casts = merged();
  // What is too short, and silence, goes with whoever is before or after: together, so that nobody is left out.
  while (casts.length > 1) {
    const k = casts.reduce((m, c, i) => { const long = (c: (typeof casts)[number]) => (c.who.length ? c.stop - c.start : 0); return long(c) < long(casts[m]!) ? i : m; }, 0), c = casts[k]!;
    if (c.who.length && c.stop - c.start >= WORTH) break;
    const both = (o: typeof c | undefined) => (o ? new Set([...o.who, ...c.who]).size - o.who.length : Infinity), to = both(casts[k - 1]) <= both(casts[k + 1]) ? k - 1 : k + 1, o = casts[to]!;
    casts.splice(Math.min(k, to), 2, { start: Math.min(o.start, c.start), stop: Math.max(o.stop, c.stop), who: [...new Set([...o.who, ...c.who])].sort((a, b) => a - b) });
    casts = merged();
  }
  for (let k = 1; k < casts.length; ) {
    const [a, b] = [casts[k - 1]!, casts[k]!];
    if (within(a.who, b.who) || within(b.who, a.who)) { k++; continue; }
    casts.splice(k - 1, 2, { start: a.start, stop: b.stop, who: [...new Set([...a.who, ...b.who])].sort((x, y) => x - y) });
    casts = merged(); k = 1;
  }
  return casts.length ? casts.map((c, k) => ({ start: k ? c.start : -Infinity, who: c.who.length ? c.who : everybody })) : [{ start: -Infinity, who: everybody }];
}

/**
 * Who has the tune, from 0 to 1 for each: whoever goes somewhere, higher and louder than the others, over a few seconds and
 * not from note to note. Drums and basses keep time.
 */
export class Lead {
  private readonly rows: number[][] = [];

  constructor(players: readonly Player[]) {
    const end = Math.max(0, ...players.map((p) => p.notes.at(-1)?.end ?? 0)), n = Math.min(4000, Math.ceil(end / STEP) + 2);
    const raw = Array.from({ length: n }, () => new Array<number>(players.length).fill(0));
    players.forEach((p, i) => {
      const keeps = instrumentOf(p).under ? 0.12 : 1;
      let last = NaN;
      for (const note of p.notes) {
        const row = raw[Math.floor(note.start / STEP)], goes = Number.isNaN(last) ? 1 : note.pitch === last ? 0.25 : Math.abs(note.pitch - last) <= 12 ? 1 : 0.4;
        last = note.pitch;
        if (row) row[i]! += keeps * goes * Math.min(1.6, note.loud) * (0.6 + Math.max(0, note.pitch - 36) / 60) * Math.sqrt(Math.min(2, note.end - note.start));
      }
    });
    const soft = (rows: number[][], reach: number) => rows.map((_, k) => players.map((_, i) => { let sum = 0, all = 0; for (let d = -reach; d <= reach; d++) { const w = 1 - Math.abs(d) / (reach + 1); sum += rows[between(k + d, 0, n - 1)]![i]! * w; all += w; } return sum / all; }));
    const leads = (row: number[]) => { const top = Math.max(...row), second = [...row].sort((a, b) => b - a)[1] ?? 0; return row.map((v) => (top > 0 && v === top ? Math.min(1, ((top - second) / top) * 1.6) : 0)); };
    this.rows = soft(soft(raw, 8).map(leads), 5);
  }

  /** A spline over the rows: from one to the next as if there were none. Eased from each to the next it would stop twice a second.
   *  It runs out a row before the first and after the last, where nothing changes any more. */
  at(t: number): number[] {
    const { rows } = this, x = between(t / STEP, -1, rows.length), k = Math.floor(x), u = x - k, row = (d: number) => rows[between(k + d, 0, rows.length - 1)]!;
    const weights = [(1 - u) ** 3, 4 - 6 * u * u + 3 * u ** 3, 1 + 3 * u + 3 * u * u - 3 * u ** 3, u ** 3];
    return rows[0]!.map((_, i) => weights.reduce((sum, w, d) => sum + w * row(d - 1)[i]!, 0) / 6);
  }
}
const STEP = 0.5;

// -----------------------------------------------------------------------------
// The camera
// -----------------------------------------------------------------------------

/** What a hand has made of a view, and which of them it is about: nobody, if all are behind the eye. */
export interface Held { tame: boolean; hand: View | null; from: Side | null; about?: number }

export class Camera {
  aspect = 2.5;
  /** Whether it moves by itself while music plays. */
  alive = true;
  /** Somebody has had it in their hand: it goes on showing everybody, until the music sets out again. */
  tame = false;
  /** What stands there, for an eye that a hand moves. */
  solids: Solids | null = null;
  /** Close to this player: where the sound is made, or all of the instrument. */
  private to: number | null = null;
  private entire = false;
  /** Instead of where the sound is made: where your own hands are. */
  private mine: Near | null = null;
  /** What a hand has made of it: a view of its own, or only the side from which all of them are seen, as large as the page has room for them just then. */
  private hand: View | null = null;
  private from: Side | null = null;
  private readonly front: Side;
  private readonly all: Vec3[];
  private readonly middle: number;
  private readonly half: number;
  private casts: Cast[] = [];
  private made: { aspect: number; shots: Seen[] } | null = null;
  private readonly whole: readonly Seen[];
  private lead!: Lead;

  /** `down`: how far one looks down on them, more if some are behind others. */
  constructor(private readonly subjects: readonly Subject[], players: readonly Player[], down = FRONT_DOWN) {
    this.front = { round: 0, down };
    this.all = subjects.flatMap((s) => [...s.outer]);
    const x = this.all.map((p) => p[0]), [a, b] = [Math.min(...x), Math.max(...x)];
    this.middle = (a + b) / 2; this.half = Math.max(1, (b - a) / 2);
    this.whole = [{ start: -Infinity, who: subjects.map((_, i) => i), solo: false }];
    this.listenTo(players);
  }
  /** The same players with other notes. */
  listenTo(players: readonly Player[]): void { this.casts = castsOf(players); this.made = null; this.lead = new Lead(players); }

  get focus(): number | null { return this.to; }
  /** Nobody has touched it, and it is close to nobody. */
  get free(): boolean { return this.to === null && !this.hand && !this.from; }

  /** The whole band, from a side, and in a picture of another shape if somebody asks for that. */
  home(side: Side = this.front, aspect = this.aspect): View { return viewOf(this.all, side, aspect, AROUND); }
  near(i: number): View {
    const { outer, near } = this.subjects[i]!, { points, ahead } = this.mine ?? near, side = sideOf(ahead);
    if (this.entire) return viewOf(outer, { round: side.round * 0.5, down: 14 }, this.aspect, AROUND, 1);
    return viewOf(points, side, this.aspect, NEAR_BY, 1);
  }

  /** Go to somebody, or (null) back to the band. */
  go(i: number | null, entire = false, mine: Near | null = null): void {
    this.to = i; this.entire = entire; this.mine = mine; this.hand = this.from = null; this.tame = true;
  }

  get held(): Held {
    const { hand, from, tame, to } = this;
    return { hand, from, tame, ...(hand ? { about: to ?? this.inTheMiddle(hand)?.i } : {}) };
  }
  /** The same people are back with something else: whoever had them in their hand goes on from there. `moved`: how far each of them stands from where they stood. The view goes with the one it is about. */
  keep({ hand, from, tame, about }: Held, moved: readonly Vec3[]): void {
    this.tame = tame; this.from = from;
    // What is larger now than it was: the eye goes back until there is room for it.
    this.hand = hand && this.inTheAir({ ...hand, away: 0 }, about === undefined ? hand : { ...hand, at: add(hand.at, moved[about]!) });
  }

  /** What there is to be seen at `t`. Before the music has begun, everybody. */
  view(t: number, begun = true): View {
    if (this.hand) return this.hand;
    if (this.from) return this.home(this.from);
    if (this.to !== null) return this.alive && begun && !this.mine ? breathing(this.near(this.to), t, 0.5) : this.near(this.to);
    return this.alive && begun ? this.listening(t) : this.home();
  }

  private listening(t: number): View {
    const casts = this.shots(), k = Math.max(0, lastBy(casts, t)), now = casts[k]!, next = casts[k + 1];
    // It begins with everybody.
    const before = casts[k - 1] ?? (now.solo ? { ...this.whole[0]!, start: 0 } : undefined), since = Math.max(now.start, casts[k - 1] ? -Infinity : 0);
    const lean = this.subjects.length > 1 ? this.lead.at(t).reduce((s, w, i) => s + w * between((middleOf(this.subjects[i]!.outer)[0] - this.middle) / this.half, -1, 1), 0) * 9 : 0;
    // The way to and fro is part of the side one looks from, so that the picture is made for it.
    const slow = swaying(t), side = { round: lean + slow.round, down: this.front.down + slow.down };
    const of = (shot: Seen): View => {
      if (shot.solo) { const v = breathing(this.near(shot.who[0]!), t, 0.5); return { ...v, away: v.away * 1.12 }; }
      const v = this.showing(shot.who, side);
      return { ...v, away: v.away * slow.back };
    };
    // To somebody alone and back: the same way round, however the camera sways meanwhile.
    const about = (a: Seen, b: Seen) => (a.solo ? shortest(this.near(a.who[0]!), this.front) : b.solo ? shortest(this.front, this.near(b.who[0]!)) : undefined);
    const way = (a: Seen, b: Seen) => a.up || b.up || WAY, kept = (a: Seen, b: Seen): Vec3[] => {
      // Right up to somebody, or away from them: where their sound is made stays in the picture.
      const one = a.solo ? a.who[0] : b.solo ? b.who[0] : undefined;
      return one !== undefined ? [...this.subjects[one]!.near.points] : a.who.filter((i) => b.who.includes(i)).flatMap((i) => [...this.subjects[i]!.outer]);
    };
    // Whoever comes in is seen from their first note on; whoever has stopped is let go of slowly.
    if (next && comesIn(now, next)) { const d = way(now, next); if (t > next.start - d) return this.holding(blend(of(now), of(next), smooth((t - next.start + d) / d), about(now, next)), kept(now, next)); }
    if (before && !comesIn(before, now)) { const d = way(before, now); if (t < since + d) return this.holding(blend(of(before), of(now), smooth((t - since) / d), about(before, now)), kept(before, now)); }
    return of(now);
  }

  /** What is seen of each cast: somebody alone from close by, and of a few nobody else cut in half. */
  private shots(): readonly Seen[] {
    if (this.tame) return this.whole;
    if (this.made?.aspect !== this.aspect) {
      const all = this.whole[0]!.who.length, solo = this.casts.map(({ start, who }, k) => who.length === 1 && all > 1 && (this.casts[k + 1]?.start ?? Infinity) - Math.max(0, start) >= SOLO);
      const shown = this.casts.map(({ who }, k) => (solo[k] ? [...who] : this.complete(who)));
      // Of two that follow each other one is still part of the other: whoever goes on playing is in both.
      for (let k = 1; k < shown.length; ) {
        const [a, b] = [shown[k - 1]!, shown[k]!];
        if (within(a, b) || within(b, a)) { k++; continue; }
        shown[this.casts[k - 1]!.who.length < this.casts[k]!.who.length ? k - 1 : k] = this.complete([...a, ...b]);
        k = 1;
      }
      this.made = { aspect: this.aspect, shots: this.casts.map(({ start }, k) => ({ start, who: shown[k]!, solo: solo[k]!, ...(solo[k] ? { up: this.upTo(shown[k]![0]!) } : {}) })) };
    }
    return this.made.shots;
  }
  /** The nearer and the further round, the longer. */
  private upTo(i: number): number {
    const a = this.home(), b = this.near(i);
    return between(Math.max(1.4 * Math.abs(Math.log(a.away / b.away)), Math.abs(shortest(a, b)) / 30), 4.2, WAY_UP);
  }
  /** Whoever else would be cut in half is shown too. */
  private complete(some: readonly number[]): number[] {
    for (let who = [...new Set(some)].sort((a, b) => a - b); ; ) {
      if (who.length === this.subjects.length) return who;
      const shot = shotOf(this.showing(who, this.front)), more = this.subjects.flatMap(({ outer }, i) => (who.includes(i) || !outer.some((p) => seenAt(shot, this.aspect, p).slice(0, 2).every((v) => Math.abs(v) < 1.12)) ? [] : [i]));
      if (!more.length) return who;
      who = [...who, ...more].sort((a, b) => a - b);
    }
  }

  /** On its way it keeps `points` in the picture, from further away if need be. */
  private holding(v: View, points: readonly Vec3[]): View {
    const { right, up, ahead } = axesOf(aheadOf(v));
    let away = v.away;
    for (const p of points) {
      const off = sub(p, v.at);
      away = Math.max(away, Math.max(Math.abs(dot(off, right)) / this.aspect, Math.abs(dot(off, up))) / (v.lens * 0.95) - dot(off, ahead));
    }
    return { ...v, away };
  }

  private showing(who: readonly number[], side: Side): View {
    if (who.length === this.subjects.length) return this.home(side);
    const v = viewOf(who.flatMap((i) => [...this.subjects[i]!.outer]), side, this.aspect, AROUND);
    return { ...v, away: Math.max(v.away, this.home().away * 0.45) };
  }

  // ---- By hand ----

  /** From every side the whole band is the furthest; toward it the middle of the picture goes back to the middle of the band. */
  private within(v: View): View {
    const h = this.home(v), part = v.away / h.away;
    if (part >= 0.995) return h;
    const { right, up, ahead } = axesOf(aheadOf(v)), off = sub(v.at, h.at), room = (1 - part) * h.away * v.lens;
    const along = (dir: Vec3, most: number) => scale(dir, between(dot(off, dir), -most, most));
    return { ...v, at: add(h.at, add(along(right, room * this.aspect), add(along(up, room), along(ahead, (1 - part) * h.away * 0.5)))) };
  }
  /** Who is nearest to the middle of the picture, and where in it. */
  private inTheMiddle(v: View): { i: number; x: number; y: number; far: number } | undefined {
    const shot = shotOf(v), seen = this.subjects.map(({ near }, i) => { const [x, y, far] = seenAt(shot, this.aspect, middleOf(near.points)); return { i, x, y, far }; });
    return seen.filter(({ far }) => far > 0).sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))[0];
  }
  private isWhole = (v: View) => v.away >= this.home(v).away * 0.99;

  /** Closer (`factor` > 1) or further, from what is seen now, about a point of the picture (-1 to 1, right and up). */
  /** Closer to whoever is nearest to the middle, to what they play and not to their chair: half of the way there, and no nearer than an arm is long. */
  closer(shown: View, factor: number): void {
    const { x, y, far } = this.inTheMiddle(shown) ?? { x: 0, y: 0, far: Infinity };
    const by = Math.min(factor, shown.away / Math.max(shown.away - Math.max(0, far - ARM), shown.away / factor));
    // The point that stays where it is, so that they come half of the way to the middle.
    if (by > 1.02) this.zoom(shown, by, (x * (by - 0.5)) / (by - 1), (y * (by - 0.5)) / (by - 1));
  }
  zoom(shown: View, factor: number, x = 0, y = 0): void {
    const { right, up, ahead } = axesOf(aheadOf(shown)), furthest = this.home(shown).away, away = Math.max(furthest * 0.03, shown.away / factor), f = shown.away / away;
    if (away >= furthest * 0.99) return this.go(null);
    const point = add(shown.at, add(scale(right, x * shown.lens * this.aspect * shown.away), scale(up, y * shown.lens * shown.away)));
    const eye = add(point, scale(sub(sub(shown.at, scale(ahead, shown.away)), point), 1 / f));
    this.from = null;
    this.hand = this.inTheAir(shown, this.within({ ...shown, at: add(eye, scale(ahead, away)), away, close: Math.max(shown.close, this.to === null ? 0 : 1) }));
  }

  /** To another side, about what is in the middle. The whole band stays whole. */
  turn(shown: View, round: number, down: number): void {
    const side = { round: turn(0, shown.round + round, 1), down: between(shown.down + down, 1, 80) };
    this.from = this.to === null && this.isWhole(shown) ? side : null;
    this.hand = this.from ? null : this.inTheAir(shown, this.within({ ...shown, ...side }));
  }
  /** Closer, the eye stops in front of what stands there; to the side it stops where it is; further out it goes on until there is room for it. */
  private inTheAir(from: View, to: View): View {
    const { solids } = this, eye = (v: View) => shotOf(v).eye;
    if (!solids) return to;
    if (to.away < from.away) {
      const [a, b] = [eye(from), eye(to)], way = sub(b, a), far = Math.hypot(...way), free = far > 1e-6 ? solids.ahead(a, scale(way, 1 / far)) - CLEAR : Infinity;
      if (free < far) to = { ...to, at: add(add(a, scale(way, Math.max(0, free) / far)), scale(aheadOf(to), to.away)) };
      return solids.around(eye(to)) ? from : to;
    }
    if (!solids.around(eye(to))) return to;
    if (to.away === from.away) return from;
    for (let v = to; ; ) {
      v = this.within({ ...v, away: v.away * 1.1 });
      if (this.isWhole(v) || !solids.around(eye(v))) return v;
    }
  }
}

/** Whether `b` has somebody who was not there before. */
const comesIn = (a: Seen, b: Seen) => (a.solo && !b.solo) || (!b.solo && b.who.some((i) => !a.who.includes(i)));
/** A cast as it is shown. */
interface Seen extends Cast { solo: boolean; /** Seconds for the way up to somebody alone. */ up?: number }
const middleOf = (points: readonly Vec3[]): Vec3 => scale(points.reduce(add, [0, 0, 0] as Vec3), 1 / points.length);

/** It is never quite still while music plays: slowly to and fro, a little back and nearer, as somebody moves who listens. */
const swaying = (t: number) => ({ round: 4.5 * Math.sin((2 * Math.PI * t) / 47), down: 1.2 * Math.sin((2 * Math.PI * t) / 31), back: 1 + 0.022 * (1 - Math.cos((2 * Math.PI * t) / 23)) });
export const breathing = (v: View, t: number, amount: number): View => {
  const { round, down, back } = swaying(t);
  return { ...v, round: v.round + amount * round, down: v.down + amount * down, away: v.away * (1 + amount * (back - 1)) };
};
