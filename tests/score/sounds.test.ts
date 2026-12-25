import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arrange, type Wishes } from "../../src/score/arrange.js";
import { STYLES, type StyleName } from "../../src/score/band.js";
import { perform } from "../../src/score/perform.js";
import { readScore } from "../../src/score/read.js";
import { soundsOf, strokesOf } from "../../src/score/sounds.js";

const tune = (body: string, head = "M:4/4\nL:1/4\nQ:1/4=60") => `X:1\n${head}\nK:C\n${body}\n`;
const play = (body: string, wishes?: Wishes, head?: string) => arrange(readScore(tune(body, head)), wishes);
const sounds = (body: string, wishes?: Wishes, head?: string) => soundsOf(play(body, wishes, head));
const pitches = (body: string) => sounds(body).map((s) => s.pitch);

describe("a note, written out as strokes", () => {
  const MARKS = ["", "!trill!", "~", "!roll!", "!turn!", "!mordent!", "!uppermordent!", "!invertedturn!", "!//!", ".", "!tenuto!", "!>!", "{d}", "{gab}", "!fermata!", "!slide!"];

  it("fills its own time and no more, in order, with nothing overlapping", () => {
    fc.assert(fc.property(fc.array(fc.tuple(fc.constantFrom(...MARKS), fc.constantFrom("E", "E/", "E//", "E2", "[EGc]", "E/8")), { minLength: 1, maxLength: 6 }), fc.integer({ min: 30, max: 240 }), (notes, bpm) => {
      const performance = perform(readScore(tune(`${notes.map(([mark, note]) => mark + note).join(" ")}|`, `M:none\nL:1/4\nQ:1/4=${bpm}`)));
      for (const note of performance.voices[0]!.notes) {
        const strokes = strokesOf(note);
        expect(strokes.length).toBeGreaterThan(0);
        expect(strokes[0]!.at).toBe(0);
        strokes.forEach((s, i) => {
          expect(s.hold).toBeGreaterThan(0);
          if (i) expect(s.at).toBeCloseTo(strokes[i - 1]!.at + strokes[i - 1]!.hold, 9);
        });
        const last = strokes.at(-1)!;
        expect(last.at).toBeLessThan(note.written);
        expect(last.at + last.hold).toBeLessThanOrEqual(Math.max(note.written, last.at + 0.03) + 1e-9);
        expect(last.step).toBe(0); // whatever decorates it, it ends on the note
      }
    }), { numRuns: 1000 });
  });

  it("rings on when it is let go, except the quick ones that lead to it", () => {
    for (const mark of MARKS) for (const note of ["E", "E/", "[EG]2"]) {
      const last = sounds(`${mark}${note} z`).filter((s, _, all) => s.at === all.at(-1)!.at);
      for (const s of last) expect(s.release).toBeGreaterThanOrEqual(0.5); // 0.2 was heard as clipped
      for (const s of sounds(`${mark}${note} z`)) if (s.at < last[0]!.at) expect(s.release).toBeLessThan(0.1);
    }
  });

  it("on a drum every shake is a roll on that drum, and none is struck beside it", () => {
    const programs = ["%%MIDI program 47", "%%MIDI program 116", "%%MIDI program 117", "%%MIDI channel 10"];
    for (const head of programs) for (const mark of ["!trill!", "!roll!", "~", "!///!"]) {
      const struck = pitches(`${head}\n${mark}D,4|`);
      expect([new Set(struck).size, struck.length > 20], `${head} ${mark}`).toEqual([1, true]);
    }
    for (const mark of ["!mordent!", "!turn!", "!uppermordent!"]) expect(pitches(`%%MIDI program 47\n${mark}D,4|`), mark).toHaveLength(1);
  });

  it("turns, trills and rolls around the note, in the key", () => {
    expect(pitches("E2 F2|")).toEqual([64, 65]);
    expect(pitches("!turn!E2|")).toEqual([65, 64, 62, 64]);
    expect(pitches("!uppermordent!E2|")).toEqual([64, 65, 64]);
    expect(pitches("!mordent!E2|")).toEqual([64, 62, 64]);
    expect(pitches("~E2|")).toEqual([64, 65, 64, 62, 64]);
    expect(new Set(pitches("!trill!E2|"))).toEqual(new Set([64, 65]));
    expect(pitches("!trill!E2|").length).toBeGreaterThan(20);
    expect(pitches("{ga}E2|")).toEqual([79, 81, 64]);
    expect(pitches("^F2 !turn!E2|")).toEqual([66, 66, 64, 62, 64]); // as this voice spells F
  });

  it("holds the last note under a fermata, and holds everybody in the middle", () => {
    const plain = play("C D|E F|]");
    const last = play("C D|E !fermata!F|]");
    expect(last.seconds).toBeCloseTo(plain.seconds + 2.2, 6);
    const both = play("V:1\nC !fermata!D|E F|]\nV:2\nC !fermata!D|C/D/ F|]");
    const starts = (v: number) => both.voices[v]!.notes.map((n) => Number(n.start.toFixed(3)));
    expect(starts(0)).toEqual([0, 1, 2.7, 3.7]);
    expect(starts(1)).toEqual([0, 1, 2.7, 3.2, 3.7]);
  });

  it("gets louder inside a note", () => {
    const [first] = sounds("!p!!<(!C4|!<)!!f!C4|");
    expect(first!.fades).toBeGreaterThan(first!.gain * 1.5);
    expect(sounds("C4|")[0]).toMatchObject({ gain: 105 / 96, fades: 105 / 96 }); // no dynamics: the accent of the bar, nothing else
  });
});

describe("what the listener asked for", () => {
  const programs = (abc: string, wishes: Wishes) => arrange(readScore(abc), wishes).voices.filter((v) => !v.band).map((v) => v.notes.map((n) => n.program));
  const two = "X:1\nM:4/4\nL:1/4\nK:C\nV:1\nCD\n%%MIDI program 40\nEF|\nV:2\nCDEF|\n";

  it("gives the instrument to parts that name none, and overrides the first part only when told to", () => {
    expect(programs(two, { instrument: 73 })).toEqual([[73, 73, 40, 40], [73, 73, 73, 73]]);
    expect(programs("X:1\nL:1/4\n%%MIDI program 10\nK:C\nCD|\n", { instrument: 73 })).toEqual([[10, 10]]);
    expect(programs("X:1\nL:1/4\n%%MIDI program 10\nK:C\nCD|\n", { instrument: 73, override: true })).toEqual([[73, 73]]);
  });

  it("has a voice play the instrument it is called after, unless the score or the listener says otherwise", () => {
    // Every way of saying it, and of not saying it, for two voices at once.
    for (const name of [null, 41] as const)
      for (const written of [null, 73] as const)
        for (const later of [null, 60] as const)
          for (const instrument of [undefined, 0, 25])
            for (const override of [false, true]) {
              const voice = (v: number) => `V:${v}${name ? ' name="Viola 1"' : ""}\n${written ? `%%MIDI program ${written}\n` : ""}CD|\n${later ? `%%MIDI program ${later}\n` : ""}EF|\n`;
              const starts = (v: number) => (v === 0 && override ? instrument ?? 0 : written ?? (name && !(v === 0 && instrument) ? name : instrument ?? 0));
              expect(programs(`X:1\nM:2/4\nL:1/4\nK:C\n${voice(1)}${voice(2)}`, { instrument, override }), JSON.stringify({ name, written, later, instrument, override }))
                .toEqual([0, 1].map((v) => [starts(v), starts(v), later ?? starts(v), later ?? starts(v)]));
            }
  });

  it("gives a player the instrument that was picked for it, and nobody else", () => {
    // Every voice, named or not, with a program of its own or not, with a change later or not.
    for (const name of ["", ' name="Viola 1"'])
      for (const written of ["", "%%MIDI program 73\n"])
        for (const wishes of [{}, { instrument: 25 }, { instrument: 25, override: true }] as Wishes[]) {
          const voice = (id: string) => `V:${id}${name}\n${written}CD & EF|\n%%MIDI program 60\nEF|\n`;
          const abc = `X:1\nM:2/4\nL:1/4\nK:C\n${voice("a")}${voice("b")}`;
          const before = programs(abc, wishes);
          for (const [id, mine] of [["a", 0], ["b", 2]] as const) {
            const after = programs(abc, { ...wishes, chosen: { [id]: 56 } });
            const is = JSON.stringify({ name, written, wishes, id });
            expect(after[mine], is).toEqual([56, 56, 60, 60]); // what the tune changes to later still happens
            expect(after[mine + 1], is).toEqual([56, 56]); // the line under & is the same player's
            expect([after[2 - mine], after[3 - mine]], is).toEqual([before[2 - mine], before[3 - mine]]);
          }
        }
    expect(programs("X:1\nL:1/4\nK:C\nV:1\n%%MIDI channel 10\nCD|\n", { chosen: { 1: 56 } })).toEqual([[128, 128]]);
    expect(programs("X:1\nL:1/4\nK:C\nV:constructor\nCD|\n", { chosen: {} })).toEqual([[0, 0]]);
  });

  it("gives a line written with & to whoever plays the line it is over", () => {
    expect(programs('X:1\nM:2/4\nL:1/4\nK:C\nV:1 name="Vc."\nC,D, & E,F,|\n', {})).toEqual([[42, 42], [42, 42]]);
    expect(programs('X:1\nM:2/4\nL:1/4\nK:C\nV:1 name="Vc."\nC,D, & E,F,|\n', { instrument: 73 })).toEqual([[73, 73], [73, 73]]);
    expect(programs("X:1\nM:2/4\nL:1/4\nK:C\nV:1\n%%MIDI program 42\nC,D, & E,F, & G,A,|\n%%MIDI program 57\nC,D, & E,F,|\nV:2\nCD|EF|\n", {}))
      .toEqual([[42, 42, 57, 57], [42, 42, 57, 57], [42, 42], [0, 0, 0, 0]]);
    const [top, under] = soundsOf(arrange(readScore("X:1\nM:2/4\nL:1/4\nK:C\nV:1\n%%MIDI transpose 12\nCD & CD|\n"), {})).filter((s) => s.at === 0);
    expect(under!.pitch).toBe(top!.pitch);
  });

  it("counts in with whole bars, the pickup inside the last", () => {
    const clicks = (abc: string, wishes: Wishes) => soundsOf(arrange(readScore(abc), wishes)).filter((s) => s.at < 0).map((s) => [Number(s.at.toFixed(3)), s.pitch]);
    expect(clicks(tune("CDEF|"), { countIn: 1 })).toEqual([[-4, 76], [-3, 77], [-2, 77], [-1, 77]]);
    expect(clicks(tune("C|DEFG|"), { countIn: 1 })).toEqual([[-3, 76], [-2, 77], [-1, 77]]);
    expect(clicks(tune("c3|", "M:6/8\nL:1/8\nQ:3/8=60"), { countIn: 1 })).toHaveLength(1);
    expect(clicks(tune("CDEF|"), { countIn: 1, style: "rock" }).some(([, pitch]) => pitch === 42)).toBe(true);
    expect(play("CDEF|", { countIn: 2 }).begins).toBe(-8);
  });

  it("swings the count-in with the band", () => {
    for (const style of [...(Object.keys(STYLES) as StyleName[]), undefined]) for (const countIn of [1, 2, 3, 4]) for (const metre of ["4/4", "3/4", "6/8", "2/4"]) {
      const p = arrange(readScore(tune('"C"C4|', `M:${metre}\nL:1/8\nQ:1/4=60`)), { ...(style ? { style } : {}), countIn, swing: 75 });
      const counted = soundsOf(p).filter((s) => s.at < 0);
      expect(counted.length).toBeGreaterThanOrEqual(countIn);
      expect(counted.every((s) => s.at >= p.begins)).toBe(true);
    }
    const hats = soundsOf(play("CDEF|", { style: "rock", countIn: 1, swing: 75 })).filter((s) => s.at < 0 && s.pitch === 42).map((s) => s.at);
    expect(hats).toEqual([-4, -3.25, -3, -2.25, -2, -1.25, -1, -0.25]);
  });

  it("changes neither what is written nor when, whatever band, count or swing at 50 is asked for", () => {
    for (const style of Object.keys(STYLES) as StyleName[]) for (const countIn of [0, 1, 2, 3]) {
      const body = 'c|:"C"C/D/EF|"G7"G~A !trill!B2:|'; // eighths, or no swing would be heard
      const tuneOnly = (w?: Wishes) => sounds(body, w).filter((s) => s.id >= 0);
      expect(tuneOnly({ style, countIn, swing: 50 })).toEqual(tuneOnly());
    }
  });
});
