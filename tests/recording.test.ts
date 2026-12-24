import vm from "node:vm";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi, onTestFinished } from "vitest";
import { base64ToBytes, bytesToBase64, bytesToBase64Async, timeSlicer } from "../src/bytes-to-base64";
import {
  MAX_WAV_BASE64_CHARS,
  base64Length,
  nativeExportStatus,
  nativeRecordingType,
  planRecordingExport,
} from "../src/recording-export";
import {
  audioBufferToWavBase64,
  audioBufferToWavBytes,
  audioBufferToWavBytesAsync,
  wavByteLength,
} from "../src/wav-encoder";
import {
  RECORD_LIMITS,
  VIDEO_MIME_CANDIDATES,
  fixWebmDuration,
  formatClock,
  formatSetlist,
  letterbox,
  nativeVideoType,
  pickVideoMime,
  readWebmDuration,
  setlistLabel,
  videoFrameSize,
} from "../src/video-recording";
import { MAX_RECORDING_BYTES, MAX_RECORDING_MS } from "../src/strudel-app/recording";
import { fakeMediaRecorder } from "./helpers/dom-stubs";

const RATE = 48_000;
const seconds = (s: number, channels = 2) => ({ length: s * RATE, numberOfChannels: channels });

function stubAudioBuffer(channels: Float32Array[], sampleRate = RATE): AudioBuffer {
  const length = channels[0]?.length ?? 0;
  return {
    numberOfChannels: channels.length,
    sampleRate,
    length,
    getChannelData: (c: number) => channels[c],
  } as unknown as AudioBuffer;
}

function sineBuffer(frames: number, channels: number): AudioBuffer {
  return stubAudioBuffer(
    Array.from({ length: channels }, () => {
      const ch = new Float32Array(frames);
      for (let i = 0; i < frames; i++) ch[i] = Math.sin(i / 7) * 1.2;
      return ch;
    }),
  );
}

function counter() {
  let count = 0;
  return {
    get count() { return count; },
    yieldFn: async () => { count++; },
  };
}

describe("WAV encoding, sizes & export policy (#32)", () => {
  it("computes base64Length, wavByteLength, and 32 MiB cap arithmetic", () => {
    for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 1000, 8191]) {
      expect(base64Length(n)).toBe(Buffer.alloc(n).toString("base64").length);
    }
    expect(wavByteLength(0, 2)).toBe(44);
    expect(wavByteLength(RATE, 2)).toBe(192_044);
    expect(wavByteLength(RATE, 1)).toBe(96_044);
    expect(MAX_WAV_BASE64_CHARS).toBe(33_554_432);
    const wavBytes = (MAX_WAV_BASE64_CHARS * 3) / 4;
    expect(wavBytes).toBe(25_165_824);
    expect((wavBytes - 44) / (RATE * 2 * 2)).toBeCloseTo(131.07, 1);
  });

  it("writes canonical mono/stereo 16-bit PCM WAV headers, interleaving, and clamping", () => {
    const mono = Buffer.from(audioBufferToWavBase64(stubAudioBuffer([new Float32Array([0, 0.5, -0.5, 1])], 44100)), "base64");
    expect(mono.toString("ascii", 0, 4)).toBe("RIFF");
    expect(mono.toString("ascii", 8, 12)).toBe("WAVE");
    expect(mono.toString("ascii", 12, 16)).toBe("fmt ");
    expect(mono.toString("ascii", 36, 40)).toBe("data");
    expect(mono.readUInt16LE(20)).toBe(1);
    expect(mono.readUInt16LE(22)).toBe(1);
    expect(mono.readUInt32LE(24)).toBe(44100);
    expect(mono.readUInt16LE(34)).toBe(16);
    expect(mono.readUInt32LE(40)).toBe(8);
    expect(mono.readUInt32LE(4)).toBe(44);
    expect(mono.length).toBe(52);

    const stereo = Buffer.from(
      audioBufferToWavBase64(stubAudioBuffer([new Float32Array([0, 1, -1, 0.25]), new Float32Array([-1, 0, 0.75, -0.25])], 44100)),
      "base64",
    );
    expect(stereo.readUInt16LE(22)).toBe(2);
    expect(stereo.readUInt32LE(28)).toBe(44100 * 4);
    expect(stereo.readUInt16LE(32)).toBe(4);
    expect(stereo.readInt16LE(44)).toBe(0);
    expect(stereo.readInt16LE(46)).toBe(-32768);

    const clamped = Buffer.from(audioBufferToWavBase64(stubAudioBuffer([new Float32Array([1, -1, 2, -2])], 44100)), "base64");
    expect([clamped.readInt16LE(44), clamped.readInt16LE(46), clamped.readInt16LE(48), clamped.readInt16LE(50)]).toEqual([
      32767, -32768, 32767, -32768,
    ]);
  });

  it("planRecordingExport switches at exact WAV cap, doubles mono time, and formats native status", () => {
    for (const s of [1, 131]) {
      expect(planRecordingExport(seconds(s), "audio/webm;codecs=opus")).toMatchObject({ format: "wav", mimeType: "audio/wav", extension: "wav" });
    }
    for (const s of [132, 300]) {
      const plan = planRecordingExport(seconds(s), "audio/webm;codecs=opus");
      expect(plan).toMatchObject({ format: "native", mimeType: "audio/webm", extension: "webm" });
      expect(plan.wavBytes).toBe(wavByteLength(s * RATE, 2));
    }
    let frames = Math.floor(((MAX_WAV_BASE64_CHARS / 4) * 3 - 44) / 4);
    while (base64Length(wavByteLength(frames + 1, 2)) <= MAX_WAV_BASE64_CHARS) frames++;
    expect(planRecordingExport({ length: frames, numberOfChannels: 2 }, "audio/webm").format).toBe("wav");
    expect(planRecordingExport({ length: frames + 1, numberOfChannels: 2 }, "audio/webm").format).toBe("native");
    expect(planRecordingExport(seconds(250, 1), "audio/mp4").format).toBe("wav");
    expect(planRecordingExport(seconds(270, 1), "audio/mp4").format).toBe("native");
    expect(planRecordingExport(seconds(300), "audio/mp4;codecs=mp4a.40.2")).toMatchObject({ format: "native", mimeType: "audio/mp4", extension: "m4a" });
    expect(planRecordingExport(seconds(1), "audio/webm", 1000).format).toBe("native");
    expect(nativeExportStatus(planRecordingExport(seconds(180), "audio/webm;codecs=opus"))).toBe(
      "Long recording — saved as .webm (WAV would be ~35 MB)",
    );
  });

  it.each([
    ["audio/webm;codecs=opus", "audio/webm", "webm"],
    ["audio/webm", "audio/webm", "webm"],
    ["AUDIO/WEBM; codecs=opus", "audio/webm", "webm"],
    ["audio/ogg;codecs=opus", "audio/ogg", "ogg"],
    ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "m4a"],
    ["audio/mp4", "audio/mp4", "m4a"],
    ["video/mp4", "video/mp4", "m4a"],
    ["audio/mpeg", "audio/mpeg", "mp3"],
    ["audio/x-custom", "audio/x-custom", "bin"],
    ["audio/aiff", "audio/aiff", "aiff"],
    ["", "audio/webm", "webm"],
    ["nonsense", "audio/webm", "webm"],
  ])("nativeRecordingType(%o) → %s .%s", (recorded, mimeType, extension) => {
    expect(nativeRecordingType(recorded)).toEqual({ mimeType, extension });
  });

  /** As in a browser that cannot do it itself. */
  const withoutNative = () => {
    const own = [[Uint8Array.prototype, "toBase64"], [Uint8Array, "fromBase64"]] as const, was = own.map(([on, name]) => Object.getOwnPropertyDescriptor(on, name));
    for (const [on, name] of own) delete (on as unknown as Record<string, unknown>)[name];
    return () => own.forEach(([on, name], i) => was[i] && Object.defineProperty(on, name, was[i]));
  };
  it("bytes come back from their text as they were, whoever makes it", () => {
    const bytes = new Uint8Array(randomBytes(20_001)), theirs = [bytesToBase64(bytes), base64ToBytes(bytesToBase64(bytes))], back = withoutNative();
    try {
      expect([bytesToBase64(bytes), base64ToBytes(bytesToBase64(bytes))]).toEqual(theirs);
      expect(theirs[1]).toEqual(bytes);
    } finally { back(); }
  });

  it("async encoders yield between slices and match sync output byte-for-byte", async () => {
    const back = withoutNative();
    onTestFinished(back);
    const yields = counter();
    const bytes = new Uint8Array(randomBytes(8190 * 3 + 1));
    expect(await bytesToBase64Async(bytes, yields.yieldFn)).toBe(bytesToBase64(bytes));
    expect(yields.count).toBe(3);

    let now = 0;
    const sliceYields = counter();
    const maybeYield = timeSlicer(12, sliceYields.yieldFn, () => now);
    now = 5; await maybeYield(); expect(sliceYields.count).toBe(0);
    now = 12; await maybeYield(); expect(sliceYields.count).toBe(1);
    now = 20; await maybeYield(); expect(sliceYields.count).toBe(1);
    now = 24; await maybeYield(); expect(sliceYields.count).toBe(2);

    const buf = sineBuffer(40_000, 2);
    const wavYields = counter();
    const asyncWav = await audioBufferToWavBytesAsync(buf, wavYields.yieldFn);
    expect(Buffer.from(asyncWav).equals(Buffer.from(audioBufferToWavBytes(buf)))).toBe(true);
    expect(asyncWav.length).toBe(wavByteLength(40_000, 2));
    expect(wavYields.count).toBe(2);

    const monoBuf = sineBuffer(1234, 1);
    expect(audioBufferToWavBase64(monoBuf)).toBe(await bytesToBase64Async(await audioBufferToWavBytesAsync(monoBuf)));
  });

  it("strudel widget export uses async export path and pickRecordingMime handles missing MediaRecorder", () => {
    const SRC = readFileSync(fileURLToPath(new URL("../src/strudel-app/recording.ts", import.meta.url)), "utf8");
    const start = SRC.indexOf("async function handleDownload()");
    const handler = SRC.slice(start, SRC.indexOf("\n}\n", start));
    expect(handler).toContain("await afterNextPaint();");
    expect(handler).toContain("planRecordingExport(decoded, recording.mimeType)");
    expect(handler).toContain("await audioBufferToWavBytesAsync(decoded)");
    expect(handler).toContain("await bytesToBase64Async(bytes)");
    expect(handler).toContain("mimeType: plan.mimeType");
    expect(SRC).not.toContain("audioBufferToWavBase64(");

    // pickRecordingMime undeclared MediaRecorder guard (Audit finding 19)
    const CANDIDATES = /const RECORDING_MIME_CANDIDATES = (\[[\s\S]*?\n\]);/.exec(SRC)?.[1];
    const HELPER = /function pickRecordingMime\(\)[\s\S]*?\n\}/.exec(SRC)?.[0];
    expect(CANDIDATES).toContain("audio/webm;codecs=opus");
    expect(HELPER).toBeTruthy();
    expect(() => vm.runInContext("typeof MediaRecorder?.isTypeSupported", vm.createContext({}))).toThrow(/MediaRecorder is not defined/);
    expect(vm.runInContext("typeof MediaRecorder", vm.createContext({}))).toBe("undefined");

    const loadHelper = (globals: Record<string, unknown>): (() => string | null) =>
      vm.runInContext(
        `const RECORDING_MIME_CANDIDATES = ${CANDIDATES};\n${HELPER!.replace(/^function pickRecordingMime\(\)\s*:[^{]*\{/, "function pickRecordingMime() {")}\npickRecordingMime;`,
        vm.createContext({ ...globals }),
      );
    expect(loadHelper({})()).toBeNull();
    expect(loadHelper({ MediaRecorder: { isTypeSupported: (m: string) => m === "audio/mp4" } })()).toBe("audio/mp4");
    expect(loadHelper({ MediaRecorder: { isTypeSupported: () => true } })()).toBe("audio/webm;codecs=opus");
    expect(loadHelper({ MediaRecorder: { isTypeSupported: () => false } })()).toBe("");
    expect(loadHelper({ MediaRecorder: {} })()).toBe("audio/webm;codecs=opus");
    expect(SRC).toMatch(/: pickRecordingMime\(\);\n\s*if \(mime === null[^\n]*\{\n\s*setStatus\(`\$\{kind === "video" \? "Video recording" : "Recording"\} not supported on this browser`, "error"\);\n\s*return;/);
  });
});

// --- Minimal live WebM helpers for fixWebmDuration ---
function vintSize(n: number, length = 1): number[] {
  const out: number[] = [];
  let v = n;
  for (let i = 0; i < length; i++) {
    out.unshift(v & 0xff);
    v = Math.floor(v / 256);
  }
  out[0] |= 0x80 >> (length - 1);
  return out;
}
const ebmlEl = (id: number[], data: number[], sizeLength = 1) => [...id, ...vintSize(data.length, sizeLength), ...data];
const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const f64 = (v: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v);
  return [...b];
};
const EBML_HEADER = ebmlEl([0x1a, 0x45, 0xdf, 0xa3], ebmlEl([0x42, 0x82], [...new TextEncoder().encode("webm")]));
const TIMECODE_SCALE = ebmlEl([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]);
const MUXING_APP = ebmlEl([0x4d, 0x80], [...new TextEncoder().encode("Chrome")]);
const TRACKS = ebmlEl([0x16, 0x54, 0xae, 0x6b], ebmlEl([0xae], ebmlEl([0xd7], [1])));
const CLUSTER = [0x1f, 0x43, 0xb6, 0x75, ...UNKNOWN, ...ebmlEl([0xe7], [0]), ...ebmlEl([0xa3], [0x81, 0, 0, 0x80, 1, 2, 3])];

function liveWebm(info: number[] = [...TIMECODE_SCALE, ...MUXING_APP], infoSizeLength = 1): Uint8Array {
  return new Uint8Array([...EBML_HEADER, 0x18, 0x53, 0x80, 0x67, ...UNKNOWN, ...ebmlEl([0x15, 0x49, 0xa9, 0x66], info, infoSizeLength), ...TRACKS, ...CLUSTER]);
}

describe("video recording pure helpers, WebM patching & setlist", () => {
  it("enforces record limits, video MIME negotiation, frame sizing, letterboxing, and native container names", () => {
    expect(RECORD_LIMITS.audio).toEqual({ minutes: 5, bytes: 50 * 1024 * 1024 });
    expect(RECORD_LIMITS.video).toEqual({ minutes: 5, bytes: 80 * 1024 * 1024 });
    expect(MAX_RECORDING_MS).toBe(5 * 60_000);
    expect(MAX_RECORDING_BYTES).toBe(RECORD_LIMITS.audio.bytes);

    const chromium = new Set(["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus"]);
    expect(pickVideoMime((m) => chromium.has(m))).toBe("video/webm;codecs=vp9,opus");
    expect(pickVideoMime((m) => m === "video/webm;codecs=vp8,opus")).toBe("video/webm;codecs=vp8,opus");
    expect(pickVideoMime((m) => m === "video/mp4")).toBe("video/mp4");
    expect(pickVideoMime(() => false)).toBe("");
    expect(pickVideoMime(() => { throw new Error("no"); })).toBe("");
    expect(pickVideoMime(undefined)).toBe("");
    const asked: string[] = [];
    pickVideoMime((m) => (asked.push(m), false));
    expect(asked).toEqual(VIDEO_MIME_CANDIDATES.filter(Boolean));

    expect(videoFrameSize(800, 450, 2)).toEqual({ width: 1280, height: 720 });
    expect(videoFrameSize(301, 201, 1)).toEqual({ width: 300, height: 200 });
    expect(videoFrameSize(390, 700, 3)).toEqual({ width: 400, height: 720 });
    expect(videoFrameSize(1600, 400, 1)).toEqual({ width: 1280, height: 320 });
    expect(videoFrameSize(0, 0, 0)).toEqual({ width: 2, height: 2 });

    expect(letterbox(1280, 720, 1280, 720)).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
    expect(letterbox(800, 600, 1280, 720)).toEqual({ x: 160, y: 0, width: 960, height: 720 });
    expect(letterbox(960, 540, 400, 720)).toEqual({ x: 0, y: 247.5, width: 400, height: 225 });
    expect(letterbox(0, 0, 10, 10)).toEqual({ x: 0, y: 0, width: 10, height: 10 });

    expect(nativeVideoType("video/webm;codecs=vp9,opus")).toEqual({ mimeType: "video/webm", extension: "webm" });
    expect(nativeVideoType("video/mp4;codecs=avc1.42E01E,mp4a.40.2")).toEqual({ mimeType: "video/mp4", extension: "mp4" });
    expect(nativeVideoType("")).toEqual({ mimeType: "video/webm", extension: "webm" });
  });

  it("fixWebmDuration writes, resizes Info/Segment, scales TimecodeScale, overwrites in place, and skips unsafe files", () => {
    const original = liveWebm();
    expect(readWebmDuration(original)).toBeNull();
    const fixed = fixWebmDuration(original, 3012.5)!;
    expect(fixed.length).toBe(original.length + 11);
    expect(readWebmDuration(fixed)).toBe(3012.5);
    const tail = TRACKS.length + CLUSTER.length;
    expect([...fixed.subarray(fixed.length - tail)]).toEqual([...original.subarray(original.length - tail)]);

    const filler = ebmlEl([0x7b, 0xa9], new Array(110).fill(0x41));
    const expanded = fixWebmDuration(liveWebm([...TIMECODE_SCALE, ...filler], 1), 1000)!;
    expect(expanded.length).toBe(liveWebm([...TIMECODE_SCALE, ...filler], 1).length + 11 + 7);
    expect(readWebmDuration(expanded)).toBe(1000);

    const scale = ebmlEl([0x2a, 0xd7, 0xb1], [0x01, 0x86, 0xa0]);
    const scaled = fixWebmDuration(liveWebm([...scale, ...MUXING_APP]), 2500)!;
    expect(new DataView(scaled.buffer).getFloat64(scaled.indexOf(0x44) + 3)).toBe(25_000);
    expect(readWebmDuration(scaled)).toBe(2500);

    const existing = liveWebm([...TIMECODE_SCALE, ...ebmlEl([0x44, 0x89], f64(0)), ...MUXING_APP]);
    const overwritten = fixWebmDuration(existing, 4200)!;
    expect(overwritten.length).toBe(existing.length);
    expect(readWebmDuration(overwritten)).toBe(4200);
    expect(readWebmDuration(existing)).toBe(0);

    const body = [...ebmlEl([0x15, 0x49, 0xa9, 0x66], [...TIMECODE_SCALE, ...MUXING_APP]), ...TRACKS];
    const segFixed = fixWebmDuration(new Uint8Array([...EBML_HEADER, 0x18, 0x53, 0x80, 0x67, ...vintSize(body.length, 8), ...body]), 500)!;
    expect(Number(new DataView(segFixed.buffer).getBigUint64(EBML_HEADER.length + 4) & 0x00ffffffffffffffn)).toBe(body.length + 11);

    const seekHead = ebmlEl([0x11, 0x4d, 0x9b, 0x74], [0xec, 0x80]);
    expect(fixWebmDuration(new Uint8Array([...EBML_HEADER, 0x18, 0x53, 0x80, 0x67, ...UNKNOWN, ...seekHead, ...liveWebm().subarray(EBML_HEADER.length + 12)]), 1000)).toBeNull();
    expect(fixWebmDuration(new Uint8Array([0, 0, 0, 0]), 1000)).toBeNull();
    expect(fixWebmDuration(new Uint8Array([0x00, 0x00, 0x00, 0x18]), 1000)).toBeNull();
    expect(fixWebmDuration(liveWebm(), 0)).toBeNull();
    expect(fixWebmDuration(liveWebm(), Infinity)).toBeNull();
    expect(fixWebmDuration(new Uint8Array([...EBML_HEADER, 0x18, 0x53, 0x80, 0x67, ...UNKNOWN, ...CLUSTER]), 1000)).toBeNull();
    expect(fixWebmDuration(liveWebm().subarray(0, EBML_HEADER.length + 16), 1000)).toBeNull();
  });

  it("formats setlist labels, clocks, and session event tables", () => {
    expect(setlistLabel("// verse two — the bass drops out\nsetcps(0.5)\ns('bd')")).toBe("verse two — the bass drops out");
    expect(setlistLabel("\n  s(\"bd*4\").gain(0.8)\n// later")).toBe("later");
    expect(setlistLabel("setcps(0.5)\ns('bd')")).toBe("setcps(0.5)");
    expect(setlistLabel("")).toBe("");
    expect(setlistLabel(`// ${"x".repeat(100)}`)).toHaveLength(72);

    expect(formatClock(0)).toBe("0:00.0");
    expect(formatClock(83_249)).toBe("1:23.2");
    expect(formatClock(599_960)).toBe("10:00.0");
    expect(formatClock(-5)).toBe("0:00.0");

    expect(formatSetlist(
      [
        { atMs: 0, cycle: 11.7, by: "start", code: "// intro\ns('bd')" },
        { atMs: 31_240, cycle: 24, by: "claude", rev: 3, code: "// the drop\ns('bd*4')" },
        { atMs: 62_500, cycle: null, by: "you", code: "s('bd*4, hh*8')" },
        { atMs: 70_000, cycle: 40.2, by: "tool", code: "// outro" },
      ],
      { title: "night-set", recordedAt: new Date(Date.UTC(2026, 9, 4, 21, 5)), durationMs: 95_000, file: "night-set.webm" },
    )).toBe([
      "night-set — setlist",
      "Recorded 2026-10-04 21:05 UTC, 1:35.0 long — night-set.webm",
      "",
      "time    bar  by              pattern",
      "0:00.0   11  start           intro",
      "0:31.2   24  Claude (rev 3)  the drop",
      "1:02.5    —  you (edit)      s('bd*4, hh*8')",
      "1:10.0   40  swap-pattern    outro",
      "",
    ].join("\n"));
  });
});

describe("video recording in the widget module", () => {
  beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  async function settle<T>(p: Promise<T>): Promise<T> {
    let finished = false;
    void p.finally(() => { finished = true; });
    for (let i = 0; i < 100 && !finished; i++) await vi.advanceTimersByTimeAsync(50);
    return p;
  }

  async function videoHarness(opts: { session?: boolean; mime?: string } = {}) {
    const recording = await import("../src/strudel-app/recording");
    const state = await import("../src/strudel-app/state");
    const { FakeRecorder, recorders } = fakeMediaRecorder([opts.mime ?? "video/webm;codecs=vp9,opus"]);
    const audioTrack = { kind: "audio", stop: vi.fn() };
    const videoTrack = { kind: "video", stop: vi.fn() };
    const dest = { stream: { getTracks: () => [audioTrack], getAudioTracks: () => [audioTrack] } };
    const limiter = { connect: vi.fn(), disconnect: vi.fn() };
    const draws: unknown[][] = [];
    const ctx2d = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn((...a: unknown[]) => draws.push(a)) };
    const comp = {
      width: 0, height: 0, getContext: () => ctx2d,
      captureStream: vi.fn(() => ({ getVideoTracks: () => [videoTrack], getTracks: () => [videoTrack] })),
    };
    class Canvas {}
    (Canvas.prototype as any).captureStream = () => null;
    vi.stubGlobal("HTMLCanvasElement", Canvas);
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    vi.stubGlobal("MediaStream", class { constructor(public tracks: unknown[]) {} });
    vi.stubGlobal("document", { createElement: () => comp });
    let rafs: Array<() => void> = [];
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => { rafs.push(fn); return rafs.length; });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal("window", { devicePixelRatio: 2 });
    const hydra = { width: 640, height: 360 };
    const viz = { width: 1600, height: 900 };
    let hydraTicking = true;
    const downloadFile = vi.fn(async (_p: any, _o?: any) => ({}));
    const changed = vi.fn();
    const setStatus = vi.fn();
    recording.initRecording({
      app: { downloadFile } as any, changed, setStatus,
      showPlayingStatus: vi.fn(), replAudioContext: () => ({ createMediaStreamDestination: () => dest }) as any,
      output: () => limiter as any, recordingFileStem: () => "set",
      visualLayers: () => [hydra, viz] as any,
      stageFrame: () => ({ width: 800, height: 450, background: "rgb(1, 2, 3)" }),
      hydraTicking: () => hydraTicking,
      currentCode: () => "// opener\ns('bd')",
      audibleCycle: () => 4.5,
      inSession: () => !!opts.session,
    });
    state.setCanDownload(true);
    const frame = () => { const r = rafs; rafs = []; r.forEach((f) => f()); };
    return {
      recording, state, recorders, dest, comp, ctx2d, draws, videoTrack, audioTrack, downloadFile, changed, setStatus,
      frame, setHydraTicking: (v: boolean) => { hydraTicking = v; },
    };
  }

  it("records composited stage with limiter audio, paints after Hydra or own rAF, and leaves audio path untouched", async () => {
    const h = await videoHarness();
    h.recording.startRecording("video");
    const rec = h.recorders[0];
    expect(rec.options).toMatchObject({ mimeType: "video/webm;codecs=vp9,opus", videoBitsPerSecond: 2_000_000 });
    expect(rec.stream).toMatchObject({ tracks: [h.videoTrack, h.audioTrack] });
    expect(h.comp.captureStream).toHaveBeenCalledWith(30);
    expect([h.comp.width, h.comp.height]).toEqual([1280, 720]);
    expect(h.changed).toHaveBeenLastCalledWith({ recording: "video", seconds: 0, recorded: false });
    expect(h.setStatus).toHaveBeenLastCalledWith("Recording video...", "playing");

    h.draws.length = 0;
    h.frame();
    expect(h.draws).toHaveLength(0);
    h.recording.paintVideoFrameAfterHydraTick();
    expect(h.draws).toEqual([
      [{ width: 640, height: 360 }, 0, 0, 1280, 720],
      [{ width: 1600, height: 900 }, 0, 0, 1280, 720],
    ]);
    expect(h.ctx2d.fillStyle).toBe("rgb(1, 2, 3)");
    h.setHydraTicking(false);
    h.draws.length = 0;
    h.frame();
    expect(h.draws).toHaveLength(2);
  });

  it("leaves an audio recording untouched by the video path", async () => {
    const hAudio = await videoHarness();
    hAudio.recording.startRecording();
    expect(hAudio.recorders[0].options.videoBitsPerSecond).toBeUndefined();
    expect(hAudio.recorders[0].stream).toBe(hAudio.dest.stream);
    expect(hAudio.comp.captureStream).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(hAudio.changed).toHaveBeenLastCalledWith({ recording: "audio", seconds: expect.closeTo(2, 1), recorded: false });
  });

  it("enforces 80 MB size cap and 5 min time cap without stopping audio tap", async () => {
    const hSize = await videoHarness();
    hSize.recording.startRecording("video");
    hSize.recorders[0].ondataavailable({ data: { size: 60 * 1024 * 1024 } as Blob });
    expect(hSize.state.isRecording).toBe(true);
    hSize.recorders[0].ondataavailable({ data: { size: 21 * 1024 * 1024 } as Blob });
    expect(hSize.state.isRecording).toBe(false);
    expect(hSize.setStatus).toHaveBeenLastCalledWith("Recording stopped at the size limit — ready to save", "normal");

    const hTime = await videoHarness();
    hTime.recording.startRecording("video");
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(hTime.state.isRecording).toBe(false);
    expect(hTime.videoTrack.stop).toHaveBeenCalled();
    expect(hTime.audioTrack.stop).not.toHaveBeenCalled();
    expect(hTime.changed).toHaveBeenLastCalledWith(expect.objectContaining({ recording: null }));
  });

  it("exports WebM with duration + session setlist, and MP4 without setlist outside session", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] });
    const h = await videoHarness({ session: true });
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 4, 20, 0)));
    h.recording.startRecording("video");
    const rec = h.recorders[0];
    await vi.advanceTimersByTimeAsync(2000);
    h.recording.noteSetlistChange({ by: "claude", rev: 2, cycle: 8, code: "// chorus\ns('bd*2')" });
    await vi.advanceTimersByTimeAsync(1000);
    rec.ondataavailable({ data: new Blob([liveWebm()]) });
    h.recording.stopRecording();
    rec.onstop();
    await settle(h.recording.handleDownload());
    expect(h.downloadFile).toHaveBeenCalledTimes(2);
    const video = h.downloadFile.mock.calls[0][0].contents[0].resource;
    expect(video).toMatchObject({ uri: "file:///set.webm", mimeType: "video/webm" });
    expect(readWebmDuration(Uint8Array.from(Buffer.from(video.blob, "base64")))).toBeCloseTo(3000, -1);
    expect(h.downloadFile.mock.calls[0][1]).toEqual({ timeout: 600_000 });
    const list = h.downloadFile.mock.calls[1][0].contents[0].resource;
    expect(list).toMatchObject({ uri: "file:///set-setlist.txt", mimeType: "text/plain" });
    expect(list.text).toContain("0:00.0    4  start           opener");
    expect(list.text).toContain("0:02.0    8  Claude (rev 2)  chorus");
    expect(h.setStatus).toHaveBeenLastCalledWith(expect.stringMatching(/^Saved set\.webm \(0\.0 MB\) and its setlist$/), "normal");

    const hMp4 = await videoHarness({ mime: "video/mp4" });
    hMp4.recording.startRecording("video");
    hMp4.recording.noteSetlistChange({ by: "you", cycle: 1, code: "s('bd')" });
    hMp4.recorders[0].ondataavailable({ data: new Blob([new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])]) });
    hMp4.recording.stopRecording();
    hMp4.recorders[0].onstop();
    await settle(hMp4.recording.handleDownload());
    expect(hMp4.downloadFile).toHaveBeenCalledOnce();
    expect(hMp4.downloadFile.mock.calls[0][0].contents[0].resource).toMatchObject({ uri: "file:///set.mp4", mimeType: "video/mp4" });
  });
});
