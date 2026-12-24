// A part is written, played with one thing wrong in it, and listened to. What is wrong must be found,
// and nothing else may be blamed. Notes that cannot be told from the others are counted, not guessed at.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hear, listen, type Written } from "../../src/hearing/index";
import { judge } from "../../src/hearing/notes";
import { BOWED, dice, PLUCKED, play, RATE, tune, type Instrument, type Stroke } from "./make";

const heard = (played: readonly Stroke[], written: readonly Written[], how: Instrument = PLUCKED) => {
  const { notes } = listen(play(played, how), written);
  return { ...judge(notes!), sure: new Set(notes!.found.filter((f) => f.level !== null).map((f) => f.note.id)) };
};
const instruments = fc.constantFrom(PLUCKED, BOWED);
const RUNS = { numRuns: 40, seed: 1 };

describe("what was played against what was written", () => {
  it("finds nothing wrong with what was played as written", () => {
    let [notes, told] = [0, 0];
    fc.assert(fc.property(fc.nat(1e6), instruments, (seed, how) => {
      const written = tune(dice(seed)), { faults, sure, off } = heard(written, written, how);
      [notes, told] = [notes + written.length, told + sure.size];
      expect({ off, faults }).toEqual({ off: 0, faults: [] });
    }), RUNS);
    expect(told / notes).toBeGreaterThan(0.75);
  });

  // `least`: of a hundred that can be told, how many are found at least; the rest are missed, not mistaken.
  it.each<[string, readonly string[], (note: Stroke) => Stroke[], number]>([
    ["not there", ["missing"], () => [], 85],
    ["34 dB too soft", ["missing"], (n) => [{ ...n, level: 0.02 }], 80],
    ["100 ms late", ["late"], (n) => [{ ...n, at: n.at + 0.1, until: n.until + 0.1 }], 60],
    ["150 ms late", ["late", "missing", "doubled"], (n) => [{ ...n, at: n.at + 0.15, until: n.until + 0.15 }], 75],
  ])("finds the one that is %s", (_, names, spoil, least) => {
    let [told, found, blamed] = [0, 0, 0];
    fc.assert(fc.property(fc.nat(1e6), instruments, (seed, how) => {
      const roll = dice(seed), written = tune(roll), one = 1 + Math.floor(roll() * (written.length - 2));
      const { faults, sure } = heard(written.flatMap((n, i) => (i === one ? spoil(n) : [n])), written, how), mine = faults.find((f) => f.id === one);
      if (sure.has(one)) told++;
      if (mine && names.includes(mine.fault)) found++;
      blamed += faults.filter((f) => f.id !== one).length;
    }), RUNS);
    expect(told).toBeGreaterThan(15); // or the hard case never came up
    expect((100 * found) / told, `${found} of ${told}`).toBeGreaterThan(least);
    expect(blamed).toBe(0);
  });

  it("lets pass what an ear lets pass: 50 ms late, 15 dB softer", () => {
    fc.assert(fc.property(fc.nat(1e6), instruments, fc.boolean(), (seed, how, late) => {
      const roll = dice(seed), written = tune(roll), one = 1 + Math.floor(roll() * (written.length - 2));
      expect(heard(written.map((n, i) => (i !== one ? n : late ? { ...n, at: n.at + 0.05, until: n.until + 0.05 } : { ...n, level: 0.18 })), written, how).faults).toEqual([]);
    }), RUNS);
  });

  it("knows a part that is in the wrong key as a whole, and does not say so of every note", () => {
    fc.assert(fc.property(fc.nat(1e6), fc.integer({ min: -7, max: 7 }).filter((by) => by !== 0), (seed, by) => {
      const written = tune(dice(seed), { count: 16 });
      expect(heard(written.map((n) => ({ ...n, pitch: n.pitch! + by })), written)).toMatchObject({ off: by, faults: [] });
    }), { ...RUNS, numRuns: 25 });
  });

  it("knows an instrument that sounds an octave higher than written", () => {
    const written = tune(dice(8), { count: 16 });
    expect(heard(written.map((n) => ({ ...n, pitch: n.pitch! + 12 })), written)).toMatchObject({ off: 12, faults: [] });
    // Even if it has next to no overtones, like a vibraphone.
    const bars = { ...PLUCKED, overtones: [1, 0, 0, 0.02] };
    expect(heard(written, written, bars)).toMatchObject({ off: 0, faults: [] });
    expect(heard(written.map((n) => ({ ...n, pitch: n.pitch! + 12 })), written, bars)).toMatchObject({ off: 12, faults: [] });
  });

  it("is not misled by an octave that is as strong as the tone, as a kalimba's is", () => {
    const written = tune(dice(13), { count: 24, low: 48, high: 66, chords: 0 });
    for (const third of [0.12, 0.001]) expect(heard(written, written, { ...PLUCKED, overtones: [1, 1.2, third, 0.8, third, 0.6, third, 0.6] })).toMatchObject({ off: 0, faults: [] });
  });

  it("is not misled by an instrument whose first overtone is weak, as a double bass's is", () => {
    const written = tune(dice(9), { count: 16, low: 28, high: 50, chords: 0 });
    expect(heard(written, written, { ...PLUCKED, overtones: [0.02, 1, 0.7, 0.5, 0.4, 0.2, 0.2, 0.1] })).toMatchObject({ off: 0, faults: [] });
  });

  it("does not call a low sine out of tune, which has nothing that could tell", () => {
    const written = tune(dice(10), { count: 16, low: 28, high: 40, chords: 0 });
    expect(heard(written, written, { ...BOWED, overtones: [1] })).toMatchObject({ off: 0, faults: [] });
  });

  it("knows a single wrong note when it sounds alone", () => {
    const written: Written[] = [60, 64, 67, 72].map((pitch, i) => ({ at: 0.2 + i, until: 0.6 + i, pitch, part: "a", gain: 1, id: i }));
    for (const [by, more] of [[1, 1], [-3, -3], [12, 12]] as const) expect(heard(written.map((n, i) => (i === 2 ? { ...n, pitch: 67 + by } : n)), written).faults).toMatchObject([{ id: 2, fault: "wrong pitch", by: more }]);
  });

  it("does not name a pitch for a bell, whose overtones fit one that nobody hears", () => {
    // A kalimba's a', as it was recorded: hardly anything where the note is, and much around it.
    const written: Written[] = [64, 69, 72, 67].map((pitch, i) => ({ at: 0.2 + i, until: 0.7 + i, pitch, part: "a", gain: 1, id: i })), partials = [[1.96, 1], [1.13, 0.4], [1.27, 0.35], [0.95, 0.14], [1.74, 0.09], [5.87, 0.06]] as const;
    const played = written.flatMap((n) => (n.id === 1 ? partials.map(([ratio, level]) => ({ ...n, pitch: n.pitch! + 12 * Math.log2(ratio), level })) : [n]));
    expect(heard(played, written, { ...PLUCKED, overtones: [1] }).faults.filter((f) => f.fault === "wrong pitch" && f.by !== 12)).toEqual([]);
  });

  it("hears a note that hangs, and for how long", () => {
    const written = tune(dice(21), { count: 14, low: 50, high: 76, chords: 0.2 }), one = written[4]!;
    for (const how of [PLUCKED, BOWED]) {
      expect(heard(written, written, how).faults).toEqual([]);
      const { faults } = heard(written.map((n) => (n === one ? { ...n, until: n.until + 3 } : n)), written, { ...how, falls: 2 });
      expect(faults).toMatchObject([{ id: one.id, fault: "hangs" }]);
      expect(Math.abs(faults[0]!.by - 2600)).toBeLessThan(500); // from when it should have rung out
    }
    // Half a second is a player's own business.
    expect(heard(written.map((n) => (n === one ? { ...n, until: n.until + 0.5 } : n)), written, BOWED).faults).toEqual([]);
  });

  it("times a drum to the thousandth, and finds it missing, late and struck twice", () => {
    const written: Written[] = Array.from({ length: 16 }, (_, i) => ({ at: 0.1 + i * 0.4, until: 0.15 + i * 0.4, pitch: null, part: "drums", gain: i % 4 ? 0.5 : 1, once: true, id: i }));
    const right = heard(written, written);
    expect(right.faults).toEqual([]);
    expect(Math.abs(right.speaks!)).toBeLessThan(3);
    expect(heard(written.filter((_, i) => i !== 5), written).faults).toMatchObject([{ id: 5, fault: "missing" }]);
    expect(heard(written.map((n, i) => (i === 6 ? { ...n, at: n.at + 0.1 } : n)), written).faults).toMatchObject([{ id: 6, fault: "late" }]);
    expect(heard([...written, { ...written[8]!, at: written[8]!.at + 0.17 }], written).faults).toMatchObject([{ id: 8, fault: "doubled" }]);
  });

  it("hears a high note that is played a little sharp", () => {
    const written: Written[] = Array.from({ length: 12 }, (_, i) => ({ at: 0.1 + i * 0.5, until: 0.5 + i * 0.5, pitch: [84, 86, 88, 89, 91, 93][i % 6]!, part: "a", gain: 1, once: true, id: i }));
    for (const by of [-0.17, 0.17]) expect(heard(written.map((n) => (n.id === 3 ? { ...n, pitch: n.pitch! + by } : n)), written, BOWED).faults).toEqual([]);
  });

  it("does not say of what may wait, like a loop, that it is late", () => {
    const written = Array.from({ length: 12 }, (_, i) => ({ at: 0.1 + i * 0.4, until: 0.45 + i * 0.4, pitch: 60 + ((i * 5) % 12), part: "a", gain: 1, id: i, once: false })), late = (n: Written) => (n.id === 5 ? { ...n, at: n.at + 0.12, until: n.until + 0.12 } : n);
    expect(heard(written.map(late), written).faults).toEqual([]);
    expect(heard(written.map(late), written.map((n) => ({ ...n, once: true }))).faults).toMatchObject([{ id: 5, fault: "late" }]);
  });

  it("says nothing of the notes of a part that nobody hears", () => {
    const written: Written[] = Array.from({ length: 12 }, (_, i) => ({ at: 0.1 + i * 0.3, until: 0.2 + i * 0.3, pitch: null, part: "a", gain: 1, once: true, id: i })), played = written.filter((n) => n.id !== 5);
    const missed = (level: number) => { const trace = listen(play(played.map((n) => ({ ...n, level })), PLUCKED), written); return hear({ mix: trace, parts: [{ name: "a", trace }] }).parts[0]!.notes!.faults.length; };
    expect([missed(1), missed(0.002)]).toEqual([1, 0]);
  });

  it("calls nothing doubled that may begin again by itself", () => {
    const written: Written[] = Array.from({ length: 16 }, (_, i) => ({ at: 0.1 + i * 0.4, until: 0.15 + i * 0.4, pitch: null, part: "loop", gain: 1, id: i }));
    expect(heard([...written, { ...written[8]!, at: written[8]!.at + 0.17 }], written).faults).toEqual([]);
  });

  it("does not take the next note's stroke for a late beginning of this one", () => {
    // A bar whose third overtone is where the next note has one too, and stronger: this one is hardly there.
    const written: Written[] = Array.from({ length: 12 }, (_, i) => ({ at: 0.1 + i * 0.15, until: 0.25 + i * 0.15, pitch: i % 2 ? 79 : 64, part: "bars", gain: 1, rings: 0.1, once: true, id: i }));
    const bell = (n: Written, ratio: number, level: number): Stroke => ({ ...n, pitch: n.pitch! + 12 * Math.log2(ratio), level });
    const played = written.flatMap((n) => [{ ...n, level: n.pitch === 64 ? 0.04 : 1 }, bell(n, 2.76, 0.4), bell(n, 440 * 2 ** (-5 / 12) * 3 / (440 * 2 ** (10 / 12)), 0.5)]);
    expect(heard(played, written, { ...PLUCKED, overtones: [1] }).faults.filter((f) => f.fault === "late")).toEqual([]);
  });

  it("asks of a bent or filtered note only whether anything is there", () => {
    const written = tune(dice(11), { count: 16, chords: 0 }).map((n) => ({ ...n, bent: true })), strange = written.map((n, i) => ({ ...n, pitch: n.pitch! + (i % 3) * 4 }));
    expect(heard(strange, written)).toMatchObject({ off: 0, faults: [] });
    expect(heard(strange, written.map((n) => ({ ...n, bent: false }))).faults.length + Math.abs(heard(strange, written.map((n) => ({ ...n, bent: false }))).off)).toBeGreaterThan(0);
    // One that begins while the one before it rings out is not heard to be missing.
    const apart = written.map((n, i) => ({ ...n, at: 0.1 + 0.6 * i, until: 0.3 + 0.6 * i }));
    expect(heard(apart.filter((n) => n.id !== 6), apart).faults).toMatchObject([{ id: 6, fault: "missing" }]);
  });

  it("hears what has no stroke wherever it is in its time, and misses it where there is none of it", () => {
    const written: Written[] = Array.from({ length: 5 }, (_, i) => ({ at: 0.1 + i, until: 1 + i, pitch: null, part: "rain", gain: 1, rings: 0.05, id: i })), roll = dice(12);
    const rain = (dry: number) => written.flatMap((n) => (n.id === dry ? [] : Array.from({ length: 3 }, (_, k) => ({ ...n, at: n.at + 0.2 + 0.2 * k + 0.1 * roll(), level: 0.5 }))));
    expect(heard(rain(-1), written).faults).toEqual([]);
    expect(heard(rain(2), written).faults).toMatchObject([{ id: 2, fault: "missing" }]);
  });

  it("does not miss a drum that is played backwards", () => {
    const written: Written[] = [0.5, 0.55, 0.6, 1.5, 2.5].map((at, i, all) => ({ at, until: Math.min(at + 0.4, all[i + 1] ?? 9), pitch: null, part: "a", gain: 1, id: i })), x = new Float32Array(3.4 * RATE);
    const drum = play([{ ...written[0]!, at: 0, until: 0.1 }], PLUCKED, 0.3).channels[0]!.toReversed();
    for (const { at } of written) drum.forEach((v, i) => { x[Math.round(at * RATE) + i]! += v; });
    expect(judge(listen({ rate: RATE, channels: [x] }, written).notes!).faults).toEqual([]);
  });

  it("says nothing of single notes in a part that is silent", () => expect(heard([], tune(dice(4)))).toMatchObject({ told: 0, off: 0, faults: [] }));

  it("does not take the echo of a loud note for a soft one that is late", () => {
    const written: Written[] = Array.from({ length: 8 }, (_, i) => ({ at: 0.1 + i * 0.7, until: 0.3 + i * 0.7, pitch: i % 2 ? 64 : 67, part: "a", gain: 1, once: true, id: i }));
    for (const soft of [-8, -11, -13]) {
      const { faults } = heard([...written.map((n, i) => (i === 5 ? { ...n, level: 10 ** (soft / 20) } : n)), { ...written[5]!, at: written[5]!.at + 0.14, until: written[5]!.until + 0.14 }], written);
      expect(faults.filter((f) => f.fault === "late")).toEqual([]);
    }
  });

  it("counts slow strings as slow, and none of them as late", () => {
    const written = tune(dice(5), { count: 8, chords: 0 }).map((n, i) => ({ ...n, at: 0.1 + i, until: 0.9 + i }));
    const { speaks, faults } = heard(written, written, { ...BOWED, rises: 0.3 });
    expect(speaks!).toBeGreaterThan(80);
    expect(faults).toEqual([]);
  });
});
