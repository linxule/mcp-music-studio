import { describe, expect, it } from "vitest";
import { readJs } from "../src/shared/js";
import { withoutSoundData } from "../src/shared/own-sound-shape";
import {
  appendEvents,
  coerceEvents,
  describeSession,
  ingestWidgetBatch,
  newSession,
} from "../src/shared/session";
import {
  applyCarryLine,
  findOwnNames,
  stripCarryLine,
} from "../src/strudel-app/own-sounds";
import { JamSession } from "../worker/src/session-do";
import { fakeDoState } from "./helpers/worker-harness";

const ID = "abcdefghijklmnop";
const FAKE_WAV_PAYLOAD = "UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
const FAKE_OGG_PAYLOAD = "T2dnUwACAAAAAAAAAAA+2AAAEQAAAP//AQF2b3JiaXM=";
const CARRIED_UNTUNED = `samples({ mine: 'data:audio/wav;base64,${FAKE_WAV_PAYLOAD}' })`;
const CARRIED_TUNED = `samples({ mine: { c4: 'data:audio/wav;base64,${FAKE_WAV_PAYLOAD}' } })`;

// ------------------------------------------------------------ F1: carry privacy

describe("F1: withoutSoundData elides inline audio base64 while keeping code intact", () => {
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
    // Idempotent when applied again (e.g. client + Worker intake + describeSession).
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

  it("stays linear-time on pathological repeated MIME parameters without ;base64,", () => {
    const hostile = `data:audio/wav${";p=1".repeat(20_000)}'`;
    const start = performance.now();
    expect(withoutSoundData(hostile)).toBe(hostile);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("F1: session intake and describeSession never leak carried audio payloads", () => {
  it("elides carried base64 across client pre-elision, Worker intake, and describeSession while preserving real char count", async () => {
    const rawCode = `${CARRIED_UNTUNED};\ns("mine*4").gain(0.9)`;
    const elidedByWidget = withoutSoundData(rawCode);

    // 1. New widget sends pre-elided code with the real char count.
    const fromNewWidget = coerceEvents([
      { t: "edit", cycle: 4, code: elidedByWidget, chars: rawCode.length },
    ]);
    expect(fromNewWidget).toHaveLength(1);
    const ev = fromNewWidget[0]!;
    expect(ev.t).toBe("edit");
    if (ev.t !== "edit") throw new Error("expected edit");
    expect(ev.code).toBe(elidedByWidget);
    expect(ev.code).not.toContain(FAKE_WAV_PAYLOAD);
    expect(ev.chars).toBe(rawCode.length);

    // 2. Older widget sends raw code un-elided → Worker DO intake strips payload and keeps real length.
    const state = fakeDoState();
    const obj = new JamSession({ storage: state.storage }, undefined, () => 10_000);
    const call = (path: string, init?: RequestInit) => obj.fetch(new Request(`https://session/${path}`, init));
    await call(`init?id=${ID}`, { method: "POST" });
    await call("events", {
      method: "POST",
      body: JSON.stringify({
        client: "old-widget",
        events: [
          { n: 1, t: "joined", host: "claude.ai" },
          { n: 2, t: "edit", cycle: 6, code: rawCode, chars: rawCode.length },
        ],
      }),
    });
    // Nothing in DO storage holds the raw base64 payload.
    const storedJson = JSON.stringify([...state.store.values()]);
    expect(storedJson).not.toContain(FAKE_WAV_PAYLOAD);

    const described = ((await (await call("state")).json()) as { text: string }).text;
    expect(described).not.toContain(FAKE_WAV_PAYLOAD);
    expect(described).toContain(`(${rawCode.length} chars)`);
    expect(described).toContain(`data:audio/wav;base64,…(${FAKE_WAV_PAYLOAD.length} chars)`);
    expect(described).toContain('s("mine*4").gain(0.9)');
  });

  it("defends in describeSession even when an uncoerced legacy edit/report/applied event already sits in SessionData", () => {
    const rawCode = `${CARRIED_TUNED};\nnote("c3 e3").s("mine")`;
    const data = newSession(ID, 0);
    // Simulate a legacy stored event that bypassed coerceEvents.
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
    expect(out).toContain('note("c3 e3").s("mine")');
    expect(out).toContain(`(${rawCode.length} chars)`);
  });

  it("elides audio data URIs inside report and applied events during ingestWidgetBatch", () => {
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
    // Still recognises `mine` as inline-defined (not missing).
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

    // Passing a line that already ends with `;` does not double the semicolon.
    const preTerminated = applyCarryLine(body, "mine", `${CARRIED_UNTUNED};`);
    expect(preTerminated).toBe(once);

    // stripCarryLine removes both forms (untuned and tuned, with or without `;`).
    expect(stripCarryLine(`${CARRIED_UNTUNED}\n${body}`, "mine")).toBe(body);
    expect(stripCarryLine(`${CARRIED_UNTUNED};\n${body}`, "mine")).toBe(body);
    expect(stripCarryLine(`${CARRIED_TUNED}\n${body}`, "mine")).toBe(body);
    expect(stripCarryLine(`${CARRIED_TUNED};\n${body}`, "mine")).toBe(body);
  });
});
