// The signals with which EBU Tech 3341 and 3342 test a meter, made here from their descriptions, and
// the curves of equal loudness of ISO 226:2003.
import { describe, expect, it } from "vitest";
import { BANDS, stepOf } from "../../src/hearing/bands";
import { hear, listen } from "../../src/hearing/index";
import { alone, excite } from "../../src/hearing/sones";

const sine = (rate: number, hertz: number, steps: [decibels: number, seconds: number][], phase = 0) => {
  const out = new Float32Array(Math.round(steps.reduce((s, [, t]) => s + t, 0) * rate));
  let at = 0;
  for (const [decibels, seconds] of steps) for (let i = 0; i < Math.round(seconds * rate) && at < out.length; i++, at++) out[at] = 10 ** (decibels / 20) * Math.sin((2 * Math.PI * hertz * at) / rate + phase);
  return out;
};
const loudness = (rate: number, x: Float32Array) => hear({ mix: listen({ channels: [x, x], rate }) }).loudness;

describe("loudness", () => {
  const rate = 44100;

  it("is the same at every rate", () => { for (const r of [22050, 48000, 96000]) expect(Math.abs(loudness(r, sine(r, 1000, [[-23, 4]])).integrated! + 23)).toBeLessThan(0.1); });

  it.each<[string, [number, number][], number]>([
    ["a steady tone", [[-23, 20]], -23],
    ["ten decibels softer", [[-33, 20]], -33],
    ["soft ends are left out", [[-36, 10], [-23, 60], [-36, 10]], -23],
    ["and near silence", [[-72, 10], [-36, 10], [-23, 60], [-36, 10], [-72, 10]], -23],
    ["louder in the middle", [[-26, 20], [-20, 20.1], [-26, 20]], -23],
  ])("%s", (_, steps, wanted) => expect(Math.abs(loudness(rate, sine(rate, 1000, steps)).integrated! - wanted)).toBeLessThan(0.1));

  it.each<[number, [number, number][]]>([
    [10, [[-20, 20], [-30, 20]]],
    [5, [[-20, 20], [-15, 20]]],
    [20, [[-40, 20], [-20, 20]]],
    [15, [[-50, 20], [-35, 20], [-20, 20], [-35, 20], [-50, 20]]],
  ])("a range of %i LU", (wanted, steps) => expect(Math.abs(loudness(rate, sine(rate, 1000, steps)).range! - wanted)).toBeLessThan(1));

  it.each([[4, 0, 0.5, -6], [4, 45, 0.5, -6], [6, 60, 0.5, -6], [8, 67.5, 0.5, -6], [4, 45, 1.41, 3]])("the peak between the samples of a tone, 1/%i of the rate and %f degrees on", (part, degrees, high, wanted) => {
    // Let in and out slowly: where a tone begins at once, the wave does stand higher.
    const x = sine(rate, rate / part, [[20 * Math.log10(high), 1]], (degrees * Math.PI) / 180).map((v, i, all) => v * Math.min(1, i / 2000, (all.length - 1 - i) / 2000));
    const peak = loudness(rate, x).truePeak!;
    expect(peak).toBeGreaterThan(wanted - 0.4);
    expect(peak).toBeLessThan(wanted + 0.2);
  });
});

it("one channel is as loud as the same on both sides", () => {
  const x = sine(48000, 300, [[-20, 3]]);
  expect(hear({ mix: listen({ channels: [x], rate: 48000 }) })).toEqual(hear({ mix: listen({ channels: [x, x], rate: 48000 }) }));
});

it("is silent about silence", () => {
  const { loudness, balance, image, faults } = hear({ mix: listen({ channels: [new Float32Array(48000)], rate: 48000 }) });
  expect([loudness.integrated, loudness.momentary, loudness.truePeak, balance.centre, image.lostInMono]).toEqual([null, null, null, null, null]);
  expect(faults.map((f) => f.kind)).toEqual(["silence"]);
});

it("loses and adds nothing when it sorts the sound into bands", () => {
  for (const rate of [44100, 48000]) for (const hertz of [30, 55, 440, 799, 801, 3000, 14000]) {
    const { left, right, both } = listen({ channels: [sine(rate, hertz, [[-20, 1]]), new Float32Array(rate)], rate }).bands, frame = 20 * BANDS;
    const power = (row: Float32Array) => row.subarray(frame, frame + BANDS).reduce((a, b) => a + b, 0);
    expect(Math.abs(10 * Math.log10(power(left)) + 23.01), `${hertz} Hz`).toBeLessThan(0.3); // a sine's power is half its height squared
    expect(power(right) + Math.abs(power(both))).toBeLessThan(1e-9);
  }
});

it("counts what is as soft as -69 LUFS, and nothing under -70", () => {
  const { loudness, faults } = hear({ mix: listen({ channels: [sine(48000, 1000, [[-65, 4]])], rate: 48000 }), excerpt: true });
  expect(loudness.integrated!).toBeCloseTo(-65, 0);
  expect(faults).toEqual([]);
  expect(hear({ mix: listen({ channels: [sine(48000, 1000, [[-71.5, 4]])], rate: 48000 }) }).loudness.integrated).toBeNull();
});

describe("an ear", () => {
  const sones = (hertz: number, decibels: number) => {
    const [powers, excited, step] = [new Float64Array(BANDS), new Float64Array(BANDS), stepOf(hertz) - 1];
    const low = Math.floor(step), high = step - low;
    if (low >= 0) powers[low] = 10 ** (decibels / 10) * (1 - high);
    powers[low + 1]! += 10 ** (decibels / 10) * high;
    excite(powers, excited);
    return 2 * excited.reduce((sum, x, b) => sum + alone(b, x), 0);
  };

  it("hears ten decibels as twice as loud", () => {
    for (const d of [50, 60, 70]) expect(sones(1000, d + 10) / sones(1000, d)).toBeCloseTo(1.9, 0);
  });

  // ISO 226:2003, table 1: hertz, exponent, transfer, threshold. As in iosr.auditory.iso226, github.com/IoSR-Surrey/MatlabToolbox.
  const TABLE = [
    [31.5, 0.48, -23, 59.5], [50, 0.432, -15.9, 44], [100, 0.367, -8.1, 26.5], [200, 0.315, -3.1, 14.4], [315, 0.288, -1.1, 8.6], [500, 0.267, 0, 4.4],
    [2000, 0.243, -1, -1.3], [3150, 0.243, 2.5, -6], [4000, 0.242, 1.2, -5.4], [6300, 0.245, -7.1, 6], [8000, 0.254, -11.2, 12.6],
  ] as const;
  /** Decibels that a tone needs to be as loud as one of `phon` at 1 kHz. */
  const equal = (phon: number, [, exponent, transfer, quiet]: (typeof TABLE)[number]) =>
    (10 / exponent) * Math.log10(0.00447 * (10 ** (0.025 * phon) - 1.15) + (0.4 * 10 ** ((quiet + transfer) / 10 - 9)) ** exponent) - transfer + 94;

  // The lowest octave is one band wide here, and a soft hum in it is taken for up to 9 dB louder than it is.
  it.each([40, 60, 80])("as loud as %i dB at 1 kHz: from 50 Hz up within 5.5 dB of the standard", (phon) => {
    for (const row of TABLE) {
      const [hertz] = row, wanted = equal(phon, row);
      let [low, high] = [0, 130];
      while (high - low > 0.1) sones(hertz, (low + high) / 2) < sones(1000, phon) ? (low = (low + high) / 2) : (high = (low + high) / 2);
      expect(Math.abs(low - wanted), `${hertz} Hz: ${low.toFixed(1)}, not ${wanted.toFixed(1)}`).toBeLessThan(hertz < 50 ? 9 : 5.5);
    }
  });
});
