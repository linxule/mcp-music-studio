// What a player holds as samples has a limit, and nobody hears it: whatever is played, in whatever order, every note finds its recording.
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sound } from "../../src/score/sounds.js";
import { sampleName } from "../../src/sound/gm.js";
import { channelsOf } from "../../src/sound/give-back.js";
import { Kept } from "../../src/sound/kept.js";
import { Player, type PlayerEvent } from "../../src/sound/player.js";
import { render } from "../../src/sound/render.js";
import { loadAll, Samples, type Font } from "../../src/sound/samples.js";
import { LiveVoice } from "../../src/stage/live-voice.js";
import { FakeAudio } from "./fake-audio.js";

const STEP = 0.02, MB = 1e6;
interface Fake extends AudioBuffer { pitch: string; bytes: number; read?: boolean }
const gone = (buffer: AudioBuffer) => channelsOf(buffer).every((x) => x.buffer.byteLength === 0);

/** A page with so much room, a network and a decoder that take their time, and a clock that is moved by hand. Each recording takes a megabyte or two. */
function page({ most = 6 * MB, size = MB, net = (): number => 40, reads = 15, font = { url: "bank/", volumeMultiplier: 1 } as Font } = {}) {
  const audio = new FakeAudio(), made: Fake[] = [], bad: string[] = [], events: PlayerEvent[] = [], fetched: string[] = [];
  const after = <T>(ms: number, it: T) => new Promise<T>((done) => setTimeout(done, ms, it));
  const context = Object.assign(audio, {
    decodeAudioData: async ({ url: file }: { url: string }) => {
      const samples = new Float32Array(1), length = (1 + (file.length + file.charCodeAt(file.length - 5)) % 2) * size / 4;
      const it = { pitch: file.slice(file.lastIndexOf("/") + 1, -4), length, bytes: length * 4, numberOfChannels: 1, sampleRate: 44_100, duration: length / 44_100, getChannelData: () => samples } as unknown as Fake;
      made.push(it);
      return after(reads, it).then(() => ((it.read = true), it));
    },
  });
  const { createBufferSource } = audio;
  audio.createBufferSource = function () {
    const node = createBufferSource.call(this), { start } = node;
    node.start = (when: number, offset: number) => { if (gone(node.buffer)) bad.push(node.buffer.pitch); start(when, offset); };
    return node;
  };
  const kept = new Kept({ most, safeMs: 0, now: () => performance.now() });
  const samples = new Samples(() => context as unknown as BaseAudioContext, font, async (url) => { const file = { url, byteLength: 25_000, slice: () => file }; fetched.push(url); const ms = net(); return ms === Infinity ? new Promise(() => {}) : after(ms, file as unknown as ArrayBuffer); }, kept);
  const player = new Player({ context: () => context as unknown as AudioContext, output: () => audio.destination, samples, on: (e) => events.push(e) });
  return {
    audio, samples, player, kept, bad, made, events, fetched, context,
    held: () => made.filter((it) => it.read && !gone(it)).reduce((sum, it) => sum + it.bytes, 0),
    /** What somebody needs now, by name. */
    needed: () => [...new Set([...(kept as unknown as { needs: Map<object, Set<string>> }).needs.values()].flatMap((names) => [...names]))].filter((name) => !name.startsWith("file ")),
    async run(seconds: number, each = () => {}) { for (let i = 0; i < Math.round(seconds / STEP); i++) { audio.currentTime += STEP; await vi.advanceTimersByTimeAsync(STEP * 1000); each(); } },
  };
}
const sound = (at: number, pitch: number, hold: number, program = 0): Sound => ({ id: pitch, voice: 0, program, pitch, at, hold, release: 0.1, gain: 1, fades: 1 });
/** A tune in which no note comes twice. */
const tune = (gaps: number[], from = 30) => { let at = 0; return gaps.map((gap, i) => { const s = sound(at, from + i, gap); at += gap; return s; }); };
const pieceOf = (sounds: Sound[]) => ({ sounds, begins: 0, seconds: Math.max(...sounds.map((s) => s.at + s.hold)) });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("room for so many recordings", () => {
  const press = fc.oneof(
    { weight: 3, arbitrary: fc.record({ do: fc.constant("run" as const), x: fc.integer({ min: 5, max: 100 }) }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant("change" as const), x: fc.integer({ min: 0, max: 100 }) }) },
    { weight: 4, arbitrary: fc.record({ do: fc.constantFrom("seek" as const, "rate" as const, "pause" as const, "play" as const, "loop" as const, "unloop" as const, "edit" as const, "hear" as const, "along" as const, "listen" as const), x: fc.integer({ min: 0, max: 100 }) }) },
  );
  it("whatever is pressed: every note that is passed sounds once, with its recording, and what is held is within the limit or what is needed now", { timeout: 60_000 }, async () => {
    let [large, let_go, passedAll, changes] = [0, 0, 0, 0];
    await fc.assert(fc.asyncProperty(fc.array(fc.integer({ min: 10, max: 60 }).map((n) => n / 50), { minLength: 12, maxLength: 40 }), fc.array(press, { minLength: 2, maxLength: 12 }), fc.array(fc.integer({ min: 0, max: 400 }), { minLength: 5, maxLength: 5 }), fc.constantFrom(5, 50, 900), async (gaps, presses, waits, reads) => {
      let asks = 0, sounds = tune(gaps);
      const it = page({ reads, net: () => waits[asks++ % waits.length]! }), { player, audio, run, bad, events, samples, held } = it;
      const hands = new LiveVoice({ context: () => audio as unknown as AudioContext, output: () => audio.destination, samples });
      player.load(pieceOf(sounds));
      void player.play();
      await run(1);
      // Of the piece five seconds, ten at twice the speed, both sides of where it goes round, and the second until it is asked again; as much again of one that is to take over; and besides that what is pressed and listened to.
      const some = () => 3 + 5 + 3 * Math.max(...sounds.map((s) => sounds.filter((o) => o.at + o.hold > s.at && o.at < s.at + s.hold + 5 * Math.max(1, player.rate)).length));
      const fits = () => {
        const needed = it.needed();
        expect(held()).toBeLessThanOrEqual(Math.max(6 * MB, it.kept.sum(needed)));
        expect(needed.length).toBeLessThanOrEqual(some());
      };
      for (const { do: what, x } of [...presses, { do: "unloop" as const, x: 0 }, { do: "rate" as const, x: 33 }, { do: "seek" as const, x: 20 }, { do: "play" as const, x: 0 }, { do: "run" as const, x: 80 }, { do: "run" as const, x: 250 }]) {
        const total = pieceOf(sounds).seconds;
        if (what === "seek") player.seek((x / 100) * total);
        if (what === "rate") player.setRate(0.5 + x / 67);
        if (what === "pause") player.pause();
        if (what === "play") void player.play();
        if (what === "loop") player.setLoop({ from: (x / 200) * total, to: (x / 200 + 0.4) * total });
        if (what === "unloop") player.setLoop(null);
        if (what === "edit") player.load(pieceOf((sounds = tune(gaps, 30 + (x % 30)))));
        if (what === "change") {
          // As the page does it: when the new sounds are here, and after two seconds without them.
          const next = pieceOf(tune(gaps, 30 + (x % 30)));
          let over = false, first = -1;
          const take = (there: boolean) => {
            if (over) return;
            over = true;
            // At its end the piece would begin again.
            if (there && player.playing && player.position < total - 0.1) first = events.length;
            player.load(next);
            sounds = next.sounds;
          };
          void player.ready(next.sounds).then(() => take(true));
          await run(2);
          take(false);
          if (first >= 0) expect(events[first], "without a gap").toBe("playing"), changes++;
        }
        if (what === "hear" && !player.playing) void player.hear(sounds[x % sounds.length]!.id);
        if (what === "along") { void hands.preload(0, 100, 102); await run(0.1); hands.noteOn(0, 101); hands.noteOff(0, 101); }
        if (what === "listen") { const some = sounds.slice(x % 10, (x % 10) + 5); await Promise.all([loadAll(samples, some).then(() => { for (const s of some) expect(gone(samples.get(0, s.pitch)!.buffer)).toBe(false); }), run(3)]); }
        if (what !== "run") { await run(0); continue; }
        const { loop, playing } = player, from = player.position, already = new Set(audio.heard);
        await run(x * STEP, () => { if (audio.currentTime % 0.1 < STEP) fits(); });
        if (!playing || loop || player.position < from) continue;
        const names = audio.heard.filter((h) => !already.has(h) && h.when <= audio.currentTime && h.offset === 0).map((h) => h.pitch as unknown as string);
        const passed = sounds.filter((s) => s.at > from + 0.6 && s.at < player.position - 0.1);
        for (const s of passed) expect(names.filter((n) => n === sampleName(s.pitch)), `${sampleName(s.pitch)} at ${s.at}`).toHaveLength(1);
        passedAll += passed.length;
      }
      expect(bad).toEqual([]);
      // Where nothing plays nothing is read for long.
      player.pause();
      await run(6);
      const { length } = it.made;
      await run(3);
      expect(it.made).toHaveLength(length);
      const all = [...new Map(it.made.map((b) => [b.pitch, b.bytes])).values()].reduce((a, b) => a + b, 0);
      if (all > 20 * MB) large++;
      if (it.made.some(gone)) let_go++;
      player.dispose();
    }), { numRuns: 60 });
    expect(Math.min(large, let_go), `${large} large, ${let_go} let go`).toBeGreaterThan(20);
    expect(passedAll, "notes").toBeGreaterThan(200);
    expect(changes, "changes while it played").toBeGreaterThan(10);
  });

  it("other sounds take over in a moment and without a gap, though three seconds of the band alone are more than there is room for", async () => {
    const all = async (voices: number, seconds: number, waits: number[]) => {
      let asks = 0;
      const it = page({ most: 12 * MB, size: 0.4 * MB, net: () => waits[asks++ % waits.length]! }), { player, audio, events } = it;
      const band = (first: number) => pieceOf(Array.from({ length: 80 }, (_, i) => Array.from({ length: voices }, (_, v) => sound(i * 0.5, 30 + ((i * 7 + v * 3) % 60), 0.5, first + v))).flat());
      player.load(band(0));
      void player.play();
      await it.run(seconds);
      for (const first of [20, 40]) {
        const began = audio.currentTime, { length } = events;
        let took = Infinity;
        void player.ready(band(first).sounds).then(() => { took = audio.currentTime - began; player.load(band(first)); });
        await it.run(5);
        expect(took).toBeLessThan(4);
        expect(events.slice(length)).toEqual(["playing"]);
      }
      expect(it.bad).toEqual([]);
      player.dispose();
    };
    await fc.assert(fc.asyncProperty(fc.integer({ min: 12, max: 17 }), fc.integer({ min: 10, max: 80 }).map((n) => n / 10), fc.array(fc.integer({ min: 10, max: 100 }), { minLength: 5, maxLength: 5 }), all), { numRuns: 15 });
  });

  it("once its files are here a piece plays to its end without a network, though only a tenth of it is there as samples", async () => {
    // Two instruments in turn, eighty notes of each; the decoder is slow.
    const sounds = tune(Array(160).fill(0.25)).map((s, i) => ({ ...s, program: i % 2, pitch: 25 + (i >> 1) })), it = page({ most: 15 * MB, size: 0.2 * MB, reads: 400 });
    it.player.load(pieceOf(sounds));
    void it.player.play();
    await it.run(4);
    expect(it.fetched).toHaveLength(160);
    let most = 0;
    await it.run(40, () => { most = Math.max(most, it.held()); });
    expect(it.audio.heard.map((h) => h.pitch as unknown as string)).toEqual(sounds.map((s) => sampleName(s.pitch)));
    for (let i = 1; i < 160; i++) expect(it.audio.heard[i]!.when - it.audio.heard[i - 1]!.when).toBeCloseTo(0.25, 6);
    expect([it.fetched.length, it.events.at(-1), it.bad]).toEqual([160, "finished", []]);
    expect(it.made.reduce((sum, { bytes }) => sum + bytes, 0)).toBeGreaterThan(40 * MB);
    expect(most).toBeLessThanOrEqual(15 * MB);
    // And nothing is read twice.
    expect(it.made).toHaveLength(160);
  });

  it("in another sound as well: a moment after the change it needs no network any more", async () => {
    let gone = false;
    // Forty notes, over and over: they come back when their samples have long made room for others.
    const sounds = tune(Array(110).fill(0.25)).map((s, i) => ({ ...s, pitch: 30 + (i % 40) })), it = page({ most: 15 * MB, net: () => (gone ? Infinity : 80) }), other = { url: "other/", volumeMultiplier: 1 };
    it.player.load(pieceOf(sounds));
    void it.player.play();
    await it.run(10);
    await Promise.all([it.player.ready(sounds, it.samples.in(other)).then(() => { it.samples.font = other; void it.player.fetch(); }), it.run(0.6)]);
    gone = true;
    await it.run(20);
    expect(it.audio.heard.map((h) => h.pitch as unknown as string)).toEqual(sounds.map((s) => sampleName(s.pitch)));
    expect([it.events.at(-1), it.bad]).toEqual(["finished", []]);
  });

  it("a piece that fits is there as a whole a moment after Play, and is read once however often it is played", async () => {
    const sounds = tune(Array(20).fill(0.5)), it = page({ most: 50 * MB });
    it.player.load(pieceOf(sounds));
    void it.player.play();
    await it.run(0.5);
    expect(it.made).toHaveLength(20);
    for (let i = 0; i < 3; i++) { it.player.seek(3 * i); expect(it.player.playing).toBe(true); await it.run(11); void it.player.play(); await it.run(0.1); }
    expect(it.made).toHaveLength(20);
  });

  it("…with a slow decoder too, and though much of it had been asked for already", async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 40, max: 75 }), fc.integer({ min: 6, max: 14 }).map((n) => n / 50), fc.integer({ min: 0, max: 60 }), fc.integer({ min: 5, max: 400 }), async (notes, gap, net, reads) => {
      const it = page({ most: 200 * MB, net: () => net, reads });
      it.player.load(pieceOf(tune(Array(notes).fill(gap))));
      void it.player.play();
      await it.run(0.5 + (Math.ceil(notes / 12) * (net + reads + 20)) / 1000);
      expect(it.made.filter((b) => b.read)).toHaveLength(notes);
      it.player.dispose();
    }), { numRuns: 40 });
  });

  it("more than there is room for at once is there for whoever waits for it, and goes when he has had it", async () => {
    const it = page({ most: 5 * MB }), all = Array.from({ length: 40 }, (_, i) => ({ program: 0, pitch: 30 + i }));
    const there = loadAll(it.samples, all).then(() => all.map((n) => it.samples.get(0, n.pitch)));
    await it.run(3);
    expect((await there).every((s) => s !== null)).toBe(true);
    expect(it.held()).toBeLessThanOrEqual(5 * MB);
  });

  it("wherever the music is sent, it goes on with all that sounds there, though nothing of it had been read", async () => {
    const it = page({ most: 6 * MB }), long = { ...sound(25, 100, 6), voice: 1 };
    it.player.load(pieceOf([...tune(Array(60).fill(0.5)), long].sort((a, b) => a.at - b.at)));
    void it.player.play();
    await it.run(1);
    it.player.seek(28.25);
    await it.run(1);
    expect(it.audio.heard.filter((h) => (h.pitch as unknown as string) === sampleName(100)).map((h) => h.offset)).toEqual([expect.closeTo(3.25, 6)]);
    expect([it.player.playing, it.events]).toEqual([true, ["loading", "playing", "loading", "playing"]]);
  });

  it("the keys under somebody's fingers sound at once, whatever the band plays meanwhile", async () => {
    const it = page({ most: 6 * MB }), hands = new LiveVoice({ context: () => it.audio as unknown as AudioContext, output: () => it.audio.destination, samples: it.samples });
    void hands.preload(0, 90, 96);
    it.player.load(pieceOf(tune(Array(50).fill(0.3))));
    void it.player.play();
    await it.run(12);
    const before = it.audio.heard.length;
    for (let pitch = 90; pitch <= 96; pitch++) hands.noteOn(0, pitch);
    expect(it.audio.heard.slice(before).map((h) => h.pitch as unknown as string)).toEqual([90, 91, 92, 93, 94, 95, 96].map(sampleName));
    expect(it.bad).toEqual([]);
  });

  it("a file that takes its time costs nothing while its note is far away: the real instrument plays it", async () => {
    let first = true;
    const sounds = [sound(0, 69, 1), sound(15, 76, 1)].map((s) => ({ ...s, program: 40 }));
    const it = page({ most: 50 * MB, font: { url: "bank/", volumeMultiplier: 1, recorded: true }, net: () => (it.fetched.at(-1)!.endsWith("-76.mp3") && first ? ((first = false), 9000) : 10) });
    it.player.load(pieceOf(sounds));
    void it.player.play();
    await it.run(17);
    expect(it.fetched.filter((url) => url.startsWith("bank/"))).toEqual([]);
    expect(it.audio.heard).toHaveLength(2);
  });

  it("a file that never comes stops nothing: the bank has taken over when the music gets there", async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 2, max: 150 }), async (which) => {
      const sounds = Array.from({ length: 160 }, (_, i) => ({ ...sound(i / 2, i === which ? 76 : [69, 71, 72, 74][i % 4]!, 0.5), id: i, program: 40 }));
      const it = page({ most: 50 * MB, font: { url: "bank/", volumeMultiplier: 1, recorded: true }, net: () => (it.fetched.at(-1)!.endsWith("-76.mp3") ? Infinity : 40) });
      it.player.load(pieceOf(sounds));
      void it.player.play();
      await it.run(which / 2 + 10);
      const { heard } = it.audio, stops = heard.slice(1).map((h, i) => h.when - heard[i]!.when - 0.5);
      // Only somebody who comes there sooner waits for the rest of the eight seconds.
      expect(Math.max(...stops)).toBeLessThan(Math.max(0, 8 - which / 2) + 0.25);
      expect(heard[which]!.pitch as unknown as string).toBe(sampleName(76));
      it.player.dispose();
    }), { numRuns: 30 });
  });

  it("a file is made with the same room, however long the piece, and has every note", async () => {
    const it = page({ most: 6 * MB }), sounds = tune(Array(70).fill(0.5)), given: number[] = [];
    let most = 0;
    vi.stubGlobal("OfflineAudioContext", class extends FakeAudio {
      constructor(_: number, readonly length: number) { super(); this.createBufferSource = it.audio.createBufferSource.bind(this); }
      createDelay() { return Object.assign(this.createGain(), { delayTime: { value: 0 } }); }
      createBiquadFilter() { return Object.assign(this.createGain(), { frequency: { value: 0 } }); }
      createConvolver() { return this.createGain(); }
      createBuffer() { return { getChannelData: () => ({ set() {} }) }; }
      private readonly stops: { at: number; go(): void }[] = [];
      private on: (() => void) | null = null;
      suspend(at: number) { return new Promise<void>((go) => this.stops.push({ at, go })); }
      async resume() { this.on?.(); }
      async startRendering() {
        for (let stop; (stop = this.stops.shift()); ) {
          this.currentTime = stop.at;
          most = Math.max(most, it.held());
          given.push(this.started.length);
          await new Promise<void>((on) => { this.on = on; stop.go(); });
        }
        return { started: this.started, numberOfChannels: 0 };
      }
    });
    const made = render(pieceOf(sounds), it.samples, { room: false, limit: false }) as unknown as Promise<{ started: FakeAudio["started"] }>;
    await it.run(8);
    const { started } = await made;
    expect(started.map((s) => s.pitch as unknown as string)).toEqual(sounds.map((s) => sampleName(s.pitch)));
    started.forEach((s, i) => expect(s.when).toBeCloseTo(i / 2, 9));
    expect(it.bad).toEqual([]);
    expect(given[0]).toBe(8);
    // Four notes are handed over at a time; twelve files are read together.
    expect(most).toBeLessThanOrEqual(6 * MB + 12 * 2 * MB);
  });
});
