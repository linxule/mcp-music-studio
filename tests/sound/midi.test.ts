import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arrange, type Wishes } from "../../src/score/arrange.js";
import { readScore } from "../../src/score/read.js";
import { soundsOf } from "../../src/score/sounds.js";
import { midiFile, noRoom, toMidi, type MidiNote } from "../../src/sound/midi.js";
import { readBack, readMidi } from "../helpers/midi.js";

describe("the MIDI file", () => {
  it("has every sound that is heard, when it is heard, with its instrument and loudness", () => {
    const wishes = fc.record({ style: fc.constantFrom("jazz", "rock", "folk", "waltz"), swing: fc.constantFrom(50, 66), countIn: fc.integer({ min: 0, max: 2 }), instrument: fc.integer({ min: 0, max: 127 }) });
    fc.assert(fc.property(wishes, fc.array(fc.constantFrom('"C"CDEF', "G,2 [ceg]2", "(3cde f2 z", "~G2 !trill!A2", "{ga}c4", "[Q:1/4=80]c4", "C-C C-C", "C/////C/////C/////C///// c3", "[CE] C [CG]2", "!ffff!C4"), { minLength: 1, maxLength: 5 }), (asked, bars) => {
      const performance = arrange(readScore(`X:1\nM:4/4\nL:1/4\nQ:1/4=100\nK:G\n|:${bars.join("|")}:|\n`), asked as Wishes);
      const key = (n: { track?: number; voice?: number; program: number; pitch: number }) => `${n.track ?? n.voice} ${n.program} ${n.pitch}`;
      const theirs = readBack(toMidi(performance, "t").file).sort((a, b) => key(a).localeCompare(key(b)) || a.at - b.at);
      const ours = soundsOf(performance).sort((a, b) => key(a).localeCompare(key(b)) || a.at - b.at);
      expect(theirs.map(key)).toEqual(ours.map(key));
      theirs.forEach((n, i) => {
        expect(Math.abs(n.at - (ours[i]!.at - performance.begins))).toBeLessThan(0.002);
        expect(n.velocity).toBe(Math.min(127, Math.round(ours[i]!.gain * 96)));
      });
    }), { numRuns: 150 });
  });

  it("is as long as the music, with the rests at its end", () => {
    const ends = (music: string) => { const performance = arrange(readScore(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\n${music}\n`), {}); return [readMidi(toMidi(performance).file).ends.at(-1)!, performance.seconds - performance.begins].map((s) => +s.toFixed(3)); };
    expect(ends("C z z z|")).toEqual([4, 4]);
    expect(ends("C [Q:1/4=120] D E F|G z z z|")).toEqual([4.5, 4.5]);
    expect(ends("G|:c e g e:|d z z z|")).toEqual([13, 13]);
  });

  it("has as many parts as there are, each with its own instrument, or says whose it could not keep", () => {
    let [turns, sharing, outside] = [0, 0, 0];
    const note = fc.record({ from: fc.integer({ min: 0, max: 16 }), lasts: fc.integer({ min: 1, max: 6 }), pitch: fc.oneof({ weight: 20, arbitrary: fc.integer({ min: 57, max: 66 }) }, { weight: 1, arbitrary: fc.constantFrom(-3, 128, 140) }) });
    const part = fc.record({ program: fc.oneof({ weight: 8, arbitrary: fc.integer({ min: 0, max: 127 }) }, { weight: 1, arbitrary: fc.constant(128) }), notes: fc.array(note, { minLength: 1, maxLength: 4 }) });
    fc.assert(fc.property(fc.array(part, { minLength: 12, maxLength: 24 }), (parts) => {
      const tracks = parts.map(({ program, notes }, i) => ({ name: `part ${i}`, notes: notes.map(({ from, lasts, pitch }): MidiNote => ({ tick: from * 100, end: (from + lasts) * 100, program, pitch, velocity: 90 })) }));
      const made = midiFile({ title: "", tempo: [{ tick: 0, secondsPerQuarter: 0.96 }], tracks }), notes = readBack(made.file);
      const beyond = tracks.flatMap((t) => t.notes).filter((n) => n.pitch < 0 || n.pitch > 127).length;
      expect([made.outside, noRoom(made).some((it) => /above or below/.test(it))]).toEqual([beyond, beyond > 0]);
      for (const [i, { name, notes: asked }] of tracks.entries()) {
        const there = notes.filter((n) => n.track === i);
        if (made.sharing.includes(name)) { expect(there.every((n) => asked.some((m) => m.pitch === n.pitch && m.tick === n.tick))).toBe(true); continue; }
        expect(new Set(there.map((n) => n.program)).size).toBeLessThanOrEqual(1);
        for (const n of asked) if (n.pitch >= 0 && n.pitch <= 127) expect(there.some((m) => m.tick === n.tick && m.pitch === n.pitch && m.program === n.program), `${name} at ${n.tick}`).toBe(true);
      }
      const melodic = tracks.filter((t) => t.notes[0]!.program !== 128 && t.notes.some((n) => n.pitch >= 0 && n.pitch <= 127));
      if (melodic.length <= 15) expect(made.sharing).toEqual([]);
      else if (!made.sharing.length) turns++;
      if (made.sharing.length) sharing++;
      if (beyond) outside++;
    }), { numRuns: 300 });
    expect([turns, sharing, outside].every((n) => n > 20), `${turns} took turns, ${sharing} shared, ${outside} went beyond`).toBe(true);
  });

  it("a second violin joins the first when there is no channel left, and nothing is lost", () => {
    const part = (program: number, pitch: number) => ({ name: `${program} ${pitch}`, notes: [{ tick: 0, end: 960, program, pitch, velocity: 90 }] });
    const made = midiFile({ title: "", tempo: [{ tick: 0, secondsPerQuarter: 0.5 }], tracks: [...Array.from({ length: 15 }, (_, i) => part(33 + i, 60)), part(40, 64)] });
    expect([noRoom(made), readBack(made.file).filter((n) => n.program === 40).map((n) => n.pitch).sort()]).toEqual([[], [60, 64]]);
  });
});
