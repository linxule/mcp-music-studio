import vm from "node:vm";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { signal } from "@strudel/core";
import { generateStrudelPlayerHtml } from "../src/strudel-browser-fallback";
import { AUDIO_ANALYSER, AUDIO_DEFAULTS, bandLevels, stepBands } from "../src/shared/audio-bands";
import { hapNumber } from "../src/shared/hap-number";
import { drawLayerIds, HYDRA_INIT_RE, VIZ_ALL_RE, VIZ_LAYER_RE, VIZ_METHOD_RE } from "../src/shared/viz-detect";
import { HYDRA_SYNTH_CDN, toPlayShareArgs } from "../src/shared/visual-presets";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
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

describe("the audio-reactive `a`", () => {
  it("each band of `a.fft` hears the frequencies the guide gives it, and no other band does", () => {
    const bands = [...STRUDEL_GUIDES.hydra.matchAll(/fft\[(\d)\] ([\d.]+)–([\d.]+) (k?)Hz/g)].map(([, band, low, high, kilo]) => ({ band: Number(band), low: Number(low) * (kilo ? 1000 : 1), high: Number(high) * (kilo ? 1000 : 1) }));
    expect(bands.map((b) => b.band)).toEqual([0, 1, 2, 3]);
    const [rate, size] = [48_000, AUDIO_ANALYSER.fftSize];
    for (const { band, low, high } of bands) {
      const spectrum = new Uint8Array(size / 2);
      spectrum[Math.round((Math.sqrt(low * high) * size) / rate)] = 255; // one tone, in the middle of the band
      expect(bandLevels(spectrum, rate, size, bands.length).map((level) => level > 0)).toEqual(bands.map((b) => b.band === band));
    }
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
