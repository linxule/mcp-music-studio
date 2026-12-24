/** What is kept in a file: nowhere above -1 dBTP, also at its very end. (The limiter itself is measured by scripts/verify-keep.mjs.) */
import fc from "fast-check";
import { expect, it } from "vitest";
import { keptLow } from "../../src/sound/ceiling.js";

/** The wave between its samples, with silence before and after, by a longer filter than the one under test. */
function truePeak(x: Float32Array): number {
  let most = 0;
  for (let at = -8; at < x.length + 8; at += 1 / 8) {
    let y = 0;
    for (let i = Math.max(0, Math.ceil(at - 64)); i < Math.min(x.length, at + 64); i++) {
      const d = at - i;
      y += x[i]! * (Math.abs(d) < 1e-9 ? 1 : (Math.sin(Math.PI * d) / (Math.PI * d)) * Math.cos((Math.PI * d) / 128) ** 2);
    }
    most = Math.max(most, Math.abs(y));
  }
  return 20 * Math.log10(most);
}
const bufferOf = (x: Float32Array) => ({ numberOfChannels: 1, sampleRate: 44_100, length: x.length, getChannelData: () => x }) as unknown as AudioBuffer;

it("a tone that breaks off, at any pitch and any moment, is under -1 dBTP to its last sample; what is lower is left alone", async () => {
  let [turned, left] = [0, 0];
  await fc.assert(fc.asyncProperty(fc.integer({ min: 200, max: 14_000 }), fc.double({ min: 0, max: Math.PI, noNaN: true }), fc.double({ min: 0.3, max: 3, noNaN: true }), fc.integer({ min: 40, max: 700 }), async (hertz, phase, loud, length) => {
    const x = Float32Array.from({ length }, (_, i) => loud * Math.sin((2 * Math.PI * hertz * i) / 44_100 + phase)), was = x.slice(), before = truePeak(x);
    const { peak } = await keptLow(bufferOf(x)), after = truePeak(x);
    expect(after).toBeLessThan(-1);
    expect(20 * Math.log10(peak)).toBeLessThanOrEqual(-1 + 1e-6);
    if (before < -1.7) { left++; expect(x).toEqual(was); } else if (before > -0.8) { turned++; expect(after).toBeGreaterThan(-1.8); }
  }), { numRuns: 300 });
  expect(Math.min(turned, left)).toBeGreaterThan(15);
});
