import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { perform } from "../../src/score/perform.js";
import { add, equal, toNumber } from "../../src/score/ratio.js";
import { readScore } from "../../src/score/read.js";
import { played, playedBars, unroll } from "../../src/score/unroll.js";

const HEAD = "X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\n";
const orderOf = (body: string) => playedBars(readScore(`${HEAD}${body}\n`).voices[0]!.bars);

// A piece is planned first and written down second, so the expected order never
// comes from the code under test.
interface Plan {
  body: number;
  /** Bars and passes of each ending; none for a plain repeat or a section played once. */
  endings: { bars: number; passes: number[] }[];
  times: number;
}

const plans = fc.array(
  fc.record({
    body: fc.integer({ min: 1, max: 4 }),
    shape: fc.constantFrom("once", "repeat", "thrice", "1|2", "1,2|3", "1-2|3", "1|2|3", "1,3|2,4"),
    lengths: fc.array(fc.integer({ min: 1, max: 3 }), { minLength: 3, maxLength: 3 }),
  }),
  { minLength: 1, maxLength: 5 },
);
type Shape = "once" | "repeat" | "thrice" | "1|2" | "1,2|3" | "1-2|3" | "1|2|3" | "1,3|2,4";
const PASSES: Partial<Record<Shape, number[][]>> = {
  "1|2": [[1], [2]], "1,2|3": [[1, 2], [3]], "1-2|3": [[1, 2], [3]], "1|2|3": [[1], [2], [3]], "1,3|2,4": [[1, 3], [2, 4]],
};

function planned({ body, shape, lengths }: { body: number; shape: Shape; lengths: number[] }): Plan {
  const passes = PASSES[shape] ?? [];
  const endings = passes.map((p, i) => ({ bars: lengths[i]!, passes: p }));
  return { body, endings, times: shape === "once" ? 1 : shape === "thrice" ? 3 : shape === "repeat" ? 2 : Math.max(...passes.flat()) };
}

function expected(sections: Plan[]): number[] {
  const order: number[] = [];
  let at = 0;
  for (const { body, endings, times } of sections) {
    const starts = endings.map((_, i) => at + body + endings.slice(0, i).reduce((sum, e) => sum + e.bars, 0));
    for (let pass = 1; pass <= times; pass++) {
      for (let i = 0; i < body; i++) order.push(at + i);
      endings.forEach((e, k) => { if (e.passes.includes(pass)) for (let i = 0; i < e.bars; i++) order.push(starts[k]! + i); });
    }
    at += body + endings.reduce((sum, e) => sum + e.bars, 0);
  }
  return order;
}

/** Write the plan as ABC; `pick` chooses among the ways people spell the same bar line. */
function write(sections: Plan[], shapes: Shape[], pick: (choices: string[]) => string): string {
  let abc = "";
  sections.forEach(({ body, endings }, s) => {
    const repeats = shapes[s] !== "once";
    const colons = shapes[s] === "thrice" ? "::" : ":";
    const next = shapes[s + 1];
    const nextRepeats = next !== undefined && next !== "once";
    if (s === 0 && repeats) abc += pick(["|:", "", "[|:"]);
    const bars = (n: number) => Array(n).fill("CDEF").join(pick(["|", " | ", "|\n", "|\n|"]));
    const open = nextRepeats ? "|:" : "";
    abc += bars(body);
    if (!endings.length) {
      if (!repeats) abc += next === undefined ? pick(["|]", "|", "||"]) : nextRepeats ? pick(["|:", "||:", "|\n|:", "||\n|:"]) : pick(["|", "||"]);
      else if (nextRepeats && colons === ":") abc += pick(["::", ":|:", ":||:", ":|\n|:", ":| |:"]);
      else abc += `${colons}|${open ? `\n${open}` : ""}`;
      return;
    }
    endings.forEach((ending, k) => {
      const label = shapes[s]!.split("|")[k]!;
      const final = k === endings.length - 1;
      const glue = k === 0 ? "|" : ":|";
      abc += pick([`${glue}${label} `, `${glue} [${label} `, `${glue}\n[${label} `]) + bars(ending.bars);
      if (final) abc += pick(["||", "|]"]) + (open ? `\n${open}` : "");
    });
  });
  return abc;
}

describe("the order the music is played in", () => {
  it("is the order it was planned in, however the bar lines are spelled", () => {
    fc.assert(fc.property(plans, fc.infiniteStream(fc.nat()), (shapes, stream) => {
      const sections = shapes.map(planned);
      const choices = stream[Symbol.iterator]();
      const abc = write(sections, shapes.map((s) => s.shape), (options) => options[(choices.next().value as number) % options.length]!);
      expect(orderOf(abc), abc).toEqual(expected(sections));
    }), { numRuns: 1500 });
  });

  // Shapes from real tunes where the players we compared with disagree or fail.
  it.each([
    ["a double bar inside a first ending", "|:C4|D4|1 E4||F4:|2 G4|A4||", [0, 1, 2, 3, 0, 1, 4, 5]],
    ["endings with no repeat sign", "C4|D4|1 E4|F4|2 G4|A4||", [0, 1, 2, 3, 0, 1, 4, 5]],
    ["a second ending nothing closes, then another section", "|:C4|D4|1 E4:|2 F4|\nG4|A4|1 B4:|2 c4||", [0, 1, 2, 0, 1, 3, 4, 5, 6, 4, 5, 7]],
    ["a repeat sign on a bar of its own", "|:C4|D4| :|\n|:E4|F4:|", [0, 1, 0, 1, 2, 3, 2, 3]],
    ["a stray colon after the ending number", "|:C4|1 :D4:|2 : E4||", [0, 1, 0, 2]],
    ["a repeat sign after the last ending too", "|:C4|1 D4:|2 E4:|", [0, 1, 0, 2]],
    ["a third ending where the second should be", "|:C4|1 D4:|3 E4||", [0, 1, 0, 2]],
    ["an ending that is not one", "C4|3 D4||", [0, 1]],
    ["a first ending and no second", "|:C4|1 D4:|E4|", [0, 1, 0, 2]],
    ["an end repeat with no beginning", "C4|D4:|E4|", [0, 1, 0, 1, 2]],
    ["a pickup before the repeat", "G|:C4|D4:|", [0, 1, 2, 1, 2]],
    ["no repeats", "C4|D4||E4|]", [0, 1, 2]],
  ])("%s", (_name, abc, order) => { expect(orderOf(abc)).toEqual(order); });

  it("comes to an end, and leaves no bar unheard, for any scribble of bar lines and numbers", () => {
    const mark = fc.constantFrom("|", ":", "[", "]", "1", "2", "3", ",", "-", " ", "\n");
    const scribble = fc.array(fc.oneof(mark, fc.constantFrom("C4", "D4")), { maxLength: 60 });
    // The same marks with music between them, in the order that makes bar lines and endings of some.
    const line = fc.oneof(fc.array(mark, { minLength: 1, maxLength: 4 }), fc.tuple(fc.constantFrom("|", ":|", "||", "|:", "::"), fc.constantFrom("", "", "1", "2", "3", "1,3", "[1", " [2", "[1-2"))).map((marks) => marks.join(""));
    const bars = fc.array(fc.tuple(fc.constantFrom("C4", "D4"), line), { minLength: 2, maxLength: 12 }).map((all) => all.flat());
    const seen = { repeated: 0, "with endings": 0 };
    fc.assert(fc.property(fc.oneof(scribble, bars), (parts) => {
      const score = readScore(`${HEAD}${parts.join("")}\n`);
      const bars = score.voices[0]?.bars ?? [];
      const order = playedBars(bars);
      expect([...new Set(order)].toSorted((a, b) => a - b)).toEqual(bars.map((_, i) => i));
      played(score);
      if (order.length > bars.length) seen.repeated++;
      if (bars.filter((b) => b.ending).length > 1) seen["with endings"]++;
    }), { numRuns: 1500 });
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(200);
  });

  it("asks for no more than ninety-nine times through", () => {
    expect(orderOf(`|:C4${":".repeat(5000)}|`)).toHaveLength(99);
    expect(orderOf("|:C4|1-99999 D4:|").length).toBeLessThanOrEqual(198);
  });
});

describe("one boundary between bars", () => {
  it("closes one bar and opens the next, whatever is written there", () => {
    fc.assert(fc.property(fc.array(fc.constantFrom("|", ":|", "|:", "::", "||", "|]", " ", "\n", "C4", "D2E2", "|1 ", "[2 "), { maxLength: 40 }), (parts) => {
      for (const { bars } of readScore(`${HEAD}${parts.join("")}\n`).voices)
        for (let i = 1; i < bars.length; i++) expect(bars[i]!.open).toBe(bars[i - 1]!.close);
    }), { numRuns: 800 });
  });
});

describe("the music written out in full", () => {
  it("has every note of every passage, in time, still pointing at its notehead", () => {
    fc.assert(fc.property(plans, (shapes) => {
      const sections = shapes.map(planned);
      const score = readScore(HEAD + write(sections, shapes.map((s) => s.shape), (o) => o[0]!) + "\n");
      const heard = played(score).voices[0]!.notes;
      const written = score.voices[0]!.notes;
      expect(heard.map((n) => n.id)).toEqual(expected(sections).flatMap((bar) => written.filter((n) => n.bar === bar).map((n) => n.id)));
      for (let i = 1; i < heard.length; i++) expect(equal(heard[i]!.at, add(heard[i - 1]!.at, heard[i - 1]!.dur))).toBe(true);
    }), { numRuns: 300 });
  });

  it("goes back to the tempo written where the music goes back to", () => {
    const score = readScore(`${HEAD}|:CDEF|[Q:1/4=120]CDEF:|\n`);
    expect(perform(score).voices[0]!.notes.map((n) => n.start)).toEqual(
      [0, 1, 2, 3, 4, 4.5, 5, 5.5, 6, 7, 8, 9, 10, 10.5, 11, 11.5].map((t) => expect.closeTo(t, 6)));
  });

  it("follows the repeats in every voice, though only one has them written", () => {
    const score = readScore("X:1\nM:4/4\nL:1/4\nK:C\nV:1\n|:CDEF|1 GABc:|2 cBAG||\nV:2\nC,4|D,4|E,4|\n");
    expect(perform(score).voices[1]!.notes.map((n) => n.pitches[0])).toEqual([48, 50, 48, 52]);
  });

  it("is the score itself when nothing repeats", () => {
    const score = readScore(`${HEAD}CDEF|GABc|]\n`);
    expect(unroll(score)).toHaveLength(1);
    expect(played(score)).toBe(score);
  });
});

describe("D.C. and D.S.", () => {
  /** The bars heard, by number from 1. */
  const heard = (body: string) => played(readScore(`${HEAD}${body}\n`)).voices[0]!.notes.map((n) => n.bar + 1).join(" ");
  const lost = (body: string) => perform(readScore(`${HEAD}${body}\n`)).unplayed;

  it.each([
    ["back to the beginning, to the end", "C4|D4|E4!D.C.!|]", "1 2 3 1 2 3"],
    ["to Fine", "C4|D4!fine!|E4|F4!D.C.alfine!|]", "1 2 3 4 1 2"],
    ["to Fine, asked for or not", "C4|D4!fine!|E4!D.C.!|]", "1 2 3 1 2"],
    ["back to the segno", "C4|!segno!D4|E4!fine!|F4!D.S.!|]", "1 2 3 4 2 3"],
    ["to the coda", "C4|!segno!D4!dacoda!|E4|F4!D.S.alcoda!|!coda!G4|A4|]", "1 2 3 4 2 5 6"],
    ["to the coda, marked with two coda signs", "C4|D4!coda!|E4!D.C.alcoda!|!coda!G4|]", "1 2 3 1 2 4"],
    ["in words, as most tunes have it", '"^Segno"C4|"^Fine"D4|"^D.S. al Fine"E4|]', "1 2 3 1 2"],
    ["in a longer word", '"^Da Capo al Fine"C4|D4|]', "1 1 2"],
    ["repeats are not taken again", "|:C4|D4:|E4!fine!|F4!D.C.!|]", "1 2 1 2 3 4 1 2 3"],
    ["and the last ending is", "|:C4|1 D4:|2 E4!fine!||F4!D.C.!|]", "1 2 1 3 4 1 3"],
    ["a jump inside a repeat waits for the last time through", "|:C4|D4!D.C.!:|]", "1 2 1 2 1 2"],
    ["words that only begin like one are not", '"^Fine morning"C4|"^D.C. 1899"D4|]', "1 2"],
  ])("%s", (_what, body, bars) => expect(heard(body)).toBe(bars));

  it("are followed by every voice, whichever has them written", () => {
    const score = readScore("X:1\nM:4/4\nL:1/4\nK:C\nV:1\nC4|D4|E4|\nV:2\nC,4|D,4!fine!|E,4!D.C.!|\n");
    expect(perform(score).voices.map((v) => v.notes.map((n) => n.pitches[0]))).toEqual([[60, 62, 64, 60, 62], [48, 50, 52, 48, 50]]);
  });

  it("say so when they cannot be followed", () => {
    expect(lost("C4|D4!D.S.!|]")).toEqual(["D.S. without a segno"]);
    expect(lost("C4|D4!D.C.alfine!|]")).toEqual(["al Fine without a Fine"]);
    expect(lost("C4|D4!D.C.alcoda!|]")).toEqual(["al Coda without both coda signs"]);
    expect(lost("C4!D.C.!|D4!D.C.!|]")).toEqual(["a second D.C. or D.S."]);
    expect(lost("!segno!C4|D4!fine!|E4!D.S.!|]")).toEqual([]);
  });

  it("jump once, from the end of any section, into any mixture of repeats", () => {
    const place = fc.tuple(fc.nat(), fc.nat(), fc.constantFrom("D.C.", "D.S.", "D.C.alfine", "D.S.alfine"));
    fc.assert(fc.property(plans, place, (shapes, [where, stop, sign]) => {
      const sections = shapes.map(planned);
      const size = (list: Plan[]) => list.reduce((n, p) => n + p.body + p.endings.reduce((m, e) => m + e.bars, 0), 0);
      // The jump closes the last section. The segno, or the beginning, is the first bar of one of them.
      const from = sign.startsWith("D.C.") ? 0 : size(sections.slice(0, where % sections.length));
      const all = size(sections);
      const last: number[] = [];
      let at = 0;
      for (const p of sections) {
        for (let i = 0; i < p.body; i++) last.push(at + i);
        let ending = at + p.body;
        for (const e of p.endings) { if (e.passes.includes(p.times)) for (let i = 0; i < e.bars; i++) last.push(ending + i); ending += e.bars; }
        at = ending;
      }
      const fine = last.filter((i) => i >= from)[stop % last.filter((i) => i >= from).length]!;
      const score = readScore(HEAD + write(sections, shapes.map((s) => s.shape), (o) => o[0]!) + "\n");
      const { bars } = score.voices[0]!;
      bars[all - 1]!.marks = [sign];
      bars[fine]!.marks = [...(bars[fine]!.marks ?? []), "fine"];
      const first = score.voices[0]!.notes.find((n) => n.bar === from)!;
      if (sign.startsWith("D.S.")) first.marks.push("segno");
      expect(played(score).voices[0]!.notes.map((n) => n.bar)).toEqual([...expected(sections), ...last.filter((i) => i >= from && i <= fine)].flatMap((bar) => score.voices[0]!.notes.filter((n) => n.bar === bar).map(() => bar)));
    }), { numRuns: 500 });
  });
});

describe("ties", () => {
  const heard = (body: string) => perform(readScore(`${HEAD}${body}\n`)).voices[0]!.notes.map((n) => [n.pitches, n.start, n.written]);

  it.each([
    ["one note of a chord rings on, the new note sounds", "[CE-] [EG]", [[[60], 0, 1], [[64], 0, 2], [[67], 1, 1]]],
    ["a whole chord rings on", "[CE]-[CE]", [[[60, 64], 0, 2]]],
    ["a tie to another pitch holds nothing back", "C-D", [[[60], 0, 1], [[62], 1, 1]]],
    ["a tie into each ending", "|:C2C2-|1 C4:|2 C4||", [[[60], 0, 2], [[60], 2, 6], [[60], 8, 2], [[60], 10, 6]]],
    ["a tie over the turn, to a different note", "|:C4|D4-:|", [[[60], 0, 4], [[62], 4, 4], [[60], 8, 4], [[62], 12, 4]]],
  ])("%s", (_name, body, notes) => { expect(heard(body)).toEqual(notes); });

  it("never loses a pitch: all that is written is struck, or rings on from the note before", () => {
    const pitch = fc.constantFrom("C", "D", "E", "G", "^F");
    const chord = fc.tuple(fc.uniqueArray(pitch, { minLength: 1, maxLength: 3 }), fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }));
    fc.assert(fc.property(fc.array(chord, { minLength: 1, maxLength: 12 }), (chords) => {
      const score = readScore(`X:1\nM:none\nL:1/4\nQ:1/4=60\nK:C\n${chords.map(([ps, ties]) => `[${ps.map((p, i) => p + (ties[i] ? "-" : "")).join("")}]`).join(" ")}\n`);
      const sounding = perform(score).voices[0]!.notes;
      for (const note of score.voices[0]!.notes) {
        const middle = toNumber(note.at) * 4 + 0.5;
        const now = sounding.filter((n) => n.start < middle && middle < n.start + n.written).flatMap((n) => n.pitches);
        expect(now.toSorted()).toEqual(note.pitches.toSorted());
      }
    }), { numRuns: 500 });
  });
});
