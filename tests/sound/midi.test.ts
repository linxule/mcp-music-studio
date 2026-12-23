import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arrange, type Wishes } from "../../src/score/arrange.js";
import { readScore } from "../../src/score/read.js";
import { soundsOf } from "../../src/score/sounds.js";
import { toMidi } from "../../src/sound/midi.js";

/** Reads a MIDI file back: every note with its time in seconds. (Also checked once against Python's mido.) */
function readBack(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer);
  const word = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  expect([word(0), view.getUint32(4), view.getUint16(8)]).toEqual(["MThd", 6, 1]);
  const perQuarter = view.getUint16(12);
  const tempi: { tick: number; perTick: number }[] = [];
  const notes: { track: number; program: number; pitch: number; tick: number; velocity: number; until?: number }[] = [];
  let at = 14;
  let track = 0;
  for (; at < bytes.length; track++) {
    expect(word(at)).toBe("MTrk");
    const end = at + 8 + view.getUint32(at + 4);
    at += 8;
    let [tick, program] = [0, 0];
    const on = new Map<number, (typeof notes)[number]>();
    const number = () => { let n = 0; for (;;) { const b = bytes[at++]!; n = n * 128 + (b & 127); if (b < 128) return n; } };
    while (at < end) {
      tick += number();
      const status = bytes[at++]!;
      if (status === 0xff) {
        const kind = bytes[at++]!;
        const length = number();
        if (kind === 0x51) tempi.push({ tick, perTick: ((bytes[at]! << 16) | (bytes[at + 1]! << 8) | bytes[at + 2]!) / 1e6 / perQuarter });
        at += length;
      } else if (status >> 4 === 0xc) program = bytes[at++]!;
      else {
        const [pitch, value] = [bytes[at]!, bytes[at + 1]!];
        at += 2;
        if (status >> 4 === 9) { expect(on.has(pitch), "a key struck while it is down").toBe(false); const n = { track: track - 1, program: (status & 15) === 9 ? 128 : program, pitch, tick, velocity: value }; notes.push(n); on.set(pitch, n); }
        else if (status >> 4 === 8) { on.get(pitch)!.until = tick; on.delete(pitch); }
      }
    }
    expect(on.size, "notes left hanging").toBe(0);
    at = end;
  }
  expect(view.getUint16(10)).toBe(track);
  const seconds = (tick: number) => tempi.reduce((sum, t, i) => sum + Math.max(0, Math.min(tick, tempi[i + 1]?.tick ?? Infinity) - t.tick) * t.perTick, 0);
  return notes.map((n) => ({ ...n, at: seconds(n.tick) }));
}

describe("the MIDI file", () => {
  it("has every sound that is heard, when it is heard, with its instrument and loudness", () => {
    const wishes = fc.record({ style: fc.constantFrom("jazz", "rock", "folk", "waltz"), swing: fc.constantFrom(50, 66), countIn: fc.integer({ min: 0, max: 2 }), instrument: fc.integer({ min: 0, max: 127 }) });
    fc.assert(fc.property(wishes, fc.array(fc.constantFrom('"C"CDEF', "G,2 [ceg]2", "(3cde f2 z", "~G2 !trill!A2", "{ga}c4", "[Q:1/4=80]c4", "C-C C-C", "C/////C/////C/////C///// c3", "[CE] C [CG]2"), { minLength: 1, maxLength: 5 }), (asked, bars) => {
      const performance = arrange(readScore(`X:1\nM:4/4\nL:1/4\nQ:1/4=100\nK:G\n|:${bars.join("|")}:|\n`), asked as Wishes);
      const key = (n: { track?: number; voice?: number; program: number; pitch: number }) => `${n.track ?? n.voice} ${n.program} ${n.pitch}`;
      const theirs = readBack(toMidi(performance, "t")).sort((a, b) => key(a).localeCompare(key(b)) || a.at - b.at);
      const ours = soundsOf(performance).sort((a, b) => key(a).localeCompare(key(b)) || a.at - b.at);
      expect(theirs.map(key)).toEqual(ours.map(key));
      theirs.forEach((n, i) => {
        expect(Math.abs(n.at - (ours[i]!.at - performance.begins))).toBeLessThan(0.002);
        expect(n.velocity).toBe(Math.min(127, Math.round(ours[i]!.gain * 96)));
      });
    }), { numRuns: 150 });
  });
});
