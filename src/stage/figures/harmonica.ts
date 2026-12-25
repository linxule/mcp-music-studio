/**
 * @file Stage figures: the chromatic harmonica, with 12 holes from middle C on, or, if the music goes lower, with 16 from the C below.
 *
 * Measured on Suzuki's photographs of an SCX-48 against its 15.8 x 4.5 x 3.1 cm (with 16 holes it is given as 19.5 long): the holes are 0.94
 * apart. Its shape is that of Hohner's Super Chromonica 270: a comb of wood that is wider than the covers, and the numbers over the holes.
 * Four holes have an octave, blown C E G C and drawn D F A B, and the button at the right end makes all of it a semitone higher; only the last
 * hole, drawn, goes up by three, to the D that makers give as the top (the chart in the FAQ of jt30.com). An arrow up says blow, one down draw, as in Hohner's sheet music.
 *
 * It is made as its player sees it, the low notes at the left. The holes are higher than they are, and the button is thicker, or nobody would
 * see them in a band. The cover is lit over the hole that sounds. Not settled: how far the button goes in.
 */
import type { Instrument } from "../instruments";
import { laid, mouth, seen, type Hold } from "../hold";
import { box, decal, norm, part, prism, type Face, type Part, type Vec3 } from "../solids";
import { cell, fold, nextSurfId, revCyl, revKnob, stadium, type Figure, type P2 } from "./common";

const APART = 0.94, END = 1.93, HIGH = 98;
/** The lowest note of the one that somebody would take. */
const harmonicaFor = (low: number): number => (low < 60 ? 48 : 60);

export function harmonica(lowest = 60): Figure {
  const holes = lowest < 60 ? 16 : 12, long = 2 * END + (holes - 1) * APART, parts: Part[] = [];
  /** What each hole gives, blown and drawn, and both with the button in. */
  const ways = [[0, 4, 7, 12], [2, 5, 9, 11], [1, 5, 8, 13], [3, 6, 10, 12]].map((notes, way) => Array.from({ length: holes }, (_, h) => (way === 3 && h === holes - 1 ? HIGH : lowest + 12 * (h >> 2) + notes[h % 4]!)));
  const put = (mat: string, faces: Face[], key?: string, limb?: string) => parts.push(part(mat, faces, { key, limb }));
  const x = (h: number) => END + h * APART;
  const upright = (x0: number, x1: number, y: number, z0: number, z1: number, n: number): Face[] => [{ n: [0, n, 0], pts: [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]] }];

  // The holes first: a press means those.
  for (let h = 0; h < holes; h++) put("hollow", upright(x(h) - 0.35, x(h) + 0.35, 4.5, 1.08, 1.92, 1), `h${h}`);
  put("wood", box(0, 0, 0.8, long, 3.5, 2.2));
  put("silver", prism([[3.5, 0.72], [4.3, 0.72], [4.5, 0.92], [4.5, 2.08], [4.3, 2.28], [3.5, 2.28]], "x", 0, long));
  for (const at of [0.7, long - 0.7]) put("silver", revCyl("y", [at, 1.5], 0.2, 4.5, 4.56));
  // The covers, from the open back over the top to the mouthpiece: a piece over each hole, and one at each end. Between them there is no line.
  const cover: P2[] = [[0.3, 2.75], [0.55, 3], [2.75, 3], [3.3, 2.72], [3.45, 2.2]], edges = [x(0) - 0.85, ...Array.from({ length: holes + 1 }, (_, h) => x(h) - APART / 2), x(holes - 1) + 0.85];
  for (const under of [false, true]) {
    const side = (faces: Face[]) => (under ? faces.map((f) => ({ ...f, n: [f.n[0], f.n[1], -f.n[2]] as Vec3, pts: f.pts.map(([x, y, z]): Vec3 => [x, y, 3 - z]) })) : faces);
    edges.slice(1).forEach((x1, i) => {
      const x0 = edges[i]!, key = i && i <= holes ? `h${i - 1}` : undefined;
      put("silver", side(cover.slice(1).map(([y1, z1], k) => {
        const [y0, z0] = cover[k]!, far = Math.hypot(y1 - y0, z1 - z0);
        return { n: [0, (z0 - z1) / far, (y1 - y0) / far], pts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1]], strip: [nextSurfId(), 0, 1, 0] };
      })), key);
      put("hollow", side(upright(x0, x1, 0.3, 2.2, 2.75, -1)), key);
    });
    for (const [at, n] of [[edges[0]!, -1], [edges.at(-1)!, 1]] as const) {
      put("silver", side([{ n: [n, 0, 0], pts: [[0.3, 2.2] as P2, ...cover].map(([y, z]): Vec3 => [at, y, z]) }]));
      put("silver", side(prism(stadium(1.6, 1.5).map(([u, v]): P2 => [at + u, v + 1.9]), "z", 2.2, 2.32)));
    }
  }
  // Written on the cover while it sounds: which hole, and which way the breath goes. The reeds for the two ways lie side by side.
  const say = (key: string, x: number, y: number, half: number, size: number, text: string | number) => parts.push(cell(key, "mark", [decal([x, y, 3], [1, 0, 0], [0, 1, 0], `<text class="octmark" font-size="${size}">${text}</text>`, [-half, -0.75, half, 0.75])]));
  for (let h = 0; h < holes; h++) {
    say(`h${h}`, x(h), 2.95, 0.45, 0.7, h < holes - 12 ? `·${h + 1}` : h + 13 - holes);
    say(`b${h}`, x(h) - 0.23, 1.3, 0.23, 1.1, "↑");
    say(`d${h}`, x(h) + 0.23, 1.3, 0.23, 1.1, "↓");
  }
  put("silver", box(long, 3.75, 1.4, long + 0.75, 4.1, 1.6), "button", "button");
  put("silver", revKnob("x", [3.92, 1.5], [[0, 0.7], [0.3, 0.7], [0.36, 0.95], [0.58, 1.2], [0.58, 1.5], [0, 1.5]].map(([r, at]) => [r!, long + at!])), "button", "button");

  return {
    kind: "harmonica", parts, size: [long + 1.5, 4.5, 3], held: [long / 2, 4.5, 1.5], moves: { button: [-0.5, 0, 0] },
    light: (pitches, { among = pitches } = {}) => {
      // One breath is for all that sounds together, and one button: the way that has the highest note, and most of the others.
      const [mine, all] = [pitches, among].map((ps) => ps.map((p) => fold(p, lowest, HIGH))) as [number[], number[]], top = Math.max(...all);
      const count = (way: number[]) => new Set(way.filter((p) => all.includes(p))).size;
      const way = ways.filter((w) => w.includes(top)).sort((a, b) => count(b) - count(a))[0] ?? [], on = (h: number) => all.includes(way[h]!);
      // Of two holes with the same C it is the upper one, as players have agreed: so C and D are in one hole in every octave. In a chord it is the one beside the rest.
      const alone = new Set(all).size === 1, twin = (p: number, h: number) => (way[h + 1] === p ? alone || (on(h + 2) && !on(h - 1)) : way[h - 1] === p && !alone && !on(h + 1)), k = ways.indexOf(way);
      return way.flatMap((p, h) => (mine.includes(p) && !twin(p, h) ? [`h${h}`, `${k % 2 ? "d" : "b"}${h}`, ...(k > 1 ? ["button"] : [])] : []));
    },
    pitchOf: (key) => (key === "button" ? 61 : ways[key[0] === "d" ? 1 : 0]![Number(key.slice(1))] ?? null),
  };
}

/**
 * Seen from where it is played, as keys are: the holes look at us and a little down, as teachers have it, and the hand at the button is the higher one.
 * Among others it is as high as they are, but without a chair: that would look at us, and the holes would be on the far side of whoever sat there.
 */
const atItsHoles: Hold = (figure, { sits }) => seen(figure, laid(figure.held!, mouth(sits), norm([1, 0, 0.16]), [0, -0.22, 1]), [], [-0.1, 1, -0.75]);

export const harmonicas: Instrument = { kind: "harmonica", programs: { 22: [60, 84] }, build: harmonica, from: (p) => [harmonicaFor(p.low)], hold: atItsHoles, small: true, turns: (u) => -14 * u };
