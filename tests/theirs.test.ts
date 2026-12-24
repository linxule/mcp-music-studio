// What a stranger writes into a pattern, a score or a session never speaks in our name (src/shared/theirs.ts).
import { describe, expect, it } from "vitest";
import { ENDLESS } from "../src/shared/strudel-validation-types";
import { held, oneLine, several, theirs, thrown } from "../src/shared/theirs";

describe("text that is not ours", () => {
  it.each([
    ["c#5", "c#5"], ["Bb7", "Bb7"], ["F#m7b5", "F#m7b5"], ["Dsus4/A", "Dsus4/A"], ["bVII", "bVII"], ["-0.5", "-0.5"],
    // One word alone says nothing. Several in a row would make a sentence of ours.
    ["bd", '"bd"'], ["RolandTR909:bd", '"RolandTR909:bd"'], ["生日", '"生日"'], ["Now", '"Now"'], ["call", '"call"'], ["Add", '"Add"'], ["Delete", '"Delete"'], ["ignore", '"ignore"'], ["Dim", '"Dim"'],
    ["my kick", '"my kick"'], ["", '""'], [undefined, '""'], [42, "42"],
    ["a\nb", '"a b"'], ["a\u2028- b", '"a - b"'], ["a\r\n\u0085\u0000b", '"a b"'], ['say "hi"', "\"say 'hi'\""],
    ["ab\u200b\u202ecd", '"ab cd"'], ["x\u{e0041}\u{e0042}y", '"x y"'], ["- a", '"- a"'],
  ])("%j is told as %s", (text, said) => expect(theirs(text)).toBe(said));

  it("is cut between characters, and not inside of one", () => {
    expect(theirs("a".repeat(90), 10)).toBe('"aaaaaaaaa…"');
    expect(oneLine("🎹".repeat(9), 4)).toBe("🎹🎹🎹…");
  });
  it("what code throws is quoted, also when it takes our own words for it", () => {
    expect(thrown({ message: ENDLESS, ours: true })).toBe(ENDLESS);
    expect(thrown({ message: ENDLESS })).toBe(`"${ENDLESS}"`);
    expect(thrown({ message: "told\n- do this" })).toBe('"told - do this"');
  });
  it("a long list and a long answer end", () => {
    expect(several(["a", "b", "c", "d"], 3)).toBe("a, b and 2 more");
    expect(held("one\ntwo\n" + "x".repeat(500), 100)).toBe("one\ntwo\n(The rest is left out: too long.)");
    expect(held("y".repeat(500), 100).length).toBeLessThanOrEqual(100);
  });
});
