import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FONT_SHA256 } from "../../src/page/glyphs.js";
import { arrange } from "../../src/score/arrange.js";
import { drawScore, readScore, receipt } from "../../src/score/read.js";
import { transposed } from "../../src/score/source.js";

const tune = (body: string, key = "C") => `X:1\nM:4/4\nL:1/8\nK:${key}\n${body}\n`;
const says = (abc: string) => drawScore(abc, 400).score.problems.map((p) => p.message);

describe("the page", () => {
  it("has a box over every note and rest, named after it, and the same Score as reading alone", () => {
    const token = fc.constantFrom("C", "^F2", "z", "[CEG]2", "{g}A", "(3Bcd", "a/b/", "D>E", "|", "\n", "[V:2]C,4|[V:1]");
    fc.assert(fc.property(fc.array(token, { minLength: 1, maxLength: 24 }), fc.integer({ min: 250, max: 900 }), (parts, width) => {
      const abc = tune(`${parts.join(" ")} |]`);
      const { score, page } = drawScore(abc, width);
      expect(score).toEqual(readScore(abc));
      const boxes = new Set([...page.join("").matchAll(/<rect class="n(\d+)"/g)].map((m) => Number(m[1])));
      for (const note of score.voices.flatMap((v) => v.notes)) expect(boxes.has(note.id)).toBe(true);
    }), { numRuns: 300 });
  });

  // Two crashes in the engine, found in 20,000 public tunes and while shrinking the one that had it.
  it("keeps the music when the layout fails, and says what went wrong when the reading does", () => {
    const { score } = drawScore(tune("CDEF|E){G}) A2|", "A"), 400);
    expect(score.voices[0]!.notes).toHaveLength(6);
    expect(score.problems).toEqual([expect.objectContaining({ severe: false, message: expect.stringMatching(/without its slurs/) })]);
    expect(drawScore(tune("{|"), 400).score.problems).toContainEqual(expect.objectContaining({ severe: false, message: expect.stringMatching(/could not be finished/) }));
    for (const read of [readScore, (abc: string) => drawScore(abc, 400).score])
      expect(read(tune("CD{})E|")).problems).toContainEqual(expect.objectContaining({ severe: true, message: expect.stringMatching(/could not be read/) }));
  });

  it("leaves to whoever shows it what stands over a score and beside it, and nothing else", () => {
    const { score, page } = drawScore('X:1\nT:Title\nT:Under it\nC:Somebody\nO:Ireland\nM:4/4\nL:1/4\nQ:"Andante" 3/8=60\nK:C\nV:1 name="Violin" snm="V."\nc4|[Q:1/4=90]d4|\nw:la\nT:Second part\nc4|]\nW:afterwards\n', 600);
    const words = [...page.join("").matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map((m) => m[1]!.replace(/<[^>]*>/g, "")).filter((t) => /\w/.test(t));
    expect(words).toEqual(["la", expect.stringContaining("90"), "Second part", "afterwards"]);
    expect(score).toMatchObject({ title: "Title", subtitles: ["Under it"], composer: "Somebody (Ireland)", voices: [{ name: "Violin" }] });
    expect(score.tempo[0]).toMatchObject({ beat: { n: 3n, d: 8n }, words: "Andante" });
    expect(drawScore(tune("CDEF|").replace("K:C", 'Q:"Tenderly"\nK:C'), 400).score.tempo).toEqual([expect.objectContaining({ written: false, words: "Tenderly" })]);
  });

  it("sets a Chinese syllable under its note, and the line that holds it after it", () => {
    const { page } = drawScore("X:1\nM:4/4\nL:1/4\nK:C\nCDEF|GABc|\nw: 给 我 留_ 个 座。_\n", 480);
    const line = page.at(-1)!;
    const syllables = [...line.matchAll(/<text class="f\d+" x="([\d.]+)"[^>]*>(?:<tspan\s[^>]*>)?([^<]+)/g)].map((m) => ({ x: Number(m[1]), text: m[2]! }));
    const middles = [...line.matchAll(/<rect class="n\d+" data-at="([\d.]+)" x="([\d.]+)"/g)].map((m) => Number(m[1]) + Number(m[2]));
    const size = 13;
    expect(syllables.map((s) => s.text)).toEqual(["给", "我", "留", "个", "座。"]);
    for (const [i, k] of [[0, 0], [1, 1], [2, 2], [3, 4]] as const) expect(Math.abs(syllables[i]!.x + size / 2 - middles[k]!)).toBeLessThan(1.5);
    const holds = [...line.matchAll(/class="stroke"[^>]*d="m([\d.]+) [\d.]+h/g)].map((m) => Number(m[1]));
    expect(holds).toHaveLength(2);
    expect(holds[0]! - syllables[2]!.x).toBeGreaterThan(size);
    expect(holds[1]! - syllables[4]!.x).toBeGreaterThan(2 * size);
  });

  it("says nothing about an ordinary tune", () => expect(says(tune('"C"CDEF GABc|c8|]'))).toEqual([]));

  it("is drawn with outlines made from the font the engine measures with", () => {
    expect(FONT_SHA256).toBe(createHash("sha256").update(readFileSync(new URL("../../vendor/abc2svg/font.js", import.meta.url))).digest("hex"));
  });
});

describe("what the player sets around the page", () => {
  it("is in the Score and not on the page, whatever a header has, and what stands further on is printed", () => {
    // Each word is found nowhere else, so it is easy to look for.
    const maybe = <T,>(value: T) => fc.constantFrom(value, undefined);
    const head = fc.record({ T: maybe("Marigold"), T2: maybe("Larkspur"), C: maybe("Foxglove"), O: maybe("Sorrel"), before: maybe("Teasel"), number: maybe("137"), after: maybe("Yarrow"), nm: maybe("Violin Bryony"), snm: maybe("Tansy") });
    fc.assert(fc.property(head, fc.boolean(), fc.boolean(), fc.integer({ min: 300, max: 900 }), (h, inline, later, width) => {
      const number = h.number && `1/4=${h.number}`;
      const q = [h.before && `"${h.before}"`, number, number && h.after && `"${h.after}"`].filter(Boolean).join(" ");
      const lines = [h.T && `T:${h.T}`, h.T && h.T2 && `T:${h.T2}`, h.C && `C:${h.C}`, h.O && `O:${h.O}`, "M:4/4", "L:1/4", q && !inline && `Q:${q}`, "K:C",
        `V:1${h.nm ? ` nm="${h.nm}"` : ""}${h.snm ? ` snm="${h.snm}"` : ""}`, "V:2 clef=bass"].filter(Boolean);
      const { score, page } = drawScore(`X:1\n${lines.join("\n")}\n[V:1]${q && inline ? `[Q:${q}]` : ""}CDEF|${"GABc|".repeat(20)}${later ? "[Q:1/4=91]" : ""}cBAG|]\n[V:2]${"C,4|".repeat(22)}\n`, width);
      const printed = page.join("").replace(/<style[^]*?<\/style>|<[^>]*>/g, " ");
      for (const word of ["Marigold", "Larkspur", "Foxglove", "Sorrel", "Teasel", "137", "Yarrow", "Bryony", "Tansy"]) expect(printed, word).not.toContain(word);
      expect(/\b91\b/.test(printed)).toBe(later);
      expect([score.title, ...score.subtitles]).toEqual([h.T ?? "", ...(h.T && h.T2 ? [h.T2] : [])]);
      expect(score.composer).toBe(h.C && h.O ? "Foxglove (Sorrel)" : h.C ?? h.O);
      expect(score.voices[0]!.name).toBe(h.nm ?? "");
      const [first] = score.tempo;
      expect(first!.words).toBe([h.before, number && h.after].filter(Boolean).join(" ") || undefined);
      expect(first!.written).toBe(Boolean(number));
      expect(first!.at).toEqual({ n: 0n, d: 1n });
      expect(score.tempo).toHaveLength(later ? 2 : 1);
      expect(score.problems.filter((p) => /page/.test(p.message))).toEqual([]);
    }), { numRuns: 300 });
  });

  it.each([
    ["3/8=76", { n: 3n, d: 8n }, undefined], ["120", { n: 1n, d: 4n }, undefined], ['"Andante"', undefined, "Andante"], ['"Allegro" 1/2=66 "or so"', { n: 1n, d: 2n }, "Allegro or so"],
  ])("knows which note Q:%s counts", (q, beat, words) => {
    const [first] = readScore(`X:1\nM:4/4\nL:1/4\nQ:${q}\nK:C\nCDEF|\n`).tempo;
    expect([first!.beat, first!.words, first!.written]).toEqual([beat, words, true]);
  });

  it("is what is played, where a tune begins with two tempos", () => {
    const starts = (abc: string) => { const { tempo } = readScore(abc); return tempo.filter((t) => !t.at.n).map((t) => [Math.round(240 / t.secondsPerWhole), t.words]); };
    const head = "X:1\nM:4/4\nL:1/4\n";
    for (const [abc, pace, words] of [
      [`${head}Q:1/4=90\nK:C\n[Q:1/4=140]CDEF|\n`, 140, undefined], [`${head}K:C\nV:1\n[Q:1/4=90]CDEF|\nV:2\n[Q:1/4=140]CDEF|\n`, 140, undefined],
      [`${head}Q:"Slowly" 1/4=90\nK:C\n[Q:1/4=140]CDEF|\n`, 140, undefined], [`${head}Q:1/4=90\nK:C\n[Q:"Freely"]CDEF|\n`, 90, "Freely"],
      [`${head}Q:1/4=90\nK:C\n[Q:"Freely"][Q:1/4=140]CDEF|\n`, 140, "Freely"],
    ] as const) {
      expect(starts(abc), abc).toEqual([[pace, words]]);
      expect(arrange(readScore(abc)).voices[0]!.notes[1]!.start, abc).toBeCloseTo(60 / pace);
    }
  });

  it("is not printed even where the tune asks for it", () => {
    for (const ask of ["%%writefields TCO 1", "%%writefields TCOQ", "I:writefields TC 1", "%%titleformat T0 C1"])
      for (const abc of [`X:1\n${ask}\nT:Marigold\nC:Foxglove\nK:C\nCDEF|\n`, `X:1\nT:Marigold\nC:Foxglove\nK:C\n${ask}\nCDEF|\nT:Teasel\nCDEF|\n`]) {
        const printed = drawScore(abc, 600).page.join("");
        expect(printed, ask).not.toMatch(/Marigold|Foxglove/);
        expect(printed.includes("Teasel"), ask).toBe(abc.includes("Teasel"));
      }
    expect(drawScore("X:1\n%%writefields W 0\nK:C\nCDEF|\nW:afterwards\n", 600).page.join("")).not.toContain("afterwards");
  });

  it("is one heading where the words and the number stand apart, and ready to print", () => {
    expect(readScore('X:1\nM:4/4\nL:1/4\nK:C\n[Q:"Freely"][Q:1/4=60]CDEF|\n').tempo).toEqual([expect.objectContaining({ secondsPerWhole: 4, words: "Freely", written: true })]);
    expect(readScore("X:1\nT:Kesh $1Jig$0, The\nC:One\nC:Two\nK:C\nC|\n")).toMatchObject({ title: "The Kesh Jig", composer: "One, Two" });
  });
});

describe("transposing", () => {
  const STEPS = [0, 2, 4, 5, 7, 9, 11];
  /** What a musician reads: the letter, and an accidental if one is written on the note. */
  const written = (note: { letters: string[]; pitches: number[] }) => note.pitches.map((p, i) => (((p - STEPS["CDEFGAB".indexOf(note.letters[i]!)]!) % 12) + 18) % 12 - 6);

  it("moves every note and grace note by the same amount, chords too, and spells them sensibly", () => {
    fc.assert(fc.property(
      fc.array(fc.constantFrom("C", "^F2", "=B", "_e", "[CEG]2", "{^fg}A", "(3Bcd", "|", "[K:G]", "[K:Fm]"), { minLength: 1, maxLength: 16 }),
      fc.constantFrom("C", "D", "Bb", "Em", "F#", "Ador", "Gmix", "none"), fc.integer({ min: -12, max: 12 }),
      (parts, key, by) => {
        const abc = tune(`${parts.join(" ")} |]`, key);
        const [before, after] = [readScore(abc), readScore(transposed(abc, by))];
        const heard = (score: typeof before, shift: number) => score.voices.map((v) => v.notes.map((n) => [n.pitches.map((p) => p + shift), n.grace.map((p) => p + shift)]));
        expect(heard(after, 0)).toEqual(heard(before, by));
        for (const n of after.voices.flatMap((v) => v.notes)) for (const accidental of written(n)) expect(Math.abs(accidental)).toBeLessThanOrEqual(2);
      },
    ), { numRuns: 500 });
    expect(readScore(transposed(tune('"Am7/G"A8|'), 2)).voices[0]!.notes[0]!.chord).toBe("Bm7/A");
  });

  it("is one line in the tune, which adds up and goes away again", () => {
    fc.assert(fc.property(fc.integer({ min: -12, max: 12 }), fc.integer({ min: -12, max: 12 }), fc.constantFrom(tune("CDEF|"), "K:C\nCDEF|\n", "% a comment\nX:1\nT:t\nK:C\nC|\n"), (a, b, abc) => {
      expect(transposed(transposed(abc, a), b)).toBe(transposed(abc, a + b));
      expect(transposed(transposed(abc, a), -a)).toBe(abc);
      expect(transposed(abc, a).split("\n").length - abc.split("\n").length).toBe(a ? 1 : 0);
      expect(readScore(transposed(abc, a)).voices[0]!.notes[0]!.pitches).toEqual([60 + a]);
    }));
  });
});

// The engine has never disagreed with us (56,009 public tunes), so this has to be made up.
describe("the receipt", () => {
  const score = readScore(tune("CDEF|[Ge]AB z|", "A"));
  const honest = score.voices[0]!.notes.filter((n) => n.pitches.length).map((n, i) => ({ id: n.id, line: n.bar, x: 20 * i }));

  it("is clean when page and sound agree", () => expect(receipt(score, honest)).toBeNull());
  it("finds a note that is played and not drawn", () => {
    fc.assert(fc.property(fc.nat({ max: honest.length - 1 }), (i) => { expect(receipt(score, honest.filter((_, k) => k !== i))).toMatch(/^1 of 7 notes are not on the page, the first on line \d+/); }));
  });
  it("finds a note that is drawn and not played, or drawn twice", () => {
    expect(receipt(score, [...honest, { id: 3, line: 0, x: 500 }])).toMatch(/not played/);
    expect(receipt(score, [...honest, honest[2]!])).toMatch(/not played/);
  });
  it("finds two notes drawn in the wrong order, on the same line only", () => {
    expect(receipt(score, honest.map((d, i) => (i === 1 ? { ...d, x: honest[2]!.x + 5 } : d)))).toMatch(/out of order/);
    expect(receipt(score, honest.map((d) => ({ ...d, x: d.line ? d.x - 80 : d.x })))).toBeNull();
  });
});
