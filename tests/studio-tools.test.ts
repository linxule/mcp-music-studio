import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { transpiler } from "@strudel/transpiler";
import { createStudioClient, createStudioHumanTransport } from "../dev/studio-client";
import { parseStudioFile, savedDraft, draftSignature, connectStudioTools } from "../src/studio-file";
import { chatHandoff } from "../src/studio-handoff";
import { createSoundPreview, errorSuggestion, soundExample } from "../src/studio-strudel-companion";
import {
  installStudioBridge,
  STUDIO_SWAP_DEFAULT_QUANTIZE,
  type StudioCommand,
  type StudioMode,
  type StudioState,
  type StudioSwapHooks,
} from "../src/studio-session";
import { injectTempo } from "../src/shared/tempo";
import sounds from "../src/shared/data/strudel-sounds.json";
import { deferred } from "./helpers/dom-stubs";
import { createLocalStudio, mountStudioApp } from "./helpers/studio-harness";

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((fn) => fn()));
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function mount(opts: Parameters<typeof mountStudioApp>[0] = {}) {
  const widget = await mountStudioApp(opts);
  cleanup.push(widget.dispose);
  return widget;
}

describe("native widget app tools over App/AppBridge transports", () => {
  it.each(["live", "score"] as const)("stages native %s review responses without applying source", async (mode) => {
    const widget = await mount({
      mode,
      apply: async (state, args, settings) => {
        state.args = mode === "live" && args.bpm ? { ...args, code: injectTempo(String(args.code), Number(args.bpm)).code } : args;
        state.settings = settings;
        state.playback = "stopped";
      },
    });
    widget.state.error = "Previous draft evaluation failed";
    const current = await widget.read();
    const source = String(current.args[mode === "live" ? "code" : "abcNotation"]);
    const passage = { instanceId: current.instanceId, mode, revision: current.revision, from: 0, to: source.length, text: source };
    const begin = (question: string) =>
      widget.session({ action: "review-start", instanceId: current.instanceId, expectedRevision: current.revision, question, passage });

    const started = await begin("How could this phrase change?");
    const review = started.sharedReview!;
    const explanation = await widget.call("explain-selection", {
      instanceId: current.instanceId, requestId: review.requestId, passage, explanation: "This phrase repeats its rhythm.",
    });
    expect(explanation.isError).toBeUndefined();
    expect(explanation.structuredContent).toMatchObject({
      sharedReview: { requestId: review.requestId, explanation: "This phrase repeats its rhythm." },
      revision: current.revision,
      canUndo: false,
    });

    const proposal = await widget.call("suggest-edit", {
      instanceId: current.instanceId, requestId: review.requestId, passage,
      explanation: "Try a pause at the end.", replacement: source + " // proposal",
    });
    expect(proposal.isError).toBeUndefined();
    expect(proposal.structuredContent).toMatchObject({
      sharedReview: { requestId: review.requestId, replacement: source + " // proposal", stale: false },
    });
    expect((await widget.read()).args).toEqual(current.args);
    expect(widget.apply).not.toHaveBeenCalled();
    expect(widget.play).not.toHaveBeenCalled();

    const newer = await begin("Actually, explain the harmony.");
    const late = await widget.call("suggest-edit", {
      instanceId: current.instanceId, requestId: review.requestId, passage, explanation: "Old response", replacement: "old",
    });
    expect(late.isError).toBe(true);
    expect((await widget.read()).sharedReview!.requestId).toBe(newer.sharedReview!.requestId);

    await widget.session({ action: "review-clear", instanceId: current.instanceId, requestId: newer.sharedReview!.requestId });
    expect((await widget.call("explain-selection", {
      instanceId: current.instanceId, requestId: newer.sharedReview!.requestId, passage, explanation: "Late response",
    })).isError).toBe(true);
    await expect(widget.call("explain-selection", { requestId: review.requestId, passage, explanation: "Missing instanceId" })).rejects.toThrow("Invalid input");
    expect((await widget.host.listTools({})).tools.map((t) => t.name)).not.toContain("review-apply");
  });

  it("uses the same authority from a trusted local bridge and removes listeners on teardown", async () => {
    const widget = await mount();
    const surface = new EventTarget();
    const css = { rel: "", href: "", remove: vi.fn() };
    const doc = Object.assign(new EventTarget(), {
      referrer: "http://localhost:5173/studio.html",
      documentElement: { dataset: {} },
      createElement: () => css,
      head: { append: vi.fn() },
    });
    const responses = new Map<string, (state: StudioState) => void>();
    const hostWindow = {
      postMessage: vi.fn((res: { channel: string; id: string; state: StudioState }) => {
        if (res.channel === "music-studio-local-result") responses.get(res.id)?.(res.state);
      }),
    };
    vi.stubGlobal("window", surface);
    vi.stubGlobal("parent", hostWindow);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("location", { search: "?studio=1" });
    installStudioBridge(widget.session);

    const local = (command: StudioCommand) =>
      new Promise<StudioState>((resolve) => {
        const id = crypto.randomUUID();
        responses.set(id, resolve);
        surface.dispatchEvent(Object.assign(new Event("message"), {
          source: hostWindow, origin: "http://localhost:5173", data: { channel: "music-studio-local", id, command },
        }));
      });

    const before = await local({ action: "get" });
    const changed = await widget.call("set-pattern", { instanceId: before.instanceId, expectedRevision: before.revision, code: "native change" });
    const restored = await local({ action: "undo", instanceId: before.instanceId, expectedRevision: (changed.structuredContent as unknown as StudioState).revision });
    expect(restored.args.code).toBe('s("bd")');
    expect(restored.canUndo).toBe(false);
    expect(await widget.read()).toEqual(restored);
    expect(widget.play).not.toHaveBeenCalled();

    widget.session.dispose();
    expect(css.remove).toHaveBeenCalledOnce();
    hostWindow.postMessage.mockClear();
    surface.dispatchEvent(Object.assign(new Event("message"), {
      source: hostWindow, origin: "http://localhost:5173", data: { channel: "music-studio-local", id: "after", command: { action: "get" } },
    }));
    expect(hostWindow.postMessage).not.toHaveBeenCalled();
  });

  it("discovers typed tools, shares unsaved drafts & undo without autoplay, and rejects stale/cross-widget calls", async () => {
    const first = await mount({
      apply: async (state, args, settings) => {
        state.args = args.bpm ? { ...args, code: injectTempo(String(args.code), Number(args.bpm)).code } : args;
        state.settings = settings;
        state.playback = "stopped";
      },
    });
    const tools = (await first.host.listTools({})).tools;
    expect(tools.map((t) => t.name).sort()).toEqual([
      "explain-selection", "get-studio-state", "play-current-music", "set-pattern",
      "stop-music", "suggest-edit", "swap-pattern", "undo-studio-edit",
    ]);
    const setSchema = tools.find((t) => t.name === "set-pattern")!.inputSchema;
    expect(setSchema.required).toEqual(expect.arrayContaining(["instanceId", "expectedRevision", "code"]));
    expect(setSchema.additionalProperties).toBe(false);

    first.state.args.code = "human unsaved draft";
    const before = await first.read();
    expect(before).toMatchObject({ mode: "live", args: { code: "human unsaved draft" }, revision: 1 });
    const native = await first.call("set-pattern", { instanceId: before.instanceId, expectedRevision: before.revision, code: 's("sd")', bpm: 120 });
    const changed = native.structuredContent as unknown as StudioState;
    expect(changed.args.code).toBe(injectTempo('s("sd")', 120).code);
    expect(changed.playback).toBe("stopped");
    expect(first.play).not.toHaveBeenCalled();

    expect(await first.session({ action: "get", instanceId: before.instanceId })).toEqual(changed);
    const localEdit = await first.session({ action: "set", instanceId: before.instanceId, expectedRevision: changed.revision, args: { code: "local edit" } });
    expect(localEdit.args).not.toHaveProperty("bpm");
    const undone = await first.call("undo-studio-edit", { instanceId: before.instanceId, expectedRevision: localEdit.revision });
    expect((undone.structuredContent as unknown as StudioState).args.code).toBe(changed.args.code);
    const restored = await first.call("undo-studio-edit", { instanceId: before.instanceId, expectedRevision: (undone.structuredContent as unknown as StudioState).revision });
    expect(restored.structuredContent).toMatchObject({ args: { code: "human unsaved draft" }, canUndo: false, playback: "stopped" });

    // Stale revision, wrong instance, and disposed mount
    const second = await mount();
    first.state.args.code = "later human edit";
    const stale = await first.call("set-pattern", { instanceId: before.instanceId, expectedRevision: before.revision, code: "stale" });
    expect(stale).toMatchObject({ isError: true });
    expect(JSON.stringify(stale.content)).toContain("Revision conflict");
    expect((await second.call("stop-music", { instanceId: before.instanceId })).isError).toBe(true);
    expect(second.stop).not.toHaveBeenCalled();
    first.session.dispose();
    expect((await first.call("get-studio-state", { instanceId: before.instanceId })).isError).toBe(true);
    const remounted = await mount();
    expect((await remounted.call("set-pattern", { instanceId: before.instanceId, expectedRevision: 0, code: "old" })).isError).toBe(true);
    expect(remounted.apply).not.toHaveBeenCalled();
  });

  it("uses strict score schemas, retains settings, rejects malformed calls, and permits blank drafts", async () => {
    const widget = await mount({ mode: "score", settings: { warp: 125, loop: true, room: false } });
    const before = await widget.read();
    const base = { instanceId: before.instanceId, expectedRevision: before.revision };
    for (const args of [{ ...base }, { ...base, abcNotation: "C", autoplay: true }, { ...base, abcNotation: "C", settings: { warp: 0 } }]) {
      await expect(widget.call("set-score", args)).rejects.toThrow("Invalid input");
    }
    expect((await widget.call("set-score", { ...base, abcNotation: "C", mode: "live" })).isError).toBe(true);
    expect(widget.apply).not.toHaveBeenCalled();
    const blank = await widget.call("set-score", { ...base, abcNotation: "", settings: { room: true } });
    expect(blank.structuredContent).toMatchObject({ args: { abcNotation: "" }, settings: { warp: 125, loop: true, room: true }, playback: "stopped" });
    const restore = await widget.call("undo-studio-edit", { ...base, expectedRevision: (blank.structuredContent as unknown as StudioState).revision });
    expect(restore.structuredContent).toMatchObject({ args: { abcNotation: "X:1\nK:C\nC" }, settings: { warp: 125, loop: true, room: false } });
    expect(widget.play).not.toHaveBeenCalled();
  });
});

describe("standalone studio client & loopback transport", () => {
  async function mountScoreClient() {
    const widget = await mount({
      mode: "score",
      args: { abcNotation: "X:1\nK:C\nCDEF|", title: "Original", style: "jazz" },
      settings: { warp: 125, room: false, loop: true },
      apply: async (state, args, settings, _c, onCommit) => {
        state.args = args;
        state.settings = settings;
        state.error = args.abcNotation === "broken" ? "Could not render score" : null;
        onCommit?.();
      },
      play: async () => { throw new Error("This workflow must not start playback"); },
    });
    return { ...widget, client: createStudioClient(widget.host, "score", { humanRequest: widget.session }) };
  }

  it("restores source arguments, shares undo with native tools, keeps failed renders, and rejects stale instances", async () => {
    const { client, host, state } = await mountScoreClient();
    const before = await client.request({ action: "get" });
    const changed = await client.request({ action: "set", expectedRevision: before.revision, args: { abcNotation: "X:1\nK:C\nGABc|" } });
    expect(changed.args).toEqual({ abcNotation: "X:1\nK:C\nGABc|" });
    expect(changed.settings).toEqual(before.settings);
    const imported = await client.request({ action: "set", expectedRevision: changed.revision, args: changed.args, settings: { warp: 100 } });
    expect(imported.settings).toEqual({ soundFont: "default", room: true, instrumentOverride: false, warp: 100, loop: false });

    await host.callTool({ name: "set-score", arguments: { instanceId: before.instanceId, expectedRevision: imported.revision, abcNotation: "X:1\nK:C\nAAAA|" } });
    const undone = await client.request({ action: "undo", expectedRevision: (await client.request({ action: "get" })).revision });
    expect(undone.args).toEqual(changed.args);

    const broken = await client.request({ action: "set", expectedRevision: undone.revision, args: { abcNotation: "broken" } });
    expect(broken).toMatchObject({ error: "Could not render score", canUndo: true, args: { abcNotation: "broken" } });
    expect((await client.request({ action: "undo", expectedRevision: broken.revision })).args).toEqual(changed.args);

    await expect(client.request({ action: "set", instanceId: crypto.randomUUID(), expectedRevision: undone.revision, args: { abcNotation: "wrong" } })).rejects.toThrow("instance conflict");
    expect(state.args).toEqual(changed.args);
  });

  it("shares review lifecycle with native tools, handles supersession/blank questions, and hides human-only actions", async () => {
    const { client, host } = await mountScoreClient();
    const before = await client.request({ action: "get" });
    const started = await client.beginReview("Make this phrase rise.");
    const review = started.sharedReview!;
    expect(review).toMatchObject({
      question: "Make this phrase rise.", explanation: "", stale: false,
      passage: { instanceId: before.instanceId, mode: "score", revision: before.revision, text: before.args.abcNotation },
    });

    const proposed = "X:1\nK:C\nGABc|";
    expect((await host.callTool({
      name: "suggest-edit",
      arguments: { instanceId: before.instanceId, requestId: review.requestId, passage: review.passage, explanation: "Raise it.", replacement: proposed },
    })).isError).toBeUndefined();
    const staged = await client.request({ action: "get" });
    expect(staged.args).toEqual(before.args);
    expect(staged.sharedReview).toMatchObject({ requestId: review.requestId, replacement: proposed });

    const applied = await client.applyReview(review.requestId, staged.revision);
    expect(applied.args).toEqual({ ...before.args, abcNotation: proposed });
    expect(applied.sharedReview).toBeNull();
    await host.callTool({ name: "undo-studio-edit", arguments: { instanceId: applied.instanceId, expectedRevision: applied.revision } });
    expect((await client.request({ action: "get" })).args).toEqual(before.args);

    // Supersession, blank questions, repair over existing error, and model tool hiding
    const q1 = await client.beginReview("Explain harmony.");
    const q2 = await client.beginReview("Explain rhythm.  ", q1.sharedReview!.passage);
    expect(q2.sharedReview!.requestId).not.toBe(q1.sharedReview!.requestId);
    await expect(client.stageReview({ requestId: q1.sharedReview!.requestId, passage: q1.sharedReview!.passage, explanation: "Late" })).rejects.toThrow("superseded");
    expect((await host.callTool({
      name: "suggest-edit",
      arguments: { instanceId: before.instanceId, requestId: q1.sharedReview!.requestId, passage: q1.sharedReview!.passage, explanation: "Old", replacement: "x" },
    })).isError).toBe(true);
    expect((await client.clearReview(q2.sharedReview!.requestId)).sharedReview).toBeNull();
    await expect(client.stageReview({ requestId: q2.sharedReview!.requestId, passage: q2.sharedReview!.passage, explanation: "Late" })).rejects.toThrow("cleared");

    const cur = await client.request({ action: "get" });
    await client.request({ action: "set", expectedRevision: cur.revision, args: { abcNotation: "broken" } });
    const q3 = await client.beginReview("Repair.");
    const blank = await client.beginReview("", q3.sharedReview!.passage);
    expect(blank.sharedReview?.question).toBe("");
    const repair = await client.stageReview({ requestId: blank.sharedReview!.requestId, passage: blank.sharedReview!.passage, explanation: "Fix", replacement: "X:1\nK:C\nCDEF|" });
    expect(repair.error).toBe("Could not render score");
    expect((await client.applyReview(blank.sharedReview!.requestId, repair.revision)).error).toBeNull();

    const tools = (await host.listTools({})).tools.map((t) => t.name);
    for (const hidden of ["review-start", "review-clear", "review-apply"]) expect(tools).not.toContain(hidden);
    await expect(createStudioClient(host, "score").beginReview("Auto?")).rejects.toThrow("human review panel");
  });

  it("loopback transport accepts only its opaque iframe response and rejects pending on teardown", async () => {
    const surface = new EventTarget();
    vi.stubGlobal("window", surface);
    const sent: Array<{ id: string }> = [];
    const frameWindow = { postMessage: (message: { id: string }) => sent.push(message) };
    const transport = createStudioHumanTransport({ contentWindow: frameWindow } as unknown as HTMLIFrameElement);
    const req = transport.request({ action: "review-clear", requestId: "active" });
    const state = { mode: "score", instanceId: "widget", revision: 3, sharedReview: null };
    const emit = (source: unknown, id: string) =>
      surface.dispatchEvent(Object.assign(new Event("message"), {
        source, origin: "null", data: { channel: "music-studio-local-result", id, state },
      }));
    emit({}, sent[0]!.id);
    emit(frameWindow, "different-request");
    emit(frameWindow, sent[0]!.id);
    expect(await req).toEqual(state);
    const pending = transport.request({ action: "review-clear", requestId: "another" });
    transport.dispose();
    await expect(pending).rejects.toThrow("closed");
    await expect(transport.request({ action: "get" })).rejects.toThrow("closed");
  });
});

describe("local studio sessions (concurrency, undo, cancellation, replace)", () => {
  it("tracks human edits & settings in revisions, supports blank undo targets, and reports playback errors", async () => {
    const { state, dispatch, apply, play } = createLocalStudio();
    expect((await dispatch({ action: "get" })).revision).toBe(0);
    state.args.code = 's("bd hh") // human draft';
    await expect(dispatch({ action: "set", expectedRevision: 0, args: { code: 's("sd")' } })).rejects.toThrow("Revision conflict");
    expect(apply).not.toHaveBeenCalled();

    const current = await dispatch({ action: "get" });
    const changed = await dispatch({ action: "set", expectedRevision: current.revision, args: { code: "agent draft" } });
    expect(changed.canUndo).toBe(true);
    expect(play).not.toHaveBeenCalled();
    const undone = await dispatch({ action: "undo", expectedRevision: changed.revision });
    expect(undone.args.code).toBe('s("bd hh") // human draft');
    expect(undone.canUndo).toBe(false);

    // Empty initial editor is not an undo target, whereas human-cleared editor is
    const empty = createLocalStudio("");
    expect((await empty.dispatch({ action: "set", expectedRevision: 0, args: { code: "seed" } })).canUndo).toBe(false);
    empty.state.args.code = "";
    const clearedBefore = await empty.dispatch({ action: "get" });
    const afterCleared = await empty.dispatch({ action: "set", expectedRevision: clearedBefore.revision, args: { code: "agent" } });
    expect((await empty.dispatch({ action: "undo", expectedRevision: afterCleared.revision })).args.code).toBe("");

    // Toolbar settings changes bump revision and restore on undo
    const score = createLocalStudio("score", "score");
    score.state.settings = { warp: 125, loop: true, room: false };
    const sBefore = await score.dispatch({ action: "get" });
    expect(sBefore.revision).toBe(1);
    const sEdited = await score.dispatch({ action: "set", expectedRevision: 1, args: { abcNotation: "agent edit" } });
    expect(sEdited.settings).toEqual(score.state.settings);
    score.state.settings = { warp: 150, loop: false, room: true };
    const sNewer = await score.dispatch({ action: "get" });
    expect((await score.dispatch({ action: "undo", expectedRevision: sNewer.revision })).settings).toEqual({ warp: 125, loop: true, room: false });

    // Playback errors don't bump revision
    await dispatch({ action: "play", expectedRevision: undone.revision });
    state.playback = "audio-blocked";
    state.error = "Sound load failed";
    expect(await dispatch({ action: "get" })).toMatchObject({ revision: undone.revision, playback: "audio-blocked", error: "Sound load failed" });
  });

  it("handles busy/stop/cancel/failure/disposal and replace metadata", async () => {
    const { dispatch, apply, stop, play, state } = createLocalStudio("original");
    const gate = deferred<void>();
    apply.mockImplementationOnce(() => gate.promise);
    const edit = dispatch({ action: "set", expectedRevision: 0, args: { code: "pending" } });
    expect((await dispatch({ action: "get" })).busy).toBe(true);
    await expect(dispatch({ action: "play", expectedRevision: 0 })).rejects.toThrow("busy");
    await dispatch({ action: "stop" });
    expect(stop).toHaveBeenCalledOnce();
    gate.resolve();
    await edit;
    expect((await dispatch({ action: "get" })).busy).toBe(false);

    // Failed edit unlocks and keeps recovery snapshot
    const revBeforeFail = (await dispatch({ action: "get" })).revision;
    apply.mockRejectedValueOnce(new Error("Render failed"));
    await expect(dispatch({ action: "set", expectedRevision: revBeforeFail, args: { code: "bad" } })).rejects.toThrow("Render failed");
    expect(await dispatch({ action: "get" })).toMatchObject({ busy: false, canUndo: true });

    // No-throw error keeps undo target until fixed
    const noThrow = createLocalStudio("original");
    const changed = await noThrow.dispatch({ action: "set", expectedRevision: 0, args: { code: "agent" } });
    noThrow.apply.mockImplementationOnce(async () => { noThrow.state.error = "Could not restore"; });
    await expect(noThrow.dispatch({ action: "undo", expectedRevision: changed.revision })).rejects.toThrow("Could not restore");
    expect((await noThrow.dispatch({ action: "get" })).canUndo).toBe(true);
    noThrow.state.error = null;
    const recovered = await noThrow.dispatch({ action: "undo", expectedRevision: changed.revision });
    expect(recovered).toMatchObject({ args: { code: "original" }, canUndo: false });

    // Stop or disposal signals in-flight play
    const playGate = deferred<void>();
    let cancelled!: () => boolean;
    play.mockImplementationOnce(async (isCancelled: () => boolean) => {
      cancelled = isCancelled;
      await playGate.promise;
      expect(isCancelled()).toBe(true);
    });
    const pendingPlay = dispatch({ action: "play", expectedRevision: (await dispatch({ action: "get" })).revision });
    expect(cancelled()).toBe(false);
    await dispatch({ action: "stop" });
    expect(cancelled()).toBe(true);
    playGate.resolve();
    await pendingPlay;

    // Cross-instance, malformed commands, and disposal
    const second = createLocalStudio();
    await expect(second.session({ action: "stop", instanceId: "wrong" })).rejects.toThrow("instance conflict");
    await expect(second.session({ action: "stop" })).rejects.toThrow("instance conflict");
    await expect(dispatch({ action: "set", expectedRevision: 0, args: { code: "x", autoplay: true } })).rejects.toThrow();
    await expect(dispatch({ action: "set", expectedRevision: 0, args: { code: "x" }, settings: { warp: 100 } })).rejects.toThrow();
    await expect(dispatch({ action: "play", expectedRevision: 0.5 })).rejects.toThrow();

    // replace:true strips omitted metadata while keeping settings unless explicitly passed
    const live = createLocalStudio();
    live.state.args.theme = "nord";
    const lb = await live.dispatch({ action: "get" });
    expect((await live.dispatch({ action: "set", expectedRevision: lb.revision, args: { code: "imported" }, replace: true })).args).toEqual({ code: "imported" });

    const sc = createLocalStudio("ABC", "score", { soundFont: "dry", room: false, instrumentOverride: true, warp: 150, loop: true });
    sc.state.args.style = "jazz";
    const sb = await sc.dispatch({ action: "get" });
    const kept = await sc.dispatch({ action: "set", expectedRevision: sb.revision, args: { abcNotation: "imported ABC" }, replace: true });
    expect(kept.args).toEqual({ abcNotation: "imported ABC" });
    expect(kept.settings).toEqual({ soundFont: "dry", room: false, instrumentOverride: true, warp: 150, loop: true });
    const defaults = { soundFont: "default", room: true, instrumentOverride: false, warp: 100, loop: false };
    const explicit = await sc.dispatch({ action: "set", expectedRevision: kept.revision, args: { abcNotation: "file ABC" }, settings: { warp: 100 }, replace: true });
    expect(explicit.settings).toEqual(defaults);
    expect(sc.apply).toHaveBeenLastCalledWith({ abcNotation: "file ABC" }, defaults);

    // Disposal cancels in-flight play and locks out session
    const dGate = deferred<void>();
    let dCancelled!: () => boolean;
    live.play.mockImplementationOnce(async (c: () => boolean) => { dCancelled = c; await dGate.promise; });
    const dRev = (await live.dispatch({ action: "get" })).revision;
    const dPending = live.dispatch({ action: "play", expectedRevision: dRev });
    live.session.dispose();
    expect(dCancelled()).toBe(true);
    dGate.resolve();
    await expect(dPending).rejects.toThrow("disposed");
    await expect(live.dispatch({ action: "get" })).rejects.toThrow("disposed");
  });
});

describe("swap-pattern (bar-quantized swap through studio controller)", () => {
  it("lists swap-pattern for live only, swaps on the bar, defaults quantize, and rejects stopped/stale calls", async () => {
    const w = await mount({ playback: "playing", args: { code: 's("bd*4")', title: "First" } });
    expect((await w.host.listTools({})).tools.map((t) => t.name)).toContain("swap-pattern");
    const before = await w.read();
    const pending = w.call("swap-pattern", { instanceId: before.instanceId, expectedRevision: before.revision, code: 's("hh*8")', quantize: 8 });
    await vi.waitFor(() => expect(w.waiting).toHaveLength(1));
    expect(w.waiting[0].quantize).toBe(8);
    w.releaseSwap(16);
    const state = (await pending).structuredContent as unknown as StudioState;
    expect(state.swap).toEqual({ ok: true, cycle: 16, quantize: 8 });
    expect(state.args.code).toBe('s("hh*8")');
    expect(state.canUndo).toBe(true);

    const def = w.call("swap-pattern", { instanceId: before.instanceId, expectedRevision: state.revision, code: 's("cp")' });
    await vi.waitFor(() => expect(w.waiting).toHaveLength(1));
    expect(w.waiting[0].quantize).toBe(STUDIO_SWAP_DEFAULT_QUANTIZE);
    w.releaseSwap();
    await def;

    const stopped = await mount({ playback: "stopped" });
    const sb = await stopped.read();
    const err = await stopped.call("swap-pattern", { instanceId: sb.instanceId, expectedRevision: sb.revision, code: 's("cp")' });
    expect(err.isError).toBe(true);
    expect(JSON.stringify(err.content)).toContain("set-pattern");

    const playing = await mount({ playback: "playing" });
    const pb = await playing.read();
    expect((await playing.call("swap-pattern", { instanceId: pb.instanceId, expectedRevision: pb.revision + 3, code: 's("cp")' })).isError).toBe(true);
    expect((await playing.call("swap-pattern", { instanceId: "other", expectedRevision: pb.revision, code: 's("cp")' })).isError).toBe(true);
    expect(playing.swap).not.toHaveBeenCalled();

    const score = await mount({ mode: "score" });
    expect((await score.host.listTools({})).tools.map((t) => t.name)).not.toContain("swap-pattern");
    await expect(score.session({ action: "swap", instanceId: score.session.instanceId, expectedRevision: 0, args: { code: "x" } })).rejects.toThrow("live");
  });

  it("handles superseding swaps, failed swap undo, Codex sequence, and racing undo order", async () => {
    const w = await mount({ playback: "playing", args: { code: 's("bd*4")', title: "First" } });
    const a = await w.read();
    const swapB = w.call("swap-pattern", { instanceId: a.instanceId, expectedRevision: a.revision, code: 's("B")' });
    await vi.waitFor(() => expect(w.waiting).toHaveLength(1));
    const mid = await w.read();
    expect(mid.revision).toBe(a.revision + 1);
    const setC = await w.call("set-pattern", { instanceId: a.instanceId, expectedRevision: mid.revision, code: 's("C")' });
    expect(setC.isError).toBeUndefined();
    w.releaseSwap();
    const b = await swapB;
    expect(b.isError).toBe(true);
    expect((b.structuredContent as any).swap).toMatchObject({ ok: false, error: expect.stringContaining("replaced") });
    let s = await w.read();
    expect(s.args.code).toBe('s("C")');
    await w.call("undo-studio-edit", { instanceId: a.instanceId, expectedRevision: s.revision });
    s = await w.read();
    expect(s.args.code).toBe('s("B")');
    await w.call("undo-studio-edit", { instanceId: a.instanceId, expectedRevision: s.revision });
    s = await w.read();
    expect(s.args.code).toBe('s("bd*4")');
    expect(s.canUndo).toBe(false);

    // Failed swap records error and stays undoable
    w.swap.mockImplementationOnce(async (code: string, _q: number, _c: () => boolean, hooks?: StudioSwapHooks) => {
      hooks?.beforeLoad?.();
      w.state.args = { ...w.state.args, code };
      return { ok: false, cycle: null, error: "Unexpected token (1:3)" };
    });
    const failed = await w.call("swap-pattern", { instanceId: a.instanceId, expectedRevision: s.revision, code: "s((" });
    expect(failed.isError).toBe(true);
    expect(failed.structuredContent).toMatchObject({ error: "Unexpected token (1:3)", canUndo: true });
  });

  it.each([
    ["set-pattern", (id: string, rev: number) => ({ instanceId: id, expectedRevision: rev, code: 's("X")' })],
    ["undo-studio-edit", (id: string, rev: number) => ({ instanceId: id, expectedRevision: rev })],
    ["play-current-music", (id: string, rev: number) => ({ instanceId: id, expectedRevision: rev })],
    ["stop-music", (id: string) => ({ instanceId: id })],
  ] as const)("Kimi: %s cancels a pending swap with 'replaced'", async (tool, args) => {
    const w = await mount({ playback: "playing", args: { code: 's("bd*4")', title: "First" } });
    const a = await w.read();
    const pending = w.call("swap-pattern", { instanceId: a.instanceId, expectedRevision: a.revision, code: 's("B")' });
    await vi.waitFor(() => expect(w.waiting).toHaveLength(1));
    const mid = await w.read();
    expect((await w.call(tool, args(a.instanceId, mid.revision))).isError).toBeUndefined();
    w.releaseSwap();
    expect(((await pending).structuredContent as any).swap).toMatchObject({ ok: false, error: expect.stringContaining("replaced") });
  });

  it("cancels pending swap on review-apply, queues long swaps, preserves lastSwap on late/reject, and omits runtime bpm on undo", async () => {
    const w = await mount({ playback: "playing", args: { code: 's("bd*4")', title: "First" }, swapAnswerMs: 20 });
    const a = await w.read();
    await w.call("swap-pattern", { instanceId: a.instanceId, expectedRevision: a.revision, code: 's("old")', quantize: 32 });
    const mid = await w.read();
    await w.call("swap-pattern", { instanceId: a.instanceId, expectedRevision: mid.revision, code: 's("new")', quantize: 4 });
    expect(w.waiting).toHaveLength(2);
    const [older, newer] = w.waiting.splice(0, 2);
    newer.resolve({ ok: true, cycle: 12 });
    await vi.waitFor(async () => expect((await w.read()).lastSwap).toMatchObject({ ok: true, cycle: 12 }));
    older.resolve({ ok: false, cycle: null, error: "replaced before it played by a newer edit, swap, play, undo or stop" });
    await new Promise((r) => setTimeout(r, 20));
    expect((await w.read()).lastSwap).toMatchObject({ ok: true, cycle: 12, quantize: 4 });

    // Queued swap rejecting records failed lastSwap
    const s2 = await w.read();
    const queued = await w.call("swap-pattern", { instanceId: a.instanceId, expectedRevision: s2.revision, code: 's("x")', quantize: 32 });
    expect((queued.structuredContent as any).swap).toMatchObject({ queued: true, boundary: 8, etaSeconds: 6 });
    w.waiting.shift()!.reject(new Error("the player could not load Strudel"));
    await vi.waitFor(async () => expect((await w.read()).pendingSwap).toBeNull());
    expect((await w.read()).lastSwap).toMatchObject({ ok: false, cycle: null, error: "the player could not load Strudel", quantize: 32 });

    // review-apply cancels pending swap & undo omits runtime bpm (default swapAnswerMs)
    const wWait = await mount({ playback: "playing", args: { code: 's("bd*4")', title: "First" } });
    const wa = await wWait.read();
    const p3 = wWait.call("swap-pattern", { instanceId: wa.instanceId, expectedRevision: wa.revision, code: 's("B")' });
    await vi.waitFor(() => expect(wWait.waiting).toHaveLength(1));
    const s4 = await wWait.read();
    const passage = { instanceId: wa.instanceId, mode: "live" as const, revision: s4.revision, from: 0, to: String(s4.args.code).length, text: String(s4.args.code) };
    const rev = (await wWait.session({ action: "review-start", instanceId: wa.instanceId, expectedRevision: s4.revision, question: "?", passage })).sharedReview!;
    await wWait.session({ action: "review-stage", instanceId: wa.instanceId, requestId: rev.requestId, passage, explanation: "e", replacement: 's("R")' });
    await wWait.session({ action: "review-apply", instanceId: wa.instanceId, requestId: rev.requestId, expectedRevision: s4.revision });
    wWait.releaseSwap();
    expect(((await p3).structuredContent as any).swap).toMatchObject({ ok: false });

    wWait.state.args = { ...wWait.state.args, bpm: 120 };
    const s5 = await wWait.read();
    await wWait.call("set-pattern", { instanceId: wa.instanceId, expectedRevision: s5.revision, code: 's("X")' });
    expect(wWait.apply.mock.calls.at(-1)![0]).not.toHaveProperty("bpm");
    await wWait.call("undo-studio-edit", { instanceId: wa.instanceId, expectedRevision: (await wWait.read()).revision });
    expect(wWait.apply.mock.calls.at(-1)![0]).not.toHaveProperty("bpm");
  });
});

describe("portable studio files, agent connection, score playback intent & sound companion", () => {
  const file = {
    format: "music-studio", version: 1, active: "score",
    drafts: {
      live: { args: { code: 's("bd")', title: "Beat", theme: "nord" } },
      score: { args: { abcNotation: "X:1\nK:C\nCDEF|", instrument: "Flute", swing: 60, drumIntro: 0 }, settings: { soundFont: "dry", room: false, instrumentOverride: true, warp: 120, loop: true } },
    },
  };

  it("round-trips studio files, tracks unsaved signatures without bpm, and rejects invalid/oversized files", () => {
    expect(parseStudioFile(JSON.stringify(file))).toEqual(file);
    const empty = structuredClone(file);
    empty.drafts.live.args.code = "";
    empty.drafts.score.args.abcNotation = "unfinished";
    expect(parseStudioFile(JSON.stringify(empty))).toEqual(empty);

    for (const bad of [
      { ...file, version: 2 }, { ...file, drafts: {} },
      { ...file, drafts: { ...file.drafts, live: { args: { code: 's("bd")', autoplay: true } } } },
      { ...file, drafts: { ...file.drafts, score: { ...file.drafts.score, settings: { loop: "false" } } } },
      { ...file, drafts: { ...file.drafts, live: { args: { code: "x".repeat(65537) } } } },
    ]) {
      expect(() => parseStudioFile(JSON.stringify(bad))).toThrow("Unsupported session");
    }
    expect(() => parseStudioFile("{bad")).toThrow();
    expect(() => parseStudioFile(" ".repeat(2_000_001))).toThrow("2 MB");

    const liveDraft = { args: { code: "setcps(1)\ns(\"bd\")", bpm: 120 } };
    expect(draftSignature("live", liveDraft)).toBe(draftSignature("live", { args: { ...liveDraft.args, bpm: 240 } }));
    expect(savedDraft("live", liveDraft).args).not.toHaveProperty("bpm");
    expect(draftSignature("score", file.drafts.score)).not.toBe(
      draftSignature("score", { ...file.drafts.score, settings: { ...file.drafts.score.settings, room: true } }),
    );
  });

  it("connectStudioTools handles missing/legacy/failing APIs and chatHandoff omits private explanation", async () => {
    const status = vi.fn();
    const register = vi.fn();
    await connectStudioTools([{}, undefined], register, status);
    expect(register).not.toHaveBeenCalled();
    expect(status).toHaveBeenLastCalledWith("WebMCP unavailable. Use Copy for chat.");

    const legacy = { registerTool: vi.fn() };
    await connectStudioTools([{}, legacy], register, status);
    expect(register).toHaveBeenCalledWith(legacy);
    expect(status).toHaveBeenLastCalledWith("Agent tools ready");

    await connectStudioTools([{ registerTool: vi.fn() }], async () => { throw new Error("Not supported"); }, status);
    expect(status).toHaveBeenLastCalledWith("Some agent tools could not load. Use Copy for chat or reload.");

    const text = chatHandoff({ passage: { mode: "live", revision: 2, from: 5, to: 7, text: "bd" }, explanation: "private explanation", replacement: "sd" }, "Make this softer.");
    expect(text).toContain("Make this softer.");
    expect(text).toContain("bd");
    expect(text).toContain("sd");
    expect(text).not.toContain("private explanation");
  });

  it("score playback intent refuses empty drafts and cancels cleanly across resume, priming, or start", async () => {
    const source = readFileSync(new URL("../src/mcp-app.ts", import.meta.url), "utf8");
    const adapter = source.slice(source.indexOf("const studioSession = createStudioSession({"));
    const playBody = adapter.slice(adapter.indexOf("  play: async (isCancelled) => {") + "  play: async (isCancelled) => {".length, adapter.indexOf("\n  stop: () => {")).replace(/\n  },\s*$/, "");

    function scoreFixture(draft = "X:1\nK:C\nCDEF|") {
      let generation = 0;
      let cancelled = false;
      const editorEl = { value: draft };
      const control = { play: vi.fn(async () => {}) };
      const state = { currentAbc: draft, synthControl: control };
      const resume = vi.fn(async () => true);
      const applyEdit = vi.fn(async () => {});
      const status = vi.fn();
      const release = vi.fn();
      const run = new Function("deps", `return (async () => {
        const { editorEl, state, resumeAudioContext, applyEditorAbc, setStatus, releaseStaleControl, isCancelled, currentGeneration } = deps;
        const setEditorMessage = () => {}; const audioContext = () => ({}); const AUDIO_RESUME_TIMEOUT_MS = 1;
        const disposed = false; let playPresses = 0; const statusEl = { classList: { contains: () => false } };
        const readTransport = () => ({ wasPlaying: false }); const ownSynthControl = () => {};
        const renderGeneration = currentGeneration(); const isStale = value => value !== currentGeneration();
        ${playBody}
      })();`);
      return {
        editorEl, state, control, resume, applyEdit, status, release,
        stop: () => { cancelled = true; generation++; },
        play: () => run({ editorEl, state, resumeAudioContext: resume, applyEditorAbc: applyEdit, setStatus: status, releaseStaleControl: release, isCancelled: () => cancelled, currentGeneration: () => generation }),
      };
    }

    const empty = scoreFixture("  \n");
    await empty.play();
    expect(empty.control.play).not.toHaveBeenCalled();
    expect(empty.status).toHaveBeenCalledWith("Enter ABC notation before playing", true);

    const f1 = scoreFixture();
    const resGate = deferred<boolean>();
    f1.resume.mockReturnValueOnce(resGate.promise);
    const p1 = f1.play();
    f1.stop();
    resGate.resolve(true);
    await p1;
    expect(f1.control.play).not.toHaveBeenCalled();

    const f2 = scoreFixture();
    f2.state.currentAbc = "old score";
    const primeGate = deferred<void>();
    f2.applyEdit.mockReturnValueOnce(primeGate.promise);
    const p2 = f2.play();
    await Promise.resolve();
    f2.stop();
    primeGate.resolve();
    await p2;
    expect(f2.control.play).not.toHaveBeenCalled();

    const f3 = scoreFixture();
    const startGate = deferred<void>();
    f3.control.play.mockReturnValueOnce(startGate.promise);
    const p3 = f3.play();
    await Promise.resolve();
    f3.stop();
    startGate.resolve();
    await p3;
    expect(f3.release).toHaveBeenCalledWith(f3.control, 0);

    const f4 = scoreFixture();
    const draftGate = deferred<boolean>();
    f4.resume.mockReturnValueOnce(draftGate.promise);
    const p4 = f4.play();
    f4.editorEl.value = "a newer draft";
    draftGate.resolve(true);
    await p4;
    expect(f4.control.play).not.toHaveBeenCalled();
    expect(f4.applyEdit).not.toHaveBeenCalled();
  });

  it("strudel sound preview bounds auditions, cancels across async gates, and generates valid beginner examples", async () => {
    const gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
    const ctx = { currentTime: 0, state: "running", destination: {}, resume: vi.fn().mockResolvedValue(undefined), createGain: () => gain };
    const voice = { node: { connect: vi.fn(), disconnect: vi.fn() }, stop: vi.fn() };
    const preview = createSoundPreview(() => ctx as any);

    // Late sample load after Stop
    let finish!: (v: any) => void;
    const p1 = preview.play({ onTrigger: () => new Promise((r) => { finish = r; }) }, "piano", 0);
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    preview.stop();
    expect(await p1).toBe(false);
    finish(voice);
    await Promise.resolve();
    expect(voice.node.connect).not.toHaveBeenCalled();
    expect(voice.stop).toHaveBeenCalled();

    // Pending resume cancelled
    ctx.resume.mockReturnValueOnce(new Promise(() => {}));
    const pResume = preview.play({ onTrigger: vi.fn() }, "piano", 0);
    preview.stop();
    expect(await pResume).toBe(false);

    // Cancels sample prep before trigger
    let prepDone!: () => void;
    const prepPreview = createSoundPreview(() => ctx as any, () => new Promise<void>((r) => { prepDone = r; }));
    const prepTrigger = vi.fn(() => voice as any);
    const pPrep = prepPreview.play({ onTrigger: prepTrigger }, "piano", 0);
    await vi.waitFor(() => expect(prepDone).toBeTypeOf("function"));
    prepPreview.stop();
    expect(await pPrep).toBe(false);
    prepDone();
    await Promise.resolve();
    expect(prepTrigger).not.toHaveBeenCalled();

    // Bounded audition + hanging sample timeout recovery
    vi.useFakeTimers();
    expect(await preview.play({ onTrigger: () => voice as any }, "triangle", 0)).toBe(true);
    expect(gain.gain.value).toBe(0.22);
    await vi.advanceTimersByTimeAsync(1800);
    expect(gain.gain.value).toBe(0);

    const hanging = preview.play({ onTrigger: () => new Promise(() => {}) }, "piano", 0);
    await vi.advanceTimersByTimeAsync(1800);
    expect(await hanging).toBe(false);
    expect(await preview.play({ onTrigger: () => voice as any }, "triangle", 0)).toBe(true);
    preview.stop();

    for (const name of ["bd", "piano", "marimba", "triangle"]) {
      expect([...sounds.samples, ...sounds.synths]).toContain(name);
      expect(() => transpiler(soundExample(name, name === "triangle" ? "synth" : "sample", 2))).not.toThrow();
    }
    expect(soundExample('odd"name', "sample")).toBe('s("odd\\"name").gain(0.35)');
    expect(errorSuggestion("sound nonexistent not found! Is it loaded?")).toContain("Search Sounds");
  });
});
