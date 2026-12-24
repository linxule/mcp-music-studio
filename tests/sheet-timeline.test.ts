/** What lights, and what a loop covers: src/sheet/timeline.ts on real performances. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arrange } from "../src/score/arrange";
import { readScore } from "../src/score/read";
import { soundsOf } from "../src/score/sounds";
import { barsPlayed, fourAround, headsAt, notesIn, notesOf, passageOf, renamed, stretchOf } from "../src/sheet/timeline";

const read = (body: string, head = "") => readScore(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\n${head}K:C\n${body}\n`);
/** The loop around what is written by `text`. */
const loop = (body: string, text: string) => {
  const score = read(body);
  const from = score.abc.indexOf(text, score.abc.indexOf("K:C"));
  return stretchOf(arrange(score).heads, notesIn(score, from, from + text.length), score);
};

describe("a loop", () => {
  it("runs from the first chosen note to the end of the last", () => expect(loop("CDEF|GABc|", "EF|GA")).toMatchObject({ from: 2, to: 6 }));
  it("stays in the first time through a repeat", () => {
    expect(loop("|:CDEF|GABc:|", "EF|GA")).toMatchObject({ from: 2, to: 6 });
    expect(loop("|:CDEF|1 GABc:|2 cBAG|]", "cBAG")).toMatchObject({ from: 12, to: 16 });
  });
  it("is the time through that is being played, where bars are repeated", () => {
    const score = read("|:CDEF|GABc:|cBAG|");
    const { heads } = arrange(score);
    const second = notesOf(score, [1, 1]);
    expect([-1, 5, 11, 13, 20].map((near) => stretchOf(heads, second, score, near)!.from)).toEqual([4, 4, 4, 12, 12]);
  });
  it("is heard from its first bar to its last, all of it, whatever is repeated inside it", () => {
    /** The bars that sound while bars `from` to `to` go round. */
    const heard = (body: string, from: number, to: number) => {
      const score = read(body), { heads } = arrange(score);
      const { from: begins, to: ends } = stretchOf(heads, notesOf(score, [from - 1, to - 1]), score)!;
      return barsPlayed(heads, score).filter(({ at }) => at >= begins && at < ends).map(({ bar }) => bar + 1).join(" ");
    };
    expect(heard("|:C4|D4:||:E4|F4:|", 1, 4)).toBe("1 2 3 4");
    expect(heard("|:C4|D4:||:E4|F4:|", 2, 3)).toBe("2 3");
    expect(heard("|:C4|D4|1 E4:|2 F4|]", 1, 4)).toBe("1 2 3 1 2 4");
    expect(heard("|:C4|1 D4:|2 E4|]", 2, 3)).toBe("2 1 3");
    expect(heard("|:C4|D4:|", 1, 2)).toBe("1 2");
  });
  it("has every one of its bars in it, begins with the first of them, and is no longer than it must be", () => {
    const bars = fc.array(fc.constantFrom("C4|", "|:C4|D4:|", "|:C4|1 D4:|2 E4|", "|:C2 D2|z4:|", "z4|"), { minLength: 1, maxLength: 5 });
    fc.assert(fc.property(bars, fc.nat(20), fc.nat(20), fc.integer({ min: -1, max: 80 }), (written, a, b, near) => {
      const score = read(written.join("").replaceAll(":||:", "::")), { heads } = arrange(score);
      const last = score.voices[0]!.bars.length - 1, [from, to] = [Math.min(a % (last + 1), b % (last + 1)), Math.max(a % (last + 1), b % (last + 1))];
      const goes = stretchOf(heads, notesOf(score, [from, to]), score, near)!;
      const inside = (t: { from: number; to: number }) => barsPlayed(heads, score).filter(({ at }) => at >= t.from - 1e-9 && at < t.to - 1e-9).map(({ bar }) => bar);
      const has = (list: number[]) => Array.from({ length: to - from + 1 }, (_, i) => from + i).every((bar) => list.includes(bar));
      const all = inside(goes);
      expect(has(all) && all[0], score.abc).toBe(from);
      // Without its last bar something is missing, and it does not begin again before all of it was there.
      expect(has(all.slice(0, -1)), score.abc).toBe(false);
      expect(all.some((bar, i) => i > 0 && bar === from && has(all.slice(i))), score.abc).toBe(false);
    }), { numRuns: 300 });
  });
  it("holds the last note for all of its own length, whatever the other voice does", () =>
    expect(loop("[V:1] C D E2|\n[V:2] C, D, E, F,|", "C D E2")).toMatchObject({ from: 0, to: 4 }));
  it("takes in the rests: a bar is a bar, however little of it sounds", () => {
    expect(loop("CDEF|Gz3|", "Gz3")).toMatchObject({ from: 4, to: 8 });
    expect(loop("CDEF|z3G|cBAG|", "z3G")).toMatchObject({ from: 4, to: 8 });
    expect(loop("CDEF|z4|cBAG|", "z4")).toMatchObject({ from: 4, to: 8 });
  });
  /** What is written in the ABC of these notes. */
  const text = (score: ReturnType<typeof read>, ids: ReadonlySet<number>) => score.voices.map((v) => v.notes.filter((n) => ids.has(n.id)).map((n) => score.abc.slice(n.span.start, n.span.end)).join(" "));
  const some = (score: ReturnType<typeof read>, what: string) => { const at = score.abc.indexOf(what); return notesIn(score, at, at + what.length); };
  it("goes with its notes when something is added or taken away before them", () => {
    const was = read("CDEF|GABc|cBAG|FEDC|");
    for (const chosen of ["cBAG", "BA"]) for (const [before, added] of [["CDEF", '"Am"'], ["CDEF", "C2 "], ["CDEF", "E4|"], ["K:C\n", "%%transpose 2\n"]] as const) {
      const is = readScore(was.abc.replace(before, added + before));
      expect(renamed(some(was, chosen), was, is), added).toEqual(some(is, chosen));
      expect(renamed(some(is, chosen), is, was), added).toEqual(some(was, chosen));
    }
  });
  it("is still that bar when the bar is rewritten, with whatever is in it now", () => {
    const after = (bar: string, chosen = "GABc") => { const [was, is] = [read("CDEF|GABc|cBAG|"), read(`CDEF|${bar}|cBAG|`)]; return text(is, renamed(some(was, chosen), was, is))[0]; };
    expect(["^GABc", "GABd", "G^ABc", "GAB", '"G"GABc', "G2Bc", "e2 GABc", "f4"].map((bar) => after(bar))).toEqual(["^G A B c", "G A B d", "G ^A B c", "G A B", "G A B c", "G2 B c", "e2 G A B c", "f4"]);
    expect(["^GABc", "GA^Bc", "e2 GABc", "Gc"].map((bar) => after(bar, "AB"))).toEqual(["A B", "A ^B", "A B", ""]);
  });
  it("keeps the bars that nobody touched, whatever is done to the others in however many voices", () => {
    // Every bar is unlike every other, in both voices, so that one can tell which is which.
    const bar = (n: number) => `${"CDEFGAB"[n % 7]}${n % 2 ? "2" : ""} ${"CDEFGAB"[Math.floor(n / 7) % 7]} z${n % 2 ? "" : "2"}`;
    const duo = (bars: number[]) => readScore(`X:1\nM:4/4\nL:1/4\nK:C\nV:1\nV:2\n[V:1] ${bars.map(bar).join("|")}|\n[V:2] ${bars.map((n) => `${bar(n)} `).join("|")}|\n`);
    const edit = fc.record({ at: fc.nat(30), what: fc.constantFrom("delete", "insert", "rewrite"), many: fc.integer({ min: 1, max: 3 }) });
    fc.assert(fc.property(fc.integer({ min: 2, max: 14 }), fc.nat(30), fc.nat(30), fc.array(edit, { minLength: 1, maxLength: 4 }), (many, a, b, edits) => {
      const before = Array.from({ length: many }, (_, i) => i), now = [...before];
      let next = many;
      for (const { at, what, many } of edits) now.splice(at % (now.length + 1), what === "insert" ? 0 : many, ...(what === "delete" ? [] : Array.from({ length: many }, () => next++)));
      if (!now.length) return;
      const [from, to] = [Math.min(a % many, b % many), Math.max(a % many, b % many)];
      const [was, is] = [duo(before), duo(now)];
      const goes = new Set(is.voices.flatMap((v) => v.notes).filter((n) => renamed(notesOf(was, [from, to]), was, is).has(n.id)).map((n) => now[n.bar]!));
      for (const n of now) if (n < many) expect(goes.has(n), `bar ${n + 1} of ${from + 1} to ${to + 1}, now ${now.map((x) => x + 1)}`).toBe(n >= from && n <= to);
    }), { numRuns: 300 });
  });
  it("shrinks to what is left of it (Kimi, 23 December): bars 14 to 16 taken out of four voices", () => {
    const four = (bars: number) => readScore(`X:1\nM:4/4\nL:1/4\nK:C\n${[1, 2, 3, 4].map((v) => `V:${v}\n`).join("")}${["CDEF", "EFGA", "GABc", "cBAG"].map((notes, v) => `[V:${v + 1}] ${Array.from({ length: bars }, (_, i) => (i % 3 ? notes : `${notes[0]}4`)).join("|")}|\n`).join("")}`);
    const [was, is] = [four(16), four(13)];
    expect(passageOf(is, renamed(notesOf(was, [12, 15]), was, is))?.bars).toEqual([12, 12]);
  });
  it("is nothing for a choice of bar lines", () => expect(loop("CDEF | GABc|", " | ")).toBeNull());
});

describe("the bars on the ruler", () => {
  const bars = (body: string) => { const score = read(body); return barsPlayed(arrange(score).heads, score).map(({ at, bar }) => `${bar + 1}@${at}`).join(" "); };
  it("come as they are played, repeats and endings and all", () => {
    expect(bars("CDEF|GABc|cBAG|")).toBe("1@0 2@4 3@8");
    expect(bars("|:CDEF|1 GABc:|2 cBAG|]")).toBe("1@0 2@4 1@8 3@12");
    expect(bars("|:CDEF:|")).toBe("1@0 1@4");
  });
  it("are counted once, however many voices there are and whatever they rest", () => {
    expect(bars("[V:1] CDEF|z4|cBAG|\n[V:2] C,4|D,2 z2|z4|")).toBe("1@0 2@4 3@8");
    expect(bars("[V:1] C4-|C4|\n[V:2] z4|C,D,E,F,|")).toBe("1@0 2@4");
  });
});

describe("the four bars around one", () => {
  const four = (body: string, bar: number) => fourAround(read(body), bar - 1).map((b) => b + 1).join(" to ");
  const ten = "CDEF|".repeat(10);
  it("begin where a phrase does", () => expect([1, 4, 5, 8, 9, 10].map((bar) => four(ten, bar))).toEqual(["1 to 4", "1 to 4", "5 to 8", "5 to 8", "9 to 10", "9 to 10"]));
  it("leave out an upbeat, which goes with the first of them", () => expect([1, 2, 5, 6].map((bar) => four(`C|${ten}`, bar))).toEqual(["1 to 5", "2 to 5", "2 to 5", "6 to 9"]));
});

describe("the light", () => {
  it("is on exactly the notes that are sounding, swung and slowed by fermatas too", () => {
    const wishes = fc.record({ swing: fc.constantFrom(50, 60, 66, 75), style: fc.constantFrom("jazz" as const, "waltz" as const), countIn: fc.integer({ min: 0, max: 2 }) });
    fc.assert(fc.property(wishes, fc.array(fc.constantFrom("C/D/E/F/ G2", "[CEG]2 z A", "!fermata!c2 B A", "(3CDE F2 G", "C-C D2", "[Q:1/4=90]CDEF"), { minLength: 1, maxLength: 5 }), (asked, bars) => {
      const performance = arrange(read(`|:${bars.join("|")}:|`), asked);
      const written = soundsOf(performance).filter((s) => s.id >= 0); // the band has no notes on the page
      for (const { id, at, hold } of written) {
        expect([...headsAt(performance.heads, at + 1e-6)], `at ${at}`).toEqual([id]);
        // One voice: one head while anything sounds (of two tied notes, the second in its turn), and none in a rest.
        for (const t of [at + hold - 1e-6, at + hold + 1e-6]) expect(headsAt(performance.heads, t).size, `at ${t}`).toBe(written.some((s) => s.at <= t && t < s.at + s.hold) ? 1 : 0);
      }
      expect(headsAt(performance.heads, performance.begins - 1).size).toBe(0);
      expect(headsAt(performance.heads, performance.seconds + 1).size).toBe(0);
    }), { numRuns: 200 });
  });
});

describe("a passage", () => {
  const passage = (body: string, text: string) => {
    const score = read(body);
    const from = score.abc.indexOf(text, score.abc.indexOf("K:C"));
    const found = passageOf(score, notesIn(score, from, from + text.length));
    return found && { ...found, notes: found.notes.size };
  };
  const duo = "[V:1] CDEF|GABc|cBAG|\n[V:2] C,2 D,2|E,4|G,,4|";
  it("is a bar, when one note of it is chosen, in every voice", () => {
    expect(passage(duo, "B")).toEqual({ bars: [1, 1], whole: true, notes: 5 });
    expect(passage(duo, "G,,4")).toEqual({ bars: [2, 2], whole: true, notes: 5 });
  });
  it("is several bars, when all of one voice in them is chosen", () => expect(passage(duo, "GABc|cBAG")).toEqual({ bars: [1, 2], whole: true, notes: 10 }));
  it("is no more than what is chosen, when that is not whole bars", () => {
    expect(passage(duo, "AB")).toEqual({ bars: [1, 1], whole: false, notes: 2 });
    expect(passage(duo, "EF|GA")).toEqual({ bars: [0, 1], whole: false, notes: 4 });
  });
  it("is nothing without a note", () => expect(passage(duo, "K:C")).toBeNull());
});
