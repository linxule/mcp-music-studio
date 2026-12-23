import vm from "node:vm";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { signal } from "@strudel/core";
import { generateStrudelPlayerHtml } from "../src/strudel-browser-fallback";
import { AUDIO_ANALYSER, AUDIO_DEFAULTS, bandLevels, stepBands } from "../src/shared/audio-bands";
import { hapNumber } from "../src/shared/hap-number";
import { drawLayerIds, HYDRA_INIT_RE, VIZ_ALL_RE, VIZ_LAYER_RE, VIZ_METHOD_RE } from "../src/shared/viz-detect";
import { HYDRA_SYNTH_CDN } from "../src/shared/visual-presets";
import {
  SHARE_NUMBER_BOUNDS,
  ShareParamError,
  buildShareQueryUrl,
  clampShareNumber,
  decodeShareParam,
  encodeShareParam,
  parsePlaySearchParams,
  parseScoreSearchParams,
  playSearchParams,
  scoreSearchParams,
  toPlayShareArgs,
  type ShareNumberKey,
} from "../src/shared/share-url";
import { playLiveInputSchema, playSheetInputSchema } from "../src/shared/tool-defs";
import { appendEvents, newSession } from "../src/shared/session";
import { JamSession, STOPPED_ACK_GRACE_MS, type SessionStorage } from "../worker/src/session-do";
import {
  enterStageFullscreen,
  leaveStageFullscreen,
  stageIsFullscreen,
  VIEWPORT_FILL_CLASS,
  type FullscreenStage,
} from "../src/share-fullscreen";
import { callWorker, fakeDoStorage, fakeJamNs, strudelInit, WORKER_ORIGIN } from "./helpers/worker-harness";

const PLAIN = 's("bd*2 sd")';
const ROLL = 'note("c3 e3").pianoroll()';
const HYDRA = "await initHydra()\nosc(8).out(o0)\n\n" + PLAIN;
const ABC = "X:1\nK:C\nCDEF|";
const ID = "abcdefghijklmnop";

function extractBlock(html: string, name: string): string {
  const start = html.indexOf(`// ${name}:begin`);
  const end = html.indexOf(`// ${name}:end`);
  expect(start, `${name} block`).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return html.slice(start, end);
}

describe("SHARE_NUMBER_BOUNDS, clamping & visuals fold (F6, F7)", () => {
  it.each([
    { key: "bpm" as const, schema: playLiveInputSchema, base: { code: PLAIN }, step: 1 },
    { key: "tempo" as const, schema: playSheetInputSchema, base: { abcNotation: ABC }, step: 1 },
    { key: "swing" as const, schema: playSheetInputSchema, base: { abcNotation: ABC }, step: 1 },
    { key: "drumIntro" as const, schema: playSheetInputSchema, base: { abcNotation: ABC }, step: 1 },
    { key: "transpose" as const, schema: playSheetInputSchema, base: { abcNotation: ABC }, step: 1 },
  ])("$key matches tool schema bounds", ({ key, schema, base, step }) => {
    const { min, max } = SHARE_NUMBER_BOUNDS[key];
    expect(schema.safeParse({ ...base, [key]: min }).success).toBe(true);
    expect(schema.safeParse({ ...base, [key]: max }).success).toBe(true);
    expect(schema.safeParse({ ...base, [key]: min - step }).success).toBe(false);
    expect(schema.safeParse({ ...base, [key]: max + step }).success).toBe(false);
  });

  it("covers all share numeric fields, clamps/rounds edge cases, and rejects invalid query params", () => {
    expect(Object.keys(SHARE_NUMBER_BOUNDS).sort()).toEqual(["bpm", "drumIntro", "swing", "tempo", "transpose"]);

    expect(clampShareNumber("drumIntro", 2.7)).toBe(3);
    expect(clampShareNumber("transpose", -3.4)).toBe(-3);
    expect(clampShareNumber("bpm", 128.5)).toBe(128.5);
    for (const bad of [NaN, Infinity, -Infinity, undefined]) expect(clampShareNumber("bpm", bad)).toBeUndefined();

    expect(parsePlaySearchParams(new URLSearchParams({ c: encodeShareParam(PLAIN), bpm: "1e9" })).bpm).toBe(300);
    expect(parsePlaySearchParams(new URLSearchParams({ c: encodeShareParam(PLAIN), bpm: "-120" })).bpm).toBe(40);
    expect(playSearchParams({ code: PLAIN, bpm: 1e9 }).get("bpm")).toBe("300");

    const s = scoreSearchParams({ abcNotation: ABC, tempo: -1e9, transpose: 99 });
    expect(s.get("tempo")).toBe("40");
    expect(s.get("transpose")).toBe("12");
    for (const [k, raw, want] of [
      ["tempo", "1e9", 240], ["swing", "9999", 75], ["drumIntro", "-4", 0], ["transpose", "48", 12],
    ] as const) {
      expect(parseScoreSearchParams(new URLSearchParams({ a: encodeShareParam(ABC), [k]: raw }))[k]).toBe(want);
    }

    for (const bad of ["fast", "1e999"]) {
      expect(() => parsePlaySearchParams(new URLSearchParams({ c: encodeShareParam(PLAIN), bpm: bad }))).toThrow(ShareParamError);
    }
  });

  it("toPlayShareArgs folds visual presets into code, drops theme, and preserves existing visuals", () => {
    const roll = toPlayShareArgs({ code: PLAIN, visuals: "pianoroll" });
    expect(roll.code).toContain("pianoroll(");
    expect(roll.code).toContain(PLAIN);

    const hydra = toPlayShareArgs({ code: PLAIN, visuals: "hydra-kaleid" });
    expect(hydra.code).toContain("initHydra(");
    expect(hydra.code).toContain("kaleid(");

    const none = toPlayShareArgs({ code: PLAIN, visuals: "none", theme: "nord" });
    expect(none).toEqual({ code: PLAIN, bpm: undefined, title: undefined, autoplay: undefined });
    expect(JSON.stringify(none)).not.toContain("nord");

    const own = `${PLAIN}.pianoroll()`;
    expect(toPlayShareArgs({ code: own, visuals: "punchcard" }).code).toBe(own);

    const passed = toPlayShareArgs({ code: PLAIN, bpm: 1e9, title: "Nocturne", autoplay: false });
    expect(passed).toMatchObject({ bpm: 300, title: "Nocturne", autoplay: false });

    const url = buildShareQueryUrl({ kind: "play", args: toPlayShareArgs({ code: PLAIN, visuals: "hydra-wash" }) });
    const decoded = decodeShareParam(new URL(url!).searchParams.get("c")!);
    expect(decoded).toContain("initHydra(");
    expect(decoded).toContain("noise(");
  });
});

describe("share page audio-reactive `a`, H(), and extra draw layers", () => {
  const html = generateStrudelPlayerHtml({ code: 's("bd sd").pianoroll()' });

  function runAudioBlock() {
    const sandbox: Record<string, unknown> = {
      INIT: strudelInit(html),
      document: { body: { classList: { contains: () => false } } },
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(extractBlock(html, "a"), sandbox);
    return sandbox;
  }

  it("ships widget analyser settings and computes identical bandLevels/stepBands + hydra `a` API", () => {
    expect(strudelInit(html).audio).toEqual({ analyser: AUDIO_ANALYSER, defaults: AUDIO_DEFAULTS });
    const sandbox = runAudioBlock();
    const pageLevels = sandbox.bandLevels as typeof bandLevels;
    const pageStep = sandbox.stepBands as typeof stepBands;
    const bytes = Array.from({ length: 1024 }, (_, i) => (i * 97 + 13) % 256);

    for (const count of [4, 6]) {
      const want = bandLevels(bytes, 48000, 2048, count);
      expect(Array.from(pageLevels(bytes, 48000, 2048, count, 20, 12000))).toEqual(want);
      const settings = Array.from({ length: count }, () => ({ cutoff: 2, scale: 10, smooth: 0.4 }));
      const prev = Array.from({ length: count }, (_, i) => i * 0.5);
      const [wb, wf, gb, gf] = [[], [], [], []] as number[][];
      expect(pageStep(want, prev, settings, 15, gb, gf)).toBe(stepBands(want, prev, settings, 15, wb, wf));
      expect(gb).toEqual(wb);
      expect(gf).toEqual(wf);
    }

    const a = sandbox.a as { fft: number[]; setBins(n: number): void; setCutoff(v: number): void; settings: { cutoff: number }[] };
    expect(a.fft).toHaveLength(4);
    a.setBins(6);
    expect(a.fft).toHaveLength(6);
    a.fft[5] = 0.5;
    expect((sandbox.a5 as (s?: number, o?: number) => () => number)(2, 1)()).toBe(2);
    a.setCutoff(3);
    expect(a.settings.every((s) => s.cutoff === 3)).toBe(true);
    a.setBins(2);
    expect(sandbox.a5).toBeUndefined();
  });

  it("H() hapNumber matches widget across notes, objects, Strudel Fractions, and BigInts", () => {
    const sandbox: Record<string, unknown> = {};
    vm.runInNewContext(extractBlock(html, "hap"), sandbox);
    const pageHap = sandbox.hapNumber as typeof hapNumber;
    const at = (t: number) => signal((x: unknown) => x).queryArc(t, t)[0].value;
    for (const value of [
      0.5, "3", "-1.5", "c3", "e3", "a4", "eb4", "f#2", "cs3", "bf3", "C-1",
      { note: "g3" }, { note: 60 }, { n: 4 }, { freq: 440 }, { freq: 220 },
      "bd", { s: "bd" }, undefined, null, Number.NaN, { note: "c3", freq: 440 }, "c-", { freq: Infinity },
      at(2.5), at(0.75), { n: at(1.5) }, 5n,
    ]) {
      expect(pageHap(value)).toBe(hapNumber(value));
    }
    expect(pageHap(at(2.5))).toBe(2.5);
    expect(html).toContain("return hapNumber(sample());");
  });

  it("never hides a layer the widget would keep, prunes after Play, and clears on Stop", () => {
    const stripStart = html.indexOf("function stripComments(code) {");
    const stripEnd = html.indexOf("\n  }\n", stripStart) + "\n  }".length;
    const sandbox: Record<string, unknown> = { document: { body: {} } };
    vm.runInNewContext(html.slice(stripStart, stripEnd) + "\n" + extractBlock(html, "layers"), sandbox);
    const ids = sandbox.drawLayerIds as typeof drawLayerIds;

    for (const code of [
      `s("bd")`, `getDrawContext()`,
      `x.pianoroll({ ctx: getDrawContext('roll') }); y.spiral({ ctx: getDrawContext("spin", { pixelated: true }) })`,
      `getDrawContext('roll'); getDrawContext('roll')`, `getDrawContext(name)`,
      `// getDrawContext(name)\ns("bd")`,
      `samples('https://example.com/x'); note("c3").pianoroll({ ctx: getDrawContext('roll') })`,
    ]) {
      const page = ids(code);
      const widget = drawLayerIds(code);
      if (page === null) continue;
      expect(widget, code).not.toBeNull();
      for (const id of widget!) expect(page, code).toContain(id);
    }
    expect(ids(`samples('https://example.com/x'); note("c3").pianoroll({ ctx: getDrawContext('roll') })`)).toEqual(["roll"]);
    expect(html).toMatch(/const evaluated = getLiveCode\(ed\);/);
    expect(html).toMatch(/applyRuntimeTempo\(ed\);\s*pruneLayers\(evaluated\);/);
    expect(html).toMatch(/ed\.stop\(\);\s*clearLayers\(\);/);
  });
});

describe("share page visuals layer & hydra pin (F3, F4)", () => {
  const bodyClass = (html: string) => html.match(/<body class="([^"]*)"/)![1]!;

  it("pins hydra-synth, installs accessor wrappers for initHydra/H, and single-quotes script literals", () => {
    const hydraHtml = generateStrudelPlayerHtml({ code: HYDRA });
    expect(strudelInit(hydraHtml).hydraCdn).toBe(HYDRA_SYNTH_CDN);
    expect(HYDRA_SYNTH_CDN).toMatch(/hydra-synth@\d+\.\d+\.\d+$/);
    expect(hydraHtml).toContain("defineWrappedGlobal('initHydra'");
    expect(hydraHtml).toContain("Object.assign({ src: INIT.hydraCdn }, options || {})");

    const plainHtml = generateStrudelPlayerHtml({ code: PLAIN });
    expect(plainHtml).toContain("Object.defineProperty(globalThis, key,");
    expect(plainHtml).toMatch(/set: function \(value\) \{ exposed = apply\(value\); \}/);
    expect(plainHtml).not.toMatch(/globalThis\.(initHydra|H)\s*=\s*function/);
    expect(plainHtml).toContain("defineWrappedGlobal('H'");
    expect(plainHtml).toContain("return hapNumber(sample());");
    expect(plainHtml).toMatch(/catch \(e\) \{\s*return 0;\s*\}/);

    const script = plainHtml.slice(plainHtml.lastIndexOf("<script>"));
    expect(script).toContain("defineWrappedGlobal('initHydra'");
    expect(script).toContain("defineWrappedGlobal('H'");
    expect(script).not.toContain('defineWrappedGlobal("');
  });

  it("layers canvases behind chrome with transparent wrapper + single scrim and resizes on DPR", () => {
    const rollHtml = generateStrudelPlayerHtml({ code: ROLL });
    expect(rollHtml).toContain('<canvas id="test-canvas"');
    expect(rollHtml).toMatch(/#test-canvas,\s*\n\s*#hydra-canvas \{[^}]*z-index: 0;/);
    expect(rollHtml).toContain("pointer-events: none;");
    expect(rollHtml).toMatch(/header, main \{ position: relative; z-index: 1; \}/);
    expect(rollHtml).toMatch(/body\.viz-on main > div,[\s\S]*?background-color: transparent !important;/);
    expect(rollHtml).toMatch(/body\.viz-on \.cm-editor \{[^}]*background-color: transparent !important;/);
    expect(rollHtml).toMatch(/body\.viz-on \.cm-scroller \{[^}]*background-color: rgba\(20, 17, 29, 0\.5\)/);
    expect(rollHtml).toContain("body.viz-on .cm-content { text-shadow:");
    expect(rollHtml).toContain("body.viz-on #test-canvas { display: block; }");
    expect(rollHtml).not.toContain("#test-canvas { display: block !important");
    expect(rollHtml).toContain("function sizeVizCanvas()");
    expect(rollHtml).toContain("window.devicePixelRatio || 1");
    expect(rollHtml).toContain("window.addEventListener('resize', sizeVizCanvas)");

    const hydraHtml = generateStrudelPlayerHtml({ code: HYDRA });
    expect(hydraHtml).toContain("#hydra-canvas { image-rendering: pixelated; }");
    expect(hydraHtml).toContain("body.hydra-on #test-canvas { background: transparent; }");
  });

  it.each([
    ["a plain pattern", PLAIN, ""],
    ["a comment-only viz call", `${PLAIN} // .pianoroll()`, ""],
    ["a draw method", ROLL, "viz-on"],
    ["all(pianoroll)", `all(pianoroll)\n${PLAIN}`, "viz-on"],
    ["initHydra", HYDRA, "viz-on hydra-on"],
  ])("body class for %s is %o", (_label, code, expected) => {
    const html = generateStrudelPlayerHtml({ code });
    expect(bodyClass(html)).toBe(expected);
  });

  it("re-derives viz state client-side using the same patterns as the server", () => {
    const html = generateStrudelPlayerHtml({ code: ROLL });
    const init = strudelInit(html);
    expect(init.vizPatterns).toEqual([VIZ_METHOD_RE.source, VIZ_ALL_RE.source, VIZ_LAYER_RE.source]);
    expect(init.hydraPattern).toBe(HYDRA_INIT_RE.source);
    expect(html).toContain("function applyVizState(code)");
    expect(html).toMatch(/const evaluated = getLiveCode\(ed\);\s*applyVizState\(evaluated\);/);
  });
});

describe("share host, /s/<id> second screen, and fullscreen", () => {
  it("share-host disables autoplay, relays play-pressed, grants sensors, and omits chat", () => {
    const source = readFileSync(new URL("../src/share-host.ts", import.meta.url), "utf8");
    const widget = readFileSync(new URL("../src/mcp-app.ts", import.meta.url), "utf8");
    expect(source).toMatch(/code: init\.code, autoplay: false/);
    expect(source).toMatch(/\{ \.\.\.init\.score, autoplay: false \}/);
    expect(widget).toMatch(/args\.autoplay === false \? null : permit/);
    expect(source).toMatch(/onloggingmessage[\s\S]{0,120}"play-pressed"[\s\S]{0,40}checkPlayPressed/);
    expect(widget).toMatch(/sendLog\(\{[^}]*event: "play-pressed"/);
    const allow = source.match(/FRAME_ALLOW = "([^"]+)"/)![1];
    for (const feature of ["autoplay", "microphone", "accelerometer", "gyroscope", "midi", "fullscreen"]) {
      expect(allow).toContain(feature);
    }
    expect(source).toContain("downloadFile: {}");
    expect(source).not.toMatch(/\bmessage: \{/);
  });

  it("GET /s/<id> handles unknown/bad ids, loads newest pattern or fallback, and `current` does not write", async () => {
    const jam = fakeJamNs();
    const gone = await callWorker(`/s/${ID}`, undefined, { JAM: jam.binding });
    expect(gone.status).toBe(404);
    expect(await gone.text()).toContain("ended");
    expect((await callWorker("/s/NOT-AN-ID", undefined, { JAM: jam.binding })).status).toBe(400);

    await jam.obj(ID).fetch(new Request(`https://session/init?id=${ID}`, { method: "POST" }));
    expect(strudelInit(await (await callWorker(`/s/${ID}`, undefined, { JAM: jam.binding })).text()).code).toContain("no pattern yet");

    await jam.obj(ID).fetch(new Request("https://session/events", { method: "POST", body: JSON.stringify({ events: [{ t: "edit", code: 'note("c e g")', cycle: 3 }] }) }));
    expect(strudelInit(await (await callWorker(`/s/${ID}`, undefined, { JAM: jam.binding })).text()).code).toBe('note("c e g")');

    await jam.obj(ID).fetch(new Request("https://session/update", { method: "POST", body: JSON.stringify({ code: 's("bd*4")' }) }));
    const res = await callWorker(`/s/${ID}`, undefined, { JAM: jam.binding });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const init = strudelInit(await res.text());
    expect(init.code).toBe('s("bd*4")');
    expect(init.session).toEqual({ id: ID, origin: WORKER_ORIGIN, rev: 1 });
    expect(init.classic).toBeUndefined();

    const storage = fakeDoStorage();
    let puts = 0;
    const counted: SessionStorage = { ...storage, put: async (k, v) => { puts++; return storage.put(k, v); } };
    const obj = new JamSession({ storage: counted });
    await obj.fetch(new Request(`https://session/init?id=${ID}`, { method: "POST" }));
    const before = puts;
    expect((await obj.fetch(new Request("https://session/current"))).status).toBe(204);
    expect(puts).toBe(before);
  });

  it("two screens: stopped screen's 'loaded' does not beat playing player's cycle", async () => {
    let now = 1_000_000;
    const sleepers: Array<{ at: number; resolve: () => void }> = [];
    const sleep = (ms: number) => new Promise<void>((resolve) => sleepers.push({ at: now + ms, resolve }));
    const tick = async (ms: number) => {
      now += ms;
      for (const s of sleepers.filter((x) => x.at <= now)) {
        sleepers.splice(sleepers.indexOf(s), 1);
        s.resolve();
      }
      await new Promise((r) => setTimeout(r, 0));
    };
    const obj = new JamSession({ storage: fakeDoStorage() }, undefined, () => now, sleep);
    const call = (path: string, init?: RequestInit) => obj.fetch(new Request(`https://session/${path}`, init));
    await call(`init?id=${ID}`, { method: "POST" });
    await call("next?after=0&cycle=4&cps=0.5&state=playing&wait=0");
    const update = call("update", { method: "POST", body: JSON.stringify({ code: "x", quantize: 1 }) });
    await new Promise((r) => setTimeout(r, 0));
    await call("events", { method: "POST", body: JSON.stringify({ events: [{ t: "applied", rev: 1, ok: true, cycle: null, report: "Loaded into the editor" }] }) });
    await tick(STOPPED_ACK_GRACE_MS / 2);
    await call("events", { method: "POST", body: JSON.stringify({ events: [{ t: "applied", rev: 1, ok: true, cycle: 6 }] }) });
    const outcome = await (await update).json();
    expect(outcome.applied).toMatchObject({ rev: 1, ok: true, cycle: 6 });

    const d = newSession(ID, 0);
    appendEvents(d, [{ t: "applied", rev: 1, ok: true, cycle: 6 }], 1);
    appendEvents(d, [{ t: "applied", rev: 1, ok: true, cycle: null }], 2);
    expect(d.lastApplied).toMatchObject({ cycle: 6 });
  });

  it("share page fullscreen uses native Element Fullscreen when available and viewport fallback otherwise", async () => {
    const mkStage = (requestFullscreen?: FullscreenStage["requestFullscreen"]) => {
      const classes = new Set<string>();
      return {
        classes, requestFullscreen,
        classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c), contains: (c: string) => classes.has(c) },
      };
    };

    const native = mkStage(vi.fn(async () => {}));
    expect(await enterStageFullscreen(native, { fullscreenEnabled: true })).toBe("native");
    expect(native.classes.has(VIEWPORT_FILL_CLASS)).toBe(false);

    const ios = mkStage(undefined);
    expect(await enterStageFullscreen(ios, {})).toBe("viewport");
    expect(stageIsFullscreen(ios, {})).toBe(true);
    await leaveStageFullscreen(ios, {});
    expect(stageIsFullscreen(ios, {})).toBe(false);

    const disabled = mkStage(vi.fn(async () => {}));
    expect(await enterStageFullscreen(disabled, { fullscreenEnabled: false })).toBe("viewport");
    expect(disabled.requestFullscreen).not.toHaveBeenCalled();

    const refused = mkStage(vi.fn(async () => Promise.reject(new TypeError("not allowed"))));
    expect(await enterStageFullscreen(refused, { fullscreenEnabled: true })).toBe("viewport");
    expect(refused.classes.has(VIEWPORT_FILL_CLASS)).toBe(true);

    const exitFullscreen = vi.fn(async () => {});
    await leaveStageFullscreen(native, { fullscreenElement: {}, exitFullscreen });
    expect(exitFullscreen).toHaveBeenCalled();
  });
});
