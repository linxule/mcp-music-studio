// What the model is told about its pattern, held against how the pattern was made: whoever writes four different bars knows that they are four.
import { met } from "../helpers/met";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { sectionsOf } from "../../src/ears/hear";
import { rhythm } from "../../src/ears/words";
import { listenTo } from "../helpers/ears";

const NOTES = ["c2", "eb2", "g2", "bb2", "c3"];
const PLAYERS = ["s('bd*4')", "s('hh*8')", "note('c2 g2').s('sawtooth')", "note('c4').s('piano')", "note('g4*2').s('gm_flute')"];
const smallest = (row: readonly string[]) => { for (let l = 1; l <= row.length; l++) if (row.length % l === 0 && row.every((x, i) => x === row[i % l])) return l; return row.length; };

describe("the reading", () => {
  it("rhythm on a grid of 16 can be read back", () => {
    let grids = 0;
    fc.assert(fc.property(fc.uniqueArray(fc.integer({ min: 0, max: 15 }), { minLength: 1 }), (steps) => {
      steps.sort((a, b) => a - b);
      const said = rhythm(steps.map((s) => s / 16)), beats = [...said.matchAll(/\d+/g)].map(([n]) => (Number(n) - 1) * 4);
      const all = (from: number, by: number) => Array.from({ length: 16 / by }, (_, i) => from + i * by);
      const back = said.startsWith("[") ? [...said.replace(/[^x.]/g, "")].flatMap((c, i) => (c === "x" ? [i] : [])) : said === "16ths" ? all(0, 1) : said === "8ths" ? all(0, 2) : said === "off-beats" ? all(2, 4) : said === "every beat" ? all(0, 4) : beats;
      if (said.startsWith("[")) grids++;
      expect(back).toEqual(steps);
    }), { numRuns: 400 });
    met({ grids });
  });

  it("a loop is as long as the bars it was made of, however they repeat inside it", async () => {
    let shorter = 0, long = 0;
    await fc.assert(fc.asyncProperty(fc.array(fc.constantFrom(...NOTES), { minLength: 1, maxLength: 4 }), fc.array(fc.constantFrom(...NOTES), { maxLength: 4 }), fc.boolean(), async (first, then, again) => {
      const bars = again ? [...first, ...first] : [...first, ...then];
      const { heard } = await listenTo(`note("<${bars.join(" ")}>").s("sawtooth")`), length = smallest(bars);
      if (length < bars.length) shorter++;
      if (length > 4) long++;
      expect(heard.loop).toBe(length);
      expect(heard.parts[0]!.different).toBe(new Set(bars).size);
    }), { numRuns: 150 });
    met({ shorter, long });
  });

  it("a form is the one it was written in, and every note belongs to one part", async () => {
    let sections = 0, returns = 0;
    const section = fc.record({ bars: fc.integer({ min: 4, max: 9 }), who: fc.uniqueArray(fc.integer({ min: 0, max: PLAYERS.length - 1 }), { minLength: 1 }) });
    await fc.assert(fc.asyncProperty(fc.array(section, { minLength: 2, maxLength: 4 }), async (form) => {
      const code = `${PLAYERS.map((p, i) => `const p${i} = ${p}`).join("\n")}\narrange(${form.map(({ bars, who }) => `[${bars}, stack(${who.map((i) => `p${i}`).join(", ")})]`).join(", ")})`.replaceAll("'", '"');
      const { heard } = await listenTo(code), total = form.reduce((n, s) => n + s.bars, 0);
      expect(heard.parts.reduce((n, p) => n + p.notes.length, 0)).toBe(new Set(heard.parts.flatMap((p) => p.notes)).size);
      // Sections with the same players run into each other, and what repeats as a whole is told once.
      const at = (bar: number) => { let b = bar % total; for (const s of form) { if (b < s.bars) return s.who.map((i) => `p${i}`).sort().join(); b -= s.bars; } return ""; };
      for (const s of sectionsOf(heard)) for (let bar = s.from; bar < s.to; bar++) expect(s.parts.map((p) => /p\d+/.exec(p.name)![0]).sort().join(), `bar ${bar} of\n${code}`).toBe(at(bar));
      const seen = sectionsOf(heard);
      expect(seen.at(-1)!.to).toBe(heard.loop ?? heard.notesLoop ?? heard.bars);
      if (seen.length > 1) sections++;
      if (heard.loop === total) returns++;
    }), { numRuns: 60 });
    met({ sections, returns });
  });

  it("wherever it stops answering, that bar is named, and what did not come proves nothing", async () => {
    let looped = 0, late = 0, first = 0;
    await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: 95 }), fc.array(fc.constantFrom(...NOTES), { minLength: 1, maxLength: 9 }), fc.constantFrom("work", "time", "memory", "deep", "broken" as const), async (hangs, tune, why) => {
      let clock = 0;
      const { heard, text } = await listenTo(`note("<${tune.join(" ")}>").s("sawtooth")`, { ms: 1500, now: () => (clock += 0.1), stops: (_, to) => (to > hangs ? why : null) });
      if (!hangs) first++;
      if (hangs > 16) late++;
      if (heard.loop) looped++;
      expect(heard.stopped?.why).toBe(why);
      expect(heard.sure).toBe(false);
      expect(text).not.toMatch(/It all comes back|The notes come back|than there was time for/);
      if (why === "work") {
        expect(heard.bars).toBe(hangs);
        expect(text).toContain(`- Bar ${hangs + 1} never comes: `);
      } else expect(text).not.toContain("never comes");
      if (heard.parts.length) expect(text).toContain("where reading stopped");
      else if (why !== "work") expect(text).toMatch(/^None of its bars could be read: /);
    }), { numRuns: 200 });
    met({ looped, late, first });
  });

  it("what there was no time to look for further on is not said to go on", async () => {
    let clock = 0;
    const said = async (ms: number) => { clock = 0; return listenTo(`note("<c2 g2>").s("sawtooth")`, { ms, now: () => ++clock }); };
    // One look at the clock for the first sixteen bars and one for each question after them: here there is time for all but the last.
    const whole = await said(1000), looks = clock;
    expect(whole.text).toContain("It all comes back after 2 bars");
    const almost = await said(looks - 2);
    expect(almost.text).toContain("What was read comes back after 2 bars");
    expect(almost.heard).toMatchObject({ sure: false, loop: 2 });
  });

  it("whatever is stopped early is told as far as it was read, and nothing is thrown", async () => {
    let cut = 0;
    await fc.assert(fc.asyncProperty(fc.integer({ min: 1, max: 600 }), fc.integer({ min: 0, max: 30 }), async (often, ms) => {
      const { heard, text } = await listenTo(`$: s("hh*${often}").pan(rand)\n$: note("<c2 g2 eb2>*2").s("sawtooth").lpf(perlin.range(200, 900))`, { ms });
      if (!heard.cut) return;
      cut++;
      expect(heard.parts.every((p) => p.notes.every((n) => n.from < heard.bars))).toBe(true);
      if (heard.parts.length) expect(text).toContain("where reading stopped");
    }), { numRuns: 40 });
    met({ cut });
  });
});
