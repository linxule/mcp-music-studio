import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { loaders, readZones, roomUrl, zonesFor, type Zone } from "../src/strudel/loaders";

describe("a soundfont's file, read and not run", () => {
  it("has its zones", () => {
    const script = `console.log('load _tone_0730');\nvar _tone_0730={\n\tzones:[\n\t\t{\n\t\t\tmidi:73\n\t\t\t,originalPitch:7700\n\t\t\t,keyRangeLow:0\n\t\t\t,fineTune:-28\n\t\t\t,ahdsr:true\n\t\t\t,file:'SUQz//{a:1}+/8='\n\t\t\t//_tone.Celesta\n\t\t}\n\t\t,{midi:73, keyRangeLow:71, file:"AA=="}\n\t]\n};`;
    expect(readZones(script)).toEqual([
      { midi: 73, originalPitch: 7700, keyRangeLow: 0, fineTune: -28, ahdsr: true, file: "SUQz//{a:1}+/8=" },
      { midi: 73, keyRangeLow: 71, file: "AA==" },
    ]);
  });

  it("whatever is in them", () => {
    const value = fc.oneof(fc.integer({ min: -1e6, max: 1e6 }), fc.boolean(), fc.stringMatching(/^[A-Za-z0-9+/]{0,40}={0,2}$/));
    const zone = fc.dictionary(fc.stringMatching(/^[a-z][A-Za-z]{0,9}$/), value).map((more) => ({ ...more, keyRangeLow: 0 }));
    fc.assert(fc.property(fc.array(zone, { maxLength: 5 }), fc.constantFrom("", "\n\t", " "), (zones, gap) => {
      const text = zones.map((z) => `{${Object.entries(z).map(([key, v]) => `${gap}${key}:${typeof v === "string" ? `'${v}'` : v}`).join(",")}${gap}}`);
      expect(readZones(`var _tone_x={zones:[${text.join(`${gap},`)}]};`)).toEqual(zones);
    }));
  });
});

/** `file` says what it is; the browser of these tests reads it, but for "broken". */
const zone = (keyRangeLow: number, keyRangeHigh: number, file = "good"): Zone => ({ keyRangeLow, keyRangeHigh, originalPitch: keyRangeLow * 100, file: btoa(file) });
const written = (zones: Zone[]) => `var _tone_x={zones:[${zones.map((z) => `{${Object.entries(z).map(([key, v]) => `${key}:${typeof v === "string" ? `'${v}'` : v}`).join(",")}}`).join(",")}]};`;

describe("a key of a soundfont", () => {
  const reading = { decodeAudioData: async (bytes: ArrayBuffer) => { const text = new TextDecoder().decode(bytes); if (text === "broken") throw new Error("Unable to decode audio data"); return { text }; } } as unknown as BaseAudioContext;
  let serial = 0;
  const font = (zones: Zone[]) => {
    const url = `https://x.test/font-${serial++}.js`;
    vi.stubGlobal("fetch", async () => new Response(written(zones)));
    return url;
  };
  afterEach(() => vi.unstubAllGlobals());

  it("in the file whose pitches are sums has its pitch", () => {
    expect(readZones("var _tone_x={zones:[{keyRangeLow:40, originalPitch:4200-140, fineTune: -10 + 3, loopEnd:1.5e-3}]};")[0]).toMatchObject({ originalPitch: 4060, fineTune: -7, loopEnd: 0.0015 });
  });

  it("plays what Strudel would choose, if that works, and otherwise the nearest that does, whatever is broken", async () => {
    const zones = fc.array(fc.tuple(fc.integer({ min: 0, max: 120 }), fc.nat(20), fc.boolean()).map(([low, more, broken]) => zone(low, low + more, broken ? "broken" : "good")), { minLength: 1, maxLength: 6 });
    await fc.assert(fc.asyncProperty(zones, fc.integer({ min: 21, max: 108 }), async (all, key) => {
      const works = all.filter((z) => z.file !== btoa("broken")), playing = loaders.tone(font(all), key, reading);
      if (!works.length) return void (await expect(playing).rejects.toThrow("can be played"));
      const { zone: played } = await playing, away = (z: Zone) => Math.max(0, (z.keyRangeLow as number) - key, key - (z.keyRangeHigh as number) - 1);
      const theirs = all.find((z) => away(z) === 0);
      if (theirs && works.includes(theirs)) expect(played).toMatchObject(theirs);
      expect(works.map(away).every((a) => a >= away(played))).toBe(true);
      // Two for the same keys, as long as each other, and only the second can be read.
    }), { examples: [[[[28, 17, true], [28, 17, false], [0, 0, false]].map(([low, more, broken]) => zone(low as number, (low as number) + (more as number), broken ? "broken" : "good!!")), 21]] });
  });

  it("without a tuning is in tune, and one without a pitch is not played", async () => {
    const all = [{ ...zone(60, 70), originalPitch: "high" }, zone(10, 20)] as Zone[];
    expect(zonesFor(all, 65)).toEqual([all[1]]);
    expect((await loaders.tone(font(all), 65, reading)).zone).toMatchObject({ coarseTune: 0, fineTune: 0, keyRangeLow: 10 });
  });
});

describe("the recording of a room", () => {
  const context = { decodeAudioData: async () => ({ length: 1 }) } as unknown as BaseAudioContext, sound = (...files: string[]) => ({ data: { samples: files } });
  const wait = () => new Promise((resolve) => setTimeout(resolve, 5));
  afterEach(() => { vi.unstubAllGlobals(); loaders.problem = () => {}; });

  it("is not waited for: until it is there one plays without it", async () => {
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(8)));
    expect(loaders.room(sound("https://x.test/hall.wav"), 0, context)).toBeNull();
    await wait();
    expect(loaders.room(sound("https://x.test/hall.wav"), 0, context)).toEqual({ length: 1 });
  });

  it("that does not come, or that nobody has, is told", async () => {
    const problem = vi.fn();
    loaders.problem = problem;
    vi.stubGlobal("fetch", async () => new Response("no", { status: 404 }));
    expect([loaders.room(sound("https://x.test/gone.wav"), 0, context), loaders.room(undefined, 0, context)]).toEqual([null, null]);
    await wait();
    expect(problem.mock.calls.map(([error]) => error.message)).toEqual([expect.stringContaining("no such room"), "https://x.test/gone.wav could not be fetched (404)"]);
  });

  it("has the address that superdough would take", () => {
    expect([0, 1, 3, undefined].map((i) => roomUrl({ data: { samples: { c3: ["a", "b"], d3: ["c"] } } }, i))).toEqual(["a", "b", "a", "a"]);
    expect(roomUrl({ data: {} }, 1)).toBeNull();
  });
});

describe("a recording", () => {
  let answers: (() => Promise<Response>)[];
  const asked: string[] = [], context = { decodeAudioData: async (bytes: ArrayBuffer) => ({ length: bytes.byteLength }) } as unknown as BaseAudioContext;
  const good = async () => new Response(new Uint8Array(8)), gone = async () => new Response("no", { status: 404 });
  beforeEach(() => {
    vi.useFakeTimers();
    asked.length = 0;
    vi.stubGlobal("fetch", (url: string) => (asked.push(url), answers.shift()!()));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("is fetched once, however many ask for it", async () => {
    answers = [good];
    const all = await Promise.all([1, 2, 3].map(() => loaders.sample("https://x.test/once.wav", context)));
    expect(all.every((buffer) => buffer === all[0])).toBe(true);
    expect(loaders.decoded["https://x.test/once.wav"]).toBe(all[0]);
    expect(asked).toEqual(["https://x.test/once.wav"]);
  });

  it("that is not there is said to be missing, and is asked for again later", async () => {
    answers = [gone, good];
    const url = "https://x.test/later.wav";
    await expect(loaders.sample(url, context)).rejects.toThrow("404");
    await expect(loaders.sample(url, context)).rejects.toThrow("404");
    expect(asked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(16_000);
    await expect(loaders.sample(url, context)).resolves.toBeTruthy();
    expect(loaders.decoded[url]).toBeTruthy();
  });

  it("that never comes is given up after a minute", async () => {
    vi.useRealTimers();
    const limits: number[] = [], timeout = AbortSignal.timeout;
    AbortSignal.timeout = (ms) => (limits.push(ms), timeout.call(AbortSignal, 20));
    vi.stubGlobal("fetch", (_: string, { signal }: RequestInit) => new Promise((_resolve, reject) => signal!.addEventListener("abort", () => reject(signal!.reason))));
    try {
      await expect(loaders.sample("https://x.test/never.wav", context)).rejects.toThrow();
    } finally { AbortSignal.timeout = timeout; }
    expect(limits).toEqual([60_000]);
  });

  it("comes from where its address works", async () => {
    answers = [good, good];
    await loaders.sample("https://raw.githubusercontent.com/sgossner/VCSL/master/Kalimba, Kenya/a.wav", context);
    await loaders.sample("https://x.test/c#4.wav", context);
    expect(asked).toEqual(["https://cdn.jsdelivr.net/gh/sgossner/VCSL@master/Kalimba, Kenya/a.wav", "https://x.test/c%234.wav"]);
  });
});
