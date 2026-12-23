/** What happens when the page drawn is not what is played. No real score does this, so the engine is made to. */
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type * as Engine from "../../src/score/engine.js";

// Test files share their modules, so this one loads its own and puts the honest ones back.
let drawScore: typeof import("../../src/score/read.js").drawScore;
let playSheetMusicResult: typeof import("../../src/server-logic.js").playSheetMusicResult;
beforeAll(async () => {
  vi.resetModules();
  vi.doMock("../../src/score/engine.js", async (importOriginal) => {
    const real = await importOriginal<typeof Engine>();
    const runEngine: typeof real.runEngine = (source, listener) => {
      let notes = 0;
      const { onDrawn } = listener;
      real.runEngine(source, { ...listener, ...(onDrawn ? { onDrawn: (type, start, x) => (type === "note" && ++notes === 3 ? start : onDrawn(type, start, x)) } : {}) });
    };
    return { ...real, runEngine };
  });
  ({ drawScore } = await import("../../src/score/read.js"));
  ({ playSheetMusicResult } = await import("../../src/server-logic.js"));
});
afterAll(() => {
  vi.doUnmock("../../src/score/engine.js");
  vi.resetModules();
});

it("a note missing from the page is reported, with its line, and the music is still there", () => {
  const abc = "X:1\nL:1/4\nM:4/4\nK:C\nCDEF|\n";
  const { score, page } = drawScore(abc, 400);
  expect(page.length).toBeGreaterThan(0);
  expect(score.voices[0]!.notes).toHaveLength(4);
  expect(score.problems).toEqual([{ message: "1 of 4 notes are not on the page, the first on line 5.", severe: false }]);
  expect(JSON.stringify(playSheetMusicResult({ abcNotation: abc }, score))).toContain("not on the page");
});
