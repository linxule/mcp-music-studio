/** Whatever a score asks for, of whomever: all programs, all notes, not only those that an instrument usually plays. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import type { Renderer } from "../src/stage/ink/ink";
import { figureOf, INSTRUMENTS, keyOf } from "../src/stage/instruments";
import { Scene, SHELVES } from "../src/stage/scene";
import { madeWithin } from "../src/stage/solids";
import { playersFrom, type Player } from "../src/stage/stage-model";
import { wordsOf } from "../src/stage/words";

type Note = [pitch: number, at: number, hold: number];
const PROGRAMS = Array.from({ length: 129 }, (_, program) => program), PITCHES = Array.from({ length: 128 }, (_, pitch) => pitch);
const plays = (program: number, ...notes: Note[]): Player => playersFrom(notes.map(([pitch, at, hold], id): Sound => ({ id, voice: 0, program, pitch, at, hold, release: 0.05, gain: 1, fades: 1 })))[0]!;
const finite = (v: unknown): boolean => (typeof v === "number" ? Number.isFinite(v) : typeof v !== "object" || !v || Object.values(v).every(finite));

describe("a note of its own", () => {
  it("has a figure with a place for the hands and words of some size, and lights something", () => {
    const seen = new Set<string>(), wrong: string[] = [];
    // On the drums only what has a sound.
    for (const program of PROGRAMS) for (const pitch of program === 128 ? PITCHES.slice(28, 88) : PITCHES) {
      const { figure, key } = figureOf(plays(program, [pitch, 0, 1])), say = (what: string) => wrong.push(`${key}, note ${pitch}: ${what}`);
      if (!figure.light([pitch]).length) say("nothing is lit");
      if (seen.has(key)) continue;
      seen.add(key);
      if (!finite([figure.size, figure.focus, figure.hands])) say("no place for the hands");
      const word = wordsOf(figure).find(({ size }) => !(size > 0));
      if (word) say(`the word on ${word.key}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});

const nobody = { pose() {}, light() {} } as unknown as Renderer;

describe("a part with every note of its usual range", () => {
  it("lights something at each of them, and at each chord, in any key", () => {
    const wrong: string[] = [], chords = { alone: [0], "with the next": [0, 1], "a minor chord": [0, 3, 7], "a major chord": [0, 4, 7], "an octave": [0, 12] };
    for (const { kind, programs } of INSTRUMENTS) for (const [program, [low, high]] of Object.entries(programs)) for (const fifths of [undefined, -5, 5]) {
      const from = Array.from({ length: high - low + 1 }, (_, i) => low + i), all = Object.entries(chords).flatMap(([name, by]) => from.filter((p) => p + by.at(-1)! <= high).map((p) => ({ name, pitches: by.map((d) => p + d) })));
      const scene = new Scene([{ ...plays(Number(program), ...all.flatMap(({ pitches }, at) => pitches.map((p): Note => [p, at, 0.9]))), fifths }], 1.8), seat = scene.seats[0]!;
      const dark = all.filter((_, at) => { scene.show(nobody, at + 0.4); return ![...seat.struck.values()].some((by) => by.sounds > 0); });
      if (dark.length) wrong.push(`${kind} (${program}) in ${fifths}: ${dark.map(({ name, pitches }) => `${pitches[0]} ${name}`).join(", ")}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});

describe("the same note in two voices", () => {
  it("is lit until the longer one ends", () => {
    const dark = PROGRAMS.filter((program) => [[1, 2], [2, 1]].some((holds) => {
      const scene = new Scene([plays(program, [60, 0, holds[0]!], [60, 0, holds[1]!])], 1.8), seat = scene.seats[0]!;
      const lit = (t: number) => { scene.show(nobody, t); return [...seat.struck].filter(([, by]) => by.sounds > 0).map(([key]) => key); };
      return seat.figure.kind !== "drums" && (lit(0.5).length === 0 || lit(1.5).join() !== lit(0.5).join());
    }));
    expect(dark).toEqual([]);
  }, 60_000);
});

describe("what is kept", () => {
  /** A written part, whose notes are the pins of its cylinder. */
  const page = (n: number): Player => ({ ...plays(10, ...Array.from({ length: 5 }, (_, i): Note => [60 + i, i * 0.2 + n * 0.01, 0.15])), fifths: 0 });
  it("does not grow with every edit, though each makes another music box", () => {
    let last: Scene | null = null;
    for (let n = 1; n <= 80; n++) last = new Scene([page(n)], 1.8, last);
    expect(new Set(Array.from({ length: 80 }, (_, n) => keyOf(page(n)))).size).toBe(80);
    for (const shelf of SHELVES) expect(shelf.size).toBeLessThan(40);
  });
  it("has everybody who sits on the Stage, however many, and whoever was there a moment ago", () => {
    // More of them than there would be room for if nobody asked how many they are.
    const all = Array.from({ length: 45 }, (_, i) => ({ ...page(200 + i), id: `p${i}` })), made = (s: Scene) => s.seats.map((seat) => [seat.figure, seat.mesh]);
    const before = new Scene(all, 1.8), again = made(new Scene(all, 1.8, before));
    made(before).forEach((had, i) => had.forEach((it, k) => expect(again[i]![k]).toBe(it)));
    const one = new Scene([page(1)], 1.8), other = new Scene([page(2)], 1.8);
    expect(new Scene([page(1)], 1.8, other).seats[0]!.mesh).toBe(one.seats[0]!.mesh);
  });
});

it("a round key is round for whoever plays along: where a flute's cups are 75 dots across, no corner is a third of a dot", () => {
  const cornered: string[] = [];
  for (const program of [64, 65, 66, 67, 68, 69, 70, 71, 72, 73]) {
    const { figure } = madeWithin(0.02, () => figureOf(plays(program, [72, 0, 1]), "fine"));
    let cups = 0;
    for (const { mat, key, faces } of figure.parts) if (mat === "silver" && key) for (const { pts } of faces) {
      const middle = [0, 1, 2].map((k) => pts.reduce((sum, p) => sum + p[k]!, 0) / pts.length), away = pts.map((p) => Math.hypot(...p.map((x, k) => x - middle[k]!))), r = Math.max(...away);
      if (pts.length < 6 || r < 0.55 || Math.min(...away) < r * 0.99) continue;
      cups++;
      if (r * (1 - Math.cos(Math.PI / pts.length)) > 0.0068) cornered.push(`${program} ${key}: ${pts.length} sides at ${r.toFixed(2)} cm`);
    }
    expect(cups, String(program)).toBeGreaterThan(3);
  }
  expect(cornered).toEqual([]);
});
