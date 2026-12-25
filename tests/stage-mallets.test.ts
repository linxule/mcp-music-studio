/** The marimba, the xylophone, the vibraphone and the glockenspiel: which bars there are, which one lights, and two mallets in one hand. */
import { describe, expect, it } from "vitest";
import { barsFor, mallets, type Figure } from "../src/stage/figures";
import { figureOf } from "../src/stage/instruments";
import type { Renderer } from "../src/stage/ink/ink";
import { Scene } from "../src/stage/scene";
import { add, scale, sub, type Vec3 } from "../src/stage/solids";
import type { Player, StageNote } from "../src/stage/stage-model";
import { Sticks } from "../src/stage/sticks";

const player = (program: number, low: number, high: number): Player => ({ id: "1", program, label: "", named: false, notes: [], low, high, longest: 1, parts: ["1"], seat: 0 });
const bar = (figure: Figure, key: string) => figure.parts.find((p) => p.key === key)!.box;
const isBar = (key?: string) => /^k\d+$/.test(key ?? "");
const black = (p: number) => [1, 3, 6, 8, 10].includes(p % 12);
/** Program, a part's lowest and highest note, and how many naturals and accidentals the instrument for it has. */
const SIZES = [
  ["marimba, A2 to C7", 12, 45, 96, 31, 21], ["marimba, C2 to C7", 12, 36, 96, 36, 25],
  ["xylophone, F4 to C8", 13, 65, 108, 26, 18], ["xylophone, C4 to C8", 13, 60, 108, 29, 20],
  ["vibraphone, F3 to F6", 11, 53, 89, 22, 15], ["vibraphone, C3 to F6", 11, 48, 89, 25, 17],
  ["glockenspiel, G5 to C8", 9, 79, 108, 18, 12], ["glockenspiel, C5 to C8", 9, 72, 108, 22, 15],
] as const;

describe.each(SIZES)("%s", (_, program, low, high, naturals, accidentals) => {
  const { figure } = figureOf(player(program, low, high)), keys = figure.parts.flatMap((p) => (isBar(p.key) ? [Number(p.key!.slice(1))] : []));
  it("has the bars of a real one", () => {
    expect([keys.filter((p) => !black(p)).length, keys.filter(black).length]).toEqual([naturals, accidentals]);
    expect([Math.min(...keys), Math.max(...keys)]).toEqual([low, high]);
  });
  it("lights for every note its own bar, which plays it when it is pressed", () => {
    for (let p = low; p <= high; p++) { expect(figure.light([p]).filter(isBar)).toEqual([`k${p}`]); expect(figure.pitchOf(`k${p}`)).toBe(p); expect(keys).toContain(p); }
  });
  it("has its low bars at the player's left, and the ends of both rows in line where they meet", () => {
    const wide = [...keys].sort((a, b) => bar(figure, `k${a}`).min[0] - bar(figure, `k${b}`).min[0]);
    expect(wide).toEqual([...keys].sort((a, b) => a - b));
    const over = keys.filter((p) => !black(p)).flatMap((n) => keys.filter(black).map((a) => bar(figure, `k${a}`).max[1] - bar(figure, `k${n}`).min[1]));
    // On a vibraphone there is a narrow gap for the damper, and both rows are level.
    expect(Math.min(...over)).toBeCloseTo(Math.max(...over), 6);
    if (program === 11) { expect(over[0]).toBeGreaterThan(-2); expect(over[0]).toBeLessThan(0); } else expect(over[0]).toBeGreaterThan(0);
    expect(bar(figure, `k${low + 1 + Number(!black(low + 1))}`).min[2] > bar(figure, `k${low}`).max[2]).toBe(program !== 11);
  });
  it("stands on the floor, and is not made of more parts than there is room for", () => {
    expect(Math.min(...figure.parts.map((p) => p.box.min[2]))).toBeGreaterThanOrEqual(0);
    expect(Math.min(...figure.parts.map((p) => p.box.min[2] + (p.limb ? figure.moves![p.limb]![2] : 0)))).toBeGreaterThanOrEqual(0);
    // MOST_PARTS in ink.ts: what is beyond would light somebody else's.
    expect(figure.parts.length).toBeLessThanOrEqual(512);
  });
});

describe("a part for mallets", () => {
  it("has the bars that a marimba really has, within a centimetre and a half", () => {
    const figure = mallets(36, 96);
    for (const [p, long] of [[36, 58.7], [48, 44.1], [60, 36.7], [72, 30.9], [84, 24], [96, 19.5]]) { const { min, max } = bar(figure, `k${p}`); expect(Math.abs(max[1] - min[1] - long!), `${p}`).toBeLessThan(1.5); }
  });
  it("lights both ends of a low octave", () => {
    expect(figureOf(player(12, 36, 96)).figure.light([36, 48])).toEqual(["k36", "k48"]);
  });
  it("is played in other octaves, all of it, where the instrument has none of its notes", () => {
    // A glockenspiel's part is written two octaves lower than it sounds: C4 is the bar C6.
    const [lo, hi, make, up] = barsFor(9, 60, 84), { figure } = figureOf(player(9, 60, 84));
    expect([lo, hi, make, up]).toEqual([79, 108, "glockenspiel", 24]);
    expect(figure.light([60, 64, 84])).toEqual(["k60", "k64", "k84"]);
    expect(figure.pitchOf("k60")).toBe(60);
    expect(barsFor(12, 24, 40).slice(0, 4)).toEqual([36, 96, "marimba", 12]);
    // One as it is printed and one as it sounds are two instruments.
    expect(figureOf(player(9, 60, 84)).key).not.toBe(figureOf(player(9, 84, 108)).key);
  });
  it("of a vibraphone takes the foot: the pedal goes down while it sounds, and the damper with it", () => {
    const { figure } = figureOf(player(11, 53, 89));
    expect(figure.light([60])).toEqual(["k60", "pedal"]);
    expect(figure.light([])).toEqual([]);
    expect(figure.moves!.pedal![2]).toBeLessThan(0);
    expect(figure.parts.filter((p) => p.limb === "pedal").length).toBeGreaterThan(2);
    // Before it goes down the damper touches both rows.
    const damper = figure.parts.find((p) => p.limb === "pedal" && p.mat === "felt")!.box;
    for (const key of ["k60", "k61", "k88", "k87"]) { const b = bar(figure, key); expect(damper.max[2]).toBeCloseTo(b.min[2], 6); expect(Math.min(damper.max[1], b.max[1]) - Math.max(damper.min[1], b.min[1])).toBeGreaterThan(1); }
  });
});

const note = (start: number, pitch: number, loud = 1): StageNote => ({ pitch, start, end: start + 0.9, volume: 1, loud, fades: 1, id: 0 });
const book = () => { const poses = new Map<string, readonly number[]>(); return { poses, ink: { dpr: 1, foot: 0, show() {}, draw() {}, free() {}, light() {}, pose: (thing, k, pose) => { poses.set(`${thing} ${k}`, [...pose]); } } satisfies Renderer }; };

it("lays two mallets aside when a part has no chords any more", () => {
  const { poses, ink } = book(), chords = { ...player(12, 60, 67), notes: [60, 64, 67].map((p) => note(0, p)) }, scene = new Scene([chords], 2), seat = scene.seats[0]!;
  const held = () => [0, 1, 2, 3].filter((k) => poses.get(`${seat.firstStick + k} 0`)!.some(Boolean)).length;
  scene.show(ink, 0.1); expect(held()).toBe(4);
  scene.learn(seat, { ...chords, notes: [note(0, 60), note(1, 67)] });
  scene.show(ink, 0.1); expect(held()).toBe(2);
});

it("shows the pedal of a vibraphone down while a note sounds, and up when it is over", () => {
  const { poses, ink } = book(), scene = new Scene([{ ...player(11, 53, 89), notes: [note(1, 60)] }], 2), { thing, limbs } = scene.seats[0]!;
  const high = (t: number) => { scene.show(ink, t); return poses.get(`${thing} ${limbs.get("pedal")}`)![11]!; }, up = high(0.2);
  expect(high(1.5)).toBeCloseTo(up - 1.6, 6);
  expect(high(3)).toBeCloseTo(up, 6);
});

describe("whoever plays chords", () => {
  const figure = mallets(45, 96);
  /** How near two sticks come to each other, along the shafts. */
  const apart = (a: { tip: Vec3; along: Vec3 }, b: { tip: Vec3; along: Vec3 }) => { let least = 99; for (let i = 20; i <= 60; i++) for (let j = 20; j <= 60; j++) least = Math.min(least, Math.hypot(...sub(add(a.tip, scale(a.along, i)), add(b.tip, scale(b.along, j))))); return least; };
  it("has two mallets in each hand, and they meet in it", () => {
    const sticks = new Sticks(figure, [48, 55, 64, 72].flatMap((p) => [note(0, p), note(1, p + 2)]).sort((a, b) => a.start - b.start));
    expect(sticks.count).toBe(4);
    for (let t = 0; t < 2; t += 0.05) { const [a, b, c, d] = sticks.at(t); expect(apart(a!, b!)).toBeLessThan(3); expect(apart(c!, d!)).toBeLessThan(3); }
    const tips = sticks.at(0).map((s) => s.tip[0]);
    for (const [k, p] of [48, 55, 64, 72].entries()) expect(tips[k]).toBeCloseTo((bar(figure, `k${p}`).min[0] + bar(figure, `k${p}`).max[0]) / 2, 6);
  });
  it("takes of three notes the two that are close together with one hand", () => {
    const x = (p: number) => (bar(figure, `k${p}`).min[0] + bar(figure, `k${p}`).max[0]) / 2, struck = (chord: number[]) => { const tips = new Sticks(figure, chord.map((p) => note(0, p))).at(0).map((s) => s.tip[0]); return chord.map((p) => tips.findIndex((t) => Math.abs(t - x(p)) < 0.01) >> 1); };
    expect(struck([48, 52, 72])).toEqual([0, 0, 1]);
    expect(struck([48, 67, 72])).toEqual([0, 1, 1]);
  });
  it.each([
    ["chords in an uneven rhythm, loud and soft", [0, 0.3, 0.6, 1.8, 2.1, 2.4, 3.6].flatMap((t, i) => [60, 64, 67].map((p) => note(t, p, i % 2 ? 0.3 : 1.3)))],
    ["a chord and then a tune", [...[60, 64, 67].map((p) => note(0, p)), ...[0.25, 0.5, 0.75, 1, 1.5, 2.5, 2.6, 2.7, 3.5].map((t, i) => note(t, 65 + ((i * 5) % 12))), ...[57, 60, 64].map((p) => note(4, p))]],
  ])("moves its mallets without a jump, also the one that does not strike: %s", (_, notes) => {
    const sticks = new Sticks(figure, notes); let last = sticks.at(0), most = 0;
    expect(sticks.count).toBe(4);
    for (let t = 0.0005; t < 5; t += 0.0005) { const now = sticks.at(t); most = Math.max(most, ...now.map(({ tip }, k) => Math.hypot(...sub(tip, last[k]!.tip)))); last = now; }
    expect(most).toBeLessThan(0.5);
  });
  it("has one in each hand for two notes", () => { expect(new Sticks(figure, [note(0, 60), note(0, 64)]).count).toBe(2); });
});

it("nobody has more parts than there is room for", () => {
  for (let program = 0; program <= 128; program++) for (const [low, high] of [[60, 72], [24, 108]] as const) expect(figureOf(player(program, low, high)).figure.parts.length, `${program}`).toBeLessThanOrEqual(512);
});
