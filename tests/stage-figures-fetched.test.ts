import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STAGE_FIGURES_FILE, STAGE_FIGURES_INTEGRITY } from "../src/generated/stage-figures-file";
import { STAGE_FIGURES_HERE, type StageFiguresPack } from "../src/stage/here";
import type { Player } from "../src/stage/stage-model";
import { VERSION } from "../src/version";

type FiguresFetched = typeof import("../src/stage/figures-fetched");
const fakePack: StageFiguresPack = {
  instruments: [],
  sections: [44, 45, 48, 49, 50, 51],
  sectionOf: () => "violin",
  brassOf: () => "trumpet",
};
const page = globalThis as Record<symbol, unknown>;
const [ours, npm] = ["music-studio.linxule.com", "unpkg.com"] as const;

let loader: FiguresFetched;
let asked: { src: string; integrity: string; crossOrigin: string }[];
let loaded: (() => void) | null;
let answers: Record<string, { after: number; ok: boolean; empty?: boolean }[]>;

beforeEach(async () => {
  vi.useFakeTimers();
  delete page[STAGE_FIGURES_HERE];
  asked = [];
  answers = {};
  loaded = null;
  vi.stubGlobal("location", { href: "https://x.test/widgets/mcp-app.html", pathname: "/widgets/mcp-app.html", origin: "https://x.test" });
  vi.stubGlobal("addEventListener", (_: string, f: () => void) => void (loaded = f));
  vi.stubGlobal("document", {
    readyState: "complete",
    createElement: () => {
      const told: Record<string, () => void> = {};
      return { told, remove: vi.fn(), addEventListener: (what: string, f: () => void) => void (told[what] = f) };
    },
    head: {
      append({ told, src, integrity, crossOrigin }: (typeof asked)[0] & { told: Record<string, () => void> }) {
        asked.push({ src, integrity, crossOrigin });
        const answer = answers[new URL(src).hostname]?.shift();
        if (answer) {
          setTimeout(() => {
            if (answer.ok && !answer.empty) page[STAGE_FIGURES_HERE] = fakePack;
            told[answer.ok ? "load" : "error"]!();
          }, answer.after);
        }
      },
    },
  });
  vi.resetModules();
  loader = await import("../src/stage/figures-fetched");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.doUnmock("../src/stage/instruments");
  delete page[STAGE_FIGURES_HERE];
});

describe("src/stage/figures-fetched", () => {
  it("fetches from Worker then unpkg with exact SRI integrity", async () => {
    answers = { [ours]: [{ after: 10, ok: false }], [npm]: [{ after: 10, ok: true }] };
    const p = loader.ensureStageFigures();
    await vi.advanceTimersByTimeAsync(100);
    expect(await p).toBe(true);
    expect(loader.stageFiguresReady()).toBe(true);
    expect(loader.getLoadedFigures()).toBe(fakePack);
    expect(asked).toEqual(
      [
        `https://${ours}/engine/${STAGE_FIGURES_FILE}`,
        `https://${npm}/mcp-music-studio@${VERSION}/dist/engine/${STAGE_FIGURES_FILE}`,
      ].map((src) => ({ src, integrity: STAGE_FIGURES_INTEGRITY, crossOrigin: "anonymous" })),
    );
  });

  it("fetches from same origin when hosted under /widget/sheet", async () => {
    vi.stubGlobal("location", { href: "https://lab.test/widget/sheet", pathname: "/widget/sheet", origin: "https://lab.test" });
    vi.resetModules();
    loader = await import("../src/stage/figures-fetched");
    answers = { "lab.test": [{ after: 10, ok: true }] };
    const p = loader.ensureStageFigures();
    await vi.advanceTimersByTimeAsync(50);
    expect(await p).toBe(true);
    expect(asked[0]?.src).toBe(`https://lab.test/engine/${STAGE_FIGURES_FILE}`);
  });

  it("resolves immediately with zero fetches when inlined by wholePage()", async () => {
    page[STAGE_FIGURES_HERE] = fakePack;
    expect(loader.stageFiguresReady()).toBe(true);
    loader.prepareStageFigures();
    expect(await loader.ensureStageFigures()).toBe(true);
    expect(asked).toEqual([]);
  });

  it("resolves false without throwing when offline or CSP-blocked, and retries cleanly on the next call", async () => {
    answers = {
      [ours]: [{ after: 10, ok: false }, { after: 10, ok: true }],
      [npm]: [{ after: 10, ok: false }],
    };
    const first = loader.ensureStageFigures();
    await vi.advanceTimersByTimeAsync(100);
    expect(await first).toBe(false);
    expect(loader.stageFiguresReady()).toBe(false);

    const second = loader.ensureStageFigures();
    await vi.advanceTimersByTimeAsync(100);
    expect(await second).toBe(true);
    expect(loader.stageFiguresReady()).toBe(true);
  });

  it("waits for window load before injecting script tag", async () => {
    Object.assign(document, { readyState: "interactive" });
    answers = { [ours]: [{ after: 10, ok: true }] };
    const p = loader.ensureStageFigures();
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked).toEqual([]);
    loaded!();
    await vi.advanceTimersByTimeAsync(20);
    expect(await p).toBe(true);
  });
});

describe("StageView deferred figures loading", () => {
  const samplePlayer: Player = {
    id: "voice 1",
    program: 0,
    label: "Piano",
    named: true,
    notes: [],
    low: 60,
    high: 72,
    longest: 1,
    parts: ["voice 1"],
    seat: 0,
  };

  it("reserves caption on frame 1 without calling keyOf, prepares WebGL alongside fetch, then seats when ready", async () => {
    vi.useRealTimers();
    let ready = false;
    let resolveLoad!: (ok: boolean) => void;
    const keyOf = vi.fn(() => "grand:60:72");
    const prepareStageFigures = vi.fn();
    const ensureStageFigures = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveLoad = (ok) => {
            ready = ok;
            resolve(ok);
          };
        }),
    );

    vi.stubGlobal("FontFace", class { async load() {} });
    vi.stubGlobal("document", { fonts: { add() {} } });
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });

    vi.resetModules();
    vi.doMock("../src/stage/instruments", async (original) => ({
      ...(await original<typeof import("../src/stage/instruments")>()),
      stageFiguresReady: () => ready,
      ensureStageFigures,
      prepareStageFigures,
      keyOf,
    }));

    const { StageView } = await import("../src/stage/stage-view");
    const caption = vi.fn();
    const arrive = vi.fn();
    const seating = vi.fn(function* () {
      yield;
      return { band: "b", plays: [], figures: [], places: [], rows: 1, wide: 2 };
    });
    const picture = { seats: [], prepare: vi.fn(), seating };
    const view = Object.assign(Object.create(StageView.prototype), {
      el: { hidden: true },
      room: { hidden: false },
      picture,
      host: { position: () => ({ running: false }), sight: { away: false } },
      signature: "",
      coming: null,
      renamed: undefined,
      fifths: undefined,
      lookahead: 0.45,
      making: false,
      caption,
      arrive,
    });

    view.setPlayers([samplePlayer], "Tune");

    // Frame 1: keyOf was NOT called, caption was queued via rAF, prepareStageFigures started fetch
    expect(keyOf).not.toHaveBeenCalled();
    expect(prepareStageFigures).toHaveBeenCalledOnce();
    expect(view.coming.signature).toContain('"?pending"');
    expect(rafCallbacks).toHaveLength(1);
    rafCallbacks[0]!(0);
    expect(caption).toHaveBeenCalledOnce();

    // Wait for `others()` so make() reaches `picture.prepare()` and `ensureStageFigures()`
    await vi.waitFor(() => expect(ensureStageFigures).toHaveBeenCalledOnce());
    expect(picture.prepare).toHaveBeenCalledOnce();
    expect(seating).not.toHaveBeenCalled();

    // Complete script load: real signature computed via keyOf, seating runs, arrive called
    resolveLoad(true);
    await vi.waitFor(() => expect(arrive).toHaveBeenCalledOnce());
    expect(keyOf).toHaveBeenCalledOnce();
    expect(view.coming.signature).toContain("grand:60:72");
    expect(view.coming.signature).not.toContain('"?pending"');
    expect(seating).toHaveBeenCalledOnce();
  });

  it("fails silently when offline/CSP blocks the figures pack without crashing or seating", async () => {
    vi.useRealTimers();
    const keyOf = vi.fn(() => "grand:60:72");
    const prepareStageFigures = vi.fn();
    const ensureStageFigures = vi.fn(async () => false);

    vi.stubGlobal("FontFace", class { async load() {} });
    vi.stubGlobal("document", { fonts: { add() {} } });
    vi.stubGlobal("requestAnimationFrame", () => 1);

    vi.resetModules();
    vi.doMock("../src/stage/instruments", async (original) => ({
      ...(await original<typeof import("../src/stage/instruments")>()),
      stageFiguresReady: () => false,
      ensureStageFigures,
      prepareStageFigures,
      keyOf,
    }));

    const { StageView } = await import("../src/stage/stage-view");
    const arrive = vi.fn();
    const seating = vi.fn();
    const picture = { seats: [], prepare: vi.fn(), seating };
    const view = Object.assign(Object.create(StageView.prototype), {
      el: { hidden: true },
      room: { hidden: true },
      picture,
      host: { position: () => ({ running: false }), sight: { away: false } },
      signature: "",
      coming: null,
      renamed: undefined,
      fifths: undefined,
      lookahead: 0.45,
      making: false,
      caption: vi.fn(),
      letters: vi.fn(),
      wake: vi.fn(),
      arrive,
    });

    view.setPlayers([samplePlayer], "Tune");
    await vi.waitFor(() => expect(ensureStageFigures).toHaveBeenCalledOnce());
    // Give make() a tick to settle
    await new Promise((r) => setTimeout(r, 20));
    expect(keyOf).not.toHaveBeenCalled();
    expect(seating).not.toHaveBeenCalled();
    expect(arrive).not.toHaveBeenCalled();

    // Toggling Stage visible calls prepareStageFigures() when not ready yet
    view.setVisible(true);
    expect(prepareStageFigures).toHaveBeenCalledOnce();
  });
});
