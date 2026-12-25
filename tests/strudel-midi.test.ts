/** A pattern as a MIDI file: read back, it must be what the pattern plays, part by part. */
import { met } from "./helpers/met";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { listensTo, toMidiFile, toSheet } from "../src/strudel/files";
import { lengthOf } from "../src/strudel/length";
import type { Tempo } from "../src/strudel/engine";
import { readMidi } from "./helpers/midi";
import { tracksOf } from "./helpers/tracks";

async function midi(code: string, to: number, tempo?: Tempo[]) {
  const { reading, tracks } = await tracksOf(code, to);
  // Said by the pattern, as `.cps()` would.
  if (tempo) Object.assign(reading.piece, { pattern: { queryArc: (begin: number, end: number) => tempo.filter(({ at }) => begin <= at && at < end).map(({ at, cps }) => ({ value: { cps }, whole: { begin: at, end: at + 1 }, hasOnset: () => true })) } });
  const { file, left } = await toMidiFile(reading, { from: 0, to, title: "t" });
  return { tracks, left, ...readMidi(file) };
}

const phrase = fc.array(fc.tuple(fc.constantFrom("c4", "e4", "g3", "bb4", "[c4,e4,g4]", "~", "[d4 f4]", "<c5 a3>"), fc.constantFrom("", "", "@2", "*3", "!2", "(3,8)")).map((x) => x.join("")), { minLength: 1, maxLength: 5 }).map((all) => all.join(" "));
const drums = fc.array(fc.constantFrom("bd", "sd", "hh*2", "[bd,oh]", "~", "cp?"), { minLength: 1, maxLength: 5 }).map((all) => all.join(" "));

describe("the MIDI file of a pattern", () => {
  it("has a track to a part, with its name, and in it every note, on time and as loud as it is", async () => {
    let [notes, hits, changes] = [0, 0, 0];
    await fc.assert(fc.asyncProperty(phrase, phrase, drums, fc.constantFrom("", ".clip(.5)", ".late(.013)", ".gain(.4)", '.velocity("1 .5")'), fc.boolean(), async (a, b, kit, more, faster) => {
      const tempo = faster ? [{ at: 0, cps: 0.5 }, { at: 1, cps: 0.8 }] : [{ at: 0, cps: 0.6 }];
      const { tracks, names, notes: found, ends } = await midi(`lead: note("${a}").s("flute")${more}\nbass: note("${b}").sub(note(12)).s("gm_electric_bass_finger")\nbeat: s("${kit}").bank("RolandTR909")`, 3, tempo);
      const seconds = (cycle: number) => (faster ? Math.min(cycle, 1) / 0.5 + Math.max(0, cycle - 1) / 0.8 : cycle / 0.6);
      const played = tracks.filter((t) => t.notes.length);
      expect(names).toEqual(["t", ...played.map((t) => t.name)]);
      played.forEach((track, i) => {
        const mine = found.filter((n) => n.track === i), wanted = new Map(track.notes.map((n) => [`${Math.round(seconds(n.from) * 200)} ${n.pitch ?? n.sound}`, n]));
        expect(mine.length).toBe(wanted.size);
        for (const n of mine) {
          const same = track.notes.find((w) => Math.abs(seconds(w.from) - n.at) < 0.002 && (w.pitch === null ? ({ bd: 36, sd: 38, hh: 42, oh: 46, cp: 39 } as Record<string, number>)[w.sound.split("_")[1]!] : w.pitch) === n.pitch);
          expect(same, `${n.pitch} at ${n.at}`).toBeDefined();
          const { gain = 0.8, velocity = 1 } = same!.controls as { gain?: number; velocity?: number };
          expect(n.velocity).toBe(Math.min(127, Math.round((96 * gain * velocity) / 0.8)));
          expect(n.program).toBe(track.name === "lead" ? 73 : track.name === "bass" ? 33 : 128);
          expect(n.to).toBeLessThanOrEqual(Math.max(seconds(same!.to), n.at) + 0.003);
        }
        track.name === "beat" ? (hits += mine.length) : (notes += mine.length);
      });
      for (const end of ends) expect(end).toBeCloseTo(seconds(3), 2);
      if (faster) changes++;
    }), { numRuns: 100 });
    met({ notes, hits });
    expect(changes).toBeGreaterThan(20);
  });

  it("two instruments in one part do not change each other's sound", async () => {
    const { notes } = await midi('both: note("c4 e4 g4").s("violin,piano")', 1);
    expect(notes.map((n) => [n.pitch, n.program]).sort()).toEqual([60, 64, 67].flatMap((p) => [[p, 0], [p, 40]]));
    expect(new Set(notes.map((n) => n.channel)).size).toBe(2);
  });

  it("a note between two keys is bent to its pitch, in a chord too: each bend has a channel", async () => {
    const heard = async (code: string) => { const { notes, left } = await midi(code, 1); return { at: notes.map((n) => Math.round(100 * (n.pitch + n.bent)) / 100).sort(), channels: new Set(notes.map((n) => n.channel)).size, left }; };
    expect(await heard('note("60 60.5 61.25").s("violin")')).toEqual({ at: [60, 60.5, 61.25], channels: 1, left: [] });
    expect(await heard('note("[60,64.5]").s("violin")')).toEqual({ at: [60, 64.5], channels: 2, left: [] });
    // Two violins a hair apart are one key.
    expect(await heard('note("60").superimpose(add(note(.05))).s("violin")')).toEqual({ at: [60], channels: 1, left: [] });
    // Nineteen steps to the octave, and a chord of it over a tune of it.
    const step = (n: number) => 60 + (12 * n) / 19;
    expect(await heard(`stack(note("[${[0, 6, 11].map(step)}]").s("violin"), note("${[3, 5, 8].map(step).join(" ")}").s("flute"))`)).toEqual({ at: [0, 3, 5, 6, 8, 11].map((n) => Math.round(100 * step(n)) / 100), channels: 4, left: [] });
    expect((await heard('freq("440 450 [300,377,451]").s("violin")')).at).toEqual([62.37, 66.33, 69, 69.39, 69.43]);
  });

  it("more bends at once than there are channels are not rounded in silence", async () => {
    const { notes, left } = await midi(`note("[${Array.from({ length: 17 }, (_, i) => 50 + i * 1.06)}]").s("violin")`, 1);
    const off = notes.filter((n) => Math.abs(n.pitch + n.bent - (50 + 1.06 * Math.round((n.pitch + n.bent - 50) / 1.06))) > 0.005).length;
    expect(new Set(notes.map((n) => n.channel)).size).toBe(15);
    expect(off).toBeGreaterThan(0);
    expect(left).toEqual([expect.stringMatching(new RegExp(`^the exact pitch of ${off} notes?, on the nearest key`))]);
  });

  it("in any tuning, each note is at its pitch and lasts as long as it does", async () => {
    let chords = 0;
    const tuned = fc.record({ steps: fc.integer({ min: 7, max: 31 }), notes: fc.array(fc.array(fc.integer({ min: 0, max: 30 }), { minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 5 }), clip: fc.constantFrom(0.5, 1, 1.7) });
    await fc.assert(fc.asyncProperty(tuned, async ({ steps, notes: chord, clip }) => {
      const at = (n: number) => 48 + (12 * n) / steps, all = chord.map((c) => [...new Set(c)]);
      const { notes, left } = await midi(`note("${all.map((c) => `[${c.map(at)}]`).join(" ")}").s("violin").clip(${clip})`, 1);
      if (left.length) return;
      // One key can only be down once in a channel: struck again, it is let go before.
      for (const [i, c] of all.entries()) for (const n of c) {
        const it = notes.find((m) => Math.abs(m.at - i / all.length / 0.5) < 0.002 && Math.abs(m.pitch + m.bent - at(n)) < 0.01);
        expect(it, `step ${n} of ${steps} in chord ${i}`).toBeDefined();
        const next = all.slice(i + 1).some((d) => d.includes(n));
        if (!next) expect(it!.to).toBeCloseTo(Math.min(1, (i + clip) / all.length) / 0.5, 2);
      }
      if (all.some((c) => c.length > 2)) chords++;
    }), { numRuns: 200 });
    expect(chords).toBeGreaterThan(50);
  });

  it("a note that no key has is not lost in silence", async () => {
    const { notes, left } = await midi('stack(note(-1).s("violin"), note(128).s("violin"), note("c4").s("violin"))', 1);
    expect([notes.map((n) => n.pitch), left]).toEqual([[60], ["2 notes above or below MIDI's keys"]]);
  });

  it("has the metre, plucked strings, and says what it has not", async () => {
    const { metre, notes, left } = await midi('setcps(90/60/3)\nstack(note("c3 e3 g3").s("cello_pizz").room(.5), s("crow"))', 1);
    expect([metre, notes.map((n) => n.program), left]).toEqual([[3, 4], [45, 45, 45], ["sounds that are neither notes nor drums (crow)", "what is done to the sound (room)"]]);
  });
});

describe("how much is kept, and of what", () => {
  it("a loop once round, and repeated on the page; what never comes round, sixteen cycles", async () => {
    const loop = await tracksOf('lead: note("<c4 d4 e4>").s("violin")', 4), never = await tracksOf('s("hh*8?")', 4);
    expect([await lengthOf(loop.reading), await lengthOf(never.reading)]).toEqual([{ cycles: 3, loops: true, whole: true }, { cycles: 16, loops: false, whole: false }]);
    expect((await toSheet(loop.reading, { from: 0, to: 3, loops: true, title: "Three" })).abc).toMatch(/T:Three\n[^]*\|:C8\|D8\|E8:\|/);
    expect((await toSheet(loop.reading, { from: 0, to: 2 })).abc).not.toContain("|:");
  });

  it("what the code silences is in neither file", async () => {
    const { reading } = await tracksOf('_drums: s("bd*4")\nlead: note("c4").s("violin")\n$: s("hh*8").hush()', 1), stretch = { from: 0, to: 1 };
    expect(readMidi((await toMidiFile(reading, stretch)).file).names).toEqual(["", "lead"]);
    expect((await toSheet(reading, stretch)).abc.match(/^V:.*/gm)).toEqual(['V:1 clef=treble name="lead"']);
  });

  it("nothing at all is an empty page and an empty file, not an error", async () => {
    const { reading } = await tracksOf('s("~")', 1), stretch = { from: 0, to: 1 };
    expect(await toSheet(reading, stretch)).toMatchObject({ left: [] });
    expect(readMidi((await toMidiFile(reading, stretch)).file).notes).toEqual([]);
  });

  it("knows what only a recording has, and does not take a word in a string for it", () => {
    expect(listensTo('onTap(({ x }) => {})\nnote("c").gain(mic("level"))')).toEqual(["taps", "the microphone"]);
    expect(listensTo('$: note("c").lpf(mouseX.range(200, 2000))')).toEqual(["the mouse"]);
    expect(listensTo('// onTap()\ns("mic(1)").lpf(fader("cutoff")).mic(1)')).toEqual([]);
  });
});
