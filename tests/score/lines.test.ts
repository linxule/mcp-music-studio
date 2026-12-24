import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cost, turns, type Piece } from "../../src/score/lines.js";
import { drawScore } from "../../src/score/read.js";

/** The bars on each line of the page, by the notes drawn there. */
function shape(abc: string, width: number): number[][] {
  const { score, page } = drawScore(abc, width);
  const barOf = new Map(score.voices[0]!.notes.map((n) => [n.id, n.bar]));
  return page.map((svg) => [...new Set([...svg.matchAll(/<rect class="n(\d+)"/g)].flatMap((m) => barOf.get(Number(m[1])) ?? []))]).filter((bars) => bars.length);
}
const counts = (abc: string, width: number) => shape(abc, width).map((bars) => bars.length);
const tune = (...lines: string[]) => `X:1\nM:4/4\nL:1/8\nK:G\n${lines.join("\n")}\n`;

describe("turning a line over", () => {
  const piece = fc.record({ nice: fc.integer({ min: 20, max: 300 }), tight: fc.double({ min: 0.5, max: 1, noNaN: true }), edge: fc.integer({ min: 0, max: 15 }), breaks: fc.constantFrom(0 as const, 1 as const, 2 as const) })
    .map(({ nice, tight, ...rest }): Piece => ({ nice, least: Math.max(16, nice * tight), ...rest }));

  it("is never worse than any other way to do it, and says so when there is none", () => {
    fc.assert(fc.property(fc.array(piece, { minLength: 1, maxLength: 9 }), fc.integer({ min: 100, max: 500 }), fc.integer({ min: 80, max: 500 }), (pieces, width, first) => {
      const total = (starts: number[]) => [0, ...starts].reduce((sum, from, i) => {
        const line = pieces.slice(from, starts[i] ?? pieces.length);
        return sum + cost(line.reduce((w, p) => w + p.nice, 0), line.reduce((w, p) => w + p.least, line.at(-1)!.edge), i ? width : first, line[0]!.breaks, line.slice(1).every((p) => p.breaks));
      }, 0);
      const chosen = turns(pieces, width, first);
      const others = Array.from({ length: 2 ** (pieces.length - 1) }, (_, set) => total(pieces.map((_, i) => i).filter((i) => i && set & (1 << (i - 1)))));
      if (chosen) expect(total(chosen)).toBeLessThanOrEqual(Math.min(...others) + 1e-9);
      else expect(Math.min(...others)).toBe(Infinity);
    }), { numRuns: 400 });
  });

  it("would rather have two loose bars together than one alone", () => {
    const bars = [170, 150, 75, 70].map((nice): Piece => ({ nice, least: nice * 0.8, edge: 0, breaks: 0 }));
    expect(turns(bars, 300)).toEqual([2]); // not [1], which leaves less room empty
  });

  it("gives a line room for the sign it takes over from the one before", () => {
    const bars = [100, 100, 100, 100].map((nice, i): Piece => ({ nice, least: 90, edge: 0, breaks: 0, ...(i === 2 ? { opens: { nice: 40, least: 30 } } : {}) }));
    expect(turns(bars, 205)).toEqual([2, 3]); // not two and two: 30 + 90 + 90 is too much
    expect(turns(bars.map(({ opens: _, ...bar }) => bar), 205)).toEqual([2]);
  });

  it("shares equal bars out evenly, on the page the engine draws", () => {
    let uneven = 0;
    fc.assert(fc.property(fc.integer({ min: 4, max: 24 }), fc.integer({ min: 300, max: 700 }), fc.constantFrom("GABc dedB|", "G2B2 d2B2|", "G4 B4|"), (n, width, bar) => {
      const lines = counts(tune(bar.repeat(n)), width);
      expect(lines.reduce((a, b) => a + b, 0)).toBe(n); // no bar is cut in two
      expect(Math.max(...lines) - Math.min(...lines), lines.join("+")).toBeLessThanOrEqual(1);
      const most = Math.max(...lines);
      if (n % most && most - (n % most) > 1) uneven++;
    }), { numRuns: 200 });
    expect(uneven).toBeGreaterThan(8); // filling each line would leave the last one short
  });

  it("keeps the author's own line ends, before a part, a key or a repeat too", () => {
    const line = "GABc dedB|".repeat(4);
    for (const between of ["", "P:B\n", "K:D\n", "M:C|\n"]) for (const open of ["", "|:"])
      for (let width = 300; width <= 700; width += 25) {
        const lines = shape(tune(line, `${between}${open}${line}`), width);
        const what = `${between}${open} at ${width}: ${lines.map((bars) => bars.length).join("+")}`;
        expect(lines.some((bars) => bars.includes(3) && bars.includes(4)), what).toBe(false);
        for (const half of [lines.filter((bars) => bars[0]! < 4), lines.filter((bars) => bars[0]! >= 4)])
          expect(new Set(half.map((bars) => bars.length)).size, what).toBe(1);
      }
  });

  it("does it for all voices at once, whatever they are called", () => {
    const six = (music: string) => music.repeat(6);
    for (const names of [["", ""], [`name="Violin"`, `name="Violoncello"`], [`name="Vln" snm="Vln"`, `name="Violoncello" snm="Vc."`]])
      for (let width = 330; width <= 700; width += 10) {
        const lines = counts(tune(`V:1 ${names[0]}`, `V:2 clef=bass ${names[1]}`, `[V:1] ${six("GABc dedB|")}`, `[V:2] ${six("G,8|")}`), width);
        expect(Math.max(...lines) - Math.min(...lines), `${names.join()} at ${width}: ${lines.join("+")}`).toBeLessThanOrEqual(1);
      }
  });

  /** What the page does not show once, or the engine could not do. */
  function wrong(abc: string, width: number): string[] {
    const { score, page } = drawScore(abc, width);
    const notes = score.voices.flatMap((v) => v.notes.map((n) => n.id));
    const drawn = page.flatMap((svg) => [...svg.matchAll(/<rect class="n(\d+)"/g)].map((m) => Number(m[1])));
    return [...notes.filter((id) => drawn.filter((d) => d === id).length !== 1).map((id) => `note at ${id}`), ...score.problems.map((p) => p.message).filter((m) => /page|drawn/.test(m))];
  }

  // The engine, when a word is wider than what is left of a line, copies the note under it: two notes on the page, or a crash.
  it("puts every note on the page once, whatever is sung under it and however narrow it is", () => {
    const word = fc.constantFrom("la", "a-", "strengths", "extraordinarylongword", "*", "_", "one~two");
    const bar = fc.constantFrom("GABc dedB", "G2B2 d2B2", "(3GAB (3cde G4", "{g}G2 A2 B2 c2", '"Am7"[GB]4 "D7#9"[Ac]4', "G2>A2 B4", "[K:D]d4 f4");
    const end = fc.constantFrom("|", "|", "|", ":|", "|:", "|1", ":|2", "||");
    const line = fc.tuple(fc.array(fc.tuple(bar, end), { minLength: 1, maxLength: 8 }), fc.array(word, { maxLength: 30 }))
      .map(([bars, words]) => `${bars.map((b) => b.join(" ")).join(" ")}\n${words.length ? `w: ${words.join(" ")}\n` : ""}`);
    fc.assert(fc.property(fc.array(line, { minLength: 1, maxLength: 3 }), fc.integer({ min: 240, max: 700 }), (lines, width) => {
      expect(wrong(tune(lines.join("").trimEnd()), width)).toEqual([]);
    }), { numRuns: 1000 });
  });

  it.each([
    ["a line takes over the number of an ending", "G2B2 d2B2 :|2\nw: la\nd4 f4 | GABc dedB |\nw: _ la extraordinarylongword extraordinarylongword\nGABc dedB |"],
    ["a grace note opens the ending", "[K:D]d4 f4 |1 {g}G2 A2 B2 c2 | GABc dedB |\nw: la extraordinarylongword la one~two extraordinarylongword\nGABc dedB |"],
    ["a long word stands before a tuplet", 'c2 c2 |1 c2 d2B2  (3GAB (3cde   "Am7"[GB]4 "D7#9"[Ac]4\nw: la a- * la _ extraordinarylongword a- a-'],
    ["a long word is the last of a repeat", "c2\nw:\nG2B2 d2B2 |: G2B2 d2B2\nw: strengths _ a- extraordinarylongword a- la _ extraordinarylongword"],
    // Left to itself the engine splits a word here, and splits it, and splits it.
    ["there is no place to turn", '[P:B]!trill!G8- |] G4 d4 & B,4 C4 | G2>A2 B4 :|2 !trill!G8- |]\nw: _ * la la strengths\nV:2 clef=bass name="Violoncello solo"\n[M:3/4]G2>A2 B4 |] [Q:1/4=90]G2>A2 B4 |1 [P:B]G8 |1 [M:3/4]z8 :|2\nw: strengths strengths extraordinarylongword one~two one~two'],
  ])("…and so where %s", (_where, song) => {
    for (let width = 220; width < 420; width += 2) expect(wrong(tune(song), width), String(width)).toEqual([]);
  });

  // A bar line with a repeat sign or an ending is divided between two lines, and the next has to hold its share.
  it("leaves nothing out where a line ends at a sign, whatever else is written there and in whichever voice", () => {
    const signs = ["|", "|:", "::", "|1", ":|", ":|2"];
    const marks = ["[Q:1/4=90]", "[P:B]", "[K:D]", "[M:C]", "!segno!", '"^slower"'];
    for (const mark of marks) for (const place of ["before", "after"]) for (const voice of [1, 2]) for (const one of signs) for (const two of ["|", one]) {
      const line = (v: number, sign: string) => {
        const [before, after] = v === voice ? (place === "before" ? [mark === "!segno!" || mark.startsWith('"') ? "" : mark, ""] : ["", mark]) : ["", ""];
        return `[V:${v}]GABc dedB${before}${sign}${after}GABc dedB|GABc dedB|`;
      };
      for (const width of [220, 270, 330, 400]) expect(wrong(tune("V:1", "V:2", line(1, one), line(2, two)), width), `${mark} ${place} the bar line in voice ${voice}, ${one} and ${two}, ${width}`).toEqual([]);
    }
  });

  it("cuts a bar only when it is wider than the page, and then between beats", () => {
    const abc = `X:1\nM:8/4\nL:1/8\nK:G\n${"GABc dedB cBAG FGAB|"}G16|\nw: ${"strength ".repeat(16)}\n`;
    const { score, page } = drawScore(abc, 345);
    const place = new Map(score.voices[0]!.notes.map((n, i) => [n.id, i]));
    const starts = page.map((svg) => Math.min(...[...svg.matchAll(/<rect class="n(\d+)"/g)].flatMap((m) => place.get(Number(m[1])) ?? []))).filter(Number.isFinite);
    expect(starts.length).toBeGreaterThan(2);
    for (const start of starts.filter((s) => s < 16)) expect(start % 4).toBe(0);
  });

  it("puts as many bars on a line as the tune asks for", () => {
    for (const each of [2, 3, 5])
      for (const width of [560, 640, 800, 900])
        expect(counts(tune(`%%barsperstaff ${each}`, "GABc dedB|".repeat(10)), width).slice(0, -1), `${each} on ${width}`)
          .toEqual(Array(Math.ceil(10 / each) - 1).fill(each));
  });
});
