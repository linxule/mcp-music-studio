/** What happens when the page drawn is not what is played. No real score does this, so the engine is made to. */
import { expect, it, vi } from "vitest";
import { playSheetMusicResult } from "../../src/server-logic.js";
import { drawScore } from "../../src/score/read.js";

vi.mock("../../src/score/engine.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/score/engine.js")>();
  return {
    ...real,
    runEngine: ((source, listener) => {
      let notes = 0;
      const { onDrawn } = listener;
      real.runEngine(source, { ...listener, ...(onDrawn ? { onDrawn: (type, start, x) => (type === "note" && ++notes === 3 ? start : onDrawn(type, start, x)) } : {}) });
    }) satisfies typeof real.runEngine,
  };
});

it("a note missing from the page is reported, with its line, and the music is still there", () => {
  const abc = "X:1\nL:1/4\nM:4/4\nK:C\nCDEF|\n";
  const { score, page } = drawScore(abc, 400);
  expect(page.length).toBeGreaterThan(0);
  expect(score.voices[0]!.notes).toHaveLength(4);
  expect(score.problems).toEqual([{ message: "1 of 4 notes are not on the page, the first on line 5.", severe: false }]);
  expect(JSON.stringify(playSheetMusicResult({ abcNotation: abc }, score))).toContain("not on the page");
});
