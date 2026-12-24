/** The ABC under the staves: every place in the text is seen somewhere, and the right text stands under each bar. */
import { readFileSync, readdirSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readScore } from "../src/score/read.js";
import { cellsOf, placeOf } from "../src/sheet/cells.js";
import { moving } from "../src/sheet/timeline.js";

const FIXTURES = new URL("./fixtures/score/", import.meta.url);
const texts = (abc: string) => cellsOf(readScore(abc)).map((c) => abc.slice(c.start, c.end));

describe("what is typed for a bar", () => {
  it("is all there is between its bar lines, and nothing of its neighbours", () => {
    expect(texts('X:1\nM:4/4\nL:1/4\nK:C\n"G"!trill!CDEF|{g}G "Am"A2 B | [K:D]cdef & C4 :|\nw: la la\n%%MIDI program 3\n[M:3/4]cde|Z2|\n'))
      .toEqual(['"G"!trill!CDEF', '{g}G "Am"A2 B ', " [K:D]cdef & C4 ", "[M:3/4]cde", "Z2"]);
    expect(texts("X:1\nL:1/4\nK:C\n[V:1]CDEF|(3GAB c|[V:2]C,D,E,F,|\n[V:2] G,A,B,C|[V:1]cdef|1 GA :|2 g4\n")).toEqual(["CDEF", "(3GAB c", "C,D,E,F,", " G,A,B,C", "cdef", " GA ", " g4"]);
    expect(texts("X:1\nL:1/4\nK:C\nV:1\nCD\nEF|GA % why\nV:2\nc4")).toEqual(["CD\nEF", "GA % why", "c4"]);
    // The second line goes on longer than the first, and no bar line ends either.
    expect(texts("X:1\nL:1/4\nK:C\nCD & EF\nGA % so\n")).toEqual(["CD & EF\nGA % so"]);
  });

  it("takes words for words, and leaves to a bar line all that belongs to it", () => {
    const bars = (music: string) => texts(`X:1\nL:1/4\nK:C\n${music}\n`);
    expect(bars('C"[V:2]"D|EF|')).toEqual(['C"[V:2]"D', "EF"]);
    expect(bars("CD % as in [V:2] so\nEF|GABc|")).toEqual(["CD % as in [V:2] so\nEF", "GABc"]);
    expect(bars("CDEF| [1 GABc:| [2 c4|]")).toEqual(["CDEF", " GABc", " c4"]);
    expect(bars('CDEF|\n["last" GABc|')).toEqual(["CDEF", " GABc"]);
    expect(bars('CDEF|[CEG]4|1 [CEG]4:| [2 "1"[CE]4|')).toEqual(["CDEF", "[CEG]4", " [CEG]4", ' "1"[CE]4']);
    expect(bars("C .| D .| [|]E|")).toEqual(["C ", " D ", "E"]);
  });

  it("is nothing where another voice breaks into the bar: that stretch is shown as the plain text it is", () => {
    expect(texts("X:1\nL:1/4\nK:C\nV:1\nCD\nV:2\nC,D,E,F,|\nV:1\nEF|GABc|\n")).toEqual(["C,D,E,F,", "GABc"]);
  });

  const token = fc.constantFrom("C", "^F2", "z", "[CEG]2", "{g}A", "(3Bcd", '"Am"c', "!trill!d", "[K:D]", "[M:3/4]", "D>E", " ", "|", "|", ":|", "|1", "||", "|]", "c & G2|", "\n", "\nw: la la\n", "\n%%MIDI program 5\n", " .|", "| [1 ", '"[V:3]"', " % [V:2]\n", "\n[V:2]", "\nV:1\n", "|[V:1]", "Z2|", "\nK:G\n", " % so\n");
  const abcs = fc.array(token, { minLength: 12, maxLength: 45 }).map((parts) => `X:1\nT:Any\nM:4/4\nL:1/4\nK:C\n${parts.join("")}`);

  it("never overlaps, has every note of its bar in it, and leaves the bar lines out", () => {
    let [bars, many, without] = [0, 0, 0];
    fc.assert(fc.property(abcs, (abc) => {
      const score = readScore(abc);
      const cells = cellsOf(score);
      cells.forEach((cell, i) => {
        expect(cell.end).toBeGreaterThanOrEqual(cell.start);
        if (i) expect(cell.start, JSON.stringify(abc)).toBeGreaterThanOrEqual(cells[i - 1]!.end);
        expect(abc.slice(cell.start, cell.end).replace(/"[^"\n]*"|%.*|^ *[a-zA-Z]:.*$/gm, ""), JSON.stringify(abc)).not.toMatch(/\[V:|^[^"!%]*\|/);
      });
      for (const [v, voice] of score.voices.entries()) for (const note of voice.notes) {
        const cell = cells.find((c) => c.voice === (voice.over ?? v) && c.bar === note.bar);
        if (!cell) { without++; continue; }
        expect(note.span.start, JSON.stringify(abc)).toBeGreaterThanOrEqual(cell.start);
        expect(note.span.end, JSON.stringify(abc)).toBeLessThanOrEqual(cell.end);
      }
      bars += cells.length;
      if (new Set(cells.map((c) => c.voice)).size > 1) many++;
    }), { numRuns: 1500 });
    expect(bars).toBeGreaterThan(2500);
    expect(many).toBeGreaterThan(200);
    expect(without / bars).toBeLessThan(0.5); // `Z2`, and bars broken off for another voice
  });

  it("shows the caret wherever it is, and close to where it is", () => {
    const seen = { cell: 0, beyond: 0, line: 0 };
    fc.assert(fc.property(abcs, (abc) => {
      const cells = cellsOf(readScore(abc));
      for (let caret = 0; caret <= abc.length; caret++) {
        const place = placeOf(abc, cells, caret);
        const [from, to] = "line" in place ? [place.line.start, place.line.end] : place.beyond ? [place.beyond.start, place.beyond.end] : [place.cell.start, place.cell.end];
        expect(from, JSON.stringify({ abc, caret })).toBeLessThanOrEqual(caret);
        expect(to, JSON.stringify({ abc, caret })).toBeGreaterThanOrEqual(caret);
        if ("line" in place) expect(abc.slice(from, to)).not.toContain("\n");
        seen["line" in place ? "line" : place.beyond ? "beyond" : "cell"]++;
      }
    }), { numRuns: 500 });
    for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(500);
  });

  it("a caret at the end of a line of music stands past its last bar line, where the next bar will be", () => {
    const abc = "X:1\nL:1/4\nK:C\nCDEF|GABc|\nw: la\n";
    const place = placeOf(abc, cellsOf(readScore(abc)), abc.indexOf("\nw:"));
    expect(place).toMatchObject({ cell: { bar: 1 }, beyond: { end: abc.indexOf("\nw:") } });
    expect(placeOf(abc, cellsOf(readScore(abc)), abc.indexOf("la"))).toEqual({ line: { start: abc.indexOf("w:"), end: abc.length - 1 } });
  });

  it("has in it what is written there, before the page has been read again, and nothing changes in the others", () => {
    let many = 0;
    fc.assert(fc.property(abcs, fc.nat(), fc.nat(), fc.nat(), fc.constantFrom("", "e'", "[CE]2", ' "Am"', "c |c"), (abc, which, a, b, written) => {
      const cells = cellsOf(readScore(abc));
      if (!cells.length) return;
      const here = which % cells.length, { start, end } = cells[here]!, long = end - start + 1;
      const [from, to] = [start + Math.min(a % long, b % long), start + Math.max(a % long, b % long)];
      const now = abc.slice(0, from) + written + abc.slice(to);
      if (now === abc) return;
      const place = moving(abc, now, from + written.length);
      cells.forEach((cell, i) => {
        // Two that touch, with nothing between them, cannot be told apart by what was written there.
        if (i !== here && (cell.end === start || cell.start === end)) return;
        const text = now.slice(place(cell.start, false), place(cell.end, true));
        expect(text, JSON.stringify({ abc, now, i, here })).toBe(i === here ? abc.slice(start, from) + written + abc.slice(to, end) : abc.slice(cell.start, cell.end));
        many++;
      });
    }), { numRuns: 400 });
    expect(many).toBeGreaterThan(400);
  });

  it("knows by the caret which of two that look alike has gone", () => {
    const abc = 'X:1\nL:1/4\nK:C\n"[V:3]"C:|CC|', [cell] = cellsOf(readScore(abc)), { start, end } = cell!;
    expect(abc.slice(start, end)).toBe('"[V:3]"C');
    const from = start + 3, now = abc.slice(0, from) + abc.slice(end), place = moving(abc, now, from);
    expect(now).toContain('"[V:|CC|');
    expect(now.slice(place(start, false), place(end, true))).toBe('"[V');
  });

  it.each(readdirSync(FIXTURES).filter((f) => f.endsWith(".abc")))("holds in %s", (file) => {
    const abc = readFileSync(new URL(file, FIXTURES), "utf8");
    const score = readScore(abc);
    const cells = cellsOf(score);
    cells.forEach((cell, i) => i && expect(cell.start).toBeGreaterThanOrEqual(cells[i - 1]!.end));
    for (const [v, voice] of score.voices.entries()) for (const note of voice.notes) {
      const cell = cells.find((c) => c.voice === (voice.over ?? v) && c.bar === note.bar);
      if (cell) expect([cell.start <= note.span.start, note.span.end <= cell.end]).toEqual([true, true]);
    }
  });
});
