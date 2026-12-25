/** Whatever goes wrong with a picture, there is another: the page never dies of it. The picture (src/stage/picture.ts) on a page that is only a width and a height. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sound } from "../src/score/sounds";
import { INKS } from "../src/stage/ink/mesh";
import { playersFrom } from "../src/stage/stage-model";

/** What the chip does: whether there is one, and what happens when it draws. */
const chip = { there: true as boolean | "never", draws: () => {}, made: 0, taken: () => {} };
vi.mock("../src/stage/ink/ink", async (original) => {
  const real = await original<typeof import("../src/stage/ink/ink")>();
  return { ...real, InkRenderer: class { dpr = 1; foot = 0; constructor(readonly canvas: unknown) { if (chip.there === "never") throw new real.NoChip(); if (!chip.there) throw new Error("no WebGL 2"); chip.made++; } show() {} draw() { chip.draws(); } free() {} pose() {} light() {} } };
});
vi.mock("../src/stage/words", () => ({ wordsOf: () => [], write() {} }));
const tones = Object.fromEntries(INKS.map((name) => [name, ["paper", "wood", "open", "hair"].includes(name) ? [1, 1, 1] : [0, 0, 0]]));
vi.mock("../src/stage/ink/colours", () => ({ paletteFor: () => ({ lit: tones, shade: tones, ground: [1, 1, 1], sound: [1, 0, 0], soundShade: [1, 0, 0], hand: [0, 0, 1], shadow: [0, 0, 0], shadowAlpha: 0.1, board: [0, 0, 0], boardAlpha: 0, heavy: 1 }), coloursFor: () => ({}) }));
const { Picture } = await import("../src/stage/picture"), { InkRenderer } = await import("../src/stage/ink/ink"), { PlainRenderer } = await import("../src/stage/ink/raster");

let lost: (() => void)[] = [];
beforeEach(() => {
  const nothing: unknown = new Proxy(() => nothing, { get: () => nothing, set: () => true });
  const canvas = () => ({ width: 300, height: 150, clientWidth: 300, clientHeight: 150, getContext: () => nothing, addEventListener: (_: string, f: () => void) => lost.push(f) });
  vi.stubGlobal("document", { createElement: canvas, body: {}, documentElement: {} });
  vi.stubGlobal("MutationObserver", class { observe() {} });
  vi.stubGlobal("matchMedia", () => ({ addEventListener() {} }));
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("ImageData", class { data; constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4); } });
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(chip, { there: true, draws: () => {}, made: 0 }); lost = [];
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const band = (...programs: number[]) => playersFrom(programs.flatMap((program, voice) => [0, 1, 2].map((k): Sound => ({ id: 3 * voice + k, voice, program, pitch: 60 + 3 * k, at: k, hold: 1, release: 0.5, gain: 1, fades: 1 }))));
/** Pictures of the band while the music plays or rests, until there are `n` more of them, or half a second is over. */
function stage() {
  const picture = new Picture(); let t = 0;
  picture.setPlayers(band(73, 40), false);
  const draw = (running = true) => picture.draw({ t: t += running ? 0.02 : 0, running, begun: true, waiting: false });
  return { picture, draw, by: () => (picture as unknown as { renderer: unknown }).renderer, go: async (n = 3, running = true) => { const before = picture.drawn; for (const end = Date.now() + 500; picture.drawn < before + n && Date.now() < end; await new Promise((on) => setTimeout(on, 2))) draw(running); return picture.drawn - before; } };
}

describe("a picture that goes wrong", () => {
  it("once while a chip draws it: somebody else draws at once, and the chip is tried again when the music rests", async () => {
    const { draw, by, go } = stage();
    expect(await go()).toBe(3); expect(by()).toBeInstanceOf(InkRenderer);
    chip.draws = () => { chip.draws = () => {}; throw new Error("the driver"); };
    expect(draw).not.toThrow();
    expect(await go()).toBe(3); expect(by()).toBeInstanceOf(PlainRenderer);
    draw(false);
    expect(await go()).toBe(3); expect(by()).toBeInstanceOf(InkRenderer);
  });
  it("whenever a chip draws it: after two more tries there is no chip any more, and always a picture", async () => {
    const { draw, by, go } = stage();
    chip.draws = () => { throw new Error("the driver"); };
    for (let k = 0; k < 5; k++) { expect(await go()).toBe(3); expect(by()).toBeInstanceOf(PlainRenderer); draw(false); await go(1, false); }
    expect(chip.made).toBe(3);
  });
  it("because one of the band cannot be shown: the others are, with a chip and without", async () => {
    for (const there of [true, false]) {
      chip.there = there;
      const { picture, go } = stage(), seat = picture.seats[0]!, light = seat.figure.light;
      Object.assign(seat.figure, { light: () => { throw new Error("no such key"); } });
      expect(await go()).toBe(3);
      // The second goes on lighting up.
      expect(picture.seats[1]!.struck.size).toBeGreaterThan(0);
      Object.assign(seat.figure, { light });
    }
    expect(console.error).toHaveBeenCalledTimes(2);
  });
  it("because there is no chip just now: when the music rests there is one", async () => {
    const { draw, by, go } = stage();
    await go(); chip.there = false; for (const f of lost) f();
    expect(await go()).toBe(3); expect(by()).toBeInstanceOf(PlainRenderer);
    chip.there = true; draw(false);
    expect(await go()).toBe(3); expect(by()).toBeInstanceOf(InkRenderer);
    // Where there is none at all nobody goes on asking.
    chip.there = "never"; for (const f of lost) f(); await go(); chip.there = true; draw(false); await go();
    expect(by()).toBeInstanceOf(PlainRenderer);
  });
  it("because the Worker fails while the music rests: the page draws that same picture", async () => {
    chip.there = "never";
    let asked = 0;
    vi.stubGlobal("URL", { createObjectURL: () => "", revokeObjectURL() {} });
    vi.stubGlobal("Worker", class { onmessage = (_: unknown) => {}; onerror = (_: unknown) => {}; constructor() { queueMicrotask(() => this.onmessage({})); } terminate() {} postMessage() { asked++; queueMicrotask(() => this.onerror({ message: "out of memory" })); } });
    const { picture, draw } = stage();
    draw(false); await vi.waitFor(() => expect(picture.arrived).toBe(true), 5000);
    expect([asked, picture.drawn]).toEqual([1, 1]);
  });
  it("because the Worker never says that it can draw: it is ended, and the page draws", async () => {
    chip.there = "never";
    const gone: string[] = [];
    vi.stubGlobal("URL", { createObjectURL: () => "its text", revokeObjectURL: (url: string) => gone.push(url) });
    vi.stubGlobal("Worker", class { terminate() { gone.push("the Worker"); } postMessage() {} });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { picture, draw } = stage();
      draw(false); await vi.advanceTimersByTimeAsync(60_000);
      vi.useRealTimers();
      await vi.waitFor(() => expect(picture.arrived).toBe(true), 5000);
      expect([gone.sort(), picture.drawn]).toEqual([["its text", "the Worker"], 1]);
    } finally { vi.useRealTimers(); }
  });
  it("because others come while the page draws it: nothing is wrong, and the others are drawn", async () => {
    chip.there = "never";
    // Whenever somebody looks at the clock a portion is over.
    let now = performance.now(); const clock = vi.spyOn(performance, "now").mockImplementation(() => (now += 10));
    const { picture, draw } = stage();
    draw(false); await new Promise((on) => setTimeout(on, 100)); expect(picture.drawn).toBe(0);
    picture.setPlayers(band(56), false); clock.mockRestore();
    await vi.waitFor(() => { draw(false); expect(picture.drawn).toBe(1); }, 5000);
    expect(console.error).not.toHaveBeenCalled();
  });
  it("because somebody leaves the page while it is being made: it is there when they come back", async () => {
    chip.there = "never";
    const { picture, draw, go } = stage(), later = () => new Promise((on) => setTimeout(on, 20));
    await go(1, false); while (picture.moving) { draw(false); await later(); }
    const { drawn } = picture, elsewhere = () => picture.draw({ t: 0.1, running: false, begun: true, waiting: false });
    elsewhere(); picture.leave(); await later(); expect(picture.drawn).toBe(drawn);
    elsewhere(); await vi.waitFor(() => expect(picture.drawn).toBe(drawn + 1), 5000);
  });
  it("whoever rests gives back what draws, a chip or none, and has it again for the next picture", async () => {
    for (const there of [true, false]) {
      chip.there = there;
      const { picture, by, go } = stage(); await go(); await go(1, false);
      const left = picture.idle(); expect(left).toBeLessThan(60_000); expect(by()).not.toBeNull();
      const now = performance.now(), later = vi.spyOn(performance, "now").mockReturnValue(now + left); expect(picture.idle()).toBe(Infinity); expect(by()).toBeNull(); later.mockRestore();
      expect(await go()).toBe(3); expect(by()).not.toBeNull();
    }
  });
});
