import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkScore } from "../../src/score/check.js";
import { ZERO, add, compare, equal, toNumber } from "../../src/score/ratio.js";
import { drawScore, readScore } from "../../src/score/read.js";
import { applyEdits, type Edit } from "../../src/score/source.js";

const HEAD = "X:1\nM:4/4\nL:1/4\nK:C\n";
const heard = (body: string, voice = 0) =>
  readScore(HEAD + body).voices[voice]!.notes.filter((n) => n.pitches.length).map((n) => [n.pitches.join("+"), toNumber(n.at)]);

describe("reading any tune", () => {
  // Everything a tune body may hold, in any order. Six real tunes crashed the reader on `P:` once.
  const LINES = [
    "CDEF|GABc|", "|:C2 D2|1 E4:|2 F4||", "(3CDE F2|(5:4:5C/D/E/F/G/ A2|", "[CE]2 [ G, B, ]2|", "C4&E4|", "z4|Z2|x4|", "{ga}C2 D2-|D4|",
    "P:A", "Q:1/4=90", "M:3/4", "M:C|", "M:none", "K:Eb", "K:C clef=bass", "L:1/8", "w:la la la la", "V:1", "V:2", "[V:1]CDEF|", "[V:2]C,4|", "[K:D]f4|", "[Q:1/8=200]C4|",
    "%%MIDI program 73", "%%MIDI transpose -12", "[I:MIDI program 5]C4|", "%%score 1 2", '"Am7"A2 "^slowly"B2|', "!p!C2 !<(!D2 !<)!|", "!fermata!C4|]", "% a comment", "T:again", "r:remark", "y C4 y|", "`C`D`E`F|",
  ];
  const tune = fc.array(fc.constantFrom(...LINES), { minLength: 1, maxLength: 12 }).map((lines) => HEAD + lines.join("\n") + "\n");

  it("never throws, and leaves no gap or overlap in a voice", () => {
    fc.assert(fc.property(tune, (abc) => {
      const score = readScore(abc);
      checkScore(score);
      for (const { bars, notes, over } of score.voices) {
        const overlay = over !== null;
        for (const note of notes) {
          expect(note.span.start).toBeGreaterThanOrEqual(HEAD.length);
          expect(note.pitches.length).toBe(note.letters.length);
          if (!overlay) expect(notes[0]!.bar).toBe(0);
        }
        // A second line has the bars of the voice it is over, and need not fill them. (The engine
        // puts one in the wrong place if its voice joins late, and calls the score broken.)
        if (overlay) for (const note of score.problems.some((p) => p.severe) ? [] : notes) {
          expect(compare(bars[note.bar]!.at, note.at), abc).toBeLessThanOrEqual(0);
          if (bars[note.bar + 1]) expect(compare(note.at, bars[note.bar + 1]!.at), abc).toBeLessThan(0);
        }
        else for (const bar of bars) {
          const inside = notes.filter((n) => n.bar === bar.index);
          expect(equal(inside[0]!.at, bar.at), abc).toBe(true);
          expect(equal(inside.reduce((sum, n) => add(sum, n.dur), ZERO), bar.length), abc).toBe(true);
        }
        if (!overlay) for (let i = 1; i < notes.length; i++) expect(toNumber(notes[i]!.at), abc).toBeGreaterThanOrEqual(toNumber(add(notes[i - 1]!.at, notes[i - 1]!.dur)) - 1e-9);
      }
    }), { numRuns: 1000 });
  });

  it("points every note at the characters that wrote it", () => {
    fc.assert(fc.property(tune, (abc) => {
      for (const { notes } of readScore(abc).voices)
        for (const { span, pitches } of notes) if (pitches.length) expect(abc.slice(span.start, span.end), abc).toMatch(/^\[?\s*[-=_^A-Ga-g]/);
    }), { numRuns: 500 });
  });

  it.each([
    ["%%staves [1 {2 3}]", "1:- 2:a 3:a 4:-"], ["%%score {1 2} {3 4}", "1:a 2:a 3:b 4:b"], ["%%score [{1 2} 3]", "1:a 2:a 3:- 4:-"], ["%%score {(1 2) (3 4)}", "1:a 2:a 3:a 4:a"],
    ["%%score [1 2 3 4]", "1:- 2:- 3:- 4:-"], ["%%score (1 2) (3 4)", "1:- 2:- 3:- 4:-"], ["", "1:- 2:- 3:- 4:-"],
  ])("knows which staves are in one brace: %s", (line, expected) => {
    const { voices } = readScore(`X:1\nM:4/4\nL:1/4\n${line}\nK:C\nV:1\nc4 & e4|]\nV:2\ne4|]\nV:3\nC,4|]\nV:4\nD,4|]\n`);
    expect(voices.filter((v) => v.over === null).map((v) => `${v.id}:${"-ab"[v.brace ?? 0]}`).join(" ")).toBe(expected);
  });

  it("knows the same brace again when a later line brings in the other hand", () => {
    const { voices } = readScore("X:1\nM:4/4\nL:1/4\n%%score {1 2} {3}\nK:C\nV:1\nc4|\nV:2\ne4|\nV:3\ng4|\n%%score {1 2} {3 4}\nV:1\nc4|]\nV:2\ne4|]\nV:3\ng4|]\nV:4\nC,4|]\n");
    expect(voices.map((v) => [v.id, v.brace])).toEqual([["1", 1], ["2", 1], ["3", 2], ["4", 2]]);
  });

  it("reads one chord however it is spaced", () => {
    expect(heard("[CEG]2 [ F, A, ]2|")).toEqual([["60+64+67", 0], ["53+57", 0.5]]);
    expect(readScore(`${HEAD}"[C E]"C2 !p![C  E]2|\n`).voices[0]!.notes.map((n) => [n.id, n.chord ?? null])).toEqual([[27, "[C E]"], [33, null]]);
  });

  it.each([
    ["a space before it", "C2 D2 -|D4|"], ["a slur closed before it", "(CC/D3/)-|D4|"], ["a chord before it", "C2 [D]2 -|[D]4|"],
  ])("ties across %s", (_name, body) => {
    const score = readScore(`${HEAD}${body}\n`);
    expect(score.voices[0]!.notes.at(-2)!.tied).toEqual([true]);
    expect(score.problems).toEqual([]);
  });

  it("shrugs at an ornament letter nobody defined, and not at broken notation", () => {
    expect(readScore(`${HEAD}JC2 RD2|\n`).problems.map((p) => p.severe)).toEqual([false, false]);
    expect(readScore(`${HEAD}[CE C2|\n`).problems.some((p) => p.severe)).toBe(true);
  });

  it.each([
    ["^C8- & =C8|C8|", "61 61 & 60"], ["^C8- & x4 =C4-|C8 & C8|", "61 61 & 60 60"], ["D8 & ^C8- & =C4- C4|D8 & C8|", "62 62 & 61 61 & 60 60"], ["_E4- E4- & =E8-|E8 & E8|", "63 63 63 & 64 64"], ["[V:1]^C8-|C8|[V:2]C8|C8|", "61 61 & 60 60"],
  ])("a sharp tied over the bar line stays in its own layer: %s", (abc, pitches) => {
    const { voices } = readScore(`X:1\nM:4/4\nL:1/8\nK:C\n${abc}\n`);
    expect(voices.map((v) => v.notes.filter((n) => n.pitches.length).map((n) => n.pitches.join("+")).join(" ")).join(" & ")).toBe(pitches);
  });

  it("starts an overlay where its bar starts", () => {
    expect(heard("CDEF|GABc&C2D2|", 1)).toEqual([["60", 1], ["62", 1.5]]);
  });

  it("counts a four-bar rest as four bars", () => {
    expect(readScore(`${HEAD}C4|Z4|D4|\n`).voices[0]!.bars.map((b) => toNumber(b.at))).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

/** For every line of every voice, whether its last bar is missing. */
function* everyMissing(voices: number, lines: number): Generator<number[][]> {
  for (let all = 0; all < 2 ** (voices * lines); all++) yield Array.from({ length: voices }, (_, v) => Array.from({ length: lines }, (_, l) => (all >> (v * lines + l)) & 1));
}

/** For every line of every voice, how many bars it has: two, one, or none, where the voice is left out. */
function* everyLine(voices: number, lines: number): Generator<number[][]> {
  for (let all = 0; all < 3 ** (voices * lines); all++) yield Array.from({ length: voices }, (_, v) => Array.from({ length: lines }, (_, l) => Math.floor(all / 3 ** (v * lines + l)) % 3));
}

describe("a blank line", () => {
  const A = "[V:1]CDEF|GABc|\n", B = "[V:2]C,4|E,4|\n";
  it("between voices, lines or words ends nothing, whatever stands in it", () => {
    const whole = heard(A + B + A + B, 1);
    expect(whole).toHaveLength(4);
    for (const gap of ["\n", "  \n", "\n\n", "\n% the left hand\n", "\r\n"]) for (const body of [A + gap + B + A + B, A + B + gap + A + B, gap + A + B + A + gap + B, A + B + A + B + gap])
      expect(heard(body, 1), JSON.stringify(body)).toEqual(whole);
    expect(readScore(`${HEAD}CDEF|\n\nw: la la la la\nGABc|\n`).voices[0]!.bars).toHaveLength(2);
  });

  it("before another tune, a remark or anything else that is no music ends the tune", () => {
    const words = ["Played by ear, in the kitchen.", "Form: A | B | A, played twice.", "Chords: Am | F | C | G", "| Voice | Instrument |\n|---|---|\n| A | flute |", "**A** | *slow* |"];
    const fields = [..."ABCDFGHNOSZms"].map((field) => `${field}: written for a friend`); // those have their place above the music only
    for (const after of ["X:2\nT:Other\nM:4/4\nL:1/4\nK:C\nC4|\n", "% done\n\nX:2\nK:C\nC4|\n", ...[...words, ...fields].map((text) => `${text}\n`)]) {
      const { voices, problems } = readScore(`${HEAD}CDEF|\n\n${after}`);
      expect([voices.map((v) => v.bars.length), problems], after).toEqual([[1], []]);
    }
  });

  it("before bars with everything on them ends nothing", () => {
    for (const bars of ['"Am7"!trill!C2 +accent+D2|"^dolce, with love"E4|', "[M:4/4][r:the left hand]uC vD Tz x|{ga}F4|", "[CEG]2 (3DEF G/A/|~B2 y c'2- % again\nc'4|"])
      expect(readScore(`${HEAD}CDEF|\n\n${bars}\n`).voices[0]!.bars, bars).toHaveLength(3);
  });
});

describe("a voice left out of a system", () => {
  it("rests there, and comes back in time", () => {
    expect(heard("V:1\nCDEF|\nV:2\nC,4|\nV:1\nGABc|\nV:1\ncBAG|\nV:2\nE,4|\n", 1)).toEqual([["48", 0], ["52", 2]]);
    expect(heard("[V:1]CDEF|\n[V:2]C,4|\n[V:1]GABc|\n", 1)).toEqual([["48", 0]]);
  });

  it("is told apart from voices written one after the other", () => {
    for (const body of ["V:1\nCDEF|\nGABc|\nV:2\nC,4|\nE,4|\n", "[V:1]CDEF|\n[V:1]GABc|\n[V:2]C,4|\n[V:2]E,4|\n"]) {
      expect(heard(body, 1)).toEqual([["48", 0], ["52", 1]]);
      expect(readScore(HEAD + body).rests).toEqual([]);
    }
  });

  // Whoever writes a voice as a block forgets a bar as easily as anybody.
  it("never makes a piece longer than its longest voice, however the voices are laid out and whatever bars are missing", () => {
    let short = 0;
    for (const voices of [2, 3]) for (const lines of [2, 3]) for (const blocks of [true, false]) for (const missing of everyMissing(voices, lines)) {
      const line = (v: number, l: number) => `[V:${v + 1}]${"CDEF|".repeat(2 - (missing[v]![l] ?? 0))}\n`;
      const order = Array.from({ length: voices * lines }, (_, i) => (blocks ? [Math.floor(i / lines), i % lines] : [i % voices, Math.floor(i / voices)]) as [number, number]);
      const written = missing.map((of) => of.reduce((bars, gone) => bars - gone, 2 * lines)), score = readScore(HEAD + order.map(([v, l]) => line(v, l)).join(""));
      const ends = score.voices.map((v) => toNumber(add(v.bars.at(-1)!.at, v.bars.at(-1)!.length)));
      expect(ends, order.map(([v, l]) => line(v, l)).join("")).toEqual(written);
      expect(score.rests).toEqual([]);
      if (new Set(written).size > 1) short++;
    }
    expect(short).toBeGreaterThan(100);
  });

  it("rests as long as the others play, and every line begins where the one before it ends, also when some lack a bar", () => {
    const PLAYED = ["CDEF|", "DEFG|", "EFGA|"], FIRST = ["60", "62", "64"], MADE = 2;
    let runs = 0;
    for (const voices of [2, 3]) for (let lead = 0; lead < voices; lead++) for (const states of everyLine(voices, PLAYED.length)) {
      // One of them plays all of it: without that, nobody could say from the page who came too late.
      if (states[lead]!.some((bars) => bars < MADE)) continue;
      const body = PLAYED.map((bar, l) => states.map((of, v) => (of[l] ? `[V:${v + 1}]${bar.repeat(of[l]!)}\n` : "")).join("")).join("");
      const abc = HEAD.replace("K:", `${states.map((_, v) => `V:${v + 1}\n`).join("")}K:`) + body, score = readScore(abc);
      states.forEach((of, v) => {
        let at = 0;
        const expected = of.flatMap((bars, l) => { const from = at; at += bars || MADE; return bars ? [[FIRST[l]!, from]] : []; });
        const notes = score.voices.find((it) => it.id === String(v + 1))?.notes ?? [];
        expect(FIRST.flatMap((_, l) => { const start = PLAYED[l]!, first = notes.find((n) => n.pitches.length && abc.startsWith(start, n.id)); return first ? [[FIRST[l]!, toNumber(first.at)]] : []; }), `voice ${v + 1} of\n${body}`).toEqual(expected);
      });
      runs++;
    }
    expect(runs).toBeGreaterThan(2000);
  }, 60_000);

  it("is not invented when the bars would still not add up", () => {
    const score = readScore(`${HEAD}V:1\nCDEF|GABc|\nV:2\nC,4|\n`);
    expect(score.rests).toEqual([]);
    expect(checkScore(score).map((f) => f.kind)).toEqual(["ending"]);
  });
});

describe("editing the text before it is parsed", () => {
  it("can always find the way back", () => {
    // Planned a piece at a time, so where each character came from never comes from the code under test.
    const text = (max: number) => fc.string({ maxLength: max });
    const piece = fc.record({ keep: text(4), remove: text(3), insert: text(4), turn: fc.nat() });
    let touching = 0;
    fc.assert(fc.property(fc.array(piece, { maxLength: 6 }), text(4), (pieces, rest) => {
      const abc = pieces.map((p) => p.keep + p.remove).join("") + rest;
      const edits: (Edit & { turn: number })[] = [];
      const from: number[] = [];
      let at = 0;
      let expected = "";
      for (const { keep, remove, insert, turn } of pieces) {
        for (let i = 0; i < keep.length; i++) from.push(at + i);
        at += keep.length;
        const last = edits.at(-1);
        if (last && last.at + last.remove === at) touching++;
        // Two edits in one place are made in the order they are given.
        edits.push({ at, remove: remove.length, insert, turn: last?.at === at ? last.turn : turn });
        for (const _ of insert.split("")) from.push(at);
        at += remove.length;
        expected += keep + insert;
      }
      for (let i = 0; i <= rest.length; i++) from.push(at + i);
      const made = applyEdits(abc, edits.toSorted((a, b) => a.turn - b.turn));
      expect(made.text).toBe(expected + rest);
      expect(from.map((_, i) => made.origin(i))).toEqual(from);
    }), { numRuns: 500 });
    expect(touching).toBeGreaterThan(50); // one edit begins where another ends
  });
});

describe("ABC as people and models write it", () => {
  const L = "L:1/4\n";
  it.each([
    ["no X: line", `T:x\nM:4/4\n${L}K:C\nCDEF|\n`, 4], ["no header at all", "CDEF|GABc|\n", 8], ["only a key", "K:C\nCDEF|\n", 4],
    ["no key", `X:1\nT:x\n${L}CDEF|\n`, 4], ["a blank line in the header", `X:1\nT:x\n\n${L}K:C\nCDEF|\n`, 4], ["indented", `  X:1\n  ${L}  K:C\n  CDEF|\n`, 4],
    ["Windows line ends", `X:1\r\nL:1/4\r\nK:C\r\nCDEF|\r\nGABc|\r\n`, 8], ["in a code fence", `\`\`\`abc\nX:1\n${L}K:C\nCDEF|\n\`\`\`\n`, 4],
    ["a hard space", `X:1\n${L}K:C\nCDEF|\u00a0GABc|\n`, 8], ["curly quotes", `X:1\n${L}K:C\n“C”CDEF|\n`, 4], ["words after it", `X:1\n${L}K:C\nCDEF|\n\nThis is a tune.\n`, 4],
  ])("is read: %s", (_what, abc, notes) => {
    const score = readScore(abc);
    expect(score.voices[0]!.notes.map((n) => n.pitches[0])).toEqual([60, 62, 64, 65, 67, 69, 71, 72].slice(0, notes));
    expect(score.voices[0]!.notes.every((n) => /[A-Gc]/.test(abc[n.id]!) || abc[n.id] === "“")).toBe(true); // each still points at what wrote it
  });
});

describe("a key change in the middle of a bar", () => {
  const pitches = (body: string) => readScore(`X:1\nM:none\nL:1/4\nK:D\n${body}\n`).voices.map((v) => v.notes.map((n) => n.pitches).flat());

  // The engine went on playing the old key's accidentals under the new key.
  it("changes the notes after it, and leaves written accidentals to the end of the bar", () => {
    expect(pitches("C [K:C]C|")).toEqual([[61, 60]]);
    expect(pitches("[CEF] [K:C][CEF]|")).toEqual([[61, 64, 66, 60, 64, 65]]);
    expect(pitches("C\nK:C\nC|")).toEqual([[61, 60]]);
    expect(pitches("^E =C [K:Eb]E C|")).toEqual([[65, 60, 65, 60]]);
    expect(pitches("[V:1]C [K:C]C|[V:2]C C|")).toEqual([[61, 60], [61, 61]]);
  });
});

describe("a tuplet of many notes", () => {
  it("has each of them for as long as it is written, though the engraver rounds them one after the other", () => {
    let [crowded, nested] = [0, 0];
    // Lengths in 32nds, p of them in the time of q; and perhaps a triplet in the middle.
    const long = fc.constantFrom(1, 1, 1, 2, 3, 4, 6, 8, 12, 24), tuplet = fc.constantFrom([3, 2], [5, 4], [7, 5], [7, 4], [9, 8], [11, 8]);
    fc.assert(fc.property(fc.array(long, { minLength: 2, maxLength: 24 }), tuplet, fc.boolean(), (notes, [p, q], inner) => {
      const written = notes.flatMap((n) => (inner && n === 6 ? ["(3:2:3c3/2", "c3/2", "c3/2"] : [`c${n}/4`]).map((text) => ({ text, n: n === 6 && inner ? (6 * 2) / 3 : n })));
      if (inner && notes.includes(6)) nested++;
      if (written.length > 12) crowded++;
      const { voices: [voice] } = readScore(`X:1\nM:none\nL:1/8\nK:C\n(${p}:${q}:${written.length}${written.map((w) => w.text).join("")} C8|]\n`), found = voice!.notes;
      let at = 0;
      written.forEach(({ n }, i) => {
        expect(toNumber(found[i]!.at), `note ${i}`).toBeCloseTo(at, 9);
        expect(toNumber(found[i]!.dur), `note ${i}`).toBeCloseTo((n * q) / p / 32, 9);
        at += (n * q) / p / 32;
      });
      expect(toNumber(found.at(-1)!.at)).toBeCloseTo(at, 9);
    }), { numRuns: 400 });
    expect(Math.min(crowded, nested)).toBeGreaterThan(50);
  });

  it("is longer or shorter where a voice is stretched as a whole", () => {
    const { voices: [voice] } = readScore("X:1\nM:none\nL:1/8\nK:C\n[L:1/8=1/16]c2 (3cde f2|]\n");
    expect(voice!.notes.map((n) => +(toNumber(n.dur) * 48).toFixed(1))).toEqual([6, 2, 2, 2, 6]);
  });
});

it("a tempo after a tuplet is read, also when one stands within it; and one that two voices write is one", () => {
  const paces = (music: string) => readScore(`X:1\nM:4/4\nL:1/8\nQ:1/4=120\nK:C\n${music}\n`).tempo.map((t) => [(8 * Number(t.at.n)) / Number(t.at.d), Math.round(240 / t.secondsPerWhole)].map((x) => Math.round(1e3 * x) / 1e3));
  expect(paces("(3C4 C[Q:1/4=40]C C [Q:1/4=60]C3|]")).toEqual([[0, 120], [3.333, 40], [5, 60]]);
  expect(paces("V:1\n(3C4 [Q:1/4=40]C C [Q:1/4=60]C [Q:1/4=80]C3|]\nV:2\nE4 [Q:1/4=60]E [Q:1/4=80]E3|]")).toEqual([[0, 120], [2.667, 40], [4, 60], [5, 80]]);
  const { page } = drawScore("X:1\nM:4/4\nL:1/8\nQ:1/4=120\nK:C\nV:1\nC4 [Q:1/4=77]C4|]\nV:2\nE4 [Q:1/4=77]E4|]\n", 700);
  expect(page.join("").match(/> 77</g)).toHaveLength(1);
});
