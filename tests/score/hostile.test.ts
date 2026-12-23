import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { readScore } from "../../src/score/read.js";

// A score arrives in a link from a stranger, and this reader runs in the server
// as well as the page. The parser can evaluate script written in the score; the
// payload below only sets a flag, and the flag must stay down.
const flag = globalThis as { __scoreRan?: number };
const payload = "globalThis.__scoreRan=(globalThis.__scoreRan||0)+1";
afterEach(() => { delete flag.__scoreRan; });

describe("a hostile score", () => {
  it.each([
    ["written plainly", `%%beginjs\n${payload}\n%%endjs\n`],
    ["as an information line", `I:beginjs\n${payload}\nI:endjs\n`],
    ["after changing the directive prefix", `%%ss-pref %!\n%!beginjs\n${payload}\n%!endjs\n`],
    ["with odd spacing", `%%  beginjs  \n${payload}\n%%  endjs\n`],
    ["never closed", `%%beginjs\n${payload}\n`],
  ])("runs nothing: script %s", (_how, block) => {
    readScore(`X:1\nT:t\n${block}K:C\nCDEF|\n`);
    readScore(`${block}X:1\nT:t\nK:C\nCDEF|\n`);
    readScore(`X:1\nT:t\nK:C\nCD|\n${block}EF|\n`);
    expect(flag.__scoreRan).toBeUndefined();
  });

  it("runs nothing whatever the prefix, block name, case and place", () => {
    fc.assert(fc.property(
      fc.constantFrom("%%", "%!", "I:", "% %", "%%%"), fc.constantFrom("beginjs", "BeginJS", "beginjs ", "beginps", "beginsvg", "beginml"),
      fc.constantFrom("", "%%ss-pref %!\n", "%%ss-pref !%\n", "I:ss-pref %!\n"), fc.boolean(),
      (prefix, name, change, inBody) => {
        const block = `${change}${prefix}${name}\n${payload}\n${prefix}${name.replace(/begin/i, "end")}\n`;
        readScore(inBody ? `X:1\nK:C\nC|\n${block}D|\n` : `X:1\n${block}K:C\nCD|\n`);
        return flag.__scoreRan === undefined;
      },
    ), { numRuns: 400 });
  });

  it("still reads text blocks and the music around a removed one", () => {
    const score = readScore(`X:1\nK:C\n%%begintext\nhello\n%%endtext\nCD|\n%%beginjs\n${payload}\n%%endjs\nEF|\n`);
    expect(score.voices[0]!.notes.map((n) => n.pitches[0])).toEqual([60, 62, 64, 65]);
  });

  it.each(["C/0", "[CE]/0", "z/0", "C2/0"])("answers a length of %s with a problem, not a crash or a hang", (note) => {
    const score = readScore(`X:1\nK:C\n${note} D|\n`);
    expect(score.problems.length).toBeGreaterThan(0);
  });
});
