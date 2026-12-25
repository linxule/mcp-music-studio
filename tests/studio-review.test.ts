import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAudition } from "../dev/studio-audition";
import { installReview } from "../dev/studio-review";
import { askAboutSelectionMessage, chatHandoff, lineRange } from "../src/studio-handoff";
import { checkPassage, proposedArgs, type Review, type SharedReview } from "../src/studio-review";
import { installStudioReviewPanel, reviewPanelMode } from "../src/studio-review-panel";
import { studioSchemasFor } from "./helpers/studio-schemas";
import { createStudioSession, type StudioCommand, type StudioSnapshot, type StudioState } from "../src/studio-session";
import { fakeDocument } from "./helpers/dom-stubs";
import { fakeExtApp } from "./helpers/studio-harness";

const audition = vi.hoisted(() => ({ load: vi.fn(), dispose: vi.fn() }));
vi.mock("../dev/studio-audition", () => ({ createAudition: vi.fn(() => audition) }));

const disposeList: Array<() => void> = [];
beforeEach(() => {
  vi.mocked(createAudition).mockClear();
  audition.dispose.mockReset();
  audition.load.mockReset();
  audition.load.mockResolvedValue({ error: null });
});
afterEach(() => {
  disposeList.splice(0).forEach((fn) => fn());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("reviewing music passages (pure review transforms & handoff formatting)", () => {
  const source = "X:1\nT:Test\nM:4/4\nL:1/8\nK:Am\nA2 c2 e2 c2 |";
  const state = {
    instanceId: "test-score", mode: "score" as const,
    args: { abcNotation: source, instrument: "Acoustic Grand Piano" },
    revision: 4, settings: { warp: 110 }, playback: "stopped", status: "Ready", error: null,
  };
  const from = source.indexOf("A2");
  const review: Review = {
    passage: { instanceId: "test-score", mode: "score", revision: 4, from, to: from + 12, text: "A2 c2 e2 c2 " },
    explanation: "Let the phrase rise.",
    replacement: "A2 c2 e2 a2 ",
  };

  it("previews local edits, supports deletion/insertion/UTF-16 offsets, and rejects stale/invalid ranges", async () => {
    const before = structuredClone(state);
    const args = proposedArgs(review, state);
    expect(args.abcNotation).toBe(source.replace("A2 c2 e2 c2", "A2 c2 e2 a2"));
    expect(args.instrument).toBe(state.args.instrument);
    expect(state).toEqual(before);

    expect(() => proposedArgs(review, { ...state, revision: 5 })).toThrow("draft changed");
    expect(() => proposedArgs(review, { ...state, args: { ...state.args, abcNotation: source.replace("A2", "B2") } })).toThrow("no longer matches");
    for (const bad of [-1, 1.5, source.length + 1]) {
      expect(() => checkPassage({ ...review.passage, from: bad }, state)).toThrow("outside the draft");
    }
    expect(() => proposedArgs({ ...review, replacement: undefined }, state)).toThrow("no proposed edit");

    expect(proposedArgs({ ...review, replacement: "" }, state).abcNotation).toBe(source.slice(0, from) + source.slice(from + 12));
    expect(proposedArgs({ ...review, passage: { ...review.passage, to: from, text: "" }, replacement: "!p!" }, state).abcNotation).toBe(source.slice(0, from) + "!p!" + source.slice(from));

    const live = { ...state, mode: "live" as const, args: { code: '// 🎵\ns("bd")', bpm: 120, title: "Beat" } };
    const begin = live.args.code.indexOf("bd");
    expect(proposedArgs({ passage: { instanceId: "test-score", mode: "live", revision: 4, from: begin, to: begin + 2, text: "bd" }, explanation: "Change.", replacement: "sd" }, live)).toEqual({
      code: '// 🎵\ns("sd")', title: "Beat",
    });

    const current: StudioSnapshot = { ...state, selection: { from: 0, to: 0, text: "" } };
    const session = createStudioSession(
      { read: () => structuredClone(current), apply: async (a, s) => { current.args = a; current.settings = s; }, play: async () => {}, stop: () => {} },
      { mode: "score", schemas: studioSchemasFor("score") },
    );
    disposeList.push(() => session.dispose());
    current.selection = { from, to: from + 12, text: review.passage.text };
    const selected = await session({ action: "get" });
    expect(selected.revision).toBe(0);
    const updatedReview = { ...review, passage: { ...review.passage, instanceId: selected.instanceId, revision: selected.revision } };
    const applied = await session({ action: "set", args: proposedArgs(updatedReview, selected), expectedRevision: selected.revision, instanceId: selected.instanceId });
    expect(applied.settings).toEqual(state.settings);
    expect((await session({ action: "undo", expectedRevision: applied.revision, instanceId: applied.instanceId })).args).toEqual(state.args);
  });

  it("computes reviewPanelMode, lineRange, and askAboutSelectionMessage / chatHandoff formatting", () => {
    expect(reviewPanelMode("MusicStudioDevHost")).toBe("full");
    for (const host of ["Claude", "claude-ai", "Music Studio share page", "", undefined]) {
      expect(reviewPanelMode(host)).toBe("compact");
    }

    const linesSrc = "a\nbb\nccc\n";
    expect(lineRange(linesSrc, 0, 1)).toEqual({ first: 1, last: 1 });
    expect(lineRange(linesSrc, 2, 8)).toEqual({ first: 2, last: 3 });
    expect(lineRange(linesSrc, 2, 5)).toEqual({ first: 2, last: 2 });
    expect(lineRange(linesSrc, -4, 99)).toEqual({ first: 1, last: 4 });

    const strudelMsg = askAboutSelectionMessage({ mode: "live", text: 's("bd sd")', lines: { first: 3, last: 5 } });
    expect(strudelMsg).toBe('Explain this passage and suggest one small change.\n\nMusic Studio — Strudel, lines 3–5:\n\n```\ns("bd sd")\n```');
    expect(strudelMsg).not.toMatch(/explain-selection|suggest-edit|requestId|instanceId/);
    expect(askAboutSelectionMessage({ mode: "score", text: "CDEF|", lines: { first: 4, last: 4 } })).toContain("Music Studio — ABC notation, line 4:");
    expect(askAboutSelectionMessage({ mode: "live", text: "x", inSession: true })).toContain("update-session");
    expect(askAboutSelectionMessage({ mode: "live", text: "x" })).not.toContain("update-session");
    expect(askAboutSelectionMessage({ mode: "live", text: "note(`c e g`) // ```" })).toContain("\n````\nnote(`c e g`) // ```\n````");

    const handoff = chatHandoff({
      requestId: "r1",
      passage: { instanceId: "i", mode: "live", revision: 1, from: 0, to: 2, text: "bd" },
      question: "Why?", explanation: "", stale: false,
    } as never);
    expect(handoff).toContain("explain-selection/suggest-edit");
    expect(handoff).toContain("Review requestId: r1");
  });
});

describe("installStudioReviewPanel (chat host compact button & dev harness panel)", () => {
  function liveSession(selection: StudioSnapshot["selection"]) {
    const code = 'setcps(0.5)\ns("bd sd")\nnote("c e g")';
    const draft: StudioSnapshot = { args: { code, title: "T" }, playback: "stopped", error: null, status: "Ready", selection };
    const session = createStudioSession(
      { read: () => structuredClone(draft), apply: async () => {}, play: async () => {}, stop: () => {} },
      { mode: "live", schemas: studioSchemasFor("live") },
    );
    disposeList.push(() => session.dispose());
    return { session, draft };
  }
  /** The page's own word, and what it is told to say. */
  function wordOn({ doc, created }: ReturnType<typeof fakeDocument>) {
    const button = doc.createElement("button") as unknown as HTMLButtonElement;
    created.length = 0;
    return { button, say: vi.fn() };
  }

  it("waits for handshake, sends the selection when the page's word is pressed, and says so", async () => {
    const dom = fakeDocument(["send-btn", "end-btn"]), { doc, byId, created } = dom;
    vi.stubGlobal("document", doc);
    const { app, sendMessage } = fakeExtApp("Claude");
    const { session } = liveSession({ from: 12, to: 22, text: 's("bd sd")' });
    byId.get("end-btn")!.hidden = false;
    const word = wordOn(dom), { button } = word;
    installStudioReviewPanel(app, session, word);
    expect(created).toHaveLength(0);
    await app.connect();
    expect(created.some((el) => el.tagName === "details")).toBe(false);

    button.click();
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce());
    const text = (sendMessage.mock.calls[0][0] as { content: Array<{ text: string }> }).content[0].text;
    expect(text).toContain('s("bd sd")');
    expect(text).toContain("Strudel, line 2:");
    expect(text).toContain("update-session");
    expect((await session({ action: "get" })).sharedReview).toBeNull();

    await vi.waitFor(() => expect(word.say).toHaveBeenLastCalledWith("Sent to chat"));

    session.dispose();
    button.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(sendMessage).toHaveBeenCalledOnce();
  });

  it("asks for a selection when there is none, copies in-gesture without ui/message, and refuses stale readback", async () => {
    const emptyDom = fakeDocument(["send-btn"]);
    vi.stubGlobal("document", emptyDom.doc);
    const { app: appEmpty } = fakeExtApp("Claude");
    const { session: sEmpty } = liveSession({ from: 4, to: 4, text: "" });
    const nothing = wordOn(emptyDom);
    installStudioReviewPanel(appEmpty, sEmpty, nothing);
    await appEmpty.connect();
    nothing.button.click();
    await vi.waitFor(() => expect(nothing.say).toHaveBeenLastCalledWith("Select some code first"));

    const dom = fakeDocument(["send-btn"]), { doc } = dom;
    vi.stubGlobal("document", doc);
    const writeText = vi.fn(async (_t: string) => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { app, sendMessage } = fakeExtApp("Some host", {});
    const { session, draft } = liveSession({ from: 12, to: 22, text: 's("bd sd")' });
    const { button, say } = wordOn(dom);
    installStudioReviewPanel(app, session, { button, say });
    await app.connect();
    await new Promise((r) => setTimeout(r, 20));

    button.click();
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0][0]).toContain('s("bd sd")');
    expect(writeText.mock.calls[0][0]).not.toContain("update-session");
    expect(sendMessage).not.toHaveBeenCalled();

    writeText.mockClear();
    draft.selection = { from: 23, to: 36, text: 'note("c e g")' };
    doc.dispatchEvent(new Event("selectionchange"));
    button.click();
    expect(writeText).not.toHaveBeenCalled();
    expect(say).toHaveBeenLastCalledWith("One moment — tap again");
    await new Promise((r) => setTimeout(r, 20));
    button.click();
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0][0]).toContain('note("c e g")');
  });

  it("handles pre-handshake dispose, nameless hosts, post-dispose send, dev panel, and standalone studio skip", async () => {
    const d1 = fakeDocument(["send-btn"]);
    vi.stubGlobal("document", d1.doc);
    const { app: a1 } = fakeExtApp("MusicStudioDevHost");
    const { session: s1 } = liveSession({ from: 0, to: 0, text: "" });
    installStudioReviewPanel(a1, s1, wordOn(d1));
    s1.dispose();
    await expect(a1.connect()).resolves.toBeUndefined();
    expect(d1.created).toHaveLength(0);

    const d2 = fakeDocument(["send-btn"]);
    vi.stubGlobal("document", d2.doc);
    const { app: a2, sendMessage } = fakeExtApp("Claude");
    (a2 as { getHostVersion: () => unknown }).getHostVersion = () => undefined;
    const { session: s2 } = liveSession({ from: 12, to: 22, text: 's("bd sd")' });
    const { button: btn2, say: say2 } = wordOn(d2);
    installStudioReviewPanel(a2, s2, { button: btn2, say: say2 });
    await a2.connect();
    btn2.click();
    s2.dispose();
    await new Promise((r) => setTimeout(r, 20));
    expect(sendMessage).not.toHaveBeenCalled();

    const d3 = fakeDocument(["send-btn"]);
    vi.stubGlobal("document", d3.doc);
    const { app: a3 } = fakeExtApp("MusicStudioDevHost");
    installStudioReviewPanel(a3, liveSession({ from: 0, to: 0, text: "" }).session, wordOn(d3));
    await a3.connect();
    expect(d3.created.find((el) => el.tagName === "details")?.id).toBe("studio-review-panel");

    const d4 = fakeDocument(["send-btn"]);
    vi.stubGlobal("document", d4.doc);
    const { app: a4 } = fakeExtApp("MusicStudioDevHost");
    await a4.connect();
    installStudioReviewPanel(a4, liveSession({ from: 0, to: 0, text: "" }).session, wordOn(d4));
    expect(d4.created.find((el) => el.tagName === "details")?.id).toBe("studio-review-panel");

    const d5 = fakeDocument(["send-btn"]);
    d5.doc.documentElement.dataset.studio = "1";
    vi.stubGlobal("document", d5.doc);
    const { app: a5 } = fakeExtApp("Claude");
    installStudioReviewPanel(a5, liveSession({ from: 0, to: 0, text: "" }).session, wordOn(d5));
    await a5.connect();
    expect(d5.created).toHaveLength(0);
  });
});

describe("session-owned passage review & dev panel interactions", () => {
  function reviewStudio(source = 's("bd hh")') {
    const state: StudioSnapshot = { args: { code: source, title: "Beat" }, playback: "stopped", status: "Ready", error: null };
    const apply = vi.fn(async (args: Record<string, unknown>, settings?: Record<string, unknown>, _c?: () => boolean, onCommit?: () => void) => {
      state.args = args; state.settings = settings; state.playback = "stopped"; onCommit?.();
    });
    const play = vi.fn(async () => {});
    const session = createStudioSession({ read: () => structuredClone(state), apply, play, stop: () => { state.playback = "stopped"; } }, { mode: "live", schemas: studioSchemasFor("live") });
    disposeList.push(() => session.dispose());
    async function begin(question = "Make the drums gentler") {
      const current = await session({ action: "get" });
      const from = String(current.args.code).indexOf("bd");
      const passage = { instanceId: current.instanceId, mode: current.mode, revision: current.revision, from, to: from + 2, text: "bd" };
      return (await session({ action: "review-start", instanceId: current.instanceId, expectedRevision: current.revision, passage, question })).sharedReview!;
    }
    const stage = (review: SharedReview, replacement = "sd") =>
      session({ action: "review-stage", instanceId: session.instanceId, requestId: review.requestId, passage: review.passage, explanation: "Use a softer drum.", replacement });
    return { state, session, apply, play, begin, stage };
  }

  it("supersedes old questions, preserves empty question keystrokes, freezes passages, and checks bounds", async () => {
    const { begin, stage, session, state, apply } = reviewStudio();
    const first = await begin("What ");
    const second = await begin("");
    expect(second.requestId).not.toBe(first.requestId);
    expect(second.question).toBe("");
    await expect(stage(first)).rejects.toThrow("superseded");
    expect((await stage(second)).sharedReview!.question).toBe("");
    expect(chatHandoff(second)).toContain("Explain this passage.");
    await expect(session({ action: "review-clear", instanceId: session.instanceId, requestId: first.requestId })).rejects.toThrow("superseded");

    const review = await begin();
    state.selection = { from: 6, to: 8, text: "hh" };
    await expect(session({
      action: "review-stage", instanceId: session.instanceId, requestId: review.requestId,
      explanation: "Change it", replacement: "cp", passage: { ...review.passage, from: 6, to: 8, text: "hh" },
    })).rejects.toThrow("frozen request");
    const staged = await stage(review);
    const applied = await session({ action: "review-apply", instanceId: session.instanceId, requestId: review.requestId, expectedRevision: staged.revision });
    expect(applied.args.code).toBe('s("sd hh")');
    expect(applied.sharedReview).toBeNull();
    expect(apply).toHaveBeenCalledOnce();

    const big = reviewStudio('s("bd")' + " ".repeat(65536 - 7));
    const bigRev = await big.begin();
    const bigStaged = await big.stage(bigRev, "longer");
    await expect(big.session({ action: "review-apply", instanceId: big.session.instanceId, requestId: bigRev.requestId, expectedRevision: bigStaged.revision })).rejects.toThrow();
    expect(big.apply).not.toHaveBeenCalled();
  });

  it("marks source/settings races stale once without reviving and isolates failed/cancelled/raced apply", async () => {
    for (const mutate of [(s: StudioSnapshot) => { s.args.code = 's("bd cp")'; }, (s: StudioSnapshot) => { s.settings = {}; }]) {
      const { begin, stage, session, state } = reviewStudio();
      const review = await begin();
      const listener = vi.fn();
      session.onReviewChange(listener);
      mutate(state);
      expect((await session({ action: "get" })).sharedReview!.stale).toBe(true);
      const count = listener.mock.calls.length;
      await session({ action: "get" });
      expect(listener).toHaveBeenCalledTimes(count);
      await expect(stage(review)).rejects.toThrow("stale");
      state.args.code = 's("bd hh")';
      state.settings = undefined;
      await expect(session({ action: "review-apply", instanceId: session.instanceId, requestId: review.requestId, expectedRevision: (await session({ action: "get" })).revision })).rejects.toThrow("stale");
    }

    const hUndo = reviewStudio();
    hUndo.state.args.code = '// human draft\ns("bd hh")';
    const orig = structuredClone(hUndo.state.args);
    const rUndo = await hUndo.begin();
    const sUndo = await hUndo.stage(rUndo);
    const aUndo = await hUndo.session({ action: "review-apply", instanceId: hUndo.session.instanceId, requestId: rUndo.requestId, expectedRevision: sUndo.revision });
    expect((await hUndo.session({ action: "undo", instanceId: hUndo.session.instanceId, expectedRevision: aUndo.revision })).args).toEqual(orig);

    const hErr = reviewStudio();
    const rErr = await hErr.begin();
    const sErr = await hErr.stage(rErr);
    hErr.apply.mockImplementationOnce(async (args, _s, _c, onCommit) => { hErr.state.args = args; onCommit?.(); hErr.state.error = "Rendering failed"; });
    expect(await hErr.session({ action: "review-apply", instanceId: hErr.session.instanceId, requestId: rErr.requestId, expectedRevision: sErr.revision })).toMatchObject({
      error: "Rendering failed", canUndo: true, sharedReview: { requestId: rErr.requestId, stale: true, replacement: "sd" },
    });

    const hClear = reviewStudio();
    const rClear = await hClear.begin();
    const sClear = await hClear.stage(rClear);
    let resume!: () => void;
    hClear.apply.mockImplementationOnce(async (args, _s, cancelled, onCommit) => {
      await new Promise<void>((r) => { resume = r; });
      if (!cancelled?.()) { hClear.state.args = args; onCommit?.(); }
    });
    const pending = hClear.session({ action: "review-apply", instanceId: hClear.session.instanceId, requestId: rClear.requestId, expectedRevision: sClear.revision });
    await hClear.session({ action: "review-clear", instanceId: hClear.session.instanceId, requestId: rClear.requestId });
    resume();
    await expect(pending).rejects.toThrow("not applied");
    await expect(hClear.stage(rClear)).rejects.toThrow("cleared");
    const fresh = await hClear.begin();
    hClear.session.dispose();
    await expect(hClear.stage(fresh)).rejects.toThrow("disposed");

    const hNoop = reviewStudio();
    const rNoop = await hNoop.begin();
    const sNoop = await hNoop.stage(rNoop);
    hNoop.apply.mockImplementationOnce(async () => {});
    await expect(hNoop.session({ action: "review-apply", instanceId: hNoop.session.instanceId, requestId: rNoop.requestId, expectedRevision: sNoop.revision })).rejects.toThrow("not applied");
    expect((await hNoop.session({ action: "get" })).canUndo).toBe(false);

    for (const humanEdit of [false, true]) {
      const hThrow = reviewStudio();
      const rt = await hThrow.begin();
      const st = await hThrow.stage(rt);
      hThrow.apply.mockImplementationOnce(async () => { if (humanEdit) hThrow.state.args.code = 's("bd cp")'; throw new Error("Cancelled before commit"); });
      await expect(hThrow.session({ action: "review-apply", instanceId: hThrow.session.instanceId, requestId: rt.requestId, expectedRevision: st.revision })).rejects.toThrow("Cancelled before commit");
      const cur = await hThrow.session({ action: "get" });
      expect(cur.canUndo).toBe(false);
      expect(cur.sharedReview).toMatchObject({ requestId: rt.requestId, stale: humanEdit });
    }

    const hReceipt = reviewStudio();
    const rr = await hReceipt.begin();
    const sr = await hReceipt.stage(rr);
    let resRec!: () => void;
    hReceipt.apply.mockImplementationOnce(async (args, _s, _c, onCommit) => {
      hReceipt.state.args = args; onCommit?.();
      await new Promise<void>((r) => { resRec = r; });
    });
    const pRec = hReceipt.session({ action: "review-apply", instanceId: hReceipt.session.instanceId, requestId: rr.requestId, expectedRevision: sr.revision });
    hReceipt.state.args.code = 's("cp") // human edit after approved commit';
    resRec();
    expect(await pRec).toMatchObject({ args: { code: 's("cp") // human edit after approved commit' }, sharedReview: null, canUndo: true });

    const hMatch = reviewStudio();
    const rm = await hMatch.begin();
    const sm = await hMatch.stage(rm);
    hMatch.apply.mockImplementationOnce(async (args) => { hMatch.state.args = args; });
    await expect(hMatch.session({ action: "review-apply", instanceId: hMatch.session.instanceId, requestId: rm.requestId, expectedRevision: sm.revision })).rejects.toThrow("not applied");
    expect((await hMatch.session({ action: "get" })).canUndo).toBe(false);

    const hGuard = reviewStudio();
    const rg = await hGuard.begin();
    const sg = await hGuard.stage(rg);
    hGuard.apply.mockImplementationOnce(async () => {
      hGuard.state.args.code = 's("cp")';
      hGuard.state.error = "The editor changed while loading. Read the current session before editing again.";
    });
    await expect(hGuard.session({ action: "review-apply", instanceId: hGuard.session.instanceId, requestId: rg.requestId, expectedRevision: sg.revision })).rejects.toThrow("not applied. The editor changed while loading");
    await expect(hGuard.session({ action: "undo", instanceId: hGuard.session.instanceId, expectedRevision: (await hGuard.session({ action: "get" })).revision })).rejects.toThrow("No agent edit");
  });

  async function uiFixture(mode: "live" | "score" = "score") {
    const ids = [
      "passage-question", "review-status", "audition", "hear-suggestion", "apply-suggestion", "capture-selection",
      "dismiss-suggestion", "try-edit", "review-content", "review-empty", "passage-label", "selected-passage",
      "review-explanation", "suggestion", "proposed-passage", "replacement", "manual-edit", "copy-status",
      "copy-fallback", "copy-fallback-label", "audition-player", "copy-passage", "stop-preview",
    ];
    const { doc, el } = fakeDocument(ids);
    el("passage-question").value = "Explain this phrase.";
    vi.stubGlobal("document", doc);
    const source = mode === "live" ? 's("bd")' : "X:1\nK:C\nCDEF|";
    let active = mode;
    const draft: StudioSnapshot = {
      args: { [mode === "live" ? "code" : "abcNotation"]: source, title: "Phrase" },
      playback: "stopped", error: null, status: "Ready",
      selection: mode === "live" ? { from: 3, to: 5, text: "bd" } : { from: 0, to: source.length, text: source },
    };
    const apply = vi.fn(async (args: Record<string, unknown>, settings?: Record<string, unknown>, _c?: () => boolean, onCommit?: () => void) => {
      draft.args = args; draft.settings = settings; onCommit?.();
    });
    const play = vi.fn(async () => { throw new Error("No automatic playback"); });
    const session = createStudioSession({ read: () => structuredClone(draft), apply, play, stop: () => {} }, { mode, schemas: studioSchemasFor(mode) });
    let panel!: ReturnType<typeof installReview>;
    const request = vi.fn(async (_m: "live" | "score", command: StudioCommand): Promise<StudioState> => {
      const next = await session({ ...command, instanceId: command.instanceId ?? session.instanceId });
      panel.sync(mode, next);
      return next;
    });
    const stopPrimary = vi.fn(() => session({ action: "stop", instanceId: session.instanceId }));
    panel = installReview({ active: () => active, request, stopPrimary, log: () => {} });
    disposeList.push(() => { panel.stop(); session.dispose(); });
    const before = await request(mode, { action: "get" });
    const started = await request(mode, {
      action: "review-start", expectedRevision: before.revision, question: el("passage-question").value,
      passage: { instanceId: before.instanceId, mode, revision: before.revision, ...draft.selection! },
    });
    return {
      el, panel, request, session, draft, apply, play, started, stopPrimary,
      changeMode: () => { active = mode === "live" ? "score" : "live"; panel.changeMode(); },
      stage: () => panel.stage({ requestId: started.sharedReview!.requestId, passage: started.sharedReview!.passage, explanation: "Use a snare.", replacement: "sd" }),
    };
  }

  it("dev UI captures selection, auditions separately, cancels on Stop/mode switch/question edit, and applies with undo", async () => {
    const hCap = await uiFixture("live");
    const firstRequest = hCap.started.sharedReview!.requestId;
    hCap.el("capture-selection").click();
    await vi.waitFor(() => expect(hCap.panel.shared()?.requestId).not.toBe(firstRequest));
    expect(hCap.draft.args).toEqual({ code: 's("bd")', title: "Phrase" });
    expect(hCap.apply).not.toHaveBeenCalled();

    const h = await uiFixture("live");
    await h.stage();
    h.el("hear-suggestion").click();
    await vi.waitFor(() => expect(audition.load).toHaveBeenCalledOnce());
    expect(h.stopPrimary).toHaveBeenCalledOnce();
    expect(audition.load).toHaveBeenCalledWith({ code: 's("sd")', title: "Phrase" }, undefined);
    h.panel.stop();
    expect(audition.dispose).toHaveBeenCalledOnce();
    expect(h.el("audition").hidden).toBe(true);

    let resVal!: (v: StudioState) => void;
    const snap = await h.session({ action: "get" });
    h.request.mockImplementationOnce(() => new Promise((r) => { resVal = r; }));
    h.el("hear-suggestion").click();
    h.panel.stop();
    resVal(snap);
    await vi.waitFor(() => expect(h.el("capture-selection").disabled).toBe(false));
    expect(createAudition).toHaveBeenCalledTimes(1);

    let resLoad!: (v: { error: null }) => void;
    audition.load.mockImplementationOnce(() => new Promise((r) => { resLoad = r; }));
    h.el("hear-suggestion").click();
    await vi.waitFor(() => expect(audition.load).toHaveBeenCalledTimes(2));
    h.changeMode();
    resLoad({ error: null });
    await vi.waitFor(() => expect(h.el("capture-selection").disabled).toBe(false));
    expect(h.panel.shared()).toBeNull();
  });

  it("dev UI guards click-time stale edits, clipboard fallback, unstaged manual text, and live question input", async () => {
    const h = await uiFixture("live");
    await h.stage();
    h.draft.args.code = 's("hh")';
    h.el("apply-suggestion").click();
    await vi.waitFor(() => expect(h.el("review-status").textContent).toContain("draft changed"));
    expect(h.apply).not.toHaveBeenCalled();

    const hClip = await uiFixture("live");
    await hClip.stage();
    const clipboard = { writeText: vi.fn().mockRejectedValue(new Error("Denied")) };
    vi.stubGlobal("navigator", { clipboard });
    const fallback = hClip.el("copy-fallback");
    const select = vi.spyOn(fallback, "select");
    hClip.el("passage-question").focus();
    hClip.el("passage-question").value = "Make this softer.";
    hClip.el("passage-question").dispatchEvent(new Event("input"));
    await vi.waitFor(async () => expect((await hClip.session({ action: "get" })).sharedReview?.question).toBe("Make this softer."));
    hClip.el("copy-passage").click();
    await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalledOnce());
    expect(fallback.hidden).toBe(false);
    expect(select).toHaveBeenCalledOnce();
    expect(hClip.el("copy-status").textContent).toContain("Clipboard unavailable");

    const hErr = await uiFixture("live");
    await hErr.stage();
    hErr.draft.error = "Syntax error";
    hErr.el("apply-suggestion").click();
    await vi.waitFor(() => expect(hErr.el("review-status").textContent).toContain("Syntax error"));
    expect(hErr.el("review-status").textContent).toContain("Undo edit");

    const hScore = await uiFixture("score");
    hScore.el("replacement").value = "X:1\nK:C\nGABc|";
    await hScore.request("score", { action: "get" });
    expect(hScore.el("replacement").value).toBe("X:1\nK:C\nGABc|");
    const rev = hScore.started.sharedReview!;
    await hScore.request("score", { action: "review-stage", requestId: rev.requestId, passage: rev.passage, explanation: "Rises." });
    expect(hScore.el("replacement").value).toBe("X:1\nK:C\nGABc|");
    await hScore.request("score", { action: "review-stage", requestId: rev.requestId, passage: rev.passage, explanation: "Try.", replacement: "X:1\nK:C\ncdef|" });
    expect(hScore.el("replacement").value).toBe("X:1\nK:C\ncdef|");

    let finishPreview!: (v: { error: null }) => void;
    audition.load.mockImplementationOnce(() => new Promise((r) => { finishPreview = r; }));
    hScore.el("hear-suggestion").click();
    await vi.waitFor(() => expect(audition.load).toHaveBeenCalledOnce());
    hScore.el("passage-question").focus();
    hScore.el("passage-question").value = "";
    hScore.el("passage-question").dispatchEvent(new Event("input"));
    expect(audition.dispose).toHaveBeenCalledOnce();
    await vi.waitFor(async () => expect((await hScore.session({ action: "get" })).sharedReview?.question).toBe(""));
    hScore.el("passage-question").value = "What about rhythm?  ";
    hScore.el("passage-question").dispatchEvent(new Event("input"));
    await vi.waitFor(async () => {
      const cur = await hScore.session({ action: "get" });
      expect(cur.sharedReview?.question).toBe("What about rhythm?  ");
      expect(cur.sharedReview?.requestId).not.toBe(rev.requestId);
    });
    finishPreview({ error: null });
    await expect(hScore.session({ action: "review-stage", instanceId: hScore.session.instanceId, requestId: rev.requestId, passage: rev.passage, explanation: "Late", replacement: "bad" })).rejects.toThrow("superseded");
  });
});
