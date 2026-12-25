/** Notes played by hand: a pitch rings while anything holds it, and a recording that comes late is not a press lost. */
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Samples } from "../../src/sound/samples.js";
import { LiveVoice, RELEASE_S } from "../../src/stage/live-voice.js";
import { FakeAudio } from "./fake-audio.js";

function hands({ here = true } = {}) {
  const audio = new FakeAudio();
  let arrived = here;
  const waiting: (() => void)[] = [];
  const samples = {
    get: (_: number, pitch: number) => (arrived ? { buffer: { pitch }, detune: 0, offset: 0, gain: 1 } : null),
    load: () => new Promise<void>((done) => void waiting.push(done)),
    need: () => () => true, leave() {},
  } as unknown as Samples;
  const voice = new LiveVoice({ context: () => audio as unknown as AudioContext, output: () => audio.destination as unknown as AudioNode, samples });
  return {
    voice, audio,
    async pass(ms: number) { audio.currentTime += ms / 1000; await vi.advanceTimersByTimeAsync(ms); },
    async arrive() { arrived = true; for (const done of waiting.splice(0)) done(); await vi.advanceTimersByTimeAsync(0); },
    /** Sounds of this pitch that nobody has let go. */
    ringing: (pitch: number) => audio.started.filter((s) => s.pitch === pitch && s.stopped > audio.currentTime + 1).length,
  };
}

describe("a note played by hand", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("rings once while anything holds it, and stops when the last lets go", () => {
    // Two or three places to hold a note from (a letter, the mouse, a MIDI key), two notes.
    const move = fc.record({ press: fc.boolean(), pitch: fc.constantFrom(60, 64) });
    fc.assert(fc.property(fc.array(move, { maxLength: 20 }), (moves) => {
      const { voice, ringing } = hands();
      const holds = new Map([[60, 0], [64, 0]]);
      for (const { press, pitch } of moves) {
        const held = holds.get(pitch)!;
        if (!press && !held) continue;
        if (press) voice.noteOn(0, pitch);
        else voice.noteOff(0, pitch);
        holds.set(pitch, held + (press ? 1 : -1));
        for (const [p, n] of holds) expect(ringing(p)).toBe(n ? 1 : 0);
      }
    }));
  });

  it.each([
    ["held until its recording comes, rings", 5000, 400, "rings"],
    ["let go before its recording comes, is heard for a moment", 100, 400, "a moment"],
    ["let go long before, is over", 100, 1500, "nothing"],
  ])("%s", async (_what, letGo, comes, heard) => {
    const { voice, audio, pass, arrive, ringing } = hands({ here: false });
    voice.noteOn(0, 60);
    await pass(Math.min(letGo, comes));
    if (letGo < comes) { voice.noteOff(0, 60); await pass(comes - letGo); }
    await arrive();
    expect(audio.started.length).toBe(heard === "nothing" ? 0 : 1);
    expect(ringing(60)).toBe(heard === "rings" ? 1 : 0);
    if (heard === "a moment") expect(audio.started[0]!.stopped - audio.currentTime).toBeGreaterThan(RELEASE_S);
  });

  it("pressed twice before its recording comes, sounds once", async () => {
    const { voice, audio, arrive } = hands({ here: false });
    voice.noteOn(0, 60);
    voice.noteOn(0, 60);
    await arrive();
    expect(audio.started.length).toBe(1);
  });

  // One real note that cannot be had gives the whole instrument to the bank, and with it the notes still on their way.
  describe("on an instrument that turns out not to be there", () => {
    const [A, E] = [69, 76];
    /** A real violin of two files, which arrive when they are told to. The bank answers at once. */
    function violin() {
      const audio = new FakeAudio();
      const files = new Map<string, (file: ArrayBuffer | null) => void>();
      const asked: string[] = [];
      const context = Object.assign(audio, { decodeAudioData: async () => ({ pitch: 0, duration: 9, length: 9 * 44_100, sampleRate: 44_100, numberOfChannels: 0 }) });
      const samples = new Samples(() => context as unknown as BaseAudioContext, { url: "bank/", volumeMultiplier: 1, recorded: true }, (url) => {
        asked.push(url);
        return url.startsWith("bank/") ? Promise.resolve(new ArrayBuffer(1)) : new Promise((done) => void files.set(url.match(/-(\d+)\.mp3$/)![1]!, done));
      });
      const voice = new LiveVoice({ context: () => audio as unknown as AudioContext, output: () => audio.destination as unknown as AudioNode, samples });
      return { voice, audio, samples, asked, files, settle: () => vi.advanceTimersByTimeAsync(0) };
    }

    it.each([["the missing one is known first", [E, A]], ["the other one comes first", [A, E]]])("every press sounds: %s", async (_, order) => {
      const { voice, audio, files, settle } = violin();
      voice.noteOn(40, A);
      voice.noteOn(40, E);
      await settle();
      expect([...files.keys()]).toEqual([String(A), String(E)]);
      for (const pitch of order) { files.get(String(pitch))!(pitch === A ? new ArrayBuffer(1) : null); await settle(); }
      expect(audio.started.length).toBe(2);
    });

    it("what was fetched ahead is all there", async () => {
      const { voice, samples, files, settle } = violin();
      const ahead = voice.preload(40, A, E);
      await settle();
      const [missing, ...rest] = [...files.keys()].reverse();
      files.get(missing!)!(null);
      await settle();
      for (const file of rest) files.get(file)!(new ArrayBuffer(1));
      await ahead;
      for (let pitch = A; pitch <= E; pitch++) expect(samples.get(40, pitch), String(pitch)).not.toBeNull();
    });
  });
});
