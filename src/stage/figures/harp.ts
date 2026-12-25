/**
 * @file Stage figures: the concert harp, 188 cm high, 100 deep and 55 wide at its board, as a Lyon & Healy 23 and a Camac Atlantide
 * are by their makers; 47 strings from C1 to G7, 1.8 cm apart in the bass and 1.1 at the top, so that an octave in the middle is
 * 10 across (measured by players, harpcolumn.com). The neck with its nuts, discs and pins is drawn after a photograph of a Salvi
 * Aurora, shoulder, sound holes and foot after one of the Lyon & Healy from behind (C. Waltham, Acoustics Today 20(2), 2024, Figs. 1
 * and 2), the slots of the pedals after Wikimedia Commons, Harfa-pedala.jpg. The angles of the pedals are read off by eye.
 *
 * It is made as it is played, its strings upright: x to the player's left, y away from them, z up, the pillar in front.
 * The strings are tuned in C♭. A pedal turns a disc on each string of its name, and a second one: each stops it a
 * semitone shorter. So a string is flat from its nut, natural from the upper disc, sharp from the lower. Plucked, it is
 * what the pedals of the key make it. The lowest C and D and the highest G have no discs, and are tuned natural (Wikipedia, "Pedal harp").
 */
import { add, decal, part, rod, rotate, scale, type Face, type Part, type Vec3 } from "../solids";
import { RAD, cell, ellipse, extrude, fold, lerpTable, loftRings, move2, nextSurfId, noteName, rev, ring3d, smooth2, stadium, type Figure, type P2 } from "./common";
import type { Instrument } from "../instruments";
import { onTheFloor } from "../hold";

const STRINGS = 47;
const bare = (i: number) => i < 2 || i === STRINGS - 1;
/** What a string sounds with its pedal up. */
const open = Array.from({ length: STRINGS }, (_, i) => 23 + 12 * Math.floor(i / 7) + [0, 2, 4, 5, 7, 9, 11][i % 7]! + Number(bare(i)));
/** The neck's edges and the middle of the soundboard, as seen from the player's left, y and z. */
const OVER: readonly P2[] = [[9.5, 145], [15, 143], [22, 138.7], [30, 136.2], [36, 138.8], [43, 149], [62, 175], [73, 184.3], [88.5, 187.5]];
const UNDER: readonly P2[] = [[9.5, 131.8], [16, 128.3], [24, 124.6], [33, 123], [40, 123.6], [46, 126.6], [52, 133.6], [58.8, 147], [67, 158.6], [75, 163.5], [81.5, 161], [85.5, 154.5]];
const board = (y: number) => 26 + (81.9 - y) * 1.38;
/** The pedals of C, D, E, F, G, A and B: how many degrees from straight at the player each points, to their left. */
const PEDALS = [50, 70, -10, -30, -50, -65, 30];
/** The slot of a pedal, from the top of the foot down and toward the middle: three rests, one below the other. */
const SLOT: readonly P2[] = [[0, 0], [2, 0], [2, 3.4], [3, 3.4], [3, 7], [4, 7], [4, 10.6], [1, 10.6], [1, 5.6], [0, 5.6]];

/** `fifths`: the key of the piece. */
export function harp(_program = 46, fifths = 0): Figure {
  const parts: Part[] = [], over = smooth2(OVER), under = smooth2(UNDER), put = (mat: string, faces: Face[]) => parts.push(part(mat, faces)), slab = (mat: string, outline: P2[], x: number, to: number) => put(mat, extrude(outline, "x", x, to, () => true));
  /** Where the pedals of this key hold a string: 0 flat, 1 natural, 2 sharp. The first sharp is for F, the first flat for B. */
  const set = (i: number) => { const k = (2 * i + 1) % 7; return bare(i) ? 0 : 1 + Number(k < fifths) - Number(6 - k < -fifths); };
  /** Of a string there: where it leaves the board, its nut, and the pin that it is wound on; and where the wood begins between these two. */
  const at = (y: number) => { const low = board(y), nut = low + (Math.max(lerpTable(y - 1, under), lerpTable(y + 1, under)) + 1 - low) * 2 ** (1 / 6), above = lerpTable(y, over) - nut; return { low, nut, wood: nut + above * 0.22, pin: nut + above * 0.42 }; };
  const rows = Array.from({ length: STRINGS }, (_, i) => 79.4 - 1.778 * i + 0.00711 * i * i), ends = [84.5, ...rows, 11.4];
  slab("rosewood", [...over, ...[...under].reverse()], -5, -1.2);
  // On both sides a plate, and between them what the pedals turn.
  for (const x of [-1.2, -5.4]) slab("silver", [...ends.map((y): P2 => [y, at(y).wood]), ...[...ends].reverse().map((y): P2 => [y, lerpTable(y, under) + 0.4])], x, x + 0.4);

  /** Round the box: half an ellipse from the board, at y and z, to the back; or, with a small `q`, all but a rectangle. */
  const hoop = (y: number, z: number, [, backY, backZ]: Vec3, half: number, x = 0, q = 1) => Array.from({ length: 17 }, (_, i): Vec3 => {
    const a = (Math.PI * i) / 16, full = (v: number) => Math.sign(v) * Math.abs(v) ** q, d = i % 16 && full(Math.sin(a));
    return [full(Math.cos(a)) * half + x, y + (backY - y) * d, z + (backZ - z) * d];
  });
  // A flat board in front, the wood behind it round, wide below and narrow at the shoulder. Each is one surface, with a line where they meet.
  const box = (mat: string, ...rings: Vec3[][]) => { const id = nextSurfId(); put(mat, loftRings(rings, { caps: true, hard: (i) => i === 16 }).map((f, k) => (f.strip || f.pts.length > 4 ? f : { ...f, strip: [id, k, rings.length] }))); };
  const wide = (y: number) => 4.6 + 0.286 * y, back = (y: number, k = 1): Vec3 => { const d = (7.2 + 0.16 * y) * k; return [0, y - d * 0.81, board(y) - d * 0.587]; };
  const [neck, foot] = [5, 80].map((y) => hoop(y, board(y), back(y), wide(y))) as [Vec3[], Vec3[]];
  box("maple", neck, foot);
  box("rosewood", foot, hoop(84, 16.5, [0, 61, 15], 22.5));
  put("spruce", rod([0, 80, board(80) + 0.2], [0, 9, board(9) + 0.2], 0.8));
  // Its shoulder, as broad as it is, goes round and over into the neck: it lies on the player's. Below, it is a little hollow.
  box("rosewood", ...Array.from({ length: 10 }, (_, k) => { const u = k / 9, t = u ** 2, turn = (209 - 124 * u) * RAD; return hoop(5 + 4.5 * t, 132.1 + (5 - 5.3 * u) * t, [0, 8.5 + 11.7 * Math.cos(turn), 133 + 11.7 * Math.sin(turn)], 6 - 4.1 * t, -3.1 * t, 1 - 0.985 * u ** 3); }));
  // Through five holes in its back one puts the strings in.
  for (let k = 0; k < 5; k++) {
    const half = stadium(17 - k, 4.5 + 0.6 * k).slice(3, 11), y = 18 + 13.2 * k - 0.44 * k * k;
    put("hollow", [1, -1].map((side) => ({ n: [0, -0.81, -0.587], pts: half.map(([along, x]) => { const h = y + along * 0.587; return add(back(h, 1.01 - (x / wide(h)) ** 2 / 2), [side * x, 0, 0]); }) })));
  }

  // The pillar and its crown, on the foot, which has rocked back on its edge.
  const pillar = 88.5, below = (mat: string, p: Face[]) => put(mat, rotate(p, "x", 5.2, [0, 62, 0]));
  parts.push(part("rosewood", rev("z", [0, pillar], [[7, 17], [6, 22], [3.8, 28], [3.2, 34], [3, 150], [4.2, 151], [4.2, 155], [3.3, 157], [4.2, 166], [6, 180], [7.2, 181], [7.2, 187], [5, 188], [0, 188]], 6), {
    strokes: Array.from({ length: 10 }, (_, i) => ({ cls: "purfling", pts: [36, 148].map((z): Vec3 => [Math.cos(i * 0.628) * 3.15, pillar + Math.sin(i * 0.628) * 3.15, z]) })),
  }));
  for (const [more, from, to] of [[0, 3.6, 16], [0.9, 0, 3.6]] as const) below("rosewood", extrude(move2(ellipse(25 + more, 17 + more, 48), 0, 79), "z", from, to, () => true));
  // The pedals stand as the key wants them, D C B at the left and E F G A at the right: up is flat, in the middle natural, down sharp.
  PEDALS.forEach((deg, name) => {
    const s = Math.sin(deg * RAD), c = Math.cos(deg * RAD), r = Math.hypot(25 * s, 17 * c), k = set(7 + name), out: Vec3 = [s, -c, 0], side: Vec3 = [c, s, 0];
    /** `far` out of the wall, so far toward the middle of the back, and down. */
    const wall = (far: number, [u, down]: P2): Vec3 => add(add([(625 * s) / r, 79 - (289 * c) / r, 16 - down], scale(out, far)), scale(side, (2 - u) * Math.sign(deg)));
    const arm = (far: number): Vec3 => wall(far, [1 + k, 1.7 + 3.6 * k + ((k - 1) * far) / 9]), shoe = (far: number, half: number) => ring3d(arm(far), side, [0, 0, 1], half, 10, 0.8);
    below("hollow", [{ n: out, pts: SLOT.map((p) => wall(0.05, p)) }]);
    below("silver", rod(arm(-1), arm(11), 0.55));
    below("ebony", loftRings([shoe(9.5, 1.3), shoe(11, 1.9), shoe(15, 1.9)], { caps: true }));
  });

  rows.forEach((y, i) => {
    const { low, nut, pin } = at(y), long = nut - low, wide = 1.7 - i * 0.0125, stops = [0, 1, 2].slice(0, bare(i) ? 1 : 3).map((k) => low + long * 2 ** (-k / 12));
    // At the top two discs are nearer to each other than two strings.
    const size = Math.min(wide, long * 0.053), round = (cls: string, r: number) => `<circle class="${cls}" r="${size * r}"/>`;
    parts.push(part("metal", [], { key: `s${i}`, cls: "str", strokes: [{ pts: [[0, y, low - 0.6], [0, y, low], [0, y, nut], [0, y - 0.4, pin]], cls: `wire w${Math.min(3, i >> 3)} ${["c", , , "f"][i % 7] ?? "gut"}` }] }));
    put("silver", rod([-6.8, y - 0.4, pin], [0.35, y - 0.4, pin], 0.3));
    const place = (stop: number, z: number, svg: string, up?: number, down = 0) => parts.push(cell(`s${i}f${stop}`, "cell", [decal([0.1, y, z], [0, -1, 0], [0, 0, -1], svg, up === undefined ? up : [-wide / 2, -up, wide / 2, down])]));
    // Plucked, it sounds as its pedal has set it, and has its dot there: a dot on the disc would show through the plate.
    place(set(i), low + long * 0.4, round("dot", 0.45), long * (bare(i) ? 0.57 : 0.46), long * 0.38);
    // At its nut it is flat, and at its discs natural and sharp.
    stops.forEach((z, stop) => { const here = stop === set(i); place(stop, z, (here ? "" : round(stop ? "dot" : "dot open", 0.45)) + (here || stop !== 1 ? round("g-screw", stop ? 0.36 : 0.2) : ""), long * 0.028, long * 0.026); });
    // For a sharp the upper disc has turned too, and goes red with the lower; where it is the natural's, its rim does.
    if (stops[1]) place(2, stops[1], round(set(i) === 1 ? "g-edge" : "g-screw", 0.36));
  });
  return {
    // Held so far behind the edge that it rocks on, and so high, that this edge is on the floor and the shoulder at the player's.
    kind: "harp", parts, size: [55, 100, 188], held: [0, 46, 2],
    // Where the hands are: near enough that each string can be pressed.
    focus: { min: [-2, 10, 84], max: [2, 64, 156] },
    // D♭ is on the D string and C♯ on the C string, as the note is called in this key. Two notes that would need one string: one takes the string beside.
    light(pitches) {
      const taken = new Set<number>();
      return [...new Set(pitches.map((p) => fold(p, 24, 103)).map((p) => (p === 25 ? 37 : p)))].flatMap((p) => {
        for (const k of [{ "♭": 0, "♯": 2 }[noteName(p, fifths)[1]!] ?? 1, 1, 2, 0]) {
          const i = open.indexOf(p - k);
          if (i >= 0 && !taken.has(i) && !(k && bare(i))) { taken.add(i); return [`s${i}`, `s${i}f${k}`]; }
        }
        return [];
      });
    },
    pitchOf(key) { const [, i, k] = /^s(\d+)(?:f(\d))?$/.exec(key) ?? []; return i === undefined ? null : open[Number(i)]! + Number(k ?? set(Number(i))); },
  };
}

export const harps: Instrument = {
  kind: "harp", programs: { 46: [48, 72] }, build: harp, from: (p) => [p.program, p.fifths ?? 0], large: 40, stands: -2.4, alone: -58, turns: (u) => (u <= 0 ? 58 : -58), swing: 0.5,
  // It rocks back on its feet until its shoulder is at the right one.
  hold: onTheFloor([0, 0.14, 1], [0, -1, 0], [-1, 0.3, -0.12], [-13, -72, 0]),
};
