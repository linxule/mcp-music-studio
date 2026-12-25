/** Before an empty stage somebody waits: there the band is made without rest (src/stage/stage-view.ts). */
import { afterAll, describe, expect, it, vi } from "vitest";
import { WHILE_IT_PLAYS } from "../src/stage/pace";

afterAll(() => vi.unstubAllGlobals());

describe("the page, while a band is made", () => {
  it("rests between two portions where others play, and not before an empty stage that somebody sees", async () => {
    vi.stubGlobal("FontFace", class { async load() {} }); vi.stubGlobal("document", { fonts: { add() {} } });
    const { StageView } = await import("../src/stage/stage-view"), waits = vi.spyOn(globalThis, "setTimeout"), rests = () => waits.mock.calls.filter(([, ms]) => ms === WHILE_IT_PLAYS).length;
    /** Twenty steps of 5 ms each while the music plays: how often it rested. */
    const makes = async ({ seats = [] as unknown[], hidden = false, away = false }) => {
      waits.mockClear();
      const coming = {}, arrive = vi.fn(), picture = { seats, prepare: vi.fn(), *seating() { for (let i = 0; i < 20; i++) { for (const from = performance.now(); performance.now() - from < 5; ); yield; } } };
      await Object.assign(Object.create(StageView.prototype), { room: { hidden }, picture, coming, host: { position: () => ({ running: true }), sight: { away } }, arrive }).make(coming);
      expect(arrive).toHaveBeenCalledOnce();
      return { rests: rests(), ready: picture.prepare.mock.calls.length };
    };
    expect(await makes({})).toEqual({ rests: 0, ready: 1 });
    for (const how of [{ seats: [{}] }, { hidden: true }, { away: true }]) { const { rests, ready } = await makes(how); expect(rests).toBeGreaterThan(5); expect(ready).toBe(0); }
  });
});
