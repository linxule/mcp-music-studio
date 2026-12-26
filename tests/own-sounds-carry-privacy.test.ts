import { afterEach, describe, expect, it, vi } from "vitest";
import { readJs } from "../src/shared/js";
import { restoreSoundData, withoutSoundData } from "../src/shared/own-sound-shape";
import {
  appendEvents,
  coerceEvents,
  describeSession,
  ingestWidgetBatch,
  newSession,
  queuePattern,
} from "../src/shared/session";
import { createLifecycleController } from "../src/strudel-app/lifecycle-controller";
import {
  applyCarryLine,
  findOwnNames,
  stripCarryLine,
} from "../src/strudel-app/own-sounds";
import { createPlaybackCoordinator } from "../src/strudel-app/playback-coordinator";
import * as reports from "../src/strudel-app/reports";
import * as widgetState from "../src/strudel-app/state";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import { askAboutSelectionMessage, chatHandoff } from "../src/studio-handoff";
import { installStudioReviewPanel } from "../src/studio-review-panel";
import { createStudioSession, type StudioSnapshot, type StudioState } from "../src/studio-session";
import { JamSession } from "../worker/src/session-do";
import { fakeDocument } from "./helpers/dom-stubs";
import { fakeExtApp, mountStudioApp } from "./helpers/studio-harness";
import { studioSchemasFor } from "./helpers/studio-schemas";
import { fakeDoState } from "./helpers/worker-harness";

const ID = "abcdefghijklmnop";
const ORIGINAL_BYTES = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
  0x66, 0x6d, 0x74, 0x20, 0x10, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00,
  0x44, 0xac, 0x00, 0x00, 0x88, 0x58, 0x01, 0x00, 0x02, 0x00, 0x10, 0x00,
  0x64, 0x61, 0x74, 0x61, 0x00, 0x00, 0x00, 0x00,
]);
const FAKE_WAV_PAYLOAD = Buffer.from(ORIGINAL_BYTES).toString("base64");
const FAKE_OGG_PAYLOAD = "T2dnUwACAAAAAAAAAAA+2AAAEQAAAP//AQF2b3JiaXM=";
const CARRIED_UNTUNED = `samples({ mine: 'data:audio/wav;base64,${FAKE_WAV_PAYLOAD}' })`;
const CARRIED_TUNED = `samples({ mine: { c4: 'data:audio/wav;base64,${FAKE_WAV_PAYLOAD}' } })`;

function decodeFirstAudioDataUri(code: string): Uint8Array {
  const m = /data:audio\/[^;,'"]+;\s*base64,([A-Za-z0-9+/=_-]+)/i.exec(code);
  if (!m) throw new Error(`no audio data URI found in:\n${code}`);
  const bin = atob(m[1]!);
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

const cleanups: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((fn) => fn()));
  widgetState.setSession(null);
  widgetState.setCanUpdateModelContext(false);
  widgetState.setLastReportText("");
  widgetState.setSentCode("");
  vi.unstubAllGlobals();
});

// ------------------------------------------------------------ R6 + withoutSoundData

describe("withoutSoundData + R6 linear-time guarantee", () => {
  it("elides untuned and tuned carried WAV lines and keeps the pattern intact", () => {
    const code = `${CARRIED_UNTUNED};\nstack(s("mine*4"), s("bd ~ sd ~"))`;
    const elided = withoutSoundData(code);

    expect(elided).not.toContain(FAKE_WAV_PAYLOAD);
    expect(elided).toBe(
      `samples({ mine: 'data:audio/wav;base64,…(${FAKE_WAV_PAYLOAD.length} chars)' });\nstack(s("mine*4"), s("bd ~ sd ~"))`,
    );

    const tunedCode = `${CARRIED_TUNED};\nnote("c3 e3 g3").s("mine")`;
    const tunedElided = withoutSoundData(tunedCode);
    expect(tunedElided).not.toContain(FAKE_WAV_PAYLOAD);
    expect(tunedElided).toBe(
      `samples({ mine: { c4: 'data:audio/wav;base64,…(${FAKE_WAV_PAYLOAD.length} chars)' } });\nnote("c3 e3 g3").s("mine")`,
    );
  });

  it("handles multiple audio/* subtypes, MIME parameters, uppercase, and URL-safe base64, and is idempotent", () => {
    const urlSafe = "AbCdEf0123-_+/==";
    const code = [
      `samples({ mine: 'data:audio/ogg;codecs=opus;base64,${FAKE_OGG_PAYLOAD}' });`,
      `samples({ my_clip: 'data:audio/webm; codecs="opus"; rate=22050; base64,${urlSafe}' });`,
      `samples({ my_mp3: "DATA:AUDIO/MPEG;BASE64,SUQzBAAAAA==" });`,
      `samples({ my_x: 'data:audio/x-wav;base64,AAAA' });`,
      's("mine my_clip my_mp3 my_x")',
    ].join("\n");

    const once = withoutSoundData(code);
    expect(once).not.toContain(FAKE_OGG_PAYLOAD);
    expect(once).not.toContain(urlSafe);
    expect(once).not.toContain("SUQzBAAAAA==");
    expect(once).toContain(`data:audio/ogg;codecs=opus;base64,…(${FAKE_OGG_PAYLOAD.length} chars)`);
    expect(once).toContain(`data:audio/webm; codecs="opus"; rate=22050; base64,…(${urlSafe.length} chars)`);
    expect(once).toContain("DATA:AUDIO/MPEG;BASE64,…(12 chars)");
    expect(once).toContain("data:audio/x-wav;base64,…(4 chars)");
    expect(once).toContain('s("mine my_clip my_mp3 my_x")');
    expect(withoutSoundData(once)).toBe(once);
  });

  it("leaves non-audio data URIs and empty/non-base64 near-misses untouched", () => {
    const imageUri = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
    const textUri = "data:text/plain;base64,SGVsbG8gd29ybGQ=";
    const emptyAudio = "samples({ mine: 'data:audio/wav;base64,' })";
    const docEllipsis = "samples({ mine: 'data:audio/wav;base64,...' })";
    const raw = [
      `const img = "${imageUri}";`,
      `const txt = "${textUri}";`,
      emptyAudio,
      docEllipsis,
      's("bd*4")',
    ].join("\n");

    expect(withoutSoundData(raw)).toBe(raw);
  });

  it("R6: stays linear-time (< 25 ms) on 64 KB of repeated data:audio/x; without base64,", () => {
    const unit = "data:audio/x;";
    const hostile = unit.repeat(Math.ceil(65_536 / unit.length));
    expect(hostile.length).toBeGreaterThanOrEqual(65_536);

    const t0 = performance.now();
    expect(withoutSoundData(hostile)).toBe(hostile);
    expect(performance.now() - t0).toBeLessThan(25);

    const t1 = performance.now();
    expect(restoreSoundData(`${hostile} chars)`, `${CARRIED_UNTUNED}`)).toBe(`${hostile} chars)`);
    expect(performance.now() - t1).toBeLessThan(25);

    const repeatedParams = `data:audio/wav${";p=1".repeat(20_000)}'`;
    const t2 = performance.now();
    expect(withoutSoundData(repeatedParams)).toBe(repeatedParams);
    expect(performance.now() - t2).toBeLessThan(25);
  });
});

// ------------------------------------------------------------ R1: session storage vs model boundary

describe("R1: session stores edit.code whole for /current while describeSession elides for the model", () => {
  it("keeps full data URI through coerceEvents and /current, while describeSession shows marker + plain sentence", async () => {
    const rawCode = `${CARRIED_UNTUNED};\ns("mine*4").gain(0.9)`;

    // 1. coerceEvents keeps the stored edit whole with real char count.
    const coerced = coerceEvents([{ t: "edit", cycle: 4, code: rawCode, chars: rawCode.length }]);
    expect(coerced).toHaveLength(1);
    const ev = coerced[0]!;
    expect(ev.t).toBe("edit");
    if (ev.t !== "edit") throw new Error("expected edit");
    expect(ev.code).toBe(rawCode);
    expect(ev.chars).toBe(rawCode.length);

    // 2. End-to-end JamSession: /current hands joining second screen playable bytes; /state shows marker + note.
    const state = fakeDoState();
    let now = 10_000;
    const obj = new JamSession({ storage: state.storage }, undefined, () => now);
    const call = (path: string, init?: RequestInit) => obj.fetch(new Request(`https://session/${path}`, init));
    await call(`init?id=${ID}`, { method: "POST" });
    await call("events", {
      method: "POST",
      body: JSON.stringify({
        client: "screen-1",
        events: [
          { n: 1, t: "joined", host: "claude.ai" },
          { n: 2, t: "edit", cycle: 6, code: rawCode, chars: rawCode.length },
        ],
      }),
    });

    const current = (await (await call("current")).json()) as { code: string; source: string };
    expect(current.source).toBe("edit");
    expect(current.code).toBe(rawCode);
    expect(decodeFirstAudioDataUri(current.code)).toEqual(ORIGINAL_BYTES);

    const described = ((await (await call("state")).json()) as { text: string }).text;
    expect(described).not.toContain(FAKE_WAV_PAYLOAD);
    expect(described).toContain(`(${rawCode.length} chars)`);
    expect(described).toContain(`data:audio/wav;base64,…(${FAKE_WAV_PAYLOAD.length} chars)`);
    expect(described).toContain('s("mine*4").gain(0.9)');
    expect(described).toContain("`…(N chars)` stands for the listener's carried sound; keep that line as it is.");
  });

  it("does not print the carried-sound note in describeSession when the human's edit has no carried sound", () => {
    const data = newSession(ID, 0);
    appendEvents(
      data,
      [
        { t: "joined", host: "claude.ai" },
        { t: "edit", cycle: 2, code: 's("bd*4")', chars: 9 },
      ],
      1000,
    );
    const out = describeSession(data, 2000);
    expect(out).toContain('s("bd*4")');
    expect(out).not.toContain("stands for the listener's carried sound");
  });

  it("defends in describeSession even when an uncoerced legacy edit/report/applied event sits in SessionData", () => {
    const rawCode = `${CARRIED_TUNED};\nnote("c3 e3").s("mine")`;
    const data = newSession(ID, 0);
    appendEvents(
      data,
      [
        { t: "joined", host: "claude.ai" },
        { t: "report", text: `Syntax error near ${CARRIED_UNTUNED}` },
        { t: "applied", rev: 1, ok: false, cycle: null, error: `Unexpected token in ${CARRIED_UNTUNED}` },
        { t: "edit", cycle: 8, code: rawCode, chars: rawCode.length },
      ],
      1000,
    );
    data.pattern = { rev: 1, code: 's("mine")', quantize: 1, at: 900 };

    const out = describeSession(data, 2000);
    expect(out).not.toContain(FAKE_WAV_PAYLOAD);
    expect(out).toContain(`data:audio/wav;base64,…(${FAKE_WAV_PAYLOAD.length} chars)`);
    expect(out).toContain("`…(N chars)` stands for the listener's carried sound; keep that line as it is.");
    expect(out).toContain('note("c3 e3").s("mine")');
    expect(out).toContain(`(${rawCode.length} chars)`);
  });
});

// ------------------------------------------------------------ R2: restoreSoundData + entry points

describe("R2: restoreSoundData restores echoed markers cleanly across every widget and session entry point", () => {
  it("round-trips untuned, tuned, equal-length first-unused, reordered subtypes, ASCII dots, and unmatched markers", () => {
    const original = `${CARRIED_UNTUNED};\ns("mine*4")`;
    const modelEcho = withoutSoundData(original).replace('s("mine*4")', 's("mine*8").room(0.3)');
    const restored = restoreSoundData(modelEcho, original);
    expect(restored).toBe(`${CARRIED_UNTUNED};\ns("mine*8").room(0.3)`);
    expect(decodeFirstAudioDataUri(restored)).toEqual(ORIGINAL_BYTES);

    // Tuned form + ASCII ellipsis tolerance.
    const tunedOrig = `${CARRIED_TUNED};\nnote("c4 e4").s("mine")`;
    const asciiEcho = `samples({ mine: { c4: 'data:audio/wav;base64,...(${FAKE_WAV_PAYLOAD.length} chars)' } });\nnote("c4 g4").s("mine")`;
    expect(restoreSoundData(asciiEcho, tunedOrig)).toBe(`${CARRIED_TUNED};\nnote("c4 g4").s("mine")`);

    // Two carried sounds of the SAME length: first unused match wins; third unmatched marker stays untouched.
    const twoSameLen = [
      "samples({ mine: 'data:audio/wav;base64,AAAA' });",
      "samples({ my_two: 'data:audio/wav;base64,BBBB' });",
      's("mine my_two")',
    ].join("\n");
    const threeMarkers = [
      "samples({ mine: 'data:audio/wav;base64,…(4 chars)' });",
      "samples({ my_two: 'data:audio/wav;base64,…(4 chars)' });",
      "samples({ my_three: 'data:audio/wav;base64,…(4 chars)' });",
      "samples({ my_other: 'data:audio/wav;base64,…(999 chars)' });",
    ].join("\n");
    expect(restoreSoundData(threeMarkers, twoSameLen)).toBe([
      "samples({ mine: 'data:audio/wav;base64,AAAA' });",
      "samples({ my_two: 'data:audio/wav;base64,BBBB' });",
      "samples({ my_three: 'data:audio/wav;base64,…(4 chars)' });",
      "samples({ my_other: 'data:audio/wav;base64,…(999 chars)' });",
    ].join("\n"));

    // Equal-length different subtypes reordered by the model still match their own header first.
    const twoSubtypes = [
      "samples({ a: 'data:audio/wav;base64,AAAA' });",
      "samples({ b: 'data:audio/ogg;base64,BBBB' });",
    ].join("\n");
    const reordered = [
      "samples({ b: 'data:audio/ogg;base64,…(4 chars)' });",
      "samples({ a: 'data:audio/wav;base64,…(4 chars)' });",
    ].join("\n");
    expect(restoreSoundData(reordered, twoSubtypes)).toBe([
      "samples({ b: 'data:audio/ogg;base64,BBBB' });",
      "samples({ a: 'data:audio/wav;base64,AAAA' });",
    ].join("\n"));

    // Empty current or no markers leaves incoming untouched.
    expect(restoreSoundData(modelEcho, "")).toBe(modelEcho);
    expect(restoreSoundData('s("bd*4")', original)).toBe('s("bd*4")');
  });

  it("restores carried audio in lifecycle.sessionCode and lifecycle.renderPattern", async () => {
    const live = `${CARRIED_UNTUNED};\ns("mine*4")`;
    let editorCode = live;
    const putCode = vi.fn((_ed: unknown, next: string) => { editorCode = next; });
    const editor = { evaluate: vi.fn(async () => {}), stop: vi.fn() };
    const lifecycle = createLifecycleController({
      loadEditor: async () => editor,
      getEditor: () => editor,
      liveCode: () => editorCode,
      putCode,
      setStatus: vi.fn(),
    });

    const modelUpdate = withoutSoundData(live).replace('s("mine*4")', 's("mine*2 bd")');
    const resolved = lifecycle.sessionCode(live, modelUpdate);
    expect(resolved).toBe(`${CARRIED_UNTUNED};\ns("mine*2 bd")`);
    expect(decodeFirstAudioDataUri(resolved)).toEqual(ORIGINAL_BYTES);

    // renderPattern (reused widget / studio apply / share-player load) also restores against live editor code.
    const nextModelUpdate = withoutSoundData(live).replace('s("mine*4")', 's("mine").slow(2)');
    await lifecycle.renderPattern({ code: nextModelUpdate, autoplay: false });
    expect(editorCode).toBe(`${CARRIED_UNTUNED};\ns("mine").slow(2)`);
    expect(decodeFirstAudioDataUri(editorCode)).toEqual(ORIGINAL_BYTES);
  });

  it("restores carried audio in queuePattern so /current stays playable after the model echoes a marker in update-session", async () => {
    const rawCode = `${CARRIED_UNTUNED};\ns("mine*4")`;
    const state = fakeDoState();
    let now = 10_000;
    const obj = new JamSession({ storage: state.storage }, undefined, () => now);
    const call = (path: string, init?: RequestInit) => obj.fetch(new Request(`https://session/${path}`, init));
    await call(`init?id=${ID}`, { method: "POST" });
    await call("events", {
      method: "POST",
      body: JSON.stringify({
        client: "screen-1",
        events: [
          { n: 1, t: "joined", host: "claude.ai" },
          { n: 2, t: "edit", cycle: 4, code: rawCode, chars: rawCode.length },
        ],
      }),
    });

    // Model reads /state, gets elided code, modifies pattern, and calls /update echoing the marker.
    const stateText = ((await (await call("state")).json()) as { text: string }).text;
    expect(stateText).not.toContain(FAKE_WAV_PAYLOAD);
    const modelUpdate = `${withoutSoundData(CARRIED_UNTUNED)};\ns("mine*8")`;
    now += 1000;
    await call("update", {
      method: "POST",
      body: JSON.stringify({ code: modelUpdate, quantize: 1 }),
    });

    // A second screen joining /s/<id> now hits /current (which picks the newer update) and gets full playable bytes!
    const current = (await (await call("current")).json()) as { code: string; source: string };
    expect(current.source).toBe("update");
    expect(current.code).toBe(`${CARRIED_UNTUNED};\ns("mine*8")`);
    expect(decodeFirstAudioDataUri(current.code)).toEqual(ORIGINAL_BYTES);

    // Pure queuePattern also restores from seed when no edit exists yet.
    const seeded = newSession(ID, 0, { seed: rawCode });
    const pat = queuePattern(seeded, modelUpdate, 1, 500);
    expect(pat.code).toBe(`${CARRIED_UNTUNED};\ns("mine*8")`);
  });

  it("restores carried audio across studio-session set, swap, review-stage, and review-apply", async () => {
    const initial = `${CARRIED_UNTUNED};\ns("mine*4")`;
    const widget = await mountStudioApp({ args: { code: initial, title: "Mine" } });
    cleanups.push(widget.dispose);

    // 1. set-pattern with echoed marker restores full bytes in the editor.
    const s0 = await widget.read();
    expect(s0.args.code).toBe(`${withoutSoundData(CARRIED_UNTUNED)};\ns("mine*4")`);
    const setRes = await widget.call("set-pattern", {
      instanceId: s0.instanceId,
      expectedRevision: s0.revision,
      code: `${withoutSoundData(CARRIED_UNTUNED)};\ns("mine*2")`,
    });
    expect(setRes.isError).toBeUndefined();
    expect(widget.state.args.code).toBe(`${CARRIED_UNTUNED};\ns("mine*2")`);
    expect(decodeFirstAudioDataUri(String(widget.state.args.code))).toEqual(ORIGINAL_BYTES);

    // 2. swap-pattern while playing with echoed marker restores full bytes.
    const s1 = await widget.read();
    await widget.call("play-current-music", { instanceId: s1.instanceId, expectedRevision: s1.revision });
    const s2 = await widget.read();
    const swapPromise = widget.call("swap-pattern", {
      instanceId: s2.instanceId,
      expectedRevision: s2.revision,
      code: `${withoutSoundData(CARRIED_UNTUNED)};\ns("mine*8")`,
      quantize: 4,
    });
    await vi.waitFor(() => expect(widget.waiting).toHaveLength(1));
    widget.releaseSwap(8);
    const swapRes = await swapPromise;
    expect(swapRes.isError).toBeUndefined();
    expect(widget.state.args.code).toBe(`${CARRIED_UNTUNED};\ns("mine*8")`);
    expect(decodeFirstAudioDataUri(String(widget.state.args.code))).toEqual(ORIGINAL_BYTES);

    // 3. review-start -> get-studio-state -> suggest-edit (redacted passage & replacement) -> review-apply restores real bytes.
    await widget.call("stop-music", { instanceId: s2.instanceId });
    const fullNow = String(widget.state.args.code);
    const realState = await widget.session({ action: "get", instanceId: s2.instanceId });
    const passage = {
      instanceId: realState.instanceId,
      mode: "live" as const,
      revision: realState.revision,
      from: 0,
      to: fullNow.length,
      text: fullNow,
    };
    await widget.session({
      action: "review-start",
      instanceId: realState.instanceId,
      expectedRevision: realState.revision,
      question: "Speed it up",
      passage,
    });
    const modelView = await widget.read();
    const redactedPassage = modelView.sharedReview!.passage;
    expect(redactedPassage.text).not.toContain(FAKE_WAV_PAYLOAD);
    const staged = await widget.call("suggest-edit", {
      instanceId: modelView.instanceId,
      requestId: modelView.sharedReview!.requestId,
      passage: redactedPassage,
      explanation: "Double time.",
      replacement: `${withoutSoundData(CARRIED_UNTUNED)};\ns("mine*16")`,
    });
    expect(staged.isError).toBeUndefined();
    // Outbound tool result still redacts sharedReview.
    expect(JSON.stringify(staged)).not.toContain(FAKE_WAV_PAYLOAD);

    await widget.session({
      action: "review-apply",
      instanceId: realState.instanceId,
      requestId: modelView.sharedReview!.requestId,
      expectedRevision: realState.revision,
    });
    expect(widget.state.args.code).toBe(`${CARRIED_UNTUNED};\ns("mine*16")`);
    expect(decodeFirstAudioDataUri(String(widget.state.args.code))).toEqual(ORIGINAL_BYTES);
  });

  it("restores sub-passage review on the second of two equal-length carried sounds without confusing them", async () => {
    const code = [
      "samples({ mine: 'data:audio/wav;base64,AAAA' });",
      "samples({ my_two: 'data:audio/wav;base64,BBBB' });",
      's("mine my_two")',
    ].join("\n");
    const line2 = "samples({ my_two: 'data:audio/wav;base64,BBBB' });";
    const from = code.indexOf(line2);
    const to = from + line2.length;
    const draft: StudioSnapshot = {
      args: { code, title: "Two" },
      playback: "stopped",
      status: "Ready",
      error: null,
    };
    const session = createStudioSession(
      {
        read: () => structuredClone(draft),
        apply: async (args, settings, _c, onCommit) => { draft.args = args; draft.settings = settings; onCommit?.(); },
        play: async () => {},
        stop: () => {},
      },
      { mode: "live", schemas: studioSchemasFor("live") },
    );
    cleanups.push(() => session.dispose());

    const cur = await session({ action: "get" });
    const started = await session({
      action: "review-start",
      instanceId: cur.instanceId,
      expectedRevision: cur.revision,
      question: "Rename key",
      passage: { instanceId: cur.instanceId, mode: "live", revision: cur.revision, from, to, text: line2 },
    });
    const rev = started.sharedReview!;
    await session({
      action: "review-stage",
      instanceId: cur.instanceId,
      requestId: rev.requestId,
      passage: { ...rev.passage, text: withoutSoundData(line2) },
      explanation: "Rename key while keeping sound.",
      replacement: "samples({ my_bell: 'data:audio/wav;base64,…(4 chars)' });",
    });
    await session({
      action: "review-apply",
      instanceId: cur.instanceId,
      requestId: rev.requestId,
      expectedRevision: cur.revision,
    });
    expect(draft.args.code).toBe([
      "samples({ mine: 'data:audio/wav;base64,AAAA' });",
      "samples({ my_bell: 'data:audio/wav;base64,BBBB' });",
      's("mine my_two")',
    ].join("\n"));
  });

  it("documents the carried-sound marker in the Strudel sounds guide", () => {
    expect(STRUDEL_GUIDES.sounds).toContain("…(N chars)");
    expect(STRUDEL_GUIDES.sounds).toMatch(/keep that line as it is/i);
  });
});

// ------------------------------------------------------------ R3: model-facing boundaries outside get-session

describe("R3: every model-facing boundary redacts carried audio, and coerceEvents caps before redacting", () => {
  it("redacts get-studio-state and tool results in BOTH content text and structuredContent while keeping internal state whole", async () => {
    const rawCode = `${CARRIED_UNTUNED};\ns("mine*4")`;
    const widget = await mountStudioApp({
      args: { code: rawCode, title: "Carried" },
      status: `Error near ${CARRIED_UNTUNED}`,
      error: `Syntax error in ${CARRIED_UNTUNED}`,
    });
    cleanups.push(widget.dispose);
    widget.state.selection = { from: 0, to: CARRIED_UNTUNED.length, text: CARRIED_UNTUNED };

    const result = await widget.call("get-studio-state", {});
    const textBlock = (result.content as Array<{ type: string; text: string }>)[0]!.text;
    const structured = result.structuredContent as unknown as StudioState;

    // Neither text nor structuredContent contains raw base64.
    expect(textBlock).not.toContain(FAKE_WAV_PAYLOAD);
    expect(JSON.stringify(structured)).not.toContain(FAKE_WAV_PAYLOAD);
    expect(structured.args.code).toBe(`${withoutSoundData(CARRIED_UNTUNED)};\ns("mine*4")`);
    expect(structured.selection?.text).toBe(withoutSoundData(CARRIED_UNTUNED));
    expect(structured.error).toContain(`…(${FAKE_WAV_PAYLOAD.length} chars)`);
    expect(structured.status).toContain(`…(${FAKE_WAV_PAYLOAD.length} chars)`);
    expect(JSON.parse(textBlock)).toEqual(structured);

    // Local session state (for the standalone studio UI) still holds the full code!
    const internal = await widget.session({ action: "get", instanceId: structured.instanceId });
    expect(internal.args.code).toBe(rawCode);
  });

  it("redacts 'Ask about it' (compact sendMessage + clipboard) and full review chatHandoff (updateModelContext + sendMessage)", async () => {
    const rawCode = `${CARRIED_UNTUNED};\ns("mine*4")`;

    // Pure handoff helpers
    const askLive = askAboutSelectionMessage({ mode: "live", text: rawCode, lines: { first: 1, last: 2 }, inSession: true });
    expect(askLive).not.toContain(FAKE_WAV_PAYLOAD);
    expect(askLive).toContain(`data:audio/wav;base64,…(${FAKE_WAV_PAYLOAD.length} chars)`);
    expect(askLive).toContain('s("mine*4")');

    const handoff = chatHandoff({
      requestId: "r1",
      question: "Explain this",
      explanation: "",
      stale: false,
      passage: { instanceId: "i1", mode: "live", revision: 0, from: 0, to: rawCode.length, text: rawCode },
      replacement: `${CARRIED_TUNED};\nnote("c4").s("mine")`,
    });
    expect(handoff).not.toContain(FAKE_WAV_PAYLOAD);
    expect(handoff).toContain(`…(${FAKE_WAV_PAYLOAD.length} chars)`);

    // End-to-end compact "Ask about it" button via installStudioReviewPanel -> app.sendMessage
    const dom = fakeDocument(["send-btn", "end-btn"]);
    vi.stubGlobal("document", dom.doc);
    const { app, sendMessage } = fakeExtApp("Claude");
    const draft: StudioSnapshot = {
      args: { code: rawCode, title: "Mine" },
      playback: "stopped",
      error: null,
      status: "Ready",
      selection: { from: 0, to: rawCode.length, text: rawCode },
    };
    const session = createStudioSession(
      { read: () => structuredClone(draft), apply: async () => {}, play: async () => {}, stop: () => {} },
      { mode: "live", schemas: studioSchemasFor("live") },
    );
    cleanups.push(() => session.dispose());
    const button = dom.doc.createElement("button") as unknown as HTMLButtonElement;
    installStudioReviewPanel(app, session, { button, say: vi.fn() });
    await app.connect();

    button.click();
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce());
    const sentText = (sendMessage.mock.calls[0]![0] as { content: Array<{ text: string }> }).content[0]!.text;
    expect(sentText).not.toContain(FAKE_WAV_PAYLOAD);
    expect(sentText).toContain(`data:audio/wav;base64,…(${FAKE_WAV_PAYLOAD.length} chars)`);
    expect(sentText).toContain('s("mine*4")');
  });

  it("redacts reportToModel and reportEvaluation errors across session.log, app.updateModelContext, and lastReportText", () => {
    const updateModelContext = vi.fn(async (_req: { content: Array<{ text: string }> }) => ({}));
    const sessionLog = vi.fn();
    reports.initReports({
      app: { updateModelContext } as never,
      piece: () => null,
      currentPlaybackState: () => "stopped",
      isSchedulerStarted: () => false,
      followAudio: vi.fn(),
      renderPlayButton: vi.fn(),
      updatePlayState: vi.fn(),
      setStatus: vi.fn(),
      showPlayingStatus: vi.fn(),
      sensorNotes: () => "",
      singNote: () => "",
    });
    widgetState.setCanUpdateModelContext(true);
    widgetState.setSession({ log: sessionLog } as never);

    reports.reportEvaluation(`${CARRIED_UNTUNED};\ns("mine")`, new Error(`Unexpected token near ${CARRIED_UNTUNED}`));

    expect(sessionLog).toHaveBeenCalledOnce();
    const logged = sessionLog.mock.calls[0]![0] as { t: string; text: string };
    expect(logged.t).toBe("report");
    expect(logged.text).not.toContain(FAKE_WAV_PAYLOAD);
    expect(logged.text).toContain(`…(${FAKE_WAV_PAYLOAD.length} chars)`);

    expect(updateModelContext).toHaveBeenCalledOnce();
    const ctxText = updateModelContext.mock.calls[0]![0].content[0]!.text;
    expect(ctxText).not.toContain(FAKE_WAV_PAYLOAD);
    expect(ctxText).toContain(`…(${FAKE_WAV_PAYLOAD.length} chars)`);

    expect(widgetState.lastReportText).not.toContain(FAKE_WAV_PAYLOAD);
    expect(widgetState.lastReportText).toContain(`…(${FAKE_WAV_PAYLOAD.length} chars)`);
  });

  it("redacts failed quantizedSwap error messages before returning to SessionClient or studio swap", async () => {
    const playback = createPlaybackCoordinator({
      loadEditor: async () => ({}),
      hasEngine: () => true,
      started: () => true,
      putCode: vi.fn(),
      evaluate: async () => ({
        mistake: { message: `Parse error near ${CARRIED_UNTUNED}`, at: null, aborted: false, cause: null },
        arrived: false,
      }),
    });
    const outcome = await playback.quantizedSwap(`${CARRIED_UNTUNED};\ns("mine")`, 0, () => null);
    expect(outcome.ok).toBe(false);
    expect(outcome.error).not.toContain(FAKE_WAV_PAYLOAD);
    expect(outcome.error).toContain(`…(${FAKE_WAV_PAYLOAD.length} chars)`);
  });

  it("caps report and applied text FIRST in coerceEvents, then redacts so markers are never cut and truncated payloads are redacted", () => {
    const bigPayload = "A".repeat(40_000);
    // 1965 chars before `data:audio/wav;base64,` (22 chars) leaves 12 chars of payload before the 2000-char cap.
    // Redact-then-cap would turn this into 1965 + 22 + 15 = 2002 chars and slice the marker `…(40000 chars)` in half!
    const reportNearCap = `${"x".repeat(1965)}data:audio/wav;base64,${bigPayload}`;
    // 565 chars before `data:audio/wav;base64,` (22 chars) leaves 12 chars of payload before the 600-char error cap.
    const errorNearCap = `${"e".repeat(565)}data:audio/wav;base64,${bigPayload}`;

    const events = coerceEvents([
      { t: "report", text: reportNearCap },
      { t: "applied", rev: 1, ok: false, cycle: null, error: errorNearCap, report: reportNearCap },
    ]);
    expect(events).toHaveLength(2);
    const rep = events[0]!;
    const app = events[1]!;
    if (rep.t !== "report" || app.t !== "applied") throw new Error("unexpected event types");

    // No raw base64 run survived, and the marker is complete (not sliced mid-parenthesis).
    expect(rep.text).not.toMatch(/base64,[A-Za-z0-9+/=_-]/);
    expect(rep.text).toMatch(/data:audio\/wav;base64,…\(\d+ chars\)…$/);

    expect(app.error).not.toMatch(/base64,[A-Za-z0-9+/=_-]/);
    expect(app.error).toMatch(/data:audio\/wav;base64,…\(\d+ chars\)…$/);

    expect(app.report).not.toMatch(/base64,[A-Za-z0-9+/=_-]/);
    expect(app.report).toMatch(/data:audio\/wav;base64,…\(\d+ chars\)…$/);

    // ingestWidgetBatch also leaves no raw base64 in stored report/applied events.
    const data = newSession(ID, 0);
    data.rev = 1;
    ingestWidgetBatch(
      data,
      [
        { t: "report", text: `Failed: ${CARRIED_UNTUNED}` },
        { t: "applied", rev: 1, ok: true, cycle: 2, report: `Loaded ${CARRIED_TUNED}` },
      ],
      500,
      "c1",
    );
    expect(JSON.stringify(data)).not.toContain(FAKE_WAV_PAYLOAD);
    const out = describeSession(data, 1000);
    expect(out).not.toContain(FAKE_WAV_PAYLOAD);
    expect(out).toContain(`…(${FAKE_WAV_PAYLOAD.length} chars)`);
  });
});

// ------------------------------------------------------------ F2: carry semicolon

describe("F2: applyCarryLine terminates with a semicolon so following expressions stay separate", () => {
  it.each([
    ["parenthesised pattern", '(s("mine*4"))'],
    ["bracketed pattern", '[s("mine"), s("bd")][0]'],
    ["template literal", "`mine`"],
    ["tagged/multiline expression", '(\n  stack(s("mine"), s("bd*4"))\n)'],
  ])("parses as 2 top-level statements in acorn for %s", (_label, body) => {
    const carried = applyCarryLine(body, "mine", CARRIED_UNTUNED);
    const { program } = readJs(carried);
    expect(program, `expected valid JS:\n${carried}`).not.toBeNull();
    expect(program!.body).toHaveLength(2);
    expect(program!.body[0]!.type).toBe("ExpressionStatement");
    expect(program!.body[1]!.type).toBe("ExpressionStatement");
    expect(findOwnNames(carried)).toEqual([]);
  });

  it("stays idempotent across repeated carry calls and strips both bare and semicolon forms", () => {
    const body = '(s("mine*4"))';
    const once = applyCarryLine(body, "mine", CARRIED_UNTUNED);
    const twice = applyCarryLine(once, "mine", CARRIED_UNTUNED);
    expect(twice).toBe(once);
    expect(twice.match(/samples\(\{/g)).toHaveLength(1);
    expect(twice).not.toContain(";;");
    expect(readJs(twice).program?.body).toHaveLength(2);

    const preTerminated = applyCarryLine(body, "mine", `${CARRIED_UNTUNED};`);
    expect(preTerminated).toBe(once);

    expect(stripCarryLine(`${CARRIED_UNTUNED}\n${body}`, "mine")).toBe(body);
    expect(stripCarryLine(`${CARRIED_UNTUNED};\n${body}`, "mine")).toBe(body);
    expect(stripCarryLine(`${CARRIED_TUNED}\n${body}`, "mine")).toBe(body);
    expect(stripCarryLine(`${CARRIED_TUNED};\n${body}`, "mine")).toBe(body);
  });
});
