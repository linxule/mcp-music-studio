/** Fetching recordings: what is there, what is not, and what never answers. */
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KIT } from "../../src/sound/gm.js";
import { loadAll, Samples } from "../../src/sound/samples.js";
import { SOUNDFONTS } from "../../src/music-logic.js";

/** A bank that has recordings for some keys; the "audio" is the name of the file. */
function bank(has: (file: string) => boolean, font = SOUNDFONTS.default) {
  const asked: string[] = [];
  const context = { decodeAudioData: async (data: unknown) => data, createBuffer: () => "silence" } as unknown as BaseAudioContext;
  const samples = new Samples(() => context, font, async (url) => {
    asked.push(url.split("/").slice(-2).join("/"));
    return has(asked.at(-1)!) ? (asked.at(-1) as unknown as ArrayBuffer) : null;
  });
  return { samples, asked };
}
afterEach(() => vi.unstubAllGlobals());

describe("recordings", () => {
  it("a missing top or bottom note is the same note an octave nearer the middle, bent back", async () => {
    const { samples } = bank((file) => !/[67]\.mp3$|[01]\.mp3$/.test(file));
    await samples.load(33, 100); // E7: E6 is not there either, E5 is
    expect(samples.get(33, 100)).toMatchObject({ buffer: "electric_bass_finger-mp3/E5.mp3", detune: 2400 });
    await samples.load(33, 24);
    expect(samples.get(33, 24)).toMatchObject({ buffer: "electric_bass_finger-mp3/C2.mp3", detune: -1200 });
  });

  it("a drum that is not in the kit is silent, and nothing fails", async () => {
    const { samples, asked } = bank(() => true);
    for (const key of [24, KIT[0] - 1, KIT[1] + 1]) {
      await samples.load(128, key);
      expect(samples.get(128, key)).toMatchObject({ buffer: "silence", gain: 0 });
    }
    expect(asked).toEqual([]);
    await samples.load(128, 36);
    expect(asked).toEqual(["percussion-mp3/C2.mp3"]);
  });

  it("a server that has nothing at all is a failure, not a silent piece, and is asked again", async () => {
    let there = false;
    const { samples } = bank(() => there);
    for (const program of [0, 128]) {
      there = false;
      await expect(samples.load(program, 60)).rejects.toThrow("404");
      expect(samples.get(program, 60)).toBeNull();
      there = true;
      await samples.load(program, 60);
      expect(samples.get(program, 60)).not.toBeNull();
    }
  });

  it("the one instrument the banks spell differently is found in each", async () => {
    for (const [font, folder] of [["default", "lead_8_bass__lead"], ["musyngkite", "lead_8_bass__lead"], ["dry", "lead_8_bass_lead"]] as const) {
      const { samples, asked } = bank(() => true, SOUNDFONTS[font]);
      await samples.load(87, 60);
      expect(asked).toEqual([`${folder}-mp3/C4.mp3`]);
    }
  });

  it("can be had from another bank while this one plays on", async () => {
    const { samples } = bank(() => true);
    const next = samples.in(SOUNDFONTS.dry);
    await next.load(0, 60);
    expect([next.get(0, 60) === null, samples.get(0, 60) === null]).toEqual([false, true]);
    samples.font = SOUNDFONTS.dry;
    expect(samples.get(0, 60)).toEqual(next.get(0, 60));
  });

  /** A network whose first request is never answered. */
  function silentAtFirst() {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => { const c = new AbortController(); setTimeout(() => c.abort(), 5); return c.signal; });
    let calls = 0;
    vi.stubGlobal("fetch", (url: string, { signal }: RequestInit) => (++calls === 1
      ? new Promise((_, reject) => signal!.addEventListener("abort", () => reject(new Error("too long"))))
      : Promise.resolve({ ok: true, status: 200, arrayBuffer: async () => url.split("/").slice(-2).join("/") })));
    return { samples: new Samples(() => ({ decodeAudioData: async (d: unknown) => d }) as unknown as BaseAudioContext, SOUNDFONTS.default), done: () => timeout.mockRestore() };
  }

  it("a request that never answers is given up, and asked again next time", async () => {
    const { samples, done } = silentAtFirst();
    await expect(samples.load(52, 60)).rejects.toThrow("too long");
    await samples.load(52, 60);
    expect(samples.get(52, 60)).toMatchObject({ buffer: "choir_aahs-mp3/C4.mp3" });
    done();
  });

  it("a real instrument that never answers is not waited for: the bank has another", async () => {
    const { samples, done } = silentAtFirst();
    await samples.load(0, 60);
    expect(samples.get(0, 60)).toMatchObject({ buffer: "acoustic_grand_piano-mp3/C4.mp3" });
    done();
  });

  /** Files that come when they are told to. */
  function slow() {
    const asked: string[] = [], coming = new Map<string, () => void>();
    const samples = new Samples(() => ({ decodeAudioData: async (d: unknown) => d }) as unknown as BaseAudioContext, SOUNDFONTS.musyngkite, (url) => new Promise((done) => {
      const name = url.split("/").pop()!.replace(".mp3", "");
      asked.push(name);
      coming.set(name, () => (coming.delete(name), done(name as unknown as ArrayBuffer)));
    }));
    const settle = () => new Promise((done) => setTimeout(done));
    return { samples, asked, coming, settle, want: (from: number, to: number) => Array.from({ length: to - from }, (_, i) => ({ program: 0, pitch: from + i })) };
  }

  it("a second piece does not wait for the first one's recordings, and those come after it", async () => {
    const { samples, asked, coming, settle, want } = slow();
    const first = loadAll(samples, want(30, 70));
    await settle();
    expect(asked.length).toBe(12);
    samples.anew();
    // One of them the first piece has asked for, and still waits for.
    const second = loadAll(samples, [...want(75, 80), { program: 0, pitch: 60 }]);
    await settle();
    expect(asked.slice(12)).toEqual(["Eb5", "E5", "F5", "Gb5", "G5", "C4"]);
    for (const name of asked.slice(12)) coming.get(name)!();
    await second;
    // Nobody has answered the first piece yet, and no more than twelve are on their way.
    expect(coming.size).toBe(12);
    let most = 0;
    while (coming.size) { most = Math.max(most, coming.size); coming.values().next().value!(); await settle(); }
    await first;
    expect([most, asked.length, new Set(asked).size]).toEqual([12, 45, 45]);
  });

  it("whatever becomes of the files, loading ends: with all there is to play, or with an error", async () => {
    vi.useFakeTimers();
    let [played, failed, bent] = [0, 0, 0];
    try {
      const fate = fc.constantFrom("there", "there", "there", "not there", "fails", "never", "broken", "never read");
      await fc.assert(fc.asyncProperty(fc.array(fate, { minLength: 24, maxLength: 24 }), fc.array(fc.record({ program: fc.constantFrom(0, 40, 52, 128), pitch: fc.integer({ min: 30, max: 100 }) }), { minLength: 1, maxLength: 20 }), async (fates, notes) => {
        const samples = new Samples(() => ({ createBuffer: () => "silence", decodeAudioData: (d: string) => (d === "broken" ? Promise.reject(new Error(d)) : d === "never read" ? new Promise(() => {}) : Promise.resolve({ duration: 4, sampleRate: 100, length: 400, numberOfChannels: 0 })) }) as unknown as BaseAudioContext, SOUNDFONTS.default, (url) => {
          const it = fates[[...url].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 7) % fates.length]!;
          return it === "never" ? new Promise(() => {}) : it === "fails" ? Promise.reject(new Error("no network")) : Promise.resolve(it === "not there" ? null : it as unknown as ArrayBuffer);
        });
        let end: string | null = null;
        void loadAll(samples, notes).then(() => (end = "there"), () => (end = "failed"));
        // Four tries of half a minute each, after a real instrument was given up; the places are few, so a few rounds of it.
        await vi.advanceTimersByTimeAsync(20 * 4 * 40_000);
        expect(end).not.toBeNull();
        if (end === "failed") return void failed++;
        played++;
        for (const n of notes) expect(samples.get(n.program, n.pitch)).not.toBeNull();
        if (notes.some((n) => Math.abs(samples.get(n.program, n.pitch)!.detune) >= 1200)) bent++;
      }), { numRuns: 200 });
    } finally {
      vi.useRealTimers();
    }
    expect(Math.min(played, failed, bent), `${played} played, ${failed} failed, ${bent} bent`).toBeGreaterThan(5);
  });
});
