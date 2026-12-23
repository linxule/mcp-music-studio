// =============================================================================
// Room: abcjs notes held at full level then cut by a 200 ms linear fade into
// silence (place-note.js), which the user heard as notes stopping "quite
// abruptly" with no decay. A longer release (NOTE_FADE_MS) plus a light room.
// =============================================================================

import { describe, expect, it } from "vitest";
import {
  ROOM,
  impulseResponseChannels,
  seededRandom,
} from "../src/room-reverb";

describe("impulse response", () => {
  const rate = 8000;
  const [left, right] = impulseResponseChannels(rate);

  it("lasts the room's RT60", () => {
    expect(left.length).toBe(Math.floor(rate * ROOM.seconds));
    expect(right.length).toBe(left.length);
  });

  it("decays about 60 dB from start to end", () => {
    const rms = (a: Float32Array, from: number, to: number) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += a[i] * a[i];
      return Math.sqrt(sum / (to - from));
    };
    const head = rms(left, 100, 500);
    const tail = rms(left, left.length - 400, left.length);
    const db = 20 * Math.log10(tail / head);
    expect(db).toBeLessThan(-50);
    expect(db).toBeGreaterThan(-70);
  });

  it("fades in over a few ms, so the onset can't click", () => {
    expect(Math.abs(left[0])).toBe(0);
    expect(Math.abs(right[0])).toBe(0);
  });

  it("is the same room every time, with decorrelated channels", () => {
    const [again] = impulseResponseChannels(rate);
    expect(Array.from(again.slice(0, 64))).toEqual(Array.from(left.slice(0, 64)));
    expect(Array.from(right.slice(40, 64))).not.toEqual(Array.from(left.slice(40, 64)));
    const r = seededRandom(1);
    const values = Array.from({ length: 1000 }, r);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
  });
});
