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
  madeWithin: (_cm, make) => make(),
};
const page = globalThis as Record<symbol, unknown>;
const [ours, npm] = ["music-studio.linxule.com", "unpkg.com"] as const;

let loader: FiguresFetched;
let asked: { src: string; integrity: string; crossOrigin: string }[];
let activeElements: Set<{ remove: ReturnType<typeof vi.fn> }>;
let loaded: (() => void) | null;
let answers: Record<string, { after: number; ok: boolean; empty?: boolean }[]>;

beforeEach(async () => {
  vi.useFakeTimers();
  delete page[STAGE_FIGURES_HERE];
  asked = [];
  activeElements = new Set();
  answers = {};
  loaded = null;
  vi.stubGlobal("location", { href: "https://x.test/widgets/mcp-app.html", pathname: "/widgets/mcp-app.html", origin: "https://x.test" });
  vi.stubGlobal("addEventListener", (_: string, f: () => void) => void (loaded = f));
  vi.stubGlobal("removeEventListener", () => {});
  vi.stubGlobal("document", {
    readyState: "complete",
    createElement: () => {
      const told: Record<string, () => void> = {};
      const node = {
        told,
        remove: vi.fn(() => {
          activeElements.delete(node);
        }),
        addEventListener: (what: string, f: () => void) => void (told[what] = f),
      };
      return node;
    },
    head: {
      append(node: (typeof asked)[0] & { told: Record<string, () => void>; remove: ReturnType<typeof vi.fn> }) {
        const { told, src, integrity, crossOrigin } = node;
        activeElements.add(node);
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

  it("removes stalled script tags on timeout across repeated retries without leaking DOM nodes", async () => {
    // Neither source answers — every attempt hits the 60s patience timeout.
    for (let cycle = 0; cycle < 3; cycle++) {
      const p = loader.ensureStageFigures();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await p).toBe(false);
      expect(activeElements.size).toBe(0);
    }
    expect(asked).toHaveLength(6);
    expect(activeElements.size).toBe(0);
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

  it("clears .under/.coming clipping on failed figure load so names remain visible in words, and retries on toggle (#8)", async () => {
    vi.useRealTimers();
    let failLoad = true;
    const ensureStageFigures = vi.fn(async () => !failLoad);
    const prepareStageFigures = vi.fn();

    vi.stubGlobal("FontFace", class { async load() {} });
    vi.stubGlobal("document", { fonts: { add() {} } });
    vi.stubGlobal("requestAnimationFrame", () => 1);

    vi.resetModules();
    vi.doMock("../src/stage/instruments", async (original) => ({
      ...(await original<typeof import("../src/stage/instruments")>()),
      stageFiguresReady: () => !failLoad,
      ensureStageFigures,
      prepareStageFigures,
      keyOf: () => "grand:60:72",
    }));

    const { StageView } = await import("../src/stage/stage-view");
    const makeClassList = () => {
      const set = new Set<string>();
      return {
        contains: (c: string) => set.has(c),
        toggle: (c: string, force?: boolean) => {
          const next = force === undefined ? !set.has(c) : Boolean(force);
          if (next) set.add(c);
          else set.delete(c);
          return next;
        },
      };
    };
    const item = { dataset: { who: "voice 1" }, offsetWidth: 80, children: [], style: { visibility: "hidden", left: "" } };
    const who = { classList: makeClassList(), children: [item] };
    const room = { hidden: false, classList: makeClassList(), append: vi.fn() };
    const words = { prepend: vi.fn() };
    const picture = {
      seats: [],
      canvas: { clientWidth: 600 },
      prepare: vi.fn(),
      leave: vi.fn(),
      footOf: () => null,
      seating: vi.fn(function* () {
        yield;
        return { band: "b", plays: [], figures: [], places: [], rows: 1, wide: 2 };
      }),
    };
    const view = Object.assign(Object.create(StageView.prototype), {
      el: { hidden: false },
      room,
      who,
      words,
      feet: [],
      picture,
      host: { position: () => ({ running: false }), sight: { away: false } },
      signature: "",
      coming: null,
      renamed: undefined,
      fifths: undefined,
      lookahead: 0.45,
      making: false,
      pendingJoin: null,
      stays: () => true,
      rest: vi.fn(),
      wake: vi.fn(),
      letters: vi.fn(),
      setJoined: vi.fn(),
      releaseAll: vi.fn(),
      arrive: vi.fn(),
      caption() {
        StageView.prototype["underEach"].call(this);
      },
    });

    view.setPlayers([samplePlayer], "Tune");
    // While loading, underEach() puts who inside room with .under + .coming
    view.caption();
    expect(who.classList.contains("under")).toBe(true);
    expect(who.classList.contains("coming")).toBe(true);

    // Once ensureStageFigures() fails, coming.failed clears .under/.coming and moves who back to words
    await vi.waitFor(() => expect(view.coming.failed).toBe(true));
    expect(who.classList.contains("under")).toBe(false);
    expect(who.classList.contains("coming")).toBe(false);
    expect(room.classList.contains("named")).toBe(false);
    expect(words.prepend).toHaveBeenCalledWith(who);
    expect(item.style.visibility).toBe("");

    // Toggling Stage off and back on clears failed and retries cleanly
    failLoad = false;
    view.setVisible(false);
    view.setVisible(true);
    expect(view.coming.failed).toBe(false);
    await vi.waitFor(() => expect(view.arrive).toHaveBeenCalledOnce());
  });

  it("retains pending Play Along join target during initial figures load and applies it in arrive() (#9)", async () => {
    vi.useRealTimers();
    let ready = false;
    let resolveLoad!: (ok: boolean) => void;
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
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("navigator", { userActivation: { isActive: false } });

    vi.resetModules();
    vi.doMock("../src/stage/instruments", async (original) => ({
      ...(await original<typeof import("../src/stage/instruments")>()),
      stageFiguresReady: () => ready,
      ensureStageFigures,
      prepareStageFigures: vi.fn(),
      keyOf: () => "grand:60:72",
    }));

    const { StageView } = await import("../src/stage/stage-view");
    const joinedCalls: Array<Player | null> = [];
    const seat = { player: samplePlayer };
    const picture = {
      seats: [] as Array<{ player: Player }>,
      sight: { seats: [] as Array<{ player: Player }> },
      yours: null as string | null,
      prepare: vi.fn(),
      setPlayers: vi.fn(() => {
        picture.seats = [seat];
      }),
      seating: vi.fn(function* () {
        yield;
        return { band: "b", plays: [], figures: [], places: [], rows: 1, wide: 2 };
      }),
      press: vi.fn(),
      goOn: vi.fn(),
    };
    const view = Object.assign(Object.create(StageView.prototype), {
      el: { hidden: false, focus: vi.fn() },
      room: { hidden: false },
      picture,
      host: {
        position: () => ({ running: false }),
        sight: { away: false },
        canJoin: () => true,
        join: (p: Player | null) => joinedCalls.push(p),
      },
      signature: "",
      title: "",
      coming: null,
      renamed: undefined,
      fifths: undefined,
      lookahead: 0.45,
      making: false,
      focus: null,
      joined: null,
      pendingJoin: null,
      held: new Map(),
      downs: new Map(),
      caption: vi.fn(),
      letters: vi.fn(),
      turned: vi.fn(),
      warmWindow: vi.fn(),
      aim: vi.fn(),
      look: vi.fn(),
      wake: vi.fn(),
      releaseAll: vi.fn(),
      setFocus: vi.fn(function (this: { focus: string | null }, id: string | null) {
        this.focus = id;
      }),
      seatOf(id: string | null) {
        return picture.seats.find((s) => s.player.id === id);
      },
    });

    view.setPlayers([samplePlayer], "Tune");
    // Click "Play along" while figures are still loading
    view.setJoined("voice 1");
    expect(view.joinedPart).toBeNull();
    expect(joinedCalls).toEqual([]);

    // Wait for make() to reach ensureStageFigures(), then resolve -> arrive() applies the pending join automatically
    await vi.waitFor(() => expect(ensureStageFigures).toHaveBeenCalledOnce());
    resolveLoad(true);
    await vi.waitFor(() => expect(view.joinedPart).toBe("voice 1"));
    expect(joinedCalls).toEqual([samplePlayer]);
    expect(picture.yours).toBe("voice 1");
  });

  it("cancels pending figure seating when dispose() runs before the script resolves (#10)", async () => {
    vi.useRealTimers();
    let ready = false;
    let resolveLoad!: (ok: boolean) => void;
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
    vi.stubGlobal("requestAnimationFrame", () => 1);

    vi.resetModules();
    vi.doMock("../src/stage/instruments", async (original) => ({
      ...(await original<typeof import("../src/stage/instruments")>()),
      stageFiguresReady: () => ready,
      ensureStageFigures,
      prepareStageFigures: vi.fn(),
      keyOf: () => "grand:60:72",
    }));

    const { StageView } = await import("../src/stage/stage-view");
    const seating = vi.fn();
    const arrive = vi.fn();
    const picture = { seats: [], prepare: vi.fn(), leave: vi.fn(), seating };
    const view = Object.assign(Object.create(StageView.prototype), {
      el: { hidden: false },
      room: { hidden: false },
      picture,
      host: { position: () => ({ running: false }), sight: { away: false } },
      signature: "",
      coming: null,
      renamed: undefined,
      fifths: undefined,
      lookahead: 0.45,
      making: false,
      pendingJoin: null,
      noticeTimer: 0,
      sized: { disconnect: vi.fn() },
      rest: vi.fn(),
      caption: vi.fn(),
      setJoined: vi.fn(),
      releaseAll: vi.fn(),
      arrive,
    });

    view.setPlayers([samplePlayer], "Tune");
    await vi.waitFor(() => expect(ensureStageFigures).toHaveBeenCalledOnce());

    // Widget tears down before the network script settles
    view.dispose();
    expect(view.coming).toBeNull();
    expect(view.sized.disconnect).toHaveBeenCalledOnce();

    resolveLoad(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(seating).not.toHaveBeenCalled();
    expect(arrive).not.toHaveBeenCalled();
  });

  it("remaps pendingJoin inside setPlayers without re-applying an earlier rename map to a newly added player (#7)", async () => {
    vi.useRealTimers();
    let ready = false;
    let resolveLoad!: (ok: boolean) => void;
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
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("navigator", { userActivation: { isActive: false } });

    vi.resetModules();
    vi.doMock("../src/stage/instruments", async (original) => ({
      ...(await original<typeof import("../src/stage/instruments")>()),
      stageFiguresReady: () => ready,
      ensureStageFigures,
      prepareStageFigures: vi.fn(),
      keyOf: (p: Player) => `${p.program}:${p.id}`,
    }));

    const { StageView } = await import("../src/stage/stage-view");
    const joinedCalls: Array<Player | null> = [];
    const piano1: Player = { ...samplePlayer, id: "piano grand", program: 0, label: "Piano" };
    const violin: Player = { ...samplePlayer, id: "lead 40", program: 40, label: "Violin" };
    const piano2: Player = { ...samplePlayer, id: "piano grand", program: 0, label: "Piano 2", seat: 1 };
    const picture = {
      seats: [] as Array<{ player: Player }>,
      sight: { seats: [] as Array<{ player: Player }> },
      yours: null as string | null,
      prepare: vi.fn(),
      setPlayers: vi.fn((players: readonly Player[]) => {
        picture.seats = players.map((player) => ({ player }));
      }),
      seating: vi.fn(function* () {
        yield;
        return { band: "b", plays: [], figures: [], places: [], rows: 1, wide: 2 };
      }),
      press: vi.fn(),
      goOn: vi.fn(),
    };
    const view = Object.assign(Object.create(StageView.prototype), {
      el: { hidden: false, focus: vi.fn() },
      room: { hidden: false },
      picture,
      host: {
        position: () => ({ running: false }),
        sight: { away: false },
        canJoin: () => true,
        join: (p: Player | null) => joinedCalls.push(p),
      },
      signature: "",
      title: "",
      coming: null,
      renamed: undefined,
      fifths: undefined,
      lookahead: 0.45,
      making: false,
      focus: null,
      joined: null,
      pendingJoin: null,
      held: new Map(),
      downs: new Map(),
      caption: vi.fn(),
      letters: vi.fn(),
      turned: vi.fn(),
      warmWindow: vi.fn(),
      aim: vi.fn(),
      look: vi.fn(),
      wake: vi.fn(),
      releaseAll: vi.fn(),
      setFocus: vi.fn(function (this: { focus: string | null }, id: string | null) {
        this.focus = id;
      }),
      seatOf(id: string | null) {
        return picture.seats.find((s) => s.player.id === id);
      },
    });

    // Initial piano, then replaced by violin (renamed "piano grand" -> "lead 40") plus a brand-new "piano grand"
    view.setPlayers([piano1], "Tune");
    view.setPlayers([violin, piano2], "Tune", undefined, new Map([["piano grand", "lead 40"]]));
    // User clicks Play Along targeting the new "piano grand" BEFORE figures load
    view.setJoined("piano grand");

    await vi.waitFor(() => expect(ensureStageFigures).toHaveBeenCalled());
    resolveLoad(true);
    await vi.waitFor(() => expect(view.joinedPart).toBe("piano grand"));
    expect(joinedCalls.map((p) => p?.id)).toEqual(["piano grand"]);
  });

  it("clears pendingJoin before calling arrive() on setJoined(null) so unjoining never fires a spurious join/focus (#8)", async () => {
    vi.useRealTimers();
    let ready = false;
    vi.stubGlobal("FontFace", class { async load() {} });
    vi.stubGlobal("document", { fonts: { add() {} } });
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("navigator", { userActivation: { isActive: false } });

    vi.resetModules();
    vi.doMock("../src/stage/instruments", async (original) => ({
      ...(await original<typeof import("../src/stage/instruments")>()),
      stageFiguresReady: () => ready,
      ensureStageFigures: vi.fn(() => new Promise<boolean>(() => {})),
      prepareStageFigures: vi.fn(),
      keyOf: () => "grand:60:72",
    }));

    const { StageView } = await import("../src/stage/stage-view");
    const joinedCalls: Array<Player | null> = [];
    const focusCalls: Array<string | null> = [];
    const picture = {
      seats: [] as Array<{ player: Player }>,
      sight: { seats: [] as Array<{ player: Player }> },
      yours: null as string | null,
      prepare: vi.fn(),
      setPlayers: vi.fn((players: readonly Player[]) => {
        picture.seats = players.map((player) => ({ player }));
      }),
      seating: vi.fn(function* () {
        yield;
        return { band: "b", plays: [], figures: [], places: [], rows: 1, wide: 2 };
      }),
      press: vi.fn(),
      goOn: vi.fn(),
    };
    const view = Object.assign(Object.create(StageView.prototype), {
      el: { hidden: false, focus: vi.fn() },
      room: { hidden: false },
      picture,
      host: {
        position: () => ({ running: false }),
        sight: { away: false },
        canJoin: () => true,
        join: (p: Player | null) => joinedCalls.push(p),
      },
      signature: "",
      title: "",
      coming: null,
      renamed: undefined,
      fifths: undefined,
      lookahead: 0.45,
      making: false,
      focus: null,
      joined: null,
      pendingJoin: null,
      held: new Map(),
      downs: new Map(),
      caption: vi.fn(),
      letters: vi.fn(),
      turned: vi.fn(),
      warmWindow: vi.fn(),
      aim: vi.fn(),
      look: vi.fn(),
      wake: vi.fn(),
      releaseAll: vi.fn(),
      setFocus: vi.fn(function (this: { focus: string | null }, id: string | null) {
        focusCalls.push(id);
        this.focus = id;
      }),
      seatOf(id: string | null) {
        return picture.seats.find((s) => s.player.id === id);
      },
    });

    // Queue pendingJoin while pack is loading, then pack becomes ready while seating is still pending
    view.setPlayers([samplePlayer], "Tune");
    view.setJoined("voice 1");
    ready = true;

    // Unjoin before seating finishes -> must NOT call host.join(samplePlayer) or setFocus("voice 1")
    view.setJoined(null);
    expect(joinedCalls).toEqual([]);
    expect(focusCalls).toEqual([]);
    expect(view.joinedPart).toBeNull();
    expect(view.focus).toBeNull();
  });
});
