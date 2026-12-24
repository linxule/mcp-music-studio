/**
 * @file Where everybody is. One law gives all of them their seats: each is as close to the last as the camera lets
 * them be without one lying on the other. From left to right they are as they are heard, a piano at the left end,
 * bass and drums at the right. They are in one row, two or three, whichever shows them largest; of several the first sits.
 */
import { framed, type Shot } from "./ink/space";
import type { Vec3 } from "./solids";
import type { Player } from "./stage-model";

/** A place on the floor, how far to the audience's right somebody there looks, and whether they sit. */
export interface Place { x: number; y: number; face: number; sits: boolean }

const VIOLINS = [40, 110];
export const kindOf = (p: Pick<Player, "figure" | "program">) => (p.figure === "bowed" ? (VIOLINS.includes(p.program) ? "violin" : p.program === 41 ? "viola" : p.program === 43 || p.program === 32 ? "bass" : "cello") : p.figure);
export type Kind = ReturnType<typeof kindOf>;

/** Whoever could not play it standing. */
const SITS = new Set<Kind>(["cello", "tuba"]);
const LARGE = new Set<Kind>(["grand", "keys", "mallets", "drums", "bass", "harp"]);
/** Who stands at the left and who at the right of a band; the others by where they are heard. */
const ORDER: Partial<Record<Kind, number>> = { grand: -3, keys: -2.6, mallets: -2.2, harp: -2.4, bass: 2, drums: 3, tuba: 4 };
const DEPTH: Partial<Record<Kind, number>> = { grand: 20, keys: 24, mallets: 40, harp: 40, bass: 34, drums: 62 };
const ALONE: Partial<Record<Kind, number>> = { grand: -68, keys: -24, mallets: -16, drums: -14, bass: 8, cello: 10, violin: -12, viola: -12, guitar: 6, ebass: 6, flute: 4, clarinet: 24, whistle: 40, trumpet: 58, trombone: 38, tuba: -36, horn: 6, sax: 26, oboe: 24, bassoon: -20, harp: -58 };
/** Whoever points at us is a ring. These turn aside, as far as shows how long they are; a tuba and a horn show the side of their valves. */
const ASIDE: Partial<Record<Kind, number>> = { trumpet: 54, trombone: 46 };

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

/** `wide`: how much wider than high the picture is. `outline`: what somebody takes up who looks that way. */
export function placesFor(players: readonly Player[], wide: number, outline: (i: number, face: number, sits: boolean) => readonly Slice[]): { places: Place[]; rows: number } {
  const kinds = players.map(kindOf), n = players.length;
  if (n === 1) return { places: [{ x: 0, y: 0, face: ALONE[kinds[0]!] ?? 14, sits: SITS.has(kinds[0]!) }], rows: 1 };
  const strings = kinds.filter((k) => k === "violin" || k === "viola" || k === "cello").length, chamber = strings > 1 && !kinds.includes("drums");
  const row = [...players.keys()].sort((a, b) => (ORDER[kinds[a]!] ?? 0) - (ORDER[kinds[b]!] ?? 0) || players[a]!.seat - players[b]!.seat);
  if (n === 4 && strings === 4) {
    // Nearer the middle the players sit further back; the outer ones look across to each other.
    const R = 112 + 34 * Math.min(1.2, Math.max(0, wide - 1.6) / 0.95), places: Place[] = [];
    ([[-1, 0, 62], [-0.37, 58, 30], [0.42, 58, -14], [1.03, 0, -44]] as const).forEach(([x, y, face], k) => { places[row[k]!] = { x: x * R, y, face, sits: true }; });
    return { places, rows: 1 };
  }

  const beside = kinds.some((kind) => LARGE.has(kind));
  const faceOf = (kind: Kind, u: number): number => {
    if (kind === "grand") return -46;
    if (kind === "drums") return -10;
    const left = u <= 0;
    return kind === "keys" || kind === "mallets" ? (left ? -44 : 40) : kind === "harp" ? (left ? 58 : -58) : kind === "bass" ? -14 * u : kind === "tuba" ? (left ? -12 : -38) : kind === "horn" ? 20 - 20 * u : ASIDE[kind] ? (left ? 1 : -1) * ASIDE[kind] : -44 * u;
  };
  /** Where somebody may be: how far back, and whether they sit there. */
  const spotsOf = (kind: Kind, u: number, rows: number): { y: number; sits: boolean }[] => {
    const sits = SITS.has(kind), bend = 1 - u * u;
    if (LARGE.has(kind)) return [{ y: (rows > 1 ? 100 : 0) + DEPTH[kind]!, sits: false }];
    if (rows === 1) return [{ y: beside ? -FORWARD : 46 * bend, sits: sits || chamber }];
    return Array.from({ length: rows }, (_, k) => ({ y: APART * k - 130 + 20 * bend, sits: sits || k === 0 }));
  };

  /** Everybody's seats, one after another, as somebody sees them whose eye is there. */
  const seatsFor = (rows: number, room: number, eye: Vec3): Place[] => {
    const down = downOf(rows), [cos, sin] = [Math.cos(down), Math.sin(down)], places: Place[] = [], taken = new Map<number, { span: Span; in: number }[]>();
    /** How each slice is seen from there: how far to the side for each centimetre, and from where to where. `alone`: before and behind them is nobody. */
    const seen = (slices: readonly Slice[], y: number, alone: boolean) => slices.map((s) => {
      const back = y + s.y - eye[1], deep = (z: number) => Math.max(40, back * cos - (z - eye[2]) * sin) * LENS, height = (z: number) => (back * sin + (z - eye[2]) * cos) / deep(z);
      return { x: s.x - eye[0], far: deep((s.low + s.high) / 2) * COLUMN, low: alone ? -9 : height(s.low), high: alone ? 9 : height(s.high) };
    });
    /** Which columns of the picture they are in who stand at x, and from where to where in each; or null, where they would lie on somebody, or be over somebody of their own row. */
    const standing = (slices: ReturnType<typeof seen>, x: number, r: number): Map<number, Span> | null => {
      const half = (SLICE + room) / 2;
      for (const { x: at, far, low, high } of slices) for (let c = Math.floor((x + at - half) / far); c <= (x + at + half) / far; c++) {
        const there = taken.get(c);
        if (there) for (const { span: [a, b], in: q } of there) if (q === r || (low - OVER < b && high + OVER > a)) return null;
      }
      const columns = new Map<number, Span>();
      for (const { x: at, far, low, high } of slices) for (let c = Math.floor((x + at - half) / far); c <= (x + at + half) / far; c++) {
        const has = columns.get(c);
        if (has) { has[0] = Math.min(has[0], low); has[1] = Math.max(has[1], high); } else columns.set(c, [low, high]);
      }
      return columns;
    };
    let last = -1e4;
    /** Who stood last in each row, and where. */
    const stood: number[] = [];
    row.forEach((i, k) => {
      const kind = kinds[i]!, u = (2 * k) / (n - 1) - 1, face = faceOf(kind, u);
      let best: { end: number; place: Place; columns: Map<number, Span>; in: number } | undefined;
      spotsOf(kind, u, rows).forEach(({ y, sits }, r) => {
        const slices = seen(outline(i, face, sits), y, LARGE.has(kind));
        let x = k ? Math.max(last, (stood[r] ?? -1e4) + SHOULDERS) : 0, columns: Map<number, Span> | null;
        while (!(columns = standing(slices, x, r))) x += SLICE / 2;
        const end = Math.max(...columns.keys());
        if (!best || end < best.end) best = { end, place: { x, y, face, sits }, columns, in: r };
      });
      const { place, in: r } = best!;
      places[i] = place; last = place.x; if (!LARGE.has(kind)) stood[r] = place.x;
      for (const [c, span] of best!.columns) taken.get(c)?.push({ span, in: r }) ?? taken.set(c, [{ span, in: r }]);
    });
    return places;
  };
  const shotOf = (places: readonly Place[], rows: number): Shot => {
    const down = downOf(rows);
    return framed(places.flatMap(({ x, y, face, sits }, i) => [...(sits ? [[x - 22, y, 0], [x + 22, y, 0]] as Vec3[] : []), ...outline(i, face, sits).flatMap((s): Vec3[] => [[x + s.x, y + s.y, s.low], [x + s.x, y + s.y, s.high]])]), [0, Math.cos(down), -Math.sin(down)], LENS, wide, AROUND);
  };

  /** The seats depend on where the eye is, and that on the seats. `eye`: about where it will be. */
  const settled = (rows: number, room: number, eye: Vec3 = [60 * n, -900, 100 + 900 * Math.tan(downOf(rows))]) => {
    let places: Place[] = [], shot: Shot | undefined;
    for (let k = 0, went = 9; k < 4 && went > 2; k++) { places = seatsFor(rows, room, eye); shot = shotOf(places, rows); went = Math.hypot(...shot.eye.map((v, i) => v - eye[i]!)); eye = shot.eye; }
    return { places: places.map((p) => ({ ...p, x: p.x - eye[0] })), rows, eye, far: Math.hypot(...shot!.at.map((v, k) => v - eye[k]!)) };
  };
  let best = settled(1, BESIDE[0]!);
  for (let rows = 2; rows <= Math.min(3, n / 2); rows++) { const more = settled(rows, BESIDE[0]!); if (more.far * WORTH < best.far) best = more; }
  const most = best.far * NOTHING;
  for (const room of BESIDE.slice(1)) { const more = settled(best.rows, room, best.eye); if (more.far > most) break; best = more; }
  return best;
}
