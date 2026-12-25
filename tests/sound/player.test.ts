import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sound } from "../../src/score/sounds.js";
import { levelOf } from "../../src/sound/level.js";
import { Player, type PlayerEvent } from "../../src/sound/player.js";
import type { Samples } from "../../src/sound/samples.js";
import type { Sight } from "../../src/at-rest.js";
import { FakeAudio } from "./fake-audio.js";

const STEP = 0.02;

/** Somebody who looks, or goes. */
function somebody() {
  const told = new Set<() => void>(), it = { away: false, onTurn: (tell: () => void) => (told.add(tell), () => told.delete(tell)), told };
  return Object.assign(it, { goes(away: boolean) { it.away = away; for (const tell of told) tell(); } });
}

/** A player with a clock we move by hand. Each sound has a pitch of its own, so what is heard can be named. */
function studio(sounds: Sound[], { late = new Set<number>(), begins = 0, level = undefined as ((gain: number) => void) | undefined, sight = undefined as Sight | undefined } = {}) {
  const audio = new FakeAudio();
  const arrived = new Set<number>();
  const waiting = new Map<number, (() => void)[]>();
  const events: PlayerEvent[] = [];
  const samples = {
    anew() {}, need: () => () => true, leave() {},
    ahead(this: { load(p: number, pitch: number): Promise<void> }, piece: Sound[]) { for (const { pitch } of piece) this.load(0, pitch).catch(() => {}); },
    get: (_: number, pitch: number) => (arrived.has(pitch) ? { buffer: { pitch }, detune: 0, offset: 0, gain: 1 } : null),
    load: (_: number, pitch: number) => {
      if (!late.has(pitch)) { arrived.add(pitch); return Promise.resolve(); }
      return new Promise<void>((done) => waiting.set(pitch, [...(waiting.get(pitch) ?? []), done]));
    },
  } as unknown as Samples;
  const player = new Player({ context: () => audio as unknown as AudioContext, output: () => audio.destination, samples, on: (e) => events.push(e), ...(level ? { level } : {}), ...(sight ? { sight } : {}) });
  player.load({ sounds, begins, seconds: Math.max(...sounds.map((s) => s.at + s.hold)) });
  return {
    player, audio, events, samples,
    async run(seconds: number, step = STEP) {
      for (let i = 0; i < Math.round(seconds / step); i++) {
        if (audio.state === "running") audio.currentTime += step;
        await vi.advanceTimersByTimeAsync(step * 1000);
      }
    },
    arrive(pitch: number) { late.delete(pitch); arrived.add(pitch); for (const done of waiting.get(pitch) ?? []) done(); },
  };
}
const sound = (at: number, pitch: number, hold = 0.2, voice = 0): Sound => ({ id: pitch, voice, program: 0, pitch, at, hold, release: 0.1, gain: 1, fades: 1 });
const tune = (gaps: number[]) => { let at = 0; return gaps.map((gap, i) => { const s = sound(at, i, gap); at += gap; return s; }); };
const gaps = fc.array(fc.integer({ min: 4, max: 50 }).map((n) => n / 50), { minLength: 1, maxLength: 20 });

describe("the player", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("plays every sound once, in time, at any tempo, and then says it has finished", async () => {
    await fc.assert(fc.asyncProperty(gaps, fc.constantFrom(0.5, 1, 1.5, 2), async (g, rate) => {
      const { player, audio, events, run } = studio(tune(g));
      player.setRate(rate);
      expect(player.over).toBe(false);
      await player.play();
      const total = g.reduce((a, b) => a + b);
      await run(total / rate / 2);
      expect(player.over).toBe(false);
      await run(total / rate / 2 + 0.5);
      expect(player.over).toBe(true);
      const zero = audio.heard[0]!.when;
      expect(audio.heard.map((h) => h.pitch)).toEqual(g.map((_, i) => i));
      tune(g).forEach((s, i) => expect(audio.heard[i]!.when - zero).toBeCloseTo(s.at / rate, 6));
      expect(events).toEqual(["loading", "playing", "finished"]);
      expect(player.playing).toBe(false);
    }), { numRuns: 60 });
  });

  it("shows a piece, seeks in it and takes another tempo before there is any clock of the sound", () => {
    const context = vi.fn((): AudioContext => { throw new Error("nobody has pressed Play"); });
    const player = new Player({ context, output: context as never, samples: {} as Samples, on() {} });
    player.load({ sounds: tune([1, 1, 1]), begins: 0, seconds: 3 });
    player.setRate(1.5);
    player.setLoop({ from: 1, to: 2 });
    player.load({ sounds: tune([1]), begins: 0, seconds: 1 }, 0.5);
    expect(context).not.toHaveBeenCalled();
  });

  // Whatever is pressed, in whatever order: between two presses the music that passes is the music that is heard.
  const press = fc.oneof(
    fc.record({ do: fc.constant("run" as const), x: fc.integer({ min: 1, max: 60 }) }),
    fc.record({ do: fc.constantFrom("seek" as const, "rate" as const, "pause" as const, "play" as const, "loop" as const, "unloop" as const, "mute" as const), x: fc.integer({ min: 0, max: 100 }) }),
  );
  it("never skips, repeats or misplaces a sound, whatever is pressed", { timeout: 30_000 }, async () => {
    await fc.assert(fc.asyncProperty(gaps, fc.array(press, { minLength: 1, maxLength: 14 }), async (g, presses) => {
      const sounds = tune(g);
      const total = g.reduce((a, b) => a + b);
      const { player, audio, run } = studio(sounds);
      await player.play();
      for (const p of [...presses, { do: "run" as const, x: 20 }]) {
        const was = player.position;
        const round = player.loop;
        if (p.do === "seek") player.seek((p.x / 100) * total);
        else if (p.do === "rate") player.setRate(0.5 + p.x / 50);
        else if (p.do === "pause") player.pause();
        else if (p.do === "play") {
          const plays = player.playing;
          await player.play();
          if (plays) expect(player.position, "Play while it plays").toBe(was);
        }
        else if (p.do === "loop") player.setLoop({ from: (p.x / 200) * total, to: (p.x / 200 + 0.4) * total });
        else if (p.do === "unloop") player.setLoop(null);
        else if (p.do === "mute") player.mute(0, p.x % 2 === 0);
        // A jump goes where it was sent; only a loop may take the music somewhere else.
        if (p.do === "seek" && !player.loop) expect(player.position).toBeCloseTo((p.x / 100) * total, 6);
        else if (!["play", "run", "loop", "seek"].includes(p.do)) expect(Math.abs(player.position - was), p.do).toBeLessThan(0.06);
        if (p.do !== "loop" && p.do !== "unloop") expect(player.loop, p.do).toBe(round);
        if (p.do === "run") {
          const from = player.position;
          const time = audio.currentTime;
          const already = new Set(audio.heard.filter((h) => h.when <= time));
          const { loop, rate, playing } = player;
          await run(p.x * STEP);
          const heard = audio.heard.filter((h) => !already.has(h) && h.when <= audio.currentTime && h.offset === 0);
          if (!playing) { expect(heard).toEqual([]); expect(player.position).toBe(from); continue; }
          expect(player.position).toBeGreaterThanOrEqual(0);
          if (loop || player.position >= total - 1e-6) continue; // loops and endings have tests of their own
          expect(player.position - from).toBeGreaterThan((audio.currentTime - time) * rate - 0.05 * rate - 1e-6);
          const passed = sounds.filter((s) => s.at > from + 0.05 * rate && s.at < player.position - 0.05 * rate).map((s) => s.pitch);
          const names = heard.map((h) => h.pitch);
          for (const pitch of passed) expect(names.filter((n) => n === pitch), `sound ${pitch}`).toHaveLength(1);
          for (let i = 1; i < heard.length; i++)
            expect(heard[i]!.when - heard[i - 1]!.when).toBeCloseTo((sounds[heard[i]!.pitch]!.at - sounds[heard[i - 1]!.pitch]!.at) / rate, 6);
        }
      }
      player.dispose();
    }), { numRuns: 300 });
  });

  it("goes round a loop without a gap, and leaves it when told", async () => {
    const { player, audio, run } = studio(tune([0.5, 0.5, 0.5, 0.5, 0.5]));
    player.seek(0.5);
    player.setLoop({ from: 0.5, to: 1.5 });
    await player.play();
    await run(3.2);
    expect(audio.heard.slice(0, 7).map((h) => h.pitch)).toEqual([1, 2, 1, 2, 1, 2, 1]);
    for (let i = 1; i < 7; i++) expect(audio.heard[i]!.when - audio.heard[i - 1]!.when).toBeCloseTo(0.5, 6);
    expect(player.position).toBeGreaterThanOrEqual(0.5);
    player.setLoop(null);
    await run(3);
    expect(audio.heard.at(-1)!.pitch).toBe(4);
    expect(player.playing).toBe(false);
  });

  it("waits for a recording that is late, and loses nothing", async () => {
    const { player, audio, run, arrive } = studio(tune([1, 1, 1, 1]), { late: new Set([2]) });
    await player.play();
    await run(4);
    expect(player.position).toBeCloseTo(2, 6);
    arrive(2);
    await run(2.5);
    expect(audio.heard.map((h) => h.pitch)).toEqual([0, 1, 2, 3]);
    expect(audio.heard[3]!.when - audio.heard[2]!.when).toBeCloseTo(1, 6);
  });

  it("stops and says so when a recording cannot be had part-way through, and goes on from there when it can", async () => {
    const { player, audio, events, run } = studio(tune([1, 1, 1, 1]));
    const { samples } = (player as unknown as { host: { samples: { load(p: number, n: number): Promise<void> } } }).host;
    const { load } = samples;
    samples.load = (p, n) => (n === 2 ? Promise.reject(new Error("503")) : load(p, n));
    await player.play();
    await run(3);
    expect([player.playing, events.at(-1)]).toEqual([false, "failed"]);
    // It is asked for a quarter of a second ahead.
    expect(player.position).toBeGreaterThan(1.7);
    expect(player.position).toBeLessThanOrEqual(2);
    samples.load = load;
    await player.play();
    await run(2.7);
    expect(audio.heard.filter((h) => h.offset === 0).map((h) => h.pitch)).toEqual([0, 1, 2, 3]);
  });

  it("starts in the middle of a note that is sounding there", async () => {
    const { player, audio, run } = studio([sound(0, 0, 2), sound(2, 1, 1)]);
    player.seek(1.5);
    await player.play();
    await run(0.3);
    expect(audio.heard.filter((h) => h.when <= audio.currentTime).map((h) => [h.pitch, h.offset])).toEqual([[0, 1.5]]);
  });

  it("begins with the count-in, and does not count again when it loops the tune", async () => {
    const { player, audio, run } = studio([sound(-1, 9, 0.5), sound(-0.5, 8, 0.5), sound(0, 0, 0.5), sound(0.5, 1, 0.5)], { begins: -1 });
    player.seek(-1);
    player.setLoop({ from: 0, to: 1 });
    await player.play();
    await run(2.7);
    expect(audio.heard.slice(0, 5).map((h) => h.pitch)).toEqual([9, 8, 0, 1, 0]);
  });

  it("lets a ringing note ring when the tempo changes", async () => {
    const { player, audio, run } = studio([sound(0, 0, 2), sound(2, 1, 1)]);
    await player.play();
    await run(0.5);
    player.setRate(0.5);
    expect(audio.heard[0]!.stopped).toBeGreaterThan(2);
  });

  it("knows where it is on both sides of a loop's turn", async () => {
    const { player, run } = studio(tune([0.5, 0.5, 0.5, 0.5]));
    player.setLoop({ from: 0.5, to: 1.5 });
    await player.play();
    let before = player.position;
    for (let i = 0; i < 150; i++) {
      await run(STEP);
      const moved = player.position - before;
      if (moved < 0) expect([before, player.position]).toEqual([expect.closeTo(1.5, 1), expect.closeTo(0.5, 1)]);
      else expect(moved).toBeLessThan(STEP + 0.05);
      before = player.position;
    }
  });

  it("carries on when the arrangement changes under it, and stays still if it was still", async () => {
    const { player, audio, run } = studio(tune([0.5, 0.5, 0.5, 0.5]));
    const other = { sounds: tune([0.5, 0.5, 0.5, 0.5]).map((s) => ({ ...s, pitch: s.pitch + 60 })), begins: 0, seconds: 2 };
    await player.play();
    await run(0.8);
    player.load(other);
    await run(0.9);
    expect(audio.heard.map((h) => h.pitch).filter((p) => p > 50)).toEqual([61, 62, 63]);
    player.pause();
    player.load(other);
    await run(0.5);
    expect(player.playing).toBe(false);
  });

  it("finds how loud a piece is to be before it is heard, and nothing moves that while it plays", { timeout: 30_000 }, async () => {
    const act = fc.oneof({ weight: 2, arbitrary: fc.record({ do: fc.constantFrom("play" as const, "pause" as const), x: fc.constant(0) }) }, { weight: 1, arbitrary: fc.record({ do: fc.constantFrom("mute" as const, "rate" as const, "seek" as const), x: fc.integer({ min: 0, max: 9 }) }) }, { weight: 2, arbitrary: fc.record({ do: fc.constant("load" as const), x: fc.integer({ min: 1, max: 40 }) }) });
    let [edited, anew] = [0, 0];
    await fc.assert(fc.asyncProperty(fc.array(fc.oneof({ weight: 6, arbitrary: act.map((it) => [it]) }, { weight: 1, arbitrary: fc.integer({ min: 1, max: 40 }).map((x) => [{ do: "play" as const, x }, { do: "load" as const, x }, { do: "pause" as const, x }, { do: "play" as const, x }]) }), { minLength: 2, maxLength: 8 }).map((all) => all.flat()), async (acts) => {
      const said: number[] = [], louder = (by: number) => tune(Array.from({ length: 6 }, () => 2.5)).map((s) => ({ ...s, gain: by, fades: by }));
      const { player, run } = studio(louder(1), { level: (gain) => said.push(gain) });
      let [playing, now, heard] = [false, 1, 1];
      const level = (by: number) => levelOf({ sounds: louder(by), begins: 0 });
      for (const { do: what, x } of acts) {
        const before = said.length;
        if (what === "play") { await player.play(); if (!playing && heard !== now) anew++; if (!playing) heard = now; playing = true; }
        if (what === "pause") { player.pause(); playing = false; }
        if (what === "mute") player.mute(0, x % 2 === 0);
        if (what === "rate") player.setRate(0.5 + x / 10);
        if (what === "seek") player.seek(x);
        if (what === "load") { player.load({ sounds: louder((now = x)), begins: 0, seconds: 15 }); if (!playing) heard = now; else edited++; }
        await run(0.1);
        if (playing && what !== "play") expect(said.length).toBe(before);
        expect(player.level).toBeCloseTo(level(heard), 9);
        expect(said.at(-1)).toBeCloseTo(level(heard), 9);
      }
      player.dispose();
    }), { numRuns: 120 });
    expect(Math.min(edited, anew), `${edited} edits, ${anew} begun again`).toBeGreaterThan(10);
  });

  it("mutes a voice and opens it again, before and during playing", async () => {
    const { player, audio, run } = studio([0, 1, 2, 3].flatMap((i) => [sound(i, i, 1, 0), sound(i, 10 + i, 1, 1)]));
    player.mute(1, true);
    await player.play();
    await run(0.5);
    const now = (voice: number) => audio.heard.filter((h) => (h.pitch >= 10 ? 1 : 0) === voice).every((h) => audio.open(h));
    expect([now(0), now(1)]).toEqual([true, false]);
    player.mute(1, false);
    player.mute(0, true);
    expect([now(0), now(1)]).toEqual([false, true]);
  });

  it("goes on where it is when it is told to play and plays already, and no timer of it is left when it stops", async () => {
    const { player, audio, run, events } = studio(tune(Array(20).fill(0.5)));
    await player.play();
    await run(1);
    player.seek(5);
    const again = player.play();
    expect(player.position).toBeCloseTo(5, 1);
    await again;
    await run(1);
    expect(player.position).toBeCloseTo(6, 1);
    expect(audio.heard.map((h) => h.pitch).slice(-3)).toEqual([10, 11, 12]);
    expect(events).toEqual(["loading", "playing"]);
    player.pause();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no hole when somebody scrolls on in the middle of it, though the browser then wakes it once a second", async () => {
    await fc.assert(fc.asyncProperty(gaps, fc.integer({ min: 1, max: 60 }), async (g, first) => {
      const sight = somebody(), { player, audio, run } = studio(tune(g), { sight }), total = g.reduce((a, b) => a + b);
      await player.play();
      await run(first * STEP);
      sight.goes(true);
      await run(Math.ceil(total) + 1, 1);
      const zero = audio.heard[0]!.when;
      expect(audio.heard.map((h) => h.pitch)).toEqual(g.map((_, i) => i));
      tune(g).forEach((s, i) => expect(audio.heard[i]!.when - zero).toBeCloseTo(s.at, 6));
      expect([player.playing, vi.getTimerCount(), sight.told.size]).toEqual([false, 0, 0]);
    }), { numRuns: 60 });
  });

  it("begins no note and wakes nobody while the clock of the sound stands, whoever looks or goes: a browser takes a note for leave to sound", async () => {
    const sight = somebody(), { player, audio, run } = studio(tune(Array(20).fill(0.1)), { sight });
    audio.state = "suspended";
    await player.play();
    const begun = audio.started.length;
    for (const away of [true, false, true]) { sight.goes(away); await run(5); }
    expect([audio.started.length, vi.getTimerCount(), player.position]).toEqual([begun, 0, 0]);
    audio.is("running");
    await run(1);
    expect(audio.heard.map((h) => h.pitch).slice(0, 10)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("sends for no more than the first notes as long as nobody hears it", async () => {
    const { player, audio, run, samples } = studio(tune(Array(20).fill(1)));
    audio.state = "suspended";
    await player.play();
    const here = () => tune(Array(20).fill(1)).filter((s) => samples.get(0, s.pitch)).length;
    expect(here()).toBe(5);
    audio.is("running");
    await run(0.1);
    expect(here()).toBe(20);
  });

  it("does not start after all if it was paused while loading", async () => {
    const { player, events, run, arrive } = studio(tune([1]), { late: new Set([0]) });
    const starting = player.play();
    player.pause();
    arrive(0);
    await starting;
    await run(0.5);
    expect(events).toEqual(["loading", "paused"]);
    expect(player.playing).toBe(false);
  });

  it("says it is loading only when it has to wait, and a second press does not turn it off", async () => {
    const { player, events, run, arrive } = studio(tune([1, 1]), { late: new Set([0]) });
    const presses = [player.play(), player.play()];
    expect(events).toEqual(["loading", "loading"]);
    arrive(0);
    await Promise.all(presses);
    await run(0.2);
    expect(player.playing).toBe(true);
    player.pause();
    await player.play();
    expect(events.filter((e) => e === "loading")).toHaveLength(2);
  });

  it("plays the new arrangement if it came while the old one was loading", async () => {
    const { player, audio, run, arrive } = studio(tune([1]), { late: new Set([0]) });
    void player.play();
    player.load({ sounds: [sound(0, 40, 1)], begins: 0, seconds: 1 });
    await run(0.3);
    arrive(0);
    await run(0.3);
    expect(audio.heard.map((h) => h.pitch)).toEqual([40]);
  });

  it("can tell when another arrangement could take over without a gap, however far the music has gone meanwhile", async () => {
    const { player, run } = studio(tune(Array(12).fill(0.5)));
    const other = Array.from({ length: 12 }, (_, i) => sound(i / 2, 40 + i, 0.5));
    const late = new Set([42, 43, 44, 45, 46, 47, 48]);
    const here = new Set<number>();
    const host = (player as unknown as { host: { samples: { get(p: number, n: number): unknown; load(p: number, n: number): Promise<void> } } }).host;
    const { get, load } = host.samples;
    const waiting = new Map<number, () => void>();
    host.samples.get = (p, n) => (n < 40 ? get(p, n) : here.has(n) || !late.has(n));
    host.samples.load = (p, n) => (n < 40 ? load(p, n) : new Promise<void>((done) => waiting.set(n, () => { here.add(n); done(); })));
    await player.play();
    let ready = false;
    void player.ready(other).then(() => { ready = true; });
    await run(1.5);
    for (const n of [42, 43, 44, 45]) waiting.get(n)!(); // enough for where it was, not for where it is
    await run(0.1);
    expect(ready).toBe(false);
    for (const n of [46, 47, 48]) waiting.get(n)?.();
    await run(0.1);
    expect([ready, player.playing]).toEqual([true, true]);
  });

  it("a clicked note that comes when the music has begun meanwhile takes nothing from it", async () => {
    const { player, audio, run, arrive } = studio(tune([...Array(20).fill(0.1), 1]), { late: new Set([0, 20]) });
    void player.play();
    const clicked = player.hear(20);
    arrive(0);
    await run(0.5);
    arrive(20);
    await clicked;
    await run(2.5);
    expect(audio.heard.map((h) => h.pitch)).toEqual(Array.from({ length: 21 }, (_, i) => i));
  });

  it("does not sound a clicked note that comes after Stop, Play or another click", async () => {
    const { player, audio, run, arrive } = studio(tune([1, 1, 1]), { late: new Set([1, 2]) });
    const slow = player.hear(1);
    player.pause();
    arrive(1);
    await slow;
    expect(audio.heard).toEqual([]);
    const late = player.hear(2);
    await player.hear(0);
    arrive(2);
    await late;
    await run(0.1);
    expect(audio.heard.map((h) => h.pitch)).toEqual([0]);
  });
});
