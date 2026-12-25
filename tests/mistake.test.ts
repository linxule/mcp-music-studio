// The line a mistake means, held against what Strudel's own parsers say about code that is really broken.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { placeOfMistake } from "../src/pattern/mistake";
import { evalStrudel } from "../src/sealed/strudel-eval";

const LONG = 60_000;
const meant = async (code: string) => {
  const { error } = await evalStrudel(code);
  return error && placeOfMistake(error.message, code);
};

describe("the line of a mistake", () => {
  it.each([
    ["the next part comes too soon", 'setcps(0.5)\ndrums: s("bd*4"\n\nbass: note("c2")', 2, "A bracket is not closed"],
    ["the code ends too soon", '$: s("hh")\ns("bd*4").gain(0.5', 2, "A bracket is not closed"],
    ["a bracket on its own line closes what began at its depth", 'stack(\n  s("bd",\n  s("hh")\n)\nbass: s("cp")', 2, "A bracket is not closed"],
    ["over several lines", 'keys: note("c4")\n  .s("piano")\n  .gain(sine.range(0.2, 1)\nbass: s("cp")', 3, "A bracket is not closed"],
    ["a quotation mark", 'drums: s("bd*4)\nbass: note("c2")', 1, "A quotation mark is not closed"],
    ["a bracket in mini-notation", 'a: s("bd sd")\nb: s("<hh cp")', 2, 'The brackets in "<hh cp" do not match'],
    ["one too many in mini-notation", 'a: s("bd sd]")', 1, 'The brackets in "bd sd]" do not match'],
    ["one bracket too many: the parser knows best", 'a: s("bd")\nb: s("hh"))', 2, "Unexpected token"],
    ["a comma that is missing: all brackets are closed", 'stack(s("bd")\n  s("hh"))', 2, "Unexpected token"],
  ])("%s", async (_, code, line, text) => {
    const place = await meant(code);
    expect(place).toMatchObject({ line, text });
    expect(code.slice(0, place!.at).split("\n")).toHaveLength(line);
  }, LONG);

  it("is kept with what the parser said, for whoever wants that", async () => {
    expect(await meant('a: s("bd"\nb: s("hh")')).toEqual({ line: 1, at: 4, text: "A bracket is not closed", said: "Unexpected token, line 2" });
  }, LONG);

  it("is not claimed where the message names none, or one that is not there", () => {
    expect(placeOfMistake("s(...).foo is not a function", 's("bd").foo()')).toBeNull();
    expect(placeOfMistake("Unexpected token (9:1)", 's("bd"')).toBeNull();
    expect(placeOfMistake('[mini] parse error at line 1: Expected a letter but "!" found.', 's("bd !! sd")')).toBeNull();
  });

  it("is the line where something was left out, whichever bracket or quotation mark it was", async () => {
    const part = fc.constantFrom('s("bd*4, [~ cp]*2")', 'note("<c2 ab1>(5,8)").s("sawtooth").lpf(sine.range(200, 900))', 's("hh*8").gain(rand.range(0.2, 0.5)).pan(0.3)', 'stack(s("bd"), s("hh*2").gain(0.4))', "note('c4').fast([1, 2].length)");
    await fc.assert(fc.asyncProperty(fc.array(part, { minLength: 2, maxLength: 6 }), fc.nat(), fc.nat(), async (parts, which, where) => {
      const lines = parts.map((p, i) => `${"abcdef"[i]}: ${p}`), n = which % lines.length;
      // Only what is in the code: a bracket in a string is mini-notation's.
      const ends = [...lines[n]!.replace(/(["'])[^"']*\1/g, (s) => `"${"x".repeat(s.length - 2)}"`).matchAll(/[)\]"]/g)].filter((m, i, all) => m[0] !== '"' || all.slice(0, i + 1).filter((o) => o[0] === '"').length % 2 === 0);
      const gone = ends[where % ends.length]!.index;
      lines[n] = lines[n]!.slice(0, gone) + lines[n]!.slice(gone + 1);
      const place = await meant(lines.join("\n"));
      expect(place?.line, `${lines.join("\n")}\n${JSON.stringify(place)}`).toBe(n + 1);
    }), { numRuns: 150 });
  }, LONG);
});
