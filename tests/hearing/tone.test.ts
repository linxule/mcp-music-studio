// Tones made here, whose pitch, beginning and end are known because we wrote them.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { toneOf } from "../../src/hearing/index";

const rate = 44100;
/** A tone with overtones that waits, rises, falls by so many decibels a second and stops. */
function tone({ pitch, waits = 0, rises = 0.005, falls = 0, lasts = 1, overtones = 8, noise = 0 }: { pitch: number; waits?: number; rises?: number; falls?: number; lasts?: number; overtones?: number; noise?: number }) {
  const hertz = 440 * 2 ** ((pitch - 69) / 12);
  let seed = 7;
  return { rate, channels: [Float32Array.from({ length: Math.round((waits + lasts + 0.1) * rate) }, (_, i) => {
    const t = i / rate - waits;
    seed = (seed * 48271) % 2147483647;
    if (t < 0) return 0;
    const envelope = Math.min(1, t / rises) * 10 ** ((-falls * t) / 20) * Math.max(0, Math.min(1, (lasts - t) / 0.02));
    let x = 0;
    for (let h = 1; h <= overtones && h * hertz < rate / 2; h++) x += Math.sin(2 * Math.PI * h * hertz * t) / h;
    return 0.2 * envelope * ((1 - noise) * x + noise * ((seed / 2147483647) * 2 - 1));
  })] };
}

describe("one tone", () => {
  it("has the pitch it was made with, from the lowest string to a piccolo", () => {
    let extremes = 0;
    fc.assert(fc.property(fc.double({ min: 24, max: 103, noNaN: true }), fc.integer({ min: 1, max: 10 }), (pitch, overtones) => {
      if (pitch < 33 || pitch > 94) extremes++;
      expect(Math.abs(toneOf(tone({ pitch, overtones, lasts: 0.6 })).pitch! - pitch)).toBeLessThan(0.12);
    }), { numRuns: 40, seed: 1 });
    expect(extremes).toBeGreaterThan(3); // or the hard ones never came up
  });

  it("finds a short period that falls between two samples", () => {
    for (const [pitch, overtones] of [[98.23562229444391, 6], [97.2831977321413, 8], [94.4, 5]] as const) expect(Math.abs(toneOf(tone({ pitch, overtones, lasts: 0.6 })).pitch! - pitch)).toBeLessThan(0.05);
  });

  it("hears a struck bar at its tone, not where its overtones pull it", () => {
    // They fit into no period, and die away sooner than the tone: how high, how strong, how many decibels a second.
    for (const [pitch, second, third] of [[76, [2.77, 0.58, 40], [5.31, 0.25, 120]], [77, [2.76, 0.49, 40], [5.49, 0.48, 110]], [76, [2.8, 0.63, 40], [5.47, 0.32, 120]], [88, [2.76, 0.4, 40], [5.4, 0.3, 110]]] as const) {
      const hertz = 440 * 2 ** ((pitch - 69) / 12), x = Float32Array.from({ length: rate * 0.7 }, (_, i) => 0.2 * [[1, 1, 7] as const, second, third].reduce((sum, [ratio, level, falls]) => sum + level * 10 ** ((-falls * i) / rate / 20) * Math.sin((2 * Math.PI * ratio * hertz * i) / rate), 0));
      expect(Math.abs(toneOf({ rate, channels: [x] }).pitch! - pitch), `${pitch}`).toBeLessThan(0.1);
    }
  });

  it("knows how loud a sound is that is over at once, and that it is over, not cut off", () => {
    const hat = (lasts: number) => tone({ pitch: 90, lasts, noise: 0.5 }), drum = toneOf({ rate, channels: [hat(0.05).channels[0]!.slice(0, 0.05 * rate)] });
    // A tenth of the time, a tenth of the power.
    expect(Math.abs(toneOf(hat(0.8)).loudness.momentary! - drum.loudness.momentary! - 10)).toBeLessThan(1.2);
    expect(drum.faults).toEqual([]);
    expect(toneOf({ rate, channels: [hat(0.8).channels[0]!.slice(0, 0.05 * rate)] }).faults).toMatchObject([{ kind: "cut off" }]);
  });

  it("knows the pitch of a sound that is over in two fifths of a second", () => { 
    // Cut off while it sounds, as a note is that is taken out of a piece.
    for (const lasts of [0.15, 0.3, 0.42]) expect(Math.abs(toneOf({ rate, channels: [tone({ pitch: 64, lasts: 1 }).channels[0]!.slice(0, lasts * rate)] }).pitch! - 64)).toBeLessThan(0.05);
  });

  it("waits, rises, falls and lasts as it was made", () => {
    const heard = toneOf(tone({ pitch: 57, waits: 0.12, rises: 0.2, falls: 12, lasts: 2 }));
    expect(heard.waits).toBeCloseTo(0.12, 1);
    // Within 3 dB of the loudest at 0.7 of the way up.
    expect(Math.abs(heard.rises - 0.13)).toBeLessThan(0.03);
    expect(Math.abs(heard.falls! - 12)).toBeLessThan(1);
    expect(Math.abs(heard.lasts - 2)).toBeLessThan(0.05);
  });

  it("does not fall while it is held, and letting go is not falling", () => expect(Math.abs(toneOf(tone({ pitch: 60, lasts: 0.8 })).falls!)).toBeLessThan(0.5));
  it("is brighter with more overtones", () => expect(toneOf(tone({ pitch: 57, overtones: 20 })).balance.centre!).toBeGreaterThan(1.5 * toneOf(tone({ pitch: 57, overtones: 3 })).balance.centre!));
  it("has no pitch when it is noise", () => expect(toneOf(tone({ pitch: 57, noise: 1 }))).toMatchObject({ pitch: null }));
  it("says so when there is nothing", () => expect(toneOf({ rate, channels: [new Float32Array(rate)] })).toMatchObject({ pitch: null, lasts: 0, faults: [{ kind: "silence" }] }));
});
