// Sound that is broken in one place, from barely to badly, and sound that only looks like it.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hear, listen, type Audio, type FaultKind } from "../../src/hearing/index";
import { BOWED, dice, factor, mixed, PLUCKED, play, RATE, tune } from "./make";

const faults = (audio: Audio) => hear({ mix: listen(audio) }).faults;
const kinds = (audio: Audio) => faults(audio).map((f) => f.kind);
const square = (turns: number) => (turns % 1 < 0.5 ? 1 : -1);
/** Changed in place, from a moment on. */
function broken(audio: Audio, at: number, change: (x: Float32Array, from: number) => void): Audio {
  const channels = audio.channels.map((x) => x.slice());
  for (const x of channels) change(x, Math.round(at * RATE));
  return { ...audio, channels };
}
const music = (seed: number, count = 16) => { const roll = dice(seed); return mixed(play(tune(roll, { count }), PLUCKED), play(tune(roll, { count: count / 2, low: 36, high: 60, chords: 0 }), BOWED)); };

describe("a wave that is broken", () => {
  it("is not found where nothing is broken", () => {
    fc.assert(fc.property(fc.nat(1e6), (seed) => { expect(kinds(music(seed))).toEqual([]); }), { numRuns: 30, seed: 1 });
  });

  it("clicks: one sample out of place, further and further", () => {
    const found = [0.01, 0.05, 0.1, 0.3].map((size) => {
      let hits = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const at = 1 + dice(seed)() * 1.5, clicks = faults(broken(music(seed), at, (x, i) => { x[i]! += size; })).filter((f) => f.kind === "click");
        if (clicks.length === 1 && Math.abs(clicks[0]!.from - at) < 0.002) hits++;
        else expect(clicks).toEqual([]); // missed, and never put elsewhere
      }
      return hits;
    });
    expect(found[0]).toBe(0); // nobody hears that
    // Where a note has just begun, a click is taken for its beginning.
    expect(found[2]!).toBeGreaterThanOrEqual(8);
    expect(found[3]!).toBeGreaterThanOrEqual(8);
  });

  it("clicks where a voice is cut off in the middle of its wave", () => {
    let [hits, cuts] = [0, 0];
    for (let seed = 1; seed <= 12; seed++) {
      const roll = dice(seed), held = play([{ at: 0, until: 4, pitch: 45 + seed, part: "a", gain: 2 }], BOWED), other = play(tune(roll, { count: 12 }), PLUCKED), x = held.channels[0]!;
      let i = Math.round((1 + roll()) * RATE);
      while (Math.abs(x[i]!) < 0.12) i++;
      x.fill(0, i);
      cuts++;
      if (faults(mixed(held, other)).some((f) => f.kind === "click" && Math.abs(f.from - i / RATE) < 0.002)) hits++;
    }
    expect(hits, `${hits} of ${cuts}`).toBeGreaterThanOrEqual(9);
  });

  it.each<[string, () => Audio]>([
    ["a sawtooth", () => ({ rate: RATE, channels: [Float32Array.from({ length: RATE * 2 }, (_, i) => 0.3 * (((i * 55) / RATE) % 1) - 0.15)] })],
    ["a short low note of a sawtooth, with only a few jumps", () => ({ rate: RATE, channels: [Float32Array.from({ length: RATE * 2 }, (_, i) => { const t = i / RATE - 0.3; return t > 0 && t < 0.11 ? Math.min(1, t / 0.01, (0.11 - t) / 0.02) * (0.5 * ((t * 36) % 1) - 0.25) : 0; })] })],
    ["a square wave at 40 Hz", () => ({ rate: RATE, channels: [Float32Array.from({ length: RATE * 2 }, (_, i) => (((i * 40) / RATE) % 1 < 0.5 ? 0.2 : -0.2) * Math.min(1, (2 * RATE - i) / 9000))] })],
    ["drums that begin with a jump", () => play(Array.from({ length: 8 }, (_, i) => ({ at: 0.1 + i / 4, until: 0.2 + i / 4, pitch: null, part: "d", gain: 1 })), PLUCKED)],
    ["the dust of a record", () => { const roll = dice(3), x = music(4); return broken(x, 0, (y) => { for (let i = 0; i < y.length; i++) if (roll() < 25 / RATE) y[i]! += 0.1 * roll(); }); }],
    ["noise", () => { const roll = dice(5); return { rate: RATE, channels: [Float32Array.from({ length: RATE * 2 }, (_, i) => 0.2 * (roll() * 2 - 1) * Math.min(1, (2 * RATE - i) / 9000))] }; }],
    ["notes with rests between them", () => play(tune(dice(6), { count: 12 }).filter((_, i) => i % 2), PLUCKED)],
  ])("does not take %s for one", (_, make) => expect(kinds(make()).filter((k) => k === "click" || k === "hole")).toEqual([]));

  it("has a hole, from two thousandths of a second to a third of one", () => {
    let found = 0;
    for (const ms of [2, 5, 20, 100, 300]) for (let seed = 1; seed <= 6; seed++) {
      const sound = play([{ at: 0, until: 3, pitch: 40 + 5 * seed, part: "a", gain: 2 }, { at: 0, until: 3, pitch: 47 + 5 * seed, part: "a", gain: 1 }], BOWED);
      const holes = faults(broken(sound, 1.2, (x, i) => x.fill(0, i, i + (ms / 1000) * RATE))).filter((f) => f.kind === "hole");
      if (holes.length) { found++; expect(Math.abs(holes[0]!.from - 1.2)).toBeLessThan(0.002); }
    }
    expect(found).toBeGreaterThanOrEqual(22); // of 30: one that begins where the wave is at rest is smooth
  });

  it("takes silence that ends where a note begins for a rest", () => {
    const gate = (part: string) => [0.2, 0.7, 1.2].map((at) => ({ at, until: at + 0.42, pitch: 50, part, gain: 2, once: true })), hard = { ...BOWED, rises: 0.0005, release: 0.0005 };
    const sound = play(gate("a"), hard, 1.62), holes = (notes?: ReturnType<typeof gate>) => hear({ mix: listen(sound), parts: [{ name: "a", trace: listen(sound, notes) }], excerpt: true }).parts[0]!.faults.filter((f) => f.kind === "hole");
    expect(listen(sound).breaks.filter((b) => b.kind === "hole").length).toBeGreaterThan(1);
    expect(holes(gate("a"))).toEqual([]);
    expect(holes([{ ...gate("a")[0]!, until: 1.6 }]).length).toBeGreaterThan(0); // one long note: then it is broken
  });

  it("does not take a note that has died away for one that breaks off", () => {
    const after = (release: number) => play([{ at: 0.1, until: 0.8, pitch: 57, part: "a", gain: 2.5 }, { at: 0.86 + release, until: 1.6, pitch: 57, part: "a", gain: 2.5 }], { ...BOWED, rises: 0.0005, release });
    expect(kinds(after(0.3))).toEqual([]);
    expect(kinds(after(0.0005))).toContain("hole");
  });

  it("clips: not for a peak or two, but for a thousandth of a second in every second", () => {
    const told = [0, 1, 3, 6, 12].map((by) => { const x = music(7), high = x.channels[0]!.reduce((a, v) => Math.max(a, Math.abs(v)), 0); return kinds(broken(x, 0, (y) => { for (let i = 0; i < y.length; i++) y[i]! *= factor(by - 0.5) / high; })).includes("clipping"); });
    expect(told[0]).toBe(false);
    expect(told.slice(-2)).toEqual([true, true]);
    expect(told.indexOf(true)).toBe(told.length - told.filter(Boolean).length);
  });

  it("clips where its tops were cut off before it came here, even if it was turned down since", () => {
    /** So many decibels louder than full scale can hold, cut there, then turned down; and in 16 bits, as a file has it. */
    const cut = (by: number, down = 1, bits = false) => { const x = music(7), high = x.channels[0]!.reduce((a, v) => Math.max(a, Math.abs(v)), 0); return broken(x, 0, (y) => { for (let i = 0; i < y.length; i++) { const v = Math.max(-1, Math.min(1, (y[i]! * factor(by)) / high)) * down; y[i] = bits ? Math.round(v * 32767) / 32768 : v; } }); };
    for (const [down, bits] of [[1, false], [0.3, false], [1, true], [0.3, true]] as const) {
      expect([0, 3, 6, 12, 26].map((by) => kinds(cut(by, down, bits)).includes("clipping"))).toEqual([false, true, true, true, true]);
      expect(faults(cut(6, down, bits)).find((f) => f.kind === "clipping")!.decibels).toBeCloseTo(20 * Math.log10(down), 1);
    }
    // A part that is made like that is made like that.
    const x = cut(12, 0.9), trace = listen(x);
    expect(hear({ mix: trace, parts: [{ name: "a", trace }] }).faults.filter((f) => f.kind === "clipping")).toEqual([]);
  });

  it.each<[string, (t: number) => number]>([
    ["a square wave", (t) => 0.9 * square(t * 110)], ["a square wave at full scale", (t) => square(t * 220)], ["two square waves", (t) => 0.5 * square(t * 110) + 0.4 * square(t * 164.8)], ["a square wave over a bass", (t) => 0.4 * square(t * 330) + 0.5 * Math.sin(2 * Math.PI * 55 * t)],
    ["a low sine", (t) => Math.sin(2 * Math.PI * 30 * t)], ["a triangle", (t) => 2 * Math.abs(2 * ((t * 70) % 1) - 1) - 1], ["a wave in nine steps", (t) => Math.round(Math.sin(2 * Math.PI * 100 * t) * 4) / 4], ["a wave held for eight samples", (t) => Math.sin(2 * Math.PI * 100 * Math.floor((t * RATE) / 8) * (8 / RATE))],
  ])("does not take %s for one that was cut", (_, f) => {
    for (const bits of [false, true]) expect(kinds({ rate: RATE, channels: [Float32Array.from({ length: 2 * RATE }, (_, i) => { const y = f(i / RATE); return bits ? Math.round(y * 32767) / 32768 : y; })] })).not.toContain("clipping");
  });

  it("does not take what breaks in a note's stroke for a click, but what breaks as it begins", () => {
    const notes = [0.5, 1.2, 1.9].map((at) => ({ at, until: at + 0.6, pitch: 50, part: "a", gain: 2 })), sound = play(notes, BOWED);
    const clicks = (at: number, long = 1) => { const x = broken(sound, at, (y, i) => { for (let k = 0; k < long; k++) y[i + k]! += 0.2; }); return hear({ mix: listen(x), parts: [{ name: "a", trace: listen(x, notes) }] }).parts[0]!.faults.filter((f) => f.kind === "click").length; };
    expect([1.2, 1.212, 1.236, 1.26, 1.5].map((at) => clicks(at))).toEqual([1, 0, 0, 1, 1]);
    // A synthesizer's note may begin with a jump that is its own.
    expect([clicks(1.2, 4), clicks(1.5, 4)]).toEqual([0, 1]);
  });

  it("does not take a sound with flat tops of its own, played softer and louder, for one that was cut", () => {
    const x = Float32Array.from({ length: 3 * RATE }, (_, i) => Math.max(-0.6, Math.min(0.6, Math.sin((2 * Math.PI * 110 * i) / RATE))) * [1, 0.5, 0.8, 0.3, 0.9, 0.6][Math.floor((2 * i) / RATE)]!);
    expect(kinds({ rate: RATE, channels: [x] })).not.toContain("clipping");
  });

  it("clicks only where that stands out of what is around it", () => {
    const roll = dice(8), sound = { rate: RATE, channels: [Float32Array.from({ length: 2 * RATE }, (_, i) => (0.3 * Math.sin((2 * Math.PI * 110 * i) / RATE) + 0.01 * (roll() * 2 - 1)) * Math.min(1, (2 * RATE - i) / 9000))] };
    // 14 and 40 times sharper than the noise bends.
    expect([0.12, 0.34].map((size) => kinds(broken(sound, 1, (x, i) => { x[i]! += size; })).includes("click"))).toEqual([false, true]);
  });

  it("has no holes of its own when it is a loop, or a crackle", () => {
    const note = (once: boolean) => [{ at: 0.1, until: 2.9, pitch: null, part: "a", gain: 1, once }], gated = broken(play([{ at: 0, until: 3, pitch: 50, part: "a", gain: 2 }], BOWED), 1.2, (x, i) => x.fill(0, i, i + 3000));
    const holes = (once: boolean) => { const { parts, faults: all } = hear({ mix: listen(gated), parts: [{ name: "a", trace: listen(gated, note(once)) }], excerpt: true }); return [...parts[0]!.faults, ...all].filter((f) => f.kind === "hole").length; };
    expect([holes(true), holes(false)]).toEqual([2, 0]);
  });

  it("has a hole of three seconds where a note is held, and none where nobody plays", () => {
    const note = (at: number, until: number) => ({ at, until, pitch: 50, part: "a", gain: 2, once: true }), hard = { ...BOWED, rises: 0.0005, release: 0.0005 };
    const holes = (audio: Audio, notes: ReturnType<typeof note>[]) => hear({ mix: listen(audio), parts: [{ name: "a", trace: listen(audio, notes) }], excerpt: true }).faults.filter((f) => f.kind === "hole");
    expect(holes(broken(play([note(0, 6)], BOWED), 1.5, (x, i) => x.fill(0, i, i + 3 * RATE)), [note(0, 6)])).toMatchObject([{ from: expect.closeTo(1.5, 2), to: expect.closeTo(4.5, 2) }]);
    expect(holes(play([note(0, 1.5), note(4.5, 6)], hard), [note(0, 1.5), note(4.5, 6)])).toEqual([]);
  });

  it("is cut off at the end, but not when it dies away, or when it is only a stretch of something longer", () => {
    const x = play(tune(dice(9), { count: 8 }), BOWED), cut = { ...x, channels: [x.channels[0]!.slice(0, 1.4 * RATE)] };
    expect(kinds(x)).toEqual([]);
    expect(kinds(cut)).toEqual(["cut off"]);
    expect(hear({ mix: listen(cut), excerpt: true }).faults).toEqual([]);
  });

  it("stands off its middle", () => {
    const told = [0.002, 0.03, 0.2].map((by) => kinds(broken(music(3), 0, (x) => { for (let i = 0; i < x.length; i++) x[i]! += by * Math.min(1, i / 4000, (x.length - i) / 4000); })).includes("offset" satisfies FaultKind));
    expect(told).toEqual([false, true, true]);
  });

  it("is squeezed where a limiter holds down what goes into it, and by as much", () => {
    const x = play(tune(dice(2), { count: 20, chords: 0 }), BOWED);
    /** It comes in louder by so many decibels for two seconds, and goes out as it was. */
    const told = (by: number) => hear({ mix: listen(x), before: listen({ rate: RATE, channels: x.channels.map((c) => c.map((v, k) => v * (k > RATE * 2 && k < RATE * 4 ? factor(by) : 1))) }).weighed }).faults.find((f) => f.kind === "squeezed");
    expect([told(0), told(3)]).toEqual([undefined, undefined]);
    expect(Math.abs(told(10)!.decibels - 10)).toBeLessThan(2.5);
    expect(Math.abs(told(15)!.decibels - 15)).toBeLessThan(2.5);
    expect(Math.abs(told(15)!.from - 2)).toBeLessThan(1);
  });

  it("is not squeezed where two parts cancel each other", () => {
    const wave = (phase: number) => ({ rate: RATE, channels: [Float32Array.from({ length: 3 * RATE }, (_, i) => 0.9 * Math.sin((2 * Math.PI * 440 * i) / RATE + phase))] }), a = wave(-1.231), b = wave(1.231), both = listen(mixed(a, b));
    expect(both.truePeak).toBeLessThan(0.65);
    expect(hear({ mix: both, before: both.weighed, parts: [{ name: "a", trace: listen(a) }, { name: "b", trace: listen(b) }], excerpt: true }).faults).toEqual([]);
  });

  it("tells where samples are no numbers, and goes on", () => {
    for (const wrong of [NaN, Infinity, -Infinity]) {
      const good = music(3), x = broken(good, 1, (y, i) => y.fill(wrong, i, i + 3)), { faults: told, loudness } = hear({ mix: listen(x) });
      expect(told).toMatchObject([{ kind: "broken", times: 3, from: expect.closeTo(1, 3) }]);
      expect(Math.abs(loudness.integrated! - hear({ mix: listen(good) }).loudness.integrated!)).toBeLessThan(0.2);
      expect(Number.isNaN(x.channels[0]![RATE])).toBe(Number.isNaN(wrong)); // what was given is not changed
    }
    // From there on nothing: then it ends there as well.
    expect(kinds(broken(music(3), 1, (y, i) => y.fill(NaN, i)))).toContain("broken");
  });

  it("is not cut off by a player who fades out, however quickly", () => {
    const end = (seconds: number) => kinds({ rate: RATE, channels: [Float32Array.from({ length: 3 * RATE }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 440 * i) / RATE) * Math.min(1, i / 441, (3 * RATE - 1 - i) / (seconds * RATE)))] });
    expect([0.0001, 0.03, 0.1, 0.3, 1].map(end)).toEqual([["cut off"], [], [], [], []]);
    // Nor by one sample at the end.
    expect(kinds(broken(play([{ at: 0.1, until: 1, pitch: 57, part: "a", gain: 2 }], BOWED, 2), 2 - 1 / RATE, (y, i) => { y[i] = 0.2; }))).toEqual([]);
  });
});

describe("width", () => {
  const image = (left: Float32Array, right: Float32Array) => hear({ mix: listen({ rate: RATE, channels: [left, right] }) }).image;
  const a = play(tune(dice(1)), PLUCKED, 4).channels[0]!, b = play(tune(dice(2)), PLUCKED, 4).channels[0]!;
  it("is none for one point, half for two strangers, all for a wave and its opposite", () => {
    expect(image(a, a)).toMatchObject({ width: expect.closeTo(0, 3), leans: expect.closeTo(0, 3), lostInMono: expect.closeTo(0, 2) });
    expect(image(a, b).width).toBeCloseTo(0.5, 1);
    expect(image(a, b).lostInMono!).toBeCloseTo(3, 0);
    const opposite = image(a, a.map((x) => -x));
    expect(opposite.width).toBeCloseTo(1, 3);
    expect(opposite.lostInMono!).toBeGreaterThan(30);
    expect(image(a, a.map((x) => x / 4)).leans).toBeCloseTo(-0.88, 1);
  });
});
