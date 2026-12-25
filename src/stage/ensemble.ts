/**
 * @file Where everybody is. One law gives all of them their seats: each is as close to the last as the camera lets
 * them be without one lying on the other. From left to right they are as they are heard, a piano at the left end,
 * bass and drums at the right. They are in one row, two or three, whichever shows them largest; of several the first sits.
 */
import { framed, type Shot } from "./ink/space";
import type { Vec3 } from "./solids";
import { instrumentOf, type Instrument } from "./instruments";
import { atOnce } from "./pace";
import type { Player } from "./stage-model";

/** A place on the floor, how far to the audience's right somebody there looks, and whether they sit. */
export interface Place { x: number; y: number; face: number; sits: boolean }

/** So many centimetres nearer to us stands whoever is small beside something large. It costs the band little room, and makes them larger. */
const FORWARD = 80;

/** What somebody takes up who stands at the origin, in slices from the left to the right: how far away, and from how low to how high. */
export interface Slice { x: number; y: number; low: number; high: number }
/** So wide is a slice. */
export const SLICE = 6;

/** The camera of the whole band, as picture.ts has it: how steep, and half the picture's height as far away as it is high. */
const LENS = 0.19, downOf = (rows: number) => ((17 + 6 * (rows - 1)) * Math.PI) / 180;
const AROUND = { left: 0.05, right: 0.05, top: 0.1, bottom: 0.07 };
/** Of the picture's half height: how wide one of its columns is, and how much room there is over and under everybody. */
const COLUMN = 0.015, OVER = 0.04;
/** Centimetres between two beside each other: at least the first, and as many as cost next to nothing. */
const BESIDE = [26, 38, 52, 70, 90], NOTHING = 1.03;
/** In one row nobody is nearer to anybody than this, however little of them is to be seen. */
const SHOULDERS = 45;
/** How far one row is behind the other, and by how much larger another row has to show everybody. */
const APART = 230, WORTH = 1.08;

type Span = [low: number, high: number];

/** Whether a picture has quite another shape. A little wider or narrower nobody gets up, or they would run to and fro as a window is drawn over a border. */
export const another = (wide: number, now: number): boolean => !(Math.abs(now / wide - 1) <= 0.12);

/** What somebody takes up who looks that way. */
type Outline = (i: number, face: number, sits: boolean) => readonly Slice[];
type Seen = readonly { x: number; far: number; low: number; high: number }[];
/** Which columns of the picture somebody is in, and from where to where in each. */
type Columns = Map<number, Span>;

const shotOf = (places: readonly Place[], rows: number, wide: number, outline: Outline): Shot => {
  const down = downOf(rows);
  return framed(places.flatMap(({ x, y, face, sits }, i) => [...(sits ? [[x - 22, y, 0], [x + 22, y, 0]] as Vec3[] : []), ...outline(i, face, sits).flatMap((s): Vec3[] => [[x + s.x, y + s.y, s.low], [x + s.x, y + s.y, s.high]])]), [0, Math.cos(down), -Math.sin(down)], LENS, wide, AROUND);
};
/** How each slice is seen from `eye`: how far to the side for each centimetre, and from where to where. `alone`: before and behind them is nobody. */
const seenFrom = (eye: Vec3, rows: number) => {
  const down = downOf(rows), [cos, sin] = [Math.cos(down), Math.sin(down)];
  return (slices: readonly Slice[], y: number, alone = false): Seen => slices.map((s) => {
    const back = y + s.y - eye[1], deep = (z: number) => Math.max(40, back * cos - (z - eye[2]) * sin) * LENS, height = (z: number) => (back * sin + (z - eye[2]) * cos) / deep(z);
    return { x: s.x - eye[0], far: deep((s.low + s.high) / 2) * COLUMN, low: alone ? -9 : height(s.low), high: alone ? 9 : height(s.high) };
  });
};
/** The columns of whoever stands at x, `half` as much wider on both sides. */
function columnsOf(slices: Seen, x: number, half: number): Columns {
  const columns: Columns = new Map();
  for (const { x: at, far, low, high } of slices) for (let c = Math.floor((x + at - half) / far); c <= (x + at + half) / far; c++) {
    const has = columns.get(c);
    if (has) { has[0] = Math.min(has[0], low); has[1] = Math.max(has[1], high); } else columns.set(c, [low, high]);
  }
  return columns;
}
/** Whether one of them lies on another in the picture of all who have these places. */
export function lying(places: readonly Place[], rows: number, wide: number, outline: Outline): boolean {
  const seen = seenFrom(shotOf(places, rows, wide, outline).eye, rows), all = places.map(({ x, y, face, sits }, i) => columnsOf(seen(outline(i, face, sits), y), x, 0));
  return all.some((mine, i) => all.slice(0, i).some((others) => [...mine].some(([c, [low, high]]) => { const [from, to] = others.get(c) ?? [Infinity, -Infinity]; return low < to && high > from; })));
}

interface Places { places: Place[]; rows: number }
/** Everybody's seats. `wide`: how much wider than high the picture is. */
export const placesFor = (players: readonly Player[], wide: number, outline: Outline): Places => atOnce(placing(players, wide, outline));
/** The same, a step at a time. */
export function* placing(players: readonly Player[], wide: number, outline: Outline): Generator<void, Places> {
  const who = players.map(instrumentOf), n = players.length;
  if (n === 1) return { places: [{ x: 0, y: 0, face: who[0]!.alone ?? 14, sits: Boolean(who[0]!.sits) }], rows: 1 };
  const strings = who.filter(({ kind }) => ["violin", "viola", "cello"].includes(kind)).length, chamber = strings > 1 && !who.some(({ kind }) => kind === "drums");
  const row = [...players.keys()].sort((a, b) => (who[a]!.stands ?? 0) - (who[b]!.stands ?? 0) || players[a]!.seat - players[b]!.seat);
  if (n === 4 && strings === 4) {
    // Nearer the middle the players sit further back; the outer ones look across to each other.
    const R = 112 + 34 * Math.min(1.2, Math.max(0, wide - 1.6) / 0.95), places: Place[] = [];
    ([[-1, 0, 62], [-0.37, 58, 30], [0.42, 58, -14], [1.03, 0, -44]] as const).forEach(([x, y, face], k) => { places[row[k]!] = { x: x * R, y, face, sits: true }; });
    return { places, rows: 1 };
  }

  const beside = who.some((i) => i.large);
  /** Where somebody may be: how far back, and whether they sit there. */
  const spotsOf = ({ sits = false, large, small }: Instrument, u: number, rows: number): { y: number; sits: boolean }[] => {
    const bend = 1 - u * u;
    if (large) return [{ y: (rows > 1 ? 100 : 0) + large, sits: false }];
    if (rows === 1) return [{ y: beside ? -FORWARD : 46 * bend, sits: sits || chamber }];
    return Array.from({ length: small ? 1 : rows }, (_, k) => ({ y: APART * k - 130 + 20 * bend, sits: sits || k === 0 }));
  };

  /** Everybody's seats, one after another, as somebody sees them whose eye is there. */
  const seatsFor = (rows: number, room: number, eye: Vec3): Place[] => {
    const seen = seenFrom(eye, rows), places: Place[] = [], taken = new Map<number, { span: Span; in: number }[]>(), half = (SLICE + room) / 2;
    /** Whoever stands at x and would lie on somebody there, or be over somebody of their own row: as far as they have to go at least to be off that one. Or x, where nobody is in the way. */
    const past = (slices: Seen, x: number, r: number): number => {
      for (const { x: at, far, low, high } of slices) for (let c = Math.floor((x + at + half) / far), first = Math.floor((x + at - half) / far); c >= first; c--) {
        const there = taken.get(c);
        if (there) for (const { span: [a, b], in: q } of there) if (q === r || (low - OVER < b && high + OVER > a)) return (c + 1) * far - at + half;
      }
      return x;
    };
    let last = -1e4;
    /** Who stood last in each row, and where. */
    const stood: number[] = [];
    row.forEach((i, k) => {
      const plays = who[i]!, u = (2 * k) / (n - 1) - 1, face = plays.turns?.(u) ?? -44 * u;
      let best: { end: number; place: Place; columns: Columns; in: number } | undefined;
      spotsOf(plays, u, rows).forEach(({ y, sits }, r) => {
        const slices = seen(outline(i, face, sits), y, Boolean(plays.large));
        let x = k ? Math.max(last, (stood[r] ?? -1e4) + SHOULDERS) : 0;
        for (let to; (to = past(slices, x, r)) > x; ) x += (SLICE / 2) * Math.max(1, Math.ceil((to - x) / (SLICE / 2)));
        const columns = columnsOf(slices, x, half), end = Math.max(...columns.keys());
        if (!best || end < best.end) best = { end, place: { x, y, face, sits }, columns, in: r };
      });
      const { place, in: r } = best!;
      places[i] = place; last = place.x; if (!plays.large) stood[r] = place.x;
      for (const [c, span] of best!.columns) taken.get(c)?.push({ span, in: r }) ?? taken.set(c, [{ span, in: r }]);
    });
    return places;
  };

  /** The seats depend on where the eye is, and that on the seats. `eye`: about where it will be. */
  const settled = function* (rows: number, room: number, eye: Vec3 = [60 * n, -900, 100 + 900 * Math.tan(downOf(rows))]) {
    let places: Place[] = [], shot: Shot | undefined;
    for (let k = 0, went = 9; k < 4 && went > 2; k++) { yield; places = seatsFor(rows, room, eye); shot = shotOf(places, rows, wide, outline); went = Math.hypot(...shot.eye.map((v, i) => v - eye[i]!)); eye = shot.eye; }
    return { places: places.map((p) => ({ ...p, x: p.x - eye[0] })), rows, eye, far: Math.hypot(...shot!.at.map((v, k) => v - eye[k]!)) };
  };
  let best = yield* settled(1, BESIDE[0]!);
  for (let rows = 2; rows <= Math.min(3, n / 2); rows++) { const more = yield* settled(rows, BESIDE[0]!); if (more.far * WORTH < best.far) best = more; }
  const most = best.far * NOTHING;
  for (const room of BESIDE.slice(1)) { const more = yield* settled(best.rows, room, best.eye); if (more.far > most) break; best = more; }
  return best;
}
