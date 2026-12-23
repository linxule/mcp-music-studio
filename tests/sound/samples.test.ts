/** Fetching recordings: what is there, what is not, and what never answers. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { KIT } from "../../src/sound/gm.js";
import { Samples } from "../../src/sound/samples.js";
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

  it("a request that never answers is given up, and asked again next time", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => { const c = new AbortController(); setTimeout(() => c.abort(), 5); return c.signal; });
    let calls = 0;
    vi.stubGlobal("fetch", (_: string, { signal }: RequestInit) => (++calls === 1
      ? new Promise((_, reject) => signal!.addEventListener("abort", () => reject(new Error("too long"))))
      : Promise.resolve({ ok: true, status: 200, arrayBuffer: async () => "C4" })));
    const samples = new Samples(() => ({ decodeAudioData: async (d: unknown) => d }) as unknown as BaseAudioContext, SOUNDFONTS.default);
    await expect(samples.load(0, 60)).rejects.toThrow("too long");
    await samples.load(0, 60);
    expect(samples.get(0, 60)).toMatchObject({ buffer: "C4" });
    timeout.mockRestore();
  });
});
