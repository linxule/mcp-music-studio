/** The brass on the Stage: every fingering as it is printed, a slide that is there in time, and nobody's bell in anybody's. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arrange } from "../src/score/arrange";
import { readScore } from "../src/score/read";
import { soundsOf, type Sound } from "../src/score/sounds";
import { brassOf, horn, trombone, trumpet, tuba, type Figure } from "../src/stage/figures";
import { Camera, shotOf } from "../src/stage/camera";
import { inSpace } from "../src/stage/hold";
import type { Renderer } from "../src/stage/ink/ink";
import { placed, seenAt, type Pose } from "../src/stage/ink/space";
import { slideAt } from "../src/stage/playing";
import { Scene } from "../src/stage/scene";
import type { Vec3 } from "../src/stage/solids";
import { figureOf, instrumentOf } from "../src/stage/instruments";
import { playersFrom } from "../src/stage/stage-model";

const sound = (pitch: number, program: number, voice = 0, at = 0, hold = 1, gain = 1): Sound => ({ id: voice * 100 + at, voice, program, pitch, at, hold, release: 0.2, gain, fades: gain });
const fingers = (figure: Figure, pitch: number) => figure.light([pitch]).flatMap((k) => (/^[pvt]\d$/.test(k) ? [k.slice(1)] : [])).join("") || "0";

/** Copied by eye from what is printed (24 Dec 2026), a semitone at a time, not worked out. Of several, the first that the figure has valves for. */
const CHARTS: { name: string; figure: Figure; from: number; printed: string }[] = [
  { name: "trumpet, sounding: yamaha.com, musical instrument guide", figure: trumpet(), from: 52,
    printed: "123 13 23 12 1 2 0 123 13 23 12 1  2 0 23 12 1 2 0 12 1 2 0 1  2 0 23 12 1 2 0" },
  { name: "trumpet, above the high C: theonlinemetronome.com, the first of each", figure: trumpet(), from: 83, printed: "12 1 2 0 1 2 0" },
  { name: "trombone: Micah Everett, olemiss.edu/lowbrass; Yamaha has the same from E2 to B flat 4", figure: trombone(), from: 40,
    printed: "7 6 5 4  3 2 1 7 6 5 4 3  2 1 5 4 3 2 1  4 3 2 1 3 2 1  3 2 3 2 1 2  1 2 1 3 2 1" },
  { name: "trombone, the pedals: Micah Everett", figure: trombone(), from: 29, printed: "6 5 4 3 2 1" },
  { name: "double horn, sounding; the fourth is the thumb: David L. Carroll, fingering-charts.com; Yamaha has the same, first or second of two", figure: horn(), from: 47,
    printed: "2 0 23 12 1  2 0 12 1 2 0 1 2 0  423 412 41 42 4  423 412 41 42 4 42 4 423 412 41" },
  { name: "horn, the lowest: Yamaha, for the horn in F", figure: horn(), from: 35, printed: "123 13 23 12 1 2 0 123 13 23 12 1" },
  { name: "tuba, the pedals: Micah Everett", figure: tuba(), from: 17, printed: "4 23 12 1 2 0" },
  { name: "tuba: the first of each that Micah Everett prints for the B flat tuba with four valves", figure: tuba(), from: 24,
    printed: "1234 134 234 124 24 4 23 12 1 2 0  24 4 23 12 1 2 0  23 12 1 2 0  12 1 2 0 1 2 0  23 12 1 2 0 2  0 2 0 1 2 0" },
];

describe("what a brass player's hand does", () => {
  it.each(CHARTS)("$name", ({ figure, from, printed }) => {
    const all = printed.split(/ +/);
    expect(all.map((_, i) => fingers(figure, from + i))).toEqual(all);
  });
  it("is nothing for a note that nobody plays, but one still sees who blows", () => {
    expect(trombone().light([37])).toEqual(["blow"]);
    expect(trumpet().light([40])).toEqual(["blow"]);
    expect(trumpet().light([])).toEqual([]);
  });
  it("shows a section as whoever has a place for its lowest note, and for the highest, which is the one that is lit", () => {
    expect([51, 52].map((p) => trumpet().light([p]).length > 1)).toEqual([false, true]);
    expect([77, 78].map((p) => trombone().light([p]).length > 1)).toEqual([true, false]);
    // The chords of our march, the widest that a trombone has, a section that needs both, and trumpets.
    expect([[44, 65], [40, 77], [48, 84], [52, 74]].map(([low, high]) => brassOf(low!, high!))).toEqual(["trombone", "trombone", "trumpet", "trumpet"]);
  });
  it("plays every chord of our march, in every key", () => {
    const chords = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"].flatMap((c) => [c, `${c}m`, `${c}7`]).map((c) => `"${c}"cdef|`).join("");
    const performance = arrange(readScore(`X:1\nM:4/4\nL:1/4\nK:C\n${chords}\n`), { style: "march" }), section = playersFrom(soundsOf(performance)).find((p) => p.program === 61)!, figure = figureOf(section).figure;
    expect(section.low).toBeLessThan(52); expect(instrumentOf(section).kind).toBe("trombone");
    for (const { pitch } of section.notes) expect(figure.light([pitch]), String(pitch)).toContain("slide");
  });
  it.each([trumpet(), trombone(), tuba(), horn()])("is what is pressed ($kind)", (figure) => {
    const keys = [...new Set(figure.parts.flatMap((p) => p.key ?? []))];
    expect(keys.length).toBeGreaterThan(3);
    // The slide itself is not pressed, but where it is to go.
    for (const key of keys.filter((k) => k !== "slide")) expect(figure.light([figure.pitchOf(key)!]), key).toContain(key);
  });
  it("is, in a chord, that of whoever plays the highest", () => {
    const scene = new Scene(playersFrom([58, 61, 64].map((p) => sound(p, 61))), 2.5);
    scene.show({ pose() {}, light() {} } as unknown as Renderer, 0.5);
    expect([...scene.seats[0]!.struck.keys()].sort()).toEqual(["blow", "v2"]);
  });
});

describe("where the hands find it", () => {
  const middle = (figure: Figure, key: string, limb = true): Vec3 => { const { min, max } = figure.parts.find((p) => p.key === key && Boolean(p.limb) === limb)!.box; return [0, 1, 2].map((k) => (min[k]! + max[k]!) / 2) as unknown as Vec3; };
  const area = (figure: Figure, keys: string[]) => keys.map((key) => figure.parts.filter((p) => p.key === key && !p.limb).at(-1)!.faces.reduce((sum, { pts }) => sum + pts.slice(1, -1).reduce((of, q, k) => { const [a, b] = [q, pts[k + 2]!].map((v) => v.map((x, d) => x - pts[0]![d]!)) as [number[], number[]]; return of + Math.hypot(a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!) / 2; }, 0), 0));
  const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  it("a tuba: four valves, the first beside the bell, each with its own slide, and nothing between the buttons", () => {
    const figure = tuba(), keys = ["v1", "v2", "v3", "v4"], bell = figure.parts.find((p) => p.mat === "bell")!.box, axis: Vec3 = [(bell.min[0] + bell.max[0]) / 2, (bell.min[1] + bell.max[1]) / 2, 0];
    const far = keys.map((key) => apart(middle(figure, key), axis));
    expect(far).toEqual([...far].sort((a, b) => a - b));
    // The casing, and the slide: the shortest is the second's.
    for (const key of keys) { const [casing, ...slides] = figure.parts.filter((p) => p.key === key && !p.limb); expect(casing!.box.max[2] - casing!.box.min[2], key).toBeLessThan(15); expect(slides, key).toHaveLength(1); }
    const long = area(figure, keys);
    expect(Math.min(...long)).toBe(long[1]);
    // A finger has room on every button.
    const buttons = keys.map((key) => figure.parts.find((p) => p.key === key && p.limb)!.box), top = Math.min(...buttons.map((b) => b.max[2])) - 0.6;
    for (const part of figure.parts.filter((p) => !p.key)) for (const { pts } of part.faces) for (const [i, b] of buttons.entries()) expect(pts.some((q) => q[2] > top - 4 && q[2] < top + 6 && apart(q, middle(figure, keys[i]!)) < (b.max[0] - b.min[0]) / 2), `v${i + 1}`).toBe(false);
  });
  it("a horn: from the lips the thumb, three fingers and the little one's hook; and a finger that presses is still above the ring", () => {
    const figure = horn(), along = ["v4", "v1", "v2", "v3"].map((key) => middle(figure, key)[0]);
    expect(along).toEqual([...along].sort((a, b) => a - b));
    const free = figure.parts.filter((p) => !p.key && p.mat === "brass"), hook = free.at(-1)!.box;
    expect(hook.min[0]).toBeGreaterThan(along[3]! + 2);
    for (const key of ["v1", "v2", "v3"]) {
      const { min, max } = figure.parts.find((p) => p.key === key && p.limb)!.box, under = free.flatMap((p) => p.faces.flatMap((f) => f.pts)).filter((q) => q[0] > min[0] && q[0] < max[0] && q[1] > min[1] && q[1] < 3);
      expect(under.length, key).toBeGreaterThan(5);
      expect(min[2] + figure.moves![key]![2], key).toBeGreaterThan(Math.max(...under.map((q) => q[2])));
    }
  });
  it("a double horn is two: with the thumb the air goes through the slides behind, which are shorter", () => {
    const figure = horn(), f = area(figure, ["f1", "f2", "f3"]), b = area(figure, ["b1", "b2", "b3"]);
    for (const [one, two, three] of [f, b] as [number, number, number][]) { expect(one / two).toBeGreaterThan(1.5); expect(three / two).toBeGreaterThan(2.2); expect(three).toBeGreaterThan(one); }
    f.forEach((long, i) => expect(long).toBeGreaterThan(b[i]!));
    for (let p = 35; p <= 77; p++) {
      const lit = figure.light([p]), side = lit.includes("v4") ? "b" : "f";
      expect(lit.filter((k) => /^[fb]\d/.test(k)), `${p}`).toEqual(lit.filter((k) => /^v[123]/.test(k)).map((k) => side + k[1]));
    }
  });
  it("a horn's bell is low at the right hip and looks back, where the right hand is, and its levers look to the right", () => {
    const { figure, held } = new Scene(playersFrom([sound(60, 60)]), 2.5).seats[0]!, lips = placed(held.pose, inSpace(figure.held!)), dark = figure.parts.find((p) => p.mat === "hollow")!.faces[0]!, way = (n: Vec3): Vec3 => { const [a, b] = [placed(held.pose, inSpace(n)), placed(held.pose, [0, 0, 0])]; return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; };
    // Whoever plays looks toward -y, and their right is -x.
    const opens = way(dark.n), at = placed(held.pose, inSpace(dark.pts[0]!));
    expect(opens[1]).toBeGreaterThan(0.8); expect(opens[0]).toBeLessThan(-0.3); expect(Math.abs(opens[2])).toBeLessThan(0.3);
    expect(at[0]).toBeLessThan(lips[0] - 15); expect(at[2]).toBeLessThan(lips[2] - 35);
    expect(way([0, 0, 1])[0]).toBeLessThan(-0.8);
  });
});

describe("what it is made of", () => {
  /** From where to where the parts with this key are, along the instrument, across it to the player's right, and up. */
  const spans = (figure: Figure, key: string) => figure.parts.filter((p) => p.key === key).map((p) => ({ limb: p.limb, min: p.box.min, max: p.box.max }));
  it("has a button, a casing and a slide for each of the trumpet's valves, and only the button goes down", () => {
    const [first, second, third] = ["v1", "v2", "v3"].map((v) => { const parts = spans(trumpet(), v); expect(parts.map((p) => p.limb)).toEqual([v, undefined, undefined]); return parts; });
    // The first reaches back to the player, the second out to the right, the third forward.
    expect(first![1]!.min[0] - first![2]!.min[0]).toBeGreaterThan(6); expect(second![2]!.max[1]).toBeGreaterThan(4); expect(third![2]!.max[0] - third![1]!.max[0]).toBeGreaterThan(10);
    // Above them stays the window for the left hand.
    for (const [, , slide] of [first!, second!, third!]) expect(slide!.max[2]).toBeLessThan(-2.8);
  });
  it("is closed in the first position, and has the hand before the bell in the third and beyond it in the fourth", () => {
    const { parts, slide } = trombone(), hand = Math.min(...parts.filter((p) => p.key === "slide").map((p) => p.box.min[0])) + 1.2, rim = Math.max(...parts.filter((p) => p.mat === "bell").map((p) => p.box.max[0]));
    const sleeves = parts.filter((p) => p.mat === "brass" && !p.key && p.box.min[0] === 6);
    expect(sleeves.map((p) => hand - 1.2 - p.box.max[0] < 0.2)).toEqual([true, true]);
    expect(hand + slide!.at(56)!).toBeLessThan(rim); expect(hand + slide!.at(55)!).toBeGreaterThan(rim);
  });
});

describe("the slide", () => {
  /** A trombone's slide in centimetres, in the scene. */
  const out = (scene: Scene, t: number, hands?: ReadonlyMap<string, number>, calm = false) => {
    let far = 0;
    const seat = scene.seats[0]!, from = placed(seat.body, [0, 0, 0]);
    const book: Renderer = { dpr: 1, foot: 0, show() {}, draw() {}, free() {}, light() {}, pose(thing: number, k: number, pose: Pose) { if (thing === seat.thing && k === seat.limbs.get("slide")) { const at = placed(pose, [0, 0, 0]); far = Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]); } } } as Renderer;
    scene.show(book, t, false, () => hands, calm);
    return far;
  };
  const place = (pitch: number) => trombone().slide!.at(pitch)!;
  it("goes 58 cm in seven steps, each longer than the last", () => {
    const at = [53, 52, 51, 50, 49, 48, 47].map(place), steps = at.slice(1).map((x, i) => x - at[i]!);
    expect(at[0]).toBe(0); expect(at[6]).toBeCloseTo(58.4, 0);
    for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeGreaterThan(steps[i - 1]!);
    // G above middle C is the seventh of its series, a third of a semitone low: a little short of the second position.
    expect(place(67)).toBeGreaterThan(4); expect(place(67)).toBeLessThan(place(52));
  });
  it("is at its place when a note begins, whatever is played, and never quicker than an arm", () => {
    fc.assert(fc.property(fc.array(fc.record({ pitch: fc.integer({ min: 40, max: 70 }), long: fc.double({ min: 0.08, max: 2, noNaN: true }) }), { minLength: 1, maxLength: 12 }), (tune) => {
      let at = 0;
      const notes = tune.map(({ pitch, long }) => { const s = sound(pitch, 57, 0, at, long * 0.9); at += long; return s; }), scene = new Scene(playersFrom(notes), 2.5);
      for (const n of notes) expect(out(scene, n.at)).toBeCloseTo(place(n.pitch), 4);
      let last = out(scene, 0);
      for (let t = 0; t < Math.min(at, 6); t += 1 / 60) { const now = out(scene, t); expect(Math.abs(now - last)).toBeLessThan(45); last = now; }
    }), { numRuns: 40 });
    const slow = [{ start: 0, at: 0 }, { start: 2, at: 60 }];
    expect(slideAt(slow, 1.7)).toBe(0); expect(slideAt(slow, 1.9)).toBeGreaterThan(5); expect(slideAt(slow, 1.9)).toBeLessThan(55);
  });
  it("is taken by the hand of whoever plays, and does not travel for whoever wants less motion", () => {
    const scene = new Scene(playersFrom([sound(53, 57), sound(48, 57, 0, 1)]), 2.5);
    expect(out(scene, 0.4, new Map([["p4", 1]]))).toBeCloseTo(place(50), 4);
    expect(out(scene, 0.4, new Map([["p4", 0.5]]))).toBeCloseTo(place(50) / 2, 4);
    expect(out(scene, 0.99, undefined, true)).toBe(0); expect(out(scene, 1, undefined, true)).toBeCloseTo(place(48), 4);
  });
});

describe("brass in a band", () => {
  const seen = (scene: Scene) => scene.seats.map((s) => { const x = [...s.figure.parts.filter((p) => p.mat !== "cell").flatMap((p) => p.faces.flatMap((f) => f.pts)).map((p) => placed(s.body, inSpace(p))[0]), ...(s.figure.slide ? [0, 1].map((k) => placed(s.body, inSpace([s.figure.slide!.end[0] + k * Math.max(0, ...s.player.notes.map((n) => s.figure.slide!.at(n.pitch) ?? 0)), 0, 0]))[0]) : [])]; return { from: Math.min(...x), to: Math.max(...x), y: placed(s.place, [0, 0, 0])[1] }; });
  it("keeps the double bass clear of the cello, and everybody where they are heard, however many there are", () => {
    for (const programs of [[40, 40, 41, 42, 43], [40, 40, 41, 42, 43, 60, 56, 57, 58], [40, 40, 41, 42, 43, 71, 60, 73], [73, 72, 68, 71, 70, 60, 56, 57, 58, 47, 46, 9, 40, 40, 41, 42, 43, 65, 24, 0]]) for (const wide of [1.2, 1.44, 1.9, 3]) {
      const scene = new Scene(playersFrom(programs.map((p, v) => sound(p === 42 ? 45 : p === 58 || p === 43 ? 36 : p === 57 ? 47 : 60, p, v))), wide), all = seen(scene), [cello, bass] = ["cello", "bass"].map((kind) => all[scene.seats.findIndex((s) => s.kind === kind)]!);
      expect(Math.min(cello!.to, bass!.to) - Math.max(cello!.from, bass!.from), `${programs.length}, ${wide}`).toBeLessThan(8);
      // And in both rows together everybody sits where they are heard.
      const small = scene.seats.filter((s) => !s.instrument.large && s.kind !== "tuba" && s.player.seat !== 0).sort((a, b) => a.place[3]! - b.place[3]!);
      small.forEach((s, i) => expect(s.player.seat).toBeGreaterThanOrEqual(small[i - 1]?.player.seat ?? -1));
    }
  });
  it.each([[[56, 56]], [[57, 57]], [[56, 57]], [[57, 57, 56]], [[56, 57, 66, 33, 128]], [[56, 56, 57, 58]], [[58, 58]], [[60, 60]], [[60, 60, 56, 57, 58]], [[56, 57, 58, 0, 128]]] as const)("%s: two in one row do not run into each other", (programs) => {
    for (const wide of [0.8, 1.6, 2.6, 4]) {
      const all = seen(new Scene(playersFrom(programs.flatMap((p, v) => (p === 57 ? [47, 58] : p === 58 ? [36, 41] : [60, 65]).map((q, i) => sound(q, p, v, i)))), wide));
      for (let a = 0; a < all.length; a++) for (let b = 0; b < a; b++) if (Math.abs(all[a]!.y - all[b]!.y) < 80) expect(Math.min(all[a]!.to, all[b]!.to) - Math.max(all[a]!.from, all[b]!.from), `${programs[a]} and ${programs[b]}, ${wide}`).toBeLessThan(0.5);
    }
  });
  it.each([[[56, 60, 57, 58]], [[56, 56, 57, 58]], [[56, 56, 60, 57, 58]], [[57, 57, 57, 57]], [[73, 71, 60, 71, 42]], [[40, 41, 42, 73, 71, 60]]] as const)("%s: whoever is behind is seen past whoever is before them, on a phone too", (programs) => {
    const low: Partial<Record<number, number>> = { 57: 47, 58: 36, 42: 45 };
    for (const wide of [0.8, 1, 1.2, 1.44, 1.8, 2.6]) {
      const players = playersFrom(programs.map((p, v) => sound(low[p] ?? 62, p, v))), scene = new Scene(players, wide), camera = new Camera(scene.seats, players, 17 + 6 * (scene.rows - 1)), poses = new Map<string, Pose>();
      scene.show({ pose: (thing: number, k: number, pose: Pose) => void poses.set(`${thing} ${k}`, pose), light() {} } as unknown as Renderer, 0.5); camera.aspect = wide;
      // Every place of the picture, a hundredth of its height across, that somebody's instrument is drawn in.
      const shot = shotOf(camera.view(0, false)), who = new Map<string, Set<number>>(), CELL = 0.02;
      scene.seats.forEach((seat, i) => seat.figure.parts.forEach((part, p) => {
        if (part.mat === "cell") return;
        const thing = scene.things[seat.thing]!, pose = poses.get(`${seat.thing} ${thing.of(p)}`) ?? thing.poses[thing.of(p)]!, at = (v: Vec3) => { const [x, y] = seenAt(shot, wide, placed(pose, inSpace(v))); return [x * wide, y] as const; };
        for (const { pts } of part.faces) for (let k = 1; k + 1 < pts.length; k++) {
          const [a, b, c] = [at(pts[0]!), at(pts[k]!), at(pts[k + 1]!)], n = Math.min(80, Math.ceil(Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(a[0] - c[0], a[1] - c[1]), Math.hypot(b[0] - c[0], b[1] - c[1])) / CELL));
          for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) { const [q, r] = n ? [u / n, w / n] : [0, 0], key = [0, 1].map((d) => Math.round((a[d]! + (b[d]! - a[d]!) * q + (c[d]! - a[d]!) * r) / CELL)).join(); (who.get(key) ?? who.set(key, new Set()).get(key)!).add(i); }
        }
      }));
      expect([...who.values()].filter((s) => s.size > 1).length, `${wide}`).toBe(0);
    }
  });
});
