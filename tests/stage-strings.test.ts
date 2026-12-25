/** Violin, viola, cello and bass: where a note is stopped, which peg a string goes to, and what the audience sees. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { bowed, type Figure } from "../src/stage/figures";
import { inSpace } from "../src/stage/hold";
import { placed } from "../src/stage/ink/space";
import { figureOf } from "../src/stage/instruments";
import { stopsOf } from "../src/stage/playing";
import { Scene } from "../src/stage/scene";
import type { Vec3 } from "../src/stage/solids";
import { playersFrom } from "../src/stage/stage-model";

const KINDS = ["violin", "viola", "cello", "bass"] as const;
const sound = (pitch: number, program: number, voice = 0, at = 0): Sound => ({ id: voice * 100 + at, voice, program, pitch, at, hold: 1, release: 0.2, gain: 1, fades: 1 });
/** Each string from its peg's side: tail, bridge, nut, peg. */
const stringsOf = (figure: Figure) => [0, 1, 2, 3].map((i) => figure.parts.find((p) => p.key === `s${i}`)!.strokes[0]!.pts as Vec3[]);
const sounding = (figure: Figure, pitches: number[]) => figure.light(pitches).filter((key) => /f\d/.test(key)).map((key) => figure.pitchOf(key));

it.each([[40, 55, 105], [110, 55, 105], [41, 48, 96], [42, 36, 88], [43, 28, 72], [32, 28, 72]])("program %i: from %i to %i each note is stopped where it sounds, not an octave lower", (program, low, high) => {
  const { figure } = figureOf(playersFrom([sound(low, program), sound(high, program, 0, 1)])[0]!);
  for (let p = low; p <= high; p++) expect(sounding(figure, [p])).toEqual([p]);
  const board = figure.parts.filter((p) => p.mat === "ebony").map((p) => p.box).find((b) => b.max[2] - b.min[2] > 0.7 * (figure.neck!.nut - figure.neck!.bridge))!;
  for (const p of figure.parts) if (/^s\df[1-9]/.test(p.key ?? "")) expect(p.decals[0]!.o[2], p.key).toBeGreaterThan(board.min[2]);
});

describe("two notes at once", () => {
  it.each([["violin", [88, 91]], ["violin", [81, 93]], ["viola", [72, 84]], ["cello", [72, 76]], ["cello", [55, 64]], ["bass", [40, 47]]] as const)("%s %j: both, in one hand", (kind, pitches) => {
    const figure = bowed(kind), { nut, bridge } = figure.neck!;
    expect(sounding(figure, [...pitches]).sort()).toEqual([...pitches].sort());
    const from = stopsOf(figure, pitches).map((s) => (nut - bridge) * 2 ** (-s.stop / 12));
    expect(Math.max(...from) - Math.min(...from)).toBeLessThan(14);
  });
  // String and stop, from the lowest string. An open string beside a stop near the bridge, and two strings with a silent one between, are nobody's fingering.
  it.each([
    ["violin", [62, 69, 74], "0:7 1:7 2:5"], ["violin", [69, 76, 81], "1:7 2:7 3:5"], ["violin", [76, 88], "2:7 3:12"], ["violin", [76, 91], "2:7 3:15"], ["violin", [57, 69], "0:2 1:7"], ["violin", [67, 76], "1:5 2:7"],
    ["viola", [55, 62, 67], "0:7 1:7 2:5"], ["viola", [50, 62], "0:2 1:7"], ["cello", [43, 50, 55], "0:7 1:7 2:5"], ["cello", [57, 69], "2:7 3:12"], ["cello", [45, 57], "1:2 2:7"],
    ["bass", [38, 43, 50], "1:5 2:5 3:7"], ["bass", [28, 40], "0:0 2:2"],
    ["violin", [62, 67], "0:7 1:5"], ["violin", [62, 66], "0:7 1:4"], ["violin", [69, 74], "1:7 2:5"], ["violin", [69, 73, 76], "1:7 2:4 3:0"], ["violin", [60, 76], "0:5 1:14"],
    ["viola", [55, 60], "0:7 1:5"], ["cello", [50, 55], "1:7 2:5"], ["bass", [43, 47], "2:5 3:4"],
  ] as const)("%s %j is %s", (kind, pitches, stops) => expect(stopsOf(bowed(kind), pitches).sort((a, b) => a.string - b.string).map((s) => `${s.string}:${s.stop}`).join(" ")).toBe(stops));
  it("on a violin a third at the top of the E string is the A string's higher stop, as one plays it", () => expect(stopsOf(bowed("violin"), [88, 91])).toEqual([{ string: 2, stop: 19 }, { string: 3, stop: 15 }]));
});

it.each(KINDS)("%s: from the nut up the pegs have the lowest string, the highest, the second and the third, and no string touches another's peg", (kind) => {
  const strings = stringsOf(bowed(kind)), pegs = strings.map((pts) => pts.at(-1)!), nuts = strings.map((pts) => pts.at(-2)!), middle = (nuts[0]![0] + nuts[3]![0]) / 2;
  expect([0, 1, 2, 3].sort((a, b) => pegs[a]![2] - pegs[b]![2])).toEqual([0, 3, 1, 2]);
  expect(pegs.map((p) => Math.sign(p[0] - middle))).toEqual([-1, -1, 1, 1]);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (pegs[j]![2] < pegs[i]![2]) {
    const t = (pegs[j]![2] - nuts[i]![2]) / (pegs[i]![2] - nuts[i]![2]);
    expect(nuts[i]![1] + (pegs[i]![1] - nuts[i]![1]) * t, `string ${i} over peg ${j}`).toBeGreaterThan(pegs[j]![1]);
  }
});

it.each(["violin", "cello"] as const)("%s: the four fine tuners stand clear of each other", (kind) => {
  const { parts } = bowed(kind), strings = stringsOf(bowed(kind)), tail = strings[0]![0]!, from = strings[0]![1]![2];
  const tuners = parts.filter((p) => p.mat === "metal" && p.box.max[2] < from && p.box.min[2] > tail[2] - 8 && p.box.max[0] - p.box.min[0] < 2).map((p) => p.box).sort((a, b) => a.min[0] - b.min[0]);
  expect(tuners).toHaveLength(4);
  for (let i = 1; i < 4; i++) expect(tuners[i]!.min[0] - tuners[i - 1]!.max[0]).toBeGreaterThan(0.1);
});

it.each(KINDS)("%s: the bridge is pierced from both sides", (kind) => {
  const bridge = bowed(kind).parts.find((p) => p.mat === "maple")!;
  expect(bridge.decals.map((d) => [Math.sign(d.u[0]), d.svg])).toEqual([[1, bridge.decals[0]!.svg], [-1, bridge.decals[0]!.svg]]);
});

it("a section that plucks or trembles after it has bowed is the same players, and so is a fiddler", () => {
  for (const [bows, then] of [[48, 45], [48, 44], [49, 45], [110, 45], [40, 45]]) expect(playersFrom([sound(72, bows!), sound(76, then!, 0, 1)]).map((p) => p.program)).toEqual([bows]);
});

it.each([[[40]], [[0, 40]], [[0, 41]], [[73, 40, 42, 128]], [[40, 33, 128]]])("%j: one sees how long a violin is, and its front", (programs) => {
  for (const wide of [1.3, 2.4]) for (const seat of new Scene(playersFrom(programs.map((program, voice) => sound(program === 128 ? 38 : 60, program, voice))), wide).seats) if (["violin", "viola"].includes(seat.kind)) {
    const [, bridge, nut] = stringsOf(seat.figure)[1]!.map((p) => placed(seat.body, inSpace(p))), long = Math.hypot(...[0, 1, 2].map((k) => nut![k]! - bridge![k]!));
    expect(Math.abs(nut![0] - bridge![0]) / long).toBeGreaterThan(0.8);
  }
});

it.each([[42, 84], [43, 67]])("program %i up to %i: whoever plays it has the high stop in the picture", (program, high) => {
  const { figure } = figureOf(playersFrom([sound(high - 24, program), sound(high, program, 0, 1)])[0]!), stop = figure.parts.find((p) => p.key === figure.light([high])[1])!;
  expect(stop.decals[0]!.o[2]).toBeGreaterThan(figure.focus!.min[2]);
});
