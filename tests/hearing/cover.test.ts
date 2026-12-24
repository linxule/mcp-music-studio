// Parts turned down until nobody hears them: what is left of each, who takes it, and when that is told.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hear, listen, type Bars, type Written } from "../../src/hearing/index";
import { BOWED, dice, factor, mixed, PLUCKED, play, tune } from "./make";

const bars: Bars = { at: [0, 2, 4, 6, 8], numbers: [5, 6, 7, 8] };
const long = (pitches: readonly number[], part: string, gain = 1): Written[] => bars.at.slice(0, -1).flatMap((at, i) => pitches.map((p) => ({ at, until: at + 1.9, pitch: p + (i % 2 ? 2 : 0), part, gain })));
function heard(parts: Record<string, readonly Written[]>, softer: Record<string, (at: number) => number> = {}) {
  const sounds = Object.entries(parts).map(([name, notes]) => ({ name, audio: play(notes.map((n) => ({ ...n, level: factor(softer[name]?.(n.at) ?? 0) })), BOWED, 8.5) }));
  return hear({ mix: listen(mixed(...sounds.map((s) => s.audio))), parts: sounds.map(({ name, audio }) => ({ name, trace: listen(audio, parts[name]) })), bars });
}

describe("who covers whom", () => {
  const trio = { tune: long([76], "tune"), chords: long([64, 60], "chords"), bass: long([43], "bass") };

  it("has nothing to say about three parts as loud as each other", () => {
    const { covered, parts } = heard(trio);
    expect(covered).toEqual([]);
    for (const { share } of parts) expect(share).toBeGreaterThan(0.1);
  });

  it("leaves less of a part the softer it is, and says so in the end", () => {
    const told: boolean[] = [], left: number[] = [];
    for (let by = 0; by >= -36; by -= 4) {
      const { covered, parts } = heard(trio, { chords: () => by });
      left.push(parts[1]!.left);
      told.push(covered.length > 0);
      for (const c of covered) expect(c.part).toBe("chords");
    }
    for (let i = 1; i < left.length; i++) expect(left[i]!).toBeLessThanOrEqual(left[i - 1]!);
    expect(left.at(-1)!).toBeLessThan(left[0]! / 10);
    expect(told.indexOf(true)).toBeGreaterThan(1); // 8 dB are a matter of taste
    expect(told.indexOf(true)).toBeLessThan(7);
    expect(told.slice(told.indexOf(true))).not.toContain(false);
  });

  it("names the bars, the one who covers it, and where", () => {
    const [found, ...others] = heard({ low: long([43], "low"), lower: long([41], "lower"), high: long([88], "high") }, { lower: (at) => (at >= 2 && at < 6 ? -26 : 0) }).covered;
    expect(others).toEqual([]);
    expect(found).toMatchObject({ part: "lower", by: ["low"], bars: [6, 7] });
    expect(found!.low).toBeLessThan(200);
    expect(found!.high).toBeLessThan(2000);
    expect(found!.under).toBeGreaterThan(6);
  });

  it("blames a part's own softness when nobody is in its way", () => {
    const [found] = heard({ loud: long([40, 47], "loud"), faint: long([96], "faint") }, { faint: () => -44 }).covered;
    expect(found).toMatchObject({ part: "faint", by: [] });
  });

  it("does not call a part covered by one that plays its line, in unison or octaves away", () => {
    const line = long([40], "bass").map((n) => ({ ...n, gain: 0.05 })), other = (move: (n: Written, i: number) => number) => line.map((n, i) => ({ ...n, part: "cello", pitch: move(n, i), gain: 2.5 }));
    const covered = (cello: Written[]) => heard({ bass: line, cello }).covered.filter((c) => c.part === "bass").length;
    expect(covered(other((n) => n.pitch! + 12))).toBe(0);
    expect(covered(other((n) => n.pitch!))).toBe(0);
    // Another tune over it, or a chord that has its note too, is no doubling.
    expect(covered(other((n, i) => n.pitch! + [3, 4, 5, 7][i % 4]!))).toBeGreaterThan(0);
    expect(covered([12, 15, 19, 22].flatMap((by) => other((n) => n.pitch! + by)))).toBeGreaterThan(0);
  });

  it("knows that a phone has no deep bass", () => {
    const pure = play(long([33], "bass"), { ...BOWED, overtones: [3] }, 8.5), rich = play(long([33], "bass"), BOWED, 8.5), tune_ = play(trio.tune, BOWED, 8.5);
    const phone = (bass: typeof pure) => hear({ mix: listen(mixed(bass, tune_)), parts: [{ name: "bass", trace: listen(bass) }, { name: "tune", trace: listen(tune_) }], bars }).parts;
    expect(phone(pure)[0]!.leftOnPhone).toBeLessThan(0.02);
    expect(phone(pure)[0]!.left).toBeGreaterThan(0.3);
    expect(phone(rich)[0]!.leftOnPhone).toBeGreaterThan(0.1);
    expect(phone(pure)[1]!.leftOnPhone).toBeGreaterThan(0.5);
  });

  it("does not depend on how loud the file is, nor on the order of the parts", () => {
    fc.assert(fc.property(fc.nat(1e6), fc.integer({ min: -30, max: 0 }), (seed, by) => {
      const roll = dice(seed), notes = ["a", "b", "c"].map((part) => tune(roll, { part, count: 8 })), sounds = notes.map((n) => play(n, PLUCKED, 4.5));
      const shares = (gain: number, order: readonly number[]) => {
        const parts = order.map((i) => ({ name: "abc"[i]!, audio: { rate: 44100, channels: sounds[i]!.channels.map((x) => x.map((v) => v * gain)) } }));
        return hear({ mix: listen(mixed(...parts.map((p) => p.audio))), parts: parts.map(({ name, audio }) => ({ name, trace: listen(audio) })) }).parts.sort((a, b) => a.name.localeCompare(b.name)).map((p) => p.share);
      };
      const one = shares(1, [0, 1, 2]), other = shares(factor(by), [2, 0, 1]);
      one.forEach((s, i) => expect(Math.abs(s - other[i]!)).toBeLessThan(0.01));
    }), { numRuns: 8, seed: 3 });
  });
});
