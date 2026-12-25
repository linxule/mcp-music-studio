/**
 * @file Behavioral, state-transition, and property-based tests for the sheet music
 * widget's pure controllers (`src/sheet/lifecycle-controller.ts` and
 * `src/sheet/playback-controller.ts`).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { parseSync } from "vite";
import { describe, expect, it } from "vitest";
import { INSTRUMENTS } from "../src/music-logic";
import { arrange } from "../src/score/arrange";
import { ratio } from "../src/score/ratio";
import { readScore } from "../src/score/read";
import {
  LOWEST_FOR_A_BAND,
  MOST_REMEMBERED,
  WITHOUT_BAND_KEY,
  createSheetLifecycleController,
  parseStudioWishOverrides,
  resolveStudioRate,
  scriptForAbc,
} from "../src/sheet/lifecycle-controller";
import {
  FASTEST,
  LOAD_FAILED,
  PACE_STEP,
  SLOWEST,
  clampPace,
  createSheetPlaybackController,
  hasLeftRoom,
  isBeatNote,
  problemsIn,
  stepPace,
  unheard,
} from "../src/sheet/playback-controller";
import type { KeyValueStore } from "../src/view-memory";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function memoryStore(): KeyValueStore & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const scoreOf = (body: string, head = "") =>
  readScore(`X:1\nT:Morning Tune\nM:4/4\nL:1/4\nQ:1/4=120\n${head}K:C\n${body}\n`);

const FORBIDDEN_DOM_GLOBALS = new Set([
  "window",
  "document",
  "HTMLElement",
  "SVGElement",
  "AudioContext",
  "CSS",
  "Highlight",
  "Range",
  "ResizeObserver",
  "localStorage",
  "navigator",
  "screen",
  "innerHeight",
  "matchMedia",
]);

function collectGlobalRefs(code: string, filename: string): string[] {
  const parsed = parseSync(filename, code);
  const hits = new Set<string>();
  function visit(node: unknown, parent: Record<string, unknown> | null): void {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, parent);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (rec.type === "Identifier" && typeof rec.name === "string") {
      if (FORBIDDEN_DOM_GLOBALS.has(rec.name)) {
        const isMemberProp =
          parent?.type === "MemberExpression" &&
          parent.property === node &&
          parent.computed === false &&
          !(
            typeof parent.object === "object" &&
            parent.object !== null &&
            (parent.object as Record<string, unknown>).type === "Identifier" &&
            (parent.object as Record<string, unknown>).name === "globalThis"
          );
        const isObjectKey =
          (parent?.type === "Property" ||
            parent?.type === "PropertyDefinition" ||
            parent?.type === "MethodDefinition" ||
            parent?.type === "TSPropertySignature" ||
            parent?.type === "TSMethodSignature") &&
          parent.key === node &&
          parent.computed === false;
        if (!isMemberProp && !isObjectKey) hits.add(rec.name);
      }
      return;
    }
    for (const [k, v] of Object.entries(rec)) {
      if (k === "start" || k === "end" || k === "loc" || k === "range") continue;
      visit(v, rec);
    }
  }
  visit(parsed.program, null);
  return [...hits].sort();
}

describe("sheet controller DOM-purity & entrypoint top-level state", () => {
  it.each([
    "src/sheet/lifecycle-controller.ts",
    "src/sheet/playback-controller.ts",
  ])("%s references zero browser/DOM globals", (rel) => {
    const code = readFileSync(path.join(ROOT, rel), "utf8");
    expect(collectGlobalRefs(code, rel)).toEqual([]);
  });

  it("src/mcp-app.ts delegates mutable state without top-level `let` sprawl", () => {
    const code = readFileSync(path.join(ROOT, "src/mcp-app.ts"), "utf8");
    const parsed = parseSync("src/mcp-app.ts", code);
    const topLevelLets = (parsed.program.body as unknown as Array<Record<string, unknown>>).filter(
      (stmt) => stmt.type === "VariableDeclaration" && stmt.kind === "let",
    );
    expect(topLevelLets).toEqual([]);
  });
});

describe("SheetLifecycleController", () => {
  it("claims autoplay once per viewUUID across out-of-order results and blocks scroll-back replays", async () => {
    const store = memoryStore();
    const firstMount = createSheetLifecycleController({ storage: () => store });
    const args = { abcNotation: "X:1\nK:C\nCDEF|" };

    // Input arrives before tool result:
    const claimA = firstMount.permitForInput("rpc-1", args, 200)!;
    firstMount.onToolResult({ _meta: { viewUUID: "uuid-alpha" } });
    expect(await claimA).toBe(true);

    // Host tears down and rebuilds widget on scroll-back, delivering result then input (even with a new RPC id):
    const replayMount = createSheetLifecycleController({ storage: () => store });
    replayMount.onToolResult({ _meta: { viewUUID: "uuid-alpha" } });
    const claimReplay = replayMount.permitForInput("rpc-99", args, 200)!;
    expect(await claimReplay).toBe(false);

    // A genuinely new tool call with the same arguments and a fresh viewUUID autoplays:
    replayMount.onToolResult({ _meta: { viewUUID: "uuid-beta" } });
    expect(await replayMount.permitForInput("rpc-1", args, 200)).toBe(true);
  });

  it("falls back to toolInfo.id + digest on timeout, remembers late viewUUID, and keeps FIFO pairing under autoplay: false", async () => {
    const store = memoryStore();
    const lifecycle = createSheetLifecycleController({ storage: () => store });
    const args = { abcNotation: "X:1\nK:G\nGABc|" };

    // Result takes longer than waitMs: fallback grants first mount, and late viewUUID is still recorded.
    const claimTimedOut = lifecycle.claimInput("call-7", args, 5);
    expect(await claimTimedOut).toBe(true);
    lifecycle.onToolResult({ _meta: { viewUUID: "late-uuid" } });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const rebuilt = createSheetLifecycleController({ storage: () => store });
    rebuilt.onToolResult({ _meta: { viewUUID: "late-uuid" } });
    expect(await rebuilt.claimInput("call-other", args, 50)).toBe(false);

    // Share-host `autoplay: false` returns null permit BUT consumes its paired result slot:
    const shareArgs = { abcNotation: "X:1\nK:D\nDEFG|", autoplay: false };
    expect(rebuilt.permitForInput("share-1", shareArgs, 50)).toBeNull();
    rebuilt.onToolResult({ _meta: { viewUUID: "share-uuid" } });

    // Next normal call must NOT inherit `share-uuid`; it pairs with `next-uuid`:
    const nextClaim = rebuilt.permitForInput("call-next", args, 50)!;
    rebuilt.onToolResult({ _meta: { viewUUID: "next-uuid" } });
    expect(await nextClaim).toBe(true);
  });

  it("gates delayed autoplay when intent changes, user presses Play/Pause, or widget tears down", () => {
    const lifecycle = createSheetLifecycleController({ storage: () => null });
    const prepared = lifecycle.prepareInput({ abcNotation: "X:1\nK:C\nCDEF|" });
    expect(prepared.ok).toBe(true);
    expect(lifecycle.canAutoplay(prepared.mine, 2, 2)).toBe(true);
    // User clicked Play/Pause while score was engraving:
    expect(lifecycle.canAutoplay(prepared.mine, 2, 3)).toBe(false);
    // Newer intent superseded this call:
    const newer = lifecycle.beginIntent();
    expect(lifecycle.canAutoplay(prepared.mine, 2, 2)).toBe(false);
    expect(lifecycle.canAutoplay(newer, 2, 2)).toBe(true);
    // Teardown invalidates everything:
    lifecycle.teardown();
    expect(lifecycle.disposed).toBe(true);
    expect(lifecycle.isCurrent(newer)).toBe(false);
    expect(lifecycle.canAutoplay(newer, 2, 2)).toBe(false);
  });

  it("teardown leaves a pending autoplay claim unresolved, so a UUID-less remount of the same call still autoplays", async () => {
    const store = memoryStore();
    const args = { abcNotation: "X:1\nK:C\nCDEF|" };
    const first = createSheetLifecycleController({ storage: () => store });
    void first.claimInput("call-1", args, 200);
    first.teardown();
    await new Promise((r) => setTimeout(r, 0));
    expect(store.data.size).toBe(0);

    const remount = createSheetLifecycleController({ storage: () => store });
    expect(await remount.claimInput("call-1", args, 10)).toBe(true);
  });

  it("streams partial inputs, salvages playable K:-complete drafts on cancel, and abandons pending viewUUIDs", async () => {
    const store = memoryStore();
    const lifecycle = createSheetLifecycleController({ storage: () => store });

    // A pending claim before cancel must not steal the post-cancel tool call's viewUUID:
    const orphanedClaim = lifecycle.claimInput("cancelled-rpc", { abcNotation: "X:1\nK:C\nC4|" }, 5000);

    // Partial chunk 1: header still incomplete (no newline after K: yet)
    const p1 = lifecycle.onPartialInput(
      { title: "  Waltz Sketch  ", style: "waltz", abcNotation: "X:1\nM:3/4\nK:F" },
      "",
    );
    expect(p1).toEqual({
      startedWriting: true,
      writingIntent: lifecycle.intent,
      titleChanged: true,
      abc: "X:1\nM:3/4\nK:F",
      readyToDraft: false,
    });
    expect(lifecycle.toolTitle).toBe("Waltz Sketch");

    // Partial chunk 2: K: line closed and bars arrive
    const fullDraft = "X:1\nM:3/4\nK:F\nFGA|c2A|";
    const p2 = lifecycle.onPartialInput(
      { title: "Waltz Sketch", style: "waltz", swing: 62, abcNotation: fullDraft },
      p1.abc!,
    );
    expect(p2.startedWriting).toBe(false);
    expect(p2.writingIntent).toBe(p1.writingIntent);
    expect(p2.readyToDraft).toBe(true);

    // Duplicate partial text is a no-op for redrawing while keeping draft settings:
    const p3 = lifecycle.onPartialInput(
      { title: "Waltz Sketch", style: "waltz", swing: 62, abcNotation: fullDraft },
      fullDraft,
    );
    expect(p3.abc).toBeNull();
    expect(p3.readyToDraft).toBe(false);

    // Cancel salvages the playable draft with its style & swing settings:
    const cancelled = lifecycle.cancelTool("user pressed stop", fullDraft);
    expect(cancelled.message).toBe("Composition cancelled (user pressed stop).");
    expect(cancelled.salvagedArgs).toEqual({
      title: "Waltz Sketch",
      style: "waltz",
      swing: 62,
      abcNotation: fullDraft,
    });
    expect(lifecycle.isCurrent(p2.writingIntent)).toBe(false);

    // Orphaned claim resolved immediately (abandoned), so next tool result pairs cleanly with the next call:
    await orphanedClaim;
    const postCancelClaim = lifecycle.claimInput("fresh-rpc", { abcNotation: "X:1\nK:Am\nAce|" }, 50);
    lifecycle.onToolResult({ _meta: { viewUUID: "already-played-Check" } });
    expect(await postCancelClaim).toBe(true);
  });

  it("refuses to salvage incomplete partial drafts or partials superseded by a user edit", () => {
    const lifecycle = createSheetLifecycleController({ storage: () => null });
    lifecycle.onPartialInput({ style: "jazz", abcNotation: "X:1\nT:Unfinished" }, "");
    expect(lifecycle.cancelTool(undefined, "X:1\nT:Unfinished")).toEqual({
      salvagedArgs: null,
      message: "Composition cancelled.",
    });

    // Now reach K:, then simulate a user edit (`beginIntent`) before late `ontoolcancelled`:
    lifecycle.onPartialInput({ style: "jazz", abcNotation: "X:1\nK:C\nCDEF|" }, "");
    lifecycle.beginIntent();
    expect(lifecycle.cancelTool("late", "X:1\nK:C\nCDEF|G4|").salvagedArgs).toBeNull();
  });

  it("normalizes instrument, style, tempo, swing, drumIntro, transpose, voice overrides, and studio state", () => {
    const store = memoryStore();
    const lifecycle = createSheetLifecycleController({ storage: () => store });

    const missing = lifecycle.prepareInput({ style: "bossa" });
    expect(missing).toMatchObject({
      ok: false,
      style: "bossa",
      error: "No ABC notation provided",
    });

    const prepared = lifecycle.prepareInput({
      title: "  Autumn Leaves  ",
      abcNotation: 'X:1\nT:Ignored Score Title\nM:4/4\nL:1/4\nQ:1/4=90\nK:C\n"Dm7"D E F G|',
      instrument: "Hammond Organ",
      style: "jazz",
      tempo: 132,
      swing: 80, // clamps to 75
      drumIntro: 2.9, // truncates to 2
      transpose: 2, // C -> D
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) throw new Error("expected ok");
    expect(lifecycle.titleFor("Ignored Score Title")).toBe("Autumn Leaves");
    expect(prepared.abc).toContain("Q:1/4=132");
    expect(prepared.abc).toContain("%%transpose 2");
    expect(readScore(prepared.abc).fifths).toBe(2); // C major transposed +2 semitones -> D major (2 sharps)
    expect(readScore(prepared.abc).voices[0]!.notes[0]!.pitches).toEqual([64]); // D4 (62) + 2 -> E4 (64)
    expect(prepared.wishes).toEqual({
      instrument: INSTRUMENTS["Drawbar Organ"],
      override: false,
      style: "jazz",
      swing: 75,
      countIn: 2,
    });

    // Style selector overrides and clears cleanly:
    expect(lifecycle.setStyle("bossa").style).toBe("bossa");
    expect(lifecycle.setStyle("").style).toBeUndefined();
    expect(lifecycle.setStyle("not-a-style").style).toBeUndefined();

    // Per-voice assignment: voice "1" (first) sets primary instrument + override; voice "2" sets `chosen["2"]`:
    lifecycle.setStyle("folk");
    lifecycle.assignVoiceInstruments(["1"], "1", INSTRUMENTS.Violin!);
    lifecycle.assignVoiceInstruments(["2"], "1", INSTRUMENTS.Cello!);
    expect(lifecycle.wishes).toEqual({
      instrument: INSTRUMENTS.Violin,
      override: true,
      chosen: { "2": INSTRUMENTS.Cello! },
      style: "folk",
      swing: 75,
      countIn: 2,
    });

    // Studio snapshot & round-trip helpers:
    expect(lifecycle.studioArgs(prepared.abc)).toEqual({
      abcNotation: prepared.abc,
      title: "Autumn Leaves",
      instrument: "Violin",
      style: "folk",
      swing: 75,
      drumIntro: 2,
    });
    const settings = lifecycle.studioSettings({ room: false, rate: 1.25, loop: true });
    expect(settings).toEqual({
      soundFont: "default",
      room: false,
      instrumentOverride: true,
      warp: 125,
      loop: true,
      instruments: { "2": "Cello" },
    });
    expect(parseStudioWishOverrides(settings)).toEqual({
      override: true,
      chosen: { "2": INSTRUMENTS.Cello! },
    });
    expect(resolveStudioRate({ tempo: 110 }, { warp: 125 })).toBe(1);
    expect(resolveStudioRate({}, { warp: 125 })).toBe(1.25);
  });

  it("handles SoundFont optimistic switching, race invalidation, rollback, and stage memory cap", () => {
    const store = memoryStore();
    const lifecycle = createSheetLifecycleController({ storage: () => store });

    expect(lifecycle.beginSoundFontChange("nonexistent")).toEqual({ valid: false });
    const step1 = lifecycle.beginSoundFontChange("musyngkite");
    expect(step1).toEqual({ valid: true, next: "musyngkite", previous: "default" });
    expect(lifecycle.soundFont).toBe("musyngkite");

    // Failed load reverts when still current:
    expect(lifecycle.revertSoundFont("musyngkite", "default")).toBe(true);
    expect(lifecycle.soundFont).toBe("default");

    // If a second SoundFont was chosen before the first failed, rollback of the stale one is ignored:
    lifecycle.beginSoundFontChange("musyngkite");
    lifecycle.beginSoundFontChange("dry");
    expect(lifecycle.canCommitSoundFont("musyngkite")).toBe(false);
    expect(lifecycle.revertSoundFont("musyngkite", "default")).toBe(false);
    expect(lifecycle.soundFont).toBe("dry");

    // Stage band visibility persistence & MOST_REMEMBERED eviction:
    for (let i = 0; i < MOST_REMEMBERED + 5; i++) {
      lifecycle.rememberBandVisible(false, `piece-${i}`);
    }
    const kept = JSON.parse(store.getItem(WITHOUT_BAND_KEY)!) as string[];
    expect(kept).toHaveLength(MOST_REMEMBERED);
    expect(kept[0]).toBe("piece-5");
    lifecycle.rememberBandVisible(true, "piece-104");
    expect(lifecycle.withoutBand()).not.toContain("piece-104");

    expect(scriptForAbc("T:さくら")).toBe("ja");
    expect(scriptForAbc("T:아리랑")).toBe("ko");
    expect(scriptForAbc("T:Greensleeves")).toBe("");
  });

  it("computes host-context updates, display-mode transitions, and short-frame band thresholds", () => {
    const lifecycle = createSheetLifecycleController({ storage: () => null });

    // Default inline flow layout on a 1000px screen -> 700px maxHeight, not short:
    expect(lifecycle.computeFrameLayout(undefined, 1000, 600)).toEqual({
      size: { mode: "flow", maxHeight: 700 },
      short: false,
      fullscreen: false,
      displayMode: "inline",
    });

    // Fixed short container (< LOWEST_FOR_A_BAND = 340) marks `short: true`:
    expect(
      lifecycle.computeFrameLayout(
        { containerDimensions: { height: 300 } },
        1000,
        LOWEST_FOR_A_BAND - 20,
      ),
    ).toEqual({
      size: { mode: "fill", height: null },
      short: true,
      fullscreen: false,
      displayMode: "inline",
    });

    // Host context update:
    const ctxUpdate = lifecycle.applyHostContext({
      displayMode: "fullscreen",
      availableDisplayModes: ["inline"],
      safeAreaInsets: { top: 44, right: 0, bottom: 34, left: 0 },
    });
    expect(ctxUpdate).toEqual({
      displayMode: "fullscreen",
      offerWindow: false,
      safeAreaInsets: { top: 44, right: 0, bottom: 34, left: 0 },
      needsRefit: true,
    });
    expect(lifecycle.nextDisplayMode()).toBe("inline");

    // Host refuses display mode request:
    expect(lifecycle.commitDisplayMode("inline", "fullscreen")).toEqual({
      displayMode: "fullscreen",
      changed: false,
      statusMessage: "This host kept the layout as it was",
    });
    // Host grants display mode request:
    expect(lifecycle.commitDisplayMode("inline", "inline")).toEqual({
      displayMode: "inline",
      changed: true,
      statusMessage: null,
    });

    expect(
      lifecycle.applyHostCapabilities({
        downloadFile: {},
        updateModelContext: {},
      }),
    ).toEqual({
      capabilities: { download: true, message: false, context: true },
      offer: { files: true, chat: false },
    });
  });
});

describe("SheetPlaybackController", () => {
  it("loads scores, rejects stale async rearrangements and stale reflows, and computes beats/rulers", () => {
    const playback = createSheetPlaybackController();
    const score = scoreOf("|:CDEF|1 GABc:|2 cBAG|]");
    const adopted = playback.adopt(score.abc, { score }, { instrument: 0 });

    expect(adopted.sounds.length).toBeGreaterThan(0);
    // Repeat with 1st and 2nd endings: bars 1, 2, 1, 3
    expect(playback.rulerMarks().map((m) => m.name)).toEqual([1, 2, 1, 3]);
    expect(playback.beat()).toEqual(ratio(1, 4));
    expect(playback.beatSeconds()).toBeCloseTo(0.5, 6);

    // 6/8 metre without explicit Q: beat uses dotted quarter (3/8):
    const jig = readScore("X:1\nM:6/8\nL:1/8\nK:G\nGAB cde|\n");
    playback.adopt(jig.abc, { score: jig }, {});
    expect(playback.beat()).toEqual(ratio(3, 8));
    expect(isBeatNote(ratio(3, 8))).toBe(true);
    expect(isBeatNote(ratio(5, 8))).toBe(false);

    // Out-of-order async arrangements: ticket 1 finishes AFTER ticket 2 -> rejected!
    const t1 = playback.beginArrange()!;
    const t2 = playback.beginArrange()!;
    const perf1 = arrange(jig, { instrument: 40 });
    const perf2 = arrange(jig, { instrument: 73 });
    expect(playback.commitArrange(t2.ticket, t2.target, perf2)).not.toBeNull();
    expect(playback.commitArrange(t1.ticket, t1.target, perf1)).toBeNull();
    expect(playback.piece?.performance).toBe(perf2);

    // Resize redraw rejects stale ABC and accepts current ABC:
    expect(playback.updateDrawing("stale-abc", { score })).toBe(false);
    expect(playback.updateDrawing(jig.abc, { score: jig })).toBe(true);

    playback.clear();
    expect(playback.piece).toBeNull();
    expect(playback.played).toEqual([]);
  });

  it("handles play/pause/stop, blocked-audio gesture latch, one-shot play-pressed, and sticky vs retryable errors", () => {
    const playback = createSheetPlaybackController();
    const score = scoreOf("CDEF|GABc|");
    playback.adopt(score.abc, { score }, {});

    // Idle -> start
    expect(
      playback.decidePlayToggle({
        playing: false,
        waiting: false,
        audioRunning: false,
        latchConsumed: false,
      }),
    ).toBe("start");

    // Playing over suspended AudioContext or after gesture latch -> start (must NOT pause!)
    expect(
      playback.decidePlayToggle({
        playing: true,
        waiting: false,
        audioRunning: false,
        latchConsumed: false,
      }),
    ).toBe("start");
    expect(
      playback.decidePlayToggle({
        playing: true,
        waiting: false,
        audioRunning: true,
        latchConsumed: true,
      }),
    ).toBe("start");
    expect(
      playback.decidePlayToggle({
        playing: true,
        waiting: false,
        audioRunning: true,
        latchConsumed: false,
      }),
    ).toBe("pause");

    expect(playback.studioPlaybackState(true, false)).toBe("audio-blocked");
    expect(playback.studioPlaybackState(true, true)).toBe("playing");
    expect(playback.studioPlaybackState(false, true)).toBe("stopped");

    // Autoplay (without `recordStart`) sets `begun` when audible, without firing `emitPlayPressed`:
    const auto = playback.syncPlayback({
      playing: true,
      waiting: false,
      audioRunning: true,
    });
    expect(auto).toMatchObject({
      audible: true,
      becameBegun: true,
      emitPlayPressed: false,
      status: { text: "Playing...", isError: false, seen: "not" },
    });

    // User presses Play -> `emitPlayPressed` fires once, then never again:
    playback.recordStart();
    const firstUserPlay = playback.syncPlayback({
      playing: true,
      waiting: false,
      audioRunning: true,
    });
    expect(firstUserPlay.emitPlayPressed).toBe(true);
    playback.recordPause();
    expect(
      playback.syncPlayback({
        playing: false,
        waiting: false,
        audioRunning: true,
        event: "paused",
      }).status?.text,
    ).toBe("Paused");
    playback.recordStart();
    expect(
      playback.syncPlayback({
        playing: true,
        waiting: false,
        audioRunning: true,
      }).emitPlayPressed,
    ).toBe(false);

    // Load failure sets retryable error; retrying with `waiting: true` replaces LOAD_FAILED with Loading:
    const failedLoad = playback.onLoadFailed();
    expect(failedLoad.text).toBe(LOAD_FAILED);
    expect(playback.failed).toBe(true);
    const retry = playback.syncPlayback({
      playing: false,
      waiting: true,
      audioRunning: true,
      currentStatusText: LOAD_FAILED,
    });
    expect(retry.status).toEqual({
      text: "Loading sounds…",
      isError: false,
      seen: "until",
    });
    expect(playback.failed).toBe(false);

    // Non-load error (e.g. ABC syntax error) stays sticky across playback state updates:
    playback.setFailed(true);
    expect(
      playback.syncPlayback({
        playing: false,
        waiting: false,
        audioRunning: true,
        currentStatusText: "ABC has errors — the last good version is still on the page",
      }).status,
    ).toBeNull();
  });

  it("tracks active cursor noteheads, seek suppression, pace clamping, and sparse-voice join targets", () => {
    const playback = createSheetPlaybackController();
    const score = scoreOf("CDEF|GABc|");
    playback.adopt(score.abc, { score }, {});

    // At 0 while stopped -> no heads lit:
    const idleCursor = playback.updateCursor(0, false)!;
    expect(idleCursor.heads.size).toBe(0);
    expect(idleCursor.updatePosition).toBe(true);

    // Playing in beat 1 -> first notehead lit; second poll at same beat -> `litChanged: false`:
    const c1 = playback.updateCursor(0.1, true)!;
    expect(c1.heads.size).toBe(1);
    expect(c1.litChanged).toBe(true);
    const c2 = playback.updateCursor(0.2, true)!;
    expect(c2.litChanged).toBe(false);

    // While user drags the seek slider, cursor updates do not fight the slider thumb:
    playback.beginSeek();
    expect(playback.updateCursor(0.6, true)?.updatePosition).toBe(false);
    playback.endSeek();
    expect(playback.updateCursor(0.6, true)?.updatePosition).toBe(true);

    // Pace stepping & clamping:
    expect(clampPace(0.05)).toBe(SLOWEST);
    expect(clampPace(3.5)).toBe(FASTEST);
    expect(stepPace(1, 1)).toBeCloseTo(1 + PACE_STEP, 6);
    expect(stepPace(1.2, 0)).toBe(1);

    // Sparse voice detection (`hasLeftRoom`) for "Play along":
    const sparseDuo = scoreOf(
      `[V:1] ${"CDEF|".repeat(8)}\n[V:2] C4|${"z4|".repeat(7)}`,
      "V:1\nV:2\n",
    );
    playback.adopt(sparseDuo.abc, { score: sparseDuo }, {});
    expect(hasLeftRoom(sparseDuo, ["voice 1"])).toBe(false);
    expect(hasLeftRoom(sparseDuo, ["voice 2"])).toBe(true);
    const players = [
      { id: "voice 1", parts: ["voice 1"] },
      { id: "voice 2", parts: ["voice 2"] },
    ];
    expect(playback.pickJoinTarget(null, players)).toBe("voice 2");
    expect(playback.pickJoinTarget(players[0]!, players)).toBe("voice 1");
  });

  it("drives loop toggle, drag/step bounds, staff/bar jumps, count-in guard, and loop survival across ABC edits", () => {
    const playback = createSheetPlaybackController();
    const tenBars = Array.from(
      { length: 10 },
      (_, i) => `${"CDEFGAB"[i % 7]}4`,
    ).join("|") + "|";
    const score = scoreOf(tenBars);
    playback.adopt(score.abc, { score }, { countIn: 1, style: "rock" });

    // Count-in begins < 0: whole-piece loop starting at 0 does NOT skip count-in when position < 0!
    const whole = playback.enableWholeLoop(-1)!;
    expect(whole.loop?.from).toBe(0);
    expect(playback.intoLoopTarget(whole.loop, -1)).toBeNull();
    playback.toggleLoop(0); // turn off
    expect(playback.isLooping).toBe(false);

    // Without count-in on a 10-bar piece (> 8 bars), toggling loop at bar 5 (t = 8.2s) picks bars 5..8 (0-indexed 4..7):
    playback.adopt(score.abc, { score }, {});
    const tBar5 = playback.barStartTime(4)!;
    const toggled = playback.toggleLoop(tBar5 + 0.1)!;
    expect(toggled.active).toBe(true);
    expect(playback.loopBars()).toEqual([4, 7]);
    expect(playback.loopSaid()).toBe("Looping bars 5 to 8");
    expect(
      playback.syncPlayback({ playing: true, waiting: false, audioRunning: true })
        .status?.text,
    ).toBe("Looping bars 5 to 8");

    // Step loop end (`to` - 2 -> bars 5 to 6) while playing at bar 8 -> seeks back into loop start!
    const tBar8 = playback.barStartTime(7)! + 0.1;
    const shrunk = playback.stepLoopEnd("to", -2, tBar8)!;
    expect(playback.loopBars()).toEqual([4, 5]);
    expect(shrunk.seekTo).toBe(playback.barStartTime(4));
    expect(shrunk.statusMessage).toBe("Looping bars 5 to 6");

    // Drag handle intermediate (`done = false`) updates loop without seeking; release (`done = true`) on same bar seeks & announces:
    const tBar3 = playback.barStartTime(2)!;
    const dragging = playback.dragLoopEnd("from", tBar3 + 0.05, false, 0)!;
    expect(playback.loopBars()).toEqual([2, 5]);
    expect(dragging.seekTo).toBeNull();
    expect(dragging.statusMessage).toBeNull();
    const released = playback.dragLoopEnd("from", tBar3 + 0.05, true, 0)!;
    expect(released.resolved).toBeNull(); // bar didn't move further on release
    expect(released.seekTo).toBe(tBar3);
    expect(released.statusMessage).toBe("Looping bars 3 to 6");

    // Clicking inside an already-looped staff bar returns null; clicking bar 1 (index 0) from [2, 5] shifts back by one 4-bar window (-2..1 clamped at 0 -> bars 1..2), and clicking bar 5 (index 4) shifts forward to aligned bars 5..6:
    expect(playback.moveLoopToStaffBar(3, tBar3)).toBeNull();
    const staffBack = playback.moveLoopToStaffBar(0, tBar3)!;
    expect(playback.loopBars()).toEqual([0, 1]);
    expect(staffBack.seekTo).toBe(0);
    expect(staffBack.statusMessage).toBe("Looping bars 1 to 2");

    // Reset to an aligned 4-bar loop [0, 3], then seek past the loop (`goTo`) -> shifts the 4-bar window to [4, 7]:
    playback.loopOver(0, 3, 0);
    const tBar7 = playback.barStartTime(6)! + 0.2;
    const jumped = playback.goTo(tBar7, 0);
    expect(playback.loopBars()).toEqual([4, 7]);
    expect(jumped.statusMessage).toBe("Looping bars 5 to 8");

    // Editing the ABC by inserting 2 new bars at the very beginning shifts our looped bars 5..8 -> 7..10!
    const expandedScore = scoreOf(`c4|d4|${tenBars}`);
    playback.adopt(expandedScore.abc, { score: expandedScore }, {});
    playback.resolveLoop(0);
    expect(playback.loopBars()).toEqual([6, 9]);
    expect(playback.loopSaid()).toBe("Looping bars 7 to 10");

    // If an edit deletes all of the looped bars, `resolveLoop` falls back gracefully to whole-piece loop:
    const tinyScore = scoreOf("c4|d4|");
    playback.adopt(tinyScore.abc, { score: tinyScore }, {});
    const fallback = playback.resolveLoop(0)!;
    expect(playback.isLooping).toBe(true);
    expect(playback.loopChosen).toBeNull();
    expect(fallback.loop).toEqual({ from: 0, to: tinyScore.voices[0]!.bars.length * 2 });
  });

  it("expands two-click note selection within the same voice", () => {
    const playback = createSheetPlaybackController();
    const score = scoreOf("C D E F|G A B c|");
    playback.adopt(score.abc, { score }, {});
    const notes = score.voices[0]!.notes;

    // Click note 1 ("D"):
    const r1 = playback.noteSelectionRange(notes[1]!.id, false, 0, 0)!;
    playback.updateSelection(score.abc, r1.from, r1.to);
    expect(playback.chosen.size).toBe(1);

    // Click note 4 ("G") in the same voice without Shift -> spans D through G!
    const r2 = playback.noteSelectionRange(notes[4]!.id, false, r1.from, r1.to)!;
    const sel = playback.updateSelection(score.abc, r2.from, r2.to);
    expect(sel.chosen.size).toBe(4);
    expect(sel.passage?.bars).toEqual([0, 1]);
  });

  it("validates edits and coordinates combined edit + background-listening model-context reports", () => {
    const playback = createSheetPlaybackController();
    const emptyScore = readScore("X:1\nM:4/4\nK:C\n");
    expect(playback.validateEditedScore(emptyScore)).toEqual({
      ok: false,
      editorError: "There are no notes in this.",
      statusError: "ABC has errors — the last good version is still on the page",
    });

    const decorated = scoreOf("!dolce!CDEF|");
    const validWithWarn = playback.validateEditedScore(decorated);
    expect(validWithWarn.ok).toBe(true);
    if (validWithWarn.ok) {
      expect(validWithWarn.warnings).toContain('Unknown decoration "dolce"');
    }
    expect(problemsIn(decorated, false).length).toBeGreaterThan(0);

    // Baseline tool input is NOT reported as a user edit:
    const initial = scoreOf("CDEF|");
    playback.adopt(initial.abc, { score: initial }, {});
    playback.setReportedBaseline(initial.abc);
    expect(playback.reportEditIfChanged(initial.abc, initial)).toBeNull();

    // Listening does NOT start before `begun` (privacy invariant):
    expect(
      playback.planListening({
        slow: false,
        playing: false,
        waiting: false,
        contextSupported: true,
        disposed: false,
        saveData: false,
      }),
    ).toEqual({ action: "none" });

    // Once heard (`begun = true`), user edits + listening combine cleanly:
    playback.syncPlayback({ playing: true, waiting: false, audioRunning: true });
    const edited = scoreOf("CDEF|GABc|");
    playback.adopt(edited.abc, { score: edited }, {});
    const editOnly = playback.reportEditIfChanged(edited.abc, edited)!;
    expect(editOnly).toContain("Sheet-music widget: user edited the ABC (2 bars, key C).");

    // Save-data device immediately explains why sound wasn't measured alongside the edit report:
    const saveDataPlan = playback.planListening({
      slow: false,
      playing: false,
      waiting: false,
      contextSupported: true,
      disposed: false,
      saveData: true,
    });
    expect(saveDataPlan).toEqual({
      action: "savedata",
      reportToSend: `${editOnly}\n${unheard("this device is set to save data")}`,
    });

    // New arrangement on a slow device starts listening, then aborts `"works"` if live playback resumes:
    const reperf = arrange(edited, { instrument: 40 });
    const started = playback.beginArrange()!;
    playback.commitArrange(started.ticket, started.target, reperf);

    const plan1 = playback.planListening({
      slow: true,
      playing: false,
      waiting: false,
      contextSupported: true,
      disposed: false,
      saveData: false,
    });
    expect(plan1.action).toBe("start");
    if (plan1.action !== "start") throw new Error("expected start");
    expect(plan1.initialReportToSend).toContain(unheard());
    plan1.markWorks();

    // Live playback starts on slow device while `hearScore` is in `"works"` -> aborts `plan1.signal`!
    const plan2 = playback.planListening({
      slow: true,
      playing: true,
      waiting: false,
      contextSupported: true,
      disposed: false,
      saveData: false,
    });
    expect(plan1.signal.aborted).toBe(true);
    expect(plan1.finish("stale measurement")).toBeNull();
    expect(plan2.action).toBe("start");
    if (plan2.action !== "start") throw new Error("expected start");

    // Repeat call while still `"waits"` keeps the waiting listener alive:
    expect(
      playback.planListening({
        slow: true,
        playing: true,
        waiting: false,
        contextSupported: true,
        disposed: false,
        saveData: false,
      }),
    ).toEqual({ action: "keep" });

    // Playback stops -> `plan2` finishes and merges `[edit, sound]`:
    plan2.markWorks();
    const finalPayload = plan2.finish("Sounded in C major, 120 BPM.")!;
    expect(finalPayload).toBe(`${editOnly}\nSounded in C major, 120 BPM.`);
  });

  it("maintains loop, pace, intent, and one-shot telemetry invariants under arbitrary transition sequences", () => {
    const scores = [
      scoreOf("CDEF|GABc|"),
      scoreOf("|:CDEF|GABc:|cBAG|FEDC|"),
      scoreOf(`${"CDEF|".repeat(10)}`),
    ];
    type Step =
      | { op: "load"; which: number }
      | { op: "toggleLoop"; pos: number }
      | { op: "stepEnd"; side: "from" | "to"; by: number; pos: number }
      | { op: "dragEnd"; side: "from" | "to"; t: number; done: boolean; pos: number }
      | { op: "goTo"; t: number; pos: number }
      | { op: "pace"; by: number }
      | { op: "play"; user: boolean; running: boolean };

    const stepArb: fc.Arbitrary<Step> = fc.oneof(
      fc.record({ op: fc.constant("load" as const), which: fc.integer({ min: 0, max: scores.length - 1 }) }),
      fc.record({ op: fc.constant("toggleLoop" as const), pos: fc.double({ min: 0, max: 25, noNaN: true }) }),
      fc.record({
        op: fc.constant("stepEnd" as const),
        side: fc.constantFrom("from" as const, "to" as const),
        by: fc.integer({ min: -4, max: 4 }),
        pos: fc.double({ min: 0, max: 25, noNaN: true }),
      }),
      fc.record({
        op: fc.constant("dragEnd" as const),
        side: fc.constantFrom("from" as const, "to" as const),
        t: fc.double({ min: -2, max: 30, noNaN: true }),
        done: fc.boolean(),
        pos: fc.double({ min: 0, max: 25, noNaN: true }),
      }),
      fc.record({
        op: fc.constant("goTo" as const),
        t: fc.double({ min: 0, max: 25, noNaN: true }),
        pos: fc.double({ min: 0, max: 25, noNaN: true }),
      }),
      fc.record({ op: fc.constant("pace" as const), by: fc.integer({ min: -10, max: 10 }) }),
      fc.record({ op: fc.constant("play" as const), user: fc.boolean(), running: fc.boolean() }),
    );

    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 5, maxLength: 40 }), (steps) => {
        const lifecycle = createSheetLifecycleController({ storage: () => null });
        const playback = createSheetPlaybackController();
        let rate = 1;
        let playPressedEvents = 0;
        let lastIntent = lifecycle.intent;

        for (const step of steps) {
          switch (step.op) {
            case "load": {
              const s = scores[step.which]!;
              lifecycle.prepareInput({ abcNotation: s.abc });
              expect(lifecycle.intent).toBeGreaterThan(lastIntent);
              lastIntent = lifecycle.intent;
              playback.adopt(s.abc, { score: s }, lifecycle.wishes);
              playback.resolveLoop(0);
              break;
            }
            case "toggleLoop":
              playback.toggleLoop(step.pos);
              break;
            case "stepEnd":
              playback.stepLoopEnd(step.side, step.by, step.pos);
              break;
            case "dragEnd":
              playback.dragLoopEnd(step.side, step.t, step.done, step.pos);
              break;
            case "goTo":
              playback.goTo(step.t, step.pos);
              break;
            case "pace":
              rate = stepPace(rate, step.by);
              expect(rate).toBeGreaterThanOrEqual(SLOWEST);
              expect(rate).toBeLessThanOrEqual(FASTEST);
              break;
            case "play": {
              if (step.user) playback.recordStart();
              const synced = playback.syncPlayback({
                playing: true,
                waiting: false,
                audioRunning: step.running,
              });
              if (synced.emitPlayPressed) playPressedEvents++;
              break;
            }
          }

          if (playback.piece) {
            const [fromBar, toBar] = playback.loopBars();
            expect(fromBar).toBeGreaterThanOrEqual(0);
            expect(toBar).toBeGreaterThanOrEqual(fromBar);
            if (playback.activeLoop) {
              expect(playback.activeLoop.to).toBeGreaterThan(playback.activeLoop.from);
            }
          }
          expect(playPressedEvents).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 150 },
    );
  });
});
