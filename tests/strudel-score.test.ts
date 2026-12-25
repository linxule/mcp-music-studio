/** Sheet music inside a pattern: how it is written there, and what it is as something that goes round. */
// @ts-ignore -- no types published
import { transpiler } from "@strudel/transpiler";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { validateStrudelInProcess } from "../src/shared/strudel-validate-core";
import "../src/strudel/abc-strings";
import { tracksOf } from "./helpers/tracks";
import { namesOf } from "../src/strudel/score-facts";
import { planOf } from "../src/strudel/score-plan";

const TUNE = "X:1\nM:4/4\nL:1/4\nK:C\nCDEF|G4|]\n";
/** What the code hands to `score`, and everything that Strudel made mini-notation of. */
async function given(code: string) {
  const calls: unknown[][] = [], minis: string[] = [];
  const { output, miniLocations } = transpiler(code) as { output: string; miniLocations?: number[][] };
  const body = new Function("score", "m", "note", "bass", `return (async () => {${output}})()`);
  const pattern = { s: () => pattern, stack: () => pattern };
  // It takes its time, and what comes after it waits.
  await body(async (...args: unknown[]) => { await new Promise((done) => setTimeout(done, 1)); calls.push(args); }, (text: string) => (minis.push(calls.length ? text : `${text} came first`), pattern), () => pattern, 3);
  return { calls, minis, places: (miniLocations ?? []).map(([a, b]) => code.slice(a, b)) };
}

describe("ABC in the code of a pattern", () => {
  it.each<[string, string]>([
    ["backticks", `score('quartet', \`${TUNE}\`)\nnote("c")`],
    ["double quotes around the name", `await score("quartet", \`${TUNE}\`)\nnote("c")`],
    ["a string of one line", `score("quartet", ${JSON.stringify(TUNE)})\nnote("c")`],
    ["String.raw", `await score('quartet', String.raw\`${TUNE}\`)\nnote("c")`],
    ["a name of its own", `const tune = \`${TUNE}\`\nawait score('quartet', tune)\nnote("c")`],
  ])("in %s", async (_, code) => expect(await given(code)).toEqual({ calls: [["quartet", TUNE]], minis: ["c"], places: ["c"] }));

  it("keeps its backslashes, and may have a value put into it", async () => {
    expect((await given(`score('a', \`X:1\nK:C\nCDEF\\\nGABc|\`)\nnote("c")`)).calls).toEqual([["a", "X:1\nK:C\nCDEF\\\nGABc|"]]);
    expect((await given(`score('a', \`X:1\nK:C\nC\${bass}|\`)\nnote("c")`)).calls).toEqual([["a", "X:1\nK:C\nC3|"]]);
  });

  it("its options are words too, and all the rest of the code is Strudel's as ever", async () => {
    expect(await given(`score("a", "X:1\\nK:C\\nC", { style: "jazz" })\nnote("c e").s(\`<g b>\`)`)).toEqual({ calls: [["a", "X:1\nK:C\nC", { style: "jazz" }]], minis: ["c e", "<g b>"], places: ["c", "e", "g", "b"] });
    // Nothing that a rhythm can look like.
    expect((await given('note("X:1 K:C")')).minis).toEqual(["X:1 K:C came first"]);
  });
});

it("a piece tells its pattern the tempo: what is fitted to cycles is played as fast as that takes", async () => {
  const speed = async (code: string, ask = {}) => (await tracksOf(code, 1)).piece.notes(0, 1, ask).notes.map((n) => n.controls.speed);
  expect(await speed('setcps(.4)\ns("bd").loopAt(2)')).toEqual([0.2]);
  expect(await speed('s("bd").loopAt(2)', { cps: 0.8 })).toEqual([0.4]);
  expect(await speed('setcps(.4)\ns("bd").loopAt(2)', { cps: 0.8 })).toEqual([0.2]);
  expect(await speed('setcps(.4)\ns("bd").loopAt(1).fast(2)', { cps: [{ at: 0, cps: 0.4 }, { at: 0.5, cps: 1 }] })).toEqual([0.4, 1]);
});

describe("the server, before anybody plays it", () => {
  const quartet = 'X:1\nM:4/4\nL:1/4\nK:C\nV:1 name="Violin"\nV:2 name="Cello"\n[V:1]cdef|gfe|cdef|\n[V:2]C4|C4|C4|\n';

  it("knows a score's sounds, and tells of a bar that does not add up", async () => {
    const said = await validateStrudelInProcess(`const { bars } = await score("quartet", \`${quartet}\`)\nstack(s("quartet").loopAt(bars), s("quartet_cello quartet_viola"), s("bd"))`);
    expect(said).toMatchObject({ ok: true, unregistered: ["quartet_viola"] });
    expect(said.warnings).toEqual([expect.stringMatching(/^score\("quartet"\): .*Violin.*bar 2/), expect.stringMatching(/apart from there on/)]);
  });

  it("says what is wrong as the player does", async () => {
    const error = async (code: string) => (await validateStrudelInProcess(code)).error?.message;
    expect(await error(`await score("piano", \`${quartet}\`)\ns("piano")`)).toMatch(/"piano" is a sound already/);
    expect(await error('await score("violin", "X:1\\nK:C\\nC")\ns("violin")')).toMatch(/"violin" is a sound already/);
    expect(await error('await score("tune", `X:1\nK:C\n`)\ns("tune")')).toBe('score("tune"): There are no notes in it.');
    expect(await error('await score("tune")\ns("tune")')).toMatch(/what follows the name is the tune/);
    expect(await error(`await score("tune", \`${quartet}\`, { cps: -1 })\ns("tune")`)).toMatch(/above 0/);
    // One after the other, or twice in one piece.
    for (let i = 0; i < 2; i++) expect(await error(`await score("tune", \`${quartet}\`)\nawait score("tune", \`${quartet}\`)\ns("tune")`)).toBeUndefined();
  });
});

describe("a score that goes round", () => {
  /** `first`: when the note that is written first is heard. */
  const plan = (body: string, head = "M:4/4\nL:1/4\nQ:1/4=60\nK:C") => { const p = planOf(`X:1\n${head}\n${body}\n`); return { bars: p.bars, round: +p.round.toFixed(3), first: +(p.sounds.reduce((a, b) => (b.id < a.id ? b : a)).at - p.begins).toFixed(3) }; };
  it.each<[string, string, string | undefined, ReturnType<typeof plan>]>([
    ["whole bars", "CDEF|G4|]", undefined, { bars: 2, round: 8, first: 0 }],
    ["a last bar that is short is filled up", "CDEF|G2|]", undefined, { bars: 2, round: 8, first: 0 }],
    ["a pickup that the last bar leaves room for", "G|CDEF|G3|]", undefined, { bars: 2, round: 8, first: 7 }],
    ["a pickup, and the last bar is full: it is heard over its end", "G|CDEF|G4|]", undefined, { bars: 2, round: 8, first: 7 }],
    ["repeats are played", "|:CDEF|G4:|", undefined, { bars: 4, round: 16, first: 0 }],
    ["a waltz", "CDE|F3|]", "M:3/4\nL:1/4\nQ:1/4=90\nK:C", { bars: 2, round: 4, first: 0 }],
    ["a tempo that changes", "CDEF|[Q:1/4=120]G4|]", undefined, { bars: 2, round: 6, first: 0 }],
    ["a metre that changes", "CDEF|[M:3/4]CDE|]", undefined, { bars: 2, round: 7, first: 0 }],
    ["one bar that is not full", "CD|]", undefined, { bars: 1, round: 4, first: 0 }],
    ["without a metre", "CDE FG|]", "M:none\nL:1/4\nQ:1/4=60\nK:C", { bars: 1, round: 5, first: 0 }],
  ])("%s", (_, body, head, is) => expect(plan(body, head)).toEqual(is));

  it("has a part to a player: a piano's two hands are one, a second line is its voice's, and the band is there", () => {
    const { parts, sounds } = planOf("X:1\nM:4/4\nL:1/4\nK:C\n%%score 1 {2 3}\nV:1 name=\"Violin I\"\nV:2 name=\"Piano\"\nV:3 clef=bass\n[V:1]cdef & C4|\n[V:2]\"C\"C4|\n[V:3]C,4|\n", { style: "rock" });
    expect(parts.map((p) => p.name)).toEqual(["Violin I", "Piano", expect.any(String), expect.any(String), expect.any(String)]);
    expect(parts.map((p) => p.voices.length).slice(0, 2)).toEqual([2, 2]);
    // Everybody who plays is in one part, and in one only.
    expect(parts.flatMap((p) => p.voices).filter((v) => sounds.some((s) => s.voice === v)).sort()).toEqual([...new Set(sounds.map((s) => s.voice))].sort());
    expect(namesOf("quartet", [{ name: "Violin I", voices: [] }, { name: "Vla.", voices: [] }, { name: "Violin I", voices: [] }, { name: "鼓", voices: [] }])).toEqual(["quartet_violin_i", "quartet_vla", "quartet_violin_i_2", "quartet_4"]);
  });

  it("is a minute long at most, and ends on a bar line", () => {
    const { bars, round, sounds, problems } = planOf(`X:1\nM:4/4\nL:1/4\nQ:1/4=100\nK:C\n${"CDEF|".repeat(40)}\n`);
    expect([bars, +round.toFixed(2), sounds.length, problems[0]]).toEqual([25, 60, 100, "Only its first 25 bars of 40: a sound is a minute long at most."]);
  });

  it("is moved as far as it is asked, but for the drums; and says what is wrong", () => {
    const abc = "X:1\nM:4/4\nL:1/4\nK:C\nV:1\nCDEF|\nV:2\n%%MIDI channel 10\n^F,^F,^F,^F,|\n", of = (transpose: number) => planOf(abc, { transpose }).sounds.map((s) => `${s.program === 128} ${s.pitch}`);
    expect(of(3).filter((s) => s.startsWith("f"))).toEqual(["false 63", "false 65", "false 67", "false 68"]);
    expect(of(3).filter((s) => s.startsWith("t"))).toEqual(of(0).filter((s) => s.startsWith("t")));
    expect(planOf("X:1\nM:4/4\nL:1/4\nK:C\nCDE|CDEF|CDEFG|CDEF|]\n").problems.join()).toMatch(/bar 3/);
    expect(() => planOf("X:1\nK:C\n")).toThrow("There are no notes in it.");
  });

  it("whatever is written, its bars are as long as they are, and nothing sounds outside of the round but the pickup and what rings", () => {
    let [pickups, repeats] = [0, 0];
    const bar = fc.constantFrom("CDEF", "G2A2", "z2cd", "e4", "[CEG]2 z2");
    fc.assert(fc.property(fc.constantFrom("", "G|", "FG|", "EFG|"), fc.array(bar, { minLength: 1, maxLength: 6 }), fc.boolean(), fc.integer({ min: 60, max: 200 }), (pickup, bars, again, bpm) => {
      const p = planOf(`X:1\nM:4/4\nL:1/4\nQ:1/4=${bpm}\nK:C\n${pickup}${again ? "|:" : ""}${bars.join("|")}${again ? ":|" : "|]"}\n`), beat = 60 / bpm;
      expect(p.bars).toBe(bars.length * (again ? 2 : 1));
      expect(p.round).toBeCloseTo(4 * p.bars * beat, 6);
      for (const s of p.sounds) expect(s.at - p.begins).toBeGreaterThan(-1e-6), expect(s.at - p.begins).toBeLessThan(p.round);
      expect(p.sounds.map((s) => s.at)).toEqual(p.sounds.map((s) => s.at).sort((a, b) => a - b));
      // The pickup leads into the first bar line when that comes round again.
      const early = pickup.length - 1;
      for (let i = 0; i < early; i++) expect(p.sounds.some((s) => Math.abs(s.at - p.begins - (p.round - (early - i) * beat)) < 1e-6)).toBe(true);
      if (pickup) pickups++;
      if (again) repeats++;
    }), { numRuns: 150 });
    expect(Math.min(pickups, repeats)).toBeGreaterThan(30);
  });
});
